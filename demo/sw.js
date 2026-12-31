const cache_name = 'drag-race-v18';
const precache = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './chat.js',
  './meatball.js',
  './onboarding.js',
  './outlook.js',
  './outlook.css',
  './team_picker.js',
  './team_picker.css',
  './season_setup.js',
  './season_setup.css',
  './sample.js',
  './profile.js',
  './profile.css',
  './data.js',
  './config.js',
  './supabase-client.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(cache_name)
      .then(c => Promise.all(precache.map(u => c.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== cache_name).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.endsWith('/projections.json')) {
    e.respondWith(
      fetch(e.request, { cache: 'no-store' }).catch(() => new Response('', { status: 404 }))
    );
    return;
  }

  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(cache_name).then(c => c.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then(hit => hit || caches.match('./index.html')))
  );
});
