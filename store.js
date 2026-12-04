/* ===========================================================================
   store.js – DATA LAYER with Supabase sync + shared-passphrase AES-GCM client encryption.
- localStorage = instant local cache + offline fallback (UI stays synchronous).
- Every create/edit/delete is saved locally, queued, then pushed to Supabase.
- Offline? The queue is kept and retried when you're back online.
- Supabase = source of truth: pulled on login/app open, and live via Realtime.
- Sensitive client fields are encrypted as ENC:v1:<iv>:<ciphertext> before upload,
  and decrypted on client using a key derived from a shared secret passphrase
  (never sent to Supabase).
- Client locations (clients.locations) and booking locations (bookings.location_label /
  location_address) are encrypted the same way.
   =========================================================================== */

/* >>> 1. PASTE YOUR PROJECT VALUES (Supabase > Project Settings > API) <<<
   Use the *anon / public* key ONLY – never the service_role key. */
const SUPABASE_URL = 'https://wopmgjwgvcijaxkdiwgu.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_8TLdde97BQd_j--zVRJ1Lw_0LXAgFVx';
const CLOUD = !/YOUR-/.test(SUPABASE_URL + SUPABASE_ANON_KEY);   // false = stays offline-only (old behaviour)

const Store = (() => {
  const KEY = 'babysitter_pwa_v1';
  const QKEY = 'babysitter_pwa_queue_v1';
  const EKEY = 'babysitter_pwa_client_key_v1';
  const SALT_KEY = 'babysitter_pwa_enc_salt_v1';
  const DEFAULT_SALT_B64 = 'YmFieXNpdHRlci1wd2EtZW5jLXNhbHQtdjE=';
  const DEFAULT_SETTINGS = { name: "Hana's Babysitting", phone: '', bank: '', acc: '', accName: '', duitnow: '', rate: 20 };
  const CLIENT_SECRET_FIELDS = ['parent', 'phone', 'address', 'emergency', 'children', 'alert', 'routine'];
  const BOOKING_SECRET_FIELDS = ['location_label', 'location_address'];
  const ENC_PREFIX = 'ENC:v1:';

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let aesKeyPromise = null;
  let passphrasePromptPromise = null;

  const toB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const fromB64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

  function getSaltBytes() {
    let saltB64 = localStorage.getItem(SALT_KEY);
    if (!saltB64) {
      saltB64 = DEFAULT_SALT_B64;
      localStorage.setItem(SALT_KEY, saltB64);
    }
    try {
      const bytes = fromB64(saltB64);
      if (bytes.length >= 8) return bytes;
    } catch (_) { }
    return fromB64(DEFAULT_SALT_B64);
  }

  async function importRawAesKey(rawBytes) {
    return crypto.subtle.importKey('raw', rawBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }

  async function deriveKeyFromPassphrase(passphrase) {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: getSaltBytes(),
        iterations: 150000,
        hash: 'SHA-256'
      },
      baseKey,
      256
    );
    const rawBytes = new Uint8Array(derivedBits);
    localStorage.setItem(EKEY, toB64(rawBytes));
    return importRawAesKey(rawBytes);
  }

  function promptForPassphrase(message) {
    if (passphrasePromptPromise) return passphrasePromptPromise;
    passphrasePromptPromise = (async () => {
      if (typeof globalThis.prompt !== 'function') return null;
      const input = globalThis.prompt(message);
      if (!input || !String(input).trim()) return null;
      return String(input).trim();
    })().finally(() => {
      passphrasePromptPromise = null;
    });
    return passphrasePromptPromise;
  }

  async function getKey(allowPrompt = true) {
    if (!globalThis.crypto || !crypto.subtle) return null;
    if (aesKeyPromise) return aesKeyPromise;

    aesKeyPromise = (async () => {
      const rawB64 = localStorage.getItem(EKEY);
      if (rawB64) {
        try {
          return await importRawAesKey(fromB64(rawB64));
        } catch (_) {
          localStorage.removeItem(EKEY);
        }
      }
      if (!allowPrompt) return null;
      const pass = await promptForPassphrase(
        'Masukkan Encryption Passphrase yang sama untuk semua device (disimpan di device ini sahaja, tidak dihantar ke server):'
      );
      if (!pass) return null;
      return deriveKeyFromPassphrase(pass);
    })().catch(() => null).finally(() => {
      aesKeyPromise = null;
    });

    return aesKeyPromise;
  }

  async function setPassphrase(passphrase) {
    const clean = String(passphrase ?? '').trim();
    if (!clean) throw new Error('Passphrase tidak boleh kosong.');
    if (!globalThis.crypto || !crypto.subtle) throw new Error('Web Crypto tidak disokong pada peranti ini.');
    aesKeyPromise = null;
    const key = await deriveKeyFromPassphrase(clean);
    await decryptAllLocalClients(false);
    if (CLOUD && session) {
      await pushAll();
      await pull();
    }
    emit('change');
    return key;
  }

  function clearStoredKey() {
    aesKeyPromise = null;
    localStorage.removeItem(EKEY);
  }

  async function encryptField(val, allowPrompt = true) {
    const str = String(val ?? '');
    if (!str || str.startsWith(ENC_PREFIX)) return str;
    const key = await getKey(allowPrompt);
    if (!key) return str;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(str));
    return `${ENC_PREFIX}${toB64(iv)}:${toB64(cipherBuf)}`;
  }

  async function decryptField(val, keyOverride = null) {
    const str = String(val ?? '');
    if (!str.startsWith(ENC_PREFIX)) return str;
    const parts = str.slice(ENC_PREFIX.length).split(':');
    if (parts.length !== 2) return str;
    const key = keyOverride || await getKey(false);
    if (!key) return str;
    try {
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(parts[0]) },
        key,
        fromB64(parts[1])
      );
      return dec.decode(plainBuf);
    } catch (_) {
      return str;
    }
  }

  /* ---- client locations: array of {id,label,address} is encrypted as ONE string ---- */
  async function encryptLocations(arr) {
    const s = JSON.stringify(arr);
    const e = await encryptField(s, true);
    return e === s ? arr : e;                       // no key available -> keep plain array (same behaviour as other fields)
  }

  async function encryptClientRow(clientObj) {
    const row = {
      id: clientObj.id,
      parent: clientObj.parent || '',
      phone: clientObj.phone || '',
      address: clientObj.address || '',
      emergency: clientObj.emergency || '',
      children: clientObj.children || '',
      alert: clientObj.alert || '',
      routine: clientObj.routine || ''
    };
    for (const f of CLIENT_SECRET_FIELDS) {
      row[f] = await encryptField(row[f], true);
    }
    row.locations = (Array.isArray(clientObj.locations) && clientObj.locations.length)
      ? await encryptLocations(clientObj.locations)
      : (clientObj.locEnc || []);                   // locEnc = locations we could not decrypt yet; send back untouched
    return row;
  }

  async function decryptClientRow(row, keyOverride = null) {
    const obj = {
      id: row.id,
      parent: row.parent || '',
      phone: row.phone || '',
      address: row.address || '',
      emergency: row.emergency || '',
      children: row.children || '',
      alert: row.alert || '',
      routine: row.routine || ''
    };
    for (const f of CLIENT_SECRET_FIELDS) {
      obj[f] = await decryptField(obj[f], keyOverride);
    }
    const src = (Array.isArray(row.locations) && row.locations.length) ? row.locations : (row.locEnc || row.locations);
    let locs = [], locEnc = '';
    if (Array.isArray(src)) locs = src;
    else if (typeof src === 'string' && src) {
      const plain = await decryptField(src, keyOverride);
      if (plain.startsWith(ENC_PREFIX)) locEnc = src;                 // still locked (no key / wrong key)
      else { try { const j = JSON.parse(plain); if (Array.isArray(j)) locs = j; } catch (_) { } }
    }
    obj.locations = locs;
    if (locEnc) obj.locEnc = locEnc;
    return obj;
  }

  /* ---- booking location fields (label + address) ---- */
  async function encryptBookingRow(row) {
    for (const f of BOOKING_SECRET_FIELDS) row[f] = await encryptField(row[f] || '', true);
    return row;
  }

  async function decryptBookingRow(r, keyOverride = null) {
    const o = { ...r };
    for (const f of BOOKING_SECRET_FIELDS) if (o[f] != null) o[f] = await decryptField(o[f], keyOverride);
    return o;
  }

  async function decryptAllLocalClients(allowPrompt = false) {
    if (!db || !Array.isArray(db.clients)) return false;
    const isEnc = v => String(v || '').startsWith(ENC_PREFIX);
    const hasAnyEnc = db.clients.some(c => CLIENT_SECRET_FIELDS.some(f => isEnc(c[f])) || c.locEnc)
      || (Array.isArray(db.bookings) && db.bookings.some(b => isEnc(b.locLabel) || isEnc(b.locAddress)));
    if (!hasAnyEnc) return false;

    let key = await getKey(false);
    if (!key && allowPrompt) {
      key = await getKey(true);
    }
    if (!key) return false;

    let changed = false;
    const nextClients = await Promise.all(db.clients.map(async c => {
      const decRow = await decryptClientRow(c, key);
      if (JSON.stringify(decRow) !== JSON.stringify(c)) changed = true;
      return decRow;
    }));
    const nextBookings = await Promise.all((db.bookings || []).map(async b => {
      if (!isEnc(b.locLabel) && !isEnc(b.locAddress)) return b;
      changed = true;
      return { ...b, locLabel: await decryptField(b.locLabel, key), locAddress: await decryptField(b.locAddress, key) };
    }));

    if (changed) {
      db.clients = nextClients;
      db.bookings = nextBookings;
      persist();
      emit('change');
    }
    return changed;
  }

  const adapter = {                                              // local cache
    load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } },
    save: d => localStorage.setItem(KEY, JSON.stringify(d)),
  };

  // ---- helpers (dates are local "YYYY-MM-DD", times "HH:MM") ----
  const p2 = n => String(n).padStart(2, '0');
  const dstr = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const today = (off = 0) => { const d = new Date(); d.setDate(d.getDate() + off); return dstr(d); };
  const now = () => { const d = new Date(); return `${dstr(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const mins = t => { const [h, m] = String(t || '0:0').split(':'); return (+h || 0) * 60 + (+m || 0); };

  /* ---- Pricing maths (unchanged) ---- */
  const calc = b => {
    let m = mins(b.end) - mins(b.start); if (m <= 0) m += 1440;
    const hours = m / 60;
    const base = b.rateType === 'session' ? +b.rate || 0 : hours * (+b.rate || 0);
    const extras = (+b.transport || 0) + (+b.overtime || 0) + (+b.holiday || 0);
    const total = Math.round((base + extras) * 100) / 100;
    const paid = b.fullyPaid ? total : Math.min(+b.deposit || 0, total);
    const balance = Math.round((total - paid) * 100) / 100;
    const pay = total > 0 && balance <= 0 ? 'Fully Paid' : paid > 0 ? 'Deposit Paid' : 'Unpaid';
    return { hours, base, extras, total, paid, balance, pay };
  };

  /* ---- Malaysian sample data (offline-only mode / "Reload sample data") ---- */
  const sample = () => {
    const inv = (off, n) => `INV-${today(off).slice(0, 7).replace('-', '')}-${n}`;
    return {
      settings: { name: 'Kak Nurul Babysitting', phone: '019-888 1234', bank: 'Maybank', acc: '5123 4567 8901', accName: 'Nurul Aina binti Ahmad', duitnow: '019-888 1234', rate: 20 },
      clients: [
        { id: 'c1', parent: 'Puan Aisyah Rahman', phone: '011-2233 4455', address: 'No. 12, Jalan SS 2/72, SS 2, 47300 Petaling Jaya, Selangor',
          locations: [{ id: 'l1', label: 'Rumah', address: 'No. 12, Jalan SS 2/72, SS 2, 47300 Petaling Jaya, Selangor' }, { id: 'l2', label: 'Rumah nenek (Kajang)', address: 'No. 3, Jalan Bukit 2, 43000 Kajang, Selangor' }],
          emergency: 'En. Hakim (suami) 013-998 1122', children: 'Aiman (5), Aisha (2)', alert: 'Aisha: alergi kacang & telur. EpiPen dalam beg biru.', routine: 'Aisha tidur 1–3 pm. Aiman suka Lego; tiada screen time sebelum makan.' },
        { id: 'c2', parent: 'Mrs Tan Mei Ling', phone: '016-778 2200', address: 'Unit 15-3, Residensi Sentral, Jalan Stesen Sentral 5, 50470 Kuala Lumpur', emergency: 'Mr Tan Kok Wei 012-887 3344', children: 'Chloe (3)', alert: '', routine: 'Susu 7.30 pm, then bedtime story. Guard will call upstairs.' },
        { id: 'c3', parent: 'Puan Kavitha Subramaniam', phone: '017-665 4433', address: 'No. 5, Jalan Anggerik Vanilla 31/99, Kota Kemuning, 40460 Shah Alam, Selangor', emergency: 'En. Subra 019-554 8899', children: 'Arjun (7), Priya (4)', alert: 'Arjun: asma – inhaler dalam beg sekolah.', routine: 'Homework dulu sebelum TV. Dinner 7 pm.' },
      ],
      bookings: [
        { id: 'b1', clientId: 'c1', date: today(-20), start: '09:00', end: '14:00', rateType: 'hour', rate: 15, transport: 5, overtime: 0, holiday: 0, deposit: 30, fullyPaid: true, status: 'completed', invoiceNo: inv(-20, '001'), invDate: today(-20), notes: 'Aisha tidur awal.' },
        { id: 'b6', clientId: 'c3', date: today(-7), start: '14:00', end: '18:00', rateType: 'hour', rate: 16, transport: 6, overtime: 0, holiday: 0, deposit: 0, fullyPaid: true, status: 'completed', invoiceNo: inv(-7, '002'), invDate: today(-7), notes: '' },
        { id: 'b2', clientId: 'c2', date: today(-3), start: '18:00', end: '23:00', rateType: 'hour', rate: 18, transport: 8, overtime: 20, holiday: 0, deposit: 30, fullyPaid: false, status: 'completed', invoiceNo: inv(-3, '003'), invDate: today(-3), notes: 'Parents balik lewat 1 jam.' },
        { id: 'b5', clientId: 'c2', date: today(-10), start: '10:00', end: '14:00', rateType: 'hour', rate: 18, transport: 0, overtime: 0, holiday: 0, deposit: 0, status: 'cancelled', notes: 'Chloe demam.' },
        { id: 'b3', clientId: 'c1', date: today(1), start: '08:30', end: '17:30', rateType: 'session', rate: 120, transport: 8, overtime: 0, holiday: 0, deposit: 50, status: 'confirmed', notes: 'Bawa snek sendiri.' },
        { id: 'b4', clientId: 'c3', date: today(5), start: '19:00', end: '22:00', rateType: 'hour', rate: 16, transport: 6, overtime: 0, holiday: 0, deposit: 0, status: 'inquiry', notes: 'Tunggu parents confirm.' },
      ],
    };
  };
  const emptyDb = () => ({ settings: { ...DEFAULT_SETTINGS }, clients: [], bookings: [] });

  /* ---- local state ---- */
  let db = adapter.load();
  if (!db || !db.clients) { db = CLOUD ? emptyDb() : sample(); adapter.save(db); }   // cloud mode never seeds fake data
  if (!Array.isArray(db.bookings)) db.bookings = [];
  const persist = () => adapter.save(db);
  let queue = []; try { queue = JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch (e) { }
  const saveQ = () => localStorage.setItem(QKEY, JSON.stringify(queue));
  let mut = 0;                                                   // counts local edits (to avoid pull overwriting them)

  // Decrypt any already-cached encrypted client fields on boot (without blocking popup on initial load)
  (async () => {
    await decryptAllLocalClients(false);
  })();

  /* ---- row mapping: app objects <-> Supabase rows (invoice lives in `invoices`) ---- */
  const M = {
    c: c => ({ id: c.id, parent: c.parent || '', phone: c.phone || '', address: c.address || '', emergency: c.emergency || '', children: c.children || '', alert: c.alert || '', routine: c.routine || '', locations: c.locations || [], locEnc: c.locEnc || '' }),
    fromC: r => ({ id: r.id, parent: r.parent || '', phone: r.phone || '', address: r.address || '', emergency: r.emergency || '', children: r.children || '', alert: r.alert || '', routine: r.routine || '', locations: r.locations ?? [] }),
    b: b => ({ id: b.id, clientId: b.clientId, date: b.date, start: b.start, end: b.end, rateType: b.rateType || 'hour', rate: +b.rate || 0, transport: +b.transport || 0, overtime: +b.overtime || 0, holiday: +b.holiday || 0, deposit: +b.deposit || 0, status: b.status, notes: b.notes || '', location_id: b.locId || '', location_label: b.locLabel || '', location_address: b.locAddress || '' }),
    i: b => ({ booking_id: b.id, invoice_no: b.invoiceNo, invoice_date: b.invDate || b.date, fully_paid: !!b.fullyPaid }),
    fromB: (r, iv) => ({
      id: r.id,
      clientId: r.clientId ?? r.client_id ?? '',
      date: String(r.date ?? r.session_date ?? ''),
      start: String(r.start ?? r.start_time ?? '09:00'),
      end: String(r.end ?? r.end_time ?? '17:00'),
      rateType: r.rateType ?? r.rate_type ?? 'hour',
      rate: +(r.rate ?? 0),
      transport: +(r.transport ?? 0),
      overtime: +(r.overtime ?? 0),
      holiday: +(r.holiday ?? 0),
      deposit: +(r.deposit ?? 0),
      status: r.status || 'confirmed',
      notes: r.notes || '',
      locId: r.location_id || '',
      locLabel: r.location_label || '',
      locAddress: r.location_address || '',
      ...(iv ? { invoiceNo: iv.invoice_no, invDate: iv.invoice_date, fullyPaid: iv.fully_paid } : {})
    }),
  };

  /* ============================ SUPABASE SYNC ============================ */
  let sb = null, session = null, chan = null, flushing = false, st = CLOUD ? 'offline' : 'local';
  const hooks = {}, emit = (n, ...a) => hooks[n] && hooks[n](...a);
  const setStatus = s => { st = s; emit('status', s, queue.length); };
  const chk = r => { if (r.error) throw r.error; return r; };

  // Queue of pending changes; later edits of the same row replace earlier ones. {t:table, op:'up'|'del'|'all', id}
  const enqueue = (t, op, id) => {
    mut++; if (!CLOUD) return;
    if (op === 'all') queue = [{ op: 'all' }];
    else if (!queue.some(q => q.op === 'all')) queue = [...queue.filter(q => !(q.t === t && q.id === id)), { t, op, id }];
    saveQ(); flush();
  };
  async function run(q) {
    if (q.op === 'all') return pushAll();
    if (q.op === 'del') return chk(await sb.from(q.t).delete().eq('id', q.id));
    if (q.t === 'settings') return chk(await sb.from('settings').upsert({ id: 'main', data: db.settings }));
    if (q.t === 'clients') {
      const c = db.clients.find(x => x.id === q.id);
      if (c) {
        const encRow = await encryptClientRow(M.c(c));
        chk(await sb.from('clients').upsert(encRow));
      }
      return;
    }
    const b = db.bookings.find(x => x.id === q.id); if (!b) return;
    chk(await sb.from('bookings').upsert(await encryptBookingRow(M.b(b))));
    if (b.invoiceNo) chk(await sb.from('invoices').upsert(M.i(b), { onConflict: 'booking_id' }));
    else chk(await sb.from('invoices').delete().eq('booking_id', b.id));
  }
  async function flush() {
    if (!sb || !session || flushing) return;
    if (!navigator.onLine) return setStatus('offline');
    if (!queue.length) return setStatus('synced');
    flushing = true; setStatus('syncing');
    try {
      while (queue.length) { const q = queue[0]; await run(q); queue = queue.filter(x => x !== q); saveQ(); }
      setStatus('synced');
    } catch (e) { console.warn('[sync]', e); setStatus(navigator.onLine ? 'error' : 'offline'); }
    finally { flushing = false; }
  }
  // Replace the whole cloud copy with this phone's data (import / reload sample / erase all)
  async function pushAll() {
    chk(await sb.from('settings').upsert({ id: 'main', data: db.settings }));
    const cIds = db.clients.map(c => c.id), bIds = db.bookings.map(b => b.id), ivs = db.bookings.filter(b => b.invoiceNo), iIds = ivs.map(b => b.id);
    if (cIds.length) {
      const encClients = await Promise.all(db.clients.map(c => encryptClientRow(M.c(c))));
      chk(await sb.from('clients').upsert(encClients));
    }
    if (bIds.length) {
      const encBookings = await Promise.all(db.bookings.map(b => encryptBookingRow(M.b(b))));
      chk(await sb.from('bookings').upsert(encBookings));
    }
    if (iIds.length) chk(await sb.from('invoices').upsert(ivs.map(M.i), { onConflict: 'booking_id' }));
    for (const [t, col, keep] of [['invoices', 'booking_id', iIds], ['bookings', 'id', bIds], ['clients', 'id', cIds]]) {
      const { data } = chk(await sb.from(t).select(col));
      const gone = data.map(r => r[col]).filter(x => !keep.includes(x));
      if (gone.length) chk(await sb.from(t).delete().in(col, gone));
    }
  }
  // Cloud -> phone (skipped if you have unsynced or just-made local edits)
  async function pull() {
    if (!sb || !session) return false;
    const before = mut;
    const [s, c, b, i] = (await Promise.all([sb.from('settings').select('data').eq('id', 'main').maybeSingle(), sb.from('clients').select('*'), sb.from('bookings').select('*'), sb.from('invoices').select('*')])).map(chk);
    if (mut !== before || queue.length) return false;
    const inv = Object.fromEntries((i.data || []).map(r => [r.booking_id, r]));

    const isEnc = v => String(v || '').startsWith(ENC_PREFIX);
    const rawClients = (c.data || []).map(r => M.fromC(r));
    const rawBookings = b.data || [];
    const hasEnc = rawClients.some(cl => CLIENT_SECRET_FIELDS.some(f => isEnc(cl[f])) || (typeof cl.locations === 'string' && isEnc(cl.locations)))
      || rawBookings.some(r => BOOKING_SECRET_FIELDS.some(f => isEnc(r[f])));
    let key = await getKey(false);
    if (hasEnc && !key) {
      key = await getKey(true);
    }
    const decClients = await Promise.all(rawClients.map(cl => decryptClientRow(cl, key)));
    const decBookings = await Promise.all(rawBookings.map(r => decryptBookingRow(r, key)));

    if (mut !== before || queue.length) return false;
    db = {
      settings: s.data && s.data.data ? { ...DEFAULT_SETTINGS, ...s.data.data } : db.settings,
      clients: decClients,
      bookings: decBookings.map(r => M.fromB(r, inv[r.id]))
    };
    persist(); return true;
  }
  const count = async t => chk(await sb.from(t).select('*', { count: 'exact', head: true })).count;
  async function startSync() {
    await flush();
    if (!queue.length && (db.clients.length || db.bookings.length) && !(await count('clients')) && !(await count('bookings'))) {
      if (confirm('Your cloud database is empty.\n\nOK = upload the data on this phone to the cloud\nCancel = discard this phone\'s data and start with the empty cloud')) { enqueue('', 'all'); await flush(); }
    }
    if (await pull()) emit('change');
    subscribe(); setStatus(queue.length ? 'offline' : 'synced');
  }
  function subscribe() {                                         // live updates from your partner's phone
    if (chan || !sb) return; let t;
    const kick = () => { clearTimeout(t); t = setTimeout(async () => { try { if (await pull()) emit('change'); } catch (e) { } }, 500); };
    chan = sb.channel('babysitter-sync');
    ['clients', 'bookings', 'invoices', 'settings'].forEach(tb => chan.on('postgres_changes', { event: '*', schema: 'public', table: tb }, kick));
    chan.subscribe();
  }
  async function syncNow() { if (!sb || !session) return; await flush(); if (await pull()) emit('change'); }

  addEventListener('online', async () => {
    if (!CLOUD || !sb) return;
    if (!session) { const { data } = await sb.auth.getSession(); session = data && data.session; if (!session) return emit('signedout'); }
    syncNow();
  });
  addEventListener('offline', () => CLOUD && setStatus('offline'));
  document.addEventListener('visibilitychange', () => { if (CLOUD && !document.hidden) syncNow().catch(() => { }); });   // iOS suspends the live connection in background
  setInterval(() => CLOUD && flush(), 30000);

  /* ------------------------------- AUTH ------------------------------- */
  const auth = {
    // returns 'local' (cloud not configured) | 'in' | 'offline' (cached login, no internet) | 'out' (show login)
    async init() {
      if (!CLOUD) return 'local';
      if (typeof supabase !== 'undefined') {
        sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        try { const { data } = await sb.auth.getSession(); session = data && data.session; } catch (e) { }
        sb.auth.onAuthStateChange((ev, s) => { session = s; if (ev === 'SIGNED_OUT') setTimeout(() => emit('signedout'), 0); });
      }
      if (session) { startSync().catch(e => { console.warn(e); setStatus('error'); }); return 'in'; }
      if (!navigator.onLine && Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k))) { setStatus('offline'); return 'offline'; }
      return 'out';
    },
    async login(email, password) {                               // login only – there is deliberately NO sign-up
      if (!sb) throw new Error('Cloud library not loaded – check your internet and reload.');
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      session = data.session; await startSync();
    },
    async logout() {                                             // also wipes the private data cached on this phone
      await flush();
      if (queue.length && !confirm('Some changes have not synced yet and will be lost. Log out anyway?')) return false;
      if (chan) { sb.removeChannel(chan); chan = null; }
      await sb.auth.signOut(); session = null; queue = []; saveQ(); clearStoredKey(); db = emptyDb(); persist(); return true;
    },
  };

  /* ------------------------------ REQUESTS ------------------------------ */
  async function getReqToken() {
    try {
      if (session && session.access_token) return session.access_token;
      if (sb && sb.auth) {
        const { data } = await sb.auth.getSession();
        if (data && data.session && data.session.access_token) return data.session.access_token;
      }
    } catch (_) { }
    return SUPABASE_ANON_KEY;
  }

  const requests = {
    async listPending() {
      if (!CLOUD) return [];
      const token = await getReqToken();
      const url = `${SUPABASE_URL}/rest/v1/booking_requests?status=eq.pending&order=created_at.desc`;
      const res = await fetch(url, {
        headers: {
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${token}`
        }
      });
      if (!res.ok) throw new Error('Failed to load requests');
      return res.json();
    },
    async markConverted(requestId, clientId, bookingId) {
      if (!CLOUD || !requestId) return;
      const token = await getReqToken();
      const url = `${SUPABASE_URL}/rest/v1/booking_requests?id=eq.${encodeURIComponent(requestId)}`;
      const res = await fetch(url, {
        method: 'PATCH',
        headers: {
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({
          status: 'converted',
          matched_client_id: clientId || null,
          converted_booking_id: bookingId || null
        })
      });
      if (!res.ok) throw new Error('Failed to update request status');
    },
    async dismiss(requestId) {
      if (!CLOUD || !requestId) return;
      const token = await getReqToken();
      const url = `${SUPABASE_URL}/rest/v1/booking_requests?id=eq.${encodeURIComponent(requestId)}`;
      const res = await fetch(url, {
        method: 'PATCH',
        headers: {
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({ status: 'dismissed' })
      });
      if (!res.ok) throw new Error('Failed to dismiss request');
    }
  };

  /* ------------------------- PUBLIC API (UI uses these) ------------------------- */
  const upsert = (list, o, p) => { if (!o.id) { o.id = uid(p); list.push(o); } else { const i = list.findIndex(x => x.id === o.id); i < 0 ? list.push(o) : (list[i] = o); } persist(); return o; };
  return {
    today, now, calc, cloud: CLOUD, auth, setPassphrase, clearStoredKey, requests,
    on: (n, f) => { hooks[n] = f; },                             // events: 'status' (state, pending), 'change', 'signedout'
    sync: { now: syncNow, status: () => st, pending: () => queue.length },
    settings: () => db.settings, saveSettings: s => { db.settings = { ...db.settings, ...s }; persist(); enqueue('settings', 'up', 'main'); },
    clients: () => db.clients, client: id => db.clients.find(c => c.id === id),
    saveClient: c => { upsert(db.clients, c, 'c'); enqueue('clients', 'up', c.id); return c; },
    delClient: id => {
      const gone = db.bookings.filter(b => b.clientId === id).map(b => b.id);
      db.clients = db.clients.filter(c => c.id !== id); db.bookings = db.bookings.filter(b => b.clientId !== id); persist();
      queue = queue.filter(q => !(q.t === 'bookings' && gone.includes(q.id))); enqueue('clients', 'del', id);   // cloud cascades the bookings
    },
    bookings: () => db.bookings, booking: id => db.bookings.find(b => b.id === id),
    saveBooking: b => { upsert(db.bookings, b, 'b'); enqueue('bookings', 'up', b.id); return b; },
    delBooking: id => { db.bookings = db.bookings.filter(b => b.id !== id); persist(); enqueue('bookings', 'del', id); },
    nextInvNo: () => { const pre = `INV-${today().slice(0, 7).replace('-', '')}-`; return pre + String(db.bookings.filter(b => (b.invoiceNo || '').startsWith(pre)).length + 1).padStart(3, '0'); },
    exportJSON: () => JSON.stringify({ app: 'babysitter-pwa', version: 1, exported: now(), ...db }, null, 2),
    exportCSV: () => {
      const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const head = ['Date', 'Client', 'Start', 'End', 'Hours', 'Status', 'Total RM', 'Paid RM', 'Balance RM', 'Payment', 'Invoice', 'Notes'];
      const rows = [...db.bookings].sort((a, b) => a.date.localeCompare(b.date)).map(b => {
        const k = calc(b), c = db.clients.find(x => x.id === b.clientId) || {};
        return [b.date, c.parent, b.start, b.end, k.hours.toFixed(2), b.status, k.total.toFixed(2), k.paid.toFixed(2), k.balance.toFixed(2), k.pay, b.invoiceNo || '', b.notes].map(q).join(',');
      });
      return [head.map(q).join(','), ...rows].join('\n');
    },
    importJSON: text => {                                        // restores a backup AND replaces the cloud copy
      const d = JSON.parse(text);
      if (!Array.isArray(d.clients) || !Array.isArray(d.bookings)) throw new Error('Not a valid backup file');
      db = { settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) }, clients: d.clients, bookings: d.bookings }; persist(); enqueue('', 'all');
    },
    loadSample: () => { db = sample(); persist(); enqueue('', 'all'); },
    wipe: () => { db = { settings: db.settings, clients: [], bookings: [] }; persist(); enqueue('', 'all'); },
  };
})();