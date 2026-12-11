/* RIGR service worker: fast repeat loads, offline shell, and phone notifications. Never caches data, documents or API calls. */
const CACHE = 'rigr-shell-v2';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png']).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });

self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;         // Supabase and other hosts are never cached
  if (url.pathname.startsWith('/api/')) return;                                     // server functions are never cached
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) { // hashed files: cache first
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      const type = res.headers.get('content-type') || '';
      if (res.ok && !type.includes('text/html')) {
        try { await cache.put(req, res.clone()); } catch { /* Serve the response even if caching fails. */ }
      }
      return res;
    })());
    return;
  }
  if (req.mode === 'navigate') {                                                    // pages: network first, offline falls back to the shell
    e.respondWith(fetch(req).catch(() => caches.match('/')));
  }
});

self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* ignore */ }
  const urgent = d.urgent === true || d.kind === 'breakdown';
  e.waitUntil(self.registration.showNotification(d.title || 'RIGR', { body: d.body || 'You have a new update.', icon: '/icons/icon-192.png', badge: '/icons/favicon-32x32.png', data: { url: d.url || '/app/me' }, requireInteraction: false, tag: urgent ? 'rigr-urgent' : undefined }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const rawUrl = e.notification.data?.url;
  let url = new URL('/app/me', self.location.origin);
  try {
    const target = new URL(rawUrl, self.location.origin);
    if (target.origin === self.location.origin && target.pathname.startsWith('/app/')) url = target;
  } catch { /* Use the inbox. */ }
  e.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window' });
    const client = clients.find((item) => new URL(item.url).origin === url.origin);
    if (client) {
      try {
        const target = await client.navigate(url.href);
        if (target) return await target.focus();
      } catch { /* Open a new window if the existing one cannot be used. */ }
    }
    return self.clients.openWindow(url.href);
  })());
});
