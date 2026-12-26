/**
 * Datový model. Všechny souřadnice jsou v „jednotkách plátna“:
 * jeden snímek je vždy 1080 jednotek široký, takže export je 1:1 s pixely.
 * Dokument se nikdy nemění na místě – každá úprava vrací nový objekt,
 * díky tomu je historie (zpět/znovu) jen seznam referencí.
 */
export const FRAME_W = 1080;
export const MIN_FRAMES = 2;
export const MAX_FRAMES = 20;

export type Ratio = '4:5' | '1:1';
export type Mask = 'rect' | 'circle' | 'arch';
export type Align = 'left' | 'center' | 'right';
export type FontId = 'grotesk' | 'plakat' | 'oblouk' | 'kniha' | 'moda' | 'rukopis' | 'stroj' | 'mriz';

interface Base {
  id: string;
  /** střed vrstvy */
  x: number;
  y: number;
  /** otočení v radiánech */
  rot: number;
}

export interface PhotoLayer extends Base {
  type: 'photo';
  w: number;
  h: number;
  mask: Mask;
  /** null = prázdný rámeček ze šablony */
  asset: string | null;
  /** rozměry původní fotky */
  iw: number;
  ih: number;
  /** posun výřezu jako podíl šířky/výšky rámečku a přiblížení (1 = přesně vyplní) */
  cx: number;
  cy: number;
  cz: number;
  /** barva prázdného rámečku */
  tint?: string;
  /** bílý okraj jako podíl šířky */
  mat?: number;
  /** barva kolíčku na šňůře */
  peg?: string;
}

export interface TextLayer extends Base {
  type: 'text';
  text: string;
  font: FontId;
  size: number;
  color: string;
  align: Align;
  /** šířka, na které se řádky zalomí; null = nezalamovat */
  wrap: number | null;
}

export interface ShapeLayer extends Base {
  type: 'shape';
  kind: 'rect' | 'ellipse' | 'path';
  w: number;
  h: number;
  color: string;
  /** SVG cesta v souřadnicích 0..vw × 0..vh */
  d?: string;
  vw?: number;
  vh?: number;
  /** tloušťka čáry v jednotkách cesty; bez ní se tvar vyplní */
  stroke?: number;
}

export type Layer = PhotoLayer | TextLayer | ShapeLayer;

export interface Doc {
  ratio: Ratio;
  frames: number;
  bg: string;
  layers: Layer[];
}

export interface Project {
  id: string;
  name: string;
  created: number;
  updated: number;
  doc: Doc;
}

export const frameH = (ratio: Ratio): number => (ratio === '4:5' ? 1350 : 1080);
export const stripW = (doc: Doc): number => doc.frames * FRAME_W;

export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function emptyDoc(ratio: Ratio, frames: number): Doc {
  return { ratio, frames, bg: '#FFFFFF', layers: [] };
}

export function patchLayer(doc: Doc, id: string, patch: (l: Layer) => Layer): Doc {
  let changed = false;
  const layers = doc.layers.map((l) => {
    if (l.id !== id) return l;
    const next = patch(l);
    if (next !== l) changed = true;
    return next;
  });
  return changed ? { ...doc, layers } : doc;
}

export function removeLayer(doc: Doc, id: string): Doc {
  return { ...doc, layers: doc.layers.filter((l) => l.id !== id) };
}

export function duplicateLayer(doc: Doc, id: string): { doc: Doc; id: string } | null {
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0) return null;
  const src = doc.layers[i];
  const copy: Layer = {
    ...src,
    id: uid(),
    x: clamp(src.x + 60, 0, stripW(doc)),
    y: clamp(src.y + 60, 0, frameH(doc.ratio)),
  };
  const layers = doc.layers.slice();
  layers.splice(i + 1, 0, copy);
  return { doc: { ...doc, layers }, id: copy.id };
}

/** Přesune vrstvu na pozici `to` v pořadí (0 = úplně vzadu). */
export function moveLayer(doc: Doc, id: string, to: number): Doc {
  const from = doc.layers.findIndex((l) => l.id === id);
  if (from < 0) return doc;
  const target = clamp(to, 0, doc.layers.length - 1);
  if (target === from) return doc;
  const layers = doc.layers.slice();
  const [l] = layers.splice(from, 1);
  layers.splice(target, 0, l);
  return { ...doc, layers };
}

