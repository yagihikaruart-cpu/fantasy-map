// Service worker: precaches the whole app so it works fully offline.
const VERSION = 'fmap-8e40e2d622';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './css/fonts.css',
  './js/app.js',
  './js/i18n.js',
  './js/migrate.js',
  './js/paper.js',
  './js/paths.js',
  './js/pdf.js',
  './js/regions.js',
  './js/render.js',
  './js/routes.js',
  './js/stamps.js',
  './js/store.js',
  './js/styles.js',
  './js/utils.js',
  './fonts/BadScript.woff2',
  './fonts/Cinzel.woff2',
  './fonts/CinzelDecorative-Bold.woff2',
  './fonts/CinzelDecorative.woff2',
  './fonts/CormorantGaramond.woff2',
  './fonts/EBGaramond-Italic.woff2',
  './fonts/EBGaramond.woff2',
  './fonts/Forum.woff2',
  './fonts/IMFellEnglishSC.woff2',
  './fonts/Kurale.woff2',
  './fonts/MarckScript.woff2',
  './fonts/Philosopher-Bold.woff2',
  './fonts/Philosopher.woff2',
  './fonts/PirataOne.woff2',
  './icons/apple-touch.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg',
  './icons/maskable-512.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Pages of the app are served cache-first from this version's cache, so HTML/JS/CSS always match.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then((cache) => cache.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => (req.mode === 'navigate' ? cache.match('./index.html') : undefined))))
  );
});
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });
