'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const C = require('./calc');

const GROUPS = [['food', 'Voeding', 'Food'], ['animals', 'Huisdieren', 'Animals'], ['house', 'Huishouden', 'Housekeeping']];
// id, group, name, colour on the scale, counts as drink
const CATEGORIES = [
  ['dranken', 'food', 'Dranken', '', 1],
  ['groenten', 'food', 'Groenten', 'green', 0],
  ['fruit', 'food', 'Fruit', 'green', 0],
  ['peulvruchten', 'food', 'Peulvruchten', 'green', 0],
  ['granen', 'food', 'Brood, volkoren graanproducten en aardappelen', 'green', 0],
  ['noten', 'food', 'Noten en zaden', 'green', 0],
  ['olien', 'food', 'Oliën en vetten', 'green', 0],
  ['zuivel', 'food', 'Melk, yoghurt en alternatieven', 'orange', 1],
  ['eieren', 'food', 'Eieren', 'orange', 0],
  ['kaas', 'food', 'Kaas', 'orange', 0],
  ['vlees', 'food', 'Vlees & Vegetarisch', 'orange', 0],
  ['frieten', 'food', 'Frieten, pizza en chips', 'red', 0],
  ['snoep', 'food', 'Koeken, snoep en chocolade', 'red', 0],
  ['frisdrank', 'food', 'Frisdrank', 'red', 1],
  ['eten-overige', 'food', 'Overige', '', 0],
  ['dier-voeding', 'animals', 'Voeding', '', 0],
  ['dier-bodem', 'animals', 'Bodembedekking', '', 0],
  ['dier-zakken', 'animals', 'Vuilniszakken', '', 0],
  ['dier-overige', 'animals', 'Overige', '', 0],
  ['uiteten', 'house', 'Uiteten', '', 0],
  ['afwas', 'house', 'Afwasproducten', '', 0],
  ['was', 'house', 'Wasproducten', '', 0],
  ['reiniging', 'house', 'Reinigingsproducten', '', 0],
  ['hygiene', 'house', 'Persoonlijke hygiëne', '', 0],
  ['huis-zakken', 'house', 'Vuilniszakken', '', 0],
  ['huis-overige', 'house', 'Overige', '', 0]
];

// Each entry upgrades the database by one version. Never change an entry that was released: add a new one.
const MIGRATIONS = [db => {
  db.exec(`
    CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, lang TEXT NOT NULL DEFAULT 'nl');
    CREATE TABLE sessions(hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, seen INTEGER NOT NULL);
    CREATE TABLE groups(id TEXT PRIMARY KEY, nl TEXT NOT NULL, en TEXT NOT NULL, pos INTEGER NOT NULL);
    CREATE TABLE categories(id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), name TEXT NOT NULL,
      colour TEXT NOT NULL DEFAULT '', drink INTEGER NOT NULL DEFAULT 0, pos INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE budgets(month TEXT PRIMARY KEY, cents INTEGER NOT NULL);
    CREATE TABLE limits(cat_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE, month TEXT NOT NULL,
      cents INTEGER, rollover INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(cat_id, month));
    CREATE TABLE purchases(id TEXT PRIMARY KEY, date TEXT NOT NULL, shop TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'purchase', user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, created TEXT NOT NULL);
    CREATE INDEX purchases_date ON purchases(date);
    CREATE TABLE lines(id INTEGER PRIMARY KEY, purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      cat_id TEXT NOT NULL REFERENCES categories(id), cents INTEGER NOT NULL, descr TEXT NOT NULL DEFAULT '');
    CREATE INDEX lines_purchase ON lines(purchase_id);`);
  const g = db.prepare('INSERT INTO groups VALUES(?,?,?,?)');
  GROUPS.forEach((x, i) => g.run(...x, i));
  const c = db.prepare('INSERT INTO categories(id,group_id,name,colour,drink,pos) VALUES(?,?,?,?,?,?)');
  CATEGORIES.forEach((x, i) => c.run(...x, i));
}, db => db.exec(`
    CREATE TABLE scans(id TEXT PRIMARY KEY, created TEXT NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      text TEXT NOT NULL, purchase_id TEXT REFERENCES purchases(id) ON DELETE SET NULL);
    CREATE INDEX scans_purchase ON scans(purchase_id);
    CREATE TABLE products(shop TEXT NOT NULL, name TEXT NOT NULL, cat_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      used TEXT NOT NULL, PRIMARY KEY(shop, name));
    CREATE INDEX products_name ON products(name);`)];

