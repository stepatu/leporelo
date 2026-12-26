import type { FontId } from './model';

export interface FontDef {
  id: FontId;
  label: string;
  family: string;
  weight: number;
  italic?: boolean;
  /** výška řádku v násobcích velikosti */
  lh: number;
}

export const FONTS: FontDef[] = [
  { id: 'grotesk', label: 'Grotesk', family: 'Svenk Grotesk', weight: 700, lh: 1.08 },
  { id: 'plakat', label: 'Plakát', family: 'Svenk Plakat', weight: 400, lh: 1.16 },
  { id: 'oblouk', label: 'Oblouk', family: 'Svenk Oblouk', weight: 800, lh: 1.16 },
  { id: 'kniha', label: 'Kniha', family: 'Svenk Kniha', weight: 400, lh: 1.12 },
  { id: 'moda', label: 'Móda', family: 'Svenk Moda', weight: 500, italic: true, lh: 1.12 },
  { id: 'rukopis', label: 'Rukopis', family: 'Svenk Rukopis', weight: 700, lh: 0.98 },
  { id: 'stroj', label: 'Stroj', family: 'Svenk Stroj', weight: 700, lh: 1.14 },
  { id: 'mriz', label: 'Mříž', family: 'Svenk Mriz', weight: 600, lh: 0.96 },
];

const byId = new Map(FONTS.map((f) => [f.id, f]));
export const fontDef = (id: FontId): FontDef => byId.get(id) ?? FONTS[0];

export const cssFont = (f: FontDef, px: number): string =>
  `${f.italic ? 'italic ' : ''}${f.weight} ${px}px "${f.family}", sans-serif`;

/**
 * Canvas písmo nestahuje sám a při prvním kreslení by použil náhradní.
 * Vzorek obsahuje znaky z obou částí písma (základní i „latin-ext“ s ř, ž, ě).
 */
const SAMPLE = 'Příliš žluťoučký kůň ĎŇŘ';
let ready: Promise<void> | null = null;
export function loadFonts(): Promise<void> {
  ready ??= Promise.all(
    FONTS.map((f) => document.fonts.load(cssFont(f, 40), SAMPLE).catch(() => [])),
  ).then(() => undefined);
  return ready;
}
