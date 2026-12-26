/**
 * Vyrobí PNG ikony z jediného SVG. Motiv: záběr přejíždí po řadě snímků,
 * ten uprostřed je právě v obraze.
 *   npm run icons   (potřebuje Playwright s Chromiem)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const side = (id, x) => `<g clip-path="url(#${id})"><rect width="512" height="512" fill="#7C54F0"/><path d="M-60 330C60 270 160 330 256 340S430 350 580 280V512H-60Z" fill="#A58BFF"/></g><clipPath id="${id}"><rect x="${x}" y="132" width="170" height="248" rx="26"/></clipPath>`;
const svg = (radius = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><clipPath id="o"><rect width="512" height="512" rx="${radius}"/></clipPath><clipPath id="m"><rect x="152" y="84" width="208" height="344" rx="34"/></clipPath><g clip-path="url(#o)"><rect width="512" height="512" fill="#3A1D8A"/>${side('l', -34)}${side('r', 376)}<g clip-path="url(#m)"><rect width="512" height="512" fill="#FFC23D"/><circle cx="256" cy="262" r="122" fill="#FF4B2B"/><path d="M-60 352C60 290 160 330 256 356S430 380 580 300V512H-60Z" fill="#FFF3DC"/></g></g></svg>`;

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/svenk.svg', svg(116));

const b = await chromium.launch();
const p = await b.newPage();
// motiv jde do krajů a střed leží v bezpečné zóně, takže stejná kresba stačí i pro „maskable“
for (const [file, size] of [['svenk-180.png', 180], ['svenk-192.png', 192], ['svenk-512.png', 512], ['svenk-maskable-512.png', 512]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg()}`);
  await p.screenshot({ path: `public/icons/${file}` });
}
await b.close();
