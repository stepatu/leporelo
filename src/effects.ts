/**
 * Analogové efekty kreslené přes fotku: zrno, škrábance, prach a prosvícení.
 * Rozměry jsou v jednotkách plátna a náhoda vychází z id fotky, takže editor
 * i export kreslí totéž. U videa `phase` (24× za sekundu) mění rozmístění.
 */
import { drawnLook, isGrey } from './adjust';
import { GRAIN_STEPS, grainTile, TILE } from './develop';
import type { Adjust, PhotoLayer } from './model';

type Ctx = CanvasRenderingContext2D;

export function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const grainStep = (size = 0.2): number => Math.round(Math.min(1, size) * (GRAIN_STEPS - 1));
/**
 * Předlohy zrna, které fotky v projektech potřebují. Každá se počítá jednou za spuštění a chvilku to trvá,
 * proto se připraví předem.
 */
export function grainJobs(layers: PhotoLayer[]): (() => void)[] {
  const jobs = new Map<string, () => void>(), add = (kind: 'color' | 'mono', step: number) => jobs.set(`${kind}${step}`, () => void grainTile(kind, step));
  for (const l of layers) {
    const fx = drawnLook(l);
    if (l.frm) add('mono', 3);
    if (fx?.gr) add(isGrey(l) ? 'mono' : 'color', grainStep(fx.grs));
  }
  return [...jobs.values()].slice(0, 3);
}

/** Počítá se s tím, že plocha už je oříznutá na tvar fotky a počátek je v jejím středu. */
export function drawEffects(ctx: Ctx, w: number, h: number, a: Adjust, id: string, phase: number, mono = false): void {
  const seed = seedOf(id);
  if (a.leak) leak(ctx, w, h, a.leak, seed, phase);
  if (a.vig) vignette(ctx, w, h, a.vig);
  if (a.gr) grain(ctx, w, h, a.gr, a.grs, mono, phase);
  if (a.dust) dust(ctx, w, h, a.dust, seed + Math.floor(phase / 3) * 7919);
  if (a.scr) scratches(ctx, w, h, a.scr, seed + Math.floor(phase / 4) * 104729);
}

function vignette(ctx: Ctx, w: number, h: number, v: number): void {
  const R = Math.hypot(w, h) / 2, g = ctx.createRadialGradient(0, 0, R * 0.42, 0, 0, R);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${0.75 * v})`);
  ctx.fillStyle = g;
  ctx.fillRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2);
}

/** `soft-light` nechává bílou a černou čisté a nejvíc zrna dá do středních tónů, stejně jako film. */
function grain(ctx: Ctx, w: number, h: number, v: number, size: number | undefined, mono: boolean, phase: number): void {
  const sx = (phase * 197) % TILE, sy = (phase * 311) % TILE, step = grainStep(size);
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha *= 0.1 + 0.9 * v;
  ctx.translate(Math.round(-w / 2) - sx, Math.round(-h / 2) - sy);
  ctx.fillStyle = ctx.createPattern(grainTile(mono ? 'mono' : 'color', step), 'repeat')!;
  ctx.fillRect(sx - 1, sy - 1, w + 2, h + 2);
  ctx.restore();
}

/** Světlo, které se do foťáku dostalo škvírou: teplé skvrny od krajů. */
function leak(ctx: Ctx, w: number, h: number, v: number, seed: number, phase: number): void {
  const r = random(seed ^ 0x5bd1e995), R = Math.max(w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const colors = ['255,96,28', '255,46,60', '255,176,60'];
  for (let i = 0; i < 3; i++) {
    const side = Math.floor(r() * 4), t = r() - 0.5, big = R * (0.42 + r() * 0.36);
    const drift = phase ? Math.sin(phase / 24 + i * 2.1) * R * 0.05 : 0, glow = phase ? 0.88 + 0.12 * Math.sin(phase / 9 + i) : 1;
    const x = side === 0 ? -w / 2 : side === 1 ? w / 2 : t * w + drift, y = side === 2 ? -h / 2 : side === 3 ? h / 2 : t * h + drift;
    const g = ctx.createRadialGradient(x, y, 0, x, y, big), c = colors[(i + Math.floor(r() * 3)) % 3], k = v * glow * (i ? 0.62 : 0.95);
    g.addColorStop(0, `rgba(${c},${k})`);
    g.addColorStop(0.45, `rgba(${c},${k * 0.42})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2);
  }
  ctx.restore();
}

function dust(ctx: Ctx, w: number, h: number, v: number, seed: number): void {
  const r = random(seed ^ 0x1b873593), n = Math.round((12 + 130 * v) * Math.min(1.6, (w * h) / 1.4e6 + 0.15));
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * w, y = (r() - 0.5) * h, dark = r() < 0.22, alpha = (0.35 + 0.55 * r()) * (0.55 + 0.45 * v);
    const color = dark ? `rgba(20,12,8,${alpha * 0.8})` : `rgba(255,250,238,${alpha})`;
    if (r() < 0.12) {
      // vlákno
      const a = r() * 6.28, len = 14 + r() * 46, bend = (r() - 0.5) * len;
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.9 + r() * 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + (Math.cos(a) * len) / 2 - Math.sin(a) * bend, y + (Math.sin(a) * len) / 2 + Math.cos(a) * bend, x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    } else {
      const s = 0.8 + r() ** 3 * 4.6;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, s, s * (0.5 + r() * 0.6), r() * 3.14, 0, 6.284);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Svislé rýhy od posunu filmu a krátké náhodné škrábance. */
function scratches(ctx: Ctx, w: number, h: number, v: number, seed: number): void {
  const r = random(seed ^ 0xcc9e2d51), long = Math.round(1 + 9 * v), short = Math.round(3 + 30 * v);
  ctx.save();
  ctx.lineCap = 'round';
  const line = (x: number, y: number, dx: number, dy: number, bend: number, width: number, alpha: number, dark: boolean) => {
    const g = ctx.createLinearGradient(x, y, x + dx, y + dy), c = dark ? '24,14,10' : '255,248,232';
    // konce se vytrácejí, uprostřed bývá rýha přerušovaná
    g.addColorStop(0, `rgba(${c},0)`);
    g.addColorStop(0.12 + r() * 0.2, `rgba(${c},${alpha})`);
    g.addColorStop(0.5 + r() * 0.15, `rgba(${c},${alpha * (0.3 + r() * 0.7)})`);
    g.addColorStop(0.86, `rgba(${c},${alpha})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.strokeStyle = g;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dx / 2 + bend, y + dy / 2, x + dx, y + dy);
    ctx.stroke();
  };
  for (let i = 0; i < long; i++) {
    const len = h * (0.35 + r() * 0.8), x = (r() - 0.5) * w * 0.98, y = -h / 2 + (r() * 1.3 - 0.3) * h;
    line(x, y, (r() - 0.5) * 16, len, (r() - 0.5) * 10, 0.9 + r() * 1.7, (0.3 + 0.55 * r()) * (0.5 + 0.5 * v), r() < 0.2);
  }
  for (let i = 0; i < short; i++) {
    const a = r() < 0.6 ? 1.57 + (r() - 0.5) * 0.9 : r() * 6.28, len = 18 + r() ** 2 * 190;
    line((r() - 0.5) * w, (r() - 0.5) * h, Math.cos(a) * len, Math.sin(a) * len, (r() - 0.5) * 22, 0.7 + r() * 1.1, (0.3 + 0.6 * r()) * (0.5 + 0.5 * v), r() < 0.16);
  }
  ctx.restore();
}
