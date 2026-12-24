// Tchova service worker: shows push notifications and opens the right chat.
// It does not cache anything, so the app is always the latest version.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/';

  event.waitUntil((async () => {
    // Already looking at this chat: the message is on screen, no need to buzz.
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.some((w) => w.focused && w.visibilityState === 'visible' && new URL(w.url).pathname === url)) return;

    await self.registration.showNotification(data.title || 'Tchova', {
      body: data.body || 'New message',
      tag: data.tag || undefined, // one notification per chat, replaced by newer ones
      renotify: !!data.tag,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
    if (open) {
      await open.focus();
      open.postMessage({ type: 'open', url }); // the app navigates without reloading
      return;
    }
    await self.clients.openWindow(url);
  })());
});
