/* The game's service worker, generated at build time (see vite.config.ts). */
const VERSION = '__VERSION__';
const CACHE = `pocketswing-${VERSION}`;
const PRECACHE = __PRECACHE__;
// Recordings are fetched when the story needs them, not up front. Each names its own version
// (?v=…), so they are kept apart from the app's files and survive its updates.
const VOICES = 'pocketswing-voices';

// Files whose address says which version they are (a hash in the name or behind it) are the same whoever
// has them, so the browser's own copy will do, and the page has just fetched most of them. The others go
// past the HTTP cache, or the precache could mix files from two deployments.
const versioned = (url) => url.startsWith('assets/') || url.includes('?v=');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: versioned(url) ? 'default' : 'reload' })))),
  );
  // No skipWaiting() here: taking over open tabs would delete the cache their lazy chunks
  // come from. The page asks us to activate (see the 'message' handler) when the user agrees.
});

self.addEventListener('message', (event) => {
  const { type, files } = event.data || {};
  if (type === 'SKIP_WAITING') self.skipWaiting();
  // Pages come over the network first, so the first visit after a release is the new version before we are even here. Such a
  // page has nothing to be offered (src/ui/pwa.ts asks before it does), and as long as no other one is open, nobody is left
  // who needs the old files: then we take over without a word.
  if (type === 'WHOSE_PAGE') {
    const mine = new Set(PRECACHE.map((file) => new URL(file, self.location.href).href));
    const ours = files.length > 0 && files.every((file) => mine.has(file));
    event.ports[0].postMessage(ours);
    if (ours) {
      event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => (pages.length === 1 ? self.skipWaiting() : undefined)),
      );
    }
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pocketswing-') && k !== CACHE && k !== VOICES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const cacheable = (response) => response && response.ok && response.type === 'basic';

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Pages: network first so updates arrive quickly, cache as offline fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (cacheable(response)) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('./', copy));
          }
          return response;
        })
        .catch(() => caches.match('./', { ignoreSearch: true })),
    );
    return;
  }

  if (url.pathname.includes('/voice/')) {
    event.respondWith(
      caches.open(VOICES).then((cache) =>
        cache.match(request).then(
          (cached) =>
            cached ||
            fetch(request).then((response) => {
              if (cacheable(response)) {
                const copy = response.clone();
                // The take this one replaces goes.
                cache.delete(request, { ignoreSearch: true }).then(() => cache.put(request, copy));
              }
              return response;
            }),
        ),
      ),
    );
    return;
  }

  // Hashed assets: cache first. An address that says which version it wants gets that one or none: a new page may be here
  // before the new worker is, and the sounds of a pack lie elsewhere in every version of it.
  event.respondWith(
    caches.match(request, { ignoreSearch: !url.searchParams.has('v') }).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (cacheable(response)) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
