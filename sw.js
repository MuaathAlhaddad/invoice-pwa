// Offline: the whole app is stored on first visit and always served from the device.
// IMPORTANT: change VERSION whenever any file changes, otherwise phones keep the old copy.
const VERSION = 'v4';
const CACHE = `invoice-calculator-${VERSION}`;
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/arabic.js', 'js/parser.js', 'js/money.js', 'js/prices.js', 'js/store.js', 'js/share.js', 'js/calc.js', 'js/calculator.js',
  'fonts/plex-arabic-400.woff2', 'fonts/plex-arabic-700.woff2', 'fonts/plex-latin-400.woff2', 'fonts/plex-latin-700.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('invoice-calculator-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) =>
    (await c.match(e.request, { ignoreSearch: true })) ??
    (e.request.mode === 'navigate' ? await c.match('./') : undefined) ?? fetch(e.request)));
});
