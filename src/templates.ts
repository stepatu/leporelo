/**
 * Šest vlastních šablon. Každá je funkce (počet snímků, výška) → vrstvy,
 * takže funguje pro 2–20 snímků i oba formáty. Všechny stojí na jednom prvku,
 * který vede přes celý pás: obzor, šňůra, vlna, titulek, schody, podloubí.
 */
import { FRAME_W as F, frameH, uid, type Doc, type Layer, type Mask, type PhotoLayer, type Ratio, type ShapeLayer, type TextLayer } from './model';
import { layoutText } from './text';

export interface Template {
  id: string;
  name: string;
  hint: string;
  build: (n: number, ratio: Ratio) => Doc;
}

const slot = (x: number, y: number, w: number, h: number, tint: string, o: Partial<PhotoLayer> = {}): PhotoLayer => ({
  id: uid(), type: 'photo', x, y, w, h, rot: 0, mask: 'rect' as Mask, asset: null,
  iw: 0, ih: 0, cx: 0, cy: 0, cz: 1, tint, ...o,
});
const shape = (kind: ShapeLayer['kind'], x: number, y: number, w: number, h: number, color: string, o: Partial<ShapeLayer> = {}): ShapeLayer => ({
  id: uid(), type: 'shape', kind, x, y, w, h, rot: 0, color, ...o,
});
/** cesta přes celý pás v souřadnicích plátna */
const ribbon = (d: string, T: number, H: number, color: string, stroke?: number): ShapeLayer =>
  shape('path', T / 2, H / 2, T, H, color, { d, vw: T, vh: H, ...(stroke ? { stroke } : {}) });

/** Text umístěný levým horním rohem. */
function text(t: string, left: number, top: number, o: Partial<TextLayer>): TextLayer {
  const l: TextLayer = {
    id: uid(), type: 'text', text: t, font: 'grotesk', size: 100, color: '#0F3B45',
    align: 'left', wrap: 880, rot: 0, x: 0, y: 0, ...o,
  };
  const m = layoutText(l);
  return { ...l, x: left + (m.w * l.size) / 2, y: top + (m.h * l.size) / 2 };
}
const r1 = (v: number): number => Math.round(v * 10) / 10;

