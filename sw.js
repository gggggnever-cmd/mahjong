// Offline support: network-first (so updates land immediately), cache fallback.
// Every file the game needs is pre-cached on install, so a Home Screen copy on iPhone/iPad
// plays offline even if some file was never fetched yet. tests/sw-precache.test.js keeps
// this list in step with the files on disk.
const CACHE = 'mahjong-v3';
const PRECACHE = [
  './', './index.html', './manifest.webmanifest', './icon.svg',
  './apple-touch-icon-180.png', './pwa-512.png', './pwa-maskable-512.png',
  './css/mahjong.css',
  './src/core/ai.js', './src/core/hand.js', './src/core/hk.js', './src/core/match.js', './src/core/rng.js',
  './src/core/round.js', './src/core/rules.js', './src/core/scoring.js', './src/core/tiles.js',
  './src/ui/audio.js', './src/ui/main.js', './src/ui/storage.js', './src/ui/tiles.js',
  './src/ui/version.js',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  // One missing file must not stop the rest from caching.
  e.waitUntil(caches.open(CACHE).then((c) =>
    Promise.allSettled(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' }))))));
});

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw new Error('offline and not cached');
    }
  })());
});
