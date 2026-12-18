// Работа без интернета: все файлы приложения лежат в памяти телефона и открываются оттуда.
// Версию и список файлов подставляет tools/app-version.js - при публикации и в локальном сервере.
// Новая версия приложения скачивается в фоне и включается при следующем открытии.
const VERSION = 'dev';
const FILES = [];
const CACHE = `eda-${VERSION}`;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('eda-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE)
      .then(cache => cache.match(req, { ignoreSearch: true }))
      .then(hit => hit || fetch(req))
      .catch(async () => (req.mode === 'navigate' ? caches.match('./') : Response.error()))
  );
});
