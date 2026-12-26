/**
 * Vyrobí PNG ikony z jediného SVG. Motiv: čtyři složené listy a krajina,
 * která přes sklady pokračuje bez přerušení.
 *   npm run icons   (potřebuje Playwright s Chromiem)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const S = 512;
/** Pás běží od kraje ke kraji ikony, sklady leží mimo střed slunce. */
function art(scale) {
  const folds = [-60, 150, 362, 574], ph = 330 * scale, sk = 40 * scale, y0 = (S - ph - sk) / 2;
  let defs = '', out = '';
  for (let i = 0; i < 3; i++) {
    const x = folds[i], w = folds[i + 1] - x, odd = i % 2, k = ((odd ? -1 : 1) * sk) / w;
    defs += `<clipPath id="p${i}"><rect x="${x}" width="${w + 0.6}" height="${ph}"/></clipPath>`;
    out += `<g transform="matrix(1 ${k} 0 1 0 ${y0 + (odd ? sk : 0) - k * x})"><g clip-path="url(#p${i})">
      <rect x="-60" width="640" height="${ph}" fill="#F7C6BD"/>
      <circle cx="${212}" cy="${ph * 0.46}" r="${ph * 0.3}" fill="#E5412B"/>
      <path d="M-60 ${ph * 0.74}C70 ${ph * 0.5} 190 ${ph * 0.56} 300 ${ph * 0.7}S470 ${ph * 0.76} 580 ${ph * 0.5}V${ph}H-60Z" fill="#F0B429"/>
      <path d="M-60 ${ph * 0.9}C90 ${ph * 0.74} 260 ${ph * 0.98} 580 ${ph * 0.76}V${ph}H-60Z" fill="#FAFBFA"/>
      ${!odd ? `<rect x="${x}" width="${w + 0.6}" height="${ph}" fill="#0F3B45" opacity=".17"/>` : ''}
    </g></g>`;
  }
  return `<defs><clipPath id="all"><rect width="${S}" height="${S}" rx="RADIUS"/></clipPath>${defs}</defs><g clip-path="url(#all)">${out}</g>`;
}
const svg = (scale, radius = 0) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}"><rect width="${S}" height="${S}" rx="${radius}" fill="#0F3B45"/>${art(scale).replace('RADIUS', radius)}</svg>`;

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon.svg', svg(1, 96));

const b = await chromium.launch();
const p = await b.newPage();
for (const [file, size, scale] of [
  ['apple-touch-icon.png', 180, 1], // iOS si rohy zaoblí samo
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.86], // obsah v bezpečné zóně
]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(scale)}`);
  await p.screenshot({ path: `public/icons/${file}` });
}
await b.close();
