/** Operace nad celým dokumentem: vrstvy, formát, snímky. */
import { TINTS } from './theme';
import { upgradeLook } from './adjust';
import type { FontId } from './model';
import { frameFonts } from './frames';
import { boundsOf } from './geometry';
import { frameOf, gridAt, layoutFrame, mapLeaves, shape, syncGrids } from './grid';
import {
  clamp, clampCrop, fixed, frameH, FRAME_W, MAX_FRAMES, MIN_FRAMES, stripW, uid, type Doc, type Grid, type Layer, type PhotoLayer, type Ratio,
} from './model';

/** Projekty uložené starší verzí nemají mřížky a filtry mají zapsané v úpravách; písmo Mříž už není. */
/** Datum bývalo jedním z rámečků. */
const dated = (l: PhotoLayer): PhotoLayer => {
  // čas býval jen zapnutý, nebo vypnutý
  if ((l.clock as unknown) === true) return dated({ ...l, clock: 'after' });
  // podoba s rokem vpředu už není
  if ((l.dateAs as string) === 'rmd') return { ...l, dateAs: undefined };
  if (l.frm?.id !== 'datum') return l;
  const d = String(l.frm.n ?? 260101).padStart(6, '0');
  return { ...l, frm: undefined, date: `20${d.slice(0, 2)}-${d.slice(2, 4)}-${d.slice(4)}` };
};

export const normalize = (doc: Doc): Doc =>
  ({ ...doc, grids: doc.grids ?? [], layers: doc.layers.map((l) => (l.type === 'photo' ? dated(upgradeLook(l)) : l.type === 'text' && (l.font as string) === 'mriz' ? { ...l, font: 'elite' } : l)) });

export const removeLayer = (doc: Doc, id: string): Doc =>
  syncGrids({ ...doc, layers: doc.layers.filter((l) => l.id !== id) });

/** Kopie je vždy volná vrstva kousek vedle originálu. */
export function duplicateLayer(doc: Doc, id: string): { doc: Doc; id: string } | null {
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0) return null;
  const src = doc.layers[i];
  const copy: Layer = {
    ...src, id: uid(), x: clamp(src.x + 60, 0, stripW(doc)), y: clamp(src.y + 60, 0, frameH(doc.ratio)),
    ...(src.type === 'photo' ? { grid: undefined, back: undefined, ...(src.back ? { w: src.w * 0.6, h: src.h * 0.6 } : {}) } : {}),
  } as Layer;
  const inGrid = fixed(src);
  const layers = doc.layers.slice();
  layers.splice(inGrid ? layers.length : i + 1, 0, copy);
  return { doc: { ...doc, layers }, id: copy.id };
}

/** Změna formátu: mřížky se přepočítají, volné vrstvy zůstanou svisle vystředěné. */
export function setRatio(doc: Doc, ratio: Ratio): Doc {
  if (doc.ratio === ratio) return doc;
  const dy = (frameH(ratio) - frameH(doc.ratio)) / 2;
  return syncGrids({ ...doc, ratio, layers: doc.layers.map((l) => ({ ...l, y: l.y + dy })) });
}

/** Přečísluje snímky; vrstvy i mřížky se posunou s nimi. `null` = snímek mizí. */
function renumber(doc: Doc, frames: number, to: (f: number) => number | null): Doc {
  const layers: Layer[] = [];
  for (const l of doc.layers) {
    const f = frameOf(doc, l), n = to(f);
    if (n !== null) { layers.push(n === f ? l : { ...l, x: l.x + (n - f) * FRAME_W }); continue; }
    // široké panorama nesmaž jen proto, že má střed na mazaném snímku
    const w = l.type === 'text' ? 0 : l.w, h = l.type === 'text' ? 0 : l.h, b = boundsOf(l, w, h);
    if (b.r - b.l > FRAME_W * 1.5) layers.push(l);
  }
  const grids = doc.grids.flatMap((g) => { const n = to(g.frame); return n === null ? [] : [{ ...g, frame: n }]; });
  return syncGrids({ ...doc, frames, layers, grids });
}

export const insertFrame = (doc: Doc, at: number): Doc =>
  doc.frames >= MAX_FRAMES ? doc : renumber(doc, doc.frames + 1, (f) => (f >= at ? f + 1 : f));

export const deleteFrame = (doc: Doc, i: number): Doc =>
  doc.frames <= MIN_FRAMES ? doc : renumber(doc, doc.frames - 1, (f) => (f === i ? null : f > i ? f - 1 : f));

export function moveFrame(doc: Doc, from: number, to: number): Doc {
  const t = clamp(to, 0, doc.frames - 1);
  if (t === from) return doc;
  return renumber(doc, doc.frames, (f) => {
    if (f === from) return t;
    if (from < t) return f > from && f <= t ? f - 1 : f;
    return f >= t && f < from ? f + 1 : f;
  });
}

