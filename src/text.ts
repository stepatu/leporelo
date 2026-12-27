import { cssFont, fontDef, fontReady } from './fonts';
import type { TextLayer } from './model';

/** Rozvržení textu v násobcích velikosti písma, aby šlo při zvětšování použít znovu. */
export interface TextLayout {
  lines: { t: string; w: number }[];
  w: number;
  h: number;
  lh: number;
  cap: number;
}

const REF = 100;
let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, TextLayout>();

export function layoutText(l: Pick<TextLayer, 'text' | 'font' | 'size' | 'wrap'>): TextLayout {
  const wrapEm = l.wrap === null ? null : l.wrap / l.size;
  const key = `${l.font}|${wrapEm === null ? '-' : wrapEm.toFixed(4)}|${l.text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  ctx ??= document.createElement('canvas').getContext('2d')!;
  const def = fontDef(l.font);
  ctx.font = cssFont(def, REF);
  const measure = (s: string) => ctx!.measureText(s).width / REF;

  const lines: { t: string; w: number }[] = [];
  for (const para of l.text.split('\n')) {
    if (wrapEm === null) { lines.push({ t: para, w: measure(para) }); continue; }
    let cur = '';
    for (const word of para.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && measure(next) > wrapEm) {
        lines.push({ t: cur, w: measure(cur) });
        cur = word;
      } else cur = next;
    }
    lines.push({ t: cur, w: measure(cur) });
  }
  const out: TextLayout = {
    lines,
    w: Math.max(0.3, ...lines.map((x) => x.w)),
    h: lines.length * def.lh,
    lh: def.lh,
    cap: (ctx.measureText('H').actualBoundingBoxAscent || 70) / REF,
  };
  // s náhradním písmem by si paměť zapamatovala špatné šířky
  if (cache.size > 400) cache.clear();
  if (fontReady(l.font)) cache.set(key, out);
  return out;
}
