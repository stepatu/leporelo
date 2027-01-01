/* Počítadlo běží i bez sítě. Stránka se bere ze sítě, když odpoví do 3 s, jinak uložená; zbytek z paměti.
   Při změně ikon nebo písem zvyš číslo v CACHE. */
const CACHE = 'carcassonne-1';
const FILES = ['./', 'manifest.webmanifest', 'ikona.svg', 'ikona-180.png', 'ikona-192.png',
  ...['500', '700', '800'].flatMap((w) => ['', '-ext'].map((e) => `fonts/alegreya-sans-latin${e}-${w}-normal.woff2`)),
  'fonts/grenze-gotisch-latin-600-normal.woff2'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('carcassonne-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (request.mode !== 'navigate') return (await c.match(request, { ignoreVary: true })) ?? fetch(request);
    const saved = await c.match('./');
    try {
      const r = await fetch(request, saved ? { signal: AbortSignal.timeout(3000) } : {});
      if (r.ok) { await c.put('./', r.clone()); return r; }
      return saved ?? r;
    } catch (x) {
      if (saved) return saved;
      throw x;
    }
  })());
});
