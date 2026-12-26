/** Kept for the offline page: what it needs to look right without a connection. */
const PRECACHE = ["/offline", "/tailwind.css", "/vendor/basecoat/1.0.2/basecoat.cdn.min.css", "/fonts/passion-one-700.woff2", "/icon.svg"];

/**
 * Served as /sw.js with the commit inside, so every deploy installs a new worker and drops the old cache.
 * Only static files are ever stored: pages (account and admin included), /api/* and /images/* never are.
 */
export function serviceWorkerSource(build: string): string {
  return `const CACHE = ${JSON.stringify(`tambalban-${build}`)};
const PRECACHE = ${JSON.stringify(PRECACHE)};
const STATIC = /^\\/(tailwind\\.css|ui\\.js|manifest\\.webmanifest|icon[\\w-]*\\.(svg|png)|apple-touch-icon\\.png|google-play-badge-id\\.png|play-qr\\.svg|fonts\\/|vendor\\/)/;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('tambalban-') && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/offline')));
    return;
  }
  if (!STATIC.test(url.pathname)) return;
  // Network first, so a deploy is never hidden behind an old file; the copy is only for offline.
  event.respondWith(fetch(request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
    }
    return response;
  }).catch(() => caches.match(request)));
});
`;
}
