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
/** Velikostí je jen několik a každá má vlastní dlaždici; zvětšováním hotové by vznikl pravidelný vzor. */
export const GRAIN_STEPS = 6;
const tiles = new Map<string, HTMLCanvasElement>();

/**
 * Šum s danou velikostí zrna, který na okrajích navazuje; směrodatná odchylka výsledku je 1.
 * Od jemného rozmazání se odečte širší, takže zrna mají ostrou hranu jako na skenu filmu.
 */
function field(seed: number, sigma: number): Float32Array {
  let s = seed;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const N = TILE, raw = new Float32Array(N * N);
  for (let i = 0; i < raw.length; i++) raw[i] = rnd() + rnd() + rnd() - 1.5;
  const soften = (src: Float32Array, sg: number): Float32Array => {
    const r = Math.max(1, Math.ceil(sg * 2.6)), k = Float64Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sg * sg))), sum = k.reduce((p, q) => p + q, 0);
    const a = new Float32Array(N * N), out = new Float32Array(N * N), line = new Float32Array(N + 2 * r), acc = new Float64Array(N);
    // vodorovně: řádek s přesahem z druhé strany, ať se nemusí hlídat okraj
    for (let y = 0; y < N; y++) {
      const o = y * N;
      for (let x = 0; x < line.length; x++) line[x] = src[o + ((x - r + N) % N)];
      for (let x = 0; x < N; x++) { let v = 0; for (let i = 0; i < k.length; i++) v += k[i] * line[x + i]; a[o + x] = v / sum; }
    }
    // svisle: sčítají se celé řádky, v paměti leží za sebou
    for (let y = 0; y < N; y++) {
      acc.fill(0);
      for (let i = -r; i <= r; i++) { const o = ((y + i + N) % N) * N, q = k[i + r]; for (let x = 0; x < N; x++) acc[x] += q * a[o + x]; }
      for (let x = 0; x < N; x++) out[y * N + x] = acc[x] / sum;
    }
    return out;
  };
  const sharp = soften(raw, sigma), wide = soften(raw, sigma * 2);
  let sum = 0;
  for (let i = 0; i < sharp.length; i++) { sharp[i] -= wide[i] * 0.75; sum += sharp[i] * sharp[i]; }
  const inv = 1 / Math.sqrt(sum / sharp.length);
  for (let i = 0; i < sharp.length; i++) sharp[i] *= inv;
  return sharp;
}

/**
 * Dlaždice filmového zrna kolem střední šedé; vždy stejná, aby export odpovídal editoru.
 * Velikost, síla a podíl barvy odpovídají skenům barevného negativu v rozlišení Instagramu.
 */
export function grainTile(kind: 'color' | 'mono', step: number): HTMLCanvasElement {
  const key = `${kind}${step}`, ready = tiles.get(key);
  if (ready) return ready;
  if (tiles.size >= 4) tiles.delete(tiles.keys().next().value!);
  const c = document.createElement('canvas'), N = TILE, k = 1 + (1.5 * step) / (GRAIN_STEPS - 1);
  tiles.set(key, c);
  c.width = c.height = N;
  const x = c.getContext('2d')!, d = x.createImageData(N, N), fine = field(20261227, 0.62 * k), clump = field(771, 1.5 * k);
  const at = (i: number, dx: number, dy: number) => fine[((((i / N) | 0) + dy) % N) * N + (((i % N) + dx) % N)];
  for (let i = 0; i < N * N; i++) {
    const base = fine[i] * 0.95 + clump[i] * 0.24;
    for (let q = 0; q < 3; q++) d.data[i * 4 + q] = 128 + 43 * (kind === 'mono' ? base : base * 0.97 + at(i, 211 + 157 * q, 97 + 181 * q) * [0.24, 0.14, 0.3][q]);
    d.data[i * 4 + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}
