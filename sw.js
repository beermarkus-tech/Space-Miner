// Ore Rush service worker: offline support.
// Bump VERSION whenever you deploy changes so old caches are cleared. Keep the number equal to BUILD in index.html.
const VERSION = 'ore-rush-dev-9';   // test version (frontier branch): own cache name, own scope (/dev/)
const NET_WAIT = 2500;   // ms to wait for the network before starting from the saved copy
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/dev-192.png',
  './icons/dev-512.png',
  './icons/dev-maskable-512.png',
  './icons/dev-apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // the test version lives in ./dev/ with its own offline helper: never cache or answer its requests here
  if (url.pathname.startsWith(new URL('./dev/', self.registration.scope).pathname)) return;

  // The game page: network first so updates arrive, cache as offline fallback.
  if (req.mode === 'navigate' || (url.origin === location.origin && url.pathname.endsWith('.html'))) {
    // Network first, but never wait more than NET_WAIT ms when a saved copy exists: on a weak signal the request can hang
    // for a long time without failing. A newer page that arrives later is still saved for next time.
    const net = fetch(req.url, { cache: 'no-cache' })
      .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('./index.html', copy)); } return res; });
    event.waitUntil(net.catch(() => {}));
    event.respondWith((async () => {
      const saved = (await caches.match('./index.html')) || (await caches.match('./'));
      if (!saved) return net;
      const slow = new Promise((resolve) => setTimeout(() => resolve(saved), NET_WAIT));
      try { return await Promise.race([net, slow]); } catch (e) { return saved; }
    })());
    return;
  }

  // Everything else (icons, Google Fonts): cache first, then network.
  const cacheable = url.origin === location.origin || url.hostname.endsWith('googleapis.com') || url.hostname.endsWith('gstatic.com');
  if (!cacheable) return;
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }))
  );
});
