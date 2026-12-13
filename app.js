'use strict';
// ---------- helpers
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s).toLowerCase().replace(/[\s·.,!?~]+/g, '');
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('grab:' + k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('grab:' + k, JSON.stringify(v)); } catch (e) { toast('Phone storage is full; make a backup in More.'); } },
};
const fmtDate = d => { const t = new Date(d + 'T12:00:00'); return t.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
const HANGUL = /[ㄱ-ㆎ가-힣]/;

// ---------- guide index
const GUIDE = {};
const ALIASES = []; // [normAlias, id, rawLen]
for (const [id, ko, en, looks, pick, q, cat] of ROWS) {
  const aliases = ko.split('|');
  GUIDE[id] = { id, ko: aliases[0], aliases, en, looks, pick, q, cat };
  for (const a of aliases) ALIASES.push([norm(a), id, [...a.replace(/\s/g, '')].length]);
}
ALIASES.sort((a, b) => b[0].length - a[0].length);
const STORE_IDX = STORES.flatMap(([t, words, en]) => words.split('|').map(w => [norm(w), t, en]));
const NOTE_IDX = [...NOTE_WORDS].sort((a, b) => b[0].length - a[0].length);
const CAT_ICON = { produce:'🥬', meat:'🥩', sea:'🐟', fresh:'🥚', frozen:'🧊', pantry:'🫙', noodle:'🍜', snack:'🍪', bakery:'🍞', drink:'🥤', house:'🧻' };
const PHOTOS = window.PHOTOS || {};

function lev1(a, b) { // edit distance <= 1
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, e = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++e > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return e + (a.length - i) + (b.length - j) <= 1;
}

// alias -> raw text after it in the original line (spaces in the line are ignored while matching)
function restAfter(raw, aliasNorm) {
  let i = 0, k = 0;
  while (i < raw.length && k < aliasNorm.length) { if (/\s/.test(raw[i])) { i++; continue; } i++; k++; }
  return { rest: raw.slice(i), spaced: /^\s/.test(raw.slice(i)) };
}
function isNoteLike(s) { s = s.trim(); return !s || /^\d/.test(s) || !!(translateNote(s) && !HANGUL.test(translateNote(s))); }

function matchItem(base) {
  const n = norm(base);
  if (!n) return null;
  for (const [a, id] of ALIASES) if (a === n) return { id, rest: '' };
  // an alias at the start of the line counts only if what follows is a separate word or a note/quantity word
  for (const [a, id, len] of ALIASES) {
    if (len < 2 || !n.startsWith(a)) continue;
    const { rest, spaced } = restAfter(base, a);
    if (spaced || isNoteLike(rest)) return { id, rest: rest.trim() };
  }
  if (n.length >= 4) for (const [a, id, len] of ALIASES) if (len >= 4 && lev1(a, n)) return { id, rest: '' };
  return null;
}

const NOTE_MAP = new Map(NOTE_WORDS.map(([k, v]) => [k, v]));
const PHRASES = NOTE_WORDS.filter(([k]) => /\s/.test(k)).sort((a, b) => b[0].length - a[0].length);
const QTY_RE = /^(\d+)\s*(개|봉지|봉|팩|병|통|박스|판|단|줄|kg|lb)?\s*(정도)?$/;
function translateWord(w) {
  if (NOTE_MAP.has(w)) return NOTE_MAP.get(w);
  const q = w.match(QTY_RE); if (q) return q[1] + (q[3] ? ' or so' : '');
  for (const [k, v] of NOTE_WORDS) if (k.length >= 2 && w.startsWith(k)) { const r = w.slice(k.length); const t = r && (NOTE_MAP.get(r) || (QTY_RE.test(r) && translateWord(r))); if (t) return v + ' ' + t; }
  return null;
}
function translateNote(s) {
  let str = ' ' + String(s) + ' ', hit = false;
  const marks = [];
  for (const [k, v] of PHRASES) if (str.includes(k)) { str = str.split(k).join(' \u0001' + (marks.push(v) - 1) + '\u0002 '); hit = true; }
  const out = str.split(/(\s+|,|·)/).map(tok => {
    const m = tok.match(/^([^?!.]*)([?!.]*)$/); const core = m ? m[1] : tok, tail = m ? m[2] : '';
    if (!core || /^\s+$|^,$|^·$/.test(core)) return tok;
    if (/^\u0001\d+\u0002$/.test(core)) return tok;
    const t = translateWord(core) ?? translateWord(core.toLowerCase());
    if (t != null) { hit = true; return t + tail; }
    return tok;
  }).join('').replace(/\u0001(\d+)\u0002/g, (_, i) => marks[i]).replace(/\s+/g, ' ').replace(/\s([?,.)])/g, '$1').trim();
  return hit ? out : '';
}

