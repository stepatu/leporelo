/** Rozvržení fotek na snímku: strom řádků a sloupců. Čisté funkce bez DOM. */
import type { Box } from './geometry';
import {
  clampCrop, fixed, frameH, FRAME_W, putPhoto, uid, type Doc, type Grid, type Layer, type PhotoLayer, type Tree,
} from './model';
import { TINTS } from './theme';

export const MAX_CELLS = 16;

/**
 * Nabídka rozvržení podle počtu fotek. Zápis: číslo = váha jedné fotky,
 * r(…) řádky pod sebou, c(…) sloupce vedle sebe, `3*c(1,1)` skupina s váhou 3.
 */
const CATALOG: Record<number, string[]> = {
  1: ['1'],
  2: ['c(1,1)', 'r(1,1)', 'r(2,1)', 'r(1,2)', 'c(2,1)', 'c(1,2)'],
  3: ['r(1,c(1,1))', 'c(1,r(1,1))', 'c(r(1,1),1)', 'r(c(1,1),1)', 'c(1,1,1)', 'r(1,1,1)', 'r(3,2*c(1,1))', 'r(2*c(1,1),3)', 'r(1,2,1)', 'c(2,r(1,1))'],
  4: ['r(1,1,c(1,1))', 'r(c(1,1),1,1)', 'r(1,c(1,1),1)', 'r(c(1,1),c(1,1))', 'r(1,c(1,1,1))', 'r(c(1,1,1),1)', 'c(1,r(1,1,1))',
    'c(r(1,1,1),1)', 'c(r(2,1),r(1,2))', 'c(r(1,2),r(2,1))', 'r(c(1,2),c(2,1))', 'r(c(2,1),c(1,2))', 'r(1,1,1,1)', 'c(1,1,1,1)', 'r(2,c(1,1,1))', 'r(c(1,1,1),2)'],
  5: ['r(c(1,1),c(1,1,1))', 'r(c(1,1,1),c(1,1))', 'r(1,1,1,1,1)', 'c(1,1,1,1,1)', 'r(1,c(1,1),c(1,1))', 'r(c(1,1),1,c(1,1))', 'r(c(1,1),c(1,1),1)', 'r(1,1,c(1,1,1))', 'r(3*c(1,1),2*c(1,1,1))', 'r(2*c(1,1,1),3*c(1,1))',
    'c(r(1,1),r(1,1,1))', 'c(r(1,1,1),r(1,1))', 'r(2,3*c(1,r(1,1)),2)'],
  6: ['r(c(1,1,1),c(1,1,1))', 'r(c(1,1),c(1,1),c(1,1))', 'r(1,1,c(1,1),c(1,1))', 'r(3,3*c(1,1),2*c(1,1,1))', 'r(c(1,1),1,c(1,1,1))', 'r(2*c(1,r(1,1)),c(1,1,1))',
    'c(r(1,2,1),r(2,1,2))', 'r(1,c(1,1),1,c(1,1))'],
  7: ['r(1,c(1,1),c(1,1),c(1,1))', 'r(3,2*c(1,1,1),2*c(1,1,1))', 'r(3*c(1,1),2*c(1,1,1),3*c(1,1))', 'r(c(1,1),1,c(1,1),c(1,1))', 'c(r(1,1,1),r(1,1,1,1))', 'r(c(1,1,1),c(1,1,1,1))'],
  8: ['r(c(1,1),c(1,1),c(1,1),c(1,1))', 'r(c(1,1,1,1),c(1,1,1,1))', 'r(3*c(1,1),2*c(1,1,1),2*c(1,1,1))', 'r(2*c(1,1,1),3*c(1,1),2*c(1,1,1))', 'r(3,3*c(1,1),3*c(1,1),2*c(1,1,1))', 'c(r(1,1,1),r(1,1),r(1,1,1))'],
  9: ['r(c(1,1,1),c(1,1,1),c(1,1,1))', 'r(3,3*c(1,1),2*c(1,1,1),2*c(1,1,1))', 'r(3*c(1,1),3*c(1,1),3*c(1,1),2*c(1,1,1))', 'r(3*c(1,1),2*c(1,1,1),3*c(1,1),3*c(1,1))'],
};

/** Pravidelná mřížka: `n` fotek po `per` v řadě, zbytek se rozdělí rovnoměrně. */
const rows = (n: number, per: number): string => {
  const k = Math.ceil(n / per);
  return `r(${Array.from({ length: k }, (_, i) => `c(${Array(Math.floor(n / k) + (i < n % k ? 1 : 0)).fill(1).join(',')})`).join(',')})`;
};

/** Rozvržení pro daný počet fotek. Na šířku se řádky a sloupce prohodí. */
export function catalog(n: number, aspect: number): string[] {
  const list = CATALOG[Math.max(1, n)] ?? [4, 3, ...(n <= 12 ? [2] : [])].map((per) => rows(Math.min(MAX_CELLS, n), per));
  const swap = (s: string) => s.replace(/[rc]/g, (x) => (x === 'r' ? 'c' : 'r'));
  return aspect > 1.05 ? list.map(swap) : list;
}

/** Rozebere zápis na strom; listy se jmenují '0', '1', … v pořadí čtení. */
export function parse(src: string): Tree {
  const tok = src.match(/[rc]|[(),*]|\d+(?:\.\d+)?/g) ?? [];
  let at = 0, leaf = 0;
  const node = (): { w: number; t: Tree } => {
    let w = 1;
    if (/\d/.test(tok[at])) {
      w = Number(tok[at++]);
      if (tok[at] !== '*') return { w, t: { l: String(leaf++) } };
      at++;
    }
    const d = tok[at++] as 'r' | 'c', kids: { w: number; t: Tree }[] = [];
    do { at++; kids.push(node()); } while (tok[at] === ',');
    at++;
    return { w, t: { d, w: kids.map((k) => k.w), k: kids.map((k) => k.t) } };
  };
  return node().t;
}

export const leaves = (t: Tree): string[] => ('l' in t ? [t.l] : t.k.flatMap(leaves));
export const mapLeaves = (t: Tree, fn: (id: string) => string): Tree =>
  'l' in t ? { l: fn(t.l) } : { ...t, k: t.k.map((k) => mapLeaves(k, fn)) };

/** Odebere fotku; sousedé si její místo rozdělí. */
export function dropLeaf(t: Tree, id: string): Tree | null {
  if ('l' in t) return t.l === id ? null : t;
  const k: Tree[] = [], w: number[] = [];
  t.k.forEach((kid, i) => {
    const next = dropLeaf(kid, id);
    if (next) { k.push(next); w.push(t.w[i]); }
  });
  if (!k.length) return null;
  return k.length === 1 ? k[0] : k.length === t.k.length && k.every((x, i) => x === t.k[i]) ? t : { d: t.d, w, k };
}

export interface Divider { path: number[]; i: number; d: 'r' | 'c'; x: number; y: number; len: number }

/** Obdélníky jednotlivých fotek a dělicí čáry mezi nimi, v celých jednotkách plátna. */
export function measure(g: Pick<Grid, 'tree' | 'gap' | 'margin' | 'pad'>, W: number, H: number, x0 = 0): { rects: Map<string, Box>; dividers: Divider[] } {
  const rects = new Map<string, Box>(), dividers: Divider[] = [], R = Math.round;
  const walk = (t: Tree, b: Box, path: number[]) => {
    if ('l' in t) { rects.set(t.l, b); return; }
    const row = t.d === 'r', from = row ? b.t : b.l, size = (row ? b.b - b.t : b.r - b.l) - g.gap * (t.k.length - 1);
    const sum = t.w.reduce((a, v) => a + v, 0);
    let acc = 0;
    t.k.forEach((kid, i) => {
      const a = R(from + (size * acc) / sum + i * g.gap);
      acc += t.w[i];
      const z = R(from + (size * acc) / sum + i * g.gap);
      walk(kid, row ? { ...b, t: a, b: z } : { ...b, l: a, r: z }, [...path, i]);
      if (i < t.k.length - 1) {
        const mid = z + g.gap / 2;
        dividers.push(row
          ? { path, i, d: 'r', x: (b.l + b.r) / 2, y: mid, len: b.r - b.l }
          : { path, i, d: 'c', x: mid, y: (b.t + b.b) / 2, len: b.b - b.t });
      }
    });
  };
  const p = g.pad ?? { x: 0, t: 0, b: 0 };
  walk(g.tree, { l: x0 + g.margin + p.x, r: x0 + W - g.margin - p.x, t: g.margin + p.t, b: H - g.margin - p.b }, []);
  return { rects, dividers };
}

/** Posune dělicí čáru; u stejně velkých sousedů se přichytí. */
export function moveDivider(g: Grid, div: Divider, delta: number, W: number, H: number, tol = 0): { grid: Grid; even: boolean } {
  let even = false;
  const go = (t: Tree, path: number[], size: { w: number; h: number }): Tree => {
    if ('l' in t) return t;
    const along = (t.d === 'r' ? size.h : size.w) - g.gap * (t.k.length - 1);
    const unit = along / t.w.reduce((a, v) => a + v, 0);
    if (path.length) {
      const [p, ...rest] = path, part = t.w[p] * unit;
      return { ...t, k: t.k.map((k, i) => (i === p ? go(k, rest, t.d === 'r' ? { w: size.w, h: part } : { w: part, h: size.h }) : k)) };
    }
    const a = t.w[div.i] * unit, both = a + t.w[div.i + 1] * unit, min = Math.min(110, both * 0.3);
    let next = Math.min(both - min, Math.max(min, a + delta));
    if (Math.abs(next - both / 2) < tol) { next = both / 2; even = true; }
    const w = t.w.slice();
    w[div.i] = next / unit;
    w[div.i + 1] = (both - next) / unit;
    return { ...t, w };
  };
  return { grid: { ...g, tree: go(g.tree, div.path, { w: W - 2 * g.margin, h: H - 2 * g.margin }) }, even };
}

// ---------- automatické rozvržení ----------

/** Váhy podle poměrů stran, aby se z fotek ořízlo co nejméně. Vrací i výsledný poměr celku. */
function natural(t: Tree, aspect: (id: string) => number): { t: Tree; a: number } {
  if ('l' in t) return { t, a: aspect(t.l) };
  const kids = t.k.map((k) => natural(k, aspect));
  const raw = kids.map((k) => (t.d === 'c' ? k.a : 1 / k.a));
  // žádná fotka nesmí vyjít jako proužek
  const mean = raw.reduce((s, v) => s + v, 0) / raw.length;
  const w = raw.map((v) => Math.min(mean * 1.9, Math.max(mean * 0.55, v)));
  const sum = raw.reduce((s, v) => s + v, 0);
  return { t: { d: t.d, w: w.map((v) => Math.round((v / mean) * 1000) / 1000), k: kids.map((k) => k.t) }, a: t.d === 'c' ? sum : 1 / sum };
}

/** Přiřadí fotky k polím tak, aby naležato přišlo naležato a pořadí jinak zůstalo. */
function assign(cells: number[], photos: number[]): number[] {
  const by = (list: number[]) => list.map((a, i) => ({ a: Math.round(Math.log(a) * 8), i })).sort((p, q) => p.a - q.a || p.i - q.i);
  const c = by(cells), p = by(photos), out = new Array<number>(cells.length).fill(-1);
  p.forEach((ph, i) => { if (c[i]) out[c[i].i] = ph.i; });
  // mezi stejně tvarovanými poli nech fotky v pořadí, v jakém byly vybrané
  const groups = new Map<number, number[]>();
  c.forEach((x) => groups.set(x.a, [...(groups.get(x.a) ?? []), x.i]));
  for (const g of groups.values()) {
    const at = g.slice().sort((x, y) => x - y), who = at.map((x) => out[x]).sort((x, y) => (x < 0 ? 1 : y < 0 ? -1 : x - y));
    at.forEach((x, i) => { out[x] = who[i]; });
  }
  return out;
}

