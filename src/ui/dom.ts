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

/** Uvolní plátna v části stránky, která se odkládá. iOS by jejich paměť sám vrátil až po dlouhé době a appka by se zasekávala. */
export function dispose(root: ParentNode, keep?: HTMLCanvasElement): void {
  for (const c of root.querySelectorAll('canvas')) if (c !== keep) c.width = c.height = 0;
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
export function toast(msg: string, opts: { action?: string; onAction?: () => void; ms?: number; busy?: boolean; /** zmizí i s dalším dotykem */ brief?: boolean } = {}) {
  const text = h('span', null, msg);
  const el = h('div', { class: 'toast' }, opts.busy && h('i', { class: 'spin', aria: { hidden: 'true' } }), text);
  const close = () => { clearTimeout(t); document.removeEventListener('pointerdown', close, true); el.remove(); };
  if (opts.brief) setTimeout(() => { if (el.isConnected) document.addEventListener('pointerdown', close, true); }, 800);
  if (opts.action) {
    el.append(h('button', { type: 'button', onclick: () => { close(); opts.onAction?.(); } }, opts.action));
  }
  toastHost().append(el);
  const ms = opts.ms ?? 3200;
  const t = ms > 0 ? window.setTimeout(close, ms) : 0;
  return { set: (m: string) => { text.textContent = m; }, close };
}

/** o kolik bodů se smí prst pohnout, aby to bylo pořád klepnutí */
const SLOP = 10;

/**
 * Zavření panelu tažením dolů. Za hlavičku kdykoli, za obsah jen když je odrolovaný úplně
 * nahoru; jinak by se nedalo rolovat. Rozhoduje se hned při prvním pohybu, protože jakmile
 * iOS začne rolovat, už mu to stránka nevezme.
 */
function dragToClose(dlg: HTMLDialogElement, panel: HTMLElement, close: () => void, locked: () => boolean): void {
  let from: { x: number; y: number } | null = null, drag = false, moved = false, dy = 0, last = { y: 0, t: 0 }, speed = 0, tapped = -1e4;
  const free = (e: TouchEvent) => {
    const el = e.target as HTMLElement;
    if (e.touches.length > 1 || !panel.contains(el) || el.closest('input, textarea, [data-drag]')) return false;
    for (let x: HTMLElement | null = el; x && x !== dlg; x = x.parentElement) if (x.scrollTop > 0) return false;
    return true;
  };
  const move = (y: number, ease = '') => {
    panel.style.transition = ease;
    panel.style.transform = y ? `translateY(${y}px)` : '';
    dlg.style.setProperty('--dim', String(Math.max(0, 1 - y / panel.offsetHeight)));
  };
  dlg.addEventListener('touchstart', (e) => {
    from = free(e) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    drag = moved = false;
    speed = 0;
  }, { passive: true });
  dlg.addEventListener('touchmove', (e) => {
    if (!from) return;
    const p = e.touches[0], mx = p.clientX - from.x, my = p.clientY - from.y;
    if (!drag) {
      if (!mx && !my) return;
      if (my <= Math.abs(mx) || !e.cancelable) { from = null; return; }
      drag = true;
      panel.style.animation = 'none';
      last = { y: p.clientY, t: e.timeStamp };
    }
    e.preventDefault();
    if (e.timeStamp > last.t) { speed = (p.clientY - last.y) / (e.timeStamp - last.t); last = { y: p.clientY, t: e.timeStamp }; }
    // prst se při klepnutí skoro vždy o kousek pohne; dokud je to pár bodů, okno stojí a platí klepnutí
    if (!moved && Math.hypot(mx, my) <= SLOP) return;
    moved = true;
    // rozdělaná práce se nedá zavřít omylem, panel jen pruží
    dy = Math.max(0, my - SLOP) * (locked() ? 0.18 : 1);
    move(dy);
  }, { passive: false });
  const end = (e: TouchEvent) => {
    if (!drag) return;
    drag = false;
    from = null;
    if (!moved) {
      // první pohyb už prohlížeči klepnutí vzal, tak ho dokončíme sami
      const hit = (e.target as HTMLElement).closest<HTMLElement>('button, a, label, summary');
      if (e.type === 'touchend' && hit && !hit.matches(':disabled')) { tapped = performance.now(); hit.click(); }
      return;
    }
    const flick = speed > 0.5 && e.timeStamp - last.t < 90 && dy > 20;
    if (e.type === 'touchend' && !locked() && (flick || dy > Math.min(140, panel.offsetHeight * 0.3))) {
      move(panel.offsetHeight, 'transform .2s ease-in');
      setTimeout(close, 190);
    } else move(0, 'transform .24s cubic-bezier(.2, .8, .3, 1)');
  };
  // kdyby prohlížeč klepnutí přece jen poslal, nesmí se tlačítko zmáčknout dvakrát
  dlg.addEventListener('click', (e) => { if (e.isTrusted && performance.now() - tapped < 500) { e.stopPropagation(); e.preventDefault(); } }, true);
  dlg.addEventListener('touchend', end);
  dlg.addEventListener('touchcancel', end);
}

/**
 * Panel vysunutý zdola. Používá <dialog>, takže zbytek stránky je neaktivní
 * a Esc, klepnutí mimo nebo stažení dolů ho zavře. `locked` = právě ne.
 */
export function sheet(title: string, body: Node[], opts: { full?: boolean; onClose?: () => void; locked?: () => boolean } = {}) {
  const panel = h('div', { class: 'sheet-in' },
    h('header', { class: 'sheet-head' }, h('h2', null, title), iconButton('close', 'Zavřít', () => close())),
    h('div', { class: 'sheet-body' }, ...body));
  const dlg = h('dialog', { class: `sheet${opts.full ? ' sheet-full' : ''}`, aria: { label: title } }, panel), locked = opts.locked ?? (() => false);
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => {
    const box = dlg.querySelector('#toasts');
    if (box) document.body.append(box);
    dlg.remove();
    opts.onClose?.();
    dispose(dlg);
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg && !locked()) close(); });
  dragToClose(dlg, panel, close, locked);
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
