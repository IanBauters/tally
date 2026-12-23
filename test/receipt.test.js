'use strict';
// Invented receipts in the layouts of two supermarkets.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const R = require('../src/receipt');
const { create } = require('../src/server');
const NOW = '2026-12-22';

// Rows of [text, x] pieces; every price sits a little higher than its name, as on crumpled paper.
function page(rows, tilt = 0) {
  const out = [];
  rows.forEach((r, i) => r.forEach(([t, x]) => out.push({ t, x, y: 100 + i * 30 - x * tilt, w: t.length * 15, h: 24 })));
  return out;
}
const two = (l, r) => [[l, 110], ...(r ? [[r, 740 - r.length * 15]] : [])];
const A = page([[['www.jumbo.com', 330]], two('OMSCHRIJVING', 'BEDRAG IN €'), two('KIPFILET NATUREL'), [['2 X 4,50', 140], ['9,00', 680]], two('OUDE KAAS', '3,25'), two('NL INCL.HEF.SUP 0,01', '0,00'),
  two('COLA ZERO', '1,75'), two('ZOUTE CHIPS', '1,60'), two('AFWIJKENDE PRIJS', '-0,40'), two('Totaal', '15,20'), two('Betaald:'), two('VISA', '15,20'), two('Totaal korting:', '-0,40'), two('01/12/2026 09:15'), two('Zo 20/12: 8u-18u')], 0.02);
const four = (n, d, p, a) => [[n, 155], [d, 272], ...(p ? [[p, 490]] : []), ...(a ? [[a, 600]] : [])].filter(x => x[0]);
const B = page([[['Albert Heijn Testdorp', 310]], four('1', 'WAFELS', '9,99', 'TEKORT'), four('AANTAL', 'OMSCHRIJVING', 'PRIJS', 'BEDRAG'), four('', 'BONUSKAART', '', 'xx0000'), four('1', 'LANGE VINGERS', '', '2,00 B'),
  four('2', 'HAVERMELK', '1,50', '3,00 B'), four('0,250kg', 'APPELS LOS', '', '0,75'), four('', 'Prijs per kg', '2,99', ''), four('1', 'KATTENVOER', '', '5,00'), four('8', 'SUBTOTAAL', '', '10,75'), four('BONUS', 'LANGEVING2E', '', '-1,00'),
  four('BONUS', 'ZOMERACTIE', '', '-0,50'), four('JOUW VOORDEEL', '', '', '1,50'), four('BONUS BOX', '', '', '0,00'), four('TOTAAL', '', '', '9,25'), four('Exp. Datum', '', '31/12/29', ''), four('Datum', '02/12/2026 12:30', '', ''), four('Nieuw saldo : 38,25 EUR', '', '', '')]);
const list = p => R.suggest(p, () => null, () => true).map(l => [l.descr, l.cents, l.cat]);

