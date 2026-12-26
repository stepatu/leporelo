/**
 * Barevné úpravy fotek po pixelech. Safari neumí `ctx.filter`, proto vlastní výpočet:
 * tabulka pro každý kanál (jas, kontrast, světla, stíny, teplota, vyblednutí) a sytost.
 */
import type { Adjust } from './model';

export const PRESETS: { id: string; name: string; adj: Adjust }[] = [
  { id: 'nic', name: 'Originál', adj: {} },
  { id: 'jasna', name: 'Jasná', adj: { bri: 0.22, con: 0.1, lo: 0.3, sat: 0.08 } },
  { id: 'syta', name: 'Sytá', adj: { con: 0.3, sat: 0.34, lo: 0.08 } },
  { id: 'tepla', name: 'Teplá', adj: { tmp: 0.42, con: 0.08, sat: 0.08, bri: 0.05 } },
  { id: 'chladna', name: 'Chladná', adj: { tmp: -0.4, con: 0.12, sat: -0.06 } },
  { id: 'noc', name: 'Sál', adj: { lo: 0.55, hi: -0.35, bri: 0.1, sat: 0.12, tmp: -0.08 } },
  { id: 'film', name: 'Film', adj: { fade: 0.6, con: 0.14, sat: -0.2, tmp: 0.14, hi: -0.15 } },
  { id: 'mlha', name: 'Mlha', adj: { fade: 0.9, con: -0.22, sat: -0.34, bri: 0.12 } },
  { id: 'cb', name: 'Černobílá', adj: { sat: -1, con: 0.16 } },
  { id: 'cbh', name: 'Uhel', adj: { sat: -1, con: 0.62, lo: -0.2, vig: 0.4 } },
];

const KEYS: (keyof Adjust)[] = ['bri', 'con', 'sat', 'tmp', 'hi', 'lo', 'vig', 'fade'];
export const cleanAdjust = (a: Adjust): Adjust | undefined => {
  const out: Adjust = {};
  for (const k of KEYS) if (a[k] && Math.abs(a[k]!) > 0.004) out[k] = a[k];
  return Object.keys(out).length ? out : undefined;
};
/** Vinětace se kreslí přechodem, ostatní úpravy potřebují přepočet pixelů. */
export const needsPixels = (a: Adjust | undefined): boolean => !!a && KEYS.some((k) => k !== 'vig' && !!a[k]);
export const adjustKey = (a: Adjust): string => KEYS.filter((k) => k !== 'vig').map((k) => (a[k] ?? 0).toFixed(3)).join();
export const sameAdjust = (a: Adjust | undefined, b: Adjust | undefined): boolean =>
  KEYS.every((k) => Math.abs((a?.[k] ?? 0) - (b?.[k] ?? 0)) < 0.004);

export function curves(a: Adjust): [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray] {
  const { bri = 0, con = 0, tmp = 0, hi = 0, lo = 0, fade = 0 } = a;
  const gamma = 2 ** (-bri * 1.1);
  const gain = [1 + 0.17 * tmp, 1 + 0.015 * tmp, 1 - 0.19 * tmp];
  return gain.map((g) => {
    const t = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      let x = Math.min(1, (i / 255) * g);
      x = x ** gamma;
      x += lo * 1.7 * x * (1 - x) ** 3 + hi * 1.7 * x ** 3 * (1 - x);
      const s = x * x * (3 - 2 * x); // hladká S křivka kontrastu
      x = con >= 0 ? x + (s - x) * con * 1.5 : 0.5 + (x - 0.5) * (1 + con * 0.65);
      x = fade * 0.13 + x * (1 - fade * 0.21);
      t[i] = Math.round(x * 255);
    }
    return t;
  }) as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
}

export function applyAdjust(src: Uint8ClampedArray, out: Uint8ClampedArray, a: Adjust): void {
  const [R, G, B] = curves(a), sat = a.sat ?? 0, k = sat < 0 ? 1 + sat : 1 + sat * 1.1;
  for (let i = 0; i < src.length; i += 4) {
    const r = R[src[i]], g = G[src[i + 1]], b = B[src[i + 2]];
    if (k === 1) { out[i] = r; out[i + 1] = g; out[i + 2] = b; } else {
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      out[i] = y + (r - y) * k;
      out[i + 1] = y + (g - y) * k;
      out[i + 2] = y + (b - y) * k;
    }
    out[i + 3] = src[i + 3];
  }
}
