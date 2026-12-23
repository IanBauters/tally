'use strict';
// Turns recognised text with positions into a shop, a date, product lines and a total.
// Input: [{ t: text, x, y, w, h }] in pixels of the receipt image, y downwards.
const C = require('./calc');

const SHOPS = [['Jumbo', /\bjumbo\b/], ['Albert Heijn', /albert\s*hei\s?j\s?n|\bah\.be\b/], ['Colruyt', /colruyt/], ['Bio-Planet', /bio-?\s?planet/], ['OKay', /\bokay\b/], ['Spar', /\bspar\b/],
  ['Delhaize', /delhaize/], ['Lidl', /\blidl\b/], ['ALDI', /\baldi\b/], ['Carrefour', /carrefour/], ['Intermarché', /intermarch/], ['Cru', /\bcru\b/], ['Kruidvat', /kruidvat/], ['Action', /\baction\b/],
  ['Tom&Co', /tom\s?&\s?co/], ['Maxi Zoo', /maxi\s?zoo/], ['AVEVE', /aveve/], ['Horta', /\bhorta\b/], ['Zooplus', /zooplus/], ['Hubo', /\bhubo\b/], ['Brico', /\bbrico\b/], ['Gamma', /\bgamma\b/], ['IKEA', /\bikea\b/],
  ['HEMA', /\bhema\b/], ['Decathlon', /decathlon/], ['Di', /\bdi\.be\b/], ['Medi-Market', /medi-?\s?market/], ['Dreamland', /dreamland/], ['Zeeman', /zeeman/]];

