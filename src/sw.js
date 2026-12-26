/* Service worker: celá appka se uloží při první návštěvě a pak běží bez sítě. */
const CACHE = 'leporelo-' + '__VERSION__';
const FILES = ['__FILES__'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(FILES.map(async (f) => {
        // mimo HTTP mezipaměť, jinak by se mohl uložit starý index.html
        const r = await fetch(new Request(f, { cache: 'reload' }));
        if (!r.ok) throw new Error(`${f}: ${r.status}`);
        await c.put(f, r);
      })),
    ),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('leporelo-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => { if (e.data === 'aktualizovat') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(request.mode === 'navigate' ? 'index.html' : request, { ignoreSearch: true, ignoreVary: true });
    return hit ?? fetch(request);
  })());
});
