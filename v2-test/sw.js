// Sushi Drive : service worker pour les notifications « nouvelle tournée »
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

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
    for (const c of all) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow(new URL(e.notification.data.url || './', self.registration.scope).href);
  })());
});