const aspects = (t: Tree, W: number, H: number, gap: number, margin: number): number[] => {
  const { rects } = measure({ tree: t, gap, margin }, W, H);
  return leaves(t).map((id) => { const b = rects.get(id)!; return (b.r - b.l) / Math.max(1, b.b - b.t); });
};

export interface AutoOpts { W: number; H: number; gap: number; margin: number; avoid?: string; pick?: number }

/** Vybere rozvržení, které z fotek ořízne nejméně; `pick` dá další v pořadí. Listy jsou indexy fotek. */
export function autoTree(photos: number[], o: AutoOpts): { tree: Tree; src: string } {
  const all: { tree: Tree; src: string; cost: number }[] = [];
  for (const src of catalog(photos.length, o.W / o.H)) {
    const base = parse(src);
    let best: { tree: Tree; src: string; cost: number } | null = null;
    const orders = [photos.map((_, i) => i), assign(aspects(base, o.W, o.H, o.gap, o.margin), photos)];
    for (const order of orders) {
      const named = mapLeaves(base, (id) => String(order[Number(id)]));
      const { t } = natural(named, (id) => photos[Number(id)]);
      const { rects } = measure({ tree: t, gap: o.gap, margin: o.margin }, o.W, o.H);
      let crop = 0, lo = Infinity, hi = 0;
      for (const [id, b] of rects) {
        const w = b.r - b.l, h = b.b - b.t;
        crop += Math.abs(Math.log(w / h / photos[Number(id)]));
        lo = Math.min(lo, w * h);
        hi = Math.max(hi, w * h);
      }
      const cost = crop / photos.length + 0.12 * Math.log(hi / lo) + (shape(t) === o.avoid ? 0.16 : 0);
      if (!best || cost < best.cost - 1e-6) best = { tree: t, src, cost };
    }
    all.push(best!);
  }
  all.sort((a, b) => a.cost - b.cost);
  return all[(o.pick ?? 0) % Math.min(all.length, 6)];
}

/** Tvar stromu bez vah – podle něj se pozná, že se rozvržení opakuje. */
export const shape = (t: Tree): string => ('l' in t ? '1' : `${t.d}(${t.k.map(shape).join(',')})`);

/** Odpovídá mřížka přesně položce z nabídky? */
export function sameLayout(a: Tree, b: Tree): boolean {
  if ('l' in a || 'l' in b) return 'l' in a && 'l' in b;
  const sa = a.w.reduce((x, y) => x + y, 0), sb = b.w.reduce((x, y) => x + y, 0);
  return a.d === b.d && a.k.length === b.k.length && a.w.every((w, i) => Math.abs(w / sa - b.w[i] / sb) < 0.012)
    && a.k.every((k, i) => sameLayout(k, b.k[i]));
}

// ---------- práce s dokumentem ----------

export const gridAt = (doc: Doc, frame: number): Grid | undefined => doc.grids.find((g) => g.frame === frame);

export const emptySlot = (i = 0): PhotoLayer => ({
  id: uid(), type: 'photo', x: 0, y: 0, w: 10, h: 10, rot: 0, mask: 'rect', asset: null,
  iw: 0, ih: 0, cx: 0, cy: 0, cz: 1, tint: TINTS[i % TINTS.length],
});

/** Přepočítá pozice všech fotek v mřížkách a uklidí odkazy na smazané vrstvy. */
export function syncGrids(doc: Doc): Doc {
  const H = frameH(doc.ratio), alive = new Set(doc.layers.map((l) => l.id));
  const place = new Map<string, { b: Box; grid: string }>();
  const grids: Grid[] = [];
  for (const g of doc.grids) {
    let tree: Tree | null = g.tree;
    for (const id of leaves(g.tree)) if (!alive.has(id) && tree) tree = dropLeaf(tree, id);
    if (!tree) continue;
    const next = tree === g.tree ? g : { ...g, tree };
    grids.push(next);
    for (const [id, b] of measure(next, FRAME_W, H, g.frame * FRAME_W).rects) place.set(id, { b, grid: g.id });
  }
  const layers = doc.layers.map((l): Layer => {
    if (l.type !== 'photo') return l;
    const p = place.get(l.id);
    if (l.back) return fillFrame(doc, l);
    if (!p) return l.grid ? { ...l, grid: undefined } : l;
    const w = Math.max(1, p.b.r - p.b.l), h = Math.max(1, p.b.b - p.b.t), x = (p.b.l + p.b.r) / 2, y = (p.b.t + p.b.b) / 2;
    if (l.x === x && l.y === y && l.w === w && l.h === h && l.grid === p.grid && !l.rot) return l;
    return clampCrop({ ...l, x, y, w, h, rot: 0, grid: p.grid });
  });
  // pozadí je vždy úplně vespod
  const back = layers.filter((l) => l.type === 'photo' && l.back), under = back.every((l, i) => layers[i] === l);
  return { ...doc, grids, layers: under ? layers : [...back, ...layers.filter((l) => !back.includes(l))] };
}

