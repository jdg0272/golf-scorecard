// Keeps the app itself available with no signal. Map requests always go to the network.
const CACHE = 'golf-scorecard-8';
const FILES = ['./', 'index.html', 'style.css', 'splash.css', 'splash.js', 'app.js', 'core.js', 'card.js', 'store.js', 'api.js', 'caddie.js', 'ground.js', 'sync.js', 'icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', e =>
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));

self.addEventListener('activate', e =>
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('golf-scorecard-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Network first so updates arrive; saved copy when there is no signal.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
    }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