const MARKET_RE = /(마트|마켓|market|mart|store|코너)$/i;
function storeOf(line) {
  line = String(line).trim().replace(/^\[(.*)\]$/, '$1');
  const n = norm(String(line).replace(/\(.*?\)|\[.*?\]/g, '').replace(/[:：\[\]【】<>#*]/g, '').replace(/\p{Extended_Pictographic}/gu, ''));
  for (const [w, t, en] of STORE_IDX) if (n === w) return { t, en };
  return null;
}

// ---------- parse the note
// Notes' text comes as "- [ ] item" (to buy) / "- [x] item" (checked off in Notes); store names have no box.
function parse(text) {
  const raw = String(text || '').replace(/\r/g, '').replace(/[​﻿]/g, '').split('\n');
  const BOX = /^\s*[-*•]?\s*\[( |x|X)\]\s*/;
  const hasBoxes = raw.some(l => BOX.test(l));
  const groups = []; let cur = null;
  const push = (name, type, en) => { cur = { name, type, en, items: [] }; groups.push(cur); };
  for (let i = 0; i < raw.length; i++) {
    const bm = raw[i].match(BOX);
    const checked = bm ? bm[1] !== ' ' : false;
    let line = raw[i].replace(BOX, '').replace(/^[\s\-*•☐☑✓◦▪︎]+/, '').trim();
    if (!line) continue;
    const clean = line.replace(/[:：]$/, '').trim();
    if (!bm && /^(쇼핑|쇼핑리스트|장보기|shopping|마트|장)$/i.test(clean)) continue;
    const st = storeOf(line);
    if (st && !bm) { push(clean.replace(/^\[|\]$/g, ''), st.t, st.en); continue; }
    if (!bm) {
      const prevBlank = i === 0 || !raw[i - 1].trim();
      const next2 = raw.slice(i + 1, i + 3).filter(l => l.trim()).length;
      const looksHeader = hasBoxes                                   // with checkboxes, a line without one is a heading
        || /[:：]$/.test(line) || /^\[.*\]$/.test(line) || MARKET_RE.test(clean)
        || (i > 0 && prevBlank && next2 >= 2 && !matchItem(clean.replace(/\(.*?\)/g, '')) && [...clean].length <= 6 && !/\d/.test(clean));
      if (looksHeader) { push(clean.replace(/^\[|\]$/g, ''), st ? st.t : 'other', st ? st.en : ''); continue; }
    }
    if (!cur) push('', 'other', '');
    const it = parseLine(line, cur.type); it.checked = checked;
    if (!cur.items.some(y => y.key === it.key && y.note === it.note)) cur.items.push(it);
  }
  const merged = [];
  for (const g of groups.filter(g => g.items.length)) {
    const same = merged.find(m => (g.type !== 'other' && m.type === g.type) || (g.type === 'other' && m.type === 'other' && norm(m.name) === norm(g.name)));
    if (same) { for (const it of g.items) if (!same.items.some(y => y.key === it.key && y.note === it.note)) same.items.push(it); }
    else merged.push(g);
  }
  merged.forEach(g => { g.sid = g.type === 'other' ? 'o:' + norm(g.name) : g.type; });
  return merged;
}

function parseLine(line, storeType) {
  let s = line, skip = false, qty = '', notes = [];
  const no = s.match(/(\s[-–]\s*|\s)(no|노|패스|skip|x)\s*$/i);
  if (no && s.slice(0, no.index).trim()) { skip = true; s = s.slice(0, no.index); }
  s = s.replace(/[(\[【]([^)\]】]*)[)\]】]/g, (_, n) => { notes.push(n.trim()); return ' '; });
  s = s.replace(/\s+/g, ' ').trim();
  const q = s.match(/\s*(\d+)\s*(개|봉지|봉|팩|병|통|박스|판|단|줄|kg|lb)?\s*(정도)?\s*\??$/i);
  if (q && s.slice(0, q.index).trim()) { qty = (q[1] + (q[2] || '') + (q[3] ? '?' : '')); s = s.slice(0, q.index).trim(); }
  const m = matchItem(s);
  if (m && m.rest) { notes.unshift(m.rest); s = s.slice(0, s.length - m.rest.length).trim() || s; }
  const note = notes.filter(Boolean).join(' · ');
  const id = m ? m.id : null;
  return { line, base: s, id, key: 'w:' + norm(s), qty, note, noteEn: note ? translateNote(note) : '', skip, store: storeType };
}

// ---------- state
let listText = store.get('list', '');
let done = store.get('done', {});   // "storeId|itemKey" -> 1, checked off in Grab
let mem = store.get('mem', {});     // itemKey -> { buys:[{d,store,line}], verdict:{ok,note,d}, teach:{en} }
let hist = store.get('hist', []);   // one entry per day: { d, keys, text }
let groups = parse(listText);
let tab = 'list';
const doneKey = (g, x) => g.sid + '|' + x.key;
const isDone = (g, x) => x.checked || !!done[doneKey(g, x)];

function takeIncoming() {
  const h = location.hash.slice(1);
  const m = h.match(/(?:^|&)(?:l|list)=([\s\S]*)$/);
  if (!m) return false;
  // Shortcuts' URL Encode leaves + and & as they are, so decode the rest of the hash ourselves
  let text;
  try { text = decodeURIComponent(m[1]); } catch (e) { text = m[1].replace(/%([0-9a-f]{2})/gi, (x, c) => { try { return decodeURIComponent(x); } catch (_) { return x; } }); }
  history.replaceState(null, '', location.pathname);
  loadList(text, true);
  return true;
}

function loadList(text, fromNote) {
  text = String(text).trim();
  if (!text) { toast('The 쇼핑 note came through empty'); return; }
  if (text !== listText) {
    listText = text; groups = parse(text);
    // keep check-offs for items that are still on the list
    const live = new Set(groups.flatMap(g => g.items.map(x => doneKey(g, x))));
    for (const k of Object.keys(done)) if (!live.has(k)) delete done[k];
    store.set('list', listText); store.set('done', done);
    const keys = [...new Set(groups.flatMap(g => g.items.filter(x => !x.skip && x.id).map(x => x.id)))];
    const entry = { d: today(), keys, text };
    if (hist.length && hist[hist.length - 1].d === entry.d) hist[hist.length - 1] = entry; else hist.push(entry);
    if (hist.length > 60) hist = hist.slice(-60);
    store.set('hist', hist);
    toast(fromNote ? 'Got the latest list from Notes' : 'List updated');
  } else if (fromNote) toast('List is up to date');
  tab = 'list'; render();
}

// ---------- photos (IndexedDB)
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('grab', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('photos', mode); const s = t.objectStore('photos'); const r = fn(s); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); };
  return {
    get: k => tx('readonly', s => s.get(k)),
    put: (k, v) => tx('readwrite', s => s.put(v, k)),
    del: k => tx('readwrite', s => s.delete(k)),
    keys: () => tx('readonly', s => s.getAllKeys()),
  };
})();
const photoURL = {};
async function loadPhotos() {
  try {
    const keys = await idb.keys();
    for (const k of keys || []) if (!photoURL[k]) { const b = await idb.get(k); if (b) photoURL[k] = URL.createObjectURL(b); }
  } catch (e) {}
}
function shrink(file, max = 900) {
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('photo')), 'image/jpeg', 0.82);
    };
    img.onerror = () => rej(new Error('photo')); img.src = u;
  });
}

