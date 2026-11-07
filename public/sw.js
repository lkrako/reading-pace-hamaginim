// Service worker: shows the evening reading reminder (Web Push) and opens the parent link when it's tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { /* not JSON */ }
  e.waitUntil(self.registration.showNotification(d.title || 'בקצב הקריאה', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    lang: 'he',
    dir: 'rtl',
    tag: d.tag || 'reading-reminder',
    data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = wins.find((w) => w.url.split('#')[0] === url.split('#')[0]);
    if (same) { await same.focus(); return same.navigate(url).catch(() => {}); }
    return self.clients.openWindow(url);
  })());
});
