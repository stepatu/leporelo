/**
 * Rámečky k fotkám: okraje filmu, zvětšeniny z temné komory a papírové rámečky.
 * Všechno je kresba, žádné obrázky; na okraji filmu jsou jen čísla políček a citlivost.
 * Nepravidelnosti vycházejí z id fotky, takže editor i export kreslí totéž.
 */
import { grainTile } from './develop';

type Ctx = CanvasRenderingContext2D;
export interface Inset { t: number; r: number; b: number; l: number }
/** okno pro fotku: posun středu a rozměr */
export interface Pane { x: number; y: number; w: number; h: number }
interface Brush { ctx: Ctx; w: number; h: number; u: number; p: Pane; rnd: () => number; wide: boolean; n: number }
export interface FrameDef { id: string; name: string; group: 'film' | 'komora' | 'papir'; inset: (wide: boolean) => Inset; draw: (b: Brush) => void }
/** `n` = číslo políčka na filmu */
export interface PhotoFrame { id: string; k: number; n?: number }

export const FRAME_GROUPS: { id: FrameDef['group']; label: string }[] = [{ id: 'film', label: 'Film' }, { id: 'komora', label: 'Okraje' }, { id: 'papir', label: 'Papír a instant' }];

/** černá na starém filmu není černá: hnědne a po kraji bledne */
const BLACK = '#0B0908', AMBER = '#EFA24A', RUST = '#D8733A', CREAM = '#E6DCC6';
const even = (v: number): Inset => ({ t: v, r: v, b: v, l: v });
/** kratší kraje a delší kraje; perforace běží podél delší strany */
const sides = (wide: boolean, long: number, short: number): Inset => (wide ? { t: long, b: long, l: short, r: short } : { t: short, b: short, l: long, r: long });

// ---------- kreslení ----------

type P = [number, number];
/** Plynulý náhodný průběh 0–1 po obvodu; na konci navazuje na začátek. */
function drift(len: number, rnd: () => number): (s: number) => number {
  const waves = [[210, 1], [58, 0.5], [17, 0.22]].map(([step, k]) => { const n = Math.max(3, Math.round(len / step)); return { n, k, v: Array.from({ length: n }, rnd) }; });
  const sum = waves.reduce((a, w) => a + w.k, 0);
  return (s) => waves.reduce((a, { n, k, v }) => { const t = (s / len) * n, i = Math.floor(t), f = t - i, e = f * f * (3 - 2 * f); return a + k * (v[i % n] + (v[(i + 1) % n] - v[i % n]) * e); }, 0) / sum;
}
/** Zaoblený obdélník, jehož hrana se jemně vlní dovnitř (`-1`) nebo na obě strany (`0`), nikdy ne schodovitě. */
function contour(x: number, y: number, w: number, h: number, r: number, amp: number, rnd: () => number, way: -1 | 0 = -1): P[] {
  const base: [number, number, number, number][] = [], step = 6;
  const line = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => { const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / step)); for (let i = 0; i < n; i++) base.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, nx, ny]); };
  const arc = (cx: number, cy: number, from: number) => { const n = Math.max(4, Math.round((r * 1.6) / step)); for (let i = 0; i < n; i++) { const a = from + ((Math.PI / 2) * i) / n; base.push([cx + r * Math.cos(a), cy + r * Math.sin(a), Math.cos(a), Math.sin(a)]); } };
  const X = x + w, Y = y + h, q = Math.PI / 2;
  line(x + r, y, X - r, y, 0, -1); arc(X - r, y + r, -q); line(X, y + r, X, Y - r, 1, 0); arc(X - r, Y - r, 0);
  line(X - r, Y, x + r, Y, 0, 1); arc(x + r, Y - r, q); line(x, Y - r, x, y + r, -1, 0); arc(x + r, y + r, 2 * q);
  const len = base.length * step, d = drift(len, rnd);
  return base.map(([bx, by, nx, ny], i) => { const o = amp * (way ? -d(i * step) : 2 * d(i * step) - 1); return [bx + nx * o, by + ny * o]; });
}
const trace = (ctx: Ctx, p: P[]): void => { p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
const hole = (ctx: Ctx, p: Pane, grow = -0.6): void => ctx.rect(p.x - p.w / 2 - grow, p.y - p.h / 2 - grow, p.w + 2 * grow, p.h + 2 * grow);
/** Plocha kolem okna. */
function border(b: Brush, color: string, outer: (ctx: Ctx) => void, inner: (ctx: Ctx) => void = (c) => hole(c, b.p)): void {
  b.ctx.fillStyle = color;
  b.ctx.beginPath();
  outer(b.ctx);
  inner(b.ctx);
  b.ctx.fill('evenodd');
}
const box = (b: Brush, r = 0) => (ctx: Ctx): void => ctx.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, r);

