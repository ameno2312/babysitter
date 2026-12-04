/* Service worker: cache the app shell so the app works offline.
   Bump CACHE when you change any file so users get the update. */
const CACHE = 'babysitter-v2';
const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js'; // keep in sync with index.html
const ASSETS = ['./', './index.html', './styles.css', './store.js', './app.js', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS).then(() => c.add(CDN).catch(() => {}))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Cache-first, fall back to network (and cache the result); offline navigations fall back to index.html
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // Only handle our own files + the pinned CDN script. Supabase API/realtime calls always go straight to the network.
  if (e.request.method !== 'GET' || (u.origin !== location.origin && e.request.url !== CDN)) return;
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok || res.type === 'opaque')
      caches.open(CACHE).then(c => c.put(e.request, res.clone()));
    return res;
  }).catch(() => caches.match('./index.html'))));
});
