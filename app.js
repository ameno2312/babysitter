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
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1900); };
const copy = async t => { try { await navigator.clipboard.writeText(t); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); } toast('Copied – paste into WhatsApp ✅'); };
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500); };
const sheet = h => { $('#sheet .panel').innerHTML = h + '<button class="btn ghost" data-act="close">Close</button>'; $('#sheet').classList.add('show'); };
const closeSheet = () => { state.pendingBookingDraft = null; $('#sheet').classList.remove('show'); };

const state = {
  tab: 'home',
  sched: 'calendar',
  money: 'all',
  q: '',
  month: Store.today().slice(0, 7),
  monthLockUntil: 0,
  homeDetail: null,
  pendingBookingDraft: null,
  calMonth: Store.today().slice(0, 7),
  calDate: Store.today()
};

const head = (t, sub = '') => `<div class="hd"><div><h1>${t}</h1><p>${sub}</p></div><button class="ic" data-act="settings" aria-label="Settings">⚙️</button></div>`;
const chips = (items, cur, act) => `<div class="chips">${items.map(([k, l]) => `<button class="chip ${k === cur ? 'on' : ''}" data-act="${act}" data-id="${k}">${l}</button>`).join('')}</div>`;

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
    const c = Store.client(nx.clientId) || {}, [l, col] = ST[nx.status];
    card = `<div class="card hero"><div class="row"><small>NEXT SESSION</small><span class="badge ${col}">${l}</span></div>
      <h2>${esc(c.parent)}</h2><div>📅 ${fmtDate(nx.date)} · ${fmtTime(nx.start)}–${fmtTime(nx.end)}</div>
      <div>👶 ${esc(c.children || '-')}</div><div>📍 ${esc(c.address || '-')}</div>
      ${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}
      <div class="btns"><a class="btn sm" target="_blank" href="${gmap(c.address)}">🗺 Google Maps</a><a class="btn sm alt" target="_blank" href="${waze(c.address)}">🚗 Waze</a><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a></div></div>`;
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
  sheet(`<h2>${id ? 'Edit booking' : b.status === 'inquiry' ? 'New quote' : 'New booking'}</h2>
  <form data-form="booking" data-id="${id || ''}">
    <label>Client ${sel('clientId', clientOpts, b.clientId)}</label>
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
    <button type="button" class="btn ok" data-act="saveShareWA" style="width:100%;margin-top:8px">💬 Save &amp; Share WhatsApp</button>
    ${id ? `<button type="button" class="btn del" data-act="delBooking" data-id="${id}">Delete booking</button>` : ''}
  </form>`);
  updTotals();
}

/* ----------------------------- CLIENTS ----------------------------- */
const clientList = () => {
  const q = state.q.toLowerCase();
  const L = Store.clients().filter(c => [c.parent, c.children, c.address, c.phone].join(' ').toLowerCase().includes(q)).sort((a, b) => a.parent.localeCompare(b.parent));
  return L.map(c => `<div class="card tap" data-act="viewClient" data-id="${c.id}"><div class="row"><b>${esc(c.parent)}</b><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a></div>
    <div class="mut">👶 ${esc(c.children || '-')}</div><div class="mut">📍 ${esc(c.address || '-')}</div>${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}</div>`).join('') || '<div class="card empty">No clients found</div>';
};
const viewClients = () => head('Clients', Store.clients().length + ' families') + `<input class="search" id="q" placeholder="🔍 Search name, child, address…" value="${esc(state.q)}"><div id="list">${clientList()}</div><button class="fab" data-act="newClient">＋</button>`;

