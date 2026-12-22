'use strict';
// Month arithmetic. All money is in whole cents.
const pad = n => String(n).padStart(2, '0');
const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
const daysIn = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && isMonth(d.slice(0, 7)) && +d.slice(8) >= 1 && +d.slice(8) <= daysIn(d.slice(0, 7));
function addMonths(m, n) {
  const i = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + n;
  return `${String(Math.floor(i / 12)).padStart(4, '0')}-${pad((i % 12) + 1)}`;
}
// Today in the household's time zone (TZ is set in the container).
function today() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

// The value that applies in month m: the latest one set in or before m.
function active(rows, m) {
  let r = null;
  for (const x of rows) if (x.month <= m && (!r || x.month > r.month)) r = x;
  return r;
}

function daysLeft(m, now, countToday) {
  const cur = now.slice(0, 7);
  if (m < cur) return 0;
  if (m > cur) return daysIn(m);
  return daysIn(m) - +now.slice(8) + (countToday ? 1 : 0);
}

// Amount per remaining day; null when no days remain to divide over.
const perDay = (left, days) => (days > 0 ? Math.round(left / days) : null);

// What a category carries into month m from earlier months. Overspending is not carried.
function carryInto(limits, spentIn, m) {
  const first = limits.filter(l => l.rollover).map(l => l.month).sort()[0];
  if (!first) return 0;
  let carry = 0;
  for (let x = first; x < m; x = addMonths(x, 1)) {
    const l = active(limits, x);
    carry = l && l.cents !== null && l.rollover ? Math.max(0, carry + l.cents - (spentIn(x) || 0)) : 0;
  }
  return carry;
}
module.exports = { isMonth, isDate, daysIn, addMonths, today, active, daysLeft, perDay, carryInto };
