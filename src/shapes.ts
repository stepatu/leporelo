/** Základní tvary, které jde vložit na snímek. */
import { FRAME_W, frameH, uid, type Doc, type ShapeLayer } from './model';

type Def = { id: string; name: string; w: number; h: number } & Pick<ShapeLayer, 'kind' | 'd' | 'vw' | 'vh' | 'stroke'>;

const star = (n: number, r: number): string =>
  Array.from({ length: n * 2 }, (_, i) => {
    const a = (i * Math.PI) / n - Math.PI / 2, k = i % 2 ? r : 1;
    return `${i ? 'L' : 'M'}${(50 + 50 * k * Math.cos(a)).toFixed(1)} ${(50 + 50 * k * Math.sin(a)).toFixed(1)}`;
  }).join('') + 'Z';

export const SHAPES: Def[] = [
  { id: 'obdelnik', name: 'Obdélník', kind: 'rect', w: 480, h: 320 },
  { id: 'kruh', name: 'Kruh', kind: 'ellipse', w: 400, h: 400 },
  { id: 'linka', name: 'Linka', kind: 'path', w: 640, h: 40, vw: 640, vh: 40, d: 'M10 20H630', stroke: 8 },
  { id: 'ramecek', name: 'Rámeček', kind: 'path', w: 640, h: 800, vw: 640, vh: 800, d: 'M6 6H634V794H6Z', stroke: 10 },
  { id: 'krouzek', name: 'Kroužek', kind: 'path', w: 400, h: 400, vw: 400, vh: 400, d: 'M200 6A194 194 0 1 1 199.900 6Z', stroke: 10 },
  { id: 'oblouk', name: 'Oblouk', kind: 'path', w: 420, h: 600, vw: 420, vh: 600, d: 'M0 600V210A210 210 0 0 1 420 210V600Z' },
  { id: 'vlnovka', name: 'Vlnovka', kind: 'path', w: 720, h: 90, vw: 720, vh: 90, d: 'M10 45C40 5 70 5 100 45S160 85 190 45S250 5 280 45S340 85 370 45S430 5 460 45S520 85 550 45S610 5 640 45S690 80 710 50', stroke: 10 },
  { id: 'sipka', name: 'Šipka', kind: 'path', w: 480, h: 180, vw: 480, vh: 180, d: 'M12 90H460M380 16L462 90L380 164', stroke: 14 },
  { id: 'hvezda', name: 'Hvězda', kind: 'path', w: 380, h: 380, vw: 100, vh: 100, d: star(5, 0.42) },
  { id: 'zare', name: 'Záře', kind: 'path', w: 420, h: 420, vw: 100, vh: 100, d: star(12, 0.66) },
  { id: 'srdce', name: 'Srdce', kind: 'path', w: 380, h: 350, vw: 100, vh: 92, d: 'M50 92C18 66 0 48 0 27C0 11 12 0 26 0C36 0 45 5 50 14C55 5 64 0 74 0C88 0 100 11 100 27C100 48 82 66 50 92Z' },
];

export function newShape(doc: Doc, def: Def, frame: number, color: string): ShapeLayer {
  const { id: _, name: __, ...rest } = def;
  return { ...rest, id: uid(), type: 'shape', rot: 0, color, x: (frame + 0.5) * FRAME_W, y: frameH(doc.ratio) / 2 };
}
