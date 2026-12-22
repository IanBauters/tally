// Keeps a copy of the site's own files, so the app opens without a connection. Figures are never stored here.
const CACHE = 'tally-1.1.1';
const FILES = ['/', '/app.css', '/app.js', '/i18n.js', '/manifest.webmanifest', '/fonts/familjen.woff2', '/icons/icon.svg', '/icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // The NAS can be out of reach without refusing the connection, so stop waiting after 3 seconds.
  e.respondWith((async () => {
    const c = await caches.open(CACHE), hit = await c.match(u.pathname);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(u.pathname, r.clone()); return r; });
    if (!hit) return net;
    net.catch(() => {});
    return Promise.race([net.catch(() => hit), new Promise(r => setTimeout(() => r(hit), 3000))]);
  })());
});