export function duplicateFrame(doc: Doc, i: number): Doc {
  if (doc.frames >= MAX_FRAMES) return doc;
  const d = insertFrame(doc, i + 1), names = new Map<string, string>(), gridNames = new Map<string, string>();
  const src = d.layers.filter((l) => frameOf(d, l) === i);
  for (const l of src) names.set(l.id, uid());
  const grids: Grid[] = d.grids.filter((g) => g.frame === i).map((g) => {
    const id = uid();
    gridNames.set(g.id, id);
    return { ...g, id, frame: i + 1, tree: mapLeaves(g.tree, (x) => names.get(x) ?? x) };
  });
  const copy = (l: Layer): Layer => ({
    ...l, id: names.get(l.id)!, x: l.x + FRAME_W, ...(l.type === 'photo' && l.grid ? { grid: gridNames.get(l.grid) } : {}),
  }) as Layer;
  // kopie hned nad originálem, aby zůstalo pořadí vrstev
  return syncGrids({ ...d, grids: [...d.grids, ...grids], layers: d.layers.flatMap((l) => (names.has(l.id) ? [l, copy(l)] : [l])) });
}

/** Je na snímku něco nakresleného? */
export const frameEmpty = (doc: Doc, i: number): boolean => !doc.layers.some((l) => frameOf(doc, l) === i);

/** Rozdělí počet fotek na co nejrovnoměrnější skupiny. */
export function groups(total: number, per: number): number[] {
  const n = Math.ceil(total / per);
  return Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));
}

/** Vloží fotky od snímku `start`, vždy `per` na jeden; chybějící snímky přidá. */
export function spread(doc: Doc, photos: PhotoLayer[], per: number, start: number, pick = 0): Doc {
  let d = doc, at = start, i = 0, avoid: string | undefined;
  for (const [n, size] of groups(photos.length, per).entries()) {
    if (at >= d.frames || !frameEmpty(d, at)) {
      if (d.frames >= MAX_FRAMES) break;
      d = insertFrame(d, Math.min(at, d.frames));
    }
    d = layoutFrame(d, at, photos.slice(i, i + size), undefined, { avoid, pick: pick ? pick + n : 0 });
    const g = gridAt(d, at);
    avoid = g && shape(g.tree);
    i += size;
    at++;
  }
  return d;
}

/** Samostatné fotky navrch snímku, trochu přes sebe. */
export function scatter(doc: Doc, photos: PhotoLayer[], frame: number): Doc {
  const H = frameH(doc.ratio), n = photos.length;
  const free = photos.map((p, i): PhotoLayer => {
    const k = Math.min((FRAME_W * (n > 1 ? 0.56 : 0.72)) / p.iw, (H * (n > 1 ? 0.42 : 0.66)) / p.ih), t = n > 1 ? i / (n - 1) - 0.5 : 0;
    return { ...p, grid: undefined, w: p.iw * k, h: p.ih * k, x: (frame + 0.5 + t * 0.36) * FRAME_W, y: H * (0.5 + t * 0.44) };
  });
  return { ...doc, layers: [...doc.layers, ...free] };
}

/** Panorama na výšku snímku, které pokračuje přes tolik snímků, kolik potřebuje. */
export function panorama(doc: Doc, p: PhotoLayer, frame: number): Doc {
  const H = frameH(doc.ratio), w = (H * p.iw) / p.ih, need = Math.ceil(w / FRAME_W - 0.08);
  let d = doc;
  while (d.frames < MAX_FRAMES && frame + need > d.frames) d = insertFrame(d, d.frames);
  const span = Math.min(need, d.frames - frame) * FRAME_W;
  const layer = clampCrop({ ...p, grid: undefined, w: span, h: H, x: frame * FRAME_W + span / 2, y: H / 2 });
  return { ...d, layers: [layer, ...d.layers] };
}

export const fontsOf = (doc: Doc): FontId[] => [...new Set(doc.layers.flatMap((l) => (l.type === 'text' ? [l.font] : l.type === 'photo' ? [...(l.date ? ['stroj' as const] : []), ...(l.frm ? frameFonts(l.frm.id) : [])] : [])))];

/** Všechno zůstane, jen místo fotek a videí jsou prázdná místa se stejným vzhledem. */
export const withoutPhotos = (doc: Doc): Doc => ({
  ...doc, layers: doc.layers.map((l, i): Layer => (l.type === 'photo' && l.asset
    ? { ...l, asset: null, iw: 0, ih: 0, cx: 0, cy: 0, cz: 1, ct: undefined, fx: undefined, fy: undefined, video: undefined, tint: l.tint ?? TINTS[i % TINTS.length] }
    : l)),
});