export const TEMPLATES: Template[] = [
  {
    id: 'horizont', name: 'Horizont', hint: 'Fotky ve společném pásu, každá přes hranu',
    build(n, ratio) {
      const H = frameH(ratio), T = n * F, bg = '#D7E5EC';
      const top = H * 0.36, h = H * 0.46, layers: Layer[] = [];
      layers.push(shape('ellipse', F, top, H * 0.36, H * 0.36, '#E5412B'));
      const tints = ['#0F3B45', '#3F7C85', '#6FA3A6', '#24596A'];
      // první a poslední fotka má půl snímku, ostatní leží středem přesně na hraně
      layers.push(slot(F / 4, top + h / 2, F / 2, h, tints[0]));
      for (let i = 1; i < n; i++) layers.push(slot(i * F, top + h / 2, F, h, tints[i % 4]));
      layers.push(slot(T - F / 4, top + h / 2, F / 2, h, tints[n % 4]));
      layers.push(text('Pořád\nza obzorem', 80, H * 0.065, { font: 'kniha', size: H * 0.098 }));
      layers.push(text('Kam příště?', T - F + 80, H * 0.875, { font: 'kniha', size: H * 0.05 }));
      return { ratio, frames: n, bg, layers };
    },
  },
  {
    id: 'snura', name: 'Šňůra', hint: 'Fotky na kolíčcích, šňůra vede celým pásem',
    build(n, ratio) {
      const H = frameH(ratio), T = n * F, k = H / 1350, bg = '#A9D3C8';
      const span = 1.5 * F, y0 = H * 0.1, sag = H * 0.075;
      const ropeY = (x: number) => { const t = (((x + 300) % span) + span) % span / span; return y0 + 4 * sag * t * (1 - t); };
      let d = '';
      for (let x = -300; x < T; x += span) {
        d += `${d ? 'L' : 'M'}${r1(x)} ${r1(y0)}Q${r1(x + span / 2)} ${r1(y0 + 2 * sag)} ${r1(x + span)} ${r1(y0)}`;
      }
      const layers: Layer[] = [ribbon(d, T, H, '#0F3B45', 7)];
      const rots = [-0.05, 0.035, -0.02, 0.06, -0.04, 0.02], tints = ['#E5412B', '#F0B429', '#24596A', '#F08E7E', '#3F7C85'];
      const count = Math.round((T - 960) / 820) + 1, step = (T - 960) / (count - 1);
      for (let i = 0; i < count; i++) {
        const x = 480 + i * step;
        const w = (i % 3 === 1 ? 700 : 590) * (0.45 + 0.55 * k), h = (i % 3 === 1 ? 560 : 770) * k;
        const mat = 0.045, rot = rots[i % 6];
        layers.push(slot(x - Math.sin(rot) * h * 0.5, ropeY(x) + h / 2 + mat * w + w * 0.05, w, h, tints[i % 5], { rot, mat, peg: '#E5412B' }));
      }
      layers.push(text('Prázdniny na šňůře', 90, H * 0.82, { font: 'rukopis', size: H * 0.1, wrap: null }));
      return { ratio, frames: n, bg, layers };
    },
  },
  {
    id: 'vlna', name: 'Vlna', hint: 'Kulaté výřezy střídavě nad a pod vlnou',
    build(n, ratio) {
      const H = frameH(ratio), T = n * F, bg = '#F7C6BD';
      const waves = Math.round(T / 864), half = T / waves, amp = H * 0.15, thick = H * 0.2, c = H * 0.5, k = 0.3642;
      const edge = (off: number, from: number, to: number) => {
        // kosinus složený z Bézierových oblouků; směr podle from/to
        const dir = to > from ? 1 : -1, steps = waves;
        let s = '';
        for (let i = 0; i < steps; i++) {
          const a = from + dir * i * half, b = a + dir * half;
          const ya = c + off + amp * Math.cos((a / half) * Math.PI), yb = c + off + amp * Math.cos((b / half) * Math.PI);
          s += `C${r1(a + (b - a) * k)} ${r1(ya)} ${r1(b - (b - a) * k)} ${r1(yb)} ${r1(b)} ${r1(yb)}`;
        }
        return s;
      };
      const end = T, yAt = (x: number) => c + amp * Math.cos((x / half) * Math.PI);
      const d = `M0 ${r1(yAt(0) - thick / 2)}${edge(-thick / 2, 0, end)}L${end} ${r1(yAt(end) + thick / 2)}${edge(thick / 2, end, 0)}Z`;
      const layers: Layer[] = [ribbon(d, T, H, '#E5412B')];
      const tints = ['#0F3B45', '#F0B429', '#24596A', '#D9694F'], D = H * 0.44;
      for (let i = 1; i < waves; i++) {
        const x = i * half, up = i % 2 === 0;
        // na hřebeni vlny je místo pod ní, v údolí nad ní
        layers.push(slot(x, up ? H * 0.27 : H * 0.73, D, D, tints[i % 4], { mask: 'circle' }));
      }
      layers.push(text('Celý den\nve vodě', 76, H * 0.05, { font: 'oblouk', size: H * 0.066 }));
      return { ratio, frames: n, bg, layers };
    },
  },
  {
    id: 'titulek', name: 'Titulek', hint: 'Obří nápis přes celý pás a fotky přes něj',
    build(n, ratio) {
      const H = frameH(ratio), T = n * F, bg = '#12181B';
      const words = ['VÝLET', 'DLOUHÝ VÍKEND', 'DLOUHÝ VÍKEND VENKU', 'DLOUHÝ VÍKEND VENKU U VODY'];
      const target = H * 0.66, margin = 90;
      const t0 = { font: 'plakat' as const, size: 100, wrap: null };
      const width = (t: string) => layoutText({ ...t0, text: t }).w;
      const phrase = words.find((w) => width(w) * target * 1.05 >= T - 2 * margin) ?? words[3];
      const size = Math.min(target * 1.05, (T - 2 * margin) / width(phrase));
      const reps = Math.max(1, Math.ceil((T - margin) / (width(`${phrase} `) * size) - 0.15));
      const line = Array.from({ length: reps }, () => phrase).join(' ');
      const big = text(line, margin, 0, { font: 'plakat', size, color: '#F0B429', wrap: null });
      const layers: Layer[] = [{ ...big, y: H * 0.5 }];
      const tints = ['#E5412B', '#3F7C85', '#D7E5EC', '#F08E7E'];
      for (let i = 1; i < n; i++) {
        const tall = i % 2 === 1, w = tall ? 430 : 600, h = (tall ? 0.38 : 0.27) * H;
        layers.push(slot(i * F + (tall ? 40 : -90), tall ? H * 0.77 : H * 0.18, w, h, tints[i % 4]));
      }
      layers.push(slot(T - 290, H * (n % 2 ? 0.83 : 0.16), 420, H * 0.24, tints[n % 4]));
      return { ratio, frames: n, bg, layers };
    },
  },
  {
    id: 'schody', name: 'Schody', hint: 'Fotky stojí na schodech, po kterých se stoupá',
    build(n, ratio) {
      const H = frameH(ratio), T = n * F, bg = '#F0B429';
      const count = Math.round(T / (0.75 * F)), step = T / count, level = [0, 1, 2, 3, 2, 1];
      const y = (i: number) => H * (0.9 - 0.085 * level[i % 6]);
      let d = `M0 ${H}`;
      for (let i = 0; i < count; i++) d += `L${r1(i * step)} ${r1(y(i))}L${r1(Math.min(T, (i + 1) * step))} ${r1(y(i))}`;
      d += `L${T} ${H}Z`;
      const layers: Layer[] = [ribbon(d, T, H, '#0F3B45')];
      const tints = ['#E5412B', '#24596A', '#F7C6BD', '#3F7C85', '#FFFFFF'];
      for (let i = 0; i < count; i++) {
        const cx = (i + 0.5) * step;
        const w = i % 2 ? 560 : 640, h = H * (i % 2 ? 0.46 : 0.38);
        layers.push(slot(cx, y(i) - h / 2, w, h, tints[i % 5] === '#FFFFFF' ? '#D9694F' : tints[i % 5]));
      }
      layers.push(text('Krok za krokem', 70, H * 0.09, { font: 'stroj', size: H * 0.075, wrap: 900 }));
      return { ratio, frames: n, bg, layers };
    },
  },
  {
    id: 'arkada', name: 'Arkáda', hint: 'Podloubí s okny, která přesahují přes hrany',
    build(n, ratio) {
      const H = frameH(ratio), T = n * F, bg = '#1F5A4C';
      const layers: Layer[] = [
        shape('rect', T / 2, H * 0.95, T, H * 0.1, '#F7C6BD'),
        shape('rect', T / 2, H * 0.895, T, H * 0.012, '#0F3B45'),
      ];
      const count = Math.round(T / 720), gap = T / count, w = 580, h = H * 0.62, base = H * 0.889;
      const tints = ['#F0B429', '#E5412B', '#A9D3C8', '#F08E7E'];
      for (let i = 0; i < count; i++) {
        layers.push(slot((i + 0.5) * gap, base - h / 2, w, h, tints[i % 4], { mask: 'arch' }));
      }
      layers.push(text('Pod oblouky', 70, H * 0.075, { font: 'moda', size: H * 0.105, color: '#F7E3DE', wrap: null }));
      return { ratio, frames: n, bg, layers };
    },
  },
];
