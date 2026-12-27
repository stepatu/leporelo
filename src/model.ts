import { paneOf, type Clock, type DateStyle, type PhotoFrame } from './frames';

/**
 * Datový model. Všechny souřadnice jsou v „jednotkách plátna“:
 * jeden snímek je vždy 1080 jednotek široký, takže export je 1:1 s pixely.
 * Dokument se nikdy nemění na místě – každá úprava vrací nový objekt,
 * díky tomu je historie (zpět/znovu) jen seznam referencí.
 */
import { INK } from './theme';

export const FRAME_W = 1080;
export const MIN_FRAMES = 1;
export const MAX_FRAMES = 20;

export type Ratio = '3:4' | '9:16' | '4:5' | '1:1' | '4:3' | '16:9' | '5:4';

/** Výška snímku při šířce 1080. */
const HEIGHT: Record<Ratio, number> = { '3:4': 1440, '9:16': 1920, '4:5': 1350, '1:1': 1080, '4:3': 810, '16:9': 608, '5:4': 864 };
/** Nabídka formátů v pořadí důležitosti; výchozí je na výšku. */
export const FORMATS: { up: Ratio; wide: Ratio; use: string }[] = [
  { up: '3:4', wide: '4:3', use: 'Příspěvek' },
  { up: '9:16', wide: '16:9', use: 'Stories' },
  { up: '4:5', wide: '5:4', use: 'Příspěvek' },
  { up: '1:1', wide: '1:1', use: 'Čtverec' },
];
export type Mask = 'rect' | 'circle' | 'arch';
export type Align = 'left' | 'center' | 'right';
export type FontId =
  | 'cesta' | 'podpis' | 'neha' | 'pero' | 'zavoj' | 'magazin' | 'moda' | 'salon' | 'vanek' | 'cista'
  | 'plakat' | 'uder' | 'titul' | 'siroka' | 'oblouk' | 'blok' | 'zlom'
  | 'rukopis' | 'vzkaz' | 'skica' | 'stetec' | 'grotesk' | 'kniha' | 'elite' | 'stroj' | 'redakce';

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
  /** narovnání a otočení obsahu uvnitř rámečku (radiány), zrcadlení */
  ct?: number;
  fx?: boolean;
  fy?: boolean;
  /** filtr s intenzitou 0–1 a nad ním ruční úpravy; bez nich se kreslí originál */
  flt?: { id: string; k: number };
  adj?: Adjust;
  /** styl: zaoblení a rámeček v jednotkách plátna, stín a průhlednost 0–1 */
  r?: number;
  bw?: number;
  bc?: string;
  sh?: number;
  op?: number;
  /** okraj filmu, instantní rámeček apod.; fotka je pak vidět jen v jeho okně */
  frm?: PhotoFrame;
  /** datum svítící v rohu fotky, RRRR-MM-DD nebo i s THH:MM; `clock` = ukázat i čas (za datem, před ním), nebo jen čas */
  date?: string;
  dateAs?: DateStyle;
  clock?: Clock;
  /** video místo fotky; `asset` pak nese i jeho náhled */
  video?: VideoClip;
  /** mřížka, do které fotka patří; pozici a velikost pak určuje ona */
  grid?: string;
  /** fotka na pozadí: vyplňuje celý svůj snímek a leží pod rozvržením */
  back?: boolean;
  /** barva prázdného rámečku */
  tint?: string;
}

/** Instagram bere v carouselu video do 60 sekund. */
export const MAX_CLIP = 60;

/** Střih v sekundách od začátku souboru. Zvuk má na snímku nejvýš jedno video. */
export interface VideoClip { dur: number; in: number; out: number; audio: boolean; mute: boolean }

/** Všechny hodnoty −1 až 1, 0 = beze změny (efekty od `vig` dál 0 až 1). */
export interface Adjust {
  bri?: number; con?: number; sat?: number; tmp?: number; hi?: number; lo?: number; fade?: number;
  vig?: number; blur?: number; gr?: number; /** velikost zrna 0–1 */ grs?: number; scr?: number; dust?: number; leak?: number;
}

/** Strom rozvržení: `r` = řádky pod sebou, `c` = sloupce vedle sebe, `l` = vrstva s fotkou. */
export type Tree = { l: string } | { d: 'r' | 'c'; w: number[]; k: Tree[] };

