/* Offline-Cache für den Prompter. Bei jeder Änderung VERSION hochzählen. */
const VERSION = 'prompter-v4';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'manifest.webmanifest', 'fonts/Outfit.ttf',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/logo-ink.png'];

self.addEventListener('install', e => {
  // cache: 'reload' umgeht den HTTP-Zwischenspeicher, damit wirklich die neue Fassung geladen wird
  e.waitUntil(caches.open(VERSION)
    .then(c => Promise.all(SHELL.map(u => fetch(new Request(u, { cache: 'reload' })).then(r => { if (r.ok) return c.put(u, r); }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Texte von Claude: immer frisch aus dem Netz, offline aus dem Cache
  if (url.pathname.includes('/texte/')) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }).then(r => {
      const copy = r.clone(); caches.open(VERSION).then(c => c.put(url.pathname, copy)); return r;
    }).catch(() => caches.match(url.pathname)));
    return;
  }
  // Seite selbst: zuerst Netz (frische Fassung), offline aus dem Cache
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
      const copy = r.clone(); caches.open(VERSION).then(c => c.put('./', copy)); return r;
    }).catch(() => caches.match('./')));
    return;
  }
  // Dateien: sofort aus dem Cache, im Hintergrund aktualisieren
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => {
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
