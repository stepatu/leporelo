import { cssFont, FONT_GROUPS, FONTS, fontDef, loadFont } from '../fonts';
import { isDark, type FontId, type TextLayer } from '../model';
import { h, segmented } from './dom';
import { colorRow, slider, tabTray, type Tray } from './tray';

interface Memo { start: string; onTab: (id: string) => void }

/** Písma po skupinách; každé je napsané samo sebou. */
export function fontTray(get: () => TextLayer, set: (f: FontId) => void, memo: Memo): Tray {
  return tabTray(FONT_GROUPS.map((g) => ({
    id: g.id, label: g.label,
    body: () => {
      const fonts = FONTS.filter((f) => f.group === g.id);
      const btns = fonts.map((f) => h('button', {
        type: 'button', class: 'font-chip', style: `font:${cssFont(f, ['svatebni', 'psana'].includes(f.group) ? 27 : 21)};line-height:1.15`,
        // na plátno se smí kreslit až s načteným písmem
        onclick: () => void loadFont(f.id).then(() => set(f.id)),
      }, f.label));
      return { el: h('div', { class: 'panel-row' }, ...btns), sync: () => fonts.forEach((f, i) => btns[i].setAttribute('aria-pressed', String(get()?.font === f.id))) };
    },
  })), fontDef(get().font).group, memo.onTab);
}

type Kind = 'none' | 'blok' | 'radky';

/** Podklad pod textem a stín. */
export function textStyleTray(get: () => TextLayer, set: (c: Partial<TextLayer>) => void, commit: () => void, memo: Memo): Tray {
  const base = () => get()?.bg ?? { kind: 'blok' as const, c: isDark(get()?.color ?? '#FFFFFF') ? '#FFFFFF' : '#12181B', op: 1, r: 0.12 };
  return tabTray([
    { id: 'druh', label: 'Podklad', body: () => {
      const s = segmented<Kind>('Podklad', [{ v: 'none', t: 'Bez' }, { v: 'blok', t: 'Blok' }, { v: 'radky', t: 'Řádky' }], get().bg?.kind ?? 'none', (v) => {
        set({ bg: v === 'none' ? undefined : { ...base(), kind: v } });
        commit();
      });
      return { el: h('div', { class: 'panel-row' }, s.el), sync: () => s.set(get()?.bg?.kind ?? 'none') };
    } },
    { id: 'barva', label: 'Barva podkladu', body: () => colorRow(() => base().c, (c) => set({ bg: { ...base(), c } }), commit) },
    { id: 'kryti', label: 'Krytí', body: () => slider({ label: 'Krytí podkladu', min: 0.1, max: 1, step: 0.01, zero: 1, fmt: (v) => `${Math.round(v * 100)}\u00a0%`, commit, get: () => base().op, set: (op) => set({ bg: { ...base(), op } }) }) },
    { id: 'rohy', label: 'Rohy', body: () => slider({ label: 'Rohy podkladu', min: 0, max: 1, step: 0.01, fmt: (v) => String(Math.round(v * 100)), commit, get: () => base().r, set: (r) => set({ bg: { ...base(), r } }) }) },
    { id: 'stin', label: 'Stín', body: () => slider({ label: 'Stín textu', min: 0, max: 1, step: 0.01, fmt: (v) => String(Math.round(v * 100)), commit, get: () => get()?.sh ?? 0, set: (v) => set({ sh: v || undefined }) }) },
    // s barvou se stín rovnou zapne, jinak by výběr nic neudělal
    { id: 'barva-stinu', label: 'Barva stínu', body: () => colorRow(() => get()?.shc ?? '#000000', (shc) => set({ shc, sh: get()?.sh || 0.6 }), commit) },
  ], memo.start, memo.onTab);
}
