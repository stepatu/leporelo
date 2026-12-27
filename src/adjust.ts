/**
 * Barvy fotek a videí. Safari neumí `ctx.filter`, proto vlastní výpočet po pixelech.
 * Vzhled má dvě nezávislé části: filtr s intenzitou a nad ním ruční úpravy.
 */
import type { Adjust, PhotoLayer } from './model';

export interface Filter {
  id: string;
  name: string;
  look: Adjust;
  /** nádech stínů a světel: [r, g, b, r, g, b] */
  tone?: number[];
  /** míchání kanálů jako rozdíl od jednotkové matice, po řádcích */
  mix?: number[];
}

export const FILTERS: Filter[] = [
  { id: 'nic', name: 'Originál', look: {} },
  // kinofilm a barevné negativy
  { id: '35mm', name: '35 mm', look: { con: 0.18, fade: 0.28, sat: -0.06, tmp: 0.08, hi: -0.2, lo: 0.12, gr: 0.38, vig: 0.12 }, tone: [-0.01, 0.012, 0.022, 0.03, 0.012, -0.03] },
  { id: 'zlaty', name: 'Zlatý', look: { bri: 0.06, con: 0.14, sat: 0.12, tmp: 0.28, fade: 0.2, hi: -0.12, gr: 0.3 }, tone: [0.012, 0, -0.012, 0.045, 0.02, -0.05] },
  { id: 'portret', name: 'Portrét', look: { bri: 0.1, con: -0.02, sat: -0.08, tmp: 0.13, lo: 0.2, hi: -0.24, fade: 0.22, gr: 0.22 }, tone: [0, 0.01, 0.014, 0.028, 0.01, -0.016] },
  // v duchu simulací Fujifilm: tlumený chrom, tvrdší negativ, jemný pastel, sytý diapozitiv
  { id: 'chrom', name: 'Chrom', look: { con: 0.2, sat: -0.28, hi: -0.14, lo: -0.05, fade: 0.1, gr: 0.2 }, tone: [-0.012, 0.01, 0.026, 0.014, 0.012, -0.004], mix: [0.04, -0.02, -0.02, -0.01, 0.03, -0.02, -0.03, 0.05, -0.02] },
  { id: 'negativ', name: 'Negativ', look: { con: 0.28, sat: -0.1, lo: -0.06, hi: -0.22, fade: 0.16, gr: 0.28 }, tone: [-0.032, 0.02, 0.022, 0.04, 0, -0.012], mix: [0.06, -0.04, -0.02, -0.02, 0.02, 0, -0.02, 0.02, 0] },
  { id: 'pastel', name: 'Pastel', look: { bri: 0.22, con: -0.12, sat: -0.12, lo: 0.25, hi: -0.1, fade: 0.3, gr: 0.18 }, tone: [-0.016, 0.024, 0.03, 0.014, 0.012, 0.014] },
  { id: 'dia', name: 'Diapozitiv', look: { con: 0.36, sat: 0.4, lo: -0.06, tmp: 0.04, gr: 0.14, dust: 0.12 }, tone: [0, 0, 0.012, 0.01, 0, 0] },
  // večer, pódium a kino
  { id: 'noc800', name: 'Noc 800', look: { tmp: -0.24, con: 0.14, lo: 0.28, hi: -0.24, sat: 0.04, fade: 0.2, gr: 0.5, grs: 0.5 }, tone: [-0.02, 0, 0.06, 0.05, -0.004, 0.004] },
  { id: 'kino', name: 'Kino', look: { con: 0.16, sat: -0.12, lo: 0.14, hi: -0.25, fade: 0.32, gr: 0.2, vig: 0.15 }, tone: [-0.045, 0.01, 0.045, 0.05, 0.012, -0.045] },
  // opotřebovaný analog
  { id: 'analog', name: 'Analog', look: { con: 0.12, fade: 0.55, sat: -0.1, tmp: 0.2, gr: 0.44, dust: 0.22, leak: 0.42, vig: 0.2 }, tone: [0.02, 0, 0.035, 0.03, 0.01, -0.04] },
  { id: 'prosvit', name: 'Prosvit', look: { fade: 0.3, sat: 0.08, tmp: 0.12, gr: 0.25, leak: 0.85 }, tone: [0.02, 0, 0.02, 0.03, 0.01, -0.02] },
  { id: 'cesty', name: 'Z cest', look: { bri: 0.05, con: 0.18, sat: 0.08, tmp: 0.07, hi: -0.2, lo: 0.06, fade: 0.14, gr: 0.5, grs: 0.1 }, tone: [-0.03, 0.014, 0.01, 0.045, 0.006, 0.006] },
  { id: 'vintage', name: 'Vintage', look: { con: 0.1, fade: 0.8, sat: -0.34, tmp: 0.42, gr: 0.5, scr: 0.36, dust: 0.4, vig: 0.42 }, tone: [0.03, 0.01, 0, 0.03, 0.016, -0.05] },
  { id: 'archiv', name: 'Archiv', look: { sat: -1, con: 0.32, fade: 0.5, gr: 0.65, grs: 0.6, scr: 0.62, dust: 0.6, vig: 0.55 } },
  // čisté
  { id: 'jasna', name: 'Jasná', look: { bri: 0.22, con: 0.1, lo: 0.3, sat: 0.08 } },
  { id: 'syta', name: 'Sytá', look: { con: 0.3, sat: 0.34, lo: 0.08 } },
  { id: 'tepla', name: 'Teplá', look: { tmp: 0.42, con: 0.08, sat: 0.08, bri: 0.05 } },
  { id: 'chladna', name: 'Chladná', look: { tmp: -0.4, con: 0.12, sat: -0.06 } },
  { id: 'cb', name: 'Černobílá', look: { sat: -1, con: 0.16 } },
  { id: 'cbzrno', name: 'ČB 400', look: { sat: -1, con: 0.36, lo: 0.1, hi: -0.1, fade: 0.12, gr: 0.6, grs: 0.45, vig: 0.15 } },
  { id: 'cbh', name: 'Uhel', look: { sat: -1, con: 0.62, lo: -0.2, vig: 0.4, gr: 0.3 } },
];
const byId = new Map(FILTERS.map((f) => [f.id, f]));
export const filterById = (id: string | undefined): Filter | undefined => (id && id !== 'nic' ? byId.get(id) : undefined);

