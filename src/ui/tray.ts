/** Dvouřádkové panely nad lištou: nahoře záložky, dole posuvník nebo výběr. */
import { dispose, h, icon } from './dom';
import type { IconName } from './icons';

export interface Tab { id: string; label: string; body: () => { el: HTMLElement; sync?: () => void } }
export interface TrayAction { label: string; run: () => void }
export interface Tray { el: HTMLElement; sync: () => void; tall?: boolean; extra?: boolean }

export const SWATCHES: [string, string][] = [
  ['#FFFFFF', 'Bílá'], ['#12181B', 'Černá'], ['#0F3B45', 'Petrolejová'], ['#24596A', 'Modrozelená'], ['#D7E5EC', 'Obloha'],
  ['#A9D3C8', 'Máta'], ['#1F5A4C', 'Smrk'], ['#F0B429', 'Hořčice'], ['#E5412B', 'Rajče'], ['#8E2F3F', 'Višeň'],
  ['#F7C6BD', 'Růžová'], ['#FFC23D', 'Šafrán'], ['#7C54F0', 'Ametyst'], ['#3A1D8A', 'Fialová'], ['#C9BFE3', 'Šeřík'], ['#ECEAE4', 'Papír'], ['#7A7F80', 'Šedá'],
];

export function tabTray(tabs: Tab[], start: string, onTab: (id: string) => void, actions: TrayAction[] = []): Tray {
  let cur = tabs.some((t) => t.id === start) ? start : tabs[0].id;
  let body: ReturnType<Tab['body']> = { el: h('div') };
  const hold = h('div', { class: 'tray-body' });
  const btns = tabs.map((t) => h('button', { type: 'button', class: 'tab', onclick: () => show(t.id) }, t.label));
  const row = h('div', { class: 'tabs' }, ...btns,
    ...actions.map((a) => h('button', { type: 'button', class: 'tab tab-act', onclick: a.run }, a.label)));
  const show = (id: string) => {
    cur = id;
    onTab(id);
    btns.forEach((b, i) => b.setAttribute('aria-pressed', String(tabs[i].id === id)));
    dispose(hold);
    body = tabs.find((t) => t.id === id)!.body();
    hold.replaceChildren(body.el);
    body.sync?.();
    requestAnimationFrame(() => {
      const b = btns[tabs.findIndex((t) => t.id === id)];
      row.scrollTo({ left: b.offsetLeft - row.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' });
      body.el.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    });
  };
  show(cur);
  return { el: h('div', { class: 'tray2' }, row, hold), sync: () => body.sync?.(), tall: true };
}

export interface SliderOpts {
  label: string; min: number; max: number; step?: number; zero?: number;
  get: () => number; set: (v: number) => void; commit: () => void; fmt?: (v: number) => string;
}
export function slider(o: SliderOpts): { el: HTMLElement; sync: () => void } {
  const zero = o.zero ?? 0;
  const out = h('output', { class: 'size-num' });
  const range = h('input', {
    type: 'range', min: String(o.min), max: String(o.max), step: String(o.step ?? 1), aria: { label: o.label },
    oninput: () => {
      let v = Number(range.value);
      if (o.min < zero && Math.abs(v - zero) < (o.max - o.min) * 0.02) v = zero; // drobné přichycení k nule
      o.set(v);
    },
    onchange: () => o.commit(),
  });
  const reset = h('button', { type: 'button', class: 'icon-btn', aria: { label: `Vrátit: ${o.label}` }, onclick: () => { o.set(zero); o.commit(); } }, icon('undo', 20));
  const sync = () => {
    const v = o.get();
    range.value = String(v);
    out.textContent = o.fmt ? o.fmt(v) : String(Math.round(v));
    reset.disabled = Math.abs(v - zero) < 1e-6;
  };
  return { el: h('div', { class: 'panel-row panel-size' }, range, out, reset), sync };
}

export function colorRow(get: () => string, set: (c: string) => void, commit: () => void, lead: HTMLElement[] = []): { el: HTMLElement; sync: () => void } {
  const btns = SWATCHES.map(([c, name]) => h('button', {
    type: 'button', class: 'swatch', style: `--c:${c}`, aria: { label: name }, onclick: () => { set(c); commit(); },
  }));
  const custom = h('input', {
    type: 'color', aria: { label: 'Vlastní barva' },
    oninput: () => set(custom.value.toUpperCase()), onchange: () => { set(custom.value.toUpperCase()); commit(); },
  });
  const own = h('label', { class: 'swatch swatch-own' }, icon('dropper', 20), custom);
  const sync = () => {
    const now = get().toUpperCase();
    let known = false;
    SWATCHES.forEach(([c], i) => { const on = c === now; known ||= on; btns[i].setAttribute('aria-pressed', String(on)); });
    own.classList.toggle('on', !known);
    own.style.setProperty('--c', known ? 'transparent' : now);
    custom.value = now.toLowerCase();
  };
  return { el: h('div', { class: 'panel-row' }, ...lead, own, ...btns), sync };
}

export const buttonRow = (items: { icon: IconName; label: string; run: () => void; off?: boolean }[]): HTMLElement =>
  h('div', { class: 'panel-row' }, ...items.map((i) =>
    h('button', { type: 'button', class: 'act', disabled: !!i.off, onclick: i.run }, icon(i.icon, 22), h('span', null, i.label))));