function fillFrame(doc: Doc, l: PhotoLayer): PhotoLayer {
  const f = Math.min(doc.frames - 1, Math.max(0, Math.floor(l.x / FRAME_W))), box = { x: (f + 0.5) * FRAME_W, y: frameH(doc.ratio) / 2, w: FRAME_W, h: frameH(doc.ratio), rot: 0 };
  return l.x === box.x && l.y === box.y && l.w === box.w && l.h === box.h && !l.rot && !l.grid ? l : clampCrop({ ...l, ...box, grid: undefined });
}

export const backAt = (doc: Doc, frame: number): PhotoLayer | undefined =>
  doc.layers.find((l): l is PhotoLayer => l.type === 'photo' && !!l.back && Math.floor(l.x / FRAME_W) === frame);

/** Dá fotku na pozadí snímku, nebo vymění tu, která tam už je; vzhled pozadí zůstane. */
export function setBack(doc: Doc, frame: number, p: PhotoLayer): Doc {
  const old = backAt(doc, frame);
  if (old) return { ...doc, layers: doc.layers.map((l) => (l === old ? clampCrop(putPhoto(old, p)) : l)) };
  return syncGrids({ ...doc, layers: [{ ...p, back: true, x: (frame + 0.5) * FRAME_W }, ...doc.layers] });
}

export const setGrid = (doc: Doc, g: Grid): Doc =>
  syncGrids({ ...doc, grids: doc.grids.some((x) => x.id === g.id) ? doc.grids.map((x) => (x.id === g.id ? g : x)) : [...doc.grids, g] });

/** Snímek, na který vrstva patří: u mřížky její, jinak podle středu. */
export function frameOf(doc: Doc, l: Layer): number {
  const g = l.type === 'photo' && l.grid ? doc.grids.find((x) => x.id === l.grid) : undefined;
  return g ? g.frame : Math.min(doc.frames - 1, Math.max(0, Math.floor(l.x / FRAME_W)));
}

/** Fotky snímku v pořadí čtení; panoramata přes víc snímků se nepočítají. */
export function framePhotos(doc: Doc, frame: number): PhotoLayer[] {
  const g = gridAt(doc, frame), order = g ? leaves(g.tree) : [];
  const rank = (l: PhotoLayer) => { const i = order.indexOf(l.id); return i < 0 ? 1e6 + l.y * 10 + l.x / 100 : i; };
  return doc.layers
    .filter((l): l is PhotoLayer => l.type === 'photo' && !!l.asset && !l.back && frameOf(doc, l) === frame && (!!l.grid || l.w <= FRAME_W * 1.15))
    .sort((a, b) => rank(a) - rank(b));
}

/**
 * Rozloží fotky na snímku. `src` je zápis z katalogu, bez něj se vybere automaticky.
 * Přebytečná pole zůstanou prázdná, přebytečné fotky z dokumentu zmizí.
 */
