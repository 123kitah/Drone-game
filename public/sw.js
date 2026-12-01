// Service worker: makes the game work offline and installable.
// Strategy: stale-while-revalidate. The cached copy is served instantly, and a
// fresh copy is fetched in the background for the next visit.
// CI replaces __BUILD__ with the commit id so every deploy gets a new cache.

const CACHE = 'dronedash-__BUILD__';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'icons/favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'js/audio.js',
  'js/config.js',
  'js/dom.js',
  'js/economy.js',
  'js/flight.js',
  'js/input.js',
  'js/main.js',
  'js/math.js',
  'js/orders.js',
  'js/physics.js',
  'js/progress.js',
  'js/render.js',
  'js/rng.js',
  'js/store.js',
  'js/tutorial.js',
  'js/ui.js',
  'js/world.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const network = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached);
      return cached ?? network;
    }),
  );
});