test('receipt with a separate line for the number of pieces', () => {
  const p = R.parse(A, NOW);
  assert.deepEqual([p.shop, p.date, p.total], ['Jumbo', '2026-12-01', 1520]);
  assert.deepEqual(list(p), [['KIPFILET NATUREL', 900, 'vlees'], ['OUDE KAAS', 325, 'kaas'], ['COLA ZERO', 175, 'frisdrank'], ['ZOUTE CHIPS', 160, 'frieten'], ['AFWIJKENDE PRIJS', -40, 'frieten']]);
});
test('receipt with columns and separate discounts', () => {
  const p = R.parse(B, NOW);
  assert.deepEqual([p.shop, p.date, p.total], ['Albert Heijn', '2026-12-02', 925]);
  assert.deepEqual(list(p), [['LANGE VINGERS', 200, null], ['BONUS LANGEVING2E', -100, null], ['HAVERMELK', 300, 'zuivel'], ['BONUS ZOMERACTIE', -50, 'zuivel'], ['APPELS LOS', 75, 'fruit'], ['KATTENVOER', 500, 'dier-voeding']]);
});
test('one unreadable price is calculated from the total and marked', () => {
  const p = R.parse(A.map(i => (i.t === '3,25' ? { ...i, t: '#%' } : i)), NOW);
  const l = R.suggest(p, () => null, () => true).find(x => x.descr.startsWith('OUDE KAAS'));
  assert.deepEqual([l.cents, l.doubt], [325, true]);
});
test('several readings: the one that adds up wins, and gaps are filled from the others', () => {
  const broken = page([[['jn', 310], ['or', 360], ['tri', 420]], two('MAALTIJDCHEQ', '15,20')]);
  const wrong = A.map(i => (i.t === '1,75' ? { ...i, t: '1,15' } : i));
  const other = A.map(i => (i.t === '3,25' ? { ...i, t: '8,25' } : i.t.includes('/2026') ? { ...i, t: 'x' } : i));
  const a = R.choose([{ name: 'a', items: broken }, { name: 'b', items: A }], NOW);
  assert.deepEqual([a.shop, a.date, a.total, a.lines.length], ['Jumbo', '2026-12-01', 1520, 5]);
  const b = R.choose([{ name: 'a', items: broken }, { name: 'b', items: other }, { name: 'c', items: wrong }], NOW);
  assert.deepEqual([b.date, b.total, b.lines.reduce((s, l) => s + l.cents, 0)], ['2026-12-01', 1520, 1520]);
  assert.equal(R.choose([{ name: 'a', items: broken }], NOW).lines.length, 0);
});
test('the letter after a price can be read as something else', () => {
  for (const x of ['2,00 8', '2,008', '2,00 ß', '2,00 В', '2,00B', '2,00 6', '2,00 B|']) {
    const p = R.parse(B.map(i => (i.t === '2,00 B' ? { ...i, t: x } : i)), NOW);
    assert.deepEqual([x, ...list(p)[0]], [x, 'LANGE VINGERS', 200, null]);
    assert.equal(p.lines.reduce((s, l) => s + l.cents, 0), 925);
  }
});
test('products without a readable price: from another reading, or shown to fill in', () => {
  const lose = (items, ...prices) => items.map(i => (prices.includes(i.t) ? { ...i, t: '#%~' } : i));
  const one = lose(B, '2,00 B', '5,00', '0,75'), two = lose(B, '3,00 B', '-1,00', '-0,50');
  const a = R.choose([{ name: 'a', items: one }, { name: 'b', items: two }], NOW);
  assert.equal(a.lines.reduce((s, l) => s + l.cents, 0), 925);
  const b = R.choose([{ name: 'a', items: one }], NOW), l = R.suggest(b, () => null, () => true);
  assert.deepEqual(l.filter(x => !x.cents).map(x => [x.descr, x.doubt]), [['LANGE VINGERS', true], ['APPELS LOS', true], ['KATTENVOER', true]]);
});
test('strange input does not stop the reader', () => {
  for (const x of [[], [{ t: '', x: 0, y: 0, w: 1, h: 1 }], [{ t: '1,00', x: 0, y: 0, w: 9, h: 9 }], page([two('TOTAAL', '5,00')])]) assert.ok(Array.isArray(R.parse(x, NOW).lines));
});
test('scan: store, check, save, remember, warn, delete', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-')), a = create(dir); await new Promise(r => a.server.listen(0, r));
  let cookie = '';
  const call = async (m, u, b) => { const r = await fetch(`http://127.0.0.1:${a.server.address().port}${u}`, { method: m, headers: { cookie, ...(b ? { 'Content-Type': 'application/json' } : {}) }, body: b && JSON.stringify(b) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return { s: r.status, b: r.headers.get('content-type').includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }; };
  const image = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(2e6)]).toString('base64');
  assert.equal((await call('PUT', '/api/scans/scan-0001', { image, text: B })).s, 401);
  await call('POST', '/api/setup', { name: 'T', password: 'langgenoeg', budget: 100 });
  assert.equal((await call('PUT', '/api/scans/scan-0001', { image: 'aGFsbG8=', text: B })).s, 400);
  for (let i = 0; i < 2; i++) assert.equal((await call('PUT', '/api/scans/scan-0001', { image, text: B })).s, 200);
  assert.equal((await call('GET', '/api/scans')).b.length, 1); assert.equal((await call('GET', '/api/config')).b.scans, 1);
  const v = (await call('GET', '/api/scans/scan-0001')).b;
  assert.equal(v.lines[0].cat, null); assert.ok(v.lines[0].doubt);
  const lines = v.lines.map(l => ({ ...l, cat: l.cat || 'snoep' }));
  await call('PUT', '/api/purchases/purch-0001', { scan: v.id, date: v.date, shop: v.shop, lines });
  assert.equal((await call('GET', '/api/scans')).b.length, 0);
  assert.equal((await call('GET', '/api/scans/scan-0001')).b.purchase, 'purch-0001');
  assert.equal((await call('GET', '/api/scans/scan-0001/image')).b.length, 2e6 + 2);
  assert.equal((await call('DELETE', '/api/scans/scan-0001')).s, 409);
  await call('PUT', '/api/scans/scan-0002', { image, text: B });
  const w = (await call('GET', '/api/scans/scan-0002')).b;
  assert.deepEqual([w.lines[0].cat, w.lines[0].doubt, w.lines[1].cat, w.doubles.length], ['snoep', false, 'snoep', 1]);
  await call('DELETE', '/api/scans/scan-0002'); await call('DELETE', '/api/purchases/purch-0001');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'receipts')), []);
  await a.close();
});
