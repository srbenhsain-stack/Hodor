/* Hodor · حضور — service worker */
importScripts('config.js', 'js/queue.js');

var CACHE = 'hodor-v1.22.1';
var ASSETS = [
  './',
  'index.html',
  'css/styles.css',
  'js/app.js',
  'js/queue.js',
  'js/xlsx.js',
  'config.js',
  'manifest.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-48.png',
  'icons/logo.webp'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// Réseau d'abord (pour recevoir les mises à jour), cache si hors ligne.
self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // sans le cache HTTP du navigateur : une nouvelle version est reçue tout de suite
  var network = fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then(function (res) {
    if (res && res.ok) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
    }
    return res;
  });
  var fromCache = function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('index.html');
      return null;
    });
  };
  // Connexion lente : après 3 s on sert le cache (le réseau met quand même le cache à jour).
  var slow = new Promise(function (resolve) {
    setTimeout(function () { fromCache().then(function (hit) { if (hit) resolve(hit); }); }, 3000);
  });

  event.respondWith(
    Promise.race([network.catch(function () {
      return fromCache().then(function (hit) { return hit || Response.error(); });
    }), slow])
  );
  event.waitUntil(network.catch(function () {}));
});

// Synchronisation en arrière-plan (Android / Chrome / Samsung Internet)
self.addEventListener('sync', function (event) {
  if (event.tag !== 'hodor-sync') return;
  event.waitUntil(
    self.HodorQueue.flush(self.HODOR_CONFIG.API_URL).then(notifyClients, notifyClients)
  );
});

function notifyClients() {
  return self.clients.matchAll({ includeUncontrolled: true }).then(function (list) {
    list.forEach(function (c) { c.postMessage({ type: 'queue-changed' }); });
  });
}