// ---------- memory
const memOf = k => mem[k] || (mem[k] = { buys: [] });
function saveMem() { store.set('mem', mem); backupFile = null; }
function lastBuy(k) { const m = mem[k]; if (!m || !m.buys) return null; const past = m.buys.filter(b => b.d !== today()); return past[past.length - 1] || null; }

// ---------- render
function itemTitle(x) { const g = x.id && GUIDE[x.id]; const t = mem[x.key] && mem[x.key].teach; return { en: (g && g.en) || (t && t.en) || '', g }; }

function picHTML(x) {
  const own = photoURL[x.key];
  if (own) return `<img src="${own}" alt="Your photo">`;
  const p = x.id && PHOTOS[x.id];
  if (p) return `<img src="img/${p.f}" alt="" loading="lazy">`;
  const g = x.id && GUIDE[x.id];
  return `<span class="emo">${g ? CAT_ICON[g.cat] || '🛒' : esc([...x.base][0] || '?')}</span>`;
}

function card(g, x) {
  const { en, g: gd } = itemTitle(x);
  const lb = lastBuy(x.key), v = mem[x.key] && mem[x.key].verdict;
  const q = encodeURIComponent((gd ? gd.q + ' ' : '') + x.base);
  let last = '';
  if (v) last = `<div class="last ${v.ok ? 'ok' : 'bad'}">${v.ok ? '✓ Last time was right' : '✗ Last time wrong' + (v.note ? ': ' + esc(v.note) : '')}</div>`;
  else if (lb) last = `<div class="last">Bought ${fmtDate(lb.d)}</div>`;
  return `<article class="card" data-k="${esc(x.key)}" data-dk="${esc(doneKey(g, x))}">
    <button class="pic" data-a="info" aria-label="Show details for ${esc(x.base)}">${picHTML(x)}${photoURL[x.key] ? '<span class="mine">yours</span>' : ''}</button>
    <button class="body" data-a="info" aria-expanded="false">
      <span class="ko">${esc(x.base)}${x.qty ? ` <span class="qty">×${esc(x.qty)}</span>` : ''}</span>
      <span class="en${en ? '' : ' unk'}">${en ? esc(en) : 'Not in the guide yet'}</span>
      ${x.note ? `<span class="note">${esc(x.noteEn || x.note)}</span>` : ''}
      ${last}
    </button>
    <button class="tick" data-a="got" aria-label="Got ${esc(x.base)}"><span>✓</span></button>
    <div class="info">
      ${x.note && x.noteEn ? `<p class="small">Her note: ${esc(x.note)}</p>` : ''}
      ${gd && gd.looks ? `<p>${esc(gd.looks)}</p>` : ''}
      ${gd && gd.pick ? `<p class="tip">${esc(gd.pick)}</p>` : ''}
      ${lb ? `<p class="small">Last bought ${fmtDate(lb.d)}${lb.store ? ' at ' + esc(storeName(lb.store)) : ''}.</p>` : ''}
      <div class="row">
        <a class="btn" href="https://www.google.com/search?tbm=isch&q=${q}" target="_blank" rel="noopener">More photos</a>
        <button data-a="photo">📷 My photo</button>
        ${en ? '' : '<button data-a="teach">Name it</button>'}
      </div>
    </div></article>`;
}
function storeName(t) { const s = STORES.find(x => x[0] === t); return s && s[2] || ''; }

