/**
 * Rozmazání. Safari neumí `ctx.filter`, proto se obraz zmenší na velikost, při které
 * je rozostření jen pár pixelů, tam se rozmaže a při kreslení zase zvětší.
 * Pracovní velikost závisí jen na síle, takže editor i export dají stejný výsledek
 * a zvládne se to i u běžícího videa.
 */
import { applyLook, needsPixels, type Look } from './adjust';

/** Směrodatná odchylka jako podíl delší strany obrazu. */
const share = (b: number): number => 0.0016 + 0.052 * b ** 1.8;

export function workSize(w: number, h: number, b: number): { w: number; h: number; sigma: number } {
  const long = Math.max(w, h), target = Math.min(long, Math.max(56, 3 / share(b))), k = target / long;
  return { w: Math.max(2, Math.round(w * k)), h: Math.max(2, Math.round(h * k)), sigma: share(b) * target };
}

/** Tři průchody klouzavým průměrem v každém směru; okraje se natahují, netmavnou. */
export function blurPixels(d: Uint8ClampedArray, w: number, h: number, sigma: number): void {
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let lo = Math.floor(ideal);
  if (lo % 2 === 0) lo--;
  const m = Math.round((12 * sigma * sigma - 3 * lo * lo - 12 * lo - 9) / (-4 * lo - 4));
  const a = Float32Array.from(d), b = new Float32Array(d.length);
  const pass = (src: Float32Array, out: Float32Array, n: number, lines: number, step: number, jump: number, r: number) => {
    const inv = 1 / (2 * r + 1);
    for (let line = 0; line < lines; line++) for (let c = 0; c < 4; c++) {
      const o = line * jump + c, at = (i: number) => src[o + Math.min(n - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) {
        out[o + i * step] = sum * inv;
        sum += at(i + r + 1) - at(i - r);
      }
    }
  };
  for (let i = 0; i < 3; i++) {
    const r = ((i < m ? lo : lo + 2) - 1) / 2;
    if (r < 1) continue;
    pass(a, b, w, h, 4, w * 4, r);
    pass(b, a, h, w, w * 4, 4, r);
  }
  for (let i = 0; i < d.length; i++) d[i] = a[i];
}

export interface Dev { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
/** U plátna, ze kterého se čtou pixely opakovaně, to má prohlížeč vědět předem. */
export const blank = (): Dev => {
  const canvas = document.createElement('canvas');
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
};
let step: Dev | null = null;

/** Rozmazaná a barevně upravená verze obrazu `src` o rozměrech `w × h`. */
export function develop(src: CanvasImageSource, w: number, h: number, look: Look, reuse?: Dev): Dev {
  const s = workSize(w, h, look.adj?.blur ?? 0), out = reuse ?? blank();
  if (out.canvas.width !== s.w || out.canvas.height !== s.h) { out.canvas.width = s.w; out.canvas.height = s.h; }
  let from = src;
  if (Math.max(w, h) > Math.max(s.w, s.h) * 5) {
    // velké zmenšení nadvakrát, jinak by v něm zůstaly ostré tečky
    step ??= { canvas: document.createElement('canvas'), ctx: null as never };
    step.canvas.width = s.w * 4;
    step.canvas.height = s.h * 4;
    step.ctx = step.canvas.getContext('2d')!;
    step.ctx.imageSmoothingQuality = 'high';
    step.ctx.drawImage(src, 0, 0, s.w * 4, s.h * 4);
    from = step.canvas;
  }
  out.ctx.imageSmoothingQuality = 'high';
  out.ctx.clearRect(0, 0, s.w, s.h);
  out.ctx.drawImage(from, 0, 0, s.w, s.h);
  const d = out.ctx.getImageData(0, 0, s.w, s.h);
  blurPixels(d.data, s.w, s.h, s.sigma);
  if (needsPixels(look)) applyLook(d.data, d.data, look);
  out.ctx.putImageData(d, 0, 0);
  return out;
}

// ---------- zrno ----------

export const TILE = 512;
let tile: HTMLCanvasElement | null = null;
/**
 * Dlaždice šumu kolem střední šedé; vždy stejná, aby export odpovídal editoru.
 * Zrna mají velikost kolem pixelu a půl už v dlaždici – zvětšováním by vznikl pravidelný vzor.
 */
export function grainTile(): HTMLCanvasElement {
  if (tile) return tile;
  tile = document.createElement('canvas');
  tile.width = tile.height = TILE;
  const x = tile.getContext('2d')!, d = x.createImageData(TILE, TILE), raw = new Float32Array(TILE * TILE);
  let s = 20261227;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < raw.length; i++) raw[i] = rnd() + rnd() + rnd() + rnd() - 2;
  const at = (px: number, py: number) => raw[((py + TILE) % TILE) * TILE + ((px + TILE) % TILE)];
  for (let py = 0; py < TILE; py++) for (let px = 0; px < TILE; px++) {
    const near = at(px - 1, py) + at(px + 1, py) + at(px, py - 1) + at(px, py + 1), far = at(px - 1, py - 1) + at(px + 1, py - 1) + at(px - 1, py + 1) + at(px + 1, py + 1);
    const i = (py * TILE + px) * 4;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = 128 + (at(px, py) + near * 0.52 + far * 0.24) * 40;
    d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return tile;
}
