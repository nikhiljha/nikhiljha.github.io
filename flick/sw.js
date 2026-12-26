const CACHE_NAME = 'flick-kana-v3';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './kana.js',
  './stats.js',
  './app.js',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

function normalizedKey(request) {
  const url = new URL(typeof request === 'string' ? request : request.url, self.location.href);
  return `${url.origin}${url.pathname}`;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const cacheKey = normalizedKey(event.request);

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(cacheKey);
      if (cached) {
        if (self.navigator.onLine !== false) {
          event.waitUntil(
            fetch(cacheKey, { cache: 'no-cache' })
              .then((res) => {
                if (res && res.ok && res.type === 'basic') {
                  return cache.put(cacheKey, res.clone());
                }
              })
              .catch(() => {})
          );
        }
        return cached;
      }

      try {
        const res = await fetch(event.request);
        if (res && res.ok && res.type === 'basic') {
          await cache.put(cacheKey, res.clone());
        }
        return res;
      } catch {
        const fallback = await cache.match(normalizedKey('./index.html'));
        return fallback || new Response('Offline', { status: 503, statusText: 'Offline' });
      }
    })
  );
});