function renderList() {
  if (!groups.length) {
    return `<section class="empty"><h2>No list yet</h2>
      <p>Tap the <b>Grab</b> shortcut on your home screen to bring in the 쇼핑 note, or paste it below.</p>
      ${pasteBox()}
      <p class="small"><button class="link" data-a="setup">Set up the one-tap shortcut</button></p></section>`;
  }
  let total = 0, got = 0; const cart = [], inNotes = [], skipped = [];
  const live = groups.map((g, gi) => {
    const items = g.items.filter(x => !x.skip && !x.checked);
    g.items.forEach(x => { if (x.skip) skipped.push(x); else if (x.checked) inNotes.push(x); });
    items.forEach(x => { total++; if (isDone(g, x)) { got++; cart.push([g, x]); } });
    return { g, gi, todo: items.filter(x => !isDone(g, x)) };
  });
  const open = live.filter(s => s.todo.length);
  const secs = open.map(({ g, gi, todo }) => `<section class="store" id="s${gi}">
      <h2><span>${esc(g.en || g.name || 'List')}</span>${g.en && g.name ? `<small>${esc(g.name)}</small>` : ''}<em>${todo.length}</em></h2>
      ${todo.map(x => card(g, x)).join('')}</section>`).join('');
  const chips = open.length > 1 ? `<nav class="chips">${open.map(({ g, gi, todo }) => `<button data-a="jump" data-s="${gi}">${esc(g.en || g.name || 'List')} <b>${todo.length}</b></button>`).join('')}</nav>` : '';
  const pct = total ? Math.round(got / total * 100) : 0;
  const listDate = hist.length ? fmtDate(hist[hist.length - 1].d) : '';
  const allDone = total > 0 && got === total;
  const doneBox = allDone ? `<section class="alldone"><div class="big-check">✓</div><h2>All done</h2><p>Everything is in the cart.</p></section>` : total === 0 ? `<section class="alldone"><h2>Nothing left to buy</h2><p>Every line in the 쇼핑 note is ticked.</p></section>` : '';
  const cartBox = cart.length ? `<section class="cart"><h3>In the cart · ${cart.length}</h3>${cart.map(([g, x]) => `<div class="crow" data-k="${esc(x.key)}" data-dk="${esc(doneKey(g, x))}"><span class="cname">${esc(x.base)} <small>${esc(itemTitle(x).en)}</small></span><button data-a="got" class="undo">Undo</button></div>`).join('')}</section>` : '';
  return `<div class="stick"><div class="prog"><div class="bar"><i style="width:${pct}%"></i></div><b>${total ? (allDone ? 'Done' : (total - got) + ' to go') : '—'}</b></div>${chips}</div>
    ${doneBox}${secs}${cartBox}
    <div class="finish">
      ${got || inNotes.length ? `<button class="big${allDone ? '' : ' quiet'}" data-a="review">Home? Ask if it was right</button>` : ''}
      ${inNotes.length || skipped.length ? `<details class="innotes"><summary>Not on today's run (${inNotes.length + skipped.length})</summary>
        ${inNotes.length ? `<p>Already ticked in Notes: ${inNotes.map(x => esc(x.base)).join(', ')}</p>` : ''}
        ${skipped.length ? `<p>She wrote "no": ${skipped.map(x => esc(x.base)).join(', ')}</p>` : ''}</details>` : ''}
      <p class="small">List from Notes${listDate ? ', ' + listDate : ''}. <button class="link" data-a="paste">Paste a list instead</button></p>
    </div>`;
}

