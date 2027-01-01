/* Service worker: celá appka se uloží při první návštěvě a pak běží bez sítě. */
const CACHE = 'leporelo-' + '__VERSION__';
const FILES = ['__FILES__'];
const KNOWN = new Set(FILES.map((f) => new URL(f, self.registration.scope).pathname));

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
  const url = new URL(request.url);
  // jen vlastní soubory appky; blob: adresy fotek mají stejný původ, ale sem nepatří
  if (request.method !== 'GET' || !url.protocol.startsWith('http') || url.origin !== location.origin) return;
  // počítadlo Carcassonne je samostatná appka s vlastním sw.js
  if (url.pathname.startsWith(new URL('carcassonne/', self.registration.scope).pathname)) return;
  if (request.mode !== 'navigate' && !KNOWN.has(url.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(request.mode === 'navigate' ? 'index.html' : request, { ignoreSearch: true, ignoreVary: true });
    return hit ?? fetch(request);
  })());
});
