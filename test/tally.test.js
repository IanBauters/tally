'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const C = require('../src/calc'), D = require('../src/db');
const { create } = require('../src/server');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kb-'));
const SEED = { month: '2026-12', budget: 60000, amounts: { groenten: 4000, fruit: 2500, zuivel: 3000, kaas: 1500, snoep: 1000, frisdrank: 2000,
  'dier-voeding': 6000, hygiene: 800, 'huis-overige': 1200 } }; // invented figures

async function app(seed) {
  const dir = tmp();
  if (seed) fs.writeFileSync(path.join(dir, 'start.json'), JSON.stringify(seed));
  const a = create(dir); await new Promise(r => a.server.listen(0, r));
  const base = `http://127.0.0.1:${a.server.address().port}`;
  let cookie = '';
  const call = async (method, p, b, h = {}) => {
    const r = await fetch(base + p, { method, headers: { ...(b ? { 'Content-Type': 'application/json' } : {}), cookie, ...h }, body: b ? JSON.stringify(b) : undefined });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    const t = await r.text(); return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? JSON.parse(t) : t };
  };
  return { ...a, dir, call, base, out: () => { cookie = ''; } };
}

test('totals and the amount per day', async () => {
  const a = await app(SEED);
  assert.equal((await a.call('POST', '/api/setup', { name: 'Test', password: 'langgenoeg', budget: 60000, useSeed: true })).status, 200);
  const v = D.monthView(a.db, '2026-12', '2026-12-22');
  assert.equal(v.totals.eat, 9000); assert.equal(v.totals.drink, 5000); assert.equal(v.totals.house, 2000);
  assert.equal(v.totals.animals, 6000); assert.equal(v.totals.all, 22000);
  assert.equal(v.days, 9); assert.equal(v.perDay, 4222);
  assert.equal(v.totals.green, 6500); assert.equal(v.totals.orange, 4500); assert.equal(v.totals.red, 3000);
  await a.close();
});
test('days and dates', () => {
  assert.equal(C.daysLeft('2026-12', '2026-12-31', false), 0); assert.equal(C.perDay(500, 0), null);
  assert.equal(C.daysLeft('2026-12', '2026-12-31', true), 1); assert.equal(C.daysLeft('2026-11', '2026-12-01', true), 0);
  assert.equal(C.daysIn('2028-02'), 29); assert.equal(C.addMonths('2026-12', 1), '2027-01'); assert.equal(C.addMonths('2026-01', -1), '2025-12');
  assert.ok(!C.isDate('2026-02-30')); assert.ok(C.isDate('2028-02-29'));
});
test('rollover carries what is left, not what is overspent', () => {
  const l = [{ month: '2026-01', cents: 5000, rollover: 1 }, { month: '2026-04', cents: 5000, rollover: 0 }];
  const s = { '2026-01': 3000, '2026-02': 9000, '2026-03': 1000 };
  assert.equal(C.carryInto(l, m => s[m], '2026-02'), 2000);
  assert.equal(C.carryInto(l, m => s[m], '2026-03'), 0);
  assert.equal(C.carryInto(l, m => s[m], '2026-04'), 4000);
  assert.equal(C.carryInto(l, m => s[m], '2026-05'), 0);
});
test('purchases, budget history, categories and people', async () => {
  const a = await app();
  assert.equal((await a.call('GET', '/api/month')).status, 401);
  await a.call('POST', '/api/setup', { name: 'Ian', password: 'langgenoeg', budget: 60000 });
  assert.equal((await a.call('POST', '/api/setup', { name: 'X', password: 'langgenoeg', budget: 1 })).status, 409);
  const now = C.today(), m = now.slice(0, 7), id = 'aaaaaaaa-1';
  const p = { date: now, shop: 'Colruyt', lines: [{ cat: 'fruit', cents: 500 }, { cat: 'zuivel', cents: -100, descr: 'melk' }] };
  await a.call('PUT', `/api/purchases/${id}`, p); await a.call('PUT', `/api/purchases/${id}`, p); // sent twice: counted once
  assert.equal((await a.call('GET', `/api/month?m=${m}`)).body.totals.all, 400);
  assert.equal((await a.call('GET', '/api/purchases?q=melk')).body.length, 1);
  assert.equal((await a.call('GET', '/api/purchases?q=%25')).body.length, 0);
  for (const bad of [{ ...p, date: '2026-02-31' }, { ...p, lines: [] }, { ...p, lines: [{ cat: 'nope', cents: 1 }] }, { ...p, lines: [{ cat: 'fruit', cents: 1.5 }] }])
    assert.equal((await a.call('PUT', '/api/purchases/bbbbbbbb', bad)).status, 400);
  await a.call('PUT', '/api/settings', { budget: 90000 });
  assert.equal((await a.call('GET', `/api/month?m=${m}`)).body.budget, 90000);
  assert.equal((await a.call('DELETE', '/api/categories/fruit')).status, 409);
  await a.call('PUT', '/api/categories/fruit', { name: 'Fruit', colour: 'green', limit: 3000, rollover: true });
  const f = (await a.call('GET', `/api/month?m=${m}`)).body.categories.find(c => c.id === 'fruit');
  assert.deepEqual([f.limit, f.rollover, f.carry], [3000, true, 0]);
  await a.call('POST', '/api/categories/fruit/move', { up: true });
  const order = (await a.call('GET', '/api/config')).body.categories.map(c => c.id);
  assert.ok(order.indexOf('fruit') < order.indexOf('groenten'));
  const prev = C.addMonths(m, -1);
  await a.call('PUT', `/api/opening/${prev}`, { amounts: { kaas: 1200, vlees: 0 } });
  assert.equal((await a.call('GET', '/api/months')).body.length, 2);
  await a.call('PUT', `/api/opening/${prev}`, { amounts: {} });
  assert.equal((await a.call('GET', '/api/months')).body.length, 1);
  const u = (await a.call('POST', '/api/users', { name: 'Twee', password: 'ookgoed123' })).body.id;
  assert.equal((await a.call('POST', '/api/users', { name: 'twee', password: 'ookgoed123' })).status, 400);
  await a.call('PUT', `/api/purchases/cccccccc`, { ...p, shop: '=1+1' });
  assert.match((await a.call('GET', '/api/export.csv')).body, /"'=1\+1"/);
  assert.equal((await a.call('PUT', '/api/me', { current: 'fout', password: 'nieuwnieuw' })).status, 403);
  a.out();
  assert.equal((await a.call('POST', '/api/login', { name: 'twee', password: 'ookgoed123' })).status, 200);
  assert.equal((await a.call('DELETE', `/api/users/${u}`)).status, 400);
  a.out();
  for (let i = 0; i < 8; i++) assert.equal((await a.call('POST', '/api/login', { name: 'Ian', password: 'fout' })).status, 401);
  assert.equal((await a.call('POST', '/api/login', { name: 'Ian', password: 'langgenoeg' })).status, 429);
  assert.equal((await fetch(a.base + '/..%2fpackage.json')).status, 404);
  await a.close();
});
test('data and backups survive a restart', async () => {
  const a = await app(SEED);
  await a.call('POST', '/api/setup', { name: 'Ian', password: 'langgenoeg', budget: 60000, useSeed: true });
  await a.close();
  const b = create(a.dir);
  assert.equal(D.monthView(b.db, '2026-12', '2026-12-22').totals.all, 22000);
  assert.ok(fs.existsSync(path.join(a.dir, 'backups', `tally-${C.today()}.db`)));
  b.server.listen(0); await b.close();
});
