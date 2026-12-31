import { rowPic, strip } from '../strip';
import { layerPic } from '../assets';
import { framePhotos, layoutFrame, MAX_CELLS } from '../grid';
import { frameH, FRAME_W, MAX_FRAMES, plural, type Doc, type PhotoLayer } from '../model';
import { frameEmpty, scatter, spread } from '../ops';
import { dispose, h, icon, iconButton, segmented, sheet } from './dom';

export const photosLabel = (n: number): string => plural(n, 'fotka', 'fotky', 'fotek');
/** „3 fotky a 1 video“ */
export function itemsLabel(list: PhotoLayer[]): string {
  const v = list.filter((p) => p.video).length, f = list.length - v;
  return [f && photosLabel(f), v && plural(v, 'video', 'videa', 'videí')].filter(Boolean).join(' a ');
}

type Mode = 'here' | 'new' | 'free';

/** Kam s vybranými fotkami: do tohoto snímku, na další snímky, nebo volně navrch. Výsledek je vidět hned. */
export function arrangeSheet(doc: Doc, frame: number, photos: PhotoLayer[], onDone: (doc: Doc, frame: number, mode: Mode) => void): void {
  const clips = photos.some((p) => p.video), n = photos.length, old = framePhotos(doc, frame), blank = frameEmpty(doc, frame);
  const start = blank ? frame : frame + 1;
  const room = MAX_FRAMES - doc.frames + (blank ? 1 : 0);
  const minPer = Math.max(1, Math.ceil(n / Math.max(1, room))), maxPer = Math.min(MAX_CELLS, n);
  const modes: { v: Mode; t: string }[] = [];
  if (old.length + n <= MAX_CELLS && !blank) modes.push({ v: 'here', t: `Na snímek ${frame + 1}` });
  if (room > 0 && minPer <= MAX_CELLS) modes.push({ v: 'new', t: blank ? 'Do rozvržení' : 'Na další' });
  modes.push({ v: 'free', t: 'Volně' });
  let mode = modes[0].v, per = Math.max(minPer, n <= 5 ? n : 4), pick = 0, result = doc;

  const view = h('div', { class: 'arrange-view' });
  const count = h('output', { class: 'stepper-val' });
  const less = iconButton('minus', 'Méně na snímek', () => { per--; pick = 0; draw(); });
  const more = iconButton('plus', 'Víc na snímek', () => { per++; pick = 0; draw(); });
  const steps = h('div', { class: 'stepper-row' }, less, count, more);
  const mix = h('button', { type: 'button', class: 'btn', onclick: () => { pick++; draw(); } }, icon('shuffle'), 'Jiné rozvržení');

  const draw = () => {
    per = Math.min(maxPer, Math.max(minPer, per));
    let from = frame, to = frame;
    if (mode === 'here') result = layoutFrame(doc, frame, [...old, ...photos], undefined, { pick });
    else if (mode === 'free') result = scatter(doc, photos, frame);
    else {
      result = spread(doc, photos, per, start, pick);
      from = start;
      to = Math.min(result.frames - 1, start + Math.ceil(n / per) - 1);
    }
    count.textContent = `${clips ? plural(per, 'záběr', 'záběry', 'záběrů') : photosLabel(per)} na snímek`;
    less.disabled = per <= minPer;
    more.disabled = per >= maxPer;
    steps.hidden = mode !== 'new' || maxPer <= minPer;
    mix.hidden = mode === 'free';
    // jen snímky, kterých se vložení týká
    const k = to - from + 1, ratio = frameH(doc.ratio) / FRAME_W;
    const part: Doc = { ...result, frames: k, grids: [], layers: result.layers.map((l) => ({ ...l, x: l.x - from * FRAME_W })) };
    const s = strip(part, 420, layerPic);
    const c = rowPic(s, s.width, s.height, k, ratio, 350, 230);
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', `Náhled: ${plural(k, 'snímek', 'snímky', 'snímků')}`);
    s.width = 0;
    dispose(view);
    view.replaceChildren(c);
  };

  const s = sheet(itemsLabel(photos), [
    view,
    ...(modes.length > 1 ? [segmented<Mode>('Kam vložit', modes, mode, (m) => { mode = m; pick = 0; draw(); }).el] : []),
    h('div', { class: 'arrange-opts' }, steps, mix),
    h('button', { type: 'button', class: 'btn btn-main btn-big', onclick: () => { s.close(); onDone(result, mode === 'new' ? start : frame, mode); } }, 'Vložit'),
  ]);
  draw();
}
