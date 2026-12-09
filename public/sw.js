/* RIGR service worker: fast repeat loads, offline shell, and phone notifications. Never caches data, documents or API calls. */
const CACHE = 'rigr-shell-v1';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png']).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });

self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;         // Supabase and other hosts are never cached
  if (url.pathname.startsWith('/api/')) return;                                     // server functions are never cached
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) { // hashed files: cache first
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
    return;
  }
  if (req.mode === 'navigate') {                                                    // pages: network first, offline falls back to the shell
    e.respondWith(fetch(req).catch(() => caches.match('/')));
  }
});

self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* ignore */ }
  const urgent = d.urgent === true || d.kind === 'breakdown';
  e.waitUntil(self.registration.showNotification(d.title || 'RIGR', { body: d.body || 'You have a new update.', icon: '/icons/icon-192.png', badge: '/icons/favicon-32x32.png', data: { url: d.url || '/app/me', urgent }, requireInteraction: urgent, tag: urgent ? 'rigr-urgent' : undefined }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const rawUrl = e.notification.data?.url;
  const url = typeof rawUrl === 'string' && rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/app/me';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => { const c = cs.find((x) => x.url.includes(self.location.origin)); if (c) { c.navigate(url); return c.focus(); } return self.clients.openWindow(url); }));
});
