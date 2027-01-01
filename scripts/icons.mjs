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

// počítadlo Carcassonne: figurka na cestě mezi loukami
const meeple = 'M12 1.6a4.1 4.1 0 0 1 3.7 5.9c3 .7 7 2.5 7 4.8 0 1.5-1.7 2-4.7 2.1.5 2.1 2.3 4.4 3.6 6.4.5.8 0 1.6-.9 1.6h-5c-.5 0-.9-.3-1.1-.8L12 18l-2.6 3.6c-.2.5-.6.8-1.1.8h-5c-.9 0-1.400-.8-.9-1.600 1.300-2 3.100-4.300 3.600-6.400-3-.1-4.700-.6-4.700-2.100 0-2.300 4-4.100 7-4.800A4.100 4.100 0 0 1 12 1.600z';
const game = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#8fc04f"/><path d="M0 300Q140 240 280 290T512 270V512H0z" fill="#7aac40"/><path d="M-20 420C120 420 150 350 280 350S420 400 540 390" fill="none" stroke="#5f8a2f" stroke-width="104"/><path d="M-20 420C120 420 150 350 280 350S420 400 540 390" fill="none" stroke="#fffaf0" stroke-width="84"/><ellipse cx="256" cy="378" rx="120" ry="20" opacity=".25"/><path d="${meeple}" transform="translate(112 90) scale(12)" fill="#d5352b" stroke="#fff" stroke-width="1" paint-order="stroke"/></svg>`;
writeFileSync('public/carcassonne/ikona.svg', game);
for (const size of [180, 192, 512]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${game}`);
  await p.screenshot({ path: `public/carcassonne/ikona-${size}.png` });
}
await b.close();
