/* ===========================================================================
   app.js – UI layer (vanilla JS). Views are template-string functions;
   all taps go through one delegated click handler using data-act attributes.
   Boot / login / sync-pill wiring is at the bottom of this file (index.html only registers the service worker).
   =========================================================================== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RM = n => 'RM ' + (Math.round((+n || 0) * 100) / 100).toFixed(2);
const ST = { inquiry: ['Inquiry / Quoted', 'yellow'], confirmed: ['Confirmed', 'blue'], completed: ['Completed', 'green'], cancelled: ['Cancelled', 'red'] };
const PAYCOL = { 'Unpaid': 'red', 'Deposit Paid': 'yellow', 'Fully Paid': 'green' };
const fmtDate = d => new Date(d + 'T00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtRange = (startD, endD) => (!endD || endD === startD) ? fmtDate(startD) : `${fmtDate(startD)} – ${fmtDate(endD)}`;
const fmtTime = t => {
  if (t === '24:00') return '12:00 am';
  const [h, m] = String(t || '00:00').split(':');
  return ((+h % 12) || 12) + ':' + m + (+h < 12 ? ' am' : ' pm');
};
const waNum = p => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('60') ? d : '60' + d.replace(/^0/, ''); };
const wa = (p, text = '') => 'https://wa.me/' + waNum(p) + (text ? '?text=' + encodeURIComponent(text) : '');
const gmap = a => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a || '');
const waze = a => 'https://waze.com/ul?q=' + encodeURIComponent(a || '') + '&navigate=yes';
const cmp = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
const num = (d, ks) => { const o = { ...d }; ks.forEach(k => o[k] = +d[k] || 0); return o; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); };
const copy = async t => { try { await navigator.clipboard.writeText(t); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); } toast('Copied – paste into WhatsApp ✅'); };
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); };

/* ---------------------- text helpers: names, kids, race ---------------------- */
const titleCase = s => String(s || '').trim().replace(/\s+/g, ' ').split(' ').map(w => (w === w.toUpperCase() && w.length > 3 && /[A-Z]/.test(w) ? w.toLowerCase() : w)).join(' ')
  .replace(/(^|[\s\-(])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
const cname = c => titleCase((c && c.parent) || '');
const RACES = ['Malay', 'Chinese', 'Indian', 'Bumiputera Sabah/Sarawak', 'Lain-lain'];
const raceSel = v => `<select name="race"><option value="">— Pilih —</option>${RACES.map(r => `<option ${r === v ? 'selected' : ''}>${r}</option>`).join('')}</select>`;
const AGE_RE = /^\d+(\.\d+)?\s*(y|yr|yrs|year|years|yo|m|mo|mth|mths|month|months|thn|tahun|bln|bulan)?(\s*\d+\s*(m|mo|mth|mths|month|months|bln|bulan)?)?$/i;
const parseKids = t => {
  const out = [];
  String(t || '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).forEach(s => {
    const m = s.match(/^(.*?)\s*\((.*?)\)\s*$/);
    if (m) out.push({ name: m[1].trim(), age: m[2].trim() });
    else if (AGE_RE.test(s) && out.length && !out[out.length - 1].age) out[out.length - 1].age = s;
    else out.push({ name: s, age: '' });
  });
  return out;
};
const clientKids = c => (c && c.kids && c.kids.length) ? c.kids : parseKids(c && c.children);
const kidsText = ks => ks.filter(k => k.name).map(k => k.age ? `${k.name} (${k.age})` : k.name).join(', ');

/* ---------------------- date-range & hours helpers ---------------------- */
const readEndDate = (rec, fallbackStart = '') => {
  const sd = String((rec && (rec.date || rec.req_date)) || fallbackStart || Store.today()).slice(0, 10);
  const raw = (rec && (rec.endDate || rec.end_date)) || '';
  if (raw) {
    const ed = String(raw).slice(0, 10);
    if (ed >= sd) return ed;
  }
  const m = String((rec && rec.notes) || '').match(/\bEnd Date:\s*(\d{4}-\d{2}-\d{2})\b/i);
  if (m && m[1] >= sd) return m[1];
  return sd;
};
const withEndDateTag = (notes, sd, ed) => {
  const cleaned = String(notes || '').replace(/\s*(?:\|\s*)?\bEnd Date:\s*\d{4}-\d{2}-\d{2}\b/gi, '').trim();
  if (!ed || ed <= sd) return cleaned;
  return cleaned ? `${cleaned}\nEnd Date: ${ed}` : `End Date: ${ed}`;
};
const DAILY_REPEAT_TAG = 'Schedule: same time each day';
const stripDailyRepeatTag = notes => String(notes || '').split(/\r?\n/)
  .map(line => line.split(/\s*\|\s*/).filter(part => !/^Schedule:\s*same time each day$/i.test(part.trim())).join(' | ').trim())
  .filter(Boolean).join('\n');
const withDailyRepeatTag = (notes, enabled) => {
  const cleaned = stripDailyRepeatTag(notes);
  return enabled ? [cleaned, DAILY_REPEAT_TAG].filter(Boolean).join('\n') : cleaned;
};
const dailyRepeatForForm = form => {
  const button = form.querySelector('[data-act="toggleDailyRepeat"]');
  return !!button && button.dataset.dailyRepeat === 'true';
};
const bookingNotesForForm = form => withDailyRepeatTag(form.elements.notes.value, dailyRepeatForForm(form));
const effEndDate = b => readEndDate(b, b && b.date ? b.date : Store.today());
const isDailyRepeat = rec => !!(rec && (rec.dailyRepeat === true || rec.daily_repeat === true))
  || /Schedule: same time each day/i.test(String((rec && rec.notes) || ''));
const rangeDayCount = rec => {
  const sd = String((rec && (rec.date || rec.req_date)) || Store.today()).slice(0, 10);
  const ed = readEndDate(rec, sd);
  return Math.max(1, Math.round((new Date(ed + 'T00:00') - new Date(sd + 'T00:00')) / 86400000) + 1);
};
const sessionTimeText = b => `${fmtTime(b.start)}–${fmtTime(b.end)}${isDailyRepeat(b) ? ` each day × ${rangeDayCount(b)} days` : ''}`;
const calcDailySessionHours = m => {
  const sM = toMins(m.start), eM = toMins(m.end);
  if (sM === null || eM === null) return 0;
  let dailyMins = eM - sM;
  if (dailyMins <= 0) dailyMins += 1440;
  return Math.round((dailyMins / 60) * 100) / 100;
};
const calcRangeHours = m => {
  const sd = m.date || Store.today();
  const ed = readEndDate(m, sd);
  const sM = toMins(m.start), eM = toMins(m.end);
  if (sM === null || eM === null) return 0;
  if (isDailyRepeat(m)) {
    return Math.round((rangeDayCount(m) * calcDailySessionHours(m)) * 100) / 100;
  }
  const dayDiff = Math.max(0, Math.round((new Date(ed + 'T00:00') - new Date(sd + 'T00:00')) / 86400000));
  const totalMins = dayDiff * 1440 + eM - sM;
  return totalMins > 0 ? Math.round((totalMins / 60) * 100) / 100 : 0;
};
const calcWithRange = b => {
  const baseCalc = Store.calc(b);
  const hours = calcRangeHours(b);
  const base = b.rateType === 'hour' ? Math.round(hours * (+b.rate || 0) * 100) / 100 : (+b.rate || 0);
  const total = Math.round((base + (+b.transport || 0) + (+b.overtime || 0) + (+b.holiday || 0)) * 100) / 100;
  const isQuote = b.status === 'inquiry';
  const depoAmt = +b.deposit || 0;
  const paid = isQuote ? 0 : (b.fullyPaid ? total : depoAmt);
  const balance = isQuote
    ? Math.max(0, Math.round((total - depoAmt) * 100) / 100)
    : Math.max(0, Math.round((total - paid) * 100) / 100);
  const pay = isQuote
    ? 'Unpaid'
    : (balance <= 0 && total > 0 ? 'Fully Paid' : (paid > 0 ? 'Deposit Paid' : 'Unpaid'));
  return { ...baseCalc, hours, base, total, paid, balance, pay };
};

/* ---------------------- sheet (bottom-sheet) with stable mobile scrolling ---------------------- */
let sheetTimer, scrollLockY = 0;
const isSheetOpen = () => !!document.querySelector('#sheet.show');
const lockScroll = on => {
  const b = document.body;
  if (on && !b.classList.contains('sheet-open')) { scrollLockY = window.scrollY; b.style.top = -scrollLockY + 'px'; b.classList.add('sheet-open'); }
  else if (!on && b.classList.contains('sheet-open')) { b.classList.remove('sheet-open'); b.style.top = ''; window.scrollTo(0, scrollLockY); }
};
const fitSheet = () => {
  const s = $('#sheet'), vv = window.visualViewport; if (!s) return;
  if (vv && s.classList.contains('show')) { s.style.height = vv.height + 'px'; s.style.top = vv.offsetTop + 'px'; }
  else { s.style.height = ''; s.style.top = ''; }
};
if (window.visualViewport) { visualViewport.addEventListener('resize', fitSheet); visualViewport.addEventListener('scroll', fitSheet); }
const sheet = h => {
  clearTimeout(sheetTimer); const s = $('#sheet'); s.classList.remove('closing');
  $('#sheet .panel').innerHTML = h + '<button class="btn ghost" data-act="close">Close</button>';
  s.classList.add('show'); lockScroll(true); fitSheet(); $('#sheet .panel').scrollTop = 0;
};
const closeSheet = () => {
  state.pendingBookingDraft = null; state.activeRequestId = null; state.profileId = null;
  const s = $('#sheet'); if (!s.classList.contains('show')) return;
  s.classList.add('closing'); clearTimeout(sheetTimer);
  sheetTimer = setTimeout(() => { s.classList.remove('show', 'closing'); lockScroll(false); fitSheet(); }, 200);
};
document.addEventListener('focusin', e => {
  if (e.target.closest && e.target.closest('#sheet .panel') && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320);
});

const state = {
  tab: 'home',
  sched: 'calendar',
  money: 'all',
  q: '',
  month: Store.today().slice(0, 7),
  monthLockUntil: 0,
  homeDetail: null,
  pendingBookingDraft: null,
  pendingRequests: [],
  activeRequestId: null,
  profileId: null,
  calMonth: Store.today().slice(0, 7),
  calDate: Store.today()
};

const head = (t, sub = '') => {
  const reqCount = (state.pendingRequests || []).length;
  const reqBtn = Store.requests
    ? `<button class="btn mini" data-act="openRequests" aria-label="Incoming Requests">📥 Requests${reqCount ? ` (${reqCount})` : ''}</button>`
    : '';
  return `<div class="hd"><div><h1>${t}</h1><p>${sub}</p></div><div class="row" style="gap:6px;align-items:center">${reqBtn}<button class="ic" data-act="refresh" aria-label="Refresh">🔄</button><button class="ic" data-act="settings" aria-label="Settings">⚙️</button></div></div>`;
};
const chips = (items, cur, act) => `<div class="chips">${items.map(([k, l]) => `<button class="chip ${k === cur ? 'on' : ''}" data-act="${act}" data-id="${k}">${l}</button>`).join('')}</div>`;

/* extra styles (injected so only app.js has to be replaced) */
document.head.insertAdjacentHTML('beforeend', `<style>
.steps{display:flex;gap:4px;margin:10px 0 6px}
.steps span{flex:1;text-align:center;font-size:11px;font-weight:600;padding:6px 0;border-radius:99px;background:#f3eefb;color:var(--mut);transition:background .2s,color .2s}
.steps .done{background:#dff5e8;color:#1d7a46}.steps .on{background:var(--pri);color:#fff}
.qlist{display:flex;gap:8px;overflow-x:auto;padding:2px 0 8px;-webkit-overflow-scrolling:touch}
.qcard{flex:0 0 auto;min-width:170px;text-align:left;background:#fff;border:1.5px solid var(--line);border-radius:14px;padding:10px 12px;display:flex;flex-direction:column;gap:2px;color:var(--ink);font-size:13px}
.qcard b{font-size:14px}.qcard span{color:var(--mut)}.qcard .tot{color:var(--pri);font-weight:700}
.qbanner{background:#fff3bf;color:#8a6d00;border-radius:12px;padding:10px 12px;margin:8px 0;font-size:14px;display:flex;gap:10px;align-items:center;justify-content:space-between}
.qbanner.ok{background:#dff5e8;color:#1d7a46;justify-content:flex-start}
.sec{margin:18px 0 8px}.sec h3{margin:0}
.btn.mini{background:#f3eefb;color:var(--pri);padding:8px 12px;font-size:13px;min-height:36px;width:auto;margin:0}
.flowhint{font-size:13px;color:var(--mut);margin:0 0 12px}
.locrow,.kidrow{display:grid;gap:6px;border:1.5px solid var(--line);border-radius:12px;padding:8px;background:#fff;margin-top:8px}
.locrow .row .btn{flex:1}.kidrow{grid-template-columns:1fr 110px auto;align-items:center}.kidrow .btn{min-height:44px}
.tag{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;margin-left:4px}.tag.ok{background:#dff5e8;color:#1d7a46}.tag.warn{background:#fff3bf;color:#8a6d00}
.hero.tap{cursor:pointer}.dist{margin-top:4px;font-size:14px}
.ic.spin,.ic .spin{animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
/* stable popups on phones */
body.sheet-open{position:fixed;left:0;right:0;width:100%;overflow:hidden}
#sheet{bottom:auto;height:100vh;height:100dvh;overscroll-behavior:contain;-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}
#sheet .panel{max-height:92%;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;scroll-padding-bottom:90px;padding-bottom:calc(24px + env(safe-area-inset-bottom))}
input,select,textarea{scroll-margin-bottom:90px}
</style>`);

/* ---------------------- locations (one client, many places) ---------------------- */
const clientLocs = c => !c ? [] : (c.locations && c.locations.length ? c.locations : (c.address ? [{ id: 'main', label: 'Alamat utama', address: c.address }] : []));
const freshKm = l => (l && l.km != null && l.km !== '' && (!l.distFor || l.distFor === l.address)) ? +l.km : null;
const bookingLoc = b => {
  const locs = clientLocs(Store.client(b.clientId));
  const mk = l => ({ id: l.id, label: l.label || '', address: l.address, km: freshKm(l), toll: freshKm(l) != null ? (+l.toll || 0) : null, tollSrc: l.tollSrc || '' });
  const live = b.locId && locs.find(l => l.id === b.locId);
  if (live) return mk(live);
  if (b.locAddress) return { id: '', label: b.locLabel || '', address: b.locAddress, km: null, toll: null, tollSrc: '' };
  return locs[0] ? mk(locs[0]) : { id: '', label: '', address: '', km: null, toll: null, tollSrc: '' };
};
const AUTO_LOC = ['Alamat utama', 'Lain-lain'];
const locName = b => { const l = bookingLoc(b); return l.label && !AUTO_LOC.includes(l.label) ? l.label : l.address; };
const locShort = b => { const n = locName(b); return n.length > 40 ? n.slice(0, 40) + '…' : n; };
const payLines = s => [(s.bank || s.acc) ? `💳 ${[s.bank, s.acc].filter(Boolean).join(' ')}${s.accName ? ` (${s.accName})` : ''}` : null].filter(Boolean);

const BLD_RE = /\b(residensi|residences?|residency|suites?|condominium|condo|apartment|apartments|pangsapuri|villa|heights|tower|flat|hall|taska|tadika|sekolah|school|hospital|mall|hotel|masjid|surau|kolej|college|universiti|university|klinik|clinic|resort|vista|sentral|square|plaza|menara|park)\b/i;
const STREET_RE = /^(jalan|jln|lorong|lrg|persiaran|lebuh|lebuhraya|no\.?|lot|blok|block|unit|level|tingkat|\d)/i;
function suggestLocName(addr) {
  const segs = String(addr || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!segs.length) return '';
  const clean = s => s.replace(/^(tower|blok|block)\s+\w+\s*[-:]?\s*/i, '').replace(/^unit\s+[\w-]+\s*/i, '').trim();
  for (const s of segs) { const c = clean(s); if (BLD_RE.test(s) && !STREET_RE.test(s) && c.length > 3) return titleCase(c); }
  const pi = segs.findIndex(s => /\b\d{5}\b/.test(s));
  const city = pi >= 0 ? segs[pi].replace(/\d{5}/, '').trim() : '';
  const prev = pi > 0 ? segs[pi - 1] : '';
  const area = prev && !STREET_RE.test(prev) ? prev : city;
  if (area) return 'Rumah ' + titleCase(area);
  const first = segs.find(s => !STREET_RE.test(s)) || segs[0];
  return titleCase(first).slice(0, 40);
}

const locRow = (l = {}) => {
  const auto = !l.label || AUTO_LOC.includes(l.label);
  const note = freshKm(l) != null ? `${l.tollSrc === 'google' ? 'Google' : l.tollSrc === 'manual' ? 'Manual' : 'Anggaran'}` : 'Belum dikira';
  return `<div class="locrow"><input type="hidden" name="locId" value="${esc(l.id || 'l' + Math.random().toString(36).slice(2, 8))}">
  <input type="hidden" name="locDistFor" value="${esc(l.distFor || '')}"><input type="hidden" name="locTollSrc" value="${esc(l.tollSrc || '')}"><input type="hidden" name="locManual" value="">
  <input name="locLabel" placeholder="Nama lokasi (auto dari alamat)" value="${esc(auto ? suggestLocName(l.address) : l.label)}" data-auto="${auto ? '1' : ''}">
  <input name="locAddr" placeholder="Alamat penuh" value="${esc(l.address)}">
  <div class="two"><label>Jarak (km) <input name="locKm" type="number" step="0.1" inputmode="decimal" value="${freshKm(l) ?? ''}"></label>
  <label>Toll (RM) <input name="locToll" type="number" step="0.1" inputmode="decimal" value="${freshKm(l) != null ? (l.toll ?? '') : ''}"></label></div>
  <div class="mut" style="font-size:12px">Dari Horizon Suites, Bandar Sunsuria · sehala · ${note}</div>
  <div class="row"><button type="button" class="btn mini" data-act="autoLocName">✨ Nama auto</button><button type="button" class="btn mini" data-act="calcLocDist">🚗 Kira jarak</button><button type="button" class="btn mini" data-act="delLoc">✕ Buang</button></div></div>`;
};
const kidRow = (k = {}) => `<div class="kidrow"><input name="kidName" placeholder="Nama anak" value="${esc(k.name)}" autocomplete="off"><input name="kidAge" placeholder="Umur (2 yrs)" value="${esc(k.age)}" autocomplete="off"><button type="button" class="btn mini" data-act="delKid" aria-label="Buang">✕</button></div>`;

function locFieldHtml(clientId, b = {}) {
  const locs = clientLocs(Store.client(clientId));
  const known = locs.some(l => l.id === b.locId), other = !known && !!b.locAddress;
  const pick = known ? b.locId : other ? '__other__' : (locs[0] ? locs[0].id : '__other__');
  return `<label>📍 Lokasi <select name="locId">${locs.map(l => `<option value="${esc(l.id)}" ${l.id === pick ? 'selected' : ''}>${esc(l.label || 'Lokasi')} – ${esc(l.address.slice(0, 40))}</option>`).join('')}<option value="__other__" ${pick === '__other__' ? 'selected' : ''}>✏️ Lokasi lain…</option></select></label>
    <div id="locOther" style="${pick === '__other__' ? '' : 'display:none'}"><label>Alamat lokasi lain <input name="locCustom" value="${esc(other ? b.locAddress : '')}" placeholder="Alamat penuh"></label></div>`;
}

/* ---------------------- distance & toll from the fixed origin ---------------------- */
const ORIGIN_ADDR = 'Tower A, Horizon Suites, Jalan HVO, Bandar Sunsuria, 43900 Sepang, Selangor';
const ORIGIN_TRIES = [ORIGIN_ADDR, 'Horizon Suites, Bandar Sunsuria, Sepang, Selangor', 'Bandar Sunsuria, 43900 Sepang, Selangor'];
const ORIGIN_KEY = 'babysitter_origin_v1', GKEY = 'babysitter_gmaps_key', TOLL_PER_KM = 0.15;
const r1 = n => Math.round(n * 10) / 10;
async function geocode(queries) {
  for (const q of [...new Set(queries.filter(Boolean))]) {
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=my&q=' + encodeURIComponent(q));
      if (r.ok) { const j = await r.json(); if (j[0]) return { lat: +j[0].lat, lon: +j[0].lon }; }
    } catch (_) { }
    await sleep(1100);
  }
  return null;
}
async function osrmRoute(a, b) {
  const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false&steps=true`);
  const j = await r.json();
  if (j.code !== 'Ok' || !j.routes[0]) throw new Error('no route');
  let tollM = 0;
  j.routes[0].legs.forEach(l => l.steps.forEach(s => { if (/(^|;)\s*E\d+/i.test(s.ref || '')) tollM += s.distance; }));
  return { km: j.routes[0].distance / 1000, tollKm: tollM / 1000 };
}
async function googleRoute(dest, key) {
  const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'routes.distanceMeters,routes.travelAdvisory.tollInfo' },
    body: JSON.stringify({ origin: { address: ORIGIN_ADDR }, destination: { address: dest }, travelMode: 'DRIVE', extraComputations: ['TOLLS'], regionCode: 'MY' })
  });
  if (!r.ok) throw new Error('google ' + r.status);
  const rt = ((await r.json()).routes || [])[0]; if (!rt) throw new Error('google no route');
  const p = rt.travelAdvisory && rt.travelAdvisory.tollInfo && rt.travelAdvisory.tollInfo.estimatedPrice;
  return { km: rt.distanceMeters / 1000, toll: p && p.length ? p.reduce((s, x) => s + (+x.units || 0) + (x.nanos || 0) / 1e9, 0) : null };
}
async function calcDistance(addr) {
  const key = localStorage.getItem(GKEY);
  if (key) { try { const g = await googleRoute(addr, key); if (g.toll != null) return { km: r1(g.km), toll: r1(g.toll), src: 'google' }; } catch (e) { console.warn('[google]', e); } }
  let o = null; try { o = JSON.parse(localStorage.getItem(ORIGIN_KEY) || 'null'); } catch (_) { }
  if (!o) { o = await geocode(ORIGIN_TRIES); if (!o) throw new Error('origin'); localStorage.setItem(ORIGIN_KEY, JSON.stringify(o)); await sleep(1100); }
  const segs = String(addr).split(',').map(s => s.trim());
  const d = await geocode([addr, segs.slice(-3).join(', '), (String(addr).match(/\d{5}[^,]*(,[^,]*)?/) || [])[0], segs.slice(-2).join(', ')]);
  if (!d) throw new Error('geocode');
  const rt = await osrmRoute(o, d);
  return { km: r1(rt.km), toll: r1(rt.tollKm * TOLL_PER_KM), src: 'estimate' };
}
async function ensureDistance(clientId, locId, { force = false, manual = false } = {}) {
  const c = Store.client(clientId); if (!c) return false;
  const locs = clientLocs(c).map(l => ({ ...l })), l = locs.find(x => x.id === locId); if (!l || !l.address) return false;
  if (!force && freshKm(l) != null) return true;
  try {
    const d = await calcDistance(l.address);
    Object.assign(l, { km: d.km, toll: d.toll, tollSrc: d.src, distFor: l.address });
    Store.saveClient({ ...c, locations: locs });
    return true;
  } catch (e) { console.warn('[distance]', e); if (manual) toast('Tak dapat kira jarak – isi km / toll manual dalam Client'); return false; }
}
async function autoCalcClientDistances(clientId) {
  const c = Store.client(clientId); if (!c || !navigator.onLine) return;
  const todo = clientLocs(c).filter(l => l.address && freshKm(l) == null);
  if (!todo.length) return;
  toast('Mengira jarak & toll…');
  for (const l of todo) { await ensureDistance(clientId, l.id); }
  if (!isSheetOpen()) render();
}
const distTried = new Set();
function maybeAutoDistance() {
  if (state.tab !== 'home' || !navigator.onLine) return;
  const nx = nextSessionOf(Store.bookings()); if (!nx) return;
  const loc = bookingLoc(nx); if (!loc.id || loc.km != null || !loc.address) return;
  const key = nx.clientId + '|' + loc.id + '|' + loc.address; if (distTried.has(key)) return; distTried.add(key);
  ensureDistance(nx.clientId, loc.id).then(ok => { if (ok && !isSheetOpen()) render(); });
}
const distHtml = (loc, clientId) => loc.km != null
  ? `🚗 ${loc.km.toFixed(1)} km · 💳 Toll ${loc.tollSrc === 'estimate' || !loc.tollSrc ? '≈ ' : ''}${RM(loc.toll)} <span class="mut">(sehala)</span>`
  : (loc.id && loc.address ? `<button type="button" class="btn mini" data-act="calcDist" data-client="${esc(clientId)}" data-loc="${esc(loc.id)}">🚗 Kira jarak &amp; toll</button>` : '');

/* ---------------------- send WhatsApp ---------------------- */
function sendWA(c, text) {
  window.open(wa(c.phone, text), '_blank', 'noopener');
  toast('Dibuka di WhatsApp – tekan Send');
  return true;
}

/* ---------------------- availability helpers (24 hours: 00:00 - 24:00) ---------------------- */
const toMins = t => {
  if (!t || !t.includes(':')) return null;
  if (t === '24:00') return 1440;
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};
const fromMins = mins => {
  if (mins >= 1440) return '24:00';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};
const shiftDateStr = (dateStr, delta) => {
  const d = new Date(String(dateStr).slice(0, 10) + 'T00:00');
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const shiftYm = (ym, delta) => {
  const [y, m] = (ym || Store.today().slice(0, 7)).split('-').map(Number);
  const d = new Date(y, (m - 1) + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const dayBookings = (dateStr, ignoreId = '') => Store.bookings()
  .filter(b => {
    if (b.status === 'cancelled' || (ignoreId && b.id === ignoreId)) return false;
    const sd = String(b.date || '').slice(0, 10);
    if (!sd) return false;
    const ed = readEndDate(b, sd);
    const rawS = toMins(b.start), rawE = toMins(b.end);
    const occupiedThrough = isDailyRepeat(b) && rawS !== null && rawE !== null && rawE <= rawS
      ? shiftDateStr(ed, 1)
      : ed;
    return sd <= dateStr && occupiedThrough >= dateStr;
  })
  .sort(cmp);

const calcFreeSlots = (dateStr, ignoreId = '', dayStart = 0, dayEnd = 24 * 60) => {
  const busy = dayBookings(dateStr, ignoreId)
    .flatMap(b => {
      const sd = String(b.date || '').slice(0, 10);
      const ed = readEndDate(b, sd);
      const rawS = toMins(b.start);
      const rawE = toMins(b.end);
      if (rawS === null || rawE === null) return null;
      if (isDailyRepeat(b)) {
        const intervals = [];
        if (dateStr >= sd && dateStr <= ed) {
          intervals.push({ s: rawS, e: rawE > rawS ? rawE : 1440, b });
        }
        if (rawE > 0 && rawE <= rawS && dateStr > sd && dateStr <= shiftDateStr(ed, 1)) {
          intervals.push({ s: 0, e: rawE, b });
        }
        return intervals;
      }
      let s = rawS, e = rawE;
      if (ed > sd) {
        if (dateStr === sd) { s = rawS; e = 1440; }
        else if (dateStr === ed) { s = 0; e = rawE > 0 ? rawE : 1440; }
        else { s = 0; e = 1440; }
      } else if (rawE <= rawS) {
        s = rawS; e = 1440;
      }
      return [{ s, e, b }];
    })
    .filter(x => x && x.s !== null && x.e !== null && x.e > x.s)
    .sort((a, b) => a.s - b.s);
  const free = [];
  let cursor = dayStart;
  for (const item of busy) {
    const s = Math.max(dayStart, item.s);
    const e = Math.min(dayEnd, item.e);
    if (s > cursor) free.push([cursor, s]);
    if (e > cursor) cursor = e;
  }
  if (dayEnd > cursor) free.push([cursor, dayEnd]);
  return { free, busy };
};

/* ---------------------- incoming booking requests ---------------------- */
const deletedReq = new Set();
let reqSeq = 0;
async function refreshPendingRequests(renderAfter = false) {
  if (!Store.requests || typeof Store.requests.listPending !== 'function') return;
  const seq = ++reqSeq;
  try {
    const rows = (await Store.requests.listPending()).filter(r => !deletedReq.has(String(r.id)));
    if (seq !== reqSeq) return;
    const changed = rows.length !== (state.pendingRequests || []).length;
    state.pendingRequests = rows;
    if (renderAfter && changed && !isSheetOpen()) render();
  } catch (_) { }
}

function normalizePhone(p) { return String(p || '').replace(/\D+/g, '').replace(/^60/, '0'); }

function findMatchingClient(reqRow) {
  const clients = Store.clients() || [];
  const reqPhone = normalizePhone(reqRow.phone);
  if (!reqPhone) return null;
  return clients.find(c => normalizePhone(c.phone) === reqPhone) || null;
}
const reqKids = r => (Array.isArray(r.kids) && r.kids.length) ? r.kids.map(k => ({ name: titleCase(k.name), age: k.age || '' })) : parseKids(r.children);

function extractReqEndDate(r) {
  return readEndDate(r, r && r.req_date ? r.req_date : Store.today());
}

function reqDateRangeText(r) {
  const sd = String((r && r.req_date) || '').slice(0, 10);
  const ed = extractReqEndDate(r);
  return (!ed || ed === sd) ? sd : `${sd} → ${ed}`;
}

function requestsSheet() {
  const list = (state.pendingRequests || []).filter(r => !deletedReq.has(String(r.id)));
  const itemsHtml = list.length ? list.map(r => {
    const matched = findMatchingClient(r);
    const matchBadge = matched ? `<span class="tag ok">Matched: ${esc(cname(matched))}</span>` : `<span class="tag warn">New client</span>`;
    return `
      <div class="card" style="margin-top:10px" data-req-card="${esc(r.id)}">
        <div class="row" style="align-items:flex-start;gap:8px">
          <div style="flex:1;min-width:0">
            <b>${esc(titleCase(r.parent_name))}</b> ${matchBadge}
            <div class="mut">${esc(r.phone)}${r.race ? ` • ${esc(r.race)}` : ''}</div>
          </div>
          <button type="button" class="btn mini" style="background:#fff5f5;color:#b42323;flex:0 0 auto" data-act="removeRequest" data-id="${esc(r.id)}" aria-label="Remove request">🗑</button>
        </div>
        <div style="margin-top:4px">
          <div class="mut">📅 ${esc(reqDateRangeText(r))} (${esc(String(r.start_time).slice(0, 5))}–${esc(String(r.end_time).slice(0, 5))})</div>
          <div class="mut">📍 ${esc(r.location)}</div>
          <div class="mut">👶 ${esc(kidsText(reqKids(r)) || r.children)}</div>
          ${r.outing === 'Yes' ? `<div class="mut" style="color:#8a6d00;font-weight:600">🎉 Outing / event: ${esc(r.outing_details || 'Yes')}</div>` : ''}
          ${r.adult_at_home ? `<div class="mut">🏡 Adult at home: ${esc(r.adult_at_home)}</div>` : ''}
          ${r.pickup_dropoff && r.pickup_dropoff !== 'No' ? `<div class="mut">🚗 Pick-up/drop-off: ${esc(r.pickup_dropoff)}</div>` : ''}
          ${r.notes ? `<div class="mut">🍼 Notes: ${esc(r.notes)}</div>` : ''}
        </div>
        <div class="row" style="margin-top:10px;gap:8px">
          <button type="button" class="btn sm alt" style="flex:1" data-act="quoteRequest" data-id="${esc(r.id)}">📋 Create Quotation</button>
          <button type="button" class="btn sm ok" style="flex:1" data-act="useRequest" data-id="${esc(r.id)}">Submit Booking</button>
        </div>
      </div>`;
  }).join('') : `<p class="mut">Tiada permintaan baru buat masa ini.</p>`;
  sheet(`<h2>Incoming Requests (${list.length})</h2>${itemsHtml}`);
}

function prepareRequestDraft(r, targetStatus = 'confirmed') {
  const kids = reqKids(r), addr = String(r.location || '').trim();
  let client = findMatchingClient(r), loc = null;
  if (client) {
    const locs = clientLocs(client).map(l => ({ ...l }));
    loc = locs.find(l => String(l.address || '').trim().toLowerCase() === addr.toLowerCase());
    let changed = false;
    if (!loc && addr) { loc = { id: 'loc_' + Date.now(), label: suggestLocName(addr), address: addr }; locs.push(loc); changed = true; }
    const patch = { ...client, locations: locs };
    if (!client.race && r.race) { patch.race = r.race; changed = true; }
    if (!clientKids(client).length && kids.length) { patch.kids = kids; patch.children = kidsText(kids); changed = true; }
    if (changed) client = Store.saveClient(patch);
  } else {
    loc = addr ? { id: 'loc_' + Date.now(), label: suggestLocName(addr), address: addr } : null;
    client = Store.saveClient({ parent: titleCase(r.parent_name), phone: r.phone, race: r.race || '', kids, children: kidsText(kids) || r.children || '', address: addr, locations: loc ? [loc] : [] });
  }
  const cleanNotes = String(r.notes || '').replace(/\s*\|\s*End Date:\s*\d{4}-\d{2}-\d{2}/gi, '').trim();
  const extraNotes = [
    kids.length ? `Children: ${kidsText(kids)}` : '',
    r.adult_at_home ? `Adult at home: ${r.adult_at_home}` : '',
    r.pickup_dropoff && r.pickup_dropoff !== 'No' ? `Pick-up/drop-off: ${r.pickup_dropoff}` : '',
    cleanNotes
  ].filter(Boolean).join('\n');
  const sd = String(r.req_date || Store.today()).slice(0, 10);
  const ed = extractReqEndDate(r);
  state.activeRequestId = r.id;
  bookingForm(null, targetStatus, {
    clientId: client.id, date: sd, endDate: ed,
    start: String(r.start_time || '').slice(0, 5), end: String(r.end_time || '').slice(0, 5),
    locId: loc ? loc.id : '', locLabel: loc ? loc.label : '', locAddress: addr,
    outing: r.outing === 'Yes' ? (r.outing_details || 'Yes') : '', notes: extraNotes
  });
  if (loc) ensureDistance(client.id, loc.id);
}

function useRequest(r) {
  prepareRequestDraft(r, 'confirmed');
}

function quoteRequest(r) {
  prepareRequestDraft(r, 'inquiry');
}

/* ------------------------------ HOME ------------------------------ */
const nextSessionOf = all => { const now = Store.now(); return all.filter(b => ['inquiry', 'confirmed'].includes(b.status) && b.date + ' ' + b.start >= now).sort(cmp)[0]; };
const owes = b => ['confirmed', 'completed'].includes(b.status) && calcWithRange(b).balance > 0;

function viewHomeDetail(ym, monthLabel, mo) {
  const type = state.homeDetail;
  const titles = { completed: 'Completed Sessions', collected: 'Total Collected', pending: 'Pending Balance', clients: 'Clients This Month', hours: 'Hours Worked', transport: 'Transport Charges', overtime: 'Overtime Charges', holiday: 'Holiday Surcharges', sessions: 'All Active Sessions' };
  const title = titles[type] || 'Monthly Detail';
  const topBar = `<div class="hd">
    <div class="row" style="gap:10px;align-items:center">
      <button type="button" class="btn sm alt" style="width:auto" data-act="backHome">← Back</button>
      <div><h1 style="margin:0">${title}</h1><p style="margin:0">${esc(monthLabel)} (${esc(ym)})</p></div>
    </div>
    <button class="ic" data-act="settings" aria-label="Settings">⚙️</button>
  </div>`;

  if (type === 'clients') {
    const map = new Map();
    mo.forEach(b => {
      const k = calcWithRange(b);
      const cid = b.clientId || b.id;
      const c = Store.client(b.clientId) || { parent: '(deleted client)', children: '' };
      if (!map.has(cid)) map.set(cid, { name: cname(c), children: c.children || '', sessions: 0, hours: 0, total: 0, paid: 0, balance: 0, transport: 0, overtime: 0, holiday: 0 });
      const item = map.get(cid);
      item.sessions += 1; item.hours += k.hours; item.total += k.total; item.paid += k.paid; item.balance += k.balance;
      item.transport += +b.transport || 0; item.overtime += +b.overtime || 0; item.holiday += +b.holiday || 0;
    });
    const rows = [...map.values()];
    const html = rows.length ? rows.map(r => {
      const extras = [r.transport ? `🚗 Transport ${RM(r.transport)}` : null, r.overtime ? `⏱ OT ${RM(r.overtime)}` : null, r.holiday ? `🎉 Holiday ${RM(r.holiday)}` : null].filter(Boolean);
      return `<div class="card">
        <div class="row"><b>${esc(r.name)}</b><span class="badge blue">${r.sessions} session${r.sessions > 1 ? 's' : ''}</span></div>
        <div class="mut">${r.hours.toFixed(1)}h total${r.children ? ` · 👶 ${esc(r.children)}` : ''}</div>
        ${extras.length ? `<div class="mut" style="margin-top:4px">${extras.join(' · ')}</div>` : ''}
        <div class="row" style="margin-top:6px"><span>Total: <b>${RM(r.total)}</b></span><span>Paid: <b>${RM(r.paid)}</b></span></div>
      </div>`;
    }).join('') : `<div class="card empty">No clients for ${esc(monthLabel)}</div>`;
    return topBar + html;
  }

  let list = mo;
  if (type === 'completed') list = mo.filter(b => b.status === 'completed');
  else if (type === 'collected') list = mo.filter(b => calcWithRange(b).paid > 0);
  else if (type === 'pending') list = mo.filter(owes);
  else if (type === 'transport') list = mo.filter(b => (+b.transport || 0) > 0);
  else if (type === 'overtime') list = mo.filter(b => (+b.overtime || 0) > 0);
  else if (type === 'holiday') list = mo.filter(b => (+b.holiday || 0) > 0);

  let sumHighlight = '';
  if (type === 'transport') sumHighlight = `Total Transport: <b>${RM(list.reduce((s, b) => s + (+b.transport || 0), 0))}</b>`;
  else if (type === 'overtime') sumHighlight = `Total Overtime: <b>${RM(list.reduce((s, b) => s + (+b.overtime || 0), 0))}</b>`;
  else if (type === 'holiday') sumHighlight = `Total Holiday: <b>${RM(list.reduce((s, b) => s + (+b.holiday || 0), 0))}</b>`;
  else if (type === 'collected') sumHighlight = `Total Collected: <b>${RM(list.reduce((s, b) => s + calcWithRange(b).paid, 0))}</b>`;
  else if (type === 'pending') sumHighlight = `Total Pending: <b>${RM(list.reduce((s, b) => s + calcWithRange(b).balance, 0))}</b>`;
  else if (type === 'hours') sumHighlight = `Total Hours: <b>${list.reduce((s, b) => s + calcWithRange(b).hours, 0).toFixed(1)}h</b>`;

  const summaryBanner = sumHighlight
    ? `<div class="card" style="margin-bottom:10px"><div class="row"><span>${list.length} matching item(s)</span><span>${sumHighlight}</span></div></div>`
    : `<div class="mut" style="margin-bottom:8px">${list.length} item(s)</div>`;

  const cardsHtml = list.length ? list.map(b => {
    const c = Store.client(b.clientId) || { parent: '(deleted client)', children: '' };
    const k = calcWithRange(b);
    const [l, col] = ST[b.status];
    let metricLine = `Total <b>${RM(k.total)}</b>`;
    if (type === 'transport') metricLine = `Transport: <b>${RM(b.transport)}</b> · Total ${RM(k.total)}`;
    else if (type === 'overtime') metricLine = `Overtime: <b>${RM(b.overtime)}</b> · Total ${RM(k.total)}`;
    else if (type === 'holiday') metricLine = `Holiday: <b>${RM(b.holiday)}</b> · Total ${RM(k.total)}`;
    else if (type === 'collected') metricLine = `Paid: <b>${RM(k.paid)}</b> · Total ${RM(k.total)}`;
    else if (type === 'pending') metricLine = `Paid ${RM(k.paid)} · Baki: <b>${RM(k.balance)}</b> · Total ${RM(k.total)}`;
    else if (type === 'hours') metricLine = `Duration: <b>${k.hours.toFixed(1)}h</b> · Total ${RM(k.total)}`;
    return `<div class="card tap" data-act="editBooking" data-id="${b.id}">
      <div class="row"><b>${esc(cname(c))}</b><span class="badge ${col}">${l}</span></div>
      <div class="mut">${fmtRange(b.date, readEndDate(b))} · ${sessionTimeText(b)} (${k.hours.toFixed(1)}h total)</div>
      <div class="row" style="margin-top:6px"><span class="mut">${esc(c.children || '')}</span><span>${metricLine}</span></div>
    </div>`;
  }).join('') : `<div class="card empty">No records for ${esc(title.toLowerCase())} in ${esc(monthLabel)}</div>`;
  return topBar + summaryBanner + cardsHtml;
}

function viewHome() {
  const now = Store.now(), all = Store.bookings();
  const ym = state.month || now.slice(0, 7);
  const mo = all.filter(b => b.date.startsWith(ym) && b.status !== 'cancelled').sort(cmp);
  const [yy, mm] = ym.split('-');
  const monthLabel = new Date(+yy, +mm - 1, 1).toLocaleDateString('en-MY', { month: 'long', year: 'numeric' });

  if (state.homeDetail) return viewHomeDetail(ym, monthLabel, mo);

  const nx = nextSessionOf(all);
  let coll = 0, pend = 0, hrs = 0, trans = 0, ot = 0, hol = 0;
  const clientsSet = new Set();
  mo.forEach(b => {
    const k = calcWithRange(b);
    coll += k.paid;
    if (owes(b)) pend += k.balance;
    hrs += k.hours; trans += +b.transport || 0; ot += +b.overtime || 0; hol += +b.holiday || 0;
    if (b.clientId) clientsSet.add(b.clientId);
  });

  let card = '<div class="card empty">No upcoming sessions 🎈</div>';
  if (nx) {
    const c = Store.client(nx.clientId) || {}, [l, col] = ST[nx.status], loc = bookingLoc(nx);
    card = `<div class="card hero tap" data-act="editBooking" data-id="${nx.id}"><div class="row"><small>NEXT SESSION · tap untuk butiran</small><span class="badge ${col}">${l}</span></div>
      <h2>${esc(cname(c))}</h2><div>📅 ${fmtRange(nx.date, readEndDate(nx))} · ${fmtTime(nx.start)}–${fmtTime(nx.end)}</div>
      <div>👶 ${esc(c.children || '-')}</div><div>📍 ${esc((loc.label ? loc.label + ' · ' : '') + (loc.address || '-'))}</div>
      <div class="dist">${distHtml(loc, nx.clientId)}</div>
      ${nx.outing ? `<div>🎉 Outing / event: ${esc(nx.outing)}</div>` : ''}
      ${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}
      <div class="btns"><a class="btn sm" target="_blank" href="${gmap(loc.address)}">🗺 Google Maps</a><a class="btn sm alt" target="_blank" href="${waze(loc.address)}">🚗 Waze</a><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a></div></div>`;
  }

  return head('Hello Pwincess Hana 👋', 'Your Babysitting Planner Created by Danish with love <3') + card
    + `<div class="row" style="margin-top:14px;gap:8px"><h3 style="margin:0">${monthLabel}</h3>
       <button type="button" class="btn sm alt" style="width:auto" data-act="pickMonth">📅 ${ym} ▾</button></div>
    <div class="grid3">
      <div class="stat tap" data-act="homeDetail" data-id="collected"><small>Total Collected</small><b>${RM(coll)}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="pending"><small>Pending (baki)</small><b>${RM(pend)}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="clients"><small>Clients</small><b>${clientsSet.size}</b></div>
    </div>
    <div class="grid3" style="margin-top:8px">
      <div class="stat tap" data-act="homeDetail" data-id="hours"><small>Hours worked</small><b>${hrs.toFixed(1)}h</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="transport"><small>Transport</small><b>${RM(trans)}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="overtime"><small>Overtime</small><b>${RM(ot)}</b></div>
    </div>
    <div class="grid3" style="margin-top:8px">
      <div class="stat tap" data-act="homeDetail" data-id="holiday"><small>Holiday</small><b>${RM(hol)}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="sessions"><small>Sessions</small><b>${mo.length}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="completed"><small>Completed</small><b>${mo.filter(b => b.status === 'completed').length}</b></div>
    </div>
    <div class="btns big"><button class="btn" data-act="newBooking">＋ New Booking</button><button class="btn alt" data-act="newQuote">＋ New Quote</button></div>`;
}

/* ---------------------------- SCHEDULE ---------------------------- */
const bCard = b => {
  const c = Store.client(b.clientId) || { parent: '(deleted client)' }, k = calcWithRange(b), [l, col] = ST[b.status];
  return `<div class="card tap" data-act="editBooking" data-id="${b.id}"><div class="row"><b>${esc(cname(c))}</b><span class="badge ${col}">${l}</span></div>
    <div class="mut">${fmtRange(b.date, readEndDate(b))} · ${sessionTimeText(b)} (${k.hours.toFixed(1)} hrs total)</div>
    ${locShort(b) ? `<div class="mut">📍 ${esc(locShort(b))}</div>` : ''}
    ${b.outing ? `<div class="mut">🎉 ${esc(b.outing)}</div>` : ''}
    <div class="row"><span class="mut">${esc(c.children || '')}</span><b>${RM(k.total)}</b></div></div>`;
};

const barColor = status => ({ confirmed: '#3b82f6', inquiry: '#a855f7', completed: '#16a34a' }[status] || '#a855f7');

const expandDateSpan = (startStr, endStr, monthPrefix = '') => {
  if (!startStr) return [];
  const sd = String(startStr).slice(0, 10);
  const ed = readEndDate({ date: sd, endDate: endStr }, sd);
  const out = [];
  let cur = new Date(sd + 'T00:00');
  const last = new Date(ed + 'T00:00');
  let guard = 0;
  while (cur <= last && guard++ < 366) {
    const ds = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    if (!monthPrefix || ds.startsWith(monthPrefix)) out.push(ds);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
};

function viewCalendar() {
  const todayStr = Store.today();
  const ym = state.calMonth || (state.calDate ? state.calDate.slice(0, 7) : todayStr.slice(0, 7));
  const [yy, mm] = ym.split('-').map(Number);
  const monthTitle = new Date(yy, mm - 1, 1).toLocaleDateString('en-MY', { month: 'long', year: 'numeric' });
  const firstDay = new Date(yy, mm - 1, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(yy, mm, 0).getDate();

  const byDate = new Map();
  Store.bookings().filter(b => b.status !== 'cancelled').forEach(b => {
    const ed = readEndDate(b);
    const rawS = toMins(b.start), rawE = toMins(b.end);
    const visibleEnd = isDailyRepeat(b) && rawS !== null && rawE !== null && rawE > 0 && rawE <= rawS
      ? shiftDateStr(ed, 1)
      : ed;
    expandDateSpan(b.date, visibleEnd, ym).forEach(ds => {
      if (!byDate.has(ds)) byDate.set(ds, []);
      byDate.get(ds).push(b);
    });
  });
  const selectedDate = (state.calDate && state.calDate.startsWith(ym)) ? state.calDate : `${ym}-01`;
  const dowLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<div style="text-align:center;font-size:12px;font-weight:600;opacity:.65;padding:4px 0">${d}</div>`).join('');
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(`<div style="min-height:44px"></div>`);
  for (let day = 1; day <= daysInMonth; day++) {
    const ds = `${ym}-${String(day).padStart(2, '0')}`;
    const items = (byDate.get(ds) || []).sort(cmp);
    const isToday = ds === todayStr, isSel = ds === selectedDate;
    const bars = items.slice(0, 3).map(b => `<span style="display:block;height:3px;width:20px;border-radius:99px;background:${barColor(b.status)};margin:2px auto 0"></span>`).join('');
    const numStyle = isToday ? 'background:#ef4444;color:#fff;font-weight:700;' : isSel ? 'background:rgba(124,92,255,.16);font-weight:700;' : 'font-weight:600;';
    const boxBorder = isSel ? 'border:1.5px solid #7c5cff;border-radius:10px;background:rgba(124,92,255,.06);' : 'border:1.5px solid transparent;border-radius:10px;';
    cells.push(`<button type="button" data-act="pickCalDate" data-id="${ds}"
      style="display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-height:46px;padding:4px 2px;background:transparent;color:inherit;cursor:pointer;${boxBorder}">
      <span style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:999px;font-size:14px;${numStyle}">${day}</span>${bars}</button>`);
  }
  const selBookings = (byDate.get(selectedDate) || []).sort(cmp);
  const { free } = calcFreeSlots(selectedDate);
  const freeText = free.length ? free.map(([s, e]) => `${fmtTime(fromMins(s))}–${fmtTime(fromMins(e))}`).join(', ') : 'Fully booked (24 hours)';
  const dayClientCards = selBookings.length
    ? selBookings.map(b => {
      const c = Store.client(b.clientId) || { parent: '(deleted client)', children: '' };
      const k = calcWithRange(b), [l, col] = ST[b.status];
      return `<div class="card tap" data-act="editBooking" data-id="${b.id}" style="margin-top:8px">
        <div class="row"><b>${esc(cname(c))}</b><span class="badge ${col}">${l}</span></div>
        <div class="mut">📅 ${fmtRange(b.date, readEndDate(b))} · ⏰ ${sessionTimeText(b)} (${k.hours.toFixed(1)} hrs total) · <b>${RM(k.total)}</b></div>
        ${locShort(b) ? `<div class="mut">📍 ${esc(locShort(b))}</div>` : ''}
        ${b.outing ? `<div class="mut">🎉 ${esc(b.outing)}</div>` : ''}
        ${c.children ? `<div class="mut">👶 ${esc(c.children)}</div>` : ''}
      </div>`;
    }).join('')
    : `<div class="card empty" style="margin-top:8px">No client sessions on ${fmtDate(selectedDate)}</div>`;

  return `<div class="card" style="padding:12px">
    <div class="row" style="margin-bottom:8px;gap:8px">
      <h3 style="margin:0">${monthTitle}</h3>
      <div class="row" style="gap:6px">
        <button type="button" class="btn sm ghost" style="width:auto" data-act="calPrev">‹</button>
        <button type="button" class="btn sm alt" style="width:auto" data-act="calToday">Today</button>
        <button type="button" class="btn sm ghost" style="width:auto" data-act="calNext">›</button>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px">${dowLabels}</div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin-top:2px">${cells.join('')}</div>
    <div class="mut" style="margin-top:8px;font-size:12px">
      <span style="display:inline-block;width:10px;height:3px;background:#3b82f6;border-radius:99px;vertical-align:middle"></span> Confirmed ·
      <span style="display:inline-block;width:10px;height:3px;background:#a855f7;border-radius:99px;vertical-align:middle"></span> Quote/Inquiry ·
      <span style="display:inline-block;width:10px;height:3px;background:#16a34a;border-radius:99px;vertical-align:middle"></span> Completed
    </div>
  </div>
  <div class="card" style="margin-top:10px;padding:12px">
    <div class="row"><b>${fmtDate(selectedDate)}</b><span class="badge blue">${selBookings.length} client${selBookings.length === 1 ? '' : 's'}</span></div>
    <div class="mut" style="margin-top:4px">🟢 Free slots (24h): <b>${esc(freeText)}</b></div>
  </div>
  ${dayClientCards}`;
}

