/** Tvary, které jde vložit na snímek. Kreslené rukou jsou vlastní: body tahu, které se proloží křivkou. */
import { FRAME_W, frameH, uid, type Doc, type ShapeLayer } from './model';

type P = [number, number];
type Look = Pick<ShapeLayer, 'kind' | 'd' | 'vw' | 'vh' | 'stroke' | 'w' | 'h'>;
export type ShapeDef = { id: string; name: string } & Look;

const n = (v: number): string => String(Math.round(v * 10) / 10);

/** Hladká křivka přesně přes zadané body (Catmull–Rom převedený na Bézierovy oblouky). */
function curve(p: P[], closed = false): string {
  const at = (i: number): P => (closed ? p[(i + p.length) % p.length] : p[Math.max(0, Math.min(p.length - 1, i))]);
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < (closed ? p.length : p.length - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** Body rovnoměrně po křivce, aby šel tah obkreslit štětcem. */
function along(p: P[], per = 5): P[] {
  const out: P[] = [], at = (i: number) => p[Math.max(0, Math.min(p.length - 1, i))];
  for (let i = 0; i < p.length - 1; i++) for (let k = 0; k < per; k++) {
    const t = k / per, [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - e[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + e[q]) * t ** 3)) as P);
  }
  return [...out, p[p.length - 1]];
}

