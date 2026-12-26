import { FORMATS, frameH, FRAME_W, type Ratio } from '../model';
import { h, segmented } from './dom';

/** Čtyři formáty jako listy ve skutečném poměru stran; přepínač je otočí na šířku. */
export function formatPicker(value: Ratio | null, onPick: (r: Ratio) => void): HTMLElement {
  let wide = !!value && FORMATS.some((f) => f.wide === value && f.up !== value);
  let now = value;
  const tiles = h('div', { class: 'formats' });
  const draw = () => {
    tiles.replaceChildren(...FORMATS.map((f) => {
      const r = wide ? f.wide : f.up, k = 62 / Math.max(FRAME_W, frameH(r));
      return h('button', {
        type: 'button', aria: { pressed: String(r === now) }, onclick: () => { now = r; draw(); onPick(r); },
      }, h('span', { class: 'format-box' }, h('i', { style: `width:${FRAME_W * k}px;height:${frameH(r) * k}px` })),
      h('strong', null, r), h('span', null, f.use));
    }));
  };
  draw();
  const turn = segmented<'up' | 'wide'>('Orientace', [{ v: 'up', t: 'Na výšku' }, { v: 'wide', t: 'Na šířku' }], wide ? 'wide' : 'up', (v) => {
    wide = v === 'wide';
    const f = FORMATS.find((x) => x.up === now || x.wide === now);
    if (f && now) { const r = wide ? f.wide : f.up; if (r !== now) { now = r; onPick(r); } }
    draw();
  });
  return h('div', { class: 'opts' }, tiles, turn.el);
}