function viewSchedule() {
  const now = Store.now();
  const all = Store.bookings();
  const modeChips = chips([['calendar', 'Calendar'], ['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']], state.sched, 'sched');
  if (state.sched === 'calendar') {
    return head('Schedule', `${all.filter(b => b.status !== 'cancelled').length} active bookings`) + modeChips + viewCalendar() + '<button class="fab" data-act="newBooking">＋</button>';
  }
  let L = all;
  const isUp = b => readEndDate(b) + ' ' + b.end >= now;
  if (state.sched === 'upcoming') L = L.filter(isUp).sort(cmp);
  else if (state.sched === 'past') L = L.filter(b => !isUp(b)).sort(cmp).reverse();
  else L = [...L].sort(cmp).reverse();
  return head('Schedule', L.length + ' bookings') + modeChips
    + (L.map(bCard).join('') || '<div class="card empty">Nothing here yet</div>') + '<button class="fab" data-act="newBooking">＋</button>';
}

function renderAvailabilityBox(dateStr, startStr, endStr, ignoreId = '', endDateStr = '', notesStr = '') {
  const { free, busy } = calcFreeSlots(dateStr, ignoreId, 0, 24 * 60);
  const freeHtml = free.length
    ? free.map(([s, e]) => `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#dcfce7;color:#166534;font-size:12px;font-weight:600;margin:2px 4px 2px 0">${fmtTime(fromMins(s))}–${fmtTime(fromMins(e))}</span>`).join('')
    : `<span class="mut">No free slots (24 hours booked)</span>`;
  const busyHtml = busy.length
    ? busy.map(x => { const c = Store.client(x.b.clientId) || { parent: '(deleted)' }; return `<div class="mut" style="font-size:12px">• ${fmtTime(fromMins(x.s))}–${fmtTime(fromMins(x.e))} (${esc(cname(c))})</div>`; }).join('')
    : `<div class="mut" style="font-size:12px">• No existing bookings on ${fmtDate(dateStr)}</div>`;
  const sMin = toMins(startStr), eMin = toMins(endStr);
  const multiDay = !!(endDateStr && endDateStr > dateStr);
  const dailyRepeat = isDailyRepeat({ notes: notesStr });
  let conflictHtml = '';
  if ((!multiDay || dailyRepeat) && sMin !== null && eMin !== null && eMin !== sMin) {
    const selectedDays = dailyRepeat ? expandDateSpan(dateStr, endDateStr || dateStr) : [dateStr];
    const selectedIntervals = selectedDays.flatMap(ds => eMin > sMin
      ? [{ date: ds, s: sMin, e: eMin }]
      : [{ date: ds, s: sMin, e: 1440 }, { date: shiftDateStr(ds, 1), s: 0, e: eMin }]);
    const hitMap = new Map();
    selectedIntervals.forEach(interval => {
      calcFreeSlots(interval.date, ignoreId).busy
        .filter(x => interval.s < x.e && interval.e > x.s)
        .forEach(x => hitMap.set(x.b.id, x));
    });
    const hits = [...hitMap.values()];
    if (hits.length) {
      const names = hits.map(x => { const c = Store.client(x.b.clientId) || { parent: 'Client' }; return `${esc(cname(c))} (${fmtTime(x.b.start)}–${fmtTime(x.b.end)})`; }).join(', ');
      conflictHtml = `<div class="alert" style="margin-top:6px">⚠️ Overlap with ${names}</div>`;
    }
  }
  return `<div class="card" id="availBox" style="padding:10px;margin-top:8px">
    <div style="font-size:12px;font-weight:700">Free slots (24h) on ${fmtDate(dateStr)}</div>
    <div style="margin-top:4px">${freeHtml}</div>
    <div style="margin-top:6px;font-size:12px;font-weight:600">Slot dah booked:</div>
    ${busyHtml}${conflictHtml}
  </div>`;
}