function backupNag() {
  const n = Object.values(mem).filter(m => (m.buys || []).length || m.verdict).length;
  const last = store.get('backupAt', null);
  if (n < 3) return '';
  const days = last ? Math.floor((Date.now() - last) / 864e5) : 999;
  if (days < 7) return '';
  return `<div class="nag">Grab remembers ${n} things on this phone only. ${last ? `Last backup ${days} days ago.` : 'No backup yet.'} <button class="link" data-a="backup">Save a backup</button></div>`;
}

function pasteBox() {
  return `<div class="paste"><textarea id="pasteTxt" rows="6" placeholder="Paste the 쇼핑 note here" aria-label="Shopping list"></textarea>
    <div class="row"><button class="go" data-a="usepaste">Show me</button><button data-a="clip">Paste from clipboard</button></div></div>`;
}

function renderReview() {
  const bought = [];
  groups.forEach(g => g.items.forEach(x => { if (!x.skip && (done[doneKey(g, x)] || x.checked)) bought.push(x); }));
  const uniq = [...new Map(bought.map(x => [x.key, x])).values()];
  return `${backupNag()}<section class="review"><h2>Was it right?</h2>
    <p class="small">Show her what you bought. One tap each; you'll see it next time the same thing is on the list.</p>
    ${uniq.length ? uniq.map(x => {
      const v = mem[x.key] && mem[x.key].verdict && mem[x.key].verdict.d === today() ? mem[x.key].verdict : null;
      return `<div class="rv" data-k="${esc(x.key)}"><div class="rvpic">${picHTML(x)}</div><div class="rvb"><b>${esc(x.base)}</b> <span class="en">${esc(itemTitle(x).en)}</span>
        <div class="row"><button class="${v && v.ok ? 'on ok' : ''}" data-a="vok">✓ Right</button><button class="${v && !v.ok ? 'on bad' : ''}" data-a="vbad">✗ Wrong</button></div>
        ${v && !v.ok ? `<input class="vnote" value="${esc(v.note || '')}" placeholder="What did she want instead?" data-a="vnote" aria-label="What she wanted">` : ''}</div></div>`;
    }).join('') : '<p>Nothing checked off yet.</p>'}
    <button class="big" data-a="tab" data-t="list">Back to the list</button></section>`;
}

