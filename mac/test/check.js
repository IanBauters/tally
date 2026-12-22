'use strict';
// Reads the output of "TallyScan --read" for the invented scan with two receipts and compares it with what is printed on them.
const assert = require('node:assert/strict');
const R = require('../../src/receipt');
const got = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8')).map(t => R.choose(t, '2026-12-22'));
const pale = JSON.parse(require('fs').readFileSync(process.argv[3], 'utf8')).map(t => R.choose(t, '2026-12-22'));
for (const p of [...got, ...pale]) for (const r of p.readings) console.log('READING', r.name, r.lines, r.sum, '/', r.total);
for (const p of got) console.log(p.shop, p.date, p.total, p.lines.map(l => `${l.descr} ${l.cents}`), '\n', p.text);
assert.equal(got.length, 2);
const [a, b] = got, amounts = p => p.lines.map(l => l.cents);
assert.deepEqual([a.shop, a.date, a.total], ['Jumbo', '2026-12-01', 1520]);
assert.deepEqual(amounts(a), [900, 325, 175, 160, -40]);
assert.deepEqual([b.shop, b.date, b.total], ['Albert Heijn', '2026-12-02', 925]);
assert.deepEqual(amounts(b), [200, -100, 300, -50, 75, 500]);
// The receipts are tilted in opposite directions in the scan. After reading, the height between a name and its price must be the
// same on both. (It is not zero: the comma makes the box of a price a little lower.)
const raw = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const [da, db] = [[0, 'OUDE KAAS', '3,25'], [1, 'KATTENVOER', '5,00']].map(([i, l, r]) => {
  const at = t => { const p = raw[i][0].items.find(x => x.t.includes(t)); return p.y + p.h / 2; };
  return at(l) - at(r);
});
console.log('height differences', Math.round(da), Math.round(db));
assert.ok(Math.abs(da - db) < 8 && Math.abs(da) < 12 && Math.abs(db) < 12);

// A long, pale receipt.
for (const p of pale) console.log(p.shop, p.date, p.total, p.lines.map(l => `${l.descr} ${l.cents}`), '\n', p.text);
assert.equal(pale.length, 1);
assert.deepEqual([pale[0].shop, pale[0].date, pale[0].total], ['Albert Heijn', '2026-12-02', 3679]);
assert.equal(pale[0].lines.length, 20);
assert.equal(pale[0].lines.reduce((s, l) => s + l.cents, 0), 3679);
console.log('OK');
