import type { EditorState } from '../editor-state';
import { catalog, framePhotos, gridAt, layoutFrame, leaves, MAX_CELLS, measure, parse, sameLayout } from '../grid';
import { frameH, FRAME_W, MAX_FRAMES, plural, type Ratio, type Tree } from '../model';
import { insertFrame } from '../ops';
import { h, icon, sheet, toast } from './dom';

const SHADES = ['#0F3B45', '#3F6C75', '#24596A', '#5B858B', '#7FA3A6'];

/** Obrázek rozvržení ve skutečném poměru stran snímku. */
export function layoutPic(src: string | null, ratio: Ratio, w: number): HTMLCanvasElement {
  const ht = Math.round((w * frameH(ratio)) / FRAME_W), c = h('canvas', { width: w * 3, height: ht * 3, style: `width:${w}px;height:${ht}px` });
  const x = c.getContext('2d')!;
  x.scale(3, 3);
  x.fillStyle = '#FFFFFF';
  x.fillRect(0, 0, w, ht);
  if (!src) return c;
  let i = 0;
  for (const b of measure({ tree: parse(src), gap: 2.5, margin: 0 }, w, ht).rects.values()) {
    x.fillStyle = SHADES[i++ % SHADES.length];
    x.fillRect(b.l, b.t, b.r - b.l, b.b - b.t);
  }
  return c;
}

/** Přeskládá fotky na snímku; co se nevejde, jde jedním klepnutím vrátit. */
export function applyLayout(ed: EditorState, frame: number, src: string | null): void {
  const now = framePhotos(ed.doc, frame), cells = src ? leaves(parse(src)).length : now.length;
  ed.apply(layoutFrame(ed.doc, frame, now, src ?? undefined));
  if (now.length > cells) toast(`Nevešlo se: ${now.length - cells}`, { action: 'Vrátit', onAction: () => ed.undo() });
}

interface Opts {
  title: string;
  ratio: Ratio;
  /** kolik fotek už na snímku je; jejich skupina bude první */
  photos: number;
  current?: Tree;
  blank?: boolean;
  /** `null` = podle fotek, `''` = prázdný snímek */
  onPick: (src: string | null | '') => void;
}

/** Všechna rozvržení najednou, čtyři v řadě. Nahoře jde nechat jen určitý počet fotek. */
export function layoutSheet(o: Opts): void {
  const aspect = FRAME_W / frameH(o.ratio), first = Math.min(o.photos, MAX_CELLS);
  let only = 0;
  const list = h('div', { class: 'lay-all' });
  const counts = Array.from({ length: MAX_CELLS }, (_, i) => i + 1);
  const chips = [0, ...counts].map((n) => h('button', { type: 'button', class: 'tab', onclick: () => { only = n; draw(); } }, n ? String(n) : 'Vše'));
  const cols = Math.min(4, Math.max(3, Math.round(4 / Math.max(1, aspect))));
  const w = Math.floor((Math.min(window.innerWidth, 560) - 40 - (cols - 1) * 12) / cols);

  const tile = (src: string | null | '', label: string) =>
    h('button', {
      type: 'button', class: 'lay', aria: { label, pressed: String(!!src && !!o.current && sameLayout(o.current, parse(src))) },
      onclick: () => { s.close(); o.onPick(src); },
    }, src === null
      ? h('span', { class: 'lay-word lay-auto', style: `width:${w}px;height:${Math.round(w / aspect)}px` }, icon('shuffle', 26), 'Podle fotek')
      : src === ''
        ? h('span', { class: 'lay-word', style: `width:${w}px;height:${Math.round(w / aspect)}px` }, 'Prázdný')
        : layoutPic(src, o.ratio, w));
  const name = (n: number) => `Rozvržení pro ${plural(n, 'fotku', 'fotky', 'fotek')}`;
  const block = (title: string, tiles: HTMLElement[]) =>
    h('section', null, h('h3', null, title), h('div', { class: 'lay-grid', style: `grid-template-columns:repeat(${cols},1fr)` }, ...tiles));

  const draw = () => {
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(i === only)));
    const parts: HTMLElement[] = [];
    if (only) parts.push(block(name(only), [...(only === first ? [tile(null, 'Podle fotek')] : []), ...catalog(only, aspect).map((s) => tile(s, name(only)))]));
    else {
      if (first) parts.push(block(`Pro ${plural(first, 'tvoji fotku', 'tvoje fotky', 'tvých fotek')}`, [tile(null, 'Podle fotek'), ...catalog(first, aspect).map((s) => tile(s, name(first)))]));
      const rest = counts.filter((n) => n !== first).flatMap((n) => catalog(n, aspect).map((s) => tile(s, name(n))));
      parts.push(block(first ? 'Ostatní' : 'Rozvržení', [...(o.blank ? [tile('', 'Prázdný snímek')] : []), ...rest]));
    }
    list.replaceChildren(...parts);
    list.parentElement?.scrollTo({ top: 0 });
  };
  const s = sheet(o.title, [h('div', { class: 'tabs lay-tabs', aria: { role: 'group', label: 'Počet fotek' } }, ...chips), list], { full: true });
  draw();
}

/** Rozvržení pro existující snímek. */
export const pickLayout = (ed: EditorState, frame: number, done: () => void): void =>
  layoutSheet({
    title: `Rozvržení snímku ${frame + 1}`, ratio: ed.doc.ratio, photos: framePhotos(ed.doc, frame).length, current: gridAt(ed.doc, frame)?.tree,
    onPick: (src) => { applyLayout(ed, frame, src || null); done(); },
  });

/** Nový snímek: prázdný, nebo rovnou s poli, do kterých stačí klepnout. */
export function addPage(ed: EditorState, at: number, show: (frame: number) => void): void {
  if (ed.doc.frames >= MAX_FRAMES) return;
  layoutSheet({
    title: 'Nový snímek', ratio: ed.doc.ratio, photos: 0, blank: true,
    onPick: (src) => {
      const doc = insertFrame(ed.doc, at);
      ed.apply(src ? layoutFrame(doc, at, [], src) : doc);
      show(at);
    },
  });
}
