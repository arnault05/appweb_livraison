// Nouvel admin : notifications de panne. Rien n'est gardé en mémoire ici.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = { title: 'Sushi Drive', body: 'Ouvre l\'admin' };
  try { d = Object.assign(d, e.data.json()); } catch (err) { /* message texte */ }
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'admin', renotify: true }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {   // seulement une fenêtre de l'admin, jamais celle de l'app
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus();
    return self.clients.openWindow(self.registration.scope);
  })());
});
