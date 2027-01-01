const version = 'openends-pages-v9';
const assets = [
  '/OpenEnds/',
  '/OpenEnds/examples.json',
  '/OpenEnds/style.css',
  '/OpenEnds/app.js',
  '/OpenEnds/threads.js',
  '/OpenEnds/manifest.webmanifest',
  '/OpenEnds/icon-192.png',
  '/OpenEnds/icon-512.png',
];
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll(assets))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('openends-pages-') && key !== version) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.search ||
    !assets.includes(url.pathname)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(version);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return (await cache.match(request)) || Response.error();
      }
    })(),
  );
});