/** Tah štětcem: uprostřed přitlačí, na koncích se zúží. */
function brush(p: P[], width: number, thin = 0.22): string {
  const s = along(p), left: P[] = [], right: P[] = [];
  s.forEach((q, i) => {
    const a = s[Math.max(0, i - 1)], b = s[Math.min(s.length - 1, i + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = i / (s.length - 1);
    // tahy dolů jsou silnější než tahy nahoru, jako u pera
    const press = 0.78 + 0.22 * ((b[1] - a[1]) / len), w = (width / 2) * press * (thin + (1 - thin) * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.55);
    left.push([q[0] - ((b[1] - a[1]) / len) * w, q[1] + ((b[0] - a[0]) / len) * w]);
    right.unshift([q[0] + ((b[1] - a[1]) / len) * w, q[1] - ((b[0] - a[0]) / len) * w]);
  });
  return curve([...left, ...right], true);
}

/** Umístí tahy do rámečku těsně kolem nich; `size` je delší strana na plátně. */
function draw(id: string, name: string, size: number, parts: P[][], o: { pen?: number; brush?: number; closed?: boolean; fill?: boolean }): ShapeDef {
  const pad = (o.pen ?? o.brush ?? 0) / 2, all = parts.flatMap((p) => along(o.closed ? [...p, p[0], p[1]] : p));
  const x0 = Math.min(...all.map((q) => q[0])) - pad, y0 = Math.min(...all.map((q) => q[1])) - pad;
  const vw = Math.max(...all.map((q) => q[0])) + pad - x0, vh = Math.max(...all.map((q) => q[1])) + pad - y0, k = size / Math.max(vw, vh);
  const d = parts.map((p) => p.map(([x, y]): P => [x - x0, y - y0])).map((p) => (o.brush ? brush(p, o.brush) : curve(p, o.closed))).join('');
  return { id, name, kind: 'path', d, vw: Math.round(vw * 10) / 10, vh: Math.round(vh * 10) / 10, w: Math.round(vw * k), h: Math.round(vh * k), ...(o.pen ? { stroke: o.pen } : {}) };
}
/** Hotová cesta v rámečku vw × vh. */
const path = (id: string, name: string, size: number, vw: number, vh: number, d: string, stroke?: number): ShapeDef =>
  ({ id, name, kind: 'path', d, vw, vh, w: Math.round((size * vw) / Math.max(vw, vh)), h: Math.round((size * vh) / Math.max(vw, vh)), ...(stroke ? { stroke } : {}) });

const ring = (count: number, f: (i: number, a: number) => number, c = 100): P[] =>
  Array.from({ length: count }, (_, i) => { const a = (i / count) * Math.PI * 2 - Math.PI / 2, r = f(i, a); return [c + r * Math.cos(a), c + r * Math.sin(a)]; });
const poly = (p: P[]): string => `${p.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('')}Z`;
const star = (points: number, r: number): string => poly(ring(points * 2, (i) => (i % 2 ? r : 1) * 100));
/** Kolečko s obloučky po obvodu. */
const scallop = (count: number, r: number, bump: number): string => {
  const p = ring(count, () => r);
  return `M${n(p[0][0])} ${n(p[0][1])}${[...p.slice(1), p[0]].map((q) => `A${bump} ${bump} 0 0 1 ${n(q[0])} ${n(q[1])}`).join('')}Z`;
};
/** Čtyřcípý třpyt s prohnutými stranami. */
const glint = (x: number, y: number, rx: number, ry = rx, k = 0.1): string =>
  `M${n(x)} ${n(y - ry)}C${n(x + rx * k)} ${n(y - ry * k * 2.4)} ${n(x + rx * k * 2.4)} ${n(y - ry * k)} ${n(x + rx)} ${n(y)}C${n(x + rx * k * 2.4)} ${n(y + ry * k)} ${n(x + rx * k)} ${n(y + ry * k * 2.4)} ${n(x)} ${n(y + ry)}C${n(x - rx * k)} ${n(y + ry * k * 2.4)} ${n(x - rx * k * 2.4)} ${n(y + ry * k)} ${n(x - rx)} ${n(y)}C${n(x - rx * k * 2.4)} ${n(y - ry * k)} ${n(x - rx * k)} ${n(y - ry * k * 2.4)} ${n(x)} ${n(y - ry)}Z`;
/** Pěticípá hvězda se zaoblenými špičkami. */
const soft = (r: number, cut: number): string => {
  const p = ring(10, (i) => (i % 2 ? r : 1) * 94), mix = (a: P, b: P, t: number) => `${n(a[0] + (b[0] - a[0]) * t)} ${n(a[1] + (b[1] - a[1]) * t)}`;
  return p.map((q, i) => { const a = p[(i + 9) % 10], b = p[(i + 1) % 10], t = i % 2 ? cut * 0.6 : cut; return `${i ? 'L' : 'M'}${mix(q, a, t)}Q${n(q[0])} ${n(q[1])} ${mix(q, b, t)}`; }).join('') + 'Z';
};

const HEART = 'M100 178C38 132 8 98 8 58C8 28 30 8 56 8C76 8 92 19 100 36C108 19 124 8 144 8C170 8 192 28 192 58C192 98 162 132 100 178Z';
// dva tahy z prohlubně nahoře do špičky, každý trochu jiný
const HAND_L: P[] = [[103, 52], [93, 28], [70, 12], [40, 16], [17, 41], [18, 77], [43, 114], [74, 146], [97, 176]];
const HAND_R: P[] = [[94, 170], [118, 146], [153, 112], [181, 74], [184, 38], [164, 13], [136, 10], [112, 27], [97, 60]];

export const SHAPE_GROUPS: { id: string; label: string; shapes: ShapeDef[] }[] = [
  { id: 'srdce', label: 'Srdce', shapes: [
    path('srdce-linka', 'Srdce linkou', 360, 200, 186, HEART, 7),
    draw('srdce-ruka', 'Srdce od ruky', 360, [HAND_L, HAND_R], { pen: 6 }),
    draw('srdce-stetec', 'Srdce štětcem', 380, [HAND_L, HAND_R], { brush: 17 }),
    draw('srdce-jedna', 'Srdce jedním tahem', 640, [[[0, 132], [46, 142], [96, 138], [140, 118], [166, 84], [160, 48], [130, 34], [106, 54], [108, 92], [134, 126], [166, 154], [172, 158], [184, 146], [214, 116], [240, 80], [236, 44], [206, 32], [178, 54], [174, 88], [196, 120], [240, 136], [292, 136], [340, 122]]], { pen: 5 }),
    draw('srdce-cmarane', 'Čmárané srdce', 380, [
      [[98, 50], [84, 22], [52, 10], [20, 28], [12, 66], [36, 108], [70, 142], [100, 172], [132, 138], [170, 98], [190, 58], [174, 20], [140, 8], [110, 28], [100, 56]],
      [[104, 44], [90, 16], [58, 16], [26, 34], [20, 70], [44, 104], [78, 138], [102, 164], [126, 142], [162, 104], [182, 62], [168, 28], [138, 16], [114, 34], [96, 62]],
    ], { pen: 4.5 }),
    draw('srdce-dve', 'Dvě srdce', 460, [
      [[74, 48], [66, 26], [44, 18], [22, 30], [18, 58], [36, 88], [60, 110], [78, 130]], [[76, 127], [98, 104], [124, 78], [130, 48], [114, 24], [92, 26], [74, 52]],
      [[162, 96], [152, 78], [134, 74], [118, 88], [120, 112], [138, 134], [160, 156]], [[158, 154], [180, 134], [204, 112], [210, 88], [196, 70], [176, 76], [161, 100]],
    ], { pen: 5 }),
    path('srdce', 'Plné srdce', 380, 200, 186, HEART),
  ] },
  { id: 'hvezdy', label: 'Hvězdičky', shapes: [
    path('trpyt', 'Třpyt', 340, 200, 200, glint(100, 100, 100)),
    path('trpytky', 'Tři třpyty', 420, 200, 200, glint(78, 112, 78, 88) + glint(164, 40, 34, 40) + glint(166, 166, 24, 28)),
    path('trpyt-linka', 'Třpyt linkou', 340, 200, 200, glint(100, 100, 94, 94, 0.16), 5),
    path('trpyt-dlouhy', 'Dlouhý třpyt', 460, 130, 220, glint(65, 110, 65, 110, 0.07)),
    draw('hvezda-ruka', 'Hvězda jedním tahem', 360, [[[38, 186], [66, 100], [99, 9]], [[99, 9], [128, 98], [162, 184]], [[162, 184], [88, 128], [8, 74]], [[8, 74], [98, 72], [193, 68]], [[193, 68], [118, 124], [33, 190]]], { pen: 5.5 }),
    path('hvezda-linka', 'Hvězda linkou', 360, 200, 200, soft(0.5, 0.22), 7),
    path('hvezda-mekka', 'Měkká hvězda', 360, 200, 200, soft(0.54, 0.34)),
    draw('hvezda-padajici', 'Padající hvězda', 520, [
      ...[0, 1, 2, 3, 4].map((i): P[] => { const q = ring(5, (k) => 46 + (k % 2) * 4, 0).map(([x, y]): P => [x + 52, y + 118]), a = q[(i * 2) % 5], b = q[(i * 2 + 2) % 5]; return [a, [(a[0] + b[0]) / 2 + 1.5, (a[1] + b[1]) / 2 - 1.5], b]; }),
      [[98, 84], [150, 50], [214, 18]], [[108, 110], [152, 84], [196, 64]], [[86, 62], [116, 38], [150, 16]],
    ], { pen: 5 }),
    path('hvezda', 'Plná hvězda', 380, 200, 200, star(5, 0.42)),
  ] },
  { id: 'kreslene', label: 'Od ruky', shapes: [
    draw('korunka', 'Korunka', 400, [[[14, 128], [10, 84], [4, 38]], [[4, 38], [30, 62], [56, 84]], [[56, 84], [78, 44], [101, 6]], [[101, 6], [124, 46], [148, 82]], [[148, 82], [172, 58], [199, 34]], [[199, 34], [192, 80], [186, 126]], [[186, 126], [100, 134], [12, 127]], [[22, 148], [98, 154], [180, 146]]], { pen: 6 }),
    draw('krouzek-ruka', 'Zakroužkování', 560, [[[176, 22], [112, 8], [46, 20], [8, 58], [22, 100], [84, 124], [168, 120], [236, 92], [248, 50], [204, 18], [132, 10], [62, 26], [18, 62], [30, 106], [96, 130], [150, 128]]], { pen: 4.5 }),
    draw('podtrzeni', 'Podtržení štětcem', 620, [[[0, 22], [70, 12], [160, 8], [250, 10], [330, 4]], [[318, 8], [230, 20], [130, 28], [60, 38]]], { brush: 11 }),
    draw('sipka-ruka', 'Šipka od ruky', 420, [[[6, 20], [44, 74], [100, 108], [164, 112], [222, 88]], [[186, 74], [206, 78], [225, 86]], [[225, 86], [216, 104], [204, 122]]], { pen: 6 }),
    draw('sipka-smycka', 'Šipka se smyčkou', 460, [[[4, 34], [52, 78], [108, 88], [140, 58], [124, 26], [94, 36], [98, 78], [144, 112], [206, 112], [252, 86]], [[218, 76], [236, 78], [255, 84]], [[255, 84], [248, 102], [238, 118]]], { pen: 5.5 }),
    draw('carky', 'Důraz', 240, [[[8, 92], [26, 100], [46, 112]], [[46, 22], [60, 48], [76, 76]], [[118, 4], [116, 36], [112, 68]]], { brush: 12 }),
    draw('kytka', 'Kytička', 340, [ring(60, (_, a) => 62 + 30 * Math.cos(5 * (a + Math.PI / 2)) + 3 * Math.sin(2 * a)), ring(10, (i) => 15 + (i % 3))], { pen: 5.5, closed: true }),
    draw('spirala', 'Spirála', 320, [Array.from({ length: 34 }, (_, i): P => { const a = i * 0.56, r = 4 + i * 2.7 + Math.sin(i * 1.7) * 1.4; return [100 + r * Math.cos(a), 100 + r * 0.94 * Math.sin(a)]; })], { pen: 5 }),
    draw('klikyhak', 'Klikyhák', 560, [Array.from({ length: 43 }, (_, i): P => { const a = (i * Math.PI) / 3 + 2.6; return [i * 6.5 + 17 * Math.cos(a), 40 + (30 + 3 * Math.sin(i * 0.9)) * Math.sin(a)]; })], { pen: 5 }),
    draw('krizek', 'Křížek', 260, [[[10, 8], [58, 62], [112, 118]], [[116, 6], [66, 58], [6, 116]]], { brush: 15 }),
  ] },
  { id: 'moderni', label: 'Moderní', shapes: [
    path('kvet', 'Květ', 400, 200, 200, scallop(10, 82, 27)),
    path('kvet-linka', 'Květ linkou', 400, 200, 200, scallop(10, 79, 26), 5),
    path('ctyrlistek', 'Čtyřlístek', 380, 200, 200, 'M100 26A50 50 0 0 1 174 100A50 50 0 0 1 100 174A50 50 0 0 1 26 100A50 50 0 0 1 100 26Z'),
    path('oblazek', 'Oblázek', 420, 200, 170, 'M46 14C84-8 128 2 160 22C194 44 210 86 192 122C174 158 124 172 80 168C40 164 6 138 2 98C-2 62 14 32 46 14Z'),
    path('hvezdice', 'Hvězdice', 360, 200, 200, [0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 4, x = 86 * Math.cos(a), y = 86 * Math.sin(a); return `M${n(100 - x)} ${n(100 - y)}L${n(100 + x)} ${n(100 + y)}`; }).join(''), 26),
    path('paprsky', 'Paprsky', 400, 200, 200, Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8, r = i % 2 ? 72 : 97; return `M${n(100 + 34 * Math.cos(a))} ${n(100 + 34 * Math.sin(a))}L${n(100 + r * Math.cos(a))} ${n(100 + r * Math.sin(a))}`; }).join(''), 5),
    path('oblouk', 'Oblouk', 600, 420, 600, 'M0 600V210A210 210 0 0 1 420 210V600Z'),
    path('oblouk-linka', 'Dvojitý oblouk', 640, 420, 600, 'M5 595V210A205 205 0 0 1 415 210V595ZM35 565V210A175 175 0 0 1 385 210V565Z', 7),
    path('pilulka', 'Pilulka', 520, 400, 150, 'M75 5H325A70 70 0 0 1 325 145H75A70 70 0 0 1 75 5Z', 8),
    path('zare', 'Záře', 420, 200, 200, star(12, 0.66)),
  ] },
  { id: 'zakladni', label: 'Základní', shapes: [
    { id: 'obdelnik', name: 'Obdélník', kind: 'rect', w: 480, h: 320 },
    { id: 'kruh', name: 'Kruh', kind: 'ellipse', w: 400, h: 400 },
    path('linka', 'Linka', 640, 640, 40, 'M10 20H630', 8),
    path('ramecek', 'Rámeček', 800, 640, 800, 'M6 6H634V794H6Z', 10),
    path('krouzek', 'Kroužek', 400, 400, 400, 'M200 6A194 194 0 1 1 199.900 6Z', 10),
    path('vlnovka', 'Vlnovka', 720, 720, 90, 'M10 45C40 5 70 5 100 45S160 85 190 45S250 5 280 45S340 85 370 45S430 5 460 45S520 85 550 45S610 5 640 45S690 80 710 50', 10),
    path('sipka', 'Šipka', 480, 480, 180, 'M12 90H460M380 16L462 90L380 164', 14),
  ] },
];

export function newShape(doc: Doc, def: ShapeDef, frame: number, color: string): ShapeLayer {
  const { id: _, name: __, ...rest } = def;
  return { ...rest, id: uid(), type: 'shape', rot: 0, color, x: (frame + 0.5) * FRAME_W, y: frameH(doc.ratio) / 2 };
}
