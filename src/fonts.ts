import type { FontId } from './model';

export type FontGroup = 'svatebni' | 'tucna' | 'psana' | 'klasicka' | 'stroj';
export const FONT_GROUPS: { id: FontGroup; label: string }[] = [
  { id: 'svatebni', label: 'Svatební' }, { id: 'tucna', label: 'Tučná' }, { id: 'psana', label: 'Ručně psaná' }, { id: 'klasicka', label: 'Klasická' }, { id: 'stroj', label: 'Typewriter' },
];

export interface FontDef {
  id: FontId;
  label: string;
  family: string;
  group: FontGroup;
  weight: number;
  italic?: boolean;
  /** výška řádku v násobcích velikosti */
  lh: number;
}

export const FONTS: FontDef[] = [
  { id: 'podpis', label: 'Podpis', family: 'Svenk Podpis', group: 'svatebni', weight: 500, lh: 1.34 },
  { id: 'neha', label: 'Něha', family: 'Svenk Neha', group: 'svatebni', weight: 400, lh: 1.12 },
  { id: 'pero', label: 'Pero', family: 'Svenk Pero', group: 'svatebni', weight: 700, lh: 1 },
  { id: 'zavoj', label: 'Závoj', family: 'Svenk Zavoj', group: 'svatebni', weight: 300, italic: true, lh: 1.06 },
  { id: 'magazin', label: 'Magazín', family: 'Svenk Magazin', group: 'svatebni', weight: 400, italic: true, lh: 1.06 },
  { id: 'moda', label: 'Móda', family: 'Svenk Moda', group: 'svatebni', weight: 500, italic: true, lh: 1.12 },
  { id: 'salon', label: 'Salon', family: 'Svenk Salon', group: 'svatebni', weight: 400, lh: 1.16 },
  { id: 'vanek', label: 'Vánek', family: 'Svenk Vanek', group: 'svatebni', weight: 300, lh: 1.16 },
  { id: 'cista', label: 'Čistá', family: 'Svenk Cista', group: 'svatebni', weight: 400, lh: 1.18 },

  { id: 'plakat', label: 'Plakát', family: 'Svenk Plakat', group: 'tucna', weight: 400, lh: 1.16 },
  { id: 'uder', label: 'Úder', family: 'Svenk Uder', group: 'tucna', weight: 900, lh: 1.08 },
  { id: 'titul', label: 'Titul', family: 'Svenk Titul', group: 'tucna', weight: 400, lh: 1.02 },
  { id: 'siroka', label: 'Široká', family: 'Svenk Siroka', group: 'tucna', weight: 800, lh: 1.08 },
  { id: 'oblouk', label: 'Oblouk', family: 'Svenk Oblouk', group: 'tucna', weight: 800, lh: 1.16 },
  { id: 'blok', label: 'Blok', family: 'Svenk Blok', group: 'tucna', weight: 400, lh: 1.14 },
  { id: 'zlom', label: 'Zlom', family: 'Svenk Zlom', group: 'tucna', weight: 400, lh: 1.12 },

  { id: 'rukopis', label: 'Rukopis', family: 'Svenk Rukopis', group: 'psana', weight: 400, lh: 0.94 },
  { id: 'vzkaz', label: 'Vzkaz', family: 'Svenk Vzkaz', group: 'psana', weight: 400, lh: 1.16 },
  { id: 'skica', label: 'Skica', family: 'Svenk Skica', group: 'psana', weight: 400, lh: 1.1 },
  { id: 'stetec', label: 'Štětec', family: 'Svenk Stetec', group: 'psana', weight: 400, lh: 1.02 },

  { id: 'grotesk', label: 'Grotesk', family: 'Svenk Grotesk', group: 'klasicka', weight: 700, lh: 1.08 },
  { id: 'cesta', label: 'Cesta', family: 'Svenk Cesta', group: 'klasicka', weight: 400, lh: 0.98 },
  { id: 'kniha', label: 'Kniha', family: 'Svenk Kniha', group: 'klasicka', weight: 400, lh: 1.12 },

  { id: 'elite', label: 'Typewriter', family: 'Svenk Elite', group: 'stroj', weight: 400, lh: 1.2 },
  { id: 'stroj', label: 'Stroj', family: 'Svenk Stroj', group: 'stroj', weight: 700, lh: 1.14 },
  { id: 'redakce', label: 'Redakce', family: 'Svenk Redakce', group: 'stroj', weight: 400, lh: 1.16 },
];

const byId = new Map(FONTS.map((f) => [f.id, f]));
export const fontDef = (id: FontId): FontDef => byId.get(id) ?? byId.get('grotesk')!;

export const cssFont = (f: FontDef, px: number): string =>
  `${f.italic ? 'italic ' : ''}${f.weight} ${px}px "${f.family}", sans-serif`;

/**
 * Canvas písmo nestahuje sám a při prvním kreslení by použil náhradní.
 * Vzorek obsahuje znaky z obou částí písma (základní i „latin-ext“ s ř, ž, ě).
 */
const SAMPLE = 'Příliš žluťoučký kůň ĎŇŘ';
const loading = new Map<FontId, Promise<void>>();
const isReady = new Set<FontId>();
export const fontReady = (id: FontId): boolean => isReady.has(fontDef(id).id);

export function loadFont(id: FontId): Promise<void> {
  const f = fontDef(id);
  let p = loading.get(f.id);
  if (!p) {
    p = document.fonts.load(cssFont(f, 40), SAMPLE).then(() => { isReady.add(f.id); }, () => { loading.delete(f.id); });
    loading.set(f.id, p);
  }
  return p;
}
/** Písma, která dokument opravdu používá, a písmo rozhraní. */
export const loadFonts = async (ids: FontId[] = []): Promise<void> => { await Promise.all(['grotesk' as const, ...ids].map(loadFont)); };