function buildConfirmDraftFromQuote(quoteId) {
  const q = Store.booking(quoteId) || {};
  const sd = String(q.date || Store.today()).slice(0, 10);
  const ed = readEndDate(q, sd);
  const quotedDepo = +q.deposit || 0;
  const noteWithDepo = quotedDepo > 0 && !/Quoted deposit:/i.test(String(q.notes || ''))
    ? [String(q.notes || '').trim(), `Quoted deposit: ${RM(quotedDepo)}`].filter(Boolean).join('\n')
    : (q.notes || '');
  return {
    clientId: q.clientId,
    date: sd,
    endDate: ed,
    start: q.start || '09:00',
    end: q.end || '13:00',
    rateType: q.rateType || 'hour',
    rate: q.rate ?? Store.settings().rate,
    transport: q.transport || 0,
    overtime: q.overtime || 0,
    holiday: q.holiday || 0,
    deposit: 0,
    status: 'confirmed',
    locId: q.locId || '',
    locLabel: q.locLabel || '',
    locAddress: q.locAddress || '',
    outing: q.outing || '',
    notes: noteWithDepo
  };
}

function bookingForm(id, status, draftOverride = null) {
  const cs = Store.clients();
  const modeStatus = status || (draftOverride && draftOverride.status) || 'confirmed';
  if (!cs.length) {
    state.pendingBookingDraft = { id: id || null, status: modeStatus, data: {} };
    toast('Add a client first');
    return clientForm();
  }
  const defaultDate = (state.sched === 'calendar' && state.calDate) ? state.calDate : Store.today();
  const rawBase = id ? (Store.booking(id) || {}) : {};
  const base = id ? { ...rawBase, endDate: readEndDate(rawBase, rawBase.date || defaultDate) } : { clientId: cs[0].id, date: defaultDate, endDate: defaultDate, start: '09:00', end: '13:00', rateType: 'hour', rate: Store.settings().rate, transport: 0, overtime: 0, holiday: 0, deposit: 0, status: modeStatus, notes: '', outing: '' };
  const b = { ...base, ...(draftOverride || {}), status: id ? ((draftOverride && draftOverride.status) || base.status) : modeStatus };
  b.endDate = readEndDate(b, b.date || defaultDate);
  if (!b.clientId || b.clientId === '__new__') b.clientId = cs[0].id;
  const sel = (n, opts, v) => `<select name="${n}">${opts.map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const clientOpts = [...cs.map(c => [c.id, cname(c)]), ['__new__', '＋ New client']];
  const quotes = Store.bookings().filter(q => q.status === 'inquiry').sort(cmp);
  const fromQuote = !!id && rawBase.status === 'inquiry' && b.status !== 'inquiry';
  const picker = (!id && b.status !== 'inquiry' && quotes.length) ? `<div class="mut" style="margin:6px 0">📋 Dah hantar quote? Pilih untuk isi semua butiran automatik:</div>
    <div class="qlist">${quotes.map(q => { const qc = Store.client(q.clientId) || { parent: '(deleted)' }; return `<button type="button" class="qcard" data-act="useQuote" data-id="${q.id}"><b>${esc(cname(qc))}</b><span>${fmtRange(q.date, readEndDate(q))}</span><span>${fmtTime(q.start)}–${fmtTime(q.end)}</span><span class="tot">${RM(calcWithRange(q).total)}</span></button>`; }).join('')}</div>` : '';
  const banner = (id && rawBase.status === 'inquiry')
    ? (b.status === 'inquiry'
      ? `<div class="qbanner"><span>📋 Ini masih quote. Dah terima deposit &amp; confirm dengan client?</span><button type="button" class="btn sm" style="width:auto" data-act="setConfirmed">✅ Confirm</button></div>`
      : `<div class="qbanner ok">✅ Booking dari quote – isi jumlah deposit yang dah diterima (kalau ada), lepas tu tekan Save.</div>`)
    : '';
  const isQuoteForm = b.status === 'inquiry';
  const depoLabel = isQuoteForm
    ? `Deposit to pay (RM) <span class="mut">(untuk proceed booking)</span>`
    : `Deposit paid (RM) <span class="mut">(bila dah bayar)</span>`;
  const title = fromQuote ? 'Confirm booking' : id ? 'Edit booking' : isQuoteForm ? 'New quotation' : 'New booking';
  const dailyRepeatEnabled = isDailyRepeat(b);
  sheet(`<h2>${title}</h2>${picker}${banner}
  <form data-form="booking" data-id="${id || ''}">
    <label>Client ${sel('clientId', clientOpts, b.clientId)}</label>
    <div id="locWrap">${locFieldHtml(b.clientId, b)}</div>
    <div class="two">
      <label>Start date <input type="date" name="date" value="${b.date}" required></label>
      <label>End date <input type="date" name="endDate" value="${b.endDate}" min="${b.date}" required></label>
    </div>
    <button type="button" class="btn alt" data-act="toggleDailyRepeat" data-daily-repeat="${dailyRepeatEnabled}" aria-pressed="${dailyRepeatEnabled}" style="width:100%;margin-top:8px">
      ${dailyRepeatEnabled ? '✅ Daily slots enabled' : '🔁 Split into daily slots'}
    </button>
    <div class="mut" style="margin-top:4px">Use the same start and end time on each date. An earlier end time means the session runs overnight; check AM/PM.</div>
    <div id="availWrap">${renderAvailabilityBox(b.date, b.start, b.end, id || '', b.endDate, withDailyRepeatTag(b.notes || '', dailyRepeatEnabled))}</div>
    <div class="two"><label>Start <input type="time" name="start" value="${b.start}" required></label><label>End <input type="time" name="end" value="${b.end}" required></label></div>
    <div class="calc" id="hrs"></div>
    <div class="two"><label>Rate type ${sel('rateType', [['hour', 'Per hour'], ['session', 'Per session']], b.rateType)}</label>
      <label>Rate (RM) <input type="number" step="0.01" inputmode="decimal" name="rate" value="${b.rate}"></label></div>
    <div class="three"><label>Transport <input type="number" step="0.01" inputmode="decimal" name="transport" value="${b.transport}"></label>
      <label>Overtime <input type="number" step="0.01" inputmode="decimal" name="overtime" value="${b.overtime}"></label>
      <label>Holiday <input type="number" step="0.01" inputmode="decimal" name="holiday" value="${b.holiday}"></label></div>
    <div class="two"><label id="depoLbl"><span id="depoLblText">${depoLabel}</span> <input type="number" step="0.01" inputmode="decimal" name="deposit" value="${b.deposit}"></label>
      <label>Status ${sel('status', Object.entries(ST).map(([k, v]) => [k, v[0]]), b.status)}</label></div>
    <label>🎉 Outing / acara istimewa <input name="outing" value="${esc(b.outing || '')}" placeholder="Kosongkan kalau tiada (cth: majlis hari jadi di Sunway Lagoon)"></label>
    <label>Session notes <textarea name="notes" rows="2">${esc(stripDailyRepeatTag(b.notes))}</textarea></label>
    <div class="calc" id="tot"></div>
    <button class="btn" style="width:100%;margin-top:12px">Save</button>
    <button type="button" class="btn ok" data-act="saveShareWA" style="width:100%;margin-top:8px">💬 Save &amp; Send WhatsApp</button>
    <button type="button" class="btn alt" data-act="saveSendInfoWA" style="width:100%;margin-top:8px">📝 Borang Maklumat WhatsApp</button>
    ${id ? `<button type="button" class="btn del" data-act="delBooking" data-id="${id}">Delete booking</button>` : ''}
  </form>`);
  updTotals();
}

/* ----------------------------- CLIENTS ----------------------------- */
const clientList = () => {
  const q = state.q.toLowerCase();
  const L = Store.clients().filter(c => [c.parent, c.children, c.address, c.phone, c.race, ...(c.locations || []).map(l => l.label + ' ' + l.address)].join(' ').toLowerCase().includes(q)).sort((a, b) => cname(a).localeCompare(cname(b)));
  return L.map(c => `<div class="card tap" data-act="viewClient" data-id="${c.id}"><div class="row"><b>${esc(cname(c))}</b><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a></div>
    <div class="mut">${c.race ? esc(c.race) + ' · ' : ''}👶 ${esc(c.children || '-')}</div><div class="mut">📍 ${esc(c.address || '-')}${(c.locations || []).length > 1 ? ` <span class="badge lav">+${c.locations.length - 1} lokasi</span>` : ''}</div>${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}</div>`).join('') || '<div class="card empty">No clients found</div>';
};
const viewClients = () => head('Clients', Store.clients().length + ' families') + `<input class="search" id="q" placeholder="🔍 Search name, child, address…" value="${esc(state.q)}"><div id="list">${clientList()}</div><button class="fab" data-act="newClient">＋</button>`;

function clientForm(id) {
  const c = id ? Store.client(id) : {}, f = (n, l, t = 'text') => `<label>${l}<input type="${t}" name="${n}" value="${esc(c[n])}" ${n === 'parent' ? 'required autocapitalize="words"' : ''}></label>`;
  const kids = clientKids(c);
  sheet(`<h2>${id ? 'Edit client' : 'New client'}</h2><form data-form="client" data-id="${id || ''}">
    ${f('parent', 'Parent name')}${f('phone', 'WhatsApp number (e.g. 012-345 6789)', 'tel')}
    <label>Bangsa / Race ${raceSel(c.race || '')}</label>
    <div class="mut" style="margin-top:12px">📍 Lokasi / alamat (boleh lebih dari satu)</div>
    <div id="locList">${(clientLocs(c).length ? clientLocs(c) : [{}]).map(locRow).join('')}</div>
    <button type="button" class="btn mini" style="margin-top:8px" data-act="addLoc">＋ Tambah lokasi</button>
    ${f('emergency', 'Emergency contact (name + number)')}
    <div class="mut" style="margin-top:12px">👶 Anak-anak (nama &amp; umur asing)</div>
    <div id="kidList">${(kids.length ? kids : [{}]).map(kidRow).join('')}</div>
    <button type="button" class="btn mini" style="margin-top:8px" data-act="addKid">＋ Tambah anak</button>
    <label style="color:#b42323">⚠️ Medical / allergy / important alert<textarea name="alert" rows="2" style="border-color:#ff8a8a;background:#fff5f5">${esc(c.alert)}</textarea></label>
    <label>Routine / preferences<textarea name="routine" rows="3">${esc(c.routine)}</textarea></label>
    <button class="btn" style="width:100%;margin-top:12px">Save</button>
    ${id ? `<button type="button" class="btn del" data-act="delClient" data-id="${id}">Delete client &amp; their bookings</button>` : ''}</form>`);
}
function clientProfile(id) {
  const c = Store.client(id), hist = Store.bookings().filter(b => b.clientId === id).sort(cmp).reverse();
  state.profileId = id;
  const locsHtml = clientLocs(c).map(l => `<div style="margin:8px 0"><b>📍 ${esc(l.label || 'Lokasi')}</b><div class="mut">${esc(l.address)}</div>
    <div class="dist">${distHtml({ id: l.id, address: l.address, km: freshKm(l), toll: +l.toll || 0, tollSrc: l.tollSrc || '' }, id)}${freshKm(l) != null ? ` <button type="button" class="btn mini" data-act="calcDist" data-client="${esc(id)}" data-loc="${esc(l.id)}">↻</button>` : ''}</div>
    <div class="btns" style="margin-top:4px"><a class="btn sm mini" target="_blank" href="${gmap(l.address)}">🗺 Maps</a><a class="btn sm mini" target="_blank" href="${waze(l.address)}">🚗 Waze</a></div></div>`).join('') || '<div>📍 -</div>';
  const kidsHtml = clientKids(c).map(k => `<div>👶 ${esc(k.name)}${k.age ? ` <span class="mut">· ${esc(k.age)}</span>` : ''}</div>`).join('') || '<div>👶 -</div>';
  sheet(`<h2>${esc(cname(c))}</h2>${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}
    <div class="card"><div>📱 ${esc(c.phone)}</div>${c.race ? `<div>🌏 ${esc(c.race)}</div>` : ''}${locsHtml}<div>🆘 ${esc(c.emergency || '-')}</div>${kidsHtml}
    <div class="mut" style="margin-top:6px">${esc(c.routine || '')}</div></div>
    <div class="btns"><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a><button class="btn sm alt" data-act="editClient" data-id="${id}">✏️ Edit</button><button class="btn sm" data-act="newBookingFor" data-id="${id}">＋ Booking</button></div>
    <h3>Booking history (${hist.length})</h3>${hist.map(bCard).join('') || '<div class="card empty">No bookings yet</div>'}`);
}

/* ------------------------------ MONEY ------------------------------ */
const STAGES = ['quote', 'booked', 'unpaid', 'paid'];
const stageOf = b => {
  if (b.invoiceNo) { const k = calcWithRange(b); return k.total > 0 && k.balance <= 0 ? 'paid' : 'unpaid'; }
  return b.status === 'inquiry' ? 'quote' : 'booked';
};
const isReady = b => !b.invoiceNo && b.status !== 'inquiry' && (b.status === 'completed' || readEndDate(b) + ' ' + b.end <= Store.now());

const moneyCard = b => {
  const c = Store.client(b.clientId) || { parent: '(deleted)' }, k = calcWithRange(b), st = stageOf(b), idx = STAGES.indexOf(st), ready = isReady(b);
  const badge = st === 'quote' ? ['Quote', 'lav'] : st === 'booked' ? (ready ? ['Ready to invoice', 'yellow'] : ['Booked', 'blue']) : [k.pay, PAYCOL[k.pay]];
  const steps = ['Quote', 'Booked', 'Invoice', 'Paid'].map((l, i) => { const done = i < idx || st === 'paid'; return `<span class="${done ? 'done' : i === idx ? 'on' : ''}">${done ? '✓ ' : ''}${l}</span>`; }).join('');
  const main = {
    quote: `<button class="btn sm" data-act="confirmQuote" data-id="${b.id}">✅ Confirm booking</button>`,
    booked: `<button class="btn sm" data-act="convert" data-id="${b.id}">🧾 Create invoice</button>`,
    unpaid: `<button class="btn sm ok" data-act="pay" data-id="${b.id}">✓ Mark fully paid</button>`,
    paid: `<button class="btn sm" data-act="showInv" data-id="${b.id}">🧾 View PDF</button>`
  }[st];
  const more = [
    `<button class="btn sm mini" data-act="editBooking" data-id="${b.id}">✏️ Edit</button>`,
    st === 'quote' || st === 'booked' ? `<button class="btn sm mini" data-act="showInv" data-id="${b.id}">📄 Quote PDF</button>` : `<button class="btn sm mini" data-act="sharePdf" data-id="${b.id}">📤 Share PDF</button>`,
    `<button class="btn sm mini" data-act="waInvoice" data-id="${b.id}">💬 Send</button><button class="btn sm mini" data-act="copyWA" data-id="${b.id}">📋 Copy</button>`,
    st === 'booked' ? `<button class="btn sm mini" data-act="sendInfoForm" data-id="${b.id}">📝 Info form</button>` : '',
    st === 'unpaid' ? `<button class="btn sm mini" data-act="remind" data-id="${b.id}">🔔 Remind</button>` : '',
    st === 'paid' ? `<button class="btn sm mini" data-act="pay" data-id="${b.id}">↩ Undo paid</button>` : ''
  ].join('');
  return `<div class="card"><div class="row"><b>${esc(cname(c))}</b><span class="badge ${badge[1]}">${badge[0]}</span></div>
    <div class="mut">${b.invoiceNo ? esc(b.invoiceNo) + ' · ' : ''}${fmtRange(b.date, readEndDate(b))} · ${sessionTimeText(b)} (${k.hours.toFixed(1)} hrs total)</div>
    <div class="steps">${steps}</div>
    <div class="row"><span>Total</span><b>${RM(k.total)}</b></div>
    ${st === 'unpaid' || st === 'paid' ? `<div class="row mut"><span>Received ${RM(k.paid)}</span><span>Balance ${RM(k.balance)}</span></div>` : (k.paid > 0 ? `<div class="row mut"><span>Deposit ${RM(k.paid)}</span><span>Baki ${RM(k.balance)}</span></div>` : '')}
    <div class="btns" style="align-items:center">${main}${more}</div></div>`;
};

function viewMoney() {
  const all = Store.bookings().filter(b => b.status !== 'cancelled'), by = s => all.filter(b => stageOf(b) === s);
  const asc = a => [...a].sort(cmp), desc = a => [...a].sort(cmp).reverse();
  const G = { quotes: ['📋 Quotes – tunggu client confirm & bayar depo', asc(by('quote'))], booked: ['📅 Booked – sesi akan datang / siap', asc(by('booked'))], unpaid: ['🧾 Invoice – belum bayar', desc(by('unpaid'))], paid: ['✅ Paid', desc(by('paid'))] };
  const outstanding = G.unpaid[1].reduce((sum, b) => sum + calcWithRange(b).balance, 0);
  const quoteTotal = G.quotes[1].reduce((sum, b) => sum + calcWithRange(b).total, 0);
  const toInvoice = G.booked[1].filter(isReady).length;
  const f = state.money, cnt = k => G[k][1].length;
  const stat = (k, l, v, sub) => `<div class="stat tap" data-act="money" data-id="${k}"><small>${l}</small><b>${v}</b><small>${sub}</small></div>`;
  const keys = f === 'all' ? ['quotes', 'booked', 'unpaid', 'paid'] : [f];
  const body = keys.filter(k => G[k][1].length).map(k => (f === 'all' ? `<div class="sec"><h3>${G[k][0]} · ${cnt(k)}</h3></div>` : '') + G[k][1].map(moneyCard).join('')).join('')
    || `<div class="card empty">${f === 'all' ? 'Belum ada quote atau booking.<br>Mula dari <b>＋</b> bawah → New Quote 🎈' : 'Tiada rekod di sini 🎈'}</div>`;
  return head('Money', 'Outstanding: ' + RM(outstanding))
    + `<p class="flowhint">Request → Quotation → Bayar Depo &amp; Confirm → Booking → Invoice → Paid.</p>`
    + `<div class="grid3">${stat('quotes', 'Quotes', cnt('quotes'), RM(quoteTotal))}${stat('booked', 'Nak invoice', toInvoice, 'sesi dah siap')}${stat('unpaid', 'Belum bayar', RM(outstanding), cnt('unpaid') + ' invoice')}</div>`
    + `<div style="height:12px"></div>` + chips([['all', 'Semua'], ['quotes', `Quotes (${cnt('quotes')})`], ['booked', `Booked (${cnt('booked')})`], ['unpaid', `Unpaid (${cnt('unpaid')})`], ['paid', `Paid (${cnt('paid')})`]], f, 'money')
    + body + '<button class="fab" data-act="newQuote">＋</button>';
}

function convertForm(id) {
  const b = Store.booking(id), c = Store.client(b.clientId) || {};
  sheet(`<h2>Create invoice</h2><div class="mut">${esc(cname(c))} · ${fmtRange(b.date, readEndDate(b))}</div>
  <div class="card" style="margin:10px 0 0;padding:10px">
    <div class="row"><span class="mut">Start time</span><b>${fmtTime(b.start)}</b></div>
    <div class="row"><span class="mut">Rate</span><b>${RM(b.rate)} ${b.rateType === 'hour' ? '/ hour' : '/ session'}</b></div>
  </div>
  <form data-form="invoice" data-id="${id}"><div class="two"><label>Actual end time <input type="time" name="end" value="${b.end}" required></label>
  <label>Overtime (RM) <input type="number" step="0.01" inputmode="decimal" name="overtime" value="${b.overtime || 0}"></label></div>
  <div class="calc" id="hrs"></div><div class="calc" id="tot"></div><button class="btn" style="width:100%;margin-top:12px">Create invoice</button></form>`);
  updTotals();
}

function waText(b, forceMode = null) {
  const c = Store.client(b.clientId) || {}, k = calcWithRange(b), s = Store.settings(), inv = !!b.invoiceNo, ed = readEndDate(b);
  const isQuote = !inv && (forceMode === 'quote' || b.status === 'inquiry');
  const isConfirmation = forceMode === 'confirmation' || (!inv && !isQuote && b.status !== 'inquiry');
  let header = `*QUOTATION* – ${s.name}`;
  let intro = 'Thank you for your interest in Babysitter by Ticer Hana. Here is the quotation for your requested slot:';
  let outro = 'Kindly pay the deposit to proceed with your booking and share the payment receipt here. Thank you! 🙏';
  if (inv) {
    header = `*INVOICE ${b.invoiceNo}* – ${s.name}`;
    intro = 'Here is the invoice for the babysitting session:';
    outro = 'Thank you! 🙏';
  } else if (isConfirmation) {
    header = `*BOOKING CONFIRMATION* – ${s.name}`;
    intro = 'Your babysitting slot has been confirmed. Here are your booking details:';
    outro = 'Please let me know if there are any changes or questions ahead of the session. Thank you! 🙏';
  }
  const depoAmt = +b.deposit || 0;
  const depositNote = isQuote
    ? (depoAmt > 0
      ? `📌 *Deposit to proceed booking:* *${RM(depoAmt)}* (Remaining balance: ${RM(k.balance)})`
      : `📌 *Deposit required to proceed with booking.* Please share your payment receipt once paid.`)
    : (k.paid > 0 ? `*Balance due: ${RM(k.balance)}*` : null);
  const L = [
    header, '', `Hi ${cname(c) || 'there'} 😊`, intro, '',
    `📅 ${fmtRange(b.date, ed)}`,
    `⏰ ${sessionTimeText(b)} (${k.hours.toFixed(1)} total hrs)`,
    locName(b) ? `📍 Location: ${locName(b)}` : null,
    b.outing ? `🎉 Outing/Event: ${b.outing}` : null,
    c.children ? `👶 ${c.children}` : null,
    '',
    `Babysitting (${b.rateType === 'hour' ? k.hours.toFixed(1) + ' hrs × ' + RM(b.rate) : 'per session'}): ${RM(k.base)}`,
    +b.transport ? `Transport: ${RM(b.transport)}` : null,
    +b.overtime ? `Overtime: ${RM(b.overtime)}` : null,
    +b.holiday ? `Holiday surcharge: ${RM(b.holiday)}` : null,
    '',
    `*Total: ${RM(k.total)}*`,
    (!isQuote && k.paid > 0) ? `Paid / deposit: -${RM(k.paid)}` : null,
    depositNote,
    '',
    ...payLines(s),
    '',
    outro
  ];
  return L.filter(x => x !== null).join('\n');
}

function waInfoForm(b) {
  return [
    '*Now that your slot is confirmed, kindly fill in the details below so Ticer can prepare and take the best care of your little one 😊*',
    '',
    '🏡 Register needed? (Yes/No):',
    '📍 Google Maps / Pin Location:',
    '',
    '🍼 Milk: EBM / Formula',
    '🍼 How many oz:',
    '⏰ Milk every: _ hours',
    '👶 Diaper change: Every _ hours / As needed',
    '🛀 Shower time:',
    '😴 Nap time:',
    '🕒 Usually sleeps at:',
    '⏱️ Duration:',
    '',
    'Or any daily routine that Ticer can follow ✨:'
  ].join('\n');
}

function sendBooking(b) {
  const c = Store.client(b.clientId) || {};
  const mode = b.invoiceNo ? null : b.status === 'inquiry' ? 'quote' : 'confirmation';
  const sent = sendWA(c, waText(b, mode));
  if (sent && mode === 'confirmation') offerInfoForm(b.id);
}
function offerInfoForm(id) {
  sheet(`<h2>Mesej 2 – borang maklumat 📝</h2>
    <p class="mut">Mesej booking confirmation tadi dah dibuka di WhatsApp. WhatsApp cuma benarkan satu mesej setiap kali hantar, jadi hantar borang maklumat sebagai mesej kedua.</p>
    <div class="btns big"><button class="btn ok" data-act="sendInfoForm" data-id="${id}">📝 Hantar borang maklumat</button></div>`);
}

function waRemind(b) {
  const c = Store.client(b.clientId) || {}, k = calcWithRange(b), s = Store.settings(), ed = readEndDate(b);
  return [`Hi ${cname(c) || 'there'} 😊`, `Friendly reminder for *${b.invoiceNo}* (${fmtRange(b.date, ed)}).`, `Balance due: *${RM(k.balance)}*`, '',
    ...payLines(s), '', 'Thank you! 🙏'].join('\n');
}

function collectBookingForm(form) {
  const f = form.elements;
  const startDate = f.date.value;
  const rawEndDate = f.endDate ? f.endDate.value : startDate;
  const endDate = (rawEndDate && rawEndDate >= startDate) ? rawEndDate : startDate;
  const rawNotes = f.notes.value.trim();
  const data = num({
    clientId: f.clientId.value, date: startDate, endDate, end_date: endDate, start: f.start.value, end: f.end.value,
    rateType: f.rateType.value, rate: f.rate.value, transport: f.transport.value, overtime: f.overtime.value,
    holiday: f.holiday.value, deposit: f.deposit.value, status: f.status.value,
    outing: f.outing ? f.outing.value.trim() : '',
    notes: withEndDateTag(withDailyRepeatTag(rawNotes, dailyRepeatForForm(form)), startDate, endDate)
  }, ['rate', 'transport', 'overtime', 'holiday', 'deposit']);
  const lid = f.locId ? f.locId.value : '__other__';
  if (lid === '__other__') { data.locId = ''; data.locAddress = f.locCustom ? f.locCustom.value.trim() : ''; data.locLabel = data.locAddress ? 'Lain-lain' : ''; }
  else { const l = clientLocs(Store.client(data.clientId)).find(x => x.id === lid); data.locId = lid; data.locLabel = l ? l.label : ''; data.locAddress = l ? l.address : ''; }
  if (form.dataset.id) data.id = form.dataset.id;
  return data;
}

function saveBookingFromForm(form, options = {}) {
  const reqId = state.activeRequestId;
  const data = collectBookingForm(form);
  if (!data.clientId || data.clientId === '__new__') { toast('Please select a client'); return null; }
  if (!data.date || !data.start || !data.end) { toast('Please fill in date and time'); return null; }
  if (data.endDate < data.date) { toast('End date cannot be earlier than start date'); return null; }
  if (options.forceStatus) data.status = options.forceStatus;
  if (!data.id && data.status !== 'inquiry') {
    const dup = Store.bookings().find(q => q.status === 'inquiry' && q.clientId === data.clientId && q.date === data.date);
    if (dup && confirm('Ada quote untuk client ni pada tarikh yang sama.\n\nOK = guna quote tu (jadi booking, tak bertindih)\nCancel = simpan sebagai booking baru')) data.id = dup.id;
  }
  const old = data.id ? Store.booking(data.id) : null;
  const wasQuote = !!old && old.status === 'inquiry';
  const merged = { ...(old || {}), ...data };
  merged.endDate = readEndDate(merged, merged.date);
  merged.end_date = merged.endDate;
  merged.notes = withEndDateTag(merged.notes, merged.date, merged.endDate);
  const saved = Store.saveBooking(merged);
  if (options.close !== false) closeSheet();
  state.activeRequestId = null;

  if (reqId && saved && saved.id) {
    const ridStr = String(reqId);
    deletedReq.add(ridStr);
    state.pendingRequests = (state.pendingRequests || []).filter(x => String(x.id) !== ridStr);
    const donePromise = (Store.requests && typeof Store.requests.markConverted === 'function')
      ? Store.requests.markConverted(reqId, saved.clientId, saved.id)
      : (Store.requests && typeof Store.requests.remove === 'function')
        ? Store.requests.remove(reqId)
        : Promise.resolve();
    donePromise
      .then(() => {
        if (Store.requests && typeof Store.requests.remove === 'function') {
          return Store.requests.remove(reqId).catch(() => {});
        }
      })
      .then(() => refreshPendingRequests(true))
      .catch(err => { console.warn(err); toast('Booking disimpan, tapi request belum ditanda siap'); });
  }

  render();
  toast(options.toastMsg || (wasQuote && saved.status !== 'inquiry' ? 'Quote → Booking confirmed ✅' : saved.status === 'inquiry' ? 'Quotation saved ✅' : form.dataset.id ? 'Updated' : 'Saved'));
  return saved;
}

/* ===================== INVOICE / QUOTE PDF ===================== */
const pdfName = b => (b.invoiceNo ? 'Invoice-' + b.invoiceNo : 'Quote-' + b.date) + '.pdf';

function buildPdf(b) {
  const c = Store.client(b.clientId) || {}, k = calcWithRange(b), s = Store.settings(), inv = !!b.invoiceNo, isQuote = !inv && b.status === 'inquiry', ed = readEndDate(b);
  const clean = t => String(t ?? '').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
  const pe = t => clean(t).replace(/[\\()]/g, '\\$&');
  const W = { ' ': 278, '.': 278, ',': 278, '-': 333, ':': 278, R: 722, M: 833 };
  const tw = (t, size) => [...clean(t)].reduce((a, ch) => a + (W[ch] || 556), 0) * size / 1000;
  const wrap = (t, n) => { const out = []; let ln = ''; String(t || '').split(/\s+/).filter(Boolean).forEach(w => { if ((ln + ' ' + w).trim().length > n) { if (ln) out.push(ln); ln = w; } else ln = (ln + ' ' + w).trim(); }); if (ln) out.push(ln); return out; };
  const ops = [];
  const txt = (t, x, y, size = 10, bold = false, col = '0.24 0.21 0.32') => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${col} rg ${x.toFixed(1)} ${y} Td (${pe(t)}) Tj ET`);
  const rtxt = (t, xr, y, size, bold, col) => txt(t, xr - tw(t, size), y, size, bold, col);
  const rect = (x, y, w, h, col) => ops.push(`${col} rg ${x} ${y} ${w} ${h} re f`);
  const rule = y => ops.push(`0.9 0.86 0.95 RG 0.8 w 40 ${y} m 555 ${y} l S`);
  const L = 40, R = 555, MUT = '0.55 0.5 0.62';
  const loc = bookingLoc(b);
  let y;

  rect(0, 790, 595, 52, '0.66 0.55 0.91');
  txt(s.name, L, 810, 20, true, '1 1 1');
  txt(inv ? 'INVOICE' : 'QUOTATION', 400, 812, 18, true, '1 1 1');
  y = 770; txt(s.phone, L, y, 10);
  if (inv) txt(b.invoiceNo, 400, y, 11, true);
  y -= 14; txt('Date: ' + fmtDate(inv ? (b.invDate || b.date) : Store.today()), 400, y, 10);
  y -= 22; txt('BILL TO', L, y, 9, true, MUT);
  y -= 15; txt(cname(c), L, y, 12, true);
  wrap(loc.address || c.address, 60).forEach(t => { y -= 13; txt(t, L, y, 10); });
  if (c.phone) { y -= 13; txt(c.phone, L, y, 10); }
  if (c.children) { y -= 13; txt('Child(ren): ' + c.children, L, y, 10); }

  y -= 30; rect(L, y - 6, R - L, 22, '0.95 0.93 0.99');
  txt('Description', L + 6, y, 10, true); rtxt('Amount', R - 6, y, 10, true);
  y -= 26;
  const rows = [[[`Babysitting - ${fmtRange(b.date, ed)}`, `${sessionTimeText(b)}  (${k.hours.toFixed(2)} total hrs @ ${b.rateType === 'hour' ? RM(b.rate) + '/hr' : 'per session'})`], k.base]];
  if (+b.transport) rows.push([['Transport'], +b.transport]);
  if (+b.overtime) rows.push([['Overtime'], +b.overtime]);
  if (+b.holiday) rows.push([['Holiday surcharge'], +b.holiday]);
  rows.forEach(([lines, amt]) => {
    lines.forEach((t, i) => { txt(t, L + 6, y, i ? 9 : 10.5, false, i ? MUT : undefined); if (!i) rtxt(RM(amt), R - 6, y, 10.5, true); y -= 14; });
    y -= 2; rule(y); y -= 14;
  });
  txt('Total', 330, y, 11, true); rtxt(RM(k.total), R - 6, y, 11, true);
  if (!isQuote && k.paid > 0) { y -= 17; txt('Paid / deposit', 330, y, 10); rtxt('-' + RM(k.paid), R - 6, y, 10); }
  y -= 24; rect(320, y - 8, R - 320, 26, '0.95 0.93 0.99');
  const depoAmt = +b.deposit || 0;
  txt(isQuote ? (depoAmt > 0 ? 'Deposit to proceed' : 'Quote total') : 'Balance due', 330, y, 12, true);
  const fig = isQuote ? (depoAmt > 0 ? depoAmt : k.total) : k.balance;
  rtxt(RM(fig), R - 6, y, 12, true, (!isQuote && k.balance > 0) ? '0.7 0.14 0.14' : '0.11 0.48 0.27');
  if (inv && k.balance <= 0) txt('PAID', L, y, 22, true, '0.11 0.48 0.27');

  y -= 48; rect(L, y - 48, R - L, 64, '0.95 0.93 0.99');
  txt('Payment details', L + 10, y, 10, true);
  txt(`Bank transfer: ${s.bank} - ${s.acc}`, L + 10, y - 14, 10);
  txt(`Account name: ${s.accName}`, L + 10, y - 28, 10);
  if (isQuote) txt('Deposit is required to proceed with booking. Please share receipt.', L + 10, y - 42, 9, false, MUT);
  y -= 78; txt('Terima kasih! Thank you.', L, y, 10, false, MUT);

  const content = ops.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
  ];
  let pdf = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 255;
  return new Blob([bytes], { type: 'application/pdf' });
}

