/* ===========================================================================
   app.js – UI layer (vanilla JS). Views are template-string functions;
   all taps go through one delegated click handler using data-act attributes.
   =========================================================================== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RM = n => 'RM ' + (Math.round((+n || 0) * 100) / 100).toFixed(2);
const ST = { inquiry: ['Inquiry / Quoted', 'yellow'], confirmed: ['Confirmed', 'blue'], completed: ['Completed', 'green'], cancelled: ['Cancelled', 'red'] };
const PAYCOL = { 'Unpaid': 'red', 'Deposit Paid': 'yellow', 'Fully Paid': 'green' };
const fmtDate = d => new Date(d + 'T00:00').toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = t => { const [h, m] = t.split(':'); return ((+h % 12) || 12) + ':' + m + (+h < 12 ? ' am' : ' pm'); };
const waNum = p => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('60') ? d : '60' + d.replace(/^0/, ''); };
const wa = (p, text = '') => 'https://wa.me/' + waNum(p) + (text ? '?text=' + encodeURIComponent(text) : '');
const gmap = a => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a || '');
const waze = a => 'https://waze.com/ul?q=' + encodeURIComponent(a || '') + '&navigate=yes';
const cmp = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
const num = (d, ks) => { const o = { ...d }; ks.forEach(k => o[k] = +d[k] || 0); return o; };
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); };
const copy = async t => { try { await navigator.clipboard.writeText(t); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); } toast('Copied – paste into WhatsApp ✅'); };
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); };
let sheetTimer;
const sheet = h => { clearTimeout(sheetTimer); const s = $('#sheet'); s.classList.remove('closing'); $('#sheet .panel').innerHTML = h + '<button class="btn ghost" data-act="close">Close</button>'; s.classList.add('show'); $('#sheet .panel').scrollTop = 0; };
const closeSheet = () => {
  state.pendingBookingDraft = null; const s = $('#sheet'); if (!s.classList.contains('show')) return;
  s.classList.add('closing'); clearTimeout(sheetTimer); sheetTimer = setTimeout(() => s.classList.remove('show', 'closing'), 200);
};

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
  calMonth: Store.today().slice(0, 7),
  calDate: Store.today()
};

const head = (t, sub = '') => {
  const reqCount = (state.pendingRequests || []).length;
  const reqBtn = Store.requests
    ? `<button class="btn mini" data-act="openRequests" aria-label="Incoming Requests">📥 Requests${reqCount ? ` (${reqCount})` : ''}</button>`
    : '';
  return `<div class="hd"><div><h1>${t}</h1><p>${sub}</p></div><div class="row" style="gap:6px;align-items:center">${reqBtn}<button class="ic" data-act="settings" aria-label="Settings">⚙️</button></div></div>`;
};
const chips = (items, cur, act) => `<div class="chips">${items.map(([k, l]) => `<button class="chip ${k === cur ? 'on' : ''}" data-act="${act}" data-id="${k}">${l}</button>`).join('')}</div>`;

/* styles for quote -> booking -> invoice -> paid flow */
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
</style>`);

/* ---------------------- locations (one client, many places) ---------------------- */
const clientLocs = c => !c ? [] : (c.locations && c.locations.length ? c.locations : (c.address ? [{ id: 'main', label: 'Alamat utama', address: c.address }] : []));
const bookingLoc = b => {                                // location saved on the booking, else client's first location
  if (b.locAddress) return { label: b.locLabel || '', address: b.locAddress };
  const l = clientLocs(Store.client(b.clientId))[0];
  return l ? { label: l.label || '', address: l.address } : { label: '', address: '' };
};
const AUTO_LOC = ['Alamat utama', 'Lain-lain'];             // auto-generated names are not real names -> show the address instead
const locName = b => { const l = bookingLoc(b); return l.label && !AUTO_LOC.includes(l.label) ? l.label : l.address; };
const locShort = b => { const n = locName(b); return n.length > 40 ? n.slice(0, 40) + '…' : n; };
const payLines = s => [(s.bank || s.acc) ? `💳 ${[s.bank, s.acc].filter(Boolean).join(' ')}${s.accName ? ` (${s.accName})` : ''}` : null, s.duitnow ? `DuitNow: ${s.duitnow}` : null].filter(Boolean);
const locRow = (l = {}) => `<div class="locrow"><input type="hidden" name="locId" value="${esc(l.id || 'l' + Math.random().toString(36).slice(2, 8))}">
  <input name="locLabel" placeholder="Nama lokasi (cth: Rumah, Rumah nenek, Taska)" value="${esc(l.label)}">
  <input name="locAddr" placeholder="Alamat penuh" value="${esc(l.address)}">
  <button type="button" class="btn mini" data-act="delLoc">✕ Buang</button></div>`;
function locFieldHtml(clientId, b = {}) {                // location dropdown inside booking / quote form
  const locs = clientLocs(Store.client(clientId));
  const known = locs.some(l => l.id === b.locId), other = !known && !!b.locAddress;
  const pick = known ? b.locId : other ? '__other__' : (locs[0] ? locs[0].id : '__other__');
  return `<label>📍 Lokasi <select name="locId">${locs.map(l => `<option value="${esc(l.id)}" ${l.id === pick ? 'selected' : ''}>${esc(l.label || 'Lokasi')} – ${esc(l.address.slice(0, 40))}</option>`).join('')}<option value="__other__" ${pick === '__other__' ? 'selected' : ''}>✏️ Lokasi lain…</option></select></label>
    <div id="locOther" style="${pick === '__other__' ? '' : 'display:none'}"><label>Alamat lokasi lain <input name="locCustom" value="${esc(other ? b.locAddress : '')}" placeholder="Alamat penuh"></label></div>`;
}

/* ---------------------- send WhatsApp ----------------------
   Opens the client's chat with the text ready; you just press Send in WhatsApp. */
function sendWA(c, text) {
  window.open(wa(c.phone, text), '_blank', 'noopener');
  toast('Dibuka di WhatsApp – tekan Send');
  return true;
}
document.head.insertAdjacentHTML('beforeend', `<style>
.locrow{display:grid;gap:6px;border:1.5px solid var(--line);border-radius:12px;padding:8px;background:#fff;margin-top:8px}
.locrow .btn{justify-self:end}
</style>`);

/* ---------------------- availability helpers ---------------------- */
const toMins = t => {
  if (!t || !t.includes(':')) return null;
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};
const fromMins = mins => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};
const shiftYm = (ym, delta) => {
  const [y, m] = (ym || Store.today().slice(0, 7)).split('-').map(Number);
  const d = new Date(y, (m - 1) + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const dayBookings = (dateStr, ignoreId = '') => Store.bookings()
  .filter(b => b.date === dateStr && b.status !== 'cancelled' && (!ignoreId || b.id !== ignoreId))
  .sort(cmp);

const calcFreeSlots = (dateStr, ignoreId = '', dayStart = 7 * 60, dayEnd = 22 * 60) => {
  const busy = dayBookings(dateStr, ignoreId)
    .map(b => ({ s: toMins(b.start), e: toMins(b.end), b }))
    .filter(x => x.s !== null && x.e !== null && x.e > x.s)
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
async function refreshPendingRequests(renderAfter = false) {
  if (!Store.requests || typeof Store.requests.listPending !== 'function') return;
  try {
    state.pendingRequests = await Store.requests.listPending();
    if (renderAfter && !document.querySelector('#sheet.show')) render();
  } catch (_) { }
}

function normalizePhone(p) {
  return String(p || '').replace(/\D+/g, '').replace(/^60/, '0');
}

function findMatchingClient(reqRow) {
  const clients = Store.clients() || [];
  const reqPhone = normalizePhone(reqRow.phone);
  const reqName = String(reqRow.parent_name || '').trim().toLowerCase();

  if (reqPhone) {
    const byPhone = clients.find(c => normalizePhone(c.phone) === reqPhone);
    if (byPhone) return byPhone;
  }
  if (reqName) {
    const exactName = clients.find(c => String(c.parent || '').trim().toLowerCase() === reqName);
    if (exactName) return exactName;
    const partialName = clients.find(c => {
      const cp = String(c.parent || '').trim().toLowerCase();
      return cp && (cp.includes(reqName) || reqName.includes(cp));
    });
    if (partialName) return partialName;
  }
  return null;
}

function requestsSheet() {
  const list = state.pendingRequests || [];
  const itemsHtml = list.length ? list.map(r => {
    const matched = findMatchingClient(r);
    const matchBadge = matched
      ? `<span class="tag ok">Matched: ${esc(matched.parent)}</span>`
      : `<span class="tag warn">New client</span>`;
    return `
      <div class="card" style="margin-top:10px">
        <div>
          <b>${esc(r.parent_name)}</b> ${matchBadge}
          <div class="mut">${esc(r.phone)} • ${esc(r.req_date)} (${esc(String(r.start_time).slice(0, 5))}–${esc(String(r.end_time).slice(0, 5))})</div>
          <div class="mut">📍 ${esc(r.location)}</div>
          <div class="mut">👶 ${esc(r.children)}</div>
          ${r.adult_at_home ? `<div class="mut">🏡 Adult at home: ${esc(r.adult_at_home)}</div>` : ''}
          ${r.pickup_dropoff ? `<div class="mut">🚗 Pick-up/drop-off: ${esc(r.pickup_dropoff)}</div>` : ''}
          ${r.notes ? `<div class="mut">🍼 Notes: ${esc(r.notes)}</div>` : ''}
        </div>
        <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn ok" data-act="useRequest" data-id="${esc(r.id)}">Use &amp; Fill Form</button>
          <button type="button" class="btn del" data-act="dismissRequest" data-id="${esc(r.id)}">Dismiss</button>
        </div>
      </div>`;
  }).join('') : `<p class="mut">Tiada permintaan baru buat masa ini.</p>`;

  sheet(`<h2>Incoming Requests (${list.length})</h2>${itemsHtml}`);
}
/* ------------------------------ HOME ------------------------------ */
function viewHomeDetail(ym, monthLabel, mo) {
  const type = state.homeDetail;
  const titles = {
    completed: 'Completed Sessions',
    collected: 'Collected Payments',
    pending: 'Pending Balance',
    clients: 'Clients This Month',
    hours: 'Hours Worked',
    transport: 'Transport Charges',
    overtime: 'Overtime Charges',
    holiday: 'Holiday Surcharges',
    sessions: 'All Active Sessions'
  };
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
      const k = Store.calc(b);
      const cid = b.clientId || b.id;
      const c = Store.client(b.clientId) || { parent: '(deleted client)', children: '' };
      if (!map.has(cid)) {
        map.set(cid, { name: c.parent, children: c.children || '', sessions: 0, hours: 0, total: 0, paid: 0, balance: 0, transport: 0, overtime: 0, holiday: 0 });
      }
      const item = map.get(cid);
      item.sessions += 1;
      item.hours += k.hours;
      item.total += k.total;
      item.paid += k.paid;
      item.balance += k.balance;
      item.transport += +b.transport || 0;
      item.overtime += +b.overtime || 0;
      item.holiday += +b.holiday || 0;
    });

    const rows = [...map.values()];
    const html = rows.length ? rows.map(r => {
      const extras = [
        r.transport ? `🚗 Transport ${RM(r.transport)}` : null,
        r.overtime ? `⏱ OT ${RM(r.overtime)}` : null,
        r.holiday ? `🎉 Holiday ${RM(r.holiday)}` : null
      ].filter(Boolean);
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
  else if (type === 'collected') list = mo.filter(b => Store.calc(b).paid > 0);
  else if (type === 'pending') list = mo.filter(b => b.status === 'completed' && Store.calc(b).balance > 0);
  else if (type === 'transport') list = mo.filter(b => (+b.transport || 0) > 0);
  else if (type === 'overtime') list = mo.filter(b => (+b.overtime || 0) > 0);
  else if (type === 'holiday') list = mo.filter(b => (+b.holiday || 0) > 0);

  let sumHighlight = '';
  if (type === 'transport') sumHighlight = `Total Transport: <b>${RM(list.reduce((s, b) => s + (+b.transport || 0), 0))}</b>`;
  else if (type === 'overtime') sumHighlight = `Total Overtime: <b>${RM(list.reduce((s, b) => s + (+b.overtime || 0), 0))}</b>`;
  else if (type === 'holiday') sumHighlight = `Total Holiday: <b>${RM(list.reduce((s, b) => s + (+b.holiday || 0), 0))}</b>`;
  else if (type === 'collected') sumHighlight = `Total Collected: <b>${RM(list.reduce((s, b) => s + Store.calc(b).paid, 0))}</b>`;
  else if (type === 'pending') sumHighlight = `Total Pending: <b>${RM(list.reduce((s, b) => s + Store.calc(b).balance, 0))}</b>`;
  else if (type === 'hours') sumHighlight = `Total Hours: <b>${list.reduce((s, b) => s + Store.calc(b).hours, 0).toFixed(1)}h</b>`;

  const summaryBanner = sumHighlight
    ? `<div class="card" style="margin-bottom:10px"><div class="row"><span>${list.length} matching item(s)</span><span>${sumHighlight}</span></div></div>`
    : `<div class="mut" style="margin-bottom:8px">${list.length} item(s)</div>`;

  const cardsHtml = list.length ? list.map(b => {
    const c = Store.client(b.clientId) || { parent: '(deleted client)', children: '' };
    const k = Store.calc(b);
    const [l, col] = ST[b.status];

    let metricLine = `Total <b>${RM(k.total)}</b>`;
    if (type === 'transport') metricLine = `Transport: <b>${RM(b.transport)}</b> · Total ${RM(k.total)}`;
    else if (type === 'overtime') metricLine = `Overtime: <b>${RM(b.overtime)}</b> · Total ${RM(k.total)}`;
    else if (type === 'holiday') metricLine = `Holiday: <b>${RM(b.holiday)}</b> · Total ${RM(k.total)}`;
    else if (type === 'collected') metricLine = `Paid: <b>${RM(k.paid)}</b> · Total ${RM(k.total)}`;
    else if (type === 'pending') metricLine = `Balance: <b>${RM(k.balance)}</b> · Total ${RM(k.total)}`;
    else if (type === 'hours') metricLine = `Duration: <b>${k.hours.toFixed(1)}h</b> · Total ${RM(k.total)}`;

    return `<div class="card tap" data-act="editBooking" data-id="${b.id}">
      <div class="row"><b>${esc(c.parent)}</b><span class="badge ${col}">${l}</span></div>
      <div class="mut">${fmtDate(b.date)} · ${fmtTime(b.start)}–${fmtTime(b.end)} (${k.hours.toFixed(1)}h)</div>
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

  if (state.homeDetail) {
    return viewHomeDetail(ym, monthLabel, mo);
  }

  const nx = all.filter(b => ['inquiry', 'confirmed'].includes(b.status) && b.date + ' ' + b.start >= now).sort(cmp)[0];

  let coll = 0, pend = 0, hrs = 0, trans = 0, ot = 0, hol = 0;
  const clientsSet = new Set();

  mo.forEach(b => {
    const k = Store.calc(b);
    coll += k.paid;
    if (b.status === 'completed') pend += k.balance;
    hrs += k.hours;
    trans += +b.transport || 0;
    ot += +b.overtime || 0;
    hol += +b.holiday || 0;
    if (b.clientId) clientsSet.add(b.clientId);
  });

  let card = '<div class="card empty">No upcoming sessions 🎈</div>';
  if (nx) {
    const c = Store.client(nx.clientId) || {}, [l, col] = ST[nx.status], loc = bookingLoc(nx);
    card = `<div class="card hero"><div class="row"><small>NEXT SESSION</small><span class="badge ${col}">${l}</span></div>
      <h2>${esc(c.parent)}</h2><div>📅 ${fmtDate(nx.date)} · ${fmtTime(nx.start)}–${fmtTime(nx.end)}</div>
      <div>👶 ${esc(c.children || '-')}</div><div>📍 ${esc((loc.label ? loc.label + ' · ' : '') + (loc.address || '-'))}</div>
      ${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}
      <div class="btns"><a class="btn sm" target="_blank" href="${gmap(loc.address)}">🗺 Google Maps</a><a class="btn sm alt" target="_blank" href="${waze(loc.address)}">🚗 Waze</a><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a></div></div>`;
  }

  return head('Hello Pwincess Hana 👋', 'Your Babysitting Planner Created by Danish with love <3') + card
    + `<div class="row" style="margin-top:14px;gap:8px"><h3 style="margin:0">${monthLabel}</h3>
       <button type="button" class="btn sm alt" style="width:auto" data-act="pickMonth">📅 ${ym} ▾</button></div>
    <div class="grid3">
      <div class="stat tap" data-act="homeDetail" data-id="completed"><small>Completed</small><b>${mo.filter(b => b.status === 'completed').length}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="collected"><small>Collected</small><b>${RM(coll)}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="pending"><small>Pending</small><b>${RM(pend)}</b></div>
    </div>
    <div class="grid3" style="margin-top:8px">
      <div class="stat tap" data-act="homeDetail" data-id="clients"><small>Clients</small><b>${clientsSet.size}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="hours"><small>Hours worked</small><b>${hrs.toFixed(1)}h</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="transport"><small>Transport</small><b>${RM(trans)}</b></div>
    </div>
    <div class="grid3" style="margin-top:8px">
      <div class="stat tap" data-act="homeDetail" data-id="overtime"><small>Overtime</small><b>${RM(ot)}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="holiday"><small>Holiday</small><b>${RM(hol)}</b></div>
      <div class="stat tap" data-act="homeDetail" data-id="sessions"><small>Sessions</small><b>${mo.length}</b></div>
    </div>
    <div class="btns big"><button class="btn" data-act="newBooking">＋ New Booking</button><button class="btn alt" data-act="newQuote">＋ New Quote</button></div>`;
}

