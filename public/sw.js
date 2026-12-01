// Service worker: makes the game installable and playable offline.
//
// Two rules, because the page and the files behave differently:
//  - The page (a navigation) is fetched from the network first, so players
//    always get the latest version; offline, the saved copy of "./" is used.
//  - Files (JS, CSS, icons) are served from the cache at once and refreshed in
//    the background (stale-while-revalidate).
//
// Never cache a redirected response. Hosts like Cloudflare redirect
// /index.html to /, and a browser refuses to show a saved redirect when
// opening a page, so a cached redirect breaks the installed app.
//
// CACHE_VERSION changes when these rules change; __BUILD__ is replaced with
// the commit id by `npm run build`, so every deploy gets a fresh cache and old
// caches are deleted on activation.

const CACHE_VERSION = 2;
const CACHE = `dronedash-v${CACHE_VERSION}-__BUILD__`;
const PAGE = './';
const ASSETS = [
  PAGE,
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

// Only a direct, successful, same-origin answer is worth keeping.
const cacheable = (response) => response.ok && response.type === 'basic' && !response.redirected;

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

async function openPage(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (cacheable(response)) cache.put(PAGE, response.clone());
    return response; // a redirect answer is fine here: the browser follows it
  } catch {
    return (await cache.match(PAGE)) ?? Response.error();
  }
}

async function openFile(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((response) => {
      if (cacheable(response)) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached ?? Response.error());
  return cached ?? network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(request.mode === 'navigate' ? openPage(request) : openFile(request));
});