function clientForm(id) {
  const c = id ? Store.client(id) : {}, f = (n, l, t = 'text') => `<label>${l}<input type="${t}" name="${n}" value="${esc(c[n])}" ${n === 'parent' ? 'required' : ''}></label>`;
  sheet(`<h2>${id ? 'Edit client' : 'New client'}</h2><form data-form="client" data-id="${id || ''}">
    ${f('parent', 'Parent name')}${f('phone', 'WhatsApp number (e.g. 012-345 6789)', 'tel')}${f('address', 'Full address')}${f('emergency', 'Emergency contact (name + number)')}${f('children', 'Child name(s) & age(s)')}
    <label style="color:#b42323">⚠️ Medical / allergy / important alert<textarea name="alert" rows="2" style="border-color:#ff8a8a;background:#fff5f5">${esc(c.alert)}</textarea></label>
    <label>Routine / preferences<textarea name="routine" rows="3">${esc(c.routine)}</textarea></label>
    <button class="btn" style="width:100%;margin-top:12px">Save</button>
    ${id ? `<button type="button" class="btn del" data-act="delClient" data-id="${id}">Delete client &amp; their bookings</button>` : ''}</form>`);
}
function clientProfile(id) {
  const c = Store.client(id), hist = Store.bookings().filter(b => b.clientId === id).sort(cmp).reverse();
  sheet(`<h2>${esc(c.parent)}</h2>${c.alert ? `<div class="alert">⚠️ ${esc(c.alert)}</div>` : ''}
    <div class="card"><div>📱 ${esc(c.phone)}</div><div>📍 ${esc(c.address)}</div><div>🆘 ${esc(c.emergency || '-')}</div><div>👶 ${esc(c.children || '-')}</div>
    <div class="mut" style="margin-top:6px">${esc(c.routine || '')}</div></div>
    <div class="btns"><a class="btn sm ok" target="_blank" href="${wa(c.phone)}">💬 WhatsApp</a><a class="btn sm" target="_blank" href="${gmap(c.address)}">🗺 Maps</a>
    <button class="btn sm alt" data-act="editClient" data-id="${id}">✏️ Edit</button><button class="btn sm" data-act="newBookingFor" data-id="${id}">＋ Booking</button></div>
    <h3>Booking history (${hist.length})</h3>${hist.map(bCard).join('') || '<div class="card empty">No bookings yet</div>'}`);
}

/* ------------------------------ MONEY ------------------------------ */
const moneyCard = b => {
  const c = Store.client(b.clientId) || { parent: '(deleted)' }, k = Store.calc(b), inv = !!b.invoiceNo;
  return `<div class="card"><div class="row"><b>${esc(c.parent)}</b><span class="badge ${inv ? PAYCOL[k.pay] : 'lav'}">${inv ? k.pay : 'Quote'}</span></div>
    <div class="mut">${inv ? esc(b.invoiceNo) : 'Quote'} · ${fmtDate(b.date)}</div>
    <div class="row"><span>Total</span><b>${RM(k.total)}</b></div><div class="row mut"><span>Received ${RM(k.paid)}</span><span>Balance ${RM(k.balance)}</span></div>
    <div class="btns">${inv ? `<button class="btn sm" data-act="showInv" data-id="${b.id}">🧾 View / Print</button>` : `<button class="btn sm" data-act="convert" data-id="${b.id}">➡️ Convert to Invoice</button>`}
    <button class="btn sm alt" data-act="copyWA" data-id="${b.id}">📋 Copy WhatsApp</button>
    ${inv ? `<button class="btn sm ok" data-act="pay" data-id="${b.id}">${b.fullyPaid ? '↩ Undo paid' : '✓ Mark fully paid'}</button>` : ''}</div></div>`;
};
function viewMoney() {
  let L = Store.bookings().filter(b => b.status !== 'cancelled').sort(cmp).reverse(); const f = state.money, k = b => Store.calc(b);
  const outstanding = L.filter(b => b.invoiceNo).reduce((s, b) => s + k(b).balance, 0);
  if (f === 'quotes') L = L.filter(b => !b.invoiceNo); if (f === 'unpaid') L = L.filter(b => b.invoiceNo && k(b).balance > 0); if (f === 'paid') L = L.filter(b => b.invoiceNo && k(b).balance <= 0);
  return head('Money', 'Outstanding: ' + RM(outstanding)) + chips([['all', 'All'], ['quotes', 'Quotes'], ['unpaid', 'Unpaid'], ['paid', 'Paid']], f, 'money') + (L.map(moneyCard).join('') || '<div class="card empty">Nothing here</div>');
}