// First match wins, so the more specific words come first. "?" at the end: a guess to check.
const WORDS = [
  ['vlees', 'kiphaas|kipfilet'], ['zuivel', 'chocomel|cecemel'], ['eten-overige', 'soep|saus|ketchup|pesto'],
  ['dier-voeding', 'catisfaction|whiskas|felix|sheba|kattenvoer|kattensnack|hondenvoer|hondensnack|pedigree|friskies|purina|royal canin|legkorrel|legmeel|kippenvoer|kippengraan|gemengd graan|vogelvoer|konijnenvoer|brokjes|dentastix'],
  ['dier-bodem', 'kattenbak|kattenbakvulling|houtkrul|\\bstro\\b|hooi\\b|strooisel|bodembedek'],
  ['huis-zakken', 'vuilniszak|vuilzak|pmd.?zak|restafval|afvalzak'],
  ['afwas', 'afwas|vaatwas|dreft|sun tab|finish'], ['was', 'wasmiddel|wasverz|wasverzachter|ariel|\\bdash\\b|persil|lenor|robijn|vlekken'],
  ['reiniging', 'allesrein|bleek|javel|\\bcif\\b|dettol|ajax|wc.?rein|wc.?blok|schoonmaak|spons|microvezel|ontkalk'],
  ['hygiene', 'shampoo|douche|tandpasta|tandenb|zeep|\\bdeo\\b|deodor|toiletpap|wc.?papier|zakdoek|maandverb|tampon|luier|pampers|scheer|nivea|colgate|dove\\b|wattens'],
  ['noten', 'cashew|amandel|walno|hazelno|pistache|notenm|gemengde noten|pijnboom|zonnebloempit|pompoenpit|chiazaad|lijnzaad|pindakaas'],
  ['snoep', 'choco|chocol|koek|wafel|snoep|m&m|malteser|after eight|trolli|haribo|tony|lotus|speculoos|\\bmars\\b|snickers|twix|kitkat|bounty|milka|cote d|côte d|kinder|oreo|biscuit|drop\\b|praline|ijsje|roomijs|magnum|cake|gebak|muffin|donut|speculaas|napoleon|mentos'],
  ['zuivel', 'yoghurt|yogh|yog\\b|melk|danoon|danone|danio|activia|alpro|slagroom|room\\b|kookroom|karnem|skyr|kwark|platte kaas|inex|pudding|sojadrink|haverdrink|vla\\b'],
  ['frieten', 'friet|pizza|margherita|chips|croky|lays|doritos|pringles|kroket|mora\\b|nugget|frikandel|bitterbal|lay.s'], ['frieten?', 'oetker'],
  ['frisdrank', 'cola|kola|fanta|sprite|guarana|ice.?tea|lipton|fuze|pepsi|red ?bull|monster|limonade|schweppes|tonic|7.?up|oasis|capri|fristi|aquarius|energy'],
  ['dranken', '\\bspa\\b|\\bbru\\b|chaudfont|evian|mineraalw|plat water|bruisw|fruitsap|sinaasappelsap|appelsap|\\bsap\\b|koffie|thee\\b|bier|jupiler|duvel|wijn|cava|prosecco'],
  ['eieren', 'eieren|\\bei\\b|scharrelei'],
  ['kaas', 'kaas|gorgonz|mozza|parmig|parmez|feta|brie\\b|camemb|gouda|emmental|mascarp|ricotta|cheddar|raclette|philadelphia|boursin|halloumi|comt'],
  ['granen?', 'luxe hamburg'],
  ['vlees', 'kip|ham\\b|salami|gehakt|worst|steak|rund|varken|spek|bacon|filet|kalkoen|burger|hamburg|tofu|vegetar|vega|quorn|zalm|tonijn|vis\\b|scampi|garnaal|kabelj|charcut|chorizo|prosc|pat[eé]\\b|lam\\b|falafel'],
  ['granen', 'brood|tijger|broodje|pistolet|baguette|stokbrood|croiss|sandwich|toast|penne|spagh|pasta|macaroni|fusilli|tagliat|lasagne|rijst|couscous|quinoa|bulgur|havermout|muesli|granola|cornfl|aardapp|krieltjes|bloem\\b|wrap|tortilla|crackers|beschuit|pita|naan|noedel|noodle'],
  ['peulvruchten', 'linzen|kikkererw|kidney|bruine bonen|witte bonen|hummus|zwarte bonen|spliterw'],
  ['olien', 'olie|olijfol|boter|margarine|becel|mayon|bakvet|alpro bak|solo\\b'],
  ['fruit', 'banaan|bananen|chiquita|appel|peer\\b|peren|kiwi|ananas|sinaas|mandar|clement|druif|druiven|aardbei|framboz|blauwe bes|citroen|limoen|mango|meloen|avocado|perzik|nectar|pruim|fruit'],
  ['groenten', 'tomaat|tomaten(?!s)|sla\\b|ijsberg|komkom|paprika|wortel|ajuin|\\bui\\b|uien|look\\b|knoflook|prei|broccoli|bloemkool|spinazie|courget|auberg|champign|witloof|kool\\b|selder|venkel|boontjes|erwt|radijs|rucola|veldsla|pompoen|groent|spruit|asperge|biet'],
  ['eten-overige', 'mosterd|kruiden|peper|zout\\b|suiker|honing|confituur|bouillon|azijn|passata']
].map(([c, r]) => {
  // Dutch joins words (beenham, honingwafels), so longer words count anywhere; short ones only at the start of a word.
  const any = [], start = [];
  for (const w of r.split('|')) (w.length >= 4 ? any : start).push(w);
  return [c.replace('?', ''), new RegExp([any.length ? any.join('|') : null, start.length ? `(?:^|[^a-z])(?:${start.join('|')})` : null].filter(Boolean).join('|')), c.endsWith('?')];
});

const flat = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// The name under which a product is remembered: without case, accents, punctuation and spaces.
const productKey = s => flat(String(s)).replace(/[^a-z0-9]/g, '').slice(0, 60);

