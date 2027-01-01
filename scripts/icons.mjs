/**
 * Vyrobí PNG ikony z jediného SVG. Motiv: řada snímků,
 * ten uprostřed je právě v záběru a sousední vykukují po stranách.
 *   npm run icons   (potřebuje Playwright s Chromiem)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const svg = (radius = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="#201D28"/><g fill="#F2C6B3"><rect x="84" y="158" width="50" height="196" rx="21"/><rect x="378" y="158" width="50" height="196" rx="21"/></g><rect x="168" y="110" width="176" height="292" rx="32" fill="#C9BAEC"/></svg>`;

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/svenk.svg', svg(116));

const b = await chromium.launch();
const p = await b.newPage();
// celý motiv leží v bezpečné zóně, takže stejná kresba stačí i pro „maskable“
for (const [file, size] of [['svenk-180.png', 180], ['svenk-192.png', 192], ['svenk-512.png', 512], ['svenk-maskable-512.png', 512]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg()}`);
  await p.screenshot({ path: `public/icons/${file}` });
}
await b.close();