export interface Grid {
  id: string;
  frame: number;
  tree: Tree;
  gap: number;
  margin: number;
  /** místo navíc po stranách, nahoře a dole */
  pad?: { x: number; t: number; b: number };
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
  /** podklad: jeden blok, nebo pás pod každým řádkem; `r` je zaoblení 0–1 */
  bg?: { kind: 'blok' | 'radky'; c: string; op: number; r: number };
  /** stín 0–1 a jeho barva; světlá dělá záři kolem písmen */
  sh?: number;
  shc?: string;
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

/** Přechod mezi snímky v Reelu. */
export type Cut = 'svenk' | 'prolnuti' | 'strih';

export interface Doc {
  /** podle čeho se nabídne export a náhled ovládacích prvků */
  kind?: 'post' | 'story' | 'reel';
  /** Reel: kolik sekund má snímek bez videa a jak se střídají */
  reel?: { sec: number; cut: Cut };
  ratio: Ratio;
  frames: number;
  bg: string;
  layers: Layer[];
  grids: Grid[];
}

export interface Project {
  id: string;
  name: string;
  created: number;
  updated: number;
  doc: Doc;
}

/** Fotka, jejíž místo určuje snímek: posouvá a zvětšuje se jen výřez, ne rámeček. */
export const fixed = (l: Layer): l is PhotoLayer => l.type === 'photo' && (!!l.grid || !!l.back);

export const frameH = (ratio: Ratio): number => HEIGHT[ratio];
export const stripW = (doc: Doc): number => doc.frames * FRAME_W;

export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function emptyDoc(ratio: Ratio, frames: number): Doc {
  return { ratio, frames, bg: '#FFFFFF', layers: [], grids: [] };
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

/** Měřítko, při kterém (i natočený) obsah přesně pokryje rámeček. */
export function coverScale(l: PhotoLayer): number {
  const c = Math.abs(Math.cos(l.ct ?? 0)), s = Math.abs(Math.sin(l.ct ?? 0));
  const p = paneOf(l);
  return Math.max((p.w * c + p.h * s) / l.iw, (p.w * s + p.h * c) / l.ih);
}

/** Výřez nikdy neodkryje prázdné místo uvnitř rámečku, ani když je fotka natočená. */
export function clampCrop(l: PhotoLayer): PhotoLayer {
  const cz = clamp(l.cz, 1, 8);
  if (!l.iw || !l.ih) return { ...l, cx: 0, cy: 0, cz };
  const k = coverScale(l) * cz, a = l.ct ?? 0, c = Math.cos(a), s = Math.sin(a), p = paneOf(l);
  const bx = (p.w * Math.abs(c) + p.h * Math.abs(s)) / 2, by = (p.w * Math.abs(s) + p.h * Math.abs(c)) / 2;
  const mx = Math.max(0, (l.iw * k) / 2 - bx), my = Math.max(0, (l.ih * k) / 2 - by);
  // posun se omezuje v osách fotky, ne rámečku
  const x = l.cx * p.w, y = l.cy * p.h;
  const u = clamp(x * c + y * s, -mx, mx), v = clamp(-x * s + y * c, -my, my);
  return { ...l, cz, cx: (u * c - v * s) / p.w, cy: (u * s + v * c) / p.h };
}

/** Změní rozměr rámečku a nechá obsah, pokud to jde, stát na místě. */
export function resizeBox(l: PhotoLayer, x: number, y: number, w: number, h: number): PhotoLayer {
  const next = { ...l, x, y, w, h };
  if (!l.iw) return next;
  const k = coverScale(l) * l.cz, a = -l.rot, c = Math.cos(a), s = Math.sin(a);
  const dx = x - l.x, dy = y - l.y, p = paneOf(l), q = paneOf(next);
  return clampCrop({
    ...next, cz: k / coverScale(next),
    cx: (p.x + l.cx * p.w - (dx * c - dy * s) - q.x) / q.w, cy: (p.y + l.cy * p.h - (dx * s + dy * c) - q.y) / q.h,
  });
}

/** Vloží do rámečku jinou fotku nebo video; styl a úpravy zůstanou. */
export function putPhoto(l: PhotoLayer, p: PhotoLayer): PhotoLayer {
  return { ...l, asset: p.asset, iw: p.iw, ih: p.ih, video: p.video, cx: 0, cy: 0, cz: 1, ct: 0, fx: false, fy: false };
}

export const newPhoto = (asset: string, iw: number, ih: number): PhotoLayer => ({
  id: uid(), type: 'photo', x: 0, y: 0, w: iw, h: ih, rot: 0, mask: 'rect', asset, iw, ih, cx: 0, cy: 0, cz: 1,
});

export const REEL_DEFAULT: { sec: number; cut: Cut } = { sec: 3, cut: 'svenk' };

export function newText(doc: Doc, text: string, x: number): TextLayer {
  return {
    id: uid(), type: 'text', text, font: 'grotesk', size: 110,
    color: isDark(doc.bg) ? '#FFFFFF' : INK,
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
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'svenk'
  );
}

/** 1 snímek, 2 snímky, 5 snímků */
export function plural(n: number, one: string, few: string, many: string): string {
  return `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;
}
export const framesLabel = (n: number): string => plural(n, 'snímek', 'snímky', 'snímků');
