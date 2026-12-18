/* Offline support: caches the app's own files only. No user data passes through here.
   Change VERSION whenever you edit any app file. */
const VERSION = 'task-track-78';
const FILES = ['./', 'index.html', 'logic.js', 'crypt.js', 'app.js', 'sync.js', 'manifest.webmanifest', 'manifest-owner.webmanifest', 'manifest-worker.webmanifest', 'icon-180.png', 'icon-512.png', 'icon-owner-180.png', 'icon-owner-512.png', 'icon-worker-180.png', 'icon-worker-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  // ignoreSearch: the Home Screen links open ./?as=owner or ./?as=worker
  if (e.request.method === 'GET') e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
/* A push from the server wakes this worker even when the app is closed. iPhones require every push to show
   an alert, so it always does. The message says only that something started or ended. */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  const work = [self.registration.showNotification(d.title || 'Task Track', { body: d.body || 'Something has changed.', tag: d.tag || undefined, icon: 'icon-180.png' })];
  if (typeof d.badge === 'number' && self.navigator && 'setAppBadge' in self.navigator) work.push(d.badge > 0 ? self.navigator.setAppBadge(d.badge) : self.navigator.clearAppBadge());
  e.waitUntil(Promise.all(work.map(p => Promise.resolve(p).catch(() => {}))));
});
/* Tapping an alert brings the app to the front. */
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});