/** Okno se zaoblenými rohy. */
const inner = (p: Pane, r: number) => (ctx: Ctx): void => ctx.roundRect(p.x - p.w / 2 + 0.6, p.y - p.h / 2 + 0.6, p.w - 1.2, p.h - 1.2, r);

const scaleOf = (ctx: Ctx): number => { const m = ctx.getTransform(); return Math.hypot(m.a, m.b); };
interface Stock { colors?: [string, string]; r?: number; amp?: number; outer?: (ctx: Ctx) => void; fog?: string }
/**
 * Kousek filmu kolem fotky: vybledlý podklad se zrnem, měkká hrana okénka, světlo rozpité
 * do obrazu a prach. Vnější hrana je rovná, aby po stranách neprosvítalo pozadí.
 */
function film(b: Brush, o: Stock = {}): void {
  const { ctx, w, h, u, p, rnd } = b, amp = (o.amp ?? 0.0028) * u, gate = contour(p.x - p.w / 2 + 0.6, p.y - p.h / 2 + 0.6, p.w - 1.2, p.h - 1.2, (o.r ?? 0.012) * u, amp, rnd);
  const [c1, c2] = o.colors ?? ['#17110D', '#0C0908'], outer = o.outer ?? box(b);
  // okraj okénka vrhá do obrazu měkký teplý stín; kreslí se jen stín, samotný okraj je mimo výřez
  ctx.save();
  ctx.beginPath(); trace(ctx, gate); ctx.clip();
  for (const [size, a] of [[0.05, 0.42], [0.012, 0.6]]) {
    ctx.shadowColor = `rgba(40,18,8,${a})`;
    ctx.shadowBlur = size * u * scaleOf(ctx);
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.rect(-w, -h, 2 * w, 2 * h); trace(ctx, gate); ctx.fill('evenodd');
  }
  ctx.restore();

  const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  g.addColorStop(0, c1); g.addColorStop(0.45, c2); g.addColorStop(0.8, c2); g.addColorStop(1, c1);
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath(); outer(ctx); trace(ctx, gate); ctx.fill('evenodd');
  ctx.beginPath(); outer(ctx); trace(ctx, gate); ctx.clip('evenodd');
  // vybledlá místa
  for (let i = 0; i < 3; i++) {
    const side = Math.floor(rnd() * 4), t = rnd() - 0.5, x = side < 2 ? (side ? w / 2 : -w / 2) : t * w, y = side < 2 ? t * h : side === 2 ? -h / 2 : h / 2, R = u * (0.3 + rnd() * 0.4), q = ctx.createRadialGradient(x, y, 0, x, y, R);
    q.addColorStop(0, o.fog ?? 'rgba(120,64,32,.22)'); q.addColorStop(1, 'rgba(128,66,30,0)');
    ctx.fillStyle = q; ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha *= 0.085;
  ctx.fillStyle = ctx.createPattern(grainTile('mono', 3), 'repeat')!;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.restore();
  dust(b);
}

/** Prach, vlásky a jemné rýhy; víc jich je na okraji filmu než v obraze. */
function dust(b: Brush): void {
  const { ctx, w, h, u, p, rnd } = b;
  ctx.save();
  ctx.lineCap = 'round';
  const spot = (): P => { const side = Math.floor(rnd() * 4), t = rnd() - 0.5, d = rnd() ** 1.6 * 0.045 * u; return side === 0 ? [t * w, p.y - p.h / 2 + d - 0.012 * u] : side === 1 ? [t * w, p.y + p.h / 2 - d + 0.012 * u] : side === 2 ? [p.x - p.w / 2 + d - 0.01 * u, t * h] : [p.x + p.w / 2 - d + 0.01 * u, t * h]; };
  for (let i = 0; i < 26; i++) { const [x, y] = spot(), r = u * (0.0006 + rnd() ** 3 * 0.0019); ctx.fillStyle = `rgba(232,222,200,${0.16 + rnd() * 0.34})`; ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, 7); ctx.fill(); }
  for (let i = 0; i < 3; i++) {
    const [x, y] = spot(), a = rnd() * 6.28, L = u * (0.018 + rnd() * 0.035), c = (rnd() - 0.5) * L * 1.4;
    ctx.strokeStyle = `rgba(232,222,200,${0.18 + rnd() * 0.2})`;
    ctx.lineWidth = u * 0.0011;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + (Math.cos(a) * L) / 2 - Math.sin(a) * c, y + (Math.sin(a) * L) / 2 + Math.cos(a) * c, x + Math.cos(a) * L, y + Math.sin(a) * L); ctx.stroke();
  }
  ctx.restore();
}

