/* Study alerts (30 Dec 2026): shows the messages that the hub's server sends, and opens the hub when one is tapped.
   It is registered only on a parent's phone, by the Turn on button (hub/src/34-alerts.js). It has no fetch handler on
   purpose: it takes no part in loading the page, so it can never keep an old page alive. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  e.waitUntil(self.registration.showNotification(String(d.title || 'Learning Hub'), { body: String(d.body || ''), icon: 'icon-192.png', badge: 'icon-192.png' }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (all) {
    for (var i = 0; i < all.length; i++) if (all[i].url.indexOf(self.registration.scope) === 0 && 'focus' in all[i]) return all[i].focus();
    return self.clients.openWindow(self.registration.scope);
  }));
});
