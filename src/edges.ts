/** Kolik místa zůstane kolem fotek: přes celý snímek, s okrajem, vzdušně, nebo s řádkem na popisek. */
import { loadFonts } from './fonts';
import { gridAt } from './grid';
import { frameH, FRAME_W, isDark, newText, type Doc, type Grid, type Ratio } from './model';
import { sizeOf } from './render';

export type EdgeId = 'kraj' | 'okraj' | 'vzduch' | 'popisek';
export type Edge = Pick<Grid, 'gap' | 'margin' | 'pad'>;
export const EDGES: { v: EdgeId; t: string }[] = [{ v: 'kraj', t: 'Do kraje' }, { v: 'okraj', t: 'S okrajem' }, { v: 'vzduch', t: 'Vzdušné' }, { v: 'popisek', t: 'S popiskem' }];

export function edgeOf(id: EdgeId, ratio: Ratio): Edge {
  const H = frameH(ratio);
  if (id === 'okraj') return { gap: 20, margin: 64 };
  if (id === 'vzduch') return { gap: 82, margin: 0, pad: { x: 148, t: Math.round(H * 0.085), b: Math.round(H * 0.085) } };
  if (id === 'popisek') return { gap: 20, margin: 0, pad: { x: 82, t: 62, b: 142 } };
  return { gap: 0, margin: 0 };
}
export const edgeId = (g: Grid | undefined): EdgeId => (!g ? 'kraj' : g.pad?.b ? (g.pad.b > g.pad.t ? 'popisek' : 'vzduch') : g.margin ? 'okraj' : 'kraj');

/** Pár slov vlevo a datum vpravo pod fotkami; co už na snímku je napsané, zůstane. */
export async function withCaption(doc: Doc, frame: number, left = 'Napiš pár slov', right = 'datum'): Promise<Doc> {
  const g = gridAt(doc, frame), from = frame * FRAME_W;
  if (edgeId(g) !== 'popisek' || doc.layers.some((l) => l.type === 'text' && l.x > from && l.x < from + FRAME_W)) return doc;
  await loadFonts(['kniha']);
  const y = frameH(doc.ratio) - g!.pad!.b / 2, color = isDark(doc.bg) ? '#FFFFFF' : '#1B1A1E', x = g!.pad!.x;
  const make = (text: string, side: 'left' | 'right') => {
    const t = { ...newText(doc, text, 0), font: 'kniha' as const, size: 29, color, wrap: null, align: side, y }, w = sizeOf(t).w;
    return { ...t, x: side === 'left' ? from + x + w / 2 : from + FRAME_W - x - w / 2 };
  };
  return { ...doc, layers: [...doc.layers, make(left, 'left'), make(right, 'right')] };
}
