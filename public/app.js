'use strict';
const $ = s => document.querySelector(s), root = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('tally.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tally.' + k, JSON.stringify(v)); return true; } catch { return false; } },
  clear() { try { Object.keys(localStorage).filter(k => k.startsWith('tally.') && k !== 'tally.lang' && k !== 'tally.outbox').forEach(k => localStorage.removeItem(k)); } catch { /* storage is off */ } }
};
const S = { lang: store.get('lang', (navigator.language || 'nl').startsWith('en') ? 'en' : 'nl'), cfg: null, month: null, draft: null, offline: false, outbox: store.get('outbox', []) };

/* ---------- words and amounts ---------- */
function t(key, v = {}) {
  const s = S.lang === 'nl' ? NL[key] ?? key : EN_ERR[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
}
const errText = e => (e.offline ? t('No connection to the NAS. Check that Tailscale is on.') : NL['e:' + e.message] ? t('e:' + e.message) : t('e:server'));
const loc = () => (S.lang === 'nl' ? 'nl-BE' : 'en-IE');
const euro = c => new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(c / 100);
const plain = c => (c / 100).toFixed(2).replace('.', ',');
const monthName = (m, o = { month: 'long', year: 'numeric' }) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString(loc(), o);
const dayName = d => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' });
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const shift = (m, n) => { const i = +m.slice(0, 4) * 12 + +m.slice(5) - 1 + n; return `${Math.floor(i / 12)}-${pad(i % 12 + 1)}`; };
const uid = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
// "12,50", "12.50", "€ 1.234,56" → cents. Anything unclear gives null.
function parse(v) {
  let s = String(v ?? '').replace(/[\s€]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  return /^(\d{1,6}(\.\d{0,2})?|\.\d{1,2})$/.test(s) ? Math.round(Number(s) * 100) : null;
}

/* ---------- server ---------- */
async function api(method, path, body) {
  let r;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 10000);
  try {
    r = await fetch(path, { method, signal: stop.signal, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    const out = await r.json();
    if (r.ok) { S.offline = false; return out; }
    if (r.status === 401 && out.error === 'signed-out') { S.cfg = null; S.session = null; setTimeout(render); }
    throw Object.assign(new Error(out.error), { status: r.status });
  } catch (e) {
    if (e.status) throw e;
    S.offline = true;
    throw Object.assign(new Error('offline'), { offline: true });
  } finally { clearTimeout(timer); }
}
// The last answer stays on the phone, so the figures can be read without a connection.
async function read(path, key) {
  try { const v = await api('GET', path); store.set(key, v); return v; } catch (e) {
    const old = e.offline && store.get(key, null);
    if (old) return old;
    throw e;
  }
}
async function config() { S.cfg = await read('/api/config', 'cfg'); S.lang = S.cfg.me.lang; store.set('lang', S.lang); document.documentElement.lang = S.lang; }

/* ---------- purchases that wait for a connection ---------- */
const keepOutbox = () => store.set('outbox', S.outbox);
let sending = null;
function flush() {
  return sending ||= (async () => {
    let sent = 0;
    for (const p of [...S.outbox]) {
      if (p.error) continue;
      try {
        await api('PUT', '/api/purchases/' + p.id, p);
        S.outbox = S.outbox.filter(x => x !== p); sent++;
      } catch (e) {
        if (e.offline || e.status === 401 || e.status >= 500) break;
        p.error = e.message;
      }
      keepOutbox();
    }
    return sent;
  })().finally(() => { sending = null; });
}

/* ---------- pieces ---------- */
const ICON = {
  overview: '<path d="M4 5h16M4 12h10M4 19h16M18 9v6"/>', purchases: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>', add: '<path d="M12 5v14M5 12h14"/>',
  months: '<path d="M5 20V10M12 20V4M19 20v-7"/>', settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>'
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const cat = id => S.cfg.categories.find(c => c.id === id);
const groupName = id => { const g = S.cfg.groups.find(x => x.id === id); return g ? g[S.lang] : ''; };
// "Vuilniszakken" and "Overige" occur in more than one group; add the group where the name alone is not clear.
const catName = id => { const c = cat(id); if (!c) return '?'; return S.cfg.categories.some(x => x.id !== id && x.name === c.name) || S.cfg.groups.some(g => g.id !== c.group && g[S.lang] === c.name) ? `${c.name} (${groupName(c.group).toLowerCase()})` : c.name; };
function toast(s) { const e = $('#toast'); e.textContent = s; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3500); }
const TABS = [['overview', 'Overview'], ['purchases', 'Purchases'], ['add', 'Add'], ['months', 'Months'], ['settings', 'Settings']];
const nav = on => `<nav><div>${TABS.map(([k, n]) => `<a href="#/${k}" class="${k}" ${k === on ? 'aria-current="page"' : ''} ${k === 'add' ? `aria-label="${t('New purchase')}"` : ''}>${k === 'add' ? `<span>${icon(k)}</span>` : icon(k) + t(n)}</a>`).join('')}</div></nav>`;
const monthBar = () => `<header class="bar monthbar"><button class="icon" data-a="month" data-n="-1" aria-label="${t('Previous month')}">${icon('prev')}</button><h1>${esc(monthName(S.month))}</h1><button class="icon" data-a="month" data-n="1" aria-label="${t('Next month')}">${icon('next')}</button></header>`;
const head = (title, back) => `<header class="bar">${back ? `<a class="icon" href="${back}" aria-label="${t('Back')}">${icon('prev')}</a>` : ''}<h1>${title}</h1></header>`;
function notices() {
  const wait = S.outbox.filter(p => !p.error).length;
  return (S.offline ? `<p class="note">${t('No connection to the NAS. You see the last known figures.')}</p>` : '')
    + (wait ? `<div class="note"><span>${wait === 1 ? t('1 purchase waits for a connection.') : t('{n} purchases wait for a connection.', { n: wait })}</span><button data-a="flush">${t('Send now')}</button></div>` : '')
    + S.outbox.filter(p => p.error).map(p => `<div class="note"><span class="bad">${t('The NAS refused this purchase: {e}', { e: esc(errText({ message: p.error })) })}</span><button data-a="fix" data-id="${p.id}">${t('Edit purchase')}</button><button data-a="discard" data-id="${p.id}">${t('Discard')}</button></div>`).join('');
}
const toCheck = n => (n.length ? `<div class="note"><span>${n.length === 1 ? t('1 receipt to check.') : t('{n} receipts to check.', { n: n.length })}</span><button data-a="scan" data-id="${n[0].id}">${t('Check')}</button></div>` : '');
const PARTS = [['eat', 'Food'], ['drink', 'Drinks'], ['house', 'Housekeeping'], ['animals', 'Animals']];

/* ---------- pages ---------- */
const pages = {
  async overview() {
    const [v, scans] = await Promise.all([read('/api/month?m=' + S.month, 'month.' + S.month), read('/api/scans', 'scans')]), T = v.totals, over = v.left < 0;
    const whenKey = v.state === 'future' ? 'for the {n} days of this month' : S.cfg.countToday ? (v.days === 1 ? 'for today, the last day' : 'for {n} days, today included') : (v.days === 1 ? 'for the last day after today' : 'for the {n} days after today');
    const perDay = v.perDay !== null && !over;
    const big = perDay ? `<b>${euro(v.perDay)}</b><span>${t('per day')}, ${t(whenKey, { n: v.days })}</span>`
      : `<b class="${over ? 'bad' : ''}">${euro(Math.abs(v.left))}</b><span>${over ? t('over budget') : t('left at the end of the month')}</span>`;
    const whole = Math.max(v.budget, T.all, 1);
    const strip = PARTS.map(([k]) => (T[k] > 0 ? `<i class="${k}" style="flex:${T[k] / whole * 100} 0 0"></i>` : '')).join('')
      + (v.left > 0 ? `<div class="slips ${v.days > 15 ? 'many' : ''}" style="flex:${v.left / whole * 100} 0 0">${'<i></i>'.repeat(Math.max(1, v.days))}</div>` : '');
    const groups = S.cfg.groups.map(g => {
      const rows = v.categories.filter(c => cat(c.id)?.group === g.id);
      return !rows.length ? '' : `<h2>${esc(g[S.lang])}</h2><div class="ledger">${rows.map(c => {
        const k = cat(c.id); let lim = '';
        if (c.limit !== null) {
          const room = c.limit + c.carry, d = room - c.spent;
          lim = `<small class="${d < 0 ? 'bad' : ''}">${t(d < 0 ? '{a} over limit {b}' : '{a} left of limit {b}', { a: euro(Math.abs(d)), b: euro(room) })}${c.carry ? `, ${t('{a} carried over', { a: euro(c.carry) })}` : ''}</small><span class="meter"><i class="${d < 0 ? 'full' : ''}" style="width:${Math.max(0, Math.min(100, room ? c.spent / room * 100 : 100))}%"></i></span>`;
        }
        return `<button class="row ${c.spent ? '' : 'zero'}" data-a="cat" data-id="${c.id}"><span class="t">${esc(k.name)}${lim}</span><span class="num">${euro(c.spent)}</span>${g.id === 'food' ? `<span class="band ${k.colour}"${k.colour ? ` role="img" aria-label="${t(k.colour)}"` : ''}></span>` : ''}</button>`;
      }).join('')}</div>`;
    }).join('');
    const scale = ['green', 'orange', 'red'], sc = scale.reduce((a, k) => a + Math.max(0, T[k]), 0);
    return monthBar() + notices() + toCheck(scans) + `<section class="day">${big}</section>
      <div class="strip" aria-hidden="true">${strip}</div>
      <p style="margin-bottom:10px">${t(over ? '{a} over the budget of {b}' : '{a} left of {b}', { a: euro(Math.abs(v.left)), b: euro(v.budget) })}</p>
      <ul class="legend">${PARTS.filter(([k]) => T[k]).map(([k, n]) => `<li><i class="${k}"></i>${t(n)}</li>`).join('')}${v.left > 0 ? `<li><i class="left"></i>${t('Left')}</li>` : ''}</ul>
      ${groups}
      ${sc ? `<h2>${t('Balance of your food')}</h2><div class="split" aria-hidden="true">${scale.map(k => (T[k] > 0 ? `<i class="${k}" style="flex:${T[k]} 0 0"></i>` : '')).join('')}</div>
        <ul class="legend">${scale.map(k => `<li><i class="${k}"></i>${t(k)} ${Math.round(Math.max(0, T[k]) / sc * 100)}%, ${euro(T[k])}</li>`).join('')}</ul>` : ''}
      <h2>${t('Totals')}</h2><div class="ledger">${PARTS.map(([k, n]) => `<div class="row"><span class="t">${t('Total ' + n.toLowerCase())}</span><span class="num">${euro(T[k])}</span></div>`).join('')}
        <div class="row sum"><span class="t">${t('Total')}</span><span class="num">${euro(T.all)}</span></div>
        ${v.perDay !== null ? `<div class="row sum"><span class="t">${t('Left per day')}</span><span class="num ${over ? 'bad' : ''}">${euro(v.perDay)}</span></div>` : ''}</div>`;
  },

  async purchases() {
    const scans = await read('/api/scans', 'scans');
    const waiting = scans.length ? `<h2>${t('Receipts to check')}</h2><div class="ledger">${scans.map(s => `<button class="row" data-a="scan" data-id="${s.id}"><span class="t">${esc(s.shop || t('Receipt'))}<small>${s.date ? esc(dayName(s.date)) : t('no date found')}</small></span><span class="num">${s.total === null ? '' : euro(s.total)}</span></button>`).join('')}</div>` : '';
    return `${monthBar()}${notices()}${waiting}<label class="field" style="margin-top:8px"><span hidden>${t('Search all months')}</span><input type="search" id="q" placeholder="${t('Search all months')}" aria-label="${t('Search all months')}" value="${esc(S.q || '')}" autocomplete="off"></label><div id="list">${await list()}</div>`;
  },

  async add() {
    const d = S.draft ||= fresh();
    const total = d.lines.reduce((a, l) => a + (parse(l.v) || 0) * (l.back ? -1 : 1), 0);
    const on = d.lines[d.on];
    return head(t(d.id ? 'Edit purchase' : 'New purchase')) + `<form data-f="purchase" novalidate>
      ${d.lines.map((l, i) => { const c = cat(l.cat); return `<div class="line ${i === d.on ? 'on' : ''}" data-line="${i}"><div class="top"><span class="eur">${l.back ? '−' : ''}€</span>
        <input id="amt${i}" data-i="${i}" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(l.v)}" aria-label="${t('Amount')} ${i + 1}">
        ${d.lines.length > 1 ? `<button type="button" class="icon" data-a="rmline" data-i="${i}" aria-label="${t('Remove this product')}">${icon('x')}</button>` : ''}</div>
        ${l.descr ? `<p class="small soft">${esc(l.descr)}</p>` : ''}
        <div class="under"><button type="button" class="cat ${c ? '' : 'none'}" data-a="online" data-i="${i}">${c ? `<i class="${c.colour}" ${c.colour ? '' : 'hidden'}></i>${esc(catName(l.cat))}` : t('Choose a category')}</button>
        <label class="check"><input type="checkbox" data-a="back" data-i="${i}" ${l.back ? 'checked' : ''}>${t('Money back')}</label></div></div>`; }).join('')}
      <button type="button" class="link" data-a="addline">${icon('add')}${t('Add another product')}</button>
      <div class="chips">${S.cfg.groups.map(g => `<h2>${esc(g[S.lang])}</h2><div>${S.cfg.categories.filter(c => c.group === g.id && (!c.archived || c.id === on.cat)).map(c => `<button type="button" class="chip" data-a="pick" data-id="${c.id}" aria-pressed="${on.cat === c.id}"><i class="${c.colour}"></i>${esc(c.name)}</button>`).join('')}</div>`).join('')}</div>
      <div class="pair" style="margin-top:24px"><label class="field"><span>${t('Date')}</span><input type="date" name="date" required value="${d.date}"></label>
      <label class="field"><span>${t('Shop')} <em>${t('optional')}</em></span><input name="shop" list="shops" maxlength="60" autocomplete="off" value="${esc(d.shop)}"></label></div>
      <datalist id="shops">${S.cfg.shops.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      <label class="field" style="margin-top:0"><span>${t('Note')} <em>${t('optional')}</em></span><input name="note" maxlength="200" autocomplete="off" value="${esc(d.note)}"></label>
      <p class="err" role="alert"></p>
      <div class="savebar"><button class="btn" id="save">${total ? t('Save {a}', { a: euro(total) }) : t('Save')}</button></div>
      ${d.id ? `<button type="button" class="btn warn" data-a="delpurchase">${t('Delete purchase')}</button>` : ''}</form>`;
  },

  async scan(id) {
    if (S.rev?.id !== id) {
      const r = await api('GET', '/api/scans/' + id);
      S.rev = { ...r, date: r.date || '', lines: r.lines.map(l => ({ descr: l.descr, v: l.cents ? signed(l.cents) : '', cat: l.cat, doubt: !!l.doubt })) };
    }
    const r = S.rev, img = `/api/scans/${r.id}/image`;
    const options = cur => S.cfg.groups.map(g => `<optgroup label="${esc(g[S.lang])}">${S.cfg.categories.filter(c => c.group === g.id && (!c.archived || c.id === cur)).map(c => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('');
    return head(t(r.purchase ? 'Edit purchase' : 'Check receipt'), '#/purchases') + `<div class="review"><details class="paper" ${matchMedia('(min-width: 900px)').matches ? 'open' : ''}><summary class="link">${t('Show receipt')}</summary><button type="button" class="pic" data-a="zoom" aria-label="${t('Zoom in or out')}"><img src="${img}" alt="${t('Scan of the receipt')}"></button></details>
      <form data-f="scan" novalidate>
      ${r.doubles.length ? `<p class="note bad">${t('There is already a purchase of {a} on this date. Is this the same receipt?', { a: euro(r.total) })}</p>` : ''}
      <div class="pair"><label class="field"><span>${t('Shop')}</span><input name="shop" list="shops" maxlength="60" autocomplete="off" value="${esc(r.shop)}"></label><label class="field"><span>${t('Date')}${r.date ? '' : ` <em class="bad">${t('not found')}</em>`}</span><input type="date" name="date" value="${r.date}"></label></div>
      <datalist id="shops">${S.cfg.shops.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <div class="ledger items">${r.lines.map((l, i) => `<div class="item ${l.doubt || !l.cat ? 'doubt' : ''}"><input class="d" data-i="${i}" data-k="descr" aria-label="${t('Product')}" autocomplete="off" maxlength="120" value="${esc(l.descr)}"><input class="v" data-i="${i}" data-k="v" aria-label="${t('Amount')}" autocomplete="off" value="${esc(l.v)}">
        <select data-i="${i}" data-a="linecat" aria-label="${t('Category')}"><option value="" ${l.cat ? 'hidden' : 'selected'}>${t('Choose a category')}</option>${options(l.cat)}</select><button type="button" class="icon" data-a="rmitem" data-i="${i}" aria-label="${t('Remove this product')}">${icon('x')}</button></div>`).join('')}</div>
      <button type="button" class="link" data-a="additem">${icon('add')}${t('Add another product')}</button>
      <p class="err" role="alert"></p>
      <div class="savebar"><p id="sum" class="small">${sumText()}</p><button class="btn">${t('Save')}</button></div>
      ${r.purchase ? `<button type="button" class="btn warn" data-a="delscanned">${t('Delete purchase')}</button>` : `<button type="button" class="btn warn" data-a="dropscan">${t('Discard receipt')}</button>`}${r.readings ? `<details class="raw"><summary class="link">${t('Recognised text')}</summary><pre>${esc(r.readings.map(x => `== ${x.name}: ${x.lines}, ${signed(x.sum)} / ${x.total === null ? '?' : signed(x.total)}\n${x.text.join('\n')}`).join('\n\n'))}</pre></details>` : ''}</form></div>`;
  },

  async months() {
    const ms = await read('/api/months', 'months');
    const max = Math.max(1, ...ms.map(m => Math.max(m.budget, m.totals.all)));
    const i = ms.findIndex(m => m.month === S.month), cur = i < 0 ? null : ms[i], before = i < 0 ? [] : ms.slice(i + 1, i + 7);
    const rows = cur ? S.cfg.categories.filter(c => cur.spent[c.id] || before.some(b => b.spent[c.id])) : [];
    const short = m => monthName(m, { month: 'short', year: '2-digit' });
    return head(t('Months')) + notices() + (ms.length ? `<div class="ledger">${ms.map(m => { const d = m.budget - m.totals.all; return `<button class="mrow" data-a="open" data-m="${m.month}"><p><b class="cap">${esc(monthName(m.month))}</b><b>${euro(m.totals.all)}</b></p>
      <span class="track" aria-hidden="true"><span style="width:${m.totals.all / max * 100}%">${PARTS.map(([k]) => (m.totals[k] > 0 ? `<i class="${k}" style="flex:${m.totals[k]} 0 0"></i>` : '')).join('')}</span><i class="mark" style="left:calc(${m.budget / max * 100}% - 2px)"></i></span>
      <p class="small soft"><span>${t('Budget')} ${euro(m.budget)}</span><span class="${d < 0 ? 'bad' : ''}">${euro(Math.abs(d))} ${t(d < 0 ? 'over' : 'under')}</span></p></button>`; }).join('')}</div>` : `<p class="soft">${t('No figures yet.')}</p>`)
      + `<p style="margin-top:16px"><a class="btn line" href="#/opening">${t('Enter month totals')}</a></p><p class="small soft" style="margin-top:8px">${t('For a month without separate purchases, such as a month from your old sheet.')}</p>`
      + (cur && before.length ? `<h2>${t('Compare by category')}</h2><div class="scroll" tabindex="0"><table><thead><tr><th></th><th>${esc(short(cur.month))}</th><th>${esc(short(before[0].month))}</th>${before.length > 1 ? `<th>${t('Average before')}</th>` : ''}</tr></thead><tbody>
        ${rows.map(c => `<tr><th scope="row">${esc(catName(c.id))}</th><td>${euro(cur.spent[c.id] || 0)}</td><td>${euro(before[0].spent[c.id] || 0)}</td>${before.length > 1 ? `<td>${euro(before.reduce((a, b) => a + (b.spent[c.id] || 0), 0) / before.length)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '');
  },

  async opening() {
    const m = S.openM ||= shift(today().slice(0, 7), -1);
    const now = (await api('GET', '/api/purchases?m=' + m)).find(p => p.kind === 'opening');
    const val = id => { const l = now?.lines.find(x => x.cat === id); return l ? (l.cents < 0 ? '-' : '') + plain(Math.abs(l.cents)) : ''; };
    const [y, mm] = m.split('-'), thisY = +today().slice(0, 4);
    return head(t('Enter month totals'), '#/months') + `<form data-f="opening" novalidate><div class="pair" style="margin-top:12px"><label class="field"><span>${t('Month')}</span><select name="mm" data-a="openm">${Array.from({ length: 12 }, (_, i) => `<option value="${pad(i + 1)}" ${+mm === i + 1 ? 'selected' : ''}>${esc(monthName(`2026-${pad(i + 1)}`, { month: 'long' }))}</option>`).join('')}</select></label>
      <label class="field"><span>&nbsp;</span><select name="y" data-a="openm" aria-label="${t('Month')}">${Array.from({ length: 8 }, (_, i) => thisY - i).map(x => `<option ${+y === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
      <p class="small soft">${t('These totals are added to the purchases of that month.')}</p>
      ${S.cfg.groups.map(g => `<h2>${esc(g[S.lang])}</h2><div class="ledger">${S.cfg.categories.filter(c => c.group === g.id && (!c.archived || val(c.id))).map(c => `<label class="row" style="align-items:center"><span class="t">${esc(c.name)}</span><input style="width:120px;height:44px;margin:4px 8px;text-align:right;flex:none" data-cat="${c.id}" inputmode="decimal" placeholder="0,00" autocomplete="off" value="${val(c.id)}"></label>`).join('')}</div>`).join('')}
      <p class="err" role="alert"></p><div class="savebar"><button class="btn">${t('Save')}</button></div></form>`;
  },

  async settings() {
    const c = S.cfg, b = (await read('/api/month?m=' + today().slice(0, 7), 'month.' + today().slice(0, 7))).budget;
    return head(t('Settings')) + notices() + `<form data-f="budget" novalidate><label class="field"><span>${t('Monthly budget')}</span><input name="budget" inputmode="decimal" autocomplete="off" value="${plain(b)}"></label>
      <p class="small soft" style="margin:-8px 0 12px">${t('A new budget applies from this month onwards.')}</p><p class="err" role="alert"></p><button class="btn">${t('Save')}</button></form>
      <label class="check" style="margin-top:12px"><input type="checkbox" data-a="counttoday" ${c.countToday ? 'checked' : ''}>${t('Include today in "Left per day"')}</label>
      <h2>${t('Categories')}</h2>${c.groups.map(g => `<p class="soft" style="margin:16px 0 6px">${esc(g[S.lang])}</p><div class="ledger">${c.categories.filter(x => x.group === g.id).map(x => `<a class="row" style="color:inherit;text-decoration:none" href="#/category/${x.id}"><span class="t">${esc(x.name)}${x.archived ? `<small>${t('hidden')}</small>` : ''}</span><span class="band ${x.colour}"></span></a>`).join('')}</div>`).join('')}
      <p style="margin-top:16px"><a class="btn line" href="#/category/new">${t('Add a category')}</a></p>
      <h2>${t('People')}</h2><div class="ledger">${c.users.map(u => `<div class="row" style="align-items:center"><span class="t">${esc(u.name)}${u.id === c.me.id ? ` <span class="soft">(${t('you')})</span>` : ''}</span>${u.id === c.me.id ? '' : `<button class="link bad" style="padding:0 12px" data-a="deluser" data-id="${u.id}" data-name="${esc(u.name)}">${t('Remove')}</button>`}</div>`).join('')}</div>
      <p style="margin-top:16px"><a class="btn line" href="#/person">${t('Add a person')}</a></p>
      <label class="field"><span>${t('Language')}</span><select data-a="lang"><option value="nl" ${S.lang === 'nl' ? 'selected' : ''}>Nederlands</option><option value="en" ${S.lang === 'en' ? 'selected' : ''}>English</option></select></label>
      <p><a class="btn line" href="#/password">${t('Change password')}</a></p>
      <h2>${t('Data')}</h2><a class="btn line" href="/api/export.csv" download>${t('Export to CSV')}</a><button class="btn line" data-a="logout">${t('Sign out')}</button>
      <p class="small soft" style="margin-top:20px">${t('Version {v}', { v: esc(c.version) })}</p>`;
  },

  async category(id) {
    const n = id === 'new', c = n ? { name: '', group: 'food', colour: '', drink: 0, archived: 0 } : cat(id);
    if (!c) { location.hash = '#/settings'; return ''; }
    const v = n ? null : (await api('GET', '/api/month?m=' + today().slice(0, 7))).categories.find(x => x.id === id);
    S.catLimit = v; // a hidden category without purchases has no figures this month
    return head(t(n ? 'New category' : 'Edit category'), '#/settings') + `<form data-f="category" data-id="${id}" novalidate>
      <label class="field"><span>${t('Name')}</span><input name="name" maxlength="80" autocomplete="off" value="${esc(c.name)}"></label>
      ${n ? `<label class="field"><span>${t('Group')}</span><select name="group" data-a="grp">${S.cfg.groups.map(g => `<option value="${g.id}">${esc(g[S.lang])}</option>`).join('')}</select></label>` : ''}
      <div id="food" ${c.group === 'food' ? '' : 'hidden'}><label class="field"><span>${t('Colour')}</span><select name="colour">${['', 'green', 'orange', 'red'].map(k => `<option value="${k}" ${c.colour === k ? 'selected' : ''}>${t(k || 'no colour')}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" name="drink" ${c.drink ? 'checked' : ''}>${t('Counts as a drink')}</label></div>
      <label class="field"><span>${t('Monthly limit')} <em>${t('optional')}</em></span><input name="limit" inputmode="decimal" autocomplete="off" value="${v && v.limit !== null ? plain(v.limit) : ''}"></label>
      <label class="check"><input type="checkbox" name="rollover" ${v?.rollover ? 'checked' : ''}>${t('Carry what is left into the next month')}</label>
      ${n ? '' : `<label class="check"><input type="checkbox" name="archived" ${c.archived ? 'checked' : ''}>${t('Hide this category')}</label>`}
      <p class="err" role="alert"></p><button class="btn">${t('Save')}</button>
      ${n ? '' : `<div class="pair" style="margin-top:12px"><button type="button" class="btn line" data-a="move" data-up="1" data-id="${id}">${t('Move up')}</button><button type="button" class="btn line" data-a="move" data-id="${id}">${t('Move down')}</button></div><button type="button" class="btn warn" style="margin-top:12px" data-a="delcat" data-id="${id}">${t('Delete category')}</button>`}</form>`;
  },
  async person() {
    return head(t('Add a person'), '#/settings') + `<form data-f="person" novalidate>${personFields('')}<label class="field"><span>${t('Language')}</span><select name="lang"><option value="nl">Nederlands</option><option value="en">English</option></select></label><p class="err" role="alert"></p><button class="btn">${t('Add a person')}</button></form>`;
  },
  async password() {
    return head(t('Change password'), '#/settings') + `<form data-f="password" novalidate><input name="username" autocomplete="username" value="${esc(S.cfg.me.name)}" hidden><label class="field"><span>${t('Current password')}</span><input type="password" name="current" autocomplete="current-password"></label>
      <label class="field"><span>${t('New password')} <em>${t('At least 8 characters')}</em></span><input type="password" name="password" autocomplete="new-password"></label><p class="err" role="alert"></p><button class="btn">${t('Change password')}</button></form>`;
  }
};
const personFields = who => `<label class="field"><span>${t(who || 'Name')}</span><input name="name" maxlength="40" autocomplete="username" autocapitalize="words"></label><label class="field"><span>${t('Password')} <em>${t('At least 8 characters')}</em></span><input type="password" name="password" autocomplete="new-password"></label>`;
const fresh = () => ({ id: null, lines: [{ v: '', cat: null, back: false, descr: '' }], on: 0, date: S.month && S.month !== today().slice(0, 7) ? S.month + '-01' : today(), shop: '', note: '' });

// Amounts on a receipt can be negative.
const signed = c => (c < 0 ? '-' : '') + plain(Math.abs(c));
const parseSigned = v => { const x = String(v).trim(), n = parse(x.replace(/^[-−]/, '')); return n === null ? null : /^[-−]/.test(x) ? -n : n; };
function sumText() {
  const r = S.rev, sum = r.lines.reduce((a, l) => a + (parseSigned(l.v) || 0), 0);
  if (r.total === null) return `<b>${t('Sum {a}', { a: euro(sum) })}</b> <span class="soft">${t('No total found on the receipt.')}</span>`;
  return sum === r.total ? `<b>${t('Sum {a}', { a: euro(sum) })}</b> <span class="soft">${t('This is the same as the total on the receipt.')}</span>`
    : `<b class="bad">${t('Sum {a}', { a: euro(sum) })}</b> <span class="bad">${t('The receipt says {b}. The difference is {c}.', { b: euro(r.total), c: euro(r.total - sum) })}</span>`;
}

async function list() {
  let ps = S.q ? await api('GET', '/api/purchases?q=' + encodeURIComponent(S.q)) : await read('/api/purchases?m=' + S.month, 'list.' + S.month);
  let top = '';
  if (S.cat && !S.q) { ps = ps.filter(p => p.lines.some(l => l.cat === S.cat)); top = `<div class="note"><span>${t('Only {c}', { c: esc(catName(S.cat)) })}</span><button data-a="allcats">${t('Show all')}</button></div>`; }
  S.list = ps;
  if (!ps.length) return top + `<p class="soft" style="padding:16px 0">${S.q ? t('Nothing found. Search for a shop, a product, a note or a category.') : t('No purchases in this month yet.')}</p>`;
  const sum = p => p.lines.filter(l => S.q || !S.cat || l.cat === S.cat).reduce((a, l) => a + l.cents, 0);
  let day = '', out = '';
  const row = p => {
    const names = [...new Set(p.lines.map(l => catName(l.cat)))], open = p.kind === 'opening';
    const sub = open ? t('entered as one amount per category') : names.slice(0, 2).join(', ') + (names.length > 2 ? ' ' + t('and {n} more', { n: names.length - 2 }) : '');
    return `<button class="row" data-a="${open ? 'editopen' : 'edit'}" data-id="${p.id}"><span class="t">${open ? t('Month totals') : esc(p.shop || names[0])}<small>${esc(open || p.shop || names.length > 1 ? sub : p.note || (p.person ? t('by {p}', { p: p.person }) : ''))}</small></span><span class="num">${euro(sum(p))}</span></button>`;
  };
  for (const p of ps.filter(p => p.kind !== 'opening')) {
    if (p.date !== day) { out += `${day ? '</div>' : ''}<h2 class="cap">${esc(dayName(p.date))}${S.q ? ' ' + p.date.slice(0, 4) : ''}</h2><div class="ledger">`; day = p.date; }
    out += row(p);
  }
  if (day) out += '</div>';
  const op = ps.find(p => p.kind === 'opening');
  return top + out + (op ? `<h2>${t('Month totals')}</h2><div class="ledger">${row(op)}</div>` : '');
}

function welcome() {
  const s = S.session, seed = s.seed;
  return `<div class="page"><div class="brand"><img src="/icons/icon.svg" alt=""><h1>${s.setup ? t('Set up Tally') : 'Tally'}</h1></div>
    ${s.setup ? `<p>${t('Make your own sign-in first. You can add another person in Settings.')}</p><form data-f="setup" novalidate>${personFields('Your name')}
      <label class="field"><span>${t('Monthly budget')}</span><input name="budget" inputmode="decimal" autocomplete="off" value="${seed ? plain(seed.budget) : ''}"></label>
      ${seed ? `<label class="check"><input type="checkbox" name="useSeed" checked>${t('Start with your figures for {m} ({a})', { m: monthName(seed.month), a: euro(seed.total) })}</label>` : ''}
      <p class="err" role="alert"></p><button class="btn">${t('Start')}</button></form>`
    : `<form data-f="login" novalidate><label class="field"><span>${t('Name')}</span><input name="name" autocomplete="username" autocapitalize="words"></label><label class="field"><span>${t('Password')}</span><input type="password" name="password" autocomplete="current-password"></label><p class="err" role="alert"></p><button class="btn">${t('Sign in')}</button></form>`}
    <p style="margin-top:16px"><button class="link" data-a="wlang">${S.lang === 'nl' ? 'English' : 'Nederlands'}</button></p></div>`;
}

/* ---------- drawing ---------- */
let turn = 0, shown = '';
async function render() {
  const me = ++turn;
  try {
    if (!S.cfg) {
      if (!S.session) {
        try { S.session = await api('GET', '/api/session'); } catch (e) { if (!e.offline || !store.get('cfg', null)) throw e; S.session = { me: store.get('cfg').me }; }
      }
      if (me !== turn) return;
      if (!S.session.me) { document.documentElement.lang = S.lang; root.innerHTML = welcome(); shown = ''; return; }
      await config();
    }
    S.month ||= today().slice(0, 7);
    const [name, arg] = location.hash.replace(/^#\/?/, '').split('/'), page = pages[name] ? name : 'overview';
    const html = await pages[page](arg);
    if (me !== turn) return;
    root.innerHTML = `<main class="page ${page === 'scan' ? 'wide' : ''}">${html}</main>${nav({ scan: 'purchases', opening: 'months', category: 'settings', person: 'settings', password: 'settings' }[page] || page)}`;
    if (shown !== location.hash) { scrollTo(0, 0); if (page === 'add' && !S.draft.id) $('#amt0')?.focus(); }
    shown = location.hash;
  } catch (e) {
    if (me !== turn || e.message === 'signed-out') return;
    root.innerHTML = `<main class="page"><p style="margin:32px 0 16px">${esc(errText(e))}</p><button class="btn" data-a="retry">${t('Try again')}</button></main>${S.cfg ? nav('') : ''}`;
    shown = '';
  }
}
const go = h => { if (location.hash === h) render(); else location.hash = h; };
// Redraw the entry form but keep the cursor where it was.
async function redraw(focus) { const y = scrollY; await render(); scrollTo(0, y); if (focus) $(focus)?.focus({ preventScroll: true }); }

/* ---------- actions ---------- */
const act = {
  month(e) { S.month = shift(S.month, +e.dataset.n); S.q = ''; render(); },
  open(e) { S.month = e.dataset.m; go('#/overview'); },
  cat(e) { S.cat = e.dataset.id; S.q = ''; S.keepCat = true; go('#/purchases'); },
  allcats() { S.cat = null; render(); },
  retry() { S.session = null; render(); },
  async flush() { await flush(); render(); },
  fix(e) { const p = S.outbox.find(x => x.id === e.dataset.id); S.draft = { id: p.id, date: p.date, shop: p.shop, note: p.note, on: 0, lines: p.lines.map(l => ({ v: plain(Math.abs(l.cents)), back: l.cents < 0, cat: l.cat, descr: l.descr })) }; go('#/add'); },
  discard(e) { if (!confirm(t('Discard this purchase?'))) return; S.outbox = S.outbox.filter(x => x.id !== e.dataset.id); keepOutbox(); render(); },
  edit(e) {
    const p = S.list.find(x => x.id === e.dataset.id);
    if (p.scan) { S.rev = null; return go('#/scan/' + p.scan); }
    S.draft = { id: p.id, date: p.date, shop: p.shop, note: p.note, on: 0, lines: p.lines.map(l => ({ v: plain(Math.abs(l.cents)), back: l.cents < 0, cat: l.cat, descr: l.descr })) };
    go('#/add');
  },
  scan(e) { S.rev = null; go('#/scan/' + e.dataset.id); },
  zoom(e) { e.classList.toggle('big'); },
  additem() { S.rev.lines.push({ descr: '', v: '', cat: null, doubt: false }); redraw(`.item:last-child .d`); },
  rmitem(e) { S.rev.lines.splice(+e.dataset.i, 1); redraw(); },
  async dropscan() { if (!confirm(t('Discard this receipt? The scan is deleted.'))) return; await api('DELETE', '/api/scans/' + S.rev.id); S.rev = null; toast(t('Deleted')); nextScan(); },
  async delscanned() { if (!confirm(t('Delete this purchase?'))) return; await api('DELETE', '/api/purchases/' + S.rev.purchase); S.rev = null; toast(t('Deleted')); go('#/purchases'); },
  editopen(e) { S.openM = S.list.find(x => x.id === e.dataset.id).date.slice(0, 7); go('#/opening'); },
  online(e) { S.draft.on = +e.dataset.i; redraw(); },
  pick(e) { S.draft.lines[S.draft.on].cat = e.dataset.id; redraw(`[data-a=pick][data-id="${e.dataset.id}"]`); },
  async addline() { const d = S.draft; d.lines.push({ v: '', cat: null, back: false, descr: '' }); d.on = d.lines.length - 1; await render(); const i = $('#amt' + d.on); i.scrollIntoView({ block: 'center' }); i.focus(); },
  rmline(e) { const d = S.draft; d.lines.splice(+e.dataset.i, 1); d.on = Math.min(d.on, d.lines.length - 1); redraw(); },
  async delpurchase() { if (!confirm(t('Delete this purchase?'))) return; const id = S.draft.id; await api('DELETE', '/api/purchases/' + id); S.outbox = S.outbox.filter(x => x.id !== id); keepOutbox(); S.draft = null; toast(t('Deleted')); go('#/purchases'); },
  async deluser(e) { if (!confirm(t('Remove {p}? Their purchases stay.', { p: e.dataset.name }))) return; await api('DELETE', '/api/users/' + e.dataset.id); await config(); render(); },
  async move(e) { await api('POST', `/api/categories/${e.dataset.id}/move`, { up: !!e.dataset.up }); await config(); toast(t('Saved')); },
  async delcat(e) { if (!confirm(t('Delete this category?'))) return; await api('DELETE', '/api/categories/' + e.dataset.id); await config(); toast(t('Deleted')); go('#/settings'); },
  async logout() { await api('POST', '/api/logout', {}); store.clear(); S.cfg = S.session = S.draft = null; S.month = null; location.hash = ''; render(); },
  wlang() { S.lang = S.lang === 'nl' ? 'en' : 'nl'; store.set('lang', S.lang); render(); }
};
async function nextScan() { const n = await api('GET', '/api/scans'); go(n.length ? '#/scan/' + n[0].id : '#/overview'); }
const change = {
  linecat(e) { const l = S.rev.lines[+e.dataset.i]; l.cat = e.value || null; l.doubt = false; e.closest('.item').classList.toggle('doubt', !l.cat); },
  back(e) { S.draft.lines[+e.dataset.i].back = e.checked; redraw(`[data-a=back][data-i="${e.dataset.i}"]`); },
  async counttoday(e) { await api('PUT', '/api/settings', { countToday: e.checked }); await config(); toast(t('Saved')); },
  async lang(e) { await api('PUT', '/api/me', { lang: e.value }); await config(); render(); },
  openm(e) { const f = e.form; S.openM = `${f.y.value}-${f.mm.value}`; render(); },
  grp(e) { $('#food').hidden = e.value !== 'food'; }
};
const submit = {
  async scan(f) {
    const r = S.rev, lines = r.lines.filter(l => l.descr.trim() || l.v.trim());
    const bad = lines.find(l => !parseSigned(l.v)), none = lines.find(l => !l.cat);
    const focus = (l, q) => f.querySelectorAll('.item')[r.lines.indexOf(l)]?.querySelector(q)?.focus();
    if (!lines.length || bad) { focus(bad, '.v'); throw new Error(t('Enter an amount for each product, for example 12,50.')); }
    if (none) { focus(none, 'select'); throw new Error(t('Choose a category for each product.')); }
    if (!f.date.value) throw { message: 'date', status: 400 };
    const sum = lines.reduce((a, l) => a + parseSigned(l.v), 0);
    if (r.total !== null && sum !== r.total && !confirm(t('The sum is not the same as the total on the receipt. Save anyway?'))) return;
    await api('PUT', '/api/purchases/' + (r.purchase || r.id), { scan: r.id, date: f.date.value, shop: f.shop.value.trim(), note: r.note, lines: lines.map(l => ({ cat: l.cat, cents: parseSigned(l.v), descr: l.descr })) });
    toast(t('Saved')); S.month = f.date.value.slice(0, 7); const edit = r.purchase; S.rev = null;
    if (edit) go('#/purchases'); else await nextScan();
  },
  async purchase(f) {
    const d = S.draft, lines = d.lines.filter((l, i) => i === 0 || l.v.trim() || l.cat);
    if (lines.some(l => !parse(l.v))) throw new Error(t('Enter an amount for each product, for example 12,50.'));
    if (lines.some(l => !l.cat)) throw new Error(t('Choose a category for each product.'));
    if (!f.date.value) throw { message: 'date', status: 400 };
    const p = { id: d.id || uid(), date: f.date.value, shop: f.shop.value.trim(), note: f.note.value.trim(), lines: lines.map(l => ({ cat: l.cat, cents: parse(l.v) * (l.back ? -1 : 1), descr: l.descr })) };
    S.outbox = S.outbox.filter(x => x.id !== p.id);
    try { await api('PUT', '/api/purchases/' + p.id, p); keepOutbox(); toast(t('Saved')); } catch (e) {
      if (!e.offline) { d.id = d.id || null; throw e; }
      S.outbox.push(p);
      if (!keepOutbox()) { S.outbox.pop(); throw e; }
      toast(t('Saved on this phone. It goes to the NAS when there is a connection.'));
    }
    S.draft = null; S.month = p.date.slice(0, 7);
    if (p.shop && !S.cfg.shops.includes(p.shop)) S.cfg.shops.push(p.shop);
    go(d.id ? '#/purchases' : '#/overview');
  },
  async opening(f) {
    const amounts = {};
    for (const i of f.querySelectorAll('[data-cat]')) {
      const s = i.value.trim(); if (!s) continue;
      const v = parse(s.replace(/^[-−]/, '')); if (v === null) { i.focus(); throw { message: 'amount', status: 400 }; }
      amounts[i.dataset.cat] = /^[-−]/.test(s) ? -v : v;
    }
    await api('PUT', '/api/opening/' + S.openM, { amounts }); toast(t('Saved')); S.month = S.openM; go('#/months');
  },
  async budget(f) { const v = parse(f.budget.value); if (v === null) throw { message: 'amount', status: 400 }; await api('PUT', '/api/settings', { budget: v }); toast(t('Saved')); },
  async category(f) {
    const id = f.dataset.id, s = f.limit.value.trim(), limit = s ? parse(s) : null;
    if (s && limit === null) throw { message: 'amount', status: 400 };
    const b = { name: f.name.value, colour: f.colour.value, drink: f.drink.checked, limit, rollover: f.rollover.checked, archived: !!f.archived?.checked, group: f.group?.value };
    // f.name is the form's own field here, because the field called "name" replaces the property.
    await (id === 'new' ? api('POST', '/api/categories', b) : api('PUT', '/api/categories/' + id, b)); await config(); toast(t('Saved')); go('#/settings');
  },
  async person(f) { await api('POST', '/api/users', { name: f.elements.name.value, password: f.password.value, lang: f.lang.value }); await config(); toast(t('Saved')); go('#/settings'); },
  async password(f) { await api('PUT', '/api/me', { current: f.current.value, password: f.password.value }); toast(t('Saved')); go('#/settings'); },
  async setup(f) {
    const budget = parse(f.budget.value); if (budget === null) throw { message: 'amount', status: 400 };
    await api('POST', '/api/setup', { name: f.elements.name.value, password: f.password.value, lang: S.lang, budget, useSeed: !!f.useSeed?.checked }); S.session = null; await render();
  },
  async login(f) { await api('POST', '/api/login', { name: f.elements.name.value, password: f.password.value }); S.session = null; await render(); if (S.outbox.length && await flush()) render(); }
};
const say = e => (e.status || e.offline ? errText(e) : e.message);
root.addEventListener('click', async ev => {
  const e = ev.target.closest('[data-a]');
  if (!e || !act[e.dataset.a] || e.matches('input,select')) return;
  try { await act[e.dataset.a](e); } catch (x) { toast(say(x)); }
});
root.addEventListener('change', async ev => { const a = ev.target.dataset.a; if (change[a]) try { await change[a](ev.target); } catch (x) { toast(say(x)); render(); } });
root.addEventListener('focusin', ev => {
  if (!ev.target.id.startsWith('amt') || S.draft.on === +ev.target.dataset.i) return;
  S.draft.on = +ev.target.dataset.i;
  document.querySelectorAll('.line').forEach((l, i) => l.classList.toggle('on', i === S.draft.on));
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.id === S.draft.lines[S.draft.on].cat));
});
let typing;
root.addEventListener('input', ev => {
  const e = ev.target;
  if (e.id === 'q') { S.q = e.value.trim(); clearTimeout(typing); typing = setTimeout(async () => { const q = S.q; try { const h = await list(); if (q === S.q && $('#list')) $('#list').innerHTML = h; } catch (x) { toast(say(x)); } }, 250); return; }
  if (e.dataset.k && S.rev) { S.rev.lines[+e.dataset.i][e.dataset.k] = e.value; $('#sum').innerHTML = sumText(); return; }
  if (S.rev && e.closest('[data-f=scan]') && ['shop', 'date'].includes(e.name)) { S.rev[e.name] = e.value; return; }
  if (!S.draft || !e.closest('[data-f=purchase]')) return;
  if (e.id.startsWith('amt')) {
    S.draft.lines[+e.dataset.i].v = e.value;
    const sum = S.draft.lines.reduce((a, l) => a + (parse(l.v) || 0) * (l.back ? -1 : 1), 0);
    $('#save').textContent = sum ? t('Save {a}', { a: euro(sum) }) : t('Save');
  } else if (['date', 'shop', 'note'].includes(e.name)) S.draft[e.name] = e.value;
});
root.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target, err = f.querySelector('.err'), b = f.querySelector('.btn');
  if (b.disabled) return;
  err.textContent = ''; b.disabled = true;
  try { await submit[f.dataset.f](f); } catch (x) { err.textContent = say(x); err.scrollIntoView({ block: 'center' }); } finally { b.disabled = false; }
});
addEventListener('hashchange', () => {
  const h = location.hash;
  if (h !== '#/add' && S.draft?.id) S.draft = null;      // leaving an edit drops it; a new purchase stays ready
  if (!h.startsWith('#/scan/')) S.rev = null;
  if (h !== '#/purchases') S.q = '';
  if (h === '#/purchases' && !S.keepCat && shown !== '#/add') S.cat = null;
  S.keepCat = false;
  render();
});
// Coming back to the app: send what waits and show the figures the other person entered.
async function wake() { if (document.hidden || !S.cfg) return; if (S.outbox.length) await flush(); if (['', '#/', '#/overview'].includes(location.hash)) render(); }
addEventListener('visibilitychange', wake); addEventListener('online', wake);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
render().then(async () => { if (S.cfg && S.outbox.length && await flush()) render(); });