function open(dir) {
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'tally.db'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  let v = db.prepare('PRAGMA user_version').get().user_version;
  if (v > MIGRATIONS.length) throw new Error('This database was made by a newer version of Tally. Install that version.');
  if (v > 0 && v < MIGRATIONS.length) backup(db, dir, `before-v${v + 1}`);
  for (; v < MIGRATIONS.length; v++) tx(db, () => { MIGRATIONS[v](db); db.exec(`PRAGMA user_version=${v + 1}`); });
  return db;
}
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
// One copy per day, the newest 30 are kept.
function backup(db, dir, name = C.today()) {
  const d = path.join(dir, 'backups'), f = path.join(d, `tally-${name}.db`);
  if (fs.existsSync(f)) return;
  db.prepare('VACUUM INTO ?').run(f + '.tmp');
  fs.renameSync(f + '.tmp', f);
  fs.readdirSync(d).filter(x => /^tally-\d{4}-\d\d-\d\d\.db$/.test(x)).sort().slice(0, -30).forEach(x => fs.unlinkSync(path.join(d, x)));
}

const setting = (db, k, d) => db.prepare('SELECT value FROM meta WHERE key=?').get(k)?.value ?? d;
const setSetting = (db, k, v) => db.prepare('INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));

// Spending per month and category: { '2026-12': { groenten: 327 } }
function spending(db, from = '0000-00', to = '9999-99') {
  const out = {};
  for (const r of db.prepare(`SELECT substr(p.date,1,7) m, l.cat_id c, SUM(l.cents) s FROM lines l JOIN purchases p ON p.id=l.purchase_id
    WHERE substr(p.date,1,7) BETWEEN ? AND ? GROUP BY m, c`).all(from, to)) (out[r.m] ||= {})[r.c] = r.s;
  return out;
}
function budgetFor(db, m) {
  const rows = db.prepare('SELECT * FROM budgets ORDER BY month').all();
  return (C.active(rows, m) || rows[0])?.cents ?? 0;
}

// The totals that the sheet used: food without drinks, drinks, and one total per other group.
function totals(cats, spent) {
  const t = { eat: 0, drink: 0, house: 0, animals: 0, all: 0, green: 0, orange: 0, red: 0 };
  for (const c of cats) {
    const s = spent[c.id] || 0;
    t.all += s;
    t[c.group_id === 'food' ? (c.drink ? 'drink' : 'eat') : c.group_id] += s;
    if (c.colour) t[c.colour] += s;
  }
  return t;
}

function monthView(db, m, now = C.today()) {
  const cats = db.prepare('SELECT * FROM categories ORDER BY pos').all();
  const all = spending(db), spent = all[m] || {};
  const limits = db.prepare('SELECT * FROM limits').all();
  const budget = budgetFor(db, m), t = totals(cats, spent);
  const days = C.daysLeft(m, now, setting(db, 'countToday', '0') === '1'), left = budget - t.all;
  return {
    month: m, today: now, state: m === now.slice(0, 7) ? 'current' : m < now.slice(0, 7) ? 'past' : 'future',
    budget, totals: t, left, days, perDay: C.perDay(left, days),
    categories: cats.filter(c => !c.archived || spent[c.id]).map(c => {
      const mine = limits.filter(l => l.cat_id === c.id), l = C.active(mine, m);
      const has = l && l.cents !== null;
      return { id: c.id, spent: spent[c.id] || 0, limit: has ? l.cents : null, rollover: !!(has && l.rollover),
        carry: has && l.rollover ? C.carryInto(mine, x => all[x]?.[c.id], m) : 0 };
    })
  };
}

module.exports = { open, tx, backup, setting, setSetting, spending, budgetFor, totals, monthView };
