/* Service worker v3
   - NETWORK-FIRST for our own files (index/app/store/request/css): every device always gets the newest
     code when online, and falls back to the cached copy when offline (offline support kept).
   - Pinned Supabase CDN script is cache-first (it never changes).
   - Supabase API / realtime / maps calls are never touched.
   Bump VERSION only if you change the ASSETS list; normal code updates need no bump. */
const VERSION = '2026-12-06.1';
const CACHE = 'babysitter-' + VERSION;
const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js'; // keep in sync with index.html
const ASSETS = ['./', './index.html', './styles.css', './store.js', './app.js', './request.html', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // add one by one so a single missing file can never break the whole install
    await Promise.all(ASSETS.map(a => c.add(new Request(a, { cache: 'reload' })).catch(() => { })));
    await c.add(CDN).catch(() => { });
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('babysitter-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);          // slow mobile data -> fall back to cache after 5s
    const res = await fetch(req, { cache: 'no-cache', signal: ctrl.signal });
    clearTimeout(timer);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (_) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') { const idx = await cache.match('./index.html'); if (idx) return idx; }
    return Response.error();
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (req.url === CDN) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { caches.open(CACHE).then(c => c.put(req, res.clone())); return res; })));
    return;
  }
  if (u.origin !== location.origin) return;                      // Supabase, Nominatim, OSRM, Google... go straight to the network
  e.respondWith(networkFirst(req));
});