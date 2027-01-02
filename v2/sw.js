// Sushi Drive : service worker pour les notifications « nouvelle tournée »
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Sans réseau : on ouvre la dernière version de l'app gardée en mémoire (réseau d'abord, mémoire si échec).
// Seulement les fichiers de l'app (même site) ; jamais les données des commandes.
const SHELL = 'sd-shell-v1';
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(SHELL).then(ca => ca.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./', { ignoreSearch: true }))));
});

self.addEventListener('push', e => {
  let d = { title: 'Sushi Drive', body: 'Nouvelle tournée', url: './' };
  try { d = Object.assign(d, e.data.json()); } catch (err) { /* message texte */ }
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, icon: '../icon-180.png?v=9', badge: '../icon-180.png?v=9', tag: 'tournee', renotify: true, data: { url: d.url }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus(); }   // une page de l'app, jamais l'admin ouvert à côté
    return self.clients.openWindow(new URL(e.notification.data.url || './', self.registration.scope).href);
  })());
});
