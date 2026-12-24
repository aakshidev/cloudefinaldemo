// Cloude service worker (for the Cloude web app on its own website).
// Receives weather alerts, and opens the right page when you tap one.
const API = 'https://www.cloude.solutions';   // the alerts server
const ICON = '/icon-192.png';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Always fetch fresh pages; fall back to a saved copy only when offline.
const CACHE = 'cloude-app-v4';
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { if (r && r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)).catch(() => {}); } return r; })
      .catch(() => caches.match(e.request))
  );
});

// Alerts sent by the server point at the old alert pages. Map them to pages inside this app.
function appUrl(link) {
  if (!link) return '/';
  if (link.indexOf('/trips.html') === 0) return '/?alerts=trips';
  if (link.indexOf('/history.html') === 0) return '/?alerts=history';
  if (link.indexOf('listen=1') >= 0) return '/?listen=1';
  return '/';
}

// Work out how serious an alert is, so it can look and feel different (colour, icon, vibration).
function levelOf(d) {
  if (d.level) return d.level;
  const t = (d.title || '') + ' ' + (d.body || '');
  if (d.type === 'nws' || d.emergency || /thunder|heavy rain|storm|extreme|warning|flood|fire|hail|dense fog/i.test(t)) return 'warn';
  if (/all set|looks good|have a (safe|smooth)/i.test(t) || d.type === 'brief' || d.type === 'trial') return 'ok';
  return 'watch';
}
const EMOJI = [[/thunder|storm/i, '\u26C8\uFE0F'], [/rain/i, '\uD83C\uDF27\uFE0F'], [/fog/i, '\uD83C\uDF2B\uFE0F'], [/wind|gust/i, '\uD83D\uDCA8'], [/heat|hot/i, '\uD83D\uDD25'], [/cold/i, '\uD83E\uDD76'], [/smoke|air|aqi/i, '\uD83D\uDE37'], [/via |route/i, '\uD83E\uDDED']];
const VIBE = { ok: [80], watch: [120, 80, 120], warn: [300, 120, 300, 120, 500] };

self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : {};
  const type = d.type || 'alert';
  const lv = levelOf(d);
  const text = (d.title || '') + ' ' + (d.body || '');
  let em = ''; for (const [re, x] of EMOJI) if (re.test(text)) { em = x + ' '; break; }
  const actions = type === 'trips'
    ? [{ action: 'open', title: 'View' }, { action: 'skip', title: 'Not now' }]
    : type === 'brief'
      ? [{ action: 'open', title: 'View' }, { action: 'listen', title: '\uD83D\uDD0A Listen' }]
      : [{ action: 'open', title: 'View' }];
  e.waitUntil(
    self.registration.showNotification(em + (d.title || 'Cloude'), {
      body: d.body || '',
      icon: '/icon-' + lv + '.png',                      // green = all good, amber = heads-up, red = act now
      badge: ICON,
      vibrate: VIBE[lv],
      tag: type,
      renotify: true,
      requireInteraction: lv === 'warn' || !!d.emergency, // serious alerts stay until you look at them
      timestamp: Date.now(),
      data: { uid: d.uid, type, url: d.url || null },
      actions
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  const n = e.notification;
  const { uid, url: link } = n.data || {};
  n.close();

  if (e.action === 'skip') {                             // "Not now" on the trips reminder: stop the reminders
    e.waitUntil(
      fetch(API + '/api/me', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid, action: 'skip' })
      }).then((r) => { if (!r.ok) throw new Error('skip failed'); })
        .then(() => self.registration.showNotification('Okay', { body: 'No more trip reminders. You can add trips any time in Cloude.', icon: ICON, tag: 'cloude-ok', silent: true }))
        .then(() => new Promise((r) => setTimeout(r, 2500)))
        .then(() => self.registration.getNotifications({ tag: 'cloude-ok' }))
        .then((list) => list.forEach((x) => x.close()))
        .catch(() => {})
    );
    return;
  }

  const url = appUrl(e.action === 'listen' ? '/?listen=1' : link);
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) { if ('focus' in w) { w.navigate(url); return w.focus(); } }
      return self.clients.openWindow(url);
    })
  );
});
