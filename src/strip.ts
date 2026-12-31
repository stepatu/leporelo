/** Řada snímků vedle sebe: minimapa, karty projektů a náhled rozložení. */
import { makeCanvas } from './assets';
import type { Baker } from './bake';
import { frameH, FRAME_W, stripW, type Doc } from './model';
import { drawSlice, type GetPic } from './render';
import { ink } from './theme';

/** Celý pás jako malé ploché plátno. */
export function strip(doc: Doc, height: number, getPic: GetPic, reuse?: HTMLCanvasElement, baker?: Baker): HTMLCanvasElement {
  const k = height / frameH(doc.ratio);
  const w = Math.max(1, Math.round(stripW(doc) * k)), h = Math.round(height);
  let c = reuse;
  if (!c) [c] = makeCanvas(w, h);
  else if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  baker?.next();
  drawSlice(c.getContext('2d')!, doc, getPic, 0, FRAME_W * doc.frames, k, true, undefined, false, baker && ((ctx, l) => baker.draw(ctx, l)));
  return c;
}

export interface RowBox { x: number; y: number; pw: number; ph: number; gap: number }

/** Největší řada, která se do plochy vejde celá, vystředěná. */
export function fitRow(n: number, ratio: number, W: number, H: number, maxPw = Infinity): RowBox {
  const gap = n > 12 ? 1 : n > 1 ? 2.5 : 0;
  const pw = Math.min(maxPw, H / ratio, (W - gap * (n - 1)) / n);
  return { x: (W - pw * n - gap * (n - 1)) / 2, y: (H - pw * ratio) / 2, pw, ph: pw * ratio, gap };
}

export function drawRow(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, n: number, b: RowBox): void {
  const one = sw / n, r = Math.min(6, b.pw * 0.07);
  for (let i = 0; i < n; i++) {
    const x = b.x + i * (b.pw + b.gap);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, b.y, b.pw, b.ph, r);
    ctx.clip();
    ctx.drawImage(src, i * one, 0, one, sh, x, b.y, b.pw, b.ph);
    ctx.restore();
    ctx.strokeStyle = ink(0.16);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.roundRect(x, b.y, b.pw, b.ph, r);
    ctx.stroke();
  }
}

function rowCanvas(src: CanvasImageSource, sw: number, sh: number, n: number, W: number, H: number, box: RowBox): HTMLCanvasElement {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const [c, ctx] = makeCanvas(Math.round(W * dpr), Math.round(H * dpr));
  c.style.aspectRatio = `${W} / ${H}`;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingQuality = 'high';
  drawRow(ctx, src, sw, sh, n, box);
  return c;
}

/** Všechny snímky najednou. */
export const rowPic = (src: CanvasImageSource, sw: number, sh: number, n: number, ratio: number, W: number, H: number, maxPw?: number): HTMLCanvasElement =>
  rowCanvas(src, sw, sh, n, W, H, fitRow(n, ratio, W, H, maxPw));

/** Záběr na začátek pásu ve stálé výšce; delší pás pokračuje za okraj, jako když jede kamera. */
export const panPic = (src: CanvasImageSource, sw: number, sh: number, n: number, ratio: number, W: number, H: number): HTMLCanvasElement =>
  rowCanvas(src, sw, sh, n, W, H, { x: 0.5, y: 0.5, pw: (H - 1) / ratio, ph: H - 1, gap: 4 });
