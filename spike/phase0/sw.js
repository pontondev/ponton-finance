// Spike service worker: network-first for same-origin GETs, cache fallback for offline.
// Never touches cross-origin requests (Google auth and Drive).
const CACHE = 'ponton-spike-v1';
const SHELL = [
  './', './index.html', './app.js', './styles.css', './manifest.webmanifest',
  './lib/oauth.js', './lib/pkce.js', './lib/drive.js', './lib/log.js',
  './icons/apple-touch-icon.png', './icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && !url.search) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req, { ignoreSearch: req.mode === 'navigate' })) ?? caches.match('./index.html')),
  );
});