function viewPdf(id) {
  const b = Store.booking(id), url = URL.createObjectURL(buildPdf(b));
  const a = document.createElement('a'); a.href = url; a.download = pdfName(b); a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function sharePdf(id) {
  const b = Store.booking(id), c = Store.client(b.clientId) || {};
  const file = new File([buildPdf(b)], pdfName(b), { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: pdfName(b) }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  viewPdf(id);
  toast('PDF downloaded – attach it in WhatsApp');
  if (c.phone) window.open(wa(c.phone, waText(b)), '_blank', 'noopener');
}

function invoiceView(id) {
  const b = Store.booking(id), c = Store.client(b.clientId) || {}, k = calcWithRange(b), s = Store.settings(), inv = !!b.invoiceNo, isQuote = !inv && b.status === 'inquiry', loc = bookingLoc(b), ed = readEndDate(b), depoAmt = +b.deposit || 0;
  sheet(`<div class="paper">
    <div class="row" style="align-items:flex-start"><div><h2 style="margin:0">${esc(s.name)}</h2><div class="mut">${esc(s.phone)}</div></div>
    <div style="text-align:right"><b>${inv ? esc(b.invoiceNo) : 'QUOTATION'}</b><div class="mut">${fmtDate(inv ? (b.invDate || b.date) : Store.today())}</div>
    <span class="badge ${inv ? PAYCOL[k.pay] : 'lav'}">${inv ? k.pay : 'Quote'}</span></div></div>
    <div class="card" style="margin-top:10px"><b>Bill to: ${esc(cname(c))}</b><div class="mut">${esc(loc.address || c.address || '')}</div>${c.children ? `<div class="mut">Child(ren): ${esc(c.children)}</div>` : ''}</div>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>Item</th><th class="num">Amount</th></tr></thead><tbody>
    <tr><td>Babysitting · ${fmtRange(b.date, ed)}<br><span class="mut">${sessionTimeText(b)} · ${k.hours.toFixed(2)} total hrs @ ${b.rateType === 'hour' ? RM(b.rate) + '/hr' : 'per session'}</span></td><td class="num">${RM(k.base)}</td></tr>
    ${+b.transport ? `<tr><td>Transport</td><td class="num">${RM(b.transport)}</td></tr>` : ''}
    ${+b.overtime ? `<tr><td>Overtime</td><td class="num">${RM(b.overtime)}</td></tr>` : ''}
    ${+b.holiday ? `<tr><td>Holiday surcharge</td><td class="num">${RM(b.holiday)}</td></tr>` : ''}
    <tr><td><b>Total</b></td><td class="num"><b>${RM(k.total)}</b></td></tr>
    ${(!isQuote && k.paid > 0) ? `<tr><td>Deposit / payment received</td><td class="num">-${RM(k.paid)}</td></tr>` : ''}
    ${isQuote ? `<tr><td><b>Deposit to proceed booking</b><br><span class="mut">${depoAmt > 0 ? `Remaining balance: ${RM(k.balance)}` : 'Required to proceed with booking & share receipt'}</span></td><td class="num"><b>${depoAmt > 0 ? RM(depoAmt) : 'Required'}</b></td></tr>` : `<tr><td><b>Balance due</b></td><td class="num"><b>${RM(k.balance)}</b></td></tr>`}</tbody></table></div>
    <div class="card"><b>Payment details</b><div>${esc(s.bank)} · ${esc(s.acc)}</div><div>${esc(s.accName)}</div></div></div>
    <div class="btns big"><button class="btn" data-act="sharePdf" data-id="${b.id}">📤 Share PDF (WhatsApp)</button><button class="btn alt" data-act="viewPdf" data-id="${b.id}">👁 View / Save PDF</button></div>
    <div class="btns"><button class="btn sm ok" data-act="waInvoice" data-id="${b.id}">💬 Send WhatsApp</button><button class="btn sm" data-act="copyWA" data-id="${b.id}">📋 Copy text</button></div>
    <p class="mut" style="font-size:12px;margin:8px 0 0">iPhone/iPad: tekan <b>Share PDF</b> → pilih WhatsApp, atau <b>Save to Files</b>.</p>`);
}

/* ------------------------------ SETTINGS ------------------------------ */
function settingsSheet() {
  const s = Store.settings(), f = (n, l, t = 'text', ph = '') => `<label>${l}<input type="${t}" name="${n}" value="${esc(s[n])}" placeholder="${ph}"></label>`;
  sheet(`<h2>Settings</h2><form data-form="settings">
    ${f('name', 'Business / babysitter name')}${f('phone', 'Your WhatsApp / phone', 'tel', '012-345 6789')}${f('rate', 'Default hourly rate (RM)', 'number')}
    ${f('bank', 'Bank name', 'text', 'Maybank')}${f('acc', 'Account number')}${f('accName', 'Account holder name')}
    <label>Google Routes API key <span class="mut">(pilihan – untuk toll yang lebih tepat; disimpan di device ni sahaja)</span><input name="gmapsKey" value="${esc(localStorage.getItem(GKEY) || '')}" placeholder="Kosongkan = guna anggaran percuma" autocapitalize="none" autocomplete="off"></label>
    <button class="btn" style="width:100%;margin-top:12px">Save settings</button></form>
    <h3>App</h3>
    <div class="btns"><button class="btn sm alt" data-act="refresh">🔄 Sync sekarang</button><button class="btn sm alt" data-act="checkUpdate">⬆️ Semak kemas kini app</button><button class="btn sm ghost" data-act="hardRefresh">🧹 Reset cache app</button></div>
    <h3>Backup &amp; data</h3>
    <div class="btns"><button class="btn sm alt" data-act="expJson">⬇️ Export JSON</button><button class="btn sm alt" data-act="expCsv">⬇️ Export CSV</button><button class="btn sm alt" data-act="impJson">⬆️ Import JSON</button></div>
    <div class="btns"><button class="btn sm ghost" data-act="sample">🔄 Reload sample data</button><button class="btn sm del" data-act="wipe">🗑 Erase all data</button></div>
    ${Store.cloud ? `<button class="btn sm del" style="width:100%;margin-top:10px" data-act="logout">🚪 Log out (clears local cache)</button>` : ''}`);
}

function monthPicker(year) {
  const cur = state.month || Store.today().slice(0, 7), y = year || +cur.slice(0, 4);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  sheet(`<h2>Pilih bulan</h2>
    <div class="row" style="margin:10px 0"><button type="button" class="btn sm ghost" style="width:auto;margin:0" data-act="mpYear" data-id="${y - 1}">‹</button><b style="font-size:20px">${y}</b><button type="button" class="btn sm ghost" style="width:auto;margin:0" data-act="mpYear" data-id="${y + 1}">›</button></div>
    <div class="grid3" style="gap:8px">${names.map((n, i) => { const ym = `${y}-${String(i + 1).padStart(2, '0')}`; return `<button type="button" class="chip ${ym === cur ? 'on' : ''}" style="padding:14px 0;font-size:16px" data-act="setMonth" data-id="${ym}">${n}</button>`; }).join('')}</div>
    <button type="button" class="btn alt" style="width:100%;margin-top:12px" data-act="setMonth" data-id="${Store.today().slice(0, 7)}">📅 Bulan ini</button>`);
}

/* ------------------------------- RENDER & EVENTS ------------------------------- */
const views = { home: viewHome, schedule: viewSchedule, clients: viewClients, money: viewMoney };
function render(animate) {
  const app = $('#app');
  app.innerHTML = views[state.tab]();
  app.classList.remove('enter');
  if (animate) { void app.offsetWidth; app.classList.add('enter'); }
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', (b.dataset.tab || b.dataset.id) === state.tab));
  maybeAutoDistance();
}

let refreshing = false;
async function refreshAll() {
  if (refreshing) return; refreshing = true;
  document.querySelectorAll('[data-act=refresh]').forEach(b => b.classList.add('spin'));
  try { await Store.sync.now(); } catch (e) { console.warn(e); }
  await refreshPendingRequests(false);
  try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch (e) { }
  refreshing = false;
  if (isSheetOpen() && state.profileId) clientProfile(state.profileId); else if (!isSheetOpen()) render();
  document.querySelectorAll('[data-act=refresh]').forEach(b => b.classList.remove('spin'));
  toast('Dikemas kini ✅');
}

function updTotals() {
  const f = document.querySelector('#sheet form');
  if (!f || !['booking', 'invoice'].includes(f.dataset.form)) return;
  const old = f.dataset.id ? (Store.booking(f.dataset.id) || {}) : {};
  const formValues = Object.fromEntries(new FormData(f));
  const notes = f.dataset.form === 'booking'
    ? bookingNotesForForm(f)
    : (f.elements.notes ? f.elements.notes.value : (old.notes || ''));
  const m = { ...old, ...formValues, notes };
  const isQ = m.status === 'inquiry';
  const dlText = $('#depoLblText');
  if (dlText && f.dataset.form === 'booking') {
    dlText.innerHTML = isQ
      ? `Deposit to pay (RM) <span class="mut">(untuk proceed booking)</span>`
      : `Deposit paid (RM) <span class="mut">(bila dah bayar)</span>`;
  }
  const hrs = $('#hrs'), tot = $('#tot');
  if (!m.start || !m.end) { if (hrs) hrs.textContent = ''; if (tot) tot.textContent = ''; return; }
  const k = calcWithRange(m);
  const depoAmt = +m.deposit || 0;
  const dailyBreakdown = isDailyRepeat(m)
    ? ` <span class="mut">(${calcDailySessionHours(m).toFixed(2)} hrs/day × ${rangeDayCount(m)} days)</span>`
    : '';
  if (hrs) hrs.innerHTML = `⏱ Total hours: <b>${k.hours.toFixed(2)} hrs</b>${dailyBreakdown}`;
  if (tot) {
    if (isQ) {
      const subLine = depoAmt > 0 ? `Deposit to pay ${RM(depoAmt)} · Baki ${RM(k.balance)}` : `Balance ${RM(k.balance)}`;
      tot.innerHTML = `💰 Total charge: <b>${RM(k.total)}</b><br><span class="mut">${subLine}</span> <span class="badge red">Unpaid</span>`;
    } else {
      tot.innerHTML = `💰 Total charge: <b>${RM(k.total)}</b><br><span class="mut">Balance ${RM(k.balance)}</span> <span class="badge ${PAYCOL[k.pay]}">${k.pay}</span>`;
    }
  }
}

document.addEventListener('click', e => {
  if (e.target.closest('a')) return;
  const t = e.target.closest('[data-tab],[data-act]'); if (!t) return;
  const tabName = t.dataset.tab || (t.dataset.act === 'tab' ? t.dataset.id : null);
  if (tabName) {
    state.tab = tabName;
    if (state.tab !== 'home') state.homeDetail = null;
    if (state.tab === 'schedule' && !state.calDate) state.calDate = Store.today();
    return render(true);
  }
  const a = t.dataset.act, id = t.dataset.id;
  if (a === 'toggleDailyRepeat') {
    const form = t.closest('form[data-form="booking"]');
    if (!form) return;
    const enabled = t.dataset.dailyRepeat !== 'true';
    t.dataset.dailyRepeat = String(enabled);
    t.setAttribute('aria-pressed', String(enabled));
    t.textContent = enabled ? '✅ Daily slots enabled' : '🔁 Split into daily slots';
    updTotals();
    if ($('#availWrap')) {
      $('#availWrap').innerHTML = renderAvailabilityBox(
        form.elements.date.value || Store.today(),
        form.elements.start.value || '',
        form.elements.end.value || '',
        form.dataset.id || '',
        form.elements.endDate ? form.elements.endDate.value : '',
        bookingNotesForForm(form)
      );
    }
    return;
  }
  if (a === 'backdrop') { if (e.target === t) closeSheet(); return; }
  if (a === 'close') return closeSheet();
  if (a === 'settings') return settingsSheet();
  if (a === 'refresh') return refreshAll();
  if (a === 'checkUpdate') {
    toast('Menyemak kemas kini…');
    (async () => {
      try {
        const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update();
      } catch (_) { }
      setTimeout(() => location.reload(), 600);
    })();
    return;
  }
  if (a === 'hardRefresh') {
    if (!confirm('Reset cache app dan muat semula? Data kau selamat (tak dipadam).')) return;
    (async () => {
      try { const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : []; await Promise.all(regs.map(r => r.unregister())); } catch (e) { }
      try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch (e) { }
      location.reload();
    })();
    return;
  }
  if (a === 'openRequests') {
    requestsSheet();
    refreshPendingRequests(false).then(() => {
      if (isSheetOpen() && /Incoming Requests/.test($('#sheet .panel h2')?.textContent || '')) requestsSheet();
    });
    return;
  }
  if (a === 'useRequest') { const r = (state.pendingRequests || []).find(x => String(x.id) === String(id)); if (r) useRequest(r); return; }
  if (a === 'quoteRequest') { const r = (state.pendingRequests || []).find(x => String(x.id) === String(id)); if (r) quoteRequest(r); return; }
  if (a === 'removeRequest') {
    if (!id) return;
    if (!confirm('Padam permintaan ni?')) return;
    t.disabled = true; t.textContent = '…';
    Store.requests.remove(id)
      .then(() => {
        deletedReq.add(String(id));
        state.pendingRequests = (state.pendingRequests || []).filter(x => String(x.id) !== String(id));
        if (isSheetOpen() && /Incoming Requests/.test($('#sheet .panel h2')?.textContent || '')) requestsSheet();
        render();
        toast('Permintaan dipadam ✅');
      })
      .catch(err => {
        console.error('[removeRequest]', err);
        t.disabled = false; t.textContent = '🗑';
        alert('Gagal padam: ' + (err && err.message ? err.message : 'Ralat tidak diketahui'));
      });
    return;
  }
  if (a === 'sched') { state.sched = id; if (id === 'calendar' && !state.calDate) state.calDate = Store.today(); return render(true); }
  if (a === 'pickCalDate') { state.calDate = id; if (id) state.calMonth = id.slice(0, 7); return render(); }
  if (a === 'calPrev' || a === 'calNext') {
    const curYm = state.calMonth || (state.calDate ? state.calDate.slice(0, 7) : Store.today().slice(0, 7));
    const nextYm = shiftYm(curYm, a === 'calPrev' ? -1 : 1);
    state.calMonth = nextYm; state.calDate = `${nextYm}-01`;
    return render(true);
  }
  if (a === 'calToday') { const td = Store.today(); state.calDate = td; state.calMonth = td.slice(0, 7); return render(); }
  if (a === 'homeDetail') { state.homeDetail = id; return render(true); }
  if (a === 'backHome') { state.homeDetail = null; return render(true); }
  if (a === 'pickMonth') return monthPicker();
  if (a === 'mpYear') return monthPicker(+id);
  if (a === 'setMonth') { state.month = id; state.homeDetail = null; closeSheet(); return render(true); }
  if (a === 'money') { state.money = id; return render(true); }
  if (a === 'newBooking') { state.activeRequestId = null; return bookingForm(null, 'confirmed'); }
  if (a === 'newQuote') { state.activeRequestId = null; return bookingForm(null, 'inquiry'); }
  if (a === 'editBooking') return bookingForm(id);
  if (a === 'useQuote' || a === 'confirmQuote') return bookingForm(id, 'confirmed', buildConfirmDraftFromQuote(id));
  if (a === 'setConfirmed') { const f = $('#sheet form[data-form="booking"]'); if (f) { f.elements.status.value = 'confirmed'; const bn = t.closest('.qbanner'); if (bn) bn.outerHTML = '<div class="qbanner ok">✅ Status: Confirmed – isi deposit (kalau dah bayar) lepas tu tekan Save.</div>'; updTotals(); } return; }
  if (a === 'remind') { const b = Store.booking(id), c = Store.client(b.clientId) || {}; sendWA(c, waRemind(b)); return; }
  if (a === 'newBookingFor') { closeSheet(); state.tab = 'schedule'; render(); return bookingForm(null, 'confirmed', { clientId: id }); }
  if (a === 'saveShareWA' || a === 'saveSendInfoWA') {
    const form = $('#sheet form[data-form="booking"]');
    if (!form) return;
    const isNew = !form.dataset.id;
    const forceStatus = isNew && form.elements.status && form.elements.status.value === 'inquiry' ? 'inquiry' : (isNew ? 'confirmed' : null);
    const saved = saveBookingFromForm(form, { forceStatus, toastMsg: a === 'saveShareWA' ? (forceStatus === 'confirmed' ? 'Booking saved & confirmed' : 'Saved') : 'Saved & opening info form' });
    if (!saved) return;
    if (a === 'saveShareWA') sendBooking(saved); else sendWA(Store.client(saved.clientId) || {}, waInfoForm(saved));
    return;
  }
  if (a === 'delBooking') { if (confirm('Delete this booking?')) { Store.delBooking(id); closeSheet(); render(); toast('Deleted'); } }
  if (a === 'newClient') return clientForm();
  if (a === 'addLoc') { $('#locList').insertAdjacentHTML('beforeend', locRow()); return; }
  if (a === 'delLoc') { const row = t.closest('.locrow'); if ($('#locList').children.length > 1) row.remove(); else row.querySelectorAll('input[name=locLabel],input[name=locAddr],input[name=locKm],input[name=locToll]').forEach(i => i.value = ''); return; }
  if (a === 'autoLocName') { const row = t.closest('.locrow'), lab = row.querySelector('[name=locLabel]'); lab.value = suggestLocName(row.querySelector('[name=locAddr]').value); lab.dataset.auto = '1'; return; }
  if (a === 'calcLocDist') {
    const row = t.closest('.locrow'), addr = row.querySelector('[name=locAddr]').value.trim();
    if (!addr) { toast('Isi alamat dulu'); return; }
    toast('Mengira jarak… (boleh ambil beberapa saat)');
    calcDistance(addr).then(d => {
      row.querySelector('[name=locKm]').value = d.km; row.querySelector('[name=locToll]').value = d.toll;
      row.querySelector('[name=locDistFor]').value = addr; row.querySelector('[name=locTollSrc]').value = d.src; row.querySelector('[name=locManual]').value = '';
      toast(d.src === 'estimate' ? 'Siap ✅ (toll = anggaran, boleh ubah)' : 'Siap ✅');
    }).catch(() => toast('Tak dapat kira jarak – isi km / toll manual'));
    return;
  }
  if (a === 'calcDist') {
    const cid = t.dataset.client, lid = t.dataset.loc; toast('Mengira jarak…');
    ensureDistance(cid, lid, { force: true, manual: true }).then(ok => { if (ok) { toast('Jarak dikemas kini ✅'); if (isSheetOpen() && state.profileId === cid) clientProfile(cid); render(); } });
    return;
  }
  if (a === 'addKid') { $('#kidList').insertAdjacentHTML('beforeend', kidRow()); return; }
  if (a === 'delKid') { const row = t.closest('.kidrow'); if ($('#kidList').children.length > 1) row.remove(); else row.querySelectorAll('input').forEach(i => i.value = ''); return; }
  if (a === 'viewClient') return clientProfile(id);
  if (a === 'editClient') return clientForm(id);
  if (a === 'delClient') { if (confirm('Delete this client and all their bookings?')) { Store.delClient(id); closeSheet(); render(); toast('Client deleted'); } }
  if (a === 'convert') return convertForm(id);
  if (a === 'pay') { const b = Store.booking(id); b.fullyPaid = !b.fullyPaid; Store.saveBooking(b); render(); toast(b.fullyPaid ? 'Marked fully paid' : 'Marked unpaid'); }
  if (a === 'showInv') return invoiceView(id);
  if (a === 'sharePdf') return sharePdf(id);
  if (a === 'viewPdf') return viewPdf(id);
  if (a === 'waInvoice') { sendBooking(Store.booking(id)); return; }
  if (a === 'sendInfoForm') { const b = Store.booking(id), c = Store.client(b.clientId) || {}; sendWA(c, waInfoForm(b)); closeSheet(); return; }
  if (a === 'copyWA') { const b = Store.booking(id); copy(waText(b, b.status === 'inquiry' ? 'quote' : null)); }
  if (a === 'expJson') download(`babysitter-backup-${Store.today()}.json`, Store.exportJSON(), 'application/json');
  if (a === 'expCsv') download(`babysitter-bookings-${Store.today()}.csv`, Store.exportCSV(), 'text/csv');
  if (a === 'impJson') {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = () => { const r = new FileReader(); r.onload = () => { try { Store.importJSON(r.result); closeSheet(); render(); toast('Imported & synced'); } catch (err) { toast(err.message); } }; r.readAsText(i.files[0]); };
    i.click();
  }
  if (a === 'sample') { if (confirm('Replace current data with sample data?')) { Store.loadSample(); closeSheet(); render(); toast('Sample loaded'); } }
  if (a === 'wipe') { if (confirm('Erase ALL bookings and clients?')) { Store.wipe(); closeSheet(); render(); toast('Erased'); } }
  if (a === 'logout') { if (confirm('Log out and clear local data on this device?')) { Store.auth.logout().then(ok => { if (ok) { closeSheet(); showLogin(); } }); } }
});

document.addEventListener('input', e => {
  const el = e.target, nm = el.name;
  if (el.id === 'q') { state.q = el.value; $('#list').innerHTML = clientList(); }
  if (el.closest && el.closest('#sheet form')) {
    const form = el.closest('#sheet form[data-form="booking"]');
    if (form && nm === 'date' && form.endDate) {
      form.endDate.min = el.value;
      if (!form.endDate.value || form.endDate.value < el.value) form.endDate.value = el.value;
    }
    if (nm === 'deposit') { updTotals(); return; }
    updTotals();
    if (form && (nm === 'date' || nm === 'endDate' || nm === 'start' || nm === 'end' || nm === 'notes') && $('#availWrap')) {
      $('#availWrap').innerHTML = renderAvailabilityBox(form.date.value || Store.today(), form.start.value || '', form.end.value || '', form.dataset.id || '', form.endDate ? form.endDate.value : '', bookingNotesForForm(form));
    }
    const row = el.closest('.locrow');
    if (row) {
      if (nm === 'locAddr') { const lab = row.querySelector('[name=locLabel]'); if (lab && (lab.dataset.auto === '1' || !lab.value)) { lab.value = suggestLocName(el.value); lab.dataset.auto = '1'; } }
      else if (nm === 'locLabel') el.dataset.auto = '';
      else if (nm === 'locKm' || nm === 'locToll') row.querySelector('[name=locManual]').value = '1';
    }
  }
});

document.addEventListener('change', e => {
  const form = e.target.closest('#sheet form[data-form="booking"]');
  if (form && e.target.name === 'date' && form.endDate) {
    form.endDate.min = e.target.value;
    if (!form.endDate.value || form.endDate.value < e.target.value) form.endDate.value = e.target.value;
  }
  if (e.target.closest('#sheet form')) updTotals();
  if (e.target.name === 'parent' && e.target.closest('#sheet form[data-form="client"]')) e.target.value = titleCase(e.target.value);
  if (e.target.name === 'kidName') e.target.value = titleCase(e.target.value);
  if (!form) return;
  if (e.target.name === 'clientId' && e.target.value === '__new__') {
    state.pendingBookingDraft = { id: form.dataset.id || null, status: form.status ? form.status.value : 'confirmed', data: collectBookingForm(form) };
    return clientForm();
  }
  if (e.target.name === 'clientId') { $('#locWrap').innerHTML = locFieldHtml(e.target.value, {}); return; }
  if (e.target.name === 'locId') { $('#locOther').style.display = e.target.value === '__other__' ? '' : 'none'; return; }
  if (e.target.name === 'date' || e.target.name === 'endDate' || e.target.name === 'start' || e.target.name === 'end' || e.target.name === 'notes') {
    if ($('#availWrap')) $('#availWrap').innerHTML = renderAvailabilityBox(form.date.value || Store.today(), form.start.value || '', form.end.value || '', form.dataset.id || '', form.endDate ? form.endDate.value : '', bookingNotesForForm(form));
  }
});

document.addEventListener('submit', e => {
  const f = e.target; if (!f.dataset.form) return; e.preventDefault();
  if (f.dataset.form === 'booking') {
    if (!saveBookingFromForm(f)) return;
  } else if (f.dataset.form === 'client') {
    const fd = new FormData(f), o = {};
    fd.forEach((v, k) => { if (!/^(loc|kid)/.test(k)) o[k] = String(v).trim(); });
    o.parent = titleCase(o.parent);
    const g = n => fd.getAll(n);
    o.locations = g('locId').map((lid, i) => {
      const address = String(g('locAddr')[i] || '').trim(), manual = g('locManual')[i] === '1';
      let km = parseFloat(g('locKm')[i]); km = isNaN(km) ? null : km;
      let toll = parseFloat(g('locToll')[i]); toll = isNaN(toll) ? null : toll;
      const distFor = String(g('locDistFor')[i] || ''), tollSrc = String(g('locTollSrc')[i] || '');
      if (!manual && distFor && distFor !== address) { km = null; toll = null; }
      const loc = { id: lid, label: String(g('locLabel')[i] || '').trim() || suggestLocName(address), address };
      if (km != null) { loc.km = km; loc.toll = toll ?? 0; loc.distFor = address; loc.tollSrc = manual ? 'manual' : tollSrc; }
      return loc;
    }).filter(l => l.address);
    o.address = o.locations[0] ? o.locations[0].address : '';
    o.kids = g('kidName').map((n, i) => ({ name: titleCase(String(n).trim()), age: String(g('kidAge')[i] || '').trim() })).filter(k => k.name);
    o.children = kidsText(o.kids);
    if (f.dataset.id) o.id = f.dataset.id;
    const saved = Store.saveClient(o);
    const pending = state.pendingBookingDraft;
    state.pendingBookingDraft = null;
    autoCalcClientDistances(saved.id);
    if (pending) {
      const nextDraft = { ...(pending.data || {}), clientId: saved.id };
      render();
      bookingForm(pending.id, pending.status, nextDraft);
      toast('Client saved');
      return;
    }
    closeSheet(); render(); toast('Saved');
  } else if (f.dataset.form === 'invoice') {
    const b = Store.booking(f.dataset.id); b.end = f.end.value; b.overtime = +f.overtime.value || 0;
    if (!b.invoiceNo) b.invoiceNo = Store.nextInvNo(); if (!b.invDate) b.invDate = Store.today();
    b.status = 'completed'; Store.saveBooking(b);
    closeSheet(); render();
    invoiceView(b.id);
    toast('Invoice ' + b.invoiceNo + ' created');
  } else if (f.dataset.form === 'settings') {
    const s = {};
    new FormData(f).forEach((v, k) => { if (k === 'gmapsKey') { const key = String(v).trim(); key ? localStorage.setItem(GKEY, key) : localStorage.removeItem(GKEY); } else s[k] = k === 'rate' ? +v || 20 : String(v).trim(); });
    Store.saveSettings(s); closeSheet(); render(); toast('Settings saved');
  }
});

/* ---------------- BOOT: login, sync pill, live refresh ---------------- */
const keepScroll = fn => { const y = window.scrollY; fn(); window.scrollTo(0, y); };
function showLogin(msg = '') {
  document.body.classList.add('locked');
  const err = $('#loginErr'); if (err) { err.textContent = msg; err.hidden = !msg; }
}
const unlock = () => { document.body.classList.remove('locked'); render(true); refreshPendingRequests(true); };

(function wireBoot() {
  const pill = $('#syncpill');
  Store.on('status', (s, n) => {
    if (!pill) return;
    pill.hidden = s === 'synced' || s === 'local';
    pill.textContent = { syncing: '☁️ Syncing…', offline: `📴 Offline · ${n} waiting`, error: '⚠️ Sync problem – tap to retry' }[s] || '';
  });
  if (pill) pill.onclick = () => Store.sync.now().catch(() => { });
  Store.on('change', () => { if (!isSheetOpen() && !$('#inv').classList.contains('show')) keepScroll(render); });
  Store.on('signedout', () => { $('#sheet').classList.remove('show'); lockScroll(false); showLogin('Session tamat – sila log masuk semula.'); });

  const lf = $('#loginForm');
  if (lf) lf.addEventListener('submit', async e => {
    e.preventDefault(); const err = $('#loginErr'), btn = $('#loginBtn');
    err.hidden = true; btn.disabled = true; btn.textContent = 'Logging in…';
    try { await Store.auth.login(lf.email.value.trim(), lf.password.value); lf.password.value = ''; unlock(); toast('Signed in & synced'); }
    catch (ex) { err.textContent = !navigator.onLine ? 'No internet connection.' : /invalid login/i.test(ex.message) ? 'Wrong email or password.' : ex.message; err.hidden = false; }
    btn.disabled = false; btn.textContent = 'Log in';
  });

  setInterval(() => { if (!document.hidden && !document.body.classList.contains('locked')) refreshPendingRequests(true); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.body.classList.contains('locked')) refreshPendingRequests(true); });

  (async () => {
    const mode = await Store.auth.init();
    if (mode === 'out') showLogin(); else unlock();
  })();
})();