/** Stojící leporelo: plochý pás se nakreslí jednou a pak se „složí“ po snímcích. */
import { makeCanvas } from './assets';
import { frameH, FRAME_W, stripW, type Doc } from './model';
import { drawSlice, type GetPic } from './render';

/** Celý pás jako malé ploché plátno. */
export function strip(doc: Doc, height: number, getPic: GetPic, reuse?: HTMLCanvasElement): HTMLCanvasElement {
  const k = height / frameH(doc.ratio);
  const w = Math.max(1, Math.round(stripW(doc) * k)), h = Math.round(height);
  let c = reuse;
  if (!c) [c] = makeCanvas(w, h);
  else if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  drawSlice(c.getContext('2d')!, doc, getPic, 0, FRAME_W * doc.frames, k);
  return c;
}

export interface FoldBox { x: number; y: number; pw: number; ph: number; skew: number }

/** Největší leporelo, které se do plochy vejde. */
export function foldBox(n: number, ratio: number, W: number, H: number, maxPw = Infinity): FoldBox {
  let pw = Math.min(maxPw, W / n);
  let ph = pw * ratio;
  const skewOf = (p: number) => Math.min(p * 0.15, 14);
  if (ph + skewOf(pw) > H) { ph = H / (1 + 0.15 / ratio); pw = ph / ratio; }
  const skew = Math.min(skewOf(pw), H - ph);
  return { x: (W - pw * n) / 2, y: (H - ph - skew) / 2, pw, ph, skew };
}

export function drawAccordion(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, n: number, b: FoldBox): void {
  const one = sw / n;
  ctx.save();
  // stín na podložce
  ctx.fillStyle = 'rgba(15,59,69,.18)';
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const y = b.y + b.ph + (i % 2 ? b.skew : 0);
    if (i) ctx.lineTo(b.x + i * b.pw, y + 3); else ctx.moveTo(b.x, y + 3);
  }
  for (let i = n; i >= 0; i--) ctx.lineTo(b.x + i * b.pw, b.y + b.ph + (i % 2 ? b.skew : 0) - 4);
  ctx.fill();
  for (let i = 0; i < n; i++) {
    const odd = i % 2 === 1;
    ctx.save();
    ctx.transform(1, ((odd ? -1 : 1) * b.skew) / b.pw, 0, 1, b.x + i * b.pw, b.y + (odd ? b.skew : 0));
    ctx.drawImage(src, i * one, 0, one, sh, 0, 0, b.pw + 0.4, b.ph);
    const g = ctx.createLinearGradient(0, 0, b.pw, 0);
    if (odd) { g.addColorStop(0, 'rgba(8,34,40,.26)'); g.addColorStop(1, 'rgba(8,34,40,.1)'); }
    else { g.addColorStop(0, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, b.pw + 0.4, b.ph);
    ctx.restore();
  }
  ctx.restore();
}

/** Hotové plátno s leporelem pro kartu nebo náhled šablony. */
export function accordionCanvas(src: CanvasImageSource, sw: number, sh: number, n: number, ratio: number, W: number, H: number, maxPw?: number): HTMLCanvasElement {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const [c, ctx] = makeCanvas(Math.round(W * dpr), Math.round(H * dpr));
  c.style.aspectRatio = `${W} / ${H}`;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingQuality = 'high';
  drawAccordion(ctx, src, sw, sh, n, foldBox(n, ratio, W, H, maxPw));
  return c;
}