/* ---------------------------- SCHEDULE ---------------------------- */
const bCard = b => {
  const c = Store.client(b.clientId) || { parent: '(deleted client)' }, k = Store.calc(b), [l, col] = ST[b.status];
  return `<div class="card tap" data-act="editBooking" data-id="${b.id}"><div class="row"><b>${esc(c.parent)}</b><span class="badge ${col}">${l}</span></div>
    <div class="mut">${fmtDate(b.date)} · ${fmtTime(b.start)}–${fmtTime(b.end)} (${k.hours.toFixed(1)} hrs)</div>
    ${locShort(b) ? `<div class="mut">📍 ${esc(locShort(b))}</div>` : ''}
    <div class="row"><span class="mut">${esc(c.children || '')}</span><b>${RM(k.total)}</b></div></div>`;
};

const barColor = status => ({ confirmed: '#3b82f6', inquiry: '#a855f7', completed: '#16a34a' }[status] || '#a855f7');

function viewCalendar() {
  const todayStr = Store.today();
  const ym = state.calMonth || (state.calDate ? state.calDate.slice(0, 7) : todayStr.slice(0, 7));
  const [yy, mm] = ym.split('-').map(Number);
  const monthTitle = new Date(yy, mm - 1, 1).toLocaleDateString('en-MY', { month: 'long', year: 'numeric' });

  const firstDay = new Date(yy, mm - 1, 1);
  // Monday = 0 ... Sunday = 6 (like iPhone calendar)
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(yy, mm, 0).getDate();

  const activeBookings = Store.bookings().filter(b => b.status !== 'cancelled');
  const byDate = new Map();
  activeBookings.forEach(b => {
    if (!byDate.has(b.date)) byDate.set(b.date, []);
    byDate.get(b.date).push(b);
  });

  const selectedDate = (state.calDate && state.calDate.startsWith(ym))
    ? state.calDate
    : `${ym}-01`;

  const dowLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
    .map(d => `<div style="text-align:center;font-size:12px;font-weight:600;opacity:.65;padding:4px 0">${d}</div>`)
    .join('');

  const cells = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push(`<div style="min-height:44px"></div>`);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const ds = `${ym}-${String(day).padStart(2, '0')}`;
    const items = (byDate.get(ds) || []).sort(cmp);
    const isToday = ds === todayStr;
    const isSel = ds === selectedDate;

    const bars = items.slice(0, 3).map(b =>
      `<span style="display:block;height:3px;width:20px;border-radius:99px;background:${barColor(b.status)};margin:2px auto 0"></span>`
    ).join('');

    const numStyle = isToday
      ? 'background:#ef4444;color:#fff;font-weight:700;'
      : isSel
        ? 'background:rgba(124,92,255,.16);font-weight:700;'
        : 'font-weight:600;';

    const boxBorder = isSel ? 'border:1.5px solid #7c5cff;border-radius:10px;background:rgba(124,92,255,.06);' : 'border:1.5px solid transparent;border-radius:10px;';

    cells.push(`<button type="button" data-act="pickCalDate" data-id="${ds}"
      style="display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-height:46px;padding:4px 2px;background:transparent;color:inherit;cursor:pointer;${boxBorder}">
      <span style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:999px;font-size:14px;${numStyle}">${day}</span>
      ${bars}
    </button>`);
  }

  const selBookings = (byDate.get(selectedDate) || []).sort(cmp);
  const { free } = calcFreeSlots(selectedDate);
  const freeText = free.length
    ? free.map(([s, e]) => `${fmtTime(fromMins(s))}–${fmtTime(fromMins(e))}`).join(', ')
    : 'Fully booked (7:00 am–10:00 pm)';

  const dayClientCards = selBookings.length
    ? selBookings.map(b => {
      const c = Store.client(b.clientId) || { parent: '(deleted client)', children: '' };
      const k = Store.calc(b);
      const [l, col] = ST[b.status];
      return `<div class="card tap" data-act="editBooking" data-id="${b.id}" style="margin-top:8px">
        <div class="row"><b>${esc(c.parent)}</b><span class="badge ${col}">${l}</span></div>
        <div class="mut">⏰ ${fmtTime(b.start)}–${fmtTime(b.end)} (${k.hours.toFixed(1)} hrs) · <b>${RM(k.total)}</b></div>
        ${locShort(b) ? `<div class="mut">📍 ${esc(locShort(b))}</div>` : ''}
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
    <div class="mut" style="margin-top:4px">🟢 Free slots: <b>${esc(freeText)}</b></div>
  </div>
  ${dayClientCards}`;
}

function viewSchedule() {
  const now = Store.now();
  const all = Store.bookings();
  const modeChips = chips(
    [['calendar', 'Calendar'], ['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']],
    state.sched,
    'sched'
  );

  if (state.sched === 'calendar') {
    return head('Schedule', `${all.filter(b => b.status !== 'cancelled').length} active bookings`)
      + modeChips
      + viewCalendar()
      + '<button class="fab" data-act="newBooking">＋</button>';
  }

  let L = all;
  const isUp = b => b.date + ' ' + b.end >= now;
  if (state.sched === 'upcoming') L = L.filter(isUp).sort(cmp);
  else if (state.sched === 'past') L = L.filter(b => !isUp(b)).sort(cmp).reverse();
  else L = [...L].sort(cmp).reverse();
  return head('Schedule', L.length + ' bookings') + modeChips
    + (L.map(bCard).join('') || '<div class="card empty">Nothing here yet</div>') + '<button class="fab" data-act="newBooking">＋</button>';
}

function renderAvailabilityBox(dateStr, startStr, endStr, ignoreId = '') {
  const { free, busy } = calcFreeSlots(dateStr, ignoreId);
  const freeHtml = free.length
    ? free.map(([s, e]) => `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#dcfce7;color:#166534;font-size:12px;font-weight:600;margin:2px 4px 2px 0">${fmtTime(fromMins(s))}–${fmtTime(fromMins(e))}</span>`).join('')
    : `<span class="mut">No free slots between 7:00 am–10:00 pm</span>`;

  const busyHtml = busy.length
    ? busy.map(x => {
      const c = Store.client(x.b.clientId) || { parent: '(deleted)' };
      return `<div class="mut" style="font-size:12px">• ${fmtTime(x.b.start)}–${fmtTime(x.b.end)} (${esc(c.parent)})</div>`;
    }).join('')
    : `<div class="mut" style="font-size:12px">• No existing bookings on ${fmtDate(dateStr)}</div>`;

  const sMin = toMins(startStr), eMin = toMins(endStr);
  let conflictHtml = '';
  if (sMin !== null && eMin !== null && eMin > sMin) {
    const hits = busy.filter(x => sMin < x.e && eMin > x.s);
    if (hits.length) {
      const names = hits.map(x => {
        const c = Store.client(x.b.clientId) || { parent: 'Client' };
        return `${esc(c.parent)} (${fmtTime(x.b.start)}–${fmtTime(x.b.end)})`;
      }).join(', ');
      conflictHtml = `<div class="alert" style="margin-top:6px">⚠️ Overlap with ${names}</div>`;
    }
  }

  return `<div class="card" id="availBox" style="padding:10px;margin-top:8px">
    <div style="font-size:12px;font-weight:700">Free slots on ${fmtDate(dateStr)}</div>
    <div style="margin-top:4px">${freeHtml}</div>
    <div style="margin-top:6px;font-size:12px;font-weight:600">Booked times:</div>
    ${busyHtml}
    ${conflictHtml}
  </div>`;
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
  const base = id ? Store.booking(id) : { clientId: cs[0].id, date: defaultDate, start: '09:00', end: '13:00', rateType: 'hour', rate: Store.settings().rate, transport: 0, overtime: 0, holiday: 0, deposit: 0, status: modeStatus, notes: '' };
  const b = { ...base, ...(draftOverride || {}), status: id ? ((draftOverride && draftOverride.status) || base.status) : modeStatus };
  if (!b.clientId || b.clientId === '__new__') b.clientId = cs[0].id;
  const sel = (n, opts, v) => `<select name="${n}">${opts.map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const clientOpts = [...cs.map(c => [c.id, c.parent]), ['__new__', '＋ New client']];
  const quotes = Store.bookings().filter(q => q.status === 'inquiry').sort(cmp);
  const fromQuote = !!id && base.status === 'inquiry' && b.status !== 'inquiry';
  const picker = (!id && b.status !== 'inquiry' && quotes.length) ? `<div class="mut" style="margin:6px 0">📋 Dah hantar quote? Pilih untuk isi semua butiran automatik:</div>
    <div class="qlist">${quotes.map(q => { const qc = Store.client(q.clientId) || { parent: '(deleted)' }; return `<button type="button" class="qcard" data-act="useQuote" data-id="${q.id}"><b>${esc(qc.parent)}</b><span>${fmtDate(q.date)}</span><span>${fmtTime(q.start)}–${fmtTime(q.end)}</span><span class="tot">${RM(Store.calc(q).total)}</span></button>`; }).join('')}</div>` : '';
  const banner = (id && base.status === 'inquiry')
    ? (b.status === 'inquiry'
      ? `<div class="qbanner"><span>📋 Ini masih quote. Dah confirm dengan client?</span><button type="button" class="btn sm" style="width:auto" data-act="setConfirmed">✅ Confirm</button></div>`
      : `<div class="qbanner ok">✅ Booking dari quote – butiran dah diisi. Semak, tambah deposit kalau ada, lepas tu tekan Save.</div>`)
    : '';
  const title = fromQuote ? 'Confirm booking' : id ? 'Edit booking' : b.status === 'inquiry' ? 'New quote' : 'New booking';
  sheet(`<h2>${title}</h2>${picker}${banner}
  <form data-form="booking" data-id="${id || ''}">
    <label>Client ${sel('clientId', clientOpts, b.clientId)}</label>
    <div id="locWrap">${locFieldHtml(b.clientId, b)}</div>
    <label>Date <input type="date" name="date" value="${b.date}" required></label>
    <div id="availWrap">${renderAvailabilityBox(b.date, b.start, b.end, id || '')}</div>
    <div class="two"><label>Start <input type="time" name="start" value="${b.start}" required></label><label>End <input type="time" name="end" value="${b.end}" required></label></div>
    <div class="calc" id="hrs"></div>
    <div class="two"><label>Rate type ${sel('rateType', [['hour', 'Per hour'], ['session', 'Per session']], b.rateType)}</label>
      <label>Rate (RM) <input type="number" step="0.01" inputmode="decimal" name="rate" value="${b.rate}"></label></div>
    <div class="three"><label>Transport <input type="number" step="0.01" inputmode="decimal" name="transport" value="${b.transport}"></label>
      <label>Overtime <input type="number" step="0.01" inputmode="decimal" name="overtime" value="${b.overtime}"></label>
      <label>Holiday <input type="number" step="0.01" inputmode="decimal" name="holiday" value="${b.holiday}"></label></div>
    <div class="two"><label>Deposit paid (RM) <input type="number" step="0.01" inputmode="decimal" name="deposit" value="${b.deposit}"></label>
      <label>Status ${sel('status', Object.entries(ST).map(([k, v]) => [k, v[0]]), b.status)}</label></div>
    <label>Session notes <textarea name="notes" rows="2">${esc(b.notes)}</textarea></label>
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
  const L = Store.clients().filter(c => [c.parent, c.children, c.address, c.phone, ...(c.locations || []).map(l => l.label + ' ' + l.address)].join(' ').toLowerCase().includes(q)).sort((a, b) => a.parent.localeCompare(b.parent));
  return L.map(c => `<div class="card tap" data-act="viewClient" data-id="${c.id}"><div class="row"><b>${esc(c.parent)}</b><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a></div>
    <div class="mut">👶 ${esc(c.children || '-')}</div><div class="mut">📍 ${esc(c.address || '-')}${(c.locations || []).length > 1 ? ` <span class="badge lav">+${c.locations.length - 1} lokasi</span>` : ''}</div>${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}</div>`).join('') || '<div class="card empty">No clients found</div>';
};
const viewClients = () => head('Clients', Store.clients().length + ' families') + `<input class="search" id="q" placeholder="🔍 Search name, child, address…" value="${esc(state.q)}"><div id="list">${clientList()}</div><button class="fab" data-act="newClient">＋</button>`;

function clientForm(id) {
  const c = id ? Store.client(id) : {}, f = (n, l, t = 'text') => `<label>${l}<input type="${t}" name="${n}" value="${esc(c[n])}" ${n === 'parent' ? 'required' : ''}></label>`;
  sheet(`<h2>${id ? 'Edit client' : 'New client'}</h2><form data-form="client" data-id="${id || ''}">
    ${f('parent', 'Parent name')}${f('phone', 'WhatsApp number (e.g. 012-345 6789)', 'tel')}<div class="mut" style="margin-top:12px">📍 Lokasi / alamat (boleh lebih dari satu)</div>
    <div id="locList">${(clientLocs(c).length ? clientLocs(c) : [{}]).map(locRow).join('')}</div>
    <button type="button" class="btn mini" style="margin-top:8px" data-act="addLoc">＋ Tambah lokasi</button>${f('emergency', 'Emergency contact (name + number)')}${f('children', 'Child name(s) & age(s)')}
    <label style="color:#b42323">⚠️ Medical / allergy / important alert<textarea name="alert" rows="2" style="border-color:#ff8a8a;background:#fff5f5">${esc(c.alert)}</textarea></label>
    <label>Routine / preferences<textarea name="routine" rows="3">${esc(c.routine)}</textarea></label>
    <button class="btn" style="width:100%;margin-top:12px">Save</button>
    ${id ? `<button type="button" class="btn del" data-act="delClient" data-id="${id}">Delete client &amp; their bookings</button>` : ''}</form>`);
}
function clientProfile(id) {
  const c = Store.client(id), hist = Store.bookings().filter(b => b.clientId === id).sort(cmp).reverse();
  const locsHtml = clientLocs(c).map(l => `<div style="margin:8px 0"><b>📍 ${esc(l.label || 'Lokasi')}</b><div class="mut">${esc(l.address)}</div>
    <div class="btns" style="margin-top:4px"><a class="btn sm mini" target="_blank" href="${gmap(l.address)}">🗺 Maps</a><a class="btn sm mini" target="_blank" href="${waze(l.address)}">🚗 Waze</a></div></div>`).join('') || '<div>📍 -</div>';
  sheet(`<h2>${esc(c.parent)}</h2>${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}
    <div class="card"><div>📱 ${esc(c.phone)}</div>${locsHtml}<div>🆘 ${esc(c.emergency || '-')}</div><div>👶 ${esc(c.children || '-')}</div>
    <div class="mut" style="margin-top:6px">${esc(c.routine || '')}</div></div>
    <div class="btns"><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a><button class="btn sm alt" data-act="editClient" data-id="${id}">✏️ Edit</button><button class="btn sm" data-act="newBookingFor" data-id="${id}">＋ Booking</button></div>
    <h3>Booking history (${hist.length})</h3>${hist.map(bCard).join('') || '<div class="card empty">No bookings yet</div>'}`);
}

/* ------------------------------ MONEY ------------------------------
   One record moves through 4 stages:  Quote -> Booked -> Invoice -> Paid        */
const STAGES = ['quote', 'booked', 'unpaid', 'paid'];
const stageOf = b => {
  if (b.invoiceNo) { const k = Store.calc(b); return k.total > 0 && k.balance <= 0 ? 'paid' : 'unpaid'; }
  return b.status === 'inquiry' ? 'quote' : 'booked';
};
const isReady = b => !b.invoiceNo && b.status !== 'inquiry' && (b.status === 'completed' || b.date + ' ' + b.end <= Store.now());

const moneyCard = b => {
  const c = Store.client(b.clientId) || { parent: '(deleted)' }, k = Store.calc(b), st = stageOf(b), idx = STAGES.indexOf(st), ready = isReady(b);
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
  return `<div class="card"><div class="row"><b>${esc(c.parent)}</b><span class="badge ${badge[1]}">${badge[0]}</span></div>
    <div class="mut">${b.invoiceNo ? esc(b.invoiceNo) + ' · ' : ''}${fmtDate(b.date)} · ${fmtTime(b.start)}–${fmtTime(b.end)} (${k.hours.toFixed(1)} hrs)</div>
    <div class="steps">${steps}</div>
    <div class="row"><span>Total</span><b>${RM(k.total)}</b></div>
    ${st === 'unpaid' || st === 'paid' ? `<div class="row mut"><span>Received ${RM(k.paid)}</span><span>Balance ${RM(k.balance)}</span></div>` : (k.paid > 0 ? `<div class="row mut"><span>Deposit ${RM(k.paid)}</span><span></span></div>` : '')}
    <div class="btns" style="align-items:center">${main}${more}</div></div>`;
};

function viewMoney() {
  const all = Store.bookings().filter(b => b.status !== 'cancelled'), by = s => all.filter(b => stageOf(b) === s);
  const asc = a => [...a].sort(cmp), desc = a => [...a].sort(cmp).reverse();
  const G = { quotes: ['📋 Quotes – tunggu client confirm', asc(by('quote'))], booked: ['📅 Booked – sesi akan datang / siap', asc(by('booked'))], unpaid: ['🧾 Invoice – belum bayar', desc(by('unpaid'))], paid: ['✅ Paid', desc(by('paid'))] };
  const outstanding = G.unpaid[1].reduce((sum, b) => sum + Store.calc(b).balance, 0);
  const quoteTotal = G.quotes[1].reduce((sum, b) => sum + Store.calc(b).total, 0);
  const toInvoice = G.booked[1].filter(isReady).length;
  const f = state.money, cnt = k => G[k][1].length;
  const stat = (k, l, v, sub) => `<div class="stat tap" data-act="money" data-id="${k}"><small>${l}</small><b>${v}</b><small>${sub}</small></div>`;
  const keys = f === 'all' ? ['quotes', 'booked', 'unpaid', 'paid'] : [f];
  const body = keys.filter(k => G[k][1].length).map(k => (f === 'all' ? `<div class="sec"><h3>${G[k][0]} · ${cnt(k)}</h3></div>` : '') + G[k][1].map(moneyCard).join('')).join('')
    || `<div class="card empty">${f === 'all' ? 'Belum ada quote atau booking.<br>Mula dari <b>＋</b> bawah → New Quote 🎈' : 'Tiada rekod di sini 🎈'}</div>`;
  return head('Money', 'Outstanding: ' + RM(outstanding))
    + `<p class="flowhint">Quote → Booked → Invoice → Paid. Satu rekod je, tak perlu isi dua kali.</p>`
    + `<div class="grid3">${stat('quotes', 'Quotes', cnt('quotes'), RM(quoteTotal))}${stat('booked', 'Nak invoice', toInvoice, 'sesi dah siap')}${stat('unpaid', 'Belum bayar', RM(outstanding), cnt('unpaid') + ' invoice')}</div>`
    + `<div style="height:12px"></div>` + chips([['all', 'Semua'], ['quotes', `Quotes (${cnt('quotes')})`], ['booked', `Booked (${cnt('booked')})`], ['unpaid', `Unpaid (${cnt('unpaid')})`], ['paid', `Paid (${cnt('paid')})`]], f, 'money')
    + body + '<button class="fab" data-act="newQuote">＋</button>';
}

/* Convert quote/booking -> invoice (with final overtime adjustment) */
function convertForm(id) {
  const b = Store.booking(id), c = Store.client(b.clientId) || {};
  sheet(`<h2>Create invoice</h2><div class="mut">${esc(c.parent)} · ${fmtDate(b.date)}</div>
  <div class="card" style="margin:10px 0 0;padding:10px">
    <div class="row"><span class="mut">Start time</span><b>${fmtTime(b.start)}</b></div>
    <div class="row"><span class="mut">Rate</span><b>${RM(b.rate)} ${b.rateType === 'hour' ? '/ hour' : '/ session'}</b></div>
  </div>
  <form data-form="invoice" data-id="${id}"><div class="two"><label>Actual end time <input type="time" name="end" value="${b.end}" required></label>
  <label>Overtime (RM) <input type="number" step="0.01" inputmode="decimal" name="overtime" value="${b.overtime || 0}"></label></div>
  <div class="calc" id="hrs"></div><div class="calc" id="tot"></div><button class="btn" style="width:100%;margin-top:12px">Create invoice</button></form>`);
  updTotals();
}

/* WhatsApp-ready text */
function waText(b, forceMode = null) {
  const c = Store.client(b.clientId) || {}, k = Store.calc(b), s = Store.settings(), inv = !!b.invoiceNo;
  const isConfirmation = forceMode === 'confirmation' || (!inv && forceMode !== 'quote' && b.status !== 'inquiry');

  let header = `*QUOTATION* – ${s.name}`;
  let intro = 'Thank you for your interest in Babysitter by Ticer Hana. Below is the quote for your requested slot:';
  let outro = 'Kindly let me know if you need any adjustments or have any queries. Thank you! 🙏';

  if (inv) {
    header = `*INVOICE ${b.invoiceNo}* – ${s.name}`;
    intro = 'Here is the invoice for the babysitting session:';
    outro = 'Thank you! 🙏';
  } else if (isConfirmation) {
    header = `*BOOKING CONFIRMATION* – ${s.name}`;
    intro = 'Your babysitting slot has been confirmed. Here are your booking details:';
    outro = 'Please let me know if there are any changes or questions ahead of the session. Thank you! 🙏';
  }

  const L = [
    header,
    '',
    `Hi ${c.parent || 'there'} 😊`,
    intro,
    '',
    `📅 ${fmtDate(b.date)}`,
    `⏰ ${fmtTime(b.start)} – ${fmtTime(b.end)} (${k.hours.toFixed(1)} hrs)`,
    locName(b) ? `📍 Location: ${locName(b)}` : null,
    c.children ? `👶 ${c.children}` : null,
    '',
    `Babysitting (${b.rateType === 'hour' ? k.hours.toFixed(1) + ' hrs × ' + RM(b.rate) : 'per session'}): ${RM(k.base)}`,
    +b.transport ? `Transport: ${RM(b.transport)}` : null,
    +b.overtime ? `Overtime: ${RM(b.overtime)}` : null,
    +b.holiday ? `Holiday surcharge: ${RM(b.holiday)}` : null,
    '',
    `*Total: ${RM(k.total)}*`,
    k.paid > 0 ? `Paid / deposit: -${RM(k.paid)}` : null,
    k.paid > 0 ? `*Balance due: ${RM(k.balance)}*` : null,
    '',
    ...payLines(s),
    '',
    outro
  ];
  return L.filter(x => x !== null).join('\n');
}

/* Message 2 – sent separately after the booking confirmation */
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

/* Send the quote / confirmation / invoice. After a confirmation, offer message 2 (info form).
   WhatsApp only lets one message be sent per tap, so the two messages are two taps. */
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
  const c = Store.client(b.clientId) || {}, k = Store.calc(b), s = Store.settings();
  return [`Hi ${c.parent || 'there'} 😊`, `Friendly reminder for *${b.invoiceNo}* (${fmtDate(b.date)}).`, `Balance due: *${RM(k.balance)}*`, '',
    ...payLines(s), '', 'Thank you! 🙏'].join('\n');
}