function dinnerPlan() {
  const onList = new Set(groups.flatMap(g => g.items.filter(x => !x.skip && x.id).map(x => x.id)));
  const past = hist.filter(h => h.text !== listText);
  const lastSeen = {}, times = {};
  past.forEach(h => DISHES.forEach(([id, , , sig]) => { if (sig.some(k => h.keys.includes(k))) { times[id] = (times[id] || 0) + 1; lastSeen[id] = h.d; } }));
  const recent = new Set(); const cut = new Date(Date.now() - 12 * 864e5).toISOString().slice(0, 10);
  for (const m of Object.values(mem)) if (m.id && (m.buys || []).some(b => b.d >= cut)) recent.add(m.id);
  const planned = [], ideas = [];
  for (const d of DISHES) {
    const [id, , , sig] = d;
    if (sig.some(k => onList.has(k))) planned.push({ d, why: 'On this list' });
    else if (times[id]) ideas.push({ d, why: `Last on a list ${fmtDate(lastSeen[id])}`, score: times[id] * 2 + (lastSeen[id] < cut ? 3 : 0) });
  }
  ideas.sort((a, b) => b.score - a.score);
  if (ideas.length < 2) for (const d of DISHES) if (!planned.some(p => p.d === d) && !ideas.some(p => p.d === d) && ideas.length < 3) ideas.push({ d, why: 'A new idea in her style', score: 0 });
  return { planned, ideas: ideas.slice(0, 3), onList, recent };
}

function renderDinners() {
  const { planned, ideas, onList, recent } = dinnerPlan();
  const missing = new Set();
  const dish = ({ d: [id, en, ko, , needs], why }) => {
    const rows = needs.map(k => {
      const g = GUIDE[k];
      if (onList.has(k)) return `<li class="has">✓ ${esc(g.ko)} <span>${esc(g.en)}</span></li>`;
      if (STAPLES.includes(k) || recent.has(k)) return `<li class="home">· ${esc(g.ko)} <span>have it?</span></li>`;
      missing.add(g.ko); return `<li>+ ${esc(g.ko)} <span>${esc(g.en)}</span></li>`;
    }).join('');
    return `<article class="dish"><h3>${esc(en)} <small>${esc(ko)}</small></h3><p class="small">${esc(why)}</p><ul>${rows}</ul></article>`;
  };
  const p = planned.map(dish).join(''), i = ideas.map(dish).join('');
  const miss = [...missing];
  return `<section class="dinners"><h2>Dinners</h2>
    <p class="small">✓ on the list · + missing · “have it?” = usually at home or bought lately.</p>
    ${p ? `<h3 class="sub">Planned on this list</h3>${p}` : ''}
    ${i ? `<h3 class="sub">Ideas from past lists</h3>${i}` : ''}
    ${miss.length ? `<div class="addbox"><b>Missing</b><p>${miss.map(esc).join(', ')}</p>
      <button class="big" data-a="copymiss" data-v="${esc(miss.join('\n'))}">Copy for the 쇼핑 note</button>
      <p class="small">Copies one item per line. Open the 쇼핑 note and paste under the right store. Only add what you two agree on.</p></div>` : ''}
    </section>`;
}

function renderMore() {
  const nMem = Object.keys(mem).filter(k => (mem[k].buys || []).length || mem[k].verdict).length;
  return `<section class="more"><h2>More</h2>
    <div class="box"><h3>One tap from Notes</h3><p>The <b>Grab</b> shortcut reads the shared 쇼핑 note and opens it here. Nothing changes in Notes.</p>
      <button class="big" data-a="setup">Set up the shortcut</button></div>
    <div class="box"><h3>Paste a list</h3>${pasteBox()}</div>
    <div class="box"><h3>Backup</h3><p>Grab remembers ${nMem} item${nMem === 1 ? '' : 's'} and your photos on this phone only. Save a backup to Files now and then so nothing is lost.</p>
      <div class="row"><button data-a="backup">Save backup</button><label class="btn">Restore<input type="file" accept="application/json,.json" data-a="restore" hidden></label></div></div>
    <p class="small">Stock photos: Wikimedia Commons, see <a href="credits.html">credits</a>. Your list and photos never leave this phone. v1.0</p></section>`;
}

