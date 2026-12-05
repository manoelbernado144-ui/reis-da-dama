self.addEventListener('push', (event) => {
  let payload = {
    title: 'REIS DA DAMA',
    body: 'Um amigo te chamou pra jogar!',
    url: '/',
    inviteId: '',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      const txt = event.data.text();
      if (txt) payload.body = txt;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      vibrate: [200, 100, 200],
      tag: payload.inviteId ? `invite-${payload.inviteId}` : 'reis-da-dama-invite',
      renotify: true,
      requireInteraction: true,
      data: { url: payload.url || '/', inviteId: payload.inviteId || '' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