/** Filtry z první verze se ukládaly přímo do úprav. */
const OLD: [string, Adjust][] = [
  ['jasna', { bri: 0.22, con: 0.1, lo: 0.3, sat: 0.08 }], ['syta', { con: 0.3, sat: 0.34, lo: 0.08 }], ['tepla', { tmp: 0.42, con: 0.08, sat: 0.08, bri: 0.05 }],
  ['chladna', { tmp: -0.4, con: 0.12, sat: -0.06 }], ['noc800', { lo: 0.55, hi: -0.35, bri: 0.1, sat: 0.12, tmp: -0.08 }], ['35mm', { fade: 0.6, con: 0.14, sat: -0.2, tmp: 0.14, hi: -0.15 }],
  ['pastel', { fade: 0.9, con: -0.22, sat: -0.34, bri: 0.12 }], ['cb', { sat: -1, con: 0.16 }], ['cbh', { sat: -1, con: 0.62, lo: -0.2, vig: 0.4 }],
];
export function upgradeLook(l: PhotoLayer): PhotoLayer {
  const old = l.adj && !l.flt && OLD.find(([, a]) => sameAdjust(a, l.adj));
  return old ? { ...l, adj: undefined, flt: { id: old[0], k: 1 } } : l;
}

const COLORS: (keyof Adjust)[] = ['bri', 'con', 'sat', 'tmp', 'hi', 'lo', 'fade'];
const DRAWN: (keyof Adjust)[] = ['vig', 'gr', 'scr', 'dust', 'leak'];
const KEYS: (keyof Adjust)[] = [...COLORS, ...DRAWN, 'blur', 'grs'];

export const cleanAdjust = (a: Adjust): Adjust | undefined => {
  const out: Adjust = {};
  for (const k of KEYS) if (a[k] && Math.abs(a[k]!) > 0.004) out[k] = a[k];
  return Object.keys(out).length ? out : undefined;
};
export const sameAdjust = (a: Adjust | undefined, b: Adjust | undefined): boolean =>
  KEYS.every((k) => Math.abs((a?.[k] ?? 0) - (b?.[k] ?? 0)) < 0.004);

/** Vzhled vrstvy: jen to, co na něj má vliv. */
export type Look = Pick<PhotoLayer, 'adj' | 'flt'>;
const colored = (a: Adjust | undefined): boolean => !!a && COLORS.some((k) => !!a[k]);