function renderSetup() {
  return `<section class="more"><h2>One-tap setup</h2>
    <p>Do this once on your iPhone, in Safari.</p>
    <ol class="steps">
      <li><a class="btn big" href="grab.shortcut" download="Grab.shortcut">Get the Grab shortcut</a><span class="small">Safari asks to download it: tap <b>Download</b>, then open it from the ↓ downloads button. Shortcuts opens: tap <b>Add Shortcut</b>.</span></li>
      <li>Tap the new <b>Grab</b> shortcut once. iPhone asks to let it read Notes and open this page: tap <b>Allow</b> both times.</li>
      <li>In Shortcuts, press and hold <b>Grab</b> › <b>Share</b> › <b>Add to Home Screen</b>. From now on that icon opens the latest list.</li>
    </ol>
    <details><summary>Doesn't work? Make it yourself (5 actions)</summary>
      <ol class="small"><li>Shortcuts › + › <b>Find Notes</b>: Name <i>is</i> 쇼핑, Limit on, 1</li><li><b>Get Text from Input</b> (Notes)</li>
      <li><b>URL Encode</b> Text</li><li><b>Text</b>: <code>${esc(location.origin + location.pathname)}#l=</code> followed by the URL Encoded Text variable</li><li><b>Open URLs</b> (Text)</li></ol></details>
    <button class="big" data-a="tab" data-t="more">Done</button></section>`;
}

let wake = null;
async function keepAwake() {
  try {
    const want = tab === 'list' && groups.length && document.visibilityState === 'visible';
    if (want && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    else if (!want && wake) { wake.release(); wake = null; }
  } catch (err) { wake = null; }
}
document.addEventListener('visibilitychange', keepAwake);
function render() {
  setTimeout(keepAwake, 0);
  const v = { list: renderList, review: renderReview, dinners: renderDinners, more: renderMore, setup: renderSetup }[tab]();
  $('#main').innerHTML = v;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.t === tab || (tab === 'review' && b.dataset.t === 'list') || (tab === 'setup' && b.dataset.t === 'more') ? 'page' : 'false'));
}

let toastT;
let toastAct = null;
function toast(msg, act) { const t = $('#toast'); toastAct = act || null; t.innerHTML = esc(msg) + (act ? ' <button data-a="toastact">Undo</button>' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; toastAct = null; }, act ? 4500 : 2600); }

// ---------- events
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a, c = el.closest('[data-k]'), k = c && c.dataset.k;
  if (a === 'restore') return;
  if (a === 'photo') return pickPhoto(k);
  if (a === 'got' && el.classList.contains('tick')) { c.classList.add('going'); await new Promise(r => setTimeout(r, 160)); }
  if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
  if (a === 'got') {
    const dk = c.dataset.dk; let g, x;
    for (const gg of groups) for (const xx of gg.items) if (doneKey(gg, xx) === dk) { g = gg; x = xx; }
    if (!x) return;
    const m = memOf(k); if (x.id) m.id = x.id;
    if (isDone(g, x)) { if (x.checked) { toast('Ticked in Notes'); return; } delete done[dk]; const i = m.buys.map(b => b.d).lastIndexOf(today()); if (i >= 0) m.buys.splice(i, 1); }
    else { done[dk] = 1; m.buys = (m.buys || []).filter(b => b.d !== today()); m.buys.push({ d: today(), store: x.store, line: x.line }); if (m.buys.length > 20) m.buys.shift(); if (navigator.vibrate) navigator.vibrate(15); }
    store.set('done', done); saveMem(); render();
    if (done[dk]) toast('Got ' + x.base, () => { const b = document.querySelector(`.crow[data-dk="${CSS.escape(dk)}"] [data-a=got]`); if (b) b.click(); });
  }
  else if (a === 'toastact') { const f = toastAct; $('#toast').hidden = true; toastAct = null; if (f) f(); }
  else if (a === 'info') { const open = c.classList.toggle('open'); c.querySelector('.body').setAttribute('aria-expanded', open); }
  else if (a === 'teach') { const en = prompt('What is it in English?'); if (en && en.trim()) { memOf(k).teach = { en: en.trim() }; saveMem(); render(); } }
  else if (a === 'review') { tab = 'review'; render(); scrollTo(0, 0); }
  else if (a === 'vok' || a === 'vbad') { const m = memOf(k); m.verdict = { ok: a === 'vok', note: a === 'vok' ? '' : (m.verdict && m.verdict.note) || '', d: today() }; saveMem(); render(); if (a === 'vbad') { const i = document.querySelector(`[data-k="${CSS.escape(k)}"] .vnote`); if (i) i.focus(); } }
  else if (a === 'tab') { tab = el.dataset.t; render(); scrollTo(0, 0); }
  else if (a === 'setup') { tab = 'setup'; render(); scrollTo(0, 0); }
  else if (a === 'paste') { tab = 'more'; render(); const t = $('#pasteTxt'); if (t) t.focus(); }
  else if (a === 'usepaste') { const t = $('#pasteTxt'); if (t && t.value.trim()) loadList(t.value, false); }
  else if (a === 'clip') { try { const t = await navigator.clipboard.readText(); if (t.trim()) loadList(t, false); else toast('Clipboard is empty'); } catch (err) { toast('Paste into the box instead'); } }
  else if (a === 'jump') { const s = document.getElementById('s' + el.dataset.s); if (s) { const st = document.querySelector('.stick'); window.scrollTo({ top: s.getBoundingClientRect().top + scrollY - (st ? st.offsetHeight : 0) - 4, behavior: 'smooth' }); } }
  else if (a === 'copymiss') { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied. Paste it into the 쇼핑 note.'); } catch (err) { prompt('Copy these lines:', el.dataset.v); } }
  else if (a === 'backup') backup();
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.a === 'vnote') { const k = el.closest('[data-k]').dataset.k; memOf(k).verdict.note = el.value.trim(); saveMem(); toast('Saved'); }
  if (el.dataset.a === 'restore' && el.files[0]) restore(el.files[0]);
});
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; render(); scrollTo(0, 0); } });

