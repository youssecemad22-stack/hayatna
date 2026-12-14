const V = 'hayatna-v8';
const C = V;
const SHELL = ['./', './index.html?v=8', './manifest.webmanifest?v=8'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k.indexOf('hayatna') === 0 && k !== C).map(k => caches.delete(k)));
    await self.clients.claim();
    const cs = await self.clients.matchAll({ type: 'window' });
    cs.forEach(c => { try { c.navigate(c.url).catch(() => {}); } catch (err) {} });
  })());
});

self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  const nav = req.mode === 'navigate';
  e.respondWith((async () => {
    try {
      const net = nav ? new Request(req.url, { cache: 'no-store', credentials: 'same-origin' }) : req;
      const res = await fetch(net);
      if (res && res.ok) { const c = await caches.open(C); c.put(req, res.clone()).catch(() => {}); }
      return res;
    } catch (err) {
      const hit = await caches.match(req);
      if (hit) return hit;
      if (nav) return (await caches.match('./index.html?v=8')) || (await caches.match('./index.html')) || (await caches.match('./'));
      return Response.error();
    }
  })());
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'حياتنا';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || '', dir: 'rtl', lang: 'ar', tag: d.tag || 'hayatna',
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
    data: { url: d.url || './' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if (c.url.indexOf(location.origin) === 0) { return c.focus(); } }
    return self.clients.openWindow('./');
  }));
});
