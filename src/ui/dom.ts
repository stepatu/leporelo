import { icons, type IconName } from './icons';

type Props<K extends keyof HTMLElementTagNameMap> =
  Partial<Omit<HTMLElementTagNameMap[K], 'style' | 'dataset'>> & {
    class?: string; style?: string; aria?: Record<string, string>; data?: Record<string, string>;
  };
type Kid = Node | string | null | false | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> | null = null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    const { class: cls, style, aria, data, ...rest } = props;
    if (cls) el.className = cls;
    if (style) el.style.cssText = style;
    for (const [k, v] of Object.entries(aria ?? {})) el.setAttribute(k === 'role' ? k : `aria-${k}`, v);
    for (const [k, v] of Object.entries(data ?? {})) el.dataset[k] = v;
    Object.assign(el, rest);
  }
  el.append(...kids.filter((k): k is Node | string => !!k));
  return el;
}

export function icon(name: IconName, size = 24): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
  return t.content.firstElementChild as SVGSVGElement;
}

export function iconButton(name: IconName, label: string, onclick: () => void, cls = ''): HTMLButtonElement {
  return h('button', { type: 'button', class: `icon-btn ${cls}`, aria: { label }, onclick }, icon(name));
}

/** Zprávy musí být i nad otevřeným <dialog>, proto se stěhují do toho nejvyššího. */
function toastHost(): HTMLElement {
  const host = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
  const box = document.getElementById('toasts') ?? h('div', { id: 'toasts', aria: { role: 'status', live: 'polite' } });
  if (box.parentElement !== host) host.append(box);
  return box;
}

/** Krátká zpráva dole; vrací funkci, která ji změní nebo zavře. */
export function toast(msg: string, opts: { action?: string; onAction?: () => void; ms?: number } = {}) {
  const text = h('span', null, msg);
  const el = h('div', { class: 'toast' }, text);
  const close = () => { clearTimeout(t); el.remove(); };
  if (opts.action) {
    el.append(h('button', { type: 'button', onclick: () => { close(); opts.onAction?.(); } }, opts.action));
  }
  toastHost().append(el);
  const ms = opts.ms ?? 3200;
  const t = ms > 0 ? window.setTimeout(close, ms) : 0;
  return { set: (m: string) => { text.textContent = m; }, close };
}

/**
 * Panel vysunutý zdola. Používá <dialog>, takže zbytek stránky je neaktivní
 * a Esc nebo klepnutí mimo ho zavře.
 */
export function sheet(title: string, body: Node[], opts: { full?: boolean; onClose?: () => void } = {}) {
  const dlg = h('dialog', { class: `sheet${opts.full ? ' sheet-full' : ''}`, aria: { label: title } },
    h('div', { class: 'sheet-in' },
      h('header', { class: 'sheet-head' }, h('h2', null, title), iconButton('close', 'Zavřít', () => close())),
      h('div', { class: 'sheet-body' }, ...body)));
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => {
    const box = dlg.querySelector('#toasts');
    if (box) document.body.append(box);
    dlg.remove();
    opts.onClose?.();
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  // žádné tlačítko nemá po otevření svítit jako zaostřené
  (document.activeElement as HTMLElement | null)?.blur();
  return { el: dlg, close };
}

export function confirmSheet(title: string, text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    let ok = false;
    const s = sheet(title, [
      h('p', { class: 'lead' }, text),
      h('div', { class: 'row-btns' },
        h('button', { type: 'button', class: 'btn', onclick: () => s.close() }, 'Zpět'),
        h('button', { type: 'button', class: 'btn btn-main', onclick: () => { ok = true; s.close(); } }, action)),
    ], { onClose: () => resolve(ok) });
  });
}

export function segmented<T extends string>(label: string, items: { v: T; t: string | Node; label?: string }[], value: T, onPick: (v: T) => void) {
  const btns = items.map((it) => h('button', {
    type: 'button', aria: { pressed: String(it.v === value), ...(it.label ? { label: it.label } : {}) },
    onclick: () => { set(it.v); onPick(it.v); },
  }, it.t));
  const set = (v: T) => items.forEach((it, i) => btns[i].setAttribute('aria-pressed', String(it.v === v)));
  return { el: h('div', { class: 'segmented', aria: { role: 'group', label } }, ...btns), set };
}

export function stepper(label: string, value: number, min: number, max: number, fmt: (n: number) => string, onChange: (n: number) => void) {
  const out = h('output', { class: 'stepper-val' });
  const less = iconButton('minus', 'Ubrat snímek', () => go(value - 1));
  const more = iconButton('plus', 'Přidat snímek', () => go(value + 1));
  const range = h('input', {
    type: 'range', min: String(min), max: String(max), step: '1', aria: { label },
    oninput: () => go(Number(range.value)),
  });
  const show = () => {
    out.textContent = fmt(value);
    range.value = String(value);
    less.disabled = value <= min;
    more.disabled = value >= max;
  };
  const go = (n: number) => {
    const next = Math.min(max, Math.max(min, n));
    if (next === value) return;
    value = next;
    show();
    onChange(next);
  };
  show();
  return { el: h('div', { class: 'stepper' }, h('div', { class: 'stepper-row' }, less, out, more), range), set: (n: number) => { value = n; show(); } };
}
