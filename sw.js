// Offline + fast on weak store signal: answer from cache at once, refresh the cache in the background.
const V = 'grab-v10';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'guide.js', 'photos.js', 'icons.js', 'seed.js', 'fonts/plex.css', 'icon-180.png', 'grab.shortcut'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(n => { if (n.ok) c.put(e.request, n.clone()); return n; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || (await c.match('index.html')) || new Response('Offline', { status: 503 });
  }));
});
