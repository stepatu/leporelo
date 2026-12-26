/** Čistá geometrie bez DOM: ohraničení, zásahy, gesta a přichytávání. */
export interface Pt { x: number; y: number }
export interface Box { l: number; t: number; r: number; b: number }
export interface Placed { x: number; y: number; rot: number }

const TAU = Math.PI * 2;

export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const angle = (a: Pt, b: Pt): number => Math.atan2(b.y - a.y, b.x - a.x);

/** Úhel v rozsahu (-π, π]. */
export function normAngle(a: number): number {
  const r = ((a % TAU) + TAU) % TAU;
  return r > Math.PI ? r - TAU : r;
}

export function rotate(p: Pt, a: number): Pt {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Osově zarovnané ohraničení otočeného obdélníku. */
export function boundsOf(p: Placed, w: number, h: number): Box {
  const c = Math.abs(Math.cos(p.rot)), s = Math.abs(Math.sin(p.rot));
  const hw = (w * c + h * s) / 2, hh = (w * s + h * c) / 2;
  return { l: p.x - hw, r: p.x + hw, t: p.y - hh, b: p.y + hh };
}

export const overlaps = (a: Box, b: Box): boolean => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** Leží bod v otočeném obdélníku? `minSize` zvětší malé vrstvy, aby šly trefit prstem. */
export function hits(pt: Pt, p: Placed, w: number, h: number, minSize = 0): boolean {
  const q = rotate({ x: pt.x - p.x, y: pt.y - p.y }, -p.rot);
  return Math.abs(q.x) <= Math.max(w, minSize) / 2 && Math.abs(q.y) <= Math.max(h, minSize) / 2;
}

/** Úhel přichycený k násobkům 90°. */
export function snapAngle(a: number, tol = (3 * Math.PI) / 180): { rot: number; snapped: boolean } {
  const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(a - q) <= tol ? { rot: normAngle(q), snapped: true } : { rot: normAngle(a), snapped: false };
}

/**
 * Gesto dvěma prsty: z počáteční a aktuální dvojice bodů spočítá nový střed,
 * poměr zvětšení a otočení tak, aby obsah zůstal pod prsty.
 */
export function pinch(
  start: Placed, a0: Pt, b0: Pt, a1: Pt, b1: Pt, opts: { rotate: boolean; minK?: number; maxK?: number },
): { x: number; y: number; rot: number; k: number; snapped: boolean } {
  const d0 = Math.max(1e-6, dist(a0, b0));
  const k = Math.min(opts.maxK ?? Infinity, Math.max(opts.minK ?? 0, dist(a1, b1) / d0));
  const raw = opts.rotate ? start.rot + normAngle(angle(a1, b1) - angle(a0, b0)) : start.rot;
  const { rot, snapped } = opts.rotate ? snapAngle(raw) : { rot: start.rot, snapped: false };
  const m0 = mid(a0, b0), m1 = mid(a1, b1);
  const v = rotate({ x: start.x - m0.x, y: start.y - m0.y }, rot - start.rot);
  return { x: m1.x + v.x * k, y: m1.y + v.y * k, rot, k, snapped };
}

/** Najde nejmenší posun, který srovná hranu nebo střed s některou vodicí čarou. */
export function snapAxis(
  anchors: number[], lines: number[], tol: number,
): { d: number; line: number | null } {
  let best = tol, d = 0, line: number | null = null;
  for (const a of anchors) {
    for (const g of lines) {
      const diff = g - a;
      if (Math.abs(diff) < best - 1e-9) { best = Math.abs(diff); d = diff; line = g; }
    }
  }
  return { d, line };
}

export function snapMove(box: Box, xs: number[], ys: number[], tol: number) {
  const sx = snapAxis([box.l, (box.l + box.r) / 2, box.r], xs, tol);
  const sy = snapAxis([box.t, (box.t + box.b) / 2, box.b], ys, tol);
  return { dx: sx.d, dy: sy.d, gx: sx.line, gy: sy.line };
}
