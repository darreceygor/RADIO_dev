const CACHE = 'radio-panel-v2';
const ASSETS = [
  './',
  './index.html',
  './panel.css',
  './panel.js',
  './manifest.json',
  './satellite.min.js',
  './default-layout.json',
  './icon-192.png',
  './icon-512.png',
  '../shared/data.js',
  '../shared/layout.js',
  '../shared/render.js',
  '../shared/widgets.js',
  '../shared/widgets.css'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const API_HOSTS = [
  'api.open-meteo.com',
  'services.swpc.noaa.gov',
  'celestrak.org'
];

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  if (API_HOSTS.indexOf(url.hostname) !== -1) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  if (url.origin !== location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
