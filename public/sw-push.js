/* Web Push notification handler imported by VitePWA Workbox service worker */
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {
    title: 'Notifikasi Absensi',
    body: 'Ada pembaruan penting pada sistem absensi.',
    url: '/',
    tag: 'open-attendance-alert',
  };
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') {
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: parsed.url || payload.url,
        tag: parsed.tag || payload.tag,
      };
    }
  } catch {
    const text = event.data.text();
    if (text) payload.body = text;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification && event.notification.data && event.notification.data.url) || '/';
  const isPortalTarget = targetUrl.startsWith('/portal');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        const isPortalClient = client.url.includes('/portal');
        if ('focus' in client && isPortalTarget === isPortalClient) {
          if ('navigate' in client) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