export function layoutFrame(doc: Doc, frame: number, photos: PhotoLayer[], src?: string, auto: { avoid?: string; pick?: number; edge?: Pick<Grid, 'gap' | 'margin' | 'pad'> } = {}): Doc {
  const old = gridAt(doc, frame), like = old ?? doc.grids[doc.grids.length - 1];
  const { edge, ...how } = auto, { gap = 0, margin = 0, pad } = edge ?? like ?? {};
  const W = FRAME_W - 2 * (pad?.x ?? 0), H = frameH(doc.ratio) - (pad?.t ?? 0) - (pad?.b ?? 0);
  const used = photos.slice(0, MAX_CELLS), ratios = used.map((p) => p.iw / p.ih);
  const cells: PhotoLayer[] = [];
  let tree: Tree;
  if (!src) {
    if (!used.length) return doc;
    tree = mapLeaves(autoTree(ratios, { W, H, gap, margin, ...how }).tree, (i) => used[Number(i)].id);
    cells.push(...used);
  } else {
    const base = parse(src), n = leaves(base).length, fit = used.slice(0, n);
    const who = assign(aspects(base, W, H, gap, margin), fit.map((p) => p.iw / p.ih));
    // při nedostatku fotek obsaď pole v pořadí čtení
    const order = fit.length === n ? who : Array.from({ length: n }, (_, i) => (i < fit.length ? i : -1));
    const byLeaf = order.map((p, i) => (p >= 0 ? fit[p] : emptySlot(i)));
    tree = mapLeaves(base, (i) => byLeaf[Number(i)].id);
    cells.push(...byLeaf);
  }
  const g: Grid = { id: old?.id ?? uid(), frame, tree, gap, margin, ...(pad ? { pad } : {}) };
  const gone = new Set([...(old ? leaves(old.tree) : []), ...photos.map((p) => p.id)]);
  const rest = doc.layers.filter((l) => !gone.has(l.id));
  // mřížky leží pod texty a volnými fotkami
  let at = 0;
  rest.forEach((l, i) => { if (fixed(l)) at = i + 1; });
  const fresh = cells.map((c): PhotoLayer => ({ ...c, grid: g.id, rot: 0, mask: 'rect' }));
  return setGrid({ ...doc, layers: [...rest.slice(0, at), ...fresh, ...rest.slice(at)] }, g);
}

/** Prohodí dvě fotky mezi poli, klidně i na různých snímcích. */
export function swapCells(doc: Doc, a: string, b: string): Doc {
  if (a === b) return doc;
  const A = doc.layers.find((l) => l.id === a), B = doc.layers.find((l) => l.id === b);
  if (A?.type === 'photo' && B?.type === 'photo' && (A.back || B.back)) {
    // pozadí nemá místo v mřížce, proto se prohodí jen obsah i se vzhledem
    const into = (to: PhotoLayer, from: PhotoLayer): PhotoLayer => clampCrop({ ...from, id: to.id, x: to.x, y: to.y, w: to.w, h: to.h, rot: 0, grid: to.grid, back: to.back, mask: to.mask, r: to.r, cx: 0, cy: 0, cz: 1 });
    return { ...doc, layers: doc.layers.map((l) => (l === A ? into(A, B) : l === B ? into(B, A) : l)) };
  }
  const flip = (id: string) => (id === a ? b : id === b ? a : id);
  return syncGrids({ ...doc, grids: doc.grids.map((g) => ({ ...g, tree: mapLeaves(g.tree, flip) })) });
}

/** Vyjme fotku z mřížky; zůstane na místě jako volná vrstva navrchu mřížky. */
export function release(doc: Doc, id: string): Doc {
  const grids = doc.grids.flatMap((g) => { const tree = dropLeaf(g.tree, id); return tree ? [tree === g.tree ? g : { ...g, tree }] : []; });
  const l = doc.layers.find((x) => x.id === id);
  if (!l || l.type !== 'photo') return doc;
  const rest = doc.layers.filter((x) => x.id !== id);
  let at = 0;
  rest.forEach((x, i) => { if (fixed(x)) at = i + 1; });
  const free = { ...l, grid: undefined, back: undefined, ...(l.back ? { w: l.w * 0.72, h: l.h * 0.72 } : l.w > FRAME_W * 0.9 && l.h > frameH(doc.ratio) * 0.9 ? {} : { w: l.w * 1.06, h: l.h * 1.06 }) };
  return syncGrids({ ...doc, grids, layers: [...rest.slice(0, at), free, ...rest.slice(at)] });
}
