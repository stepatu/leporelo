/**
 * Kde ovládání Instagramu zakrývá obraz 9:16. Zjednodušená kresba, ne kopie rozhraní;
 * slouží jen k tomu, aby pod tlačítky neskončil text. Souřadnice jsou v plátně 1080 × 1920.
 */
import type { Box } from './geometry';

export type Chrome = 'story' | 'reel';
type Ctx = CanvasRenderingContext2D;

/** Pás, který má zůstat bez textu: podíl výšky nahoře a dole, podíl šířky po stranách. */
const SAFE: Record<Chrome, { t: number; b: number; s: number }> = {
  story: { t: 0.14, b: 0.2, s: 0.06 },
  reel: { t: 0.14, b: 0.35, s: 0.06 },
};
export const safeBox = (k: Chrome, W = 1080, H = 1920): Box =>
  ({ l: W * SAFE[k].s, r: W * (1 - SAFE[k].s), t: H * SAFE[k].t, b: H * (1 - SAFE[k].b) });
export const outside = (b: Box, k: Chrome): boolean => { const s = safeBox(k); return b.t < s.t || b.b > s.b || b.l < s.l - 1 || b.r > s.r + 1; };

export function drawChrome(ctx: Ctx, kind: Chrome, at: number, count: number): void {
  const W = 1080, H = 1920, s = safeBox(kind);
  ctx.save();
  // tlumené pásy a hranice bezpečné plochy
  ctx.fillStyle = 'rgba(12,6,30,.34)';
  ctx.fillRect(0, 0, W, s.t);
  ctx.fillRect(0, s.b, W, H - s.b);
  ctx.strokeStyle = 'rgba(255,255,255,.75)';
  ctx.lineWidth = 3;
  ctx.setLineDash([16, 14]);
  ctx.strokeRect(s.l, s.t, s.r - s.l, s.b - s.t);
  ctx.setLineDash([]);

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.textBaseline = 'middle';
  const text = (t: string, x: number, y: number, px: number, w = 600, a: CanvasTextAlign = 'left') => {
    ctx.font = `${w} ${px}px "Svenk Grotesk", system-ui, sans-serif`;
    ctx.textAlign = a;
    ctx.fillText(t, x, y);
  };
  const path = (d: string, x: number, y: number, k = 1, fill = false) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.lineWidth = 6 / k;
    const p = new Path2D(d);
    if (fill) ctx.fill(p); else ctx.stroke(p);
    ctx.restore();
  };
  const face = (x: number, y: number, r: number) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.save(); ctx.fillStyle = '#8D82AB';
    ctx.beginPath(); ctx.arc(x, y - r * 0.18, r * 0.34, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y + r * 0.72, r * 0.56, Math.PI, 0); ctx.fill();
    ctx.restore();
  };
  const HEART = 'M0 26C-34 2-34-26-14-26C-6-26 0-20 0-14C0-20 6-26 14-26C34-26 34 2 0 26Z', PLANE = 'M-28-22 30-6-6 28-8 4ZM-8 4 30-6';

  if (kind === 'story') {
    const n = Math.max(1, count), gap = 10, w = (W - 48 - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = i <= at ? 1 : 0.4;
      ctx.beginPath(); ctx.roundRect(24 + i * (w + gap), 34, w, 6, 3); ctx.fill();
    }
    ctx.globalAlpha = 1;
    face(82, 112, 40);
    text('tvoje_jmeno', 142, 112, 36);
    ctx.globalAlpha = 0.75;
    text('2 h', 366, 112, 36, 500);
    ctx.globalAlpha = 1;
    for (const dx of [0, 16, 32]) { ctx.beginPath(); ctx.arc(904 + dx, 112, 5, 0, 7); ctx.fill(); }
    path('M-20-20 20 20M20-20-20 20', 1010, 112);
    ctx.beginPath(); ctx.roundRect(36, 1770, 780, 104, 52); ctx.stroke();
    text('Odeslat zprávu', 84, 1823, 36, 500);
    path(HEART, 890, 1822);
    path(PLANE, 1000, 1820);
  } else {
    text('Reels', 48, 132, 50, 700);
    path('M-32-18H-14L-6-28H14L20-18H32V24H-32ZM0-8A12 12 0 1 1-.1-8Z', 1000, 132);
    const x = 998;
    path(HEART, x, 1150, 1.15); text('1 204', x, 1204, 28, 600, 'center');
    path('M26 24 20 8A30 28 0 1 0 6 22Z', x, 1300, 1.1); text('86', x, 1354, 28, 600, 'center');
    path(PLANE, x, 1448, 1.1); text('31', x, 1504, 28, 600, 'center');
    for (const dx of [-16, 0, 16]) { ctx.beginPath(); ctx.arc(x + dx, 1590, 5.5, 0, 7); ctx.fill(); }
    ctx.lineWidth = 5; ctx.beginPath(); ctx.roundRect(x - 30, 1660, 60, 60, 12); ctx.stroke();
    face(84, 1590, 38);
    text('tvoje_jmeno', 142, 1590, 36);
    ctx.beginPath(); ctx.roundRect(372, 1562, 156, 58, 14); ctx.lineWidth = 3; ctx.stroke();
    text('Sledovat', 450, 1592, 28, 600, 'center');
    text('Popisek příspěvku, který se láme přes…', 46, 1664, 34, 500);
    path('M-6 14V-18L18-24V8M-6 14A8 7 0 1 1-6.100 13M18 8A8 7 0 1 1 17.900 7', 62, 1734, 0.8);
    text('Původní zvuk', 100, 1734, 30, 500);
  }
  ctx.restore();
}