function guess(name) {
  const n = flat(name).replace(/\bjmb\b|\bjumbo('s)?\b|^ah\b/g, ' ');
  for (const [cat, re, doubt] of WORDS) if (re.test(n)) return { cat, doubt };
  return { cat: null, doubt: true };
}

/* ---------- rows ---------- */
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
function rows(items) {
  const it = items.filter(i => i && typeof i.t === 'string' && i.t.trim() && i.h > 0).map(i => ({ ...i, t: i.t.trim(), cy: i.y + i.h / 2, cx: i.x + i.w / 2 }));
  if (!it.length) return [];
  const h = median(it.map(i => i.h));
  // Crumpled paper: the price column can sit a little higher or lower than the names. Try small slopes and keep the one
  // for which the text on the right lines up best with the text on the left.
  const wide = Math.max(...it.map(i => i.x + i.w)) - Math.min(...it.map(i => i.x));
  const price = it.filter(i => /\d[.,]\s?\d\d\s*[A-Z]?$/.test(i.t)), rest = it.filter(i => !price.includes(i) && i.h < h * 1.6);
  let best = 0, score = Infinity;
  for (let k = -12; k <= 12; k++) {
    const s = k * h * 0.07 / wide; let sum = 0;
    for (const p of price) sum += Math.min(h * 0.6, ...rest.filter(r => r.cx < p.cx).map(r => Math.abs(p.cy - r.cy - s * (p.cx - r.cx))));
    sum += price.length * h * 0.012 * Math.abs(k);
    if (sum < score) { score = sum; best = s; }
  }
  for (const i of it) i.cy -= best * i.cx;
  it.sort((a, b) => a.cy - b.cy);
  const out = [];
  for (const i of it) {
    let row = null, near = Infinity;
    for (const r of out.slice(-3)) {
      const d = Math.abs(r.cy - i.cy), clash = r.items.some(o => Math.min(o.x + o.w, i.x + i.w) - Math.max(o.x, i.x) > Math.min(o.w, i.w) * 0.4);
      if (d < Math.max(h, Math.min(i.h, r.h)) * 0.55 && !clash && d < near) { row = r; near = d; }
    }
    if (row) { row.items.push(i); row.cy = row.items.reduce((a, o) => a + o.cy, 0) / row.items.length; row.h = Math.max(row.h, i.h); } else out.push({ cy: i.cy, h: i.h, items: [i] });
  }
  return out.sort((a, b) => a.cy - b.cy).map(r => r.items.sort((a, b) => a.x - b.x).map(i => i.t).join('  ').replace(/[−–—~](?=\s?\d)/g, '-').replace(/[‘’´`]/g, "'"));
}

/* ---------- amounts and dates ---------- */
// After the price a shop can print a letter, such as the B of a discount. The recognition can return that letter as something else
// (ß, a Russian В, an 8 or a 6, with or without a space), and the price must survive that.
const AMOUNT = /(^|\s)([€]?\s?-?\s?[€]?\s?[\dOoQlI]{1,4}\s?[.,]\s?[\dOoQlI]{2}\s?-?)\s*(?:€|EUR)?(?:\s*(?!(?:kg|gr?|st|ml|cl|l)\b)([\p{L}*]{1,2})|\s+(\d)|([86]))?\s*[.:'|_]*$/u;
function amount(s) {
  const m = s.match(AMOUNT);
  if (!m || !/\d/.test(m[2])) return null;
  const d = m[2].replace(/[OoQ]/g, '0').replace(/[lI]/g, '1').replace(/[^\d]/g, '');
  return { cents: Number(d) * (m[2].includes('-') ? -1 : 1), flag: m[3] || m[4] || m[5] || '', rest: s.slice(0, m.index).trim() };
}
function findDate(lines, today) {
  const found = [];
  for (const raw of lines) {
    const l = raw.replace(/(?<=[\d/])[Oo]|[Oo](?=[\d/])/g, '0');
    if (/exp|verval|geldig|t\.?e\.?m|valid/i.test(l) && !/datum\s+\d.*\d\d:\d\d/i.test(l)) continue;
    for (const m of l.matchAll(/(?<!\d)(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(20\d{2}|\d{2})(?!\d)/g)) {
      const d = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      if (C.isDate(d) && d <= today && d >= `${+today.slice(0, 4) - 2}${today.slice(4)}`) found.push({ d, time: /\d{1,2}:\d{2}/.test(l) });
    }
  }
  return (found.find(f => f.time) || found[0])?.d ?? null;
}

/* ---------- discounts ---------- */
const same = (a, b) => { // length of the longest piece of text that both names contain
  let best = 0;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) { let k = 0; while (a[i + k] && a[i + k] === b[j + k]) k++; if (k > best) best = k; }
  return best;
};

const SKIP = /prijs\s*(per|\/)|per\s?kg|voordeel|waarvan|bonuskaart|klantenkaart|extra.?kaart|zegels|\bpunten\b|omschrijving|^\W*$/i;
const TOTAL = /^\W*(te\s*betalen|totaal|total|tota[a-z]{0,2})\b(?!\s*(korting|voordeel|btw|excl))/i;
const SUB = /sub\s*-?t[o0]ta/i;
const PAID = /^\W*(betaald|bancontact|visa|mastercard|maestro|pinnen|cash|contant|maaltijd\w*|edenred|sodexo|pluxee|monizze|wisselgeld|payconiq)\b/i;
const OFF = /^\W*(bonus|korting|actie|promo|afwijkende\W*prijs|prijsverlaging|reductie|coupon|bon\b|waardebon|gratis|\d+\s?\+\s?\d+|-\s?\d+\s?%|xtra)/i;
const DEPOSIT = /statiegeld|leeggoed|leeg\s?goed|waarborg|emballage|vidange/i;

function parse(items, today = C.today()) {
  const text = rows(items), all = flat(text.join('\n'));
  // The shop with the first mention; otherwise the first line with a real word in it.
  const hit = SHOPS.map(([n, re]) => [n, all.search(re)]).filter(s => s[1] >= 0).sort((a, b) => a[1] - b[1])[0];
  const shop = hit ? hit[0] : (text.slice(0, 8).find(l => /[a-z]{4}/i.test(l) && !/^\W*(kassa|ticket|welkom|tel)/i.test(l)) || '').slice(0, 60);

  const head = text.findIndex(l => /omschrijving|artikel.*(prijs|bedrag)|bedrag\s*(in)?\s*(€|eur|e\b)/i.test(l));
  const counted = head >= 0 && /aantal/i.test(text[head]);
  let total = null, name = null, products = [], offs = [];
  for (const l of text.slice(head + 1)) {
    const a = amount(l);
    if (SUB.test(l)) { name = null; continue; }
    if (TOTAL.test(l) && (a || products.length)) { if (a) { total = a.cents; break; } continue; }
    if (PAID.test(l)) { if (products.length) break; continue; }
    if (SKIP.test(l)) continue;
    if (!a) {
      if (/[a-z]{3}/i.test(l) && (head >= 0 || products.length)) { name = { descr: l.replace(/^\W*\d+([.,]\s?\d+)?\s*(kg|gr?|st|x)?\s+/i, '').replace(/^[^\p{L}\d]+/u, '').replace(/(\s+[^\p{L}\s]+)+(\s+\p{L})?$/u, '').replace(/\s{2,}/g, ' ').trim().slice(0, 120), cents: null, flag: '' }; products.push(name); }
      continue;
    }
    let rest = a.rest.replace(/^[^\w-]+/, ''), descr = rest, qty = null;
    const times = rest.match(/^(\d{1,3}([.,]\d{1,3})?)\s*(kg|g|st|l)?\s*[xX*×%]\s*[€]?\s*\d{1,4}\s*[.,]*\s*\d{2}\b/);
    if (times || !/[a-z]{2}/i.test(rest)) { // "2 X 9,99  19,98" below the product name
      if (!name) continue;
      descr = name.descr; products = products.filter(p => p !== name);
    } else {
      if (counted) { const q = rest.match(/^\W*[\dltIi]{1,3}([.,]\s?\d{1,3}\s?kg)?[.,]?\s+(?=\S)/); if (q) { qty = q[0].trim(); descr = rest.slice(q[0].length); } }
      descr = descr.replace(/\s+[€]?\d{1,4}[.,]\d{2,3}$/, '').trim();
    }
    name = null;
    descr = descr.replace(/\s{2,}/g, ' ').slice(0, 120);
    if (!a.cents) continue;
    const p = { descr, cents: a.cents, flag: a.flag };
    // "2  COLA  1,79" without a second price: this can be the price of one piece.
    if (counted && /^\d+$/.test(qty || '') && +qty > 1 && !/\d[.,]\d\d/.test(rest)) p.pieces = +qty;
    if (a.cents < 0 || (OFF.test(descr) && total === null && products.length && /^\W*(bonus|korting)\b/i.test(descr))) { offs.push({ ...p, cents: -Math.abs(a.cents), after: products.length - 1 }); continue; }
    products.push(p);
  }
  for (const p of products) Object.assign(p, DEPOSIT.test(p.descr) ? { deposit: true } : guess(p.descr));

  // Which product does a discount belong to? The same words, then a product with a discount mark that is still free, then the line above.
  const used = new Set(), key = o => productKey(o.descr.replace(/^\W*(bonus|korting|actie|promo)\W*/i, ''));
  const target = new Map();
  for (const o of offs) {
    const k = key(o); let n = 0, m = [];
    if (k.length >= 4 && !/^afwijkende/.test(k)) for (const p of products) { const s = same(k, productKey(p.descr)); if (s >= 4 && s > n) { n = s; m = [p]; } else if (s >= 4 && s === n) m.push(p); }
    if (m.length) { target.set(o, m[0]); m.forEach(p => used.add(p)); }
  }
  for (const o of offs) if (!target.has(o)) {
    const free = products.filter(p => p.flag && !used.has(p));
    if (o.flag === '' && free.length && /^\W*bonus/i.test(o.descr)) { target.set(o, free[0]); used.add(free[0]); } else target.set(o, products[Math.max(0, o.after)]);
  }
  const lines = [];
  products.forEach((p, i) => {
    lines.push(p);
    for (const o of offs) if (target.get(o) === p) lines.push({ descr: o.descr, cents: o.cents, of: p });
    if (p.deposit) p.of = products.slice(0, i).reverse().find(x => !x.deposit) || null;
  });
  for (const o of offs) if (!target.get(o)) lines.push({ descr: o.descr, cents: o.cents, cat: null, doubt: true });

  // "full" also has the products without a readable price. If there is only one, its price must be the difference with the total.
  const holes = lines.filter(l => l.cents === null), gap = total === null ? 0 : total - lines.reduce((s, l) => s + l.cents, 0);
  if (gap > 0 && holes.length === 1) Object.assign(holes[0], { cents: gap, doubt: true });
  return { shop, known: !!hit, date: findDate(text, today), total, text, lines: lines.filter(l => l.cents !== null), full: lines };
}

const bits = n => { let c = 0; for (; n; n &= n - 1) c++; return c; };
// Combines several readings of the same receipt: [{ name, items }].
function choose(readings, today = C.today()) {
  const all = readings.map(r => ({ name: r.name, ...parse(r.items, today) }));
  const sum = p => p.lines.reduce((a, l) => a + l.cents, 0);
  const fits = p => p.lines.length > 0 && p.total !== null && sum(p) === p.total;
  const doubt = p => p.lines.filter(l => l.doubt).length;
  // The total that most readings agree on. A reading that adds up counts more.
  const votes = new Map();
  for (const p of all) if (p.total !== null) votes.set(p.total, (votes.get(p.total) || 0) + 1 + (fits(p) ? 2 : 0));
  const total = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const best = [...all].sort((a, b) => (sum(b) === total) - (sum(a) === total) || b.lines.length - a.lines.length || doubt(a) - doubt(b))[0];
  if (!best) return { shop: '', date: null, total: null, text: [], lines: [], readings: [] };
  const alike = (a, b) => { const x = productKey(a.descr), y = productKey(b.descr); return x === y || same(x, y) >= Math.max(4, Math.min(x.length, y.length) * 0.6); };
  const out = { ...best, total, lines: [...best.lines] };
  const gap = total === null ? 0 : total - sum(best);
  if (gap) {
    // Prices that the best reading does not have, but another reading does: first for its own products without a price, then other products.
    const found = [], used = new Set();
    const elsewhere = l => { for (const p of all) if (p !== best) for (const o of p.lines) if (!used.has(o) && alike(o, l)) return o; };
    for (const l of best.full) if (l.cents === null) { const o = elsewhere(l); if (o) { used.add(o); found.push({ hole: l, cents: o.cents }); } }
    for (const p of all) if (p !== best) for (const l of p.lines) if (!best.full.some(o => alike(o, l)) && !found.some(f => alike(f.extra || f.hole || f.fix, l))) found.push({ extra: l, cents: l.cents });
    for (const l of best.lines) if (l.pieces) found.push({ fix: l, cents: l.cents * (l.pieces - 1) });
    const change = []; // one price that another reading has differently
    for (const p of all) if (p !== best) for (const l of p.lines) { const i = best.lines.find(o => alike(o, l)); if (i && l.cents - i.cents === gap) change.push([i, l.cents]); }
    // Which of these prices together explain the difference exactly?
    const some = found.slice(0, 14); let pick = null;
    for (let m = 1; m < 1 << some.length && !change.length; m++) if (some.reduce((a, f, i) => a + (m >> i & 1 ? f.cents : 0), 0) === gap && (!pick || bits(m) > bits(pick))) pick = m;
    const take = pick ? some.filter((f, i) => pick >> i & 1) : [];
    if (change.length) {
      const [old, cents] = change[0], fixed = { ...old, cents, doubt: true };
      out.lines = out.lines.map(o => (o === old ? fixed : o.of === old ? { ...o, of: fixed } : o));
    } else {
      // Nothing explains it: show the products without a price too, so that they can be filled in.
      const price = l => take.find(f => f.hole === l)?.cents ?? (pick ? null : found.find(f => f.hole === l)?.cents ?? 0);
      out.lines = best.full.map(l => { const m = take.find(f => f.fix === l); if (m) return Object.assign(l, { cents: l.cents + m.cents, doubt: true }); if (l.cents !== null) return l; const c = price(l); return c === null ? null : Object.assign(l, { cents: c, doubt: true }); }).filter(Boolean);
      out.lines.push(...take.filter(f => f.extra).map(f => ({ ...f.extra, of: undefined, doubt: true })));
    }
  }
  const most = list => { const n = new Map(); for (const v of list) if (v) n.set(v, (n.get(v) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };
  out.shop = most(all.filter(p => p.known).map(p => p.shop)) || best.shop;
  out.date = most(all.map(p => p.date)) || null;
  out.readings = all.map(p => ({ name: p.name, text: p.text, lines: p.lines.length, sum: sum(p), total: p.total }));
  return out;
}

// Adds the categories: first what the household chose before, then the guess. A discount follows its product.
function suggest(parsed, remembered, exists) {
  const done = new Map();
  const cat = l => {
    if (done.has(l)) return done.get(l);
    const mine = remembered(l.descr);
    let r = mine ? { cat: mine, doubt: false } : l.of ? { ...cat(l.of) } : { cat: l.cat ?? null, doubt: !!l.doubt };
    if (!r.cat || !exists(r.cat)) r = { cat: null, doubt: true };
    done.set(l, r); return r;
  };
  return parsed.lines.map(l => ({ descr: l.descr, cents: l.cents, ...cat(l), ...(l.cents ? {} : { doubt: true }) }));
}
module.exports = { parse, choose, suggest, rows, guess, productKey };
