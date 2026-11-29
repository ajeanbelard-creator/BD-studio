// Service worker : l'appli reste utilisable sans connexion.
// Réseau d'abord (pour toujours avoir la dernière version), cache en secours.
const CACHE = 'bd-studio-v1';
const SHELL = [
  './', './index.html', './css/app.css', './manifest.webmanifest', './icons/icon.svg',
  './js/main.js', './js/util.js', './js/db.js', './js/model.js', './js/store.js', './js/render.js', './js/imaging.js',
  './js/history.js', './js/editor.js', './js/panels.js', './js/library.js', './js/reader.js', './js/home.js',
  './js/exporter.js', './js/zip.js', './js/pdf.js',
  './fonts/ComicRelief-Regular.ttf', './fonts/ComicRelief-Bold.ttf', './fonts/Anton-Regular.ttf', './fonts/ArchivoBlack-Regular.ttf',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') return caches.match('./index.html');
      throw new Error('Hors ligne');
    }
  })());
});