function collectBookingForm(form) {
  const f = form.elements;
  const data = num({
    clientId: f.clientId.value,
    date: f.date.value,
    start: f.start.value,
    end: f.end.value,
    rateType: f.rateType.value,
    rate: f.rate.value,
    transport: f.transport.value,
    overtime: f.overtime.value,
    holiday: f.holiday.value,
    deposit: f.deposit.value,
    status: f.status.value,
    notes: f.notes.value.trim()
  }, ['rate', 'transport', 'overtime', 'holiday', 'deposit']);
  const lid = f.locId ? f.locId.value : '__other__';
  if (lid === '__other__') { data.locId = ''; data.locAddress = f.locCustom ? f.locCustom.value.trim() : ''; data.locLabel = data.locAddress ? 'Lain-lain' : ''; }
  else { const l = clientLocs(Store.client(data.clientId)).find(x => x.id === lid); data.locId = lid; data.locLabel = l ? l.label : ''; data.locAddress = l ? l.address : ''; }
  if (form.dataset.id) data.id = form.dataset.id;
  return data;
}

function saveBookingFromForm(form, options = {}) {
  const data = collectBookingForm(form);
  if (!data.clientId || data.clientId === '__new__') {
    toast('Please select a client');
    return null;
  }
  if (!data.date || !data.start || !data.end) {
    toast('Please fill in date and time');
    return null;
  }
  if (options.forceStatus) data.status = options.forceStatus;
  if (!data.id && data.status !== 'inquiry') {            // a quote for the same client + date already exists -> reuse it, no double entry
    const dup = Store.bookings().find(q => q.status === 'inquiry' && q.clientId === data.clientId && q.date === data.date);
    if (dup && confirm('Ada quote untuk client ni pada tarikh yang sama.\n\nOK = guna quote tu (jadi booking, tak bertindih)\nCancel = simpan sebagai booking baru')) data.id = dup.id;
  }
  const old = data.id ? Store.booking(data.id) : null;
  const wasQuote = !!old && old.status === 'inquiry';
  const saved = Store.saveBooking({ ...(old || {}), ...data });   // keep invoice no. / paid flag when editing
  if (options.close !== false) closeSheet();
  render();
  toast(options.toastMsg || (wasQuote && saved.status !== 'inquiry' ? 'Quote → Booking confirmed ✅' : form.dataset.id ? 'Updated' : 'Saved'));
  if (state.activeRequestId && saved && saved.id) {
    const reqId = state.activeRequestId;
    state.activeRequestId = null;
    Store.requests.markConverted(reqId, saved.clientId, saved.id).then(() => refreshPendingRequests(true));
  }
  return saved;
}

