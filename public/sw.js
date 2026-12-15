// Service worker for AttendEase (web/PWA only — never registered inside the native app)
// Strategy: app shell + static assets = stale-while-revalidate (instant load, silent refresh).
// Firebase/Google API traffic is NEVER touched (Firestore has its own offline cache).
const CACHE_NAME = 'attendease-v2';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.jpg', './icon-512.jpg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((c) => c.addAll(SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // leave Firebase/Google alone
  if (url.pathname.endsWith('.zip') || url.pathname.endsWith('.apk')) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) return cached;                              // instant, refresh in background
      const res = await network;
      return res || (await cache.match('./index.html')) || Response.error();
    })
  );
});