/** Změna formátu: obsah zůstane svisle vystředěný. */
export function setRatio(doc: Doc, ratio: Ratio): Doc {
  if (doc.ratio === ratio) return doc;
  const dy = (frameH(ratio) - frameH(doc.ratio)) / 2;
  return { ...doc, ratio, layers: doc.layers.map((l) => ({ ...l, y: l.y + dy })) };
}

export function setFrames(doc: Doc, frames: number): Doc {
  const n = clamp(Math.round(frames), MIN_FRAMES, MAX_FRAMES);
  return n === doc.frames ? doc : { ...doc, frames: n };
}

/** Zvětší vrstvu kolem jejího středu; text i zalomení se škálují společně. */
export function scaleLayer<T extends Layer>(l: T, k: number): T {
  if (l.type === 'text') {
    const t = l as TextLayer;
    const size = clamp(t.size * k, 10, 6000);
    const r = size / t.size;
    return { ...t, size, wrap: t.wrap === null ? null : t.wrap * r } as T;
  }
  const b = l as PhotoLayer | ShapeLayer;
  const min = Math.min(b.w, b.h);
  const max = Math.max(b.w, b.h);
  const kk = clamp(k, 30 / min, Math.max(1, 60000 / max));
  return { ...b, w: b.w * kk, h: b.h * kk } as T;
}

/** Výřez nikdy neodkryje prázdné místo uvnitř rámečku. */
export function clampCrop(l: PhotoLayer): PhotoLayer {
  const cz = clamp(l.cz, 1, 8);
  if (!l.iw || !l.ih) return { ...l, cx: 0, cy: 0, cz };
  const s = Math.max(l.w / l.iw, l.h / l.ih) * cz;
  const mx = Math.max(0, (l.iw * s - l.w) / 2 / l.w);
  const my = Math.max(0, (l.ih * s - l.h) / 2 / l.h);
  return { ...l, cz, cx: clamp(l.cx, -mx, mx), cy: clamp(l.cy, -my, my) };
}

export function putPhoto(l: PhotoLayer, asset: string, iw: number, ih: number): PhotoLayer {
  return { ...l, asset, iw, ih, cx: 0, cy: 0, cz: 1 };
}

/** Nová samostatná fotka. Panorama vyplní výšku a přejde přes víc snímků. */
export function freePhoto(doc: Doc, asset: string, iw: number, ih: number, frame: number): PhotoLayer {
  const H = frameH(doc.ratio);
  const f = clamp(frame, 0, doc.frames - 1);
  const aspect = iw / ih;
  const base = { id: uid(), type: 'photo' as const, rot: 0, mask: 'rect' as const, asset, iw, ih, cx: 0, cy: 0, cz: 1 };
  if (aspect >= 1.9) {
    const w = H * aspect;
    return { ...base, w, h: H, x: f * FRAME_W + w / 2, y: H / 2 };
  }
  const k = Math.min((FRAME_W * 0.86) / iw, (H * 0.86) / ih);
  return { ...base, w: iw * k, h: ih * k, x: (f + 0.5) * FRAME_W, y: H / 2 };
}

export function newText(doc: Doc, text: string, x: number): TextLayer {
  return {
    id: uid(), type: 'text', text, font: 'grotesk', size: 110,
    color: isDark(doc.bg) ? '#FFFFFF' : '#0F3B45',
    align: 'center', wrap: 920, rot: 0, x, y: frameH(doc.ratio) / 2,
  };
}

export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 140;
}

/** Názvy souborů a projektů bez diakritiky. */
export function slug(s: string): string {
  return (
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'leporelo'
  );
}

/** 1 snímek, 2 snímky, 5 snímků */
export function plural(n: number, one: string, few: string, many: string): string {
  return `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;
}
export const framesLabel = (n: number): string => plural(n, 'snímek', 'snímky', 'snímků');