/* Convert quote/booking -> invoice (with final overtime adjustment) */
function convertForm(id) {
  const b = Store.booking(id), c = Store.client(b.clientId);
  sheet(`<h2>Create invoice</h2><div class="mut">${esc(c.parent)} · ${fmtDate(b.date)}</div>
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
    `💳 ${s.bank} ${s.acc} (${s.accName})`,
    `DuitNow: ${s.duitnow}`,
    '',
    outro
  ];
  return L.filter(x => x !== null).join('\n');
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
  const saved = Store.saveBooking(data);
  if (options.close !== false) closeSheet();
  render();
  toast(options.toastMsg || (form.dataset.id ? 'Updated' : 'Saved'));
  return saved;
}

/* Printable / saveable invoice */
function invoiceView(id) {
  const b = Store.booking(id), c = Store.client(b.clientId) || {}, k = Store.calc(b), s = Store.settings();
  sheet(`<div id="inv"><div class="row"><div><h2 style="margin:0">${esc(s.name)}</h2><div class="mut">${esc(s.phone)}</div></div>
    <div style="text-align:right"><b>${esc(b.invoiceNo)}</b><div class="mut">Issued ${fmtDate(b.invDate || b.date)}</div></div></div>
    <div class="card" style="margin-top:10px"><b>Bill to: ${esc(c.parent)}</b><div class="mut">${esc(c.address || '')}</div>${c.children ? `<div class="mut">Child(ren): ${esc(c.children)}</div>` : ''}</div>
    <table class="tbl"><thead><tr><th>Item</th><th class="num">Amount</th></tr></thead><tbody>
    <tr><td>Babysitting · ${fmtDate(b.date)} (${fmtTime(b.start)}–${fmtTime(b.end)}, ${k.hours.toFixed(1)} hrs @ ${b.rateType === 'hour' ? RM(b.rate) + '/hr' : 'session'})</td><td class="num">${RM(k.base)}</td></tr>
    ${+b.transport ? `<tr><td>Transport</td><td class="num">${RM(b.transport)}</td></tr>` : ''}
    ${+b.overtime ? `<tr><td>Overtime</td><td class="num">${RM(b.overtime)}</td></tr>` : ''}
    ${+b.holiday ? `<tr><td>Holiday surcharge</td><td class="num">${RM(b.holiday)}</td></tr>` : ''}
    <tr><td><b>Total</b></td><td class="num"><b>${RM(k.total)}</b></td></tr>
    ${k.paid > 0 ? `<tr><td>Deposit / payment received</td><td class="num">-${RM(k.paid)}</td></tr>` : ''}
    <tr><td><b>Balance due</b></td><td class="num"><b>${RM(k.balance)}</b></td></tr></tbody></table>
    <div class="card"><b>Payment details</b><div>${esc(s.bank)} · ${esc(s.acc)} (${esc(s.accName)})</div><div>DuitNow: ${esc(s.duitnow)}</div></div></div>
    <div class="btns big"><button class="btn" data-act="print">🖨 Print / Save PDF</button><button class="btn alt" data-act="copyWA" data-id="${b.id}">📋 Copy WhatsApp</button></div>`);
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

/* ------------------------------- RENDER & EVENTS ------------------------------- */
const views = { home: viewHome, schedule: viewSchedule, clients: viewClients, money: viewMoney };
function render() {
  $('#app').innerHTML = views[state.tab]();
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab));
}

function updTotals() {
  const f = document.querySelector('#sheet form'); if (!f || !f.start || !f.end) return;
  const k = Store.calc({ start: f.start.value, end: f.end.value, rateType: f.rateType ? f.rateType.value : 'hour', rate: f.rate ? f.rate.value : 0, transport: f.transport ? f.transport.value : 0, overtime: f.overtime ? f.overtime.value : 0, holiday: f.holiday ? f.holiday.value : 0, deposit: f.deposit ? f.deposit.value : 0 });
  if ($('#hrs')) $('#hrs').textContent = `${k.hours.toFixed(2)} hours`;
  if ($('#tot')) $('#tot').innerHTML = `Total <b>${RM(k.total)}</b> · Balance <b>${RM(k.balance)}</b> <span class="badge ${PAYCOL[k.pay]}">${k.pay}</span>`;
}

document.addEventListener('click', e => {
  if (e.target.closest('a')) return;
  const t = e.target.closest('[data-tab],[data-act]'); if (!t) return;
  const tabName = t.dataset.tab || (t.dataset.act === 'tab' ? t.dataset.id : null);
  if (tabName) {
    state.tab = tabName;
    if (state.tab !== 'home') state.homeDetail = null;
    if (state.tab === 'schedule' && !state.calDate) state.calDate = Store.today();
    return render();
  }
  const a = t.dataset.act, id = t.dataset.id;
  if (a === 'close') return closeSheet();
  if (a === 'settings') return settingsSheet();
  if (a === 'sched') {
    state.sched = id;
    if (id === 'calendar' && !state.calDate) state.calDate = Store.today();
    return render();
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
    return render();
  }
  if (a === 'calNext') {
    const curYm = state.calMonth || (state.calDate ? state.calDate.slice(0, 7) : Store.today().slice(0, 7));
    const nextYm = shiftYm(curYm, 1);
    state.calMonth = nextYm;
    state.calDate = `${nextYm}-01`;
    return render();
  }
  if (a === 'calToday') {
    const td = Store.today();
    state.calDate = td;
    state.calMonth = td.slice(0, 7);
    return render();
  }
  if (a === 'homeDetail') {
    state.homeDetail = id;
    return render();
  }
  if (a === 'backHome') {
    state.homeDetail = null;
    return render();
  }
  if (a === 'pickMonth') {
    const cur = state.month || Store.today().slice(0, 7);
    const inp = document.createElement('input');
    inp.type = 'month';
    inp.value = cur;
    inp.style.position = 'fixed';
    inp.style.opacity = '0';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      if (inp.value) {
        state.month = inp.value;
        state.monthLockUntil = Date.now() + 15000;
        render();
      }
      inp.remove();
    });
    inp.addEventListener('blur', () => setTimeout(() => inp.remove(), 200));
    if (typeof inp.showPicker === 'function') inp.showPicker();
    else inp.click();
    return;
  }
  if (a === 'money') { state.money = id; return render(); }
  if (a === 'newBooking') return bookingForm(null, 'confirmed');
  if (a === 'newQuote') return bookingForm(null, 'inquiry');
  if (a === 'editBooking') return bookingForm(id);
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
    const c = Store.client(saved.clientId) || {};
    const mode = saved.status === 'inquiry' ? 'quote' : 'confirmation';
    const msg = waText(saved, mode);
    copy(msg);
    if (c.phone) window.open(wa(c.phone, msg), '_blank', 'noopener');
    return;
  }
  if (a === 'delBooking') { if (confirm('Delete this booking?')) { Store.delBooking(id); closeSheet(); render(); toast('Deleted'); } }
  if (a === 'newClient') return clientForm();
  if (a === 'viewClient') return clientProfile(id);
  if (a === 'editClient') return clientForm(id);
  if (a === 'delClient') { if (confirm('Delete this client and all their bookings?')) { Store.delClient(id); closeSheet(); render(); toast('Client deleted'); } }
  if (a === 'convert') return convertForm(id);
  if (a === 'pay') { const b = Store.booking(id); b.fullyPaid = !b.fullyPaid; Store.saveBooking(b); render(); toast(b.fullyPaid ? 'Marked fully paid' : 'Marked unpaid'); }
  if (a === 'showInv') return invoiceView(id);
  if (a === 'copyWA') {
    const b = Store.booking(id);
    copy(waText(b, b.status === 'inquiry' ? 'quote' : null));
  }
  if (a === 'print') window.print();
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
  if (e.target.name === 'date' || e.target.name === 'start' || e.target.name === 'end') {
    updTotals();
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
    const o = {}; new FormData(f).forEach((v, k) => o[k] = v.trim()); if (f.dataset.id) o.id = f.dataset.id;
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
    b.status = 'completed'; Store.saveBooking(b); closeSheet(); render(); toast('Invoice ' + b.invoiceNo);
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
  try { await Store.auth.login(email, pass); hideLogin(); render(); toast('Signed in & synced'); }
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
  render();
  setSyncBadge(Store.sync.status(), Store.sync.pending());
  const mode = await Store.auth.init();
  if (mode === 'out') showLogin();
  else render();
})();