function pickPhoto(k) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true;
  document.body.appendChild(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove(); if (!f) return;
    try { const b = await shrink(f); await idb.put(k, b); if (photoURL[k]) URL.revokeObjectURL(photoURL[k]); photoURL[k] = URL.createObjectURL(b); render(); toast('Saved. You will see it next trip.'); prepBackup(); }
    catch (err) { toast('Could not save that photo'); }
  };
  inp.click();
}

// The backup file is built ahead of time so the Save tap can open the share sheet straight away (iOS needs that).
let backupFile = null;
async function prepBackup() {
  const photos = {};
  try { for (const k of await idb.keys() || []) { const b = await idb.get(k); photos[k] = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); } } catch (e) {}
  const data = JSON.stringify({ app: 'grab', v: 2, at: new Date().toISOString(), mem, hist, photos });
  backupFile = new File([data], `grab-backup-${today()}.json`, { type: 'application/json' });
}
function backup() {
  if (!backupFile) { prepBackup().then(() => toast('Ready. Tap Save backup again.')); return; }
  const file = backupFile;
  const doneOk = () => { store.set('backupAt', Date.now()); render(); };
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: 'Grab backup' }).then(doneOk).catch(e => { if (e.name !== 'AbortError') download(file, doneOk); });
  } else download(file, doneOk);
}
function download(file, ok) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); ok(); }
async function restore(f) {
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'grab') throw 0;
    for (const [k, v] of Object.entries(d.mem || {})) { const m = memOf(k); const seen = new Set(m.buys.map(b => b.d)); m.buys = [...m.buys, ...(v.buys || []).filter(b => !seen.has(b.d))].sort((a, b) => a.d < b.d ? -1 : 1); if (v.verdict && (!m.verdict || v.verdict.d > m.verdict.d)) m.verdict = v.verdict; if (v.teach && !m.teach) m.teach = v.teach; }
    const have = new Set(hist.map(h => h.d + h.text)); hist = [...hist, ...(d.hist || []).filter(h => !have.has(h.d + h.text))].sort((a, b) => a.d < b.d ? -1 : 1).slice(-60);
    for (const [k, u] of Object.entries(d.photos || {})) { const b = await (await fetch(u)).blob(); await idb.put(k, b); photoURL[k] = URL.createObjectURL(b); }
    saveMem(); store.set('hist', hist); render(); toast('Backup restored');
  } catch (e) { toast('That file is not a Grab backup'); }
}

// ---------- start
window.addEventListener('hashchange', takeIncoming);
(async () => {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  setTimeout(prepBackup, 1500);
  takeIncoming();
  render();
  await loadPhotos(); if (Object.keys(photoURL).length) render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
window.__grab = { parse, matchItem, translateNote };