/** Musí se kvůli barvám sáhnout na pixely? Efekty se kreslí zvlášť. */
export const needsPixels = (l: Look): boolean => {
  const f = filterById(l.flt?.id);
  return colored(l.adj) || (!!f && l.flt!.k > 0.004 && (colored(f.look) || !!f.tone));
};
export const lookKey = (l: Look): string =>
  `${l.flt?.id ?? ''}:${(l.flt?.k ?? 0).toFixed(3)}|${[...COLORS, 'blur' as const].map((k) => (l.adj?.[k] ?? 0).toFixed(3)).join()}`;

/** Kreslené efekty filtru (podle intenzity) a ruční dohromady. */
/** Černobílá fotka má mít i zrno bez barev. */
export const isGrey = (l: Look): boolean => (filterById(l.flt?.id)?.look.sat ?? 0) * (l.flt?.k ?? 0) + (l.adj?.sat ?? 0) <= -0.85;

export function drawnLook(l: Look): Adjust | undefined {
  const f = filterById(l.flt?.id), k = l.flt?.k ?? 0, out: Adjust = {};
  for (const e of DRAWN) {
    const v = Math.min(1, (l.adj?.[e] ?? 0) + (f?.look[e] ?? 0) * k);
    if (v > 0.004) out[e] = v;
  }
  const size = l.adj?.grs ?? f?.look.grs;
  if (out.gr && size !== undefined) out.grs = size;
  return Object.keys(out).length ? out : undefined;
}

type Curves = [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
export function curves(a: Adjust, tone?: number[]): Curves {
  const { bri = 0, con = 0, tmp = 0, hi = 0, lo = 0, fade = 0 } = a;
  const gamma = 2 ** (-bri * 1.1);
  const gain = [1 + 0.17 * tmp, 1 + 0.015 * tmp, 1 - 0.19 * tmp];
  return gain.map((g, c) => {
    const t = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      let x = Math.min(1, (i / 255) * g);
      x = x ** gamma;
      x += lo * 1.7 * x * (1 - x) ** 3 + hi * 1.7 * x ** 3 * (1 - x);
      const s = x * x * (3 - 2 * x); // hladká S křivka kontrastu
      x = con >= 0 ? x + (s - x) * con * 1.5 : 0.5 + (x - 0.5) * (1 + con * 0.65);
      x = fade * 0.13 + x * (1 - fade * 0.21);
      if (tone) x += tone[c] * (1 - x) ** 2 + tone[c + 3] * x * x;
      t[i] = Math.round(x * 255);
    }
    return t;
  }) as Curves;
}

/** Připravené hodnoty pro výpočet; používá je procesor i grafický čip. */
export function colorPlan(l: Look): { F: Curves | null; A: Curves | null; k: number; fs: number; as: number; mix?: number[] } {
  const f = filterById(l.flt?.id), k = f ? l.flt!.k : 0, gain = (s = 0) => (s < 0 ? 1 + s : 1 + s * 1.1);
  return { F: f && k > 0 ? curves(f.look, f.tone) : null, A: colored(l.adj) ? curves(l.adj!) : null, k, fs: gain(f?.look.sat), as: gain(l.adj?.sat), mix: f?.mix };
}

export function applyLook(src: Uint8ClampedArray, out: Uint8ClampedArray, l: Look): void {
  const { F, A, k, fs, as, mix: m } = colorPlan(l);
  for (let i = 0; i < src.length; i += 4) {
    let r: number = src[i], g: number = src[i + 1], b: number = src[i + 2];
    if (F) {
      let x: number = F[0][r], y: number = F[1][g], z: number = F[2][b];
      if (m) {
        const p = x, q = y, s = z;
        x += p * m[0] + q * m[1] + s * m[2];
        y += p * m[3] + q * m[4] + s * m[5];
        z += p * m[6] + q * m[7] + s * m[8];
      }
      if (fs !== 1) { const v = 0.299 * x + 0.587 * y + 0.114 * z; x = v + (x - v) * fs; y = v + (y - v) * fs; z = v + (z - v) * fs; }
      r += (x - r) * k;
      g += (y - g) * k;
      b += (z - b) * k;
    }
    if (A) {
      const c = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);
      r = A[0][c(r)]; g = A[1][c(g)]; b = A[2][c(b)];
      if (as !== 1) { const v = 0.299 * r + 0.587 * g + 0.114 * b; r = v + (r - v) * as; g = v + (g - v) * as; b = v + (b - v) * as; }
    }
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = src[i + 3];
  }
}
