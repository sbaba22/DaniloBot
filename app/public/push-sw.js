/* Notifiche push: caricato dal service worker dell'app (vedi vite.config.ts). */
self.addEventListener('push', (event) => {
  let m = {};
  try {
    m = event.data.json();
  } catch {
    /* messaggio vuoto: si mostra comunque qualcosa, altrimenti il telefono blocca le notifiche */
  }
  event.waitUntil(
    self.registration.showNotification(m.title || 'DaniloBot', {
      body: m.body || '',
      icon: '/icon-192.png',
      tag: m.tag || 'danilobot',
      renotify: true,
      data: { url: m.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (open) {
        try {
          await open.focus();
          if (await open.navigate(url)) return;
        } catch {
          /* finestra non controllabile: se ne apre una nuova */
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
