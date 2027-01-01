import { createServer as http } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
/** Stejně jako GitHub Pages: statické soubory v podsložce s názvem repozitáře. */
export function pages(port = 0) {
  const s = http(async (q, r) => {
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (!path.startsWith('/leporelo/')) { r.writeHead(404).end(); return; }
    const f = normalize(path.slice(10).replace(/(^|\/)$/, '$1index.html'));
    try {
      const body = await readFile(join('dist', f));
      r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
    } catch { r.writeHead(404).end(); }
  });
  return new Promise((ok) => s.listen(port, () => ok({ url: `http://localhost:${s.address().port}/leporelo/`, stop: () => new Promise((d) => { s.closeAllConnections(); s.close(d); }) })));
}