/** Popisek vypálený na film světlem: teplý, kousek rozpitý a nestejně jasný. */
function print(ctx: Ctx, text: string, x: number, y: number, size: number, color = AMBER, turn = 0, align: CanvasTextAlign = 'left', alpha = 0.86): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.font = `600 ${size}px "Svenk Grotesk", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.fillStyle = ctx.shadowColor = color;
  ctx.shadowBlur = size * 0.55 * scaleOf(ctx);
  ctx.globalAlpha *= alpha;
  ctx.fillText(text, 0, 0);
  ctx.shadowBlur = 0;
  ctx.globalAlpha *= 0.4;
  ctx.fillText(text, size * 0.035, size * 0.03);
  ctx.restore();
}
/** Místo na okraji: `side` horní nebo levý (`-1`), dolní nebo pravý (`1`) delší kraj; `t` 0–1 podél něj, `off` od vnější hrany. */
const onEdge = (b: Brush, side: -1 | 1, t: number, off: number): [number, number, number] => (b.wide
  ? [-b.w / 2 + b.w * t, side * (b.h / 2 - off), 0] : [side * (b.w / 2 - off), -b.h / 2 + b.h * t, Math.PI / 2]);
function edge(b: Brush, text: string, side: -1 | 1, t: number, off: number, size: number, color = AMBER, alpha = 0.86): void {
  const [x, y, turn] = onEdge(b, side, t, off);
  print(b.ctx, text, x, y, size, color, turn, 'left', alpha);
}
/** Trojúhelníček a proužkový kód, podle kterých film čte vyvolávací stroj. */
function marks(b: Brush, x: number, y: number, turn: number, s: number, bars: number, color = AMBER): void {
  const { ctx, rnd } = b;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.fillStyle = ctx.shadowColor = color;
  ctx.shadowBlur = s * 0.4 * scaleOf(ctx);
  ctx.globalAlpha *= 0.8;
  if (!bars) { ctx.beginPath(); ctx.moveTo(0, -s * 0.42); ctx.lineTo(s * 0.72, 0); ctx.lineTo(0, s * 0.42); ctx.closePath(); ctx.fill(); }
  for (let i = 0, at = 0; i < bars; i++) { const wd = s * (rnd() < 0.4 ? 0.3 : 0.14); ctx.fillRect(at, -s * 0.38, wd, s * 0.76); at += wd + s * (rnd() < 0.35 ? 0.3 : 0.15); }
  ctx.restore();
}
/** Slabé prosvícení v rohu, jaké dělá netěsný foťák. */
function glow(b: Brush, x: number, y: number, R: number, a: number): void {
  const { ctx, w, h } = b, g = ctx.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, `rgba(255,150,70,${a})`); g.addColorStop(0.4, `rgba(226,78,36,${a * 0.42})`); g.addColorStop(1, 'rgba(200,50,30,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
  ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.restore();
}

export const FRAMES: FrameDef[] = [
  // ---------- film ----------
  { id: 'stredni', name: 'Středoformát', group: 'film', inset: () => ({ t: 0.026, r: 0.024, b: 0.036, l: 0.022 }), draw(b) {
    const { w, h, u, p, n } = b, deep = h / 2 - (p.y + p.h / 2), y = h / 2 - deep * 0.47, s = deep * 0.52, right = p.x + p.w / 2;
    film(b, { r: 0.012 });
    print(b.ctx, `${n}`, -w * 0.34, y, s);
    marks(b, -w * 0.05, y, 0, s, 9, RUST);
    marks(b, right - s * 3.4, y, 0, s, 0);
    print(b.ctx, `${n}A`, right - s * 2.3, y, s);
    glow(b, w / 2, h / 2, u * 0.3, 0.42);
  } },
  { id: 'policko', name: 'Políčko', group: 'film', inset: () => ({ t: 0.03, r: 0.013, b: 0.023, l: 0.02 }), draw(b) {
    const { ctx, w, h, u, p, n } = b, top = p.y - p.h / 2 + h / 2, low = h / 2 - (p.y + p.h / 2);
    film(b, { colors: ['#16190F', '#0B0F09'], r: 0.015, fog: 'rgba(92,90,44,.22)' });
    // popisky jsou na kraji uříznuté, jako když se políčko vystřihne z pásu
    ctx.save();
    ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
    print(ctx, `${n}      160      ${n}A`, -w * 0.42, -h / 2 + top * 0.24, top * 0.72, RUST);
    print(ctx, `${n}`, -w * 0.37, h / 2 - low * 0.2, low * 0.95, CREAM, 0, 'left', 0.7);
    ctx.restore();
    glow(b, -w / 2, h * 0.36, u * 0.24, 0.26);
  } },
  { id: 'okraj', name: 'Okraj filmu', group: 'film', inset: (x) => sides(x, 0.064, 0.028), draw(b) {
    const { u, w, h, p, n } = b, k = ((b.wide ? h - p.h : w - p.w) / u) / 0.128, o = 0.033 * u * k, s = 0.028 * u * k;
    film(b, { r: 0.01 });
    edge(b, '400', -1, 0.09, o, s * 0.86, RUST);
    edge(b, `${n}`, -1, 0.8, o, s);
    marks(b, ...onEdge(b, 1, 0.12, o), s * 0.9, 0);
    edge(b, `${n}A`, 1, 0.155, o, s);
    marks(b, ...onEdge(b, 1, 0.6, o), s * 0.8, 14, RUST);
  } },
  { id: 'tenky', name: 'Tenký negativ', group: 'film', inset: () => ({ t: 0.019, r: 0.019, b: 0.042, l: 0.019 }), draw(b) {
    const { ctx, h, u, p, n } = b, deep = h / 2 - (p.y + p.h / 2), y = h / 2 - deep * 0.48, s = deep * 0.44, l = p.x - p.w / 2, r = p.x + p.w / 2;
    film(b, { r: 0.018, amp: 0.0016, outer: box(b, 0.012 * u) });
    print(ctx, '160', l + s * 0.6, y, s, CREAM, 0, 'left', 0.62);
    print(ctx, `${n}`, p.x, y, s, AMBER, 0, 'center');
    print(ctx, `${n}A`, r - s * 0.6, y, s, CREAM, 0, 'right', 0.62);
  } },
  { id: 'prosvit', name: 'Prosvícený okraj', group: 'film', inset: () => ({ t: 0.02, r: 0.02, b: 0.02, l: 0.02 }), draw(b) {
    const { ctx, w, h, p, rnd } = b;
    // světlo pronikne k filmu u jednoho kraje a zapálí ho do oranžova
    ctx.save();
    ctx.beginPath(); hole(ctx, p, 0); ctx.clip();
    ctx.globalCompositeOperation = 'screen';
    const side = rnd() < 0.5 ? -1 : 1, e = (side * w) / 2, g = ctx.createLinearGradient(e, 0, e - side * 0.34 * w, 0);
    g.addColorStop(0, 'rgba(255,206,140,.9)'); g.addColorStop(0.14, 'rgba(250,126,52,.68)'); g.addColorStop(0.45, 'rgba(214,60,38,.24)'); g.addColorStop(1, 'rgba(190,40,36,0)');
    ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h);
    const y = (rnd() - 0.5) * h * 0.7, r = ctx.createRadialGradient(e, y, 0, e, y, h * 0.42);
    r.addColorStop(0, 'rgba(255,196,110,.62)'); r.addColorStop(0.4, 'rgba(255,110,50,.24)'); r.addColorStop(1, 'rgba(255,90,40,0)');
    ctx.fillStyle = r; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
    film(b, { r: 0.012, fog: 'rgba(180,82,34,.4)' });
    glow(b, e, y, h * 0.4, 0.34);
  } },
  { id: 'okno', name: 'Filmové okno', group: 'film', inset: () => ({ t: 0.1, b: 0.1, l: 0, r: 0 }), draw(b) {
    const { ctx, w, h, u, p, n } = b, k = (h - p.h) / u / 0.2, s = 0.019 * u * k, y = h / 2 - 0.05 * u * k;
    ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
    film({ ...b, p: { ...p, w: p.w + 0.08 * u } }, { r: 0.004, amp: 0.0012 });
    print(ctx, `${n}A`, -w / 2 + 0.04 * u, y, s, CREAM, 0, 'left', 0.66);
    print(ctx, `ZÁBĚR ${n}`, w / 2 - 0.04 * u, y, s, CREAM, 0, 'right', 0.66);
  } },
  { id: 'plochy', name: 'Plochý film', group: 'film', inset: () => even(0.038), draw(b) {
    const { ctx, w, h, u, p, n: nr } = b, k = (h - p.h) / u / 0.076, n = 0.017 * u * k;
    // zářezy v rohu, podle kterých se film pozná potmě
    film(b, { r: 0.009, outer: (x) => { x.moveTo(-w / 2, -h / 2); for (const q of [6.6, 4.4, 2.8]) { const c = w / 2 - n * q; x.lineTo(c - n * 0.55, -h / 2); x.quadraticCurveTo(c, -h / 2 + n * 1.35, c + n * 0.55, -h / 2); } x.lineTo(w / 2, -h / 2); x.lineTo(w / 2, h / 2); x.lineTo(-w / 2, h / 2); x.closePath(); } });
    print(ctx, `4   ${nr}`, -w / 2 + n * 1.6, h / 2 - 0.019 * u * k, 0.018 * u * k, AMBER, 0, 'left', 0.7);
  } },
  { id: 'archiv', name: 'Archivní arch', group: 'film', inset: (x) => (x ? { t: 0.1, b: 0.1, l: 0.035, r: 0.035 } : { t: 0.035, b: 0.035, l: 0.086, r: 0.081 }), draw(b) {
    const { ctx, w, h, u, p, n } = b, k = ((b.wide ? h - p.h : w - p.w) / u) / (b.wide ? 0.2 : 0.167), s = 0.036 * u * k;
    film(b, { colors: ['#141110', '#0B0A0A'], r: 0.006, amp: 0.0014, fog: 'rgba(110,84,62,.2)' });
    ctx.save();
    if (b.wide) ctx.rotate(-Math.PI / 2);
    // nápisy běží podél delších stran, čtou se shora dolů
    const W = b.wide ? h : w, H = b.wide ? w : h, side = (W - (b.wide ? p.h : p.w)) / 4;
    for (const [t, at] of [[`${n}`, -0.38], [`${n}A`, 0.31]] as const) print(ctx, t, -W / 2 + side, H * at, s, CREAM, Math.PI / 2, 'left', 0.72);
    ctx.strokeStyle = 'rgba(230,220,198,.62)';
    ctx.lineWidth = Math.max(0.8, 0.0045 * u);
    ctx.beginPath(); ctx.moveTo(-W / 2 + side - s * 0.42, H * 0.2); ctx.lineTo(-W / 2 + side + s * 0.42, H * 0.2); ctx.lineTo(-W / 2 + side, H * 0.27); ctx.closePath(); ctx.stroke();
    ctx.restore();
  } },
  // ---------- temná komora ----------
  { id: 'hruby', name: 'Hrubý okraj', group: 'komora', inset: () => even(0.032), draw(b) {
    const { w, h, u, p, rnd } = b, k = (h - p.h) / u / 0.064, a = 0.011 * u * k, edgeLine = contour(-w / 2 + a, -h / 2 + a, w - 2 * a, h - 2 * a, 0.008 * u, a, rnd, 0);
    film(b, { r: 0.01, amp: 0.008 * k, outer: (x) => trace(x, edgeLine) });
  } },
  { id: 'siroky', name: 'Široký bílý', group: 'komora', inset: () => even(0.1), draw(b) { border(b, '#FEFDFB', box(b)); } },
  { id: 'kremovy', name: 'Krémová fotka', group: 'komora', inset: () => even(0.042), draw(b) {
    const { ctx, u, p } = b;
    border(b, '#F4ECDC', box(b, 0.03 * u), inner(p, 0.014 * u));
    ctx.strokeStyle = 'rgba(96,72,40,.2)';
    ctx.lineWidth = Math.max(0.8, 0.0022 * u);
    ctx.beginPath(); inner(p, 0.014 * u)(ctx); ctx.stroke();
    paperEdge(b, 0.02 * u, 0.03 * u);
  } },
  { id: 'bily', name: 'Bílý okraj', group: 'komora', inset: () => even(0.05), draw(b) {
    const { ctx, p, u } = b;
    border(b, '#FFFFFF', box(b));
    ctx.strokeStyle = 'rgba(10,8,8,.9)';
    ctx.lineWidth = Math.max(1, u * 0.003);
    ctx.strokeRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
  } },
  { id: 'cerny', name: 'Černá linka', group: 'komora', inset: () => even(0.014), draw(b) { border(b, BLACK, box(b)); } },
  // ---------- papír a instant ----------
  { id: 'instant-mini', name: 'Instantní úzký', group: 'papir', inset: () => ({ t: 0.134, l: 0.076, r: 0.076, b: 0.31 }), draw(b) {
    const { ctx, w, h, u, p } = b, deep = h / 2 - (p.y + p.h / 2), fold = p.y + p.h / 2 + deep * 0.25;
    instant(b, '#F7F6F3', '#F1F0EC', 'rgba(20,18,16,.3)');
    // pod fotkou je váček s vývojkou, o kousek tmavší a s ohybem
    ctx.fillStyle = 'rgba(40,36,30,.03)';
    ctx.fillRect(-w / 2, fold, w, h / 2 - fold - 0.012 * u);
    for (const [dy, c] of [[0, 'rgba(60,54,46,.22)'], [0.005, 'rgba(255,255,255,.9)']] as const) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(0.8, 0.0035 * u); ctx.beginPath(); ctx.moveTo(-w / 2, fold + dy * u); ctx.lineTo(w / 2, fold + dy * u); ctx.stroke(); }
    paperEdge(b, 0.03 * u);
  } },
  { id: 'instant-pomackany', name: 'Pomačkaný', group: 'papir', inset: () => ({ t: 0.072, l: 0.032, r: 0.028, b: 0.235 }), draw(b) {
    const { ctx, w, h, u, p, rnd } = b, base = p.y + p.h / 2;
    instant(b, '#F1F0F4', '#E9E8EE', 'rgba(30,28,40,.28)');
    ctx.save();
    ctx.beginPath(); box(b, 0.006 * u)(ctx); hole(ctx, p, 0); ctx.clip('evenodd');
    // ohyby papíru: tmavší stín a hned vedle světlá hrana
    const crease = (x: number, y: number, X: number, Y: number, a: number) => {
      const bend = (rnd() - 0.5) * 0.05 * u, nx = (Y - y) / Math.hypot(X - x, Y - y), ny = -(X - x) / Math.hypot(X - x, Y - y);
      for (const [o, c, lw] of [[0, `rgba(84,80,104,${a})`, 0.006], [0.0055, `rgba(255,255,255,${Math.min(1, a * 3.4)})`, 0.005]] as const) {
        ctx.strokeStyle = c; ctx.lineWidth = lw * u; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x + nx * o * u, y + ny * o * u);
        ctx.quadraticCurveTo((x + X) / 2 + nx * (bend + o * u), (y + Y) / 2 + ny * (bend + o * u), X + nx * o * u, Y + ny * o * u); ctx.stroke();
      }
    };
    crease(-w * 0.5, -h * 0.5 + 0.03 * u, w * 0.5, -h * 0.5 + 0.024 * u, 0.2);
    crease(-w * 0.46, base + 0.028 * u, w * 0.48, base + 0.022 * u, 0.14);
    crease(-w * 0.22, base + 0.03 * u, -w * 0.18, h * 0.47, 0.15);
    crease(w * 0.16, base + 0.025 * u, w * 0.12, h * 0.49, 0.12);
    crease(-w * 0.485, base, -w * 0.47, h * 0.5, 0.17);
    crease(-w * 0.45, h * 0.485, w * 0.46, h * 0.478, 0.13);
    ctx.restore();
    paperEdge(b, 0.022 * u);
  } },
  { id: 'instant', name: 'Instantní', group: 'papir', inset: () => ({ t: 0.07, l: 0.062, r: 0.062, b: 0.23 }), draw(b) { instant(b, '#FBFAF6', '#EFECE4', 'rgba(30,24,18,.34)'); } },
  { id: 'instant-cerny', name: 'Instantní černý', group: 'papir', inset: () => ({ t: 0.07, l: 0.062, r: 0.062, b: 0.23 }), draw(b) { instant(b, '#1C1B1D', '#121113', 'rgba(255,255,255,.16)'); } },
  { id: 'dia', name: 'Diapozitiv', group: 'papir', inset: () => even(0.15), draw(b) {
    const { ctx, w, h, u, p } = b, k = (h - p.h) / u / 0.3, r = 0.022 * u;
    border(b, '#EFE9DC', box(b, 0.02 * u), (x) => x.roundRect(p.x - p.w / 2 + 0.6, p.y - p.h / 2 + 0.6, p.w - 1.2, p.h - 1.2, r));
    ctx.lineWidth = Math.max(1, 0.004 * u);
    ctx.strokeStyle = 'rgba(70,52,30,.55)';
    ctx.beginPath(); ctx.roundRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,98,64,.28)';
    const o = 0.03 * u * k;
    ctx.beginPath(); ctx.roundRect(p.x - p.w / 2 - o, p.y - p.h / 2 - o, p.w + 2 * o, p.h + 2 * o, r + o * 0.5); ctx.stroke();
    ctx.fillStyle = '#B4392B';
    ctx.font = `600 ${0.036 * u * k}px "Svenk Grotesk", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('DIAPOZITIV', p.x - p.w / 2, -h / 2 + 0.062 * u * k);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(50,40,28,.8)';
    ctx.fillText('24', p.x + p.w / 2, h / 2 - 0.058 * u * k);
    void w;
  } },
  { id: 'vroubky', name: 'Vroubkovaný papír', group: 'papir', inset: () => even(0.066), draw(b) {
    const { ctx, w, h, u, p } = b, r = 0.0115 * u;
    const along = (len: number, at: (t: number, o: number) => P): P[] => { const n = Math.max(8, Math.round(len / (2 * r))), out: P[] = []; for (let i = 0; i < n * 6; i++) out.push(at((i / (n * 6)) * len, r * 0.62 * (0.5 + 0.5 * Math.cos((i / 6) * 6.283)))); return out; };
    border(b, '#F7F1E3', (x) => trace(x, [...along(w, (t, o) => [-w / 2 + t, -h / 2 + o]), ...along(h, (t, o) => [w / 2 - o, -h / 2 + t]), ...along(w, (t, o) => [w / 2 - t, h / 2 - o]), ...along(h, (t, o) => [-w / 2 + o, h / 2 - t])]));
    ctx.strokeStyle = 'rgba(90,66,36,.3)';
    ctx.lineWidth = Math.max(0.8, 0.002 * u);
    ctx.strokeRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
  } },
];