/* ===================== INVOICE / QUOTE PDF =====================
   A real PDF is built in the browser (no library, works offline).
   iPhone/iPad home-screen apps can't use window.print(), so we use:
   • Share PDF  -> iOS share sheet (WhatsApp, Save to Files, AirDrop…)
   • View / Save PDF -> opens or downloads the PDF file                */
const pdfName = b => (b.invoiceNo ? 'Invoice-' + b.invoiceNo : 'Quote-' + b.date) + '.pdf';

function buildPdf(b) {
  const c = Store.client(b.clientId) || {}, k = Store.calc(b), s = Store.settings(), inv = !!b.invoiceNo;
  // keep only characters the built-in PDF font can draw (emoji etc. are dropped)
  const clean = t => String(t ?? '').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
  const pe = t => clean(t).replace(/[\\()]/g, '\\$&');
  const W = { ' ': 278, '.': 278, ',': 278, '-': 333, ':': 278, R: 722, M: 833 };            // Helvetica widths (for right-aligning amounts)
  const tw = (t, size) => [...clean(t)].reduce((a, ch) => a + (W[ch] || 556), 0) * size / 1000;
  const wrap = (t, n) => { const out = []; let ln = ''; String(t || '').split(/\s+/).filter(Boolean).forEach(w => { if ((ln + ' ' + w).trim().length > n) { if (ln) out.push(ln); ln = w; } else ln = (ln + ' ' + w).trim(); }); if (ln) out.push(ln); return out; };
  const ops = [];
  const txt = (t, x, y, size = 10, bold = false, col = '0.24 0.21 0.32') => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${col} rg ${x.toFixed(1)} ${y} Td (${pe(t)}) Tj ET`);
  const rtxt = (t, xr, y, size, bold, col) => txt(t, xr - tw(t, size), y, size, bold, col);
  const rect = (x, y, w, h, col) => ops.push(`${col} rg ${x} ${y} ${w} ${h} re f`);
  const rule = y => ops.push(`0.9 0.86 0.95 RG 0.8 w 40 ${y} m 555 ${y} l S`);
  const L = 40, R = 555, MUT = '0.55 0.5 0.62';
  let y;

  rect(0, 790, 595, 52, '0.66 0.55 0.91');
  txt(s.name, L, 810, 20, true, '1 1 1');
  txt(inv ? 'INVOICE' : 'QUOTATION', 400, 812, 18, true, '1 1 1');
  y = 770; txt(s.phone, L, y, 10);
  if (inv) txt(b.invoiceNo, 400, y, 11, true);
  y -= 14; txt('Date: ' + fmtDate(inv ? (b.invDate || b.date) : Store.today()), 400, y, 10);
  y -= 22; txt('BILL TO', L, y, 9, true, MUT);
  y -= 15; txt(c.parent, L, y, 12, true);
  wrap(c.address, 60).forEach(t => { y -= 13; txt(t, L, y, 10); });
  if (c.phone) { y -= 13; txt(c.phone, L, y, 10); }
  if (c.children) { y -= 13; txt('Child(ren): ' + c.children, L, y, 10); }

  y -= 30; rect(L, y - 6, R - L, 22, '0.95 0.93 0.99');
  txt('Description', L + 6, y, 10, true); rtxt('Amount', R - 6, y, 10, true);
  y -= 26;
  const rows = [[[`Babysitting - ${fmtDate(b.date)}`, `${fmtTime(b.start)} - ${fmtTime(b.end)}  (${k.hours.toFixed(2)} hrs @ ${b.rateType === 'hour' ? RM(b.rate) + '/hr' : 'per session'})`], k.base]];
  if (+b.transport) rows.push([['Transport'], +b.transport]);
  if (+b.overtime) rows.push([['Overtime'], +b.overtime]);
  if (+b.holiday) rows.push([['Holiday surcharge'], +b.holiday]);
  rows.forEach(([lines, amt]) => {
    lines.forEach((t, i) => { txt(t, L + 6, y, i ? 9 : 10.5, false, i ? MUT : undefined); if (!i) rtxt(RM(amt), R - 6, y, 10.5, true); y -= 14; });
    y -= 2; rule(y); y -= 14;
  });

  txt('Total', 330, y, 11, true); rtxt(RM(k.total), R - 6, y, 11, true);
  if (k.paid > 0) { y -= 17; txt('Paid / deposit', 330, y, 10); rtxt('-' + RM(k.paid), R - 6, y, 10); }
  y -= 24; rect(320, y - 8, R - 320, 26, '0.95 0.93 0.99');
  txt('Balance due', 330, y, 12, true);
  rtxt(RM(k.balance), R - 6, y, 12, true, k.balance > 0 ? '0.7 0.14 0.14' : '0.11 0.48 0.27');
  if (inv && k.balance <= 0) txt('PAID', L, y, 22, true, '0.11 0.48 0.27');

  y -= 50; rect(L, y - 50, R - L, 66, '0.95 0.93 0.99');
  txt('Payment details', L + 10, y, 10, true);
  txt(`Bank transfer: ${s.bank} - ${s.acc}`, L + 10, y - 15, 10);
  txt(`Account name: ${s.accName}`, L + 10, y - 29, 10);
  txt(`DuitNow: ${s.duitnow}`, L + 10, y - 43, 10);
  y -= 80; txt('Terima kasih! Thank you.', L, y, 10, false, MUT);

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

function viewPdf(id) {                                   // open / download the PDF file
  const b = Store.booking(id), url = URL.createObjectURL(buildPdf(b));
  const a = document.createElement('a'); a.href = url; a.download = pdfName(b); a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function sharePdf(id) {                            // iOS/Android share sheet -> WhatsApp etc.
  const b = Store.booking(id), c = Store.client(b.clientId) || {};
  const file = new File([buildPdf(b)], pdfName(b), { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: pdfName(b) }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  viewPdf(id);                                           // fallback (e.g. desktop): download PDF + open WhatsApp chat with text
  toast('PDF downloaded – attach it in WhatsApp');
  if (c.phone) window.open(wa(c.phone, waText(b)), '_blank', 'noopener');
}

/* On-screen invoice / quote (what you see before sharing) */
function invoiceView(id) {
  const b = Store.booking(id), c = Store.client(b.clientId) || {}, k = Store.calc(b), s = Store.settings(), inv = !!b.invoiceNo;
  sheet(`<div class="paper">
    <div class="row" style="align-items:flex-start"><div><h2 style="margin:0">${esc(s.name)}</h2><div class="mut">${esc(s.phone)}</div></div>
    <div style="text-align:right"><b>${inv ? esc(b.invoiceNo) : 'QUOTATION'}</b><div class="mut">${fmtDate(inv ? (b.invDate || b.date) : Store.today())}</div>
    <span class="badge ${inv ? PAYCOL[k.pay] : 'lav'}">${inv ? k.pay : 'Quote'}</span></div></div>
    <div class="card" style="margin-top:10px"><b>Bill to: ${esc(c.parent)}</b><div class="mut">${esc(c.address || '')}</div>${c.children ? `<div class="mut">Child(ren): ${esc(c.children)}</div>` : ''}</div>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>Item</th><th class="num">Amount</th></tr></thead><tbody>
    <tr><td>Babysitting · ${fmtDate(b.date)}<br><span class="mut">${fmtTime(b.start)}–${fmtTime(b.end)} · ${k.hours.toFixed(2)} hrs @ ${b.rateType === 'hour' ? RM(b.rate) + '/hr' : 'per session'}</span></td><td class="num">${RM(k.base)}</td></tr>
    ${+b.transport ? `<tr><td>Transport</td><td class="num">${RM(b.transport)}</td></tr>` : ''}
    ${+b.overtime ? `<tr><td>Overtime</td><td class="num">${RM(b.overtime)}</td></tr>` : ''}
    ${+b.holiday ? `<tr><td>Holiday surcharge</td><td class="num">${RM(b.holiday)}</td></tr>` : ''}
    <tr><td><b>Total</b></td><td class="num"><b>${RM(k.total)}</b></td></tr>
    ${k.paid > 0 ? `<tr><td>Deposit / payment received</td><td class="num">-${RM(k.paid)}</td></tr>` : ''}
    <tr><td><b>Balance due</b></td><td class="num"><b>${RM(k.balance)}</b></td></tr></tbody></table></div>
    <div class="card"><b>Payment details</b><div>${esc(s.bank)} · ${esc(s.acc)}</div><div>${esc(s.accName)}</div><div>DuitNow: ${esc(s.duitnow)}</div></div></div>
    <div class="btns big"><button class="btn" data-act="sharePdf" data-id="${b.id}">📤 Share PDF (WhatsApp)</button><button class="btn alt" data-act="viewPdf" data-id="${b.id}">👁 View / Save PDF</button></div>
    <div class="btns"><button class="btn sm ok" data-act="waInvoice" data-id="${b.id}">💬 Send WhatsApp</button><button class="btn sm" data-act="copyWA" data-id="${b.id}">📋 Copy text</button></div>
    <p class="mut" style="font-size:12px;margin:8px 0 0">iPhone/iPad: tekan <b>Share PDF</b> → pilih WhatsApp, atau <b>Save to Files</b>.</p>`);
}

/* ------------------------------ SETTINGS ------------------------------ */
function settingsSheet() {
  const s = Store.settings(), f = (n, l, t = 'text', ph = '') => `<label>${l}<input type="${t}" name="${n}" value="${esc(s[n])}" placeholder="${ph}"></label>`;
  sheet(`<h2>Settings</h2><form data-form="settings">
    ${f('name', 'Business / babysitter name')}${f('phone', 'Your WhatsApp / phone', 'tel', '012-345 6789')}${f('rate', 'Default hourly rate (RM)', 'number')}
    ${f('bank', 'Bank name', 'text', 'Maybank')}${f('acc', 'Account number')}${f('accName', 'Account holder name')}${f('duitnow', 'DuitNow ID / mobile')}
    <button class="btn" style="width:100%;margin-top:12px">Save settings</button></form>
    <h3>Backup &amp; data</h3>
    <div class="btns"><button class="btn sm alt" data-act="expJson">⬇️ Export JSON</button><button class="btn sm alt" data-act="expCsv">⬇️ Export CSV</button><button class="btn sm alt" data-act="impJson">⬆️ Import JSON</button></div>
    <div class="btns"><button class="btn sm ghost" data-act="sample">🔄 Reload sample data</button><button class="btn sm del" data-act="wipe">🗑 Erase all data</button></div>
    ${Store.cloud ? `<button class="btn sm del" style="width:100%;margin-top:10px" data-act="logout">🚪 Log out (clears local cache)</button>` : ''}`);
}

/* Month picker sheet for Home (iPhone/iPad Safari can't show <input type="month">) */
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
  // nav buttons may use data-tab OR data-act="tab" data-id="…"
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', (b.dataset.tab || b.dataset.id) === state.tab));
}

/* Live "total hours" + "total charge" preview (booking form AND convert-to-invoice form) */
function updTotals() {
  const f = document.querySelector('#sheet form');
  if (!f || !['booking', 'invoice'].includes(f.dataset.form)) return;
  const old = f.dataset.id ? (Store.booking(f.dataset.id) || {}) : {};
  const m = { ...old, ...Object.fromEntries(new FormData(f)) };     // invoice form only has end+overtime, the rest comes from the saved booking
  const hrs = $('#hrs'), tot = $('#tot');
  if (!m.start || !m.end) { if (hrs) hrs.textContent = ''; if (tot) tot.textContent = ''; return; }
  const k = Store.calc(m);
  if (hrs) hrs.innerHTML = `⏱ Total hours: <b>${k.hours.toFixed(2)} hrs</b>`;
  if (tot) tot.innerHTML = `💰 Total charge: <b>${RM(k.total)}</b><br><span class="mut">Balance ${RM(k.balance)}</span> <span class="badge ${PAYCOL[k.pay]}">${k.pay}</span>`;
}

document.addEventListener('click', e => {
  if (e.target.closest('a')) return;                      // let WhatsApp / Maps links open without triggering the card
  const t = e.target.closest('[data-tab],[data-act]'); if (!t) return;
  const tabName = t.dataset.tab || (t.dataset.act === 'tab' ? t.dataset.id : null);
  if (tabName) {
    state.tab = tabName;
    if (state.tab !== 'home') state.homeDetail = null;
    if (state.tab === 'schedule' && !state.calDate) state.calDate = Store.today();
    return render(true);
  }
  const a = t.dataset.act, id = t.dataset.id;
  if (a === 'backdrop') { if (e.target === t) closeSheet(); return; }
  if (a === 'close') return closeSheet();
  if (a === 'settings') return settingsSheet();
  if (a === 'openRequests') {
    refreshPendingRequests(true).then(() => requestsSheet());
    return;
  }
  if (a === 'useRequest') {
    const r = (state.pendingRequests || []).find(x => String(x.id) === String(id));
    if (!r) return;
    let client = findMatchingClient(r);
    if (client) {
      const locs = Array.isArray(client.locations) ? [...client.locations] : [];
      const hasLoc = locs.some(l => String(l.address || '').trim().toLowerCase() === String(r.location || '').trim().toLowerCase());
      if (!hasLoc && r.location) {
        locs.push({ id: 'loc_' + Date.now(), label: 'Request loc', address: r.location });
        client = Store.saveClient({ ...client, locations: locs, address: client.address || r.location });
      }
    } else {
      client = Store.saveClient({
        parent: r.parent_name,
        phone: r.phone,
        children: r.children,
        address: r.location,
        locations: r.location ? [{ id: 'loc_' + Date.now(), label: 'Main', address: r.location }] : []
      });
    }

    const extraNotes = [
      r.children ? `Children: ${r.children}` : '',
      r.adult_at_home ? `Adult at home: ${r.adult_at_home}` : '',
      r.pickup_dropoff ? `Pick-up/drop-off: ${r.pickup_dropoff}` : '',
      r.notes || ''
    ].filter(Boolean).join('\n');

    state.activeRequestId = r.id;
bookingForm(null, 'confirmed', {
      clientId: client.id,
      date: r.req_date,
      start: String(r.start_time || '').slice(0, 5),
      end: String(r.end_time || '').slice(0, 5),
      locAddress: r.location,
      location_address: r.location,
      notes: extraNotes
    });
      return;
  }
  if (a === 'dismissRequest') {
    if (!confirm('Buang permintaan ni?')) return;
    Store.requests.dismiss(id).then(() => {
      state.pendingRequests = (state.pendingRequests || []).filter(x => String(x.id) !== String(id));
      requestsSheet();
      toast('Request dismissed');
    });
    return;
  }
  if (a === 'sched') {
    state.sched = id;
    if (id === 'calendar' && !state.calDate) state.calDate = Store.today();
    return render(true);
  }
  if (a === 'pickCalDate') {
    state.calDate = id;
    if (id) state.calMonth = id.slice(0, 7);
    return render();
  }
  if (a === 'calPrev') {
    const curYm = state.calMonth || (state.calDate ? state.calDate.slice(0, 7) : Store.today().slice(0, 7));
    const nextYm = shiftYm(curYm, -1);
    state.calMonth = nextYm;
    state.calDate = `${nextYm}-01`;
    return render(true);
  }
  if (a === 'calNext') {
    const curYm = state.calMonth || (state.calDate ? state.calDate.slice(0, 7) : Store.today().slice(0, 7));
    const nextYm = shiftYm(curYm, 1);
    state.calMonth = nextYm;
    state.calDate = `${nextYm}-01`;
    return render(true);
  }
  if (a === 'calToday') {
    const td = Store.today();
    state.calDate = td;
    state.calMonth = td.slice(0, 7);
    return render();
  }
  if (a === 'homeDetail') {
    state.homeDetail = id;
    return render(true);
  }
  if (a === 'backHome') {
    state.homeDetail = null;
    return render(true);
  }
  if (a === 'pickMonth') return monthPicker();          // in-app picker (iOS has no <input type=month>)
  if (a === 'mpYear') return monthPicker(+id);
  if (a === 'setMonth') { state.month = id; state.homeDetail = null; closeSheet(); return render(true); }
  if (a === 'money') { state.money = id; return render(true); }
  if (a === 'newBooking') return bookingForm(null, 'confirmed');
  if (a === 'newQuote') return bookingForm(null, 'inquiry');
  if (a === 'editBooking') return bookingForm(id);
  if (a === 'useQuote' || a === 'confirmQuote') return bookingForm(id, 'confirmed', { status: 'confirmed' });   // quote -> booking, same record
  if (a === 'setConfirmed') { const f = $('#sheet form[data-form="booking"]'); if (f) { f.elements.status.value = 'confirmed'; const bn = t.closest('.qbanner'); if (bn) bn.outerHTML = '<div class="qbanner ok">✅ Status: Confirmed – tekan Save untuk jadikan booking.</div>'; } return; }
  if (a === 'remind') { const b = Store.booking(id), c = Store.client(b.clientId) || {}; sendWA(c, waRemind(b)); return; }
  if (a === 'newBookingFor') { closeSheet(); state.tab = 'schedule'; render(); return bookingForm(null, 'confirmed', { clientId: id }); }
  if (a === 'saveShareWA') {
    const form = $('#sheet form[data-form="booking"]');
    if (!form) return;
    const isNew = !form.dataset.id;
    const forceStatus = isNew && form.elements.status && form.elements.status.value === 'inquiry'
      ? 'inquiry'
      : (isNew ? 'confirmed' : null);
    const saved = saveBookingFromForm(form, {
      forceStatus,
      toastMsg: forceStatus === 'confirmed' ? 'Booking saved & confirmed' : 'Saved'
    });
    if (!saved) return;
    sendBooking(saved);
    return;
  }
  if (a === 'saveSendInfoWA') {
    const form = $('#sheet form[data-form="booking"]');
    if (!form) return;
    const isNew = !form.dataset.id;
    const forceStatus = isNew && form.elements.status && form.elements.status.value === 'inquiry'
      ? 'inquiry'
      : (isNew ? 'confirmed' : null);
    const saved = saveBookingFromForm(form, {
      forceStatus,
      toastMsg: 'Saved & opening info form'
    });
    if (!saved) return;
    const c = Store.client(saved.clientId) || {};
    sendWA(c, waInfoForm(saved));
    return;
  }
  if (a === 'delBooking') { if (confirm('Delete this booking?')) { Store.delBooking(id); closeSheet(); render(); toast('Deleted'); } }
  if (a === 'newClient') return clientForm();
  if (a === 'addLoc') { $('#locList').insertAdjacentHTML('beforeend', locRow()); return; }
  if (a === 'delLoc') { const row = t.closest('.locrow'); if ($('#locList').children.length > 1) row.remove(); else row.querySelectorAll('input[name=locLabel],input[name=locAddr]').forEach(i => i.value = ''); return; }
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
  if (a === 'copyWA') {
    const b = Store.booking(id);
    copy(waText(b, b.status === 'inquiry' ? 'quote' : null));
  }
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
  if (e.target.id === 'q') { state.q = e.target.value; $('#list').innerHTML = clientList(); }
  if (e.target.closest('#sheet form')) {
    updTotals();
    const form = e.target.closest('#sheet form[data-form="booking"]');
    if (form && (e.target.name === 'date' || e.target.name === 'start' || e.target.name === 'end') && $('#availWrap')) {
      $('#availWrap').innerHTML = renderAvailabilityBox(
        form.date.value || Store.today(),
        form.start.value || '',
        form.end.value || '',
        form.dataset.id || ''
      );
    }
  }
});

document.addEventListener('change', e => {
  if (e.target.closest('#sheet form')) updTotals();        // iOS time/date pickers fire "change", not always "input"
  const form = e.target.closest('#sheet form[data-form="booking"]');
  if (!form) return;
  if (e.target.name === 'clientId' && e.target.value === '__new__') {
    state.pendingBookingDraft = {
      id: form.dataset.id || null,
      status: form.status ? form.status.value : 'confirmed',
      data: collectBookingForm(form)
    };
    return clientForm();
  }
  if (e.target.name === 'clientId') { $('#locWrap').innerHTML = locFieldHtml(e.target.value, {}); return; }
  if (e.target.name === 'locId') { $('#locOther').style.display = e.target.value === '__other__' ? '' : 'none'; return; }
  if (e.target.name === 'date' || e.target.name === 'start' || e.target.name === 'end') {
    if ($('#availWrap')) {
      $('#availWrap').innerHTML = renderAvailabilityBox(
        form.date.value || Store.today(),
        form.start.value || '',
        form.end.value || '',
        form.dataset.id || ''
      );
    }
  }
});

document.addEventListener('submit', e => {
  const f = e.target; if (!f.dataset.form) return; e.preventDefault();
  if (f.dataset.form === 'booking') {
    if (!saveBookingFromForm(f)) return;
  } else if (f.dataset.form === 'client') {
    const fd = new FormData(f), o = {};
    fd.forEach((v, k) => { if (!k.startsWith('loc')) o[k] = String(v).trim(); });
    const lIds = fd.getAll('locId'), lLabels = fd.getAll('locLabel'), lAddrs = fd.getAll('locAddr');
    o.locations = lIds.map((lid, i) => ({ id: lid, label: String(lLabels[i] || '').trim(), address: String(lAddrs[i] || '').trim() })).filter(l => l.address);
    o.address = o.locations[0] ? o.locations[0].address : '';          // main address kept for lists / older data
    if (f.dataset.id) o.id = f.dataset.id;
    const saved = Store.saveClient(o);
    const pending = state.pendingBookingDraft;
    state.pendingBookingDraft = null;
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
    invoiceView(b.id);                                      // straight to the invoice so you can share the PDF
    toast('Invoice ' + b.invoiceNo + ' created');
  } else if (f.dataset.form === 'settings') {
    const s = {}; new FormData(f).forEach((v, k) => s[k] = k === 'rate' ? +v || 20 : v.trim());
    Store.saveSettings(s); closeSheet(); render(); toast('Settings saved');
  }
});

/* ---------------- AUTH & CLOUD SYNC WIRING ---------------- */
function setSyncBadge(st, n) {
  const el = $('#sync'); if (!el) return;
  const map = { local: ['Local only', ''], synced: ['Synced', 'ok'], syncing: ['Syncing…', 'warn'], offline: [n ? `Offline (${n})` : 'Offline', 'warn'], error: ['Sync error', 'err'] };
  const [txt, cls] = map[st] || ['Offline', 'warn'];
  el.textContent = txt; el.className = 'sync ' + cls;
}
function showLogin(msg = '') {
  $('#loginErr').textContent = msg;
  $('#login').classList.add('show');
  setTimeout(() => $('#lEmail')?.focus(), 50);
}
function hideLogin() { $('#login').classList.remove('show'); }

$('#loginForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#lBtn'), email = $('#lEmail').value.trim(), pass = $('#lPass').value;
  btn.disabled = true; $('#loginErr').textContent = '';
  try { await Store.auth.login(email, pass); hideLogin(); render(); refreshPendingRequests(true); toast('Signed in & synced'); }
  catch (err) { $('#loginErr').textContent = err.message || 'Sign-in failed'; }
  finally { btn.disabled = false; }
});

Store.on('status', setSyncBadge);
Store.on('change', () => {
  if (state.monthLockUntil && Date.now() < state.monthLockUntil) {
    const curYm = Store.today().slice(0, 7);
    if (state.month === curYm) state.month = Store.today().slice(0, 7);
  }
  if (!document.querySelector('#sheet.show')) render();
});
Store.on('signedout', () => { render(); showLogin('Session expired – please sign in again.'); });

(async () => {
  render(true);
  setSyncBadge(Store.sync.status(), Store.sync.pending());
  const mode = await Store.auth.init();
  if (mode === 'out') showLogin();
  else render();
  if (mode !== 'out') refreshPendingRequests(true);
})();