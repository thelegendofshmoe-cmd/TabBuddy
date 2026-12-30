// Tab Buddy service worker: lets Chrome install the app and keeps it working with no signal.
// Network first, so an online phone always gets the newest version; the cache is only a fallback.
// The tower's song list and song files (api/...) are never cached, so everyone always sees the real library.
const CACHE = 'tabbuddy-v1';
const SHELL = ['./', 'index.html', 'app.js', 'tabcore.js', 'songs.js', 'manifest.webmanifest', 'icons/icon-192.png', 'soundfont/sonivox.sf3'];
const ENGINE = 'https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.9.0/';

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null)))));
});

// Only clears Tab Buddy's own old copies. Other apps at this same github.io address keep theirs here too.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('tabbuddy-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (same && /\/api\//.test(url.pathname)) return;
  if (!same && !req.url.startsWith(ENGINE)) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(hit =>
      hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
