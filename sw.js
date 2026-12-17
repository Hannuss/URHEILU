// Jääsyke: välimuisti, jotta sovellus aukeaa myös ilman verkkoa.
const V = 'jaasyke-v1';
const SHELL = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(V)
      .then(c => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return; // Wikipedia ym. kulkevat suoraan verkosta

  // data.json ja sivu: verkosta ensin, välimuistista jos ei verkkoa
  if (u.pathname.endsWith('data.json') || r.mode === 'navigate') {
    const key = new Request(u.origin + u.pathname);
    e.respondWith(
      fetch(r)
        .then(res => {
          if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(key, cp)); }
          return res;
        })
        .catch(() => caches.match(key).then(m => m || caches.match('./')))
    );
    return;
  }

  // muut tiedostot: välimuistista heti, päivitys taustalla
  e.respondWith(
    caches.match(r).then(m => {
      const f = fetch(r)
        .then(res => { if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(r, cp)); } return res; })
        .catch(() => m);
      return m || f;
    })
  );
});
