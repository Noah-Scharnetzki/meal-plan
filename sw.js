/* Service worker: makes the app installable and usable offline.

   It caches the app's own files (the "shell") so the whole thing opens with no
   network — you can plan meals on the train. It deliberately never touches
   Supabase: those are cross-origin and non-GET, both of which are passed
   straight through to the network so live sync is never served from a stale
   cache.

   Bump CACHE when you change the app's files, so phones pick up the new version
   instead of the cached old one. */
var CACHE = 'mealplan-v3';

var ASSETS = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/config.js', './js/store.js', './js/util.js', './js/seed.js', './js/logic.js',
  './js/merge.js', './js/filesync.js', './js/cloudsync.js', './js/import.js',
  './js/ui-modal.js', './js/ui-plan.js', './js/ui-shop.js', './js/ui-recipes.js', './js/app.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;                      // never intercept Supabase writes
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;       // let Supabase and any CDN hit the network

  // config.js is the file you hand-edit with your Supabase keys, so it must be
  // network-first — otherwise an edit is invisible until the cache is cleared.
  // It still falls back to cache when offline.
  if (url.pathname.endsWith('/js/config.js')) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () { return caches.match(req); })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        if (req.mode === 'navigate') return caches.match('./index.html');
      });
    })
  );
});
