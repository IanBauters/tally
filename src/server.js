'use strict';
// Tally server: the mobile site and a JSON API. No external dependencies.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./calc');
const D = require('./db');
const A = require('./auth');
const R = require('./receipt');

const VERSION = require('../package.json').version;
const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml',
  woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', webmanifest: 'application/manifest+json' };

// Errors carry a code; the site turns it into text in the person's language.
class Bad extends Error { constructor(code, status = 400) { super(code); this.status = status; } }
const need = (ok, code, status) => { if (!ok) throw new Bad(code, status); };
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const cents = v => { need(Number.isSafeInteger(v) && Math.abs(v) < 1e8, 'amount'); return v; };
const positive = v => { need(cents(v) >= 0, 'amount'); return v; };
const colour = v => (['green', 'orange', 'red'].includes(v) ? v : '');
const lang = v => (v === 'en' ? 'en' : 'nl');
const password = v => { need(typeof v === 'string' && v.length >= 8 && v.length <= 200, 'password-short'); return v; };

function create(dir) {
  const db = D.open(dir);
  const q = (sql, ...a) => db.prepare(sql).all(...a);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const images = path.join(dir, 'receipts');
  fs.mkdirSync(images, { recursive: true });
  const imageOf = id => path.join(images, `${id}.jpg`);
  const seedFile = path.join(dir, 'start.json');
  const month = m => { need(C.isMonth(m), 'month'); return m; };

  /* ---------- sign-in ---------- */
  const fails = new Map();
  function signIn(name, pass) {
    const key = name.toLowerCase(), f = fails.get(key);
    need(!f || f.n < 8 || Date.now() > f.until, 'wait', 429);
    const u = one('SELECT * FROM users WHERE name=?', name);
    if (!u || !A.verify(String(pass ?? ''), u.pass)) {
      if (fails.size > 500) fails.clear();
      fails.set(key, { n: (f?.n || 0) + 1, until: Date.now() + 6e4 });
      throw new Bad('login', 401);
    }
    fails.delete(key);
    return u;
  }
  function addUser(b) {
    const name = text(b.name, 40);
    need(name, 'name');
    need(!one('SELECT 1 FROM users WHERE name=?', name), 'name-taken');
    return Number(run('INSERT INTO users(name,pass,lang) VALUES(?,?,?)', name, A.hash(password(b.password)), lang(b.lang)).lastInsertRowid);
  }

  /* ---------- figures ---------- */
  function savePurchase(id, b, userId) {
    need(/^[\w-]{8,64}$/.test(id) && !id.startsWith('opening-'), 'id');
    need(C.isDate(b.date), 'date');
    need(Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 300, 'lines');
    const lines = b.lines.map(l => {
      need(one('SELECT 1 FROM categories WHERE id=?', String(l.cat)), 'category');
      return [String(l.cat), cents(l.cents), text(l.descr, 120)];
    });
    D.tx(db, () => {
      run(`INSERT INTO purchases(id,date,shop,note,user_id,created) VALUES(?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET date=excluded.date, shop=excluded.shop, note=excluded.note`, id, b.date, text(b.shop, 60), text(b.note, 200), userId, new Date().toISOString());
      run('DELETE FROM lines WHERE purchase_id=?', id);
      for (const l of lines) run('INSERT INTO lines(purchase_id,cat_id,cents,descr) VALUES(?,?,?,?)', id, ...l);
      // Remember where each product of a scanned receipt belongs. Discounts follow their product, so they are not remembered.
      if (one('SELECT 1 FROM scans WHERE purchase_id=?', id) || (b.scan && run('UPDATE scans SET purchase_id=? WHERE id=?', id, String(b.scan)).changes)) {
        for (const [cat, c, descr] of lines) if (c > 0 && R.productKey(descr).length > 2) {
          run('INSERT INTO products VALUES(?,?,?,?) ON CONFLICT(shop,name) DO UPDATE SET cat_id=excluded.cat_id, used=excluded.used', R.productKey(b.shop || ''), R.productKey(descr), cat, new Date().toISOString());
        }
      }
    });
  }

  /* ---------- scanned receipts ---------- */
  function saveScan(id, b, userId) {
    need(/^[\w-]{8,64}$/.test(id), 'id');
    if (one('SELECT 1 FROM scans WHERE id=?', id)) return; // sent twice
    const img = Buffer.from(String(b.image || ''), 'base64');
    need(img.length > 100 && img[0] === 0xff && img[1] === 0xd8, 'image');
    // Tally Scan 1.0.0 sends one reading (text), later versions send more (readings).
    const readings = (Array.isArray(b.readings) && b.readings.length ? b.readings.slice(0, 10) : [{ name: 'text', items: b.text }]).map(r => {
      need(Array.isArray(r?.items) && r.items.length <= 2000, 'text');
      const items = r.items.map(i => ({ t: String(i.t ?? '').slice(0, 200), x: Number(i.x), y: Number(i.y), w: Number(i.w), h: Number(i.h) }));
      need(items.every(i => [i.x, i.y, i.w, i.h].every(Number.isFinite)), 'text');
      return { name: text(r.name, 20), items };
    });
    fs.writeFileSync(imageOf(id), img);
    run('INSERT INTO scans(id,created,user_id,text) VALUES(?,?,?,?)', id, new Date().toISOString(), userId, JSON.stringify(readings));
  }
  function dropScan(id) { run('DELETE FROM scans WHERE id=?', id); fs.rmSync(imageOf(id), { force: true }); }
  const seen = new Map(); // reading a receipt takes a moment, so keep the last results
  function readScan(s) {
    const k = `${s.id} ${C.today()}`;
    if (!seen.has(k)) { if (seen.size > 100) seen.clear(); const v = JSON.parse(s.text); seen.set(k, R.choose(v.length && !v[0].items ? [{ name: 'text', items: v }] : v)); }
    return seen.get(k);
  }
  function review(id) {
    const s = one('SELECT * FROM scans WHERE id=?', id);
    need(s, 'scan-gone', 404);
    const p = readScan(s), done = s.purchase_id && withLines(q(`${PURCHASE} WHERE p.id=?`, s.purchase_id))[0];
    if (done) return { id, purchase: done.id, shop: done.shop, date: done.date, note: done.note, total: p.total, lines: done.lines, doubles: [] };
    const shop = R.productKey(p.shop);
    const known = descr => {
      const n = R.productKey(descr);
      return n.length > 2 ? one('SELECT cat_id FROM products WHERE name=? ORDER BY shop=? DESC, used DESC LIMIT 1', n, shop)?.cat_id : null;
    };
    const lines = R.suggest(p, known, c => !!one('SELECT 1 FROM categories WHERE id=? AND archived=0', c));
    const doubles = p.total === null || !p.date ? [] : q(`SELECT p.id, p.shop, p.date FROM purchases p JOIN lines l ON l.purchase_id=p.id
      WHERE p.kind='purchase' AND p.date=? GROUP BY p.id HAVING SUM(l.cents)=?`, p.date, p.total);
    return { id, purchase: null, shop: p.shop, date: p.date, note: '', total: p.total, lines, doubles, readings: p.readings };
  }
  // One total per category for a month, without separate purchases.
  function saveOpening(m, amounts, userId) {
    const id = `opening-${month(m)}`;
    const rows = Object.entries(amounts || {}).map(([c, v]) => { need(one('SELECT 1 FROM categories WHERE id=?', c), 'category'); return [c, cents(v)]; }).filter(r => r[1]);
    run('DELETE FROM purchases WHERE id=?', id);
    if (!rows.length) return;
    run("INSERT INTO purchases(id,date,kind,user_id,created) VALUES(?,?,'opening',?,?)", id, `${m}-01`, userId, new Date().toISOString());
    for (const r of rows) run('INSERT INTO lines(purchase_id,cat_id,cents) VALUES(?,?,?)', id, ...r);
  }
  // A new value applies from month m onwards; earlier months keep the value they had.
  function setBudget(m, v) {
    run('DELETE FROM budgets WHERE month>=?', month(m));
    run('INSERT INTO budgets VALUES(?,?)', m, positive(v));
  }
  function setLimit(cat, m, v, rollover) {
    run('DELETE FROM limits WHERE cat_id=? AND month>=?', cat, m);
    if (v !== null || one('SELECT 1 FROM limits WHERE cat_id=?', cat)) run('INSERT INTO limits VALUES(?,?,?,?)', cat, m, v === null ? null : positive(v), v !== null && rollover ? 1 : 0);
  }
  function withLines(ps) {
    const get = db.prepare('SELECT cat_id cat, cents, descr FROM lines WHERE purchase_id=? ORDER BY id');
    return ps.map(p => ({ ...p, lines: get.all(p.id) }));
  }
  const PURCHASE = 'SELECT p.id, p.date, p.shop, p.note, p.kind, u.name AS person, (SELECT s.id FROM scans s WHERE s.purchase_id=p.id LIMIT 1) AS scan FROM purchases p LEFT JOIN users u ON u.id=p.user_id';
  function readSeed() { try { return JSON.parse(fs.readFileSync(seedFile, 'utf8')); } catch { return null; } }

  /* ---------- routes that need no sign-in ---------- */
  const open = {
    'GET /api/health': () => { one('SELECT 1'); return { ok: true, version: VERSION }; },
    'GET /api/session': ({ me }) => {
      const setup = !one('SELECT 1 FROM users'), s = setup && readSeed();
      return { setup, me, version: VERSION, seed: s ? { month: s.month, budget: s.budget, total: Object.values(s.amounts).reduce((a, b) => a + b, 0) } : null };
    },
    'POST /api/setup': ({ b, sign }) => {
      need(!one('SELECT 1 FROM users'), 'setup-done', 409);
      const s = b.useSeed ? readSeed() : null, now = C.today().slice(0, 7);
      const id = D.tx(db, () => {
        const id = addUser(b);
        setBudget(s ? month(s.month) : now, b.budget);
        if (s) saveOpening(s.month, s.amounts, id);
        return id;
      });
      sign(id);
      return {};
    },
    'POST /api/login': ({ b, sign }) => { sign(signIn(text(b.name, 40), b.password).id); return {}; }
  };

  /* ---------- routes for a person who is signed in ---------- */
  const routes = {
    'POST /api/logout': ({ token, clear }) => { A.end(db, token); clear(); return {}; },
    'GET /api/config': ({ me }) => ({
      me, version: VERSION, today: C.today(), countToday: D.setting(db, 'countToday', '0') === '1',
      groups: q('SELECT id,nl,en FROM groups ORDER BY pos'),
      categories: q('SELECT id,group_id AS "group",name,colour,drink,archived FROM categories ORDER BY pos'),
      users: q('SELECT id,name FROM users ORDER BY id'),
      scans: one('SELECT COUNT(*) n FROM scans WHERE purchase_id IS NULL').n,
      shops: q("SELECT shop FROM purchases WHERE shop<>'' GROUP BY shop ORDER BY COUNT(*) DESC, shop LIMIT 50").map(r => r.shop)
    }),
    'GET /api/month': ({ url }) => D.monthView(db, month(url.searchParams.get('m') || C.today().slice(0, 7))),
    'GET /api/months': () => {
      const cats = q('SELECT * FROM categories'), all = D.spending(db);
      return Object.keys(all).sort().reverse().map(m => ({ month: m, budget: D.budgetFor(db, m), totals: D.totals(cats, all[m]), spent: all[m] }));
    },
    'GET /api/purchases': ({ url }) => {
      const s = text(url.searchParams.get('q'), 80);
      if (!s) return withLines(q(`${PURCHASE} WHERE substr(p.date,1,7)=? ORDER BY p.date DESC, p.created DESC`, month(url.searchParams.get('m'))));
      const like = `%${s.replace(/[\\%_]/g, '\\$&')}%`;
      return withLines(q(`${PURCHASE} WHERE p.kind='purchase' AND (p.shop LIKE ?1 ESCAPE '\\' OR p.note LIKE ?1 ESCAPE '\\' OR p.id IN
        (SELECT l.purchase_id FROM lines l JOIN categories c ON c.id=l.cat_id WHERE l.descr LIKE ?1 ESCAPE '\\' OR c.name LIKE ?1 ESCAPE '\\'))
        ORDER BY p.date DESC, p.created DESC LIMIT 200`, like));
    },
    'PUT /api/purchases/:id': ({ id, b, me }) => { savePurchase(id, b, me.id); return {}; },
    'DELETE /api/purchases/:id': ({ id }) => { q('SELECT id FROM scans WHERE purchase_id=?', id).forEach(s => dropScan(s.id)); run('DELETE FROM purchases WHERE id=?', id); return {}; },
    'GET /api/scans': () => q('SELECT * FROM scans WHERE purchase_id IS NULL ORDER BY created').map(s => { const p = readScan(s); return { id: s.id, shop: p.shop, date: p.date, total: p.total, lines: p.lines.length }; }),
    'PUT /api/scans/:id': ({ id, b, me }) => { saveScan(id, b, me.id); return { id }; },
    'GET /api/scans/:id': ({ id }) => review(id),
    'DELETE /api/scans/:id': ({ id }) => { need(!one('SELECT purchase_id p FROM scans WHERE id=?', id)?.p, 'scan-used', 409); dropScan(id); return {}; },
    'GET /api/scans/:id/image': ({ id, res }) => {
      need(one('SELECT 1 FROM scans WHERE id=?', id) && fs.existsSync(imageOf(id)), 'scan-gone', 404);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
      res.end(fs.readFileSync(imageOf(id)));
    },
    'PUT /api/opening/:id': ({ id, b, me }) => { D.tx(db, () => saveOpening(id, b.amounts, me.id)); return {}; },
    'PUT /api/settings': ({ b }) => {
      D.tx(db, () => {
        if ('countToday' in b) D.setSetting(db, 'countToday', b.countToday ? 1 : 0);
        if ('budget' in b) setBudget(C.today().slice(0, 7), b.budget);
      });
      return {};
    },
    'POST /api/categories': ({ b }) => {
      need(text(b.name, 80), 'name');
      need(one('SELECT 1 FROM groups WHERE id=?', String(b.group)), 'group');
      const id = crypto.randomUUID();
      D.tx(db, () => {
        run('INSERT INTO categories(id,group_id,name,colour,drink,pos) VALUES(?,?,?,?,?,(SELECT COALESCE(MAX(pos),0)+1 FROM categories))',
          id, b.group, text(b.name, 80), b.group === 'food' ? colour(b.colour) : '', b.group === 'food' && b.drink ? 1 : 0);
        setLimit(id, C.today().slice(0, 7), b.limit ?? null, b.rollover);
      });
      return { id };
    },
    'PUT /api/categories/:id': ({ id, b }) => {
      const c = one('SELECT * FROM categories WHERE id=?', id);
      need(c, 'category', 404); need(text(b.name, 80), 'name');
      const food = c.group_id === 'food', now = C.today().slice(0, 7);
      D.tx(db, () => {
        run('UPDATE categories SET name=?, colour=?, drink=?, archived=? WHERE id=?', text(b.name, 80), food ? colour(b.colour) : '', food && b.drink ? 1 : 0, b.archived ? 1 : 0, id);
        const l = C.active(q('SELECT * FROM limits WHERE cat_id=?', id), now), v = b.limit ?? null;
        if ((l?.cents ?? null) !== v || !!l?.rollover !== !!(v !== null && b.rollover)) setLimit(id, now, v, b.rollover);
      });
      return {};
    },
    'POST /api/categories/:id/move': ({ id, b }) => {
      const c = one('SELECT * FROM categories WHERE id=?', id);
      need(c, 'category', 404);
      const o = b.up ? one('SELECT * FROM categories WHERE group_id=? AND archived=0 AND pos<? ORDER BY pos DESC LIMIT 1', c.group_id, c.pos)
        : one('SELECT * FROM categories WHERE group_id=? AND archived=0 AND pos>? ORDER BY pos LIMIT 1', c.group_id, c.pos);
      if (o) D.tx(db, () => { run('UPDATE categories SET pos=? WHERE id=?', o.pos, c.id); run('UPDATE categories SET pos=? WHERE id=?', c.pos, o.id); });
      return {};
    },
    'DELETE /api/categories/:id': ({ id }) => {
      need(!one('SELECT 1 FROM lines WHERE cat_id=?', id), 'category-used', 409);
      run('DELETE FROM categories WHERE id=?', id);
      return {};
    },
    'POST /api/users': ({ b }) => ({ id: addUser(b) }),
    'PUT /api/me': ({ b, me, token }) => {
      if ('lang' in b) run('UPDATE users SET lang=? WHERE id=?', lang(b.lang), me.id);
      if ('password' in b) {
        need(A.verify(String(b.current ?? ''), one('SELECT pass FROM users WHERE id=?', me.id).pass), 'current', 403);
        run('UPDATE users SET pass=? WHERE id=?', A.hash(password(b.password)), me.id);
        run('DELETE FROM sessions WHERE user_id=? AND hash<>?', me.id, A.digest(token));
      }
      return {};
    },
    'DELETE /api/users/:id': ({ id, me }) => { need(Number(id) !== me.id, 'self'); run('DELETE FROM users WHERE id=?', Number(id)); return {}; },
    'GET /api/export.csv': ({ res }) => {
      // Text that starts with = + - @ could run as a formula in a spreadsheet, so it gets a leading apostrophe.
      const cell = v => `"${String(v ?? '').replace(/^[=+\-@\t]/, "'$&").replace(/"/g, '""')}"`;
      const rows = q(`SELECT p.date, p.kind, p.shop, g.nl grp, c.name cat, l.descr, l.cents, p.note, u.name person FROM lines l JOIN purchases p ON p.id=l.purchase_id
        JOIN categories c ON c.id=l.cat_id JOIN groups g ON g.id=c.group_id LEFT JOIN users u ON u.id=p.user_id ORDER BY p.date, p.created, l.id`);
      const csv = ['Datum;Soort;Winkel;Groep;Categorie;Omschrijving;Bedrag;Notitie;Persoon', ...rows.map(r => [r.date, r.kind === 'opening' ? 'maandtotaal' : 'aankoop',
        cell(r.shop), cell(r.grp), cell(r.cat), cell(r.descr), (r.cents / 100).toFixed(2).replace('.', ','), cell(r.note), cell(r.person)].join(';'))].join('\r\n');
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tally-${C.today()}.csv"`, 'Cache-Control': 'no-store' });
      res.end('\ufeff' + csv);
    }
  };

  function match(table, method, p) {
    if (table[`${method} ${p}`]) return [table[`${method} ${p}`], null];
    const m = p.match(/^(\/api\/\w+)\/([\w-]+)(\/\w+)?$/);
    return m ? [table[`${method} ${m[1]}/:id${m[3] || ''}`], m[2]] : [null, null];
  }
  function body(req, max) {
    return new Promise((ok, no) => {
      let n = 0; const parts = [];
      req.on('data', d => { n += d.length; if (n > max) { no(new Bad('too-large', 413)); req.destroy(); } else parts.push(d); });
      req.on('end', () => { try { const v = JSON.parse(Buffer.concat(parts).toString() || '{}'); ok(v && typeof v === 'object' ? v : {}); } catch { no(new Bad('json')); } });
      req.on('error', no);
    });
  }

  function file(req, res, p) {
    let f = path.join(PUBLIC, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('Not found'); }
    const data = fs.readFileSync(f), tag = `"${crypto.createHash('sha1').update(data).digest('base64url')}"`;
    const h = { 'Content-Type': TYPES[path.extname(f).slice(1)] || 'application/octet-stream', ETag: tag, 'Cache-Control': 'no-cache' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
    res.writeHead(200, h); res.end(data);
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json = (s, o) => { res.writeHead(s, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
    try {
      const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
      if (!p.startsWith('/api/')) return file(req, res, p);
      const token = (req.headers.cookie || '').match(/(?:^|;\s*)tally=([\w-]+)/)?.[1];
      const me = A.user(db, token);
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      const cookie = (v, age) => res.setHeader('Set-Cookie', `tally=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`);
      const ctx = { url, res, me, token, sign: id => cookie(A.start(db, id), A.KEEP / 1000), clear: () => cookie('', 0) };
      let [h, id] = match(open, req.method, p);
      if (!h) { need(me, 'signed-out', 401); [h, id] = match(routes, req.method, p); }
      need(h, 'not-found', 404);
      if (req.method === 'POST' || req.method === 'PUT') {
        // Other websites cannot send this content type without permission, so they cannot act for a signed-in person.
        need((req.headers['content-type'] || '').startsWith('application/json'), 'json', 415);
        ctx.b = await body(req, p.startsWith('/api/scans/') ? 2e7 : 1e6);
      }
      const out = h({ ...ctx, id });
      if (!res.writableEnded) json(200, out);
    } catch (e) {
      if (res.headersSent) return res.end();
      if (!(e instanceof Bad) && !(e instanceof URIError)) { console.error(e); return json(500, { error: 'server' }); }
      json(e.status || 400, { error: e.message });
    }
  });
  const daily = () => { try { if (one('SELECT 1 FROM users')) D.backup(db, dir); } catch (e) { console.error('Backup failed:', e.message); } };
  daily();
  const timer = setInterval(daily, 36e5); timer.unref();
  return { server, db, close: () => new Promise(r => { clearInterval(timer); server.closeAllConnections(); server.close(() => { db.close(); r(); }); }) };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const app = create(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
  app.server.listen(port, () => console.log(`Tally ${VERSION} is running on port ${port}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => app.close().then(() => process.exit(0)));
}
module.exports = { create };