function instant(b: Brush, top: string, bottom: string, line: string): void {
  const { ctx, h, u, p } = b, g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.beginPath(); box(b, 0.012 * u)(ctx); hole(ctx, p); ctx.fill('evenodd');
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1, 0.0035 * u);
  ctx.strokeRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
}

/** Jemné ztmavení ke kraji, ať papír nevypadá jako bílý obdélník. */
function paperEdge(b: Brush, size: number, round = 0): void {
  const { ctx, w, h } = b;
  for (const [x, y, X, Y] of [[-w / 2, 0, -w / 2 + size, 0], [w / 2, 0, w / 2 - size, 0], [0, h / 2, 0, h / 2 - size], [0, -h / 2, 0, -h / 2 + size]]) {
    const g = ctx.createLinearGradient(x, y, X, Y);
    g.addColorStop(0, 'rgba(50,46,60,.1)'); g.addColorStop(1, 'rgba(50,46,60,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); hole(ctx, b.p); ctx.roundRect(-w / 2, -h / 2, w, h, round); ctx.fill('evenodd');
  }
}

const byId = new Map(FRAMES.map((f) => [f.id, f]));
interface Framed { w: number; h: number; frm?: PhotoFrame; bw?: number }
/** Okraj ze Stylu jde kolem rámečku; rámeček i s fotkou se o něj zmenší. */
export const edgeAround = (l: Framed): number => (l.frm && byId.has(l.frm.id) ? Math.min(l.bw ?? 0, Math.min(l.w, l.h) * 0.4) : 0);
const inside = (l: Framed): { w: number; h: number } => { const e = 2 * edgeAround(l); return { w: l.w - e, h: l.h - e }; };

/** Okno, ve kterém je v rámečku vidět fotka; bez rámečku celá plocha. */
export function paneOf(l: Framed): Pane {
  const f = l.frm && byId.get(l.frm.id);
  if (!f) return { x: 0, y: 0, w: l.w, h: l.h };
  const { w, h } = inside(l), u = Math.min(w, h) * l.frm!.k, i = f.inset(w >= h);
  return { x: ((i.l - i.r) * u) / 2, y: ((i.t - i.b) * u) / 2, w: Math.max(1, w - (i.l + i.r) * u), h: Math.max(1, h - (i.t + i.b) * u) };
}
/** Počátek je ve středu fotky. */
export function drawFrame(ctx: Ctx, l: Framed, rnd: () => number): void {
  const f = l.frm && byId.get(l.frm.id);
  if (!f) return;
  const { w, h } = inside(l);
  ctx.save();
  f.draw({ ctx, w, h, u: Math.min(w, h), p: paneOf(l), rnd, wide: w >= h, n: l.frm!.n ?? 1 + Math.floor(rnd() * 36) });
  ctx.restore();
}

/** Podoba data: den, měsíc a krátký nebo celý rok. */
export type DateStyle = 'dmr' | 'dmrrrr';
export const DATE_STYLES: DateStyle[] = ['dmr', 'dmrrrr'];
/** Čas za datem, před ním s větší mezerou, nebo úplně sám. */
export type Clock = 'after' | 'before' | 'only';
/** `date` je RRRR-MM-DD, případně i s THH:MM; `clock` přidá čas. */
export function dateText(date: string, style: DateStyle = 'dmr', clock?: Clock): string {
  const [day, time] = date.split('T'), [y, m, d] = day.split('-');
  const text = `${d} ${m} ${style === 'dmrrrr' ? y : `'${y.slice(2)}`}`;
  return !clock || !time ? text : clock === 'only' ? time : clock === 'before' ? `${time}   ${text}` : `${text} ${time}`;
}

/** Oranžové datum v rohu fotky jako z kompaktu. */
export function drawDate(ctx: Ctx, p: Pane, date: string, style?: DateStyle, clock?: Clock): void {
  const u = Math.min(p.w, p.h), s = 0.04 * u, m = ctx.getTransform();
  ctx.save();
  ctx.font = `700 ${s}px "Svenk Stroj", monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  // svítící číslice se na filmu trochu rozpijí
  ctx.shadowColor = 'rgba(255,84,20,.95)';
  ctx.shadowBlur = s * 0.4 * Math.hypot(m.a, m.b);
  ctx.fillStyle = '#FF9A3C';
  for (let i = 0; i < 2; i++) ctx.fillText(dateText(date, style, clock), p.x + p.w / 2 - 0.065 * u, p.y + p.h / 2 - 0.06 * u);
  ctx.restore();
}
