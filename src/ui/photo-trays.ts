import { applyAdjust, PRESETS, sameAdjust } from '../adjust';
import { preview } from '../assets';
import type { EditorState } from '../editor-state';
import { catalog, framePhotos, gridAt, layoutFrame, leaves, MAX_CELLS, measure, parse, sameLayout, setGrid } from '../grid';
import { clampCrop, frameH, FRAME_W, type Adjust, type Mask, type PhotoLayer } from '../model';
import { layerBounds } from '../render';
import type { Stage } from '../stage';
import { h, icon, iconButton, segmented, toast } from './dom';
import { buttonRow, colorRow, slider, tabTray, type Tray } from './tray';

interface Memo { start: string; onTab: (id: string) => void }
const pct = (v: number): string => String(Math.round(v * 100));

// ---------- rozvržení snímku ----------

export function layoutTray(ed: EditorState, frame: number, memo: Memo, redraw: () => void): Tray {
  const doc = ed.doc, H = frameH(doc.ratio), have = framePhotos(doc, frame), grid = gridAt(doc, frame);
  let n = Math.max(1, Math.min(MAX_CELLS, grid ? leaves(grid.tree).length : have.length || 3));

  const pick = () => {
    const row = h('div', { class: 'layout-row' });
    const count = h('output', { class: 'layout-n' });
    const less = iconButton('minus', 'Méně polí', () => { n--; draw(); });
    const more = iconButton('plus', 'Víc polí', () => { n++; draw(); });
    const chip = (src: string | null) => {
      const k = 56 / Math.max(FRAME_W, H), w = Math.round(FRAME_W * k), ht = Math.round(H * k), c = h('canvas', { width: w * 3, height: ht * 3, style: `width:${w}px;height:${ht}px` });
      const x = c.getContext('2d')!;
      x.scale(3, 3);
      if (src) {
        let i = 0;
        for (const b of measure({ tree: parse(src), gap: 2.5, margin: 0 }, w, ht).rects.values()) {
          x.fillStyle = ['#0F3B45', '#3F6C75', '#24596A', '#5B858B'][i++ % 4];
          x.fillRect(b.l, b.t, b.r - b.l, b.b - b.t);
        }
      }
      const on = !!src && !!gridAt(ed.doc, frame) && sameLayout(gridAt(ed.doc, frame)!.tree, parse(src));
      return h('button', {
        type: 'button', class: 'layout-chip', aria: { pressed: String(on), label: src ? `Rozvržení pro ${n}` : 'Podle fotek' },
        onclick: () => {
          const now = framePhotos(ed.doc, frame), extra = src ? now.length - n : 0;
          ed.apply(layoutFrame(ed.doc, frame, now, src ?? undefined));
          if (extra > 0) toast(`Nevešlo se: ${extra}`, { action: 'Vrátit', onAction: () => ed.undo() });
          redraw();
        },
      }, src ? c : h('span', { class: 'layout-auto', style: `height:${ht}px` }, icon('shuffle', 22), 'Podle fotek'));
    };
    const draw = () => {
      count.textContent = String(n);
      less.disabled = n <= 1;
      more.disabled = n >= MAX_CELLS;
      row.replaceChildren(...(have.length && n === have.length ? [chip(null)] : []), ...catalog(n, FRAME_W / H).map(chip));
      row.scrollLeft = 0;
      requestAnimationFrame(() => row.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
    };
    draw();
    return { el: h('div', { class: 'layout-pick' }, h('div', { class: 'layout-count', aria: { role: 'group', label: 'Počet fotek' } }, less, count, more), row) };
  };
  const tune = (label: string, max: number, key: 'gap' | 'margin') => () =>
    slider({
      label, min: 0, max, get: () => gridAt(ed.doc, frame)?.[key] ?? 0, commit: () => ed.commit(),
      set: (v) => { const g = gridAt(ed.doc, frame); if (g) ed.live(setGrid(ed.doc, { ...g, [key]: v })); },
    });
  const cells = () => { const g = gridAt(ed.doc, frame); return ed.doc.layers.filter((l): l is PhotoLayer => l.type === 'photo' && !!g && l.grid === g.id); };
  const corners = () => slider({
    label: 'Rohy', min: 0, max: 160, get: () => cells()[0]?.r ?? 0, commit: () => ed.commit(),
    set: (v) => { const ids = new Set(cells().map((l) => l.id)); ed.live({ ...ed.doc, layers: ed.doc.layers.map((l) => (ids.has(l.id) ? { ...l, r: v || undefined } as PhotoLayer : l)) }); },
  });
  return tabTray([
    { id: 'pole', label: 'Rozvržení', body: pick },
    ...(grid ? [
      { id: 'mezery', label: 'Mezery', body: tune('Mezery', 90, 'gap') },
      { id: 'okraj', label: 'Okraj', body: tune('Okraj', 180, 'margin') },
      { id: 'rohy', label: 'Rohy', body: corners },
    ] : []),
  ], memo.start, memo.onTab, grid && doc.grids.length > 1 ? [{
    label: 'Mezery na všechny',
    run: () => {
      const g = gridAt(ed.doc, frame)!, r = cells()[0]?.r;
      let d = { ...ed.doc, layers: ed.doc.layers.map((l) => (l.type === 'photo' && l.grid ? { ...l, r } : l)) };
      for (const x of ed.doc.grids) d = setGrid(d, { ...x, gap: g.gap, margin: g.margin });
      ed.apply(d);
      toast('Mezery, okraj a rohy mají teď všechny snímky', { action: 'Vrátit', onAction: () => ed.undo() });
    },
  }] : []);
}

// ---------- barevné úpravy ----------

const PARAMS: { id: keyof Adjust; label: string; min: number }[] = [
  { id: 'bri', label: 'Jas', min: -1 }, { id: 'con', label: 'Kontrast', min: -1 }, { id: 'lo', label: 'Stíny', min: -1 }, { id: 'hi', label: 'Světla', min: -1 },
  { id: 'sat', label: 'Sytost', min: -1 }, { id: 'tmp', label: 'Teplota', min: -1 }, { id: 'vig', label: 'Vinětace', min: 0 }, { id: 'fade', label: 'Vyblednutí', min: 0 },
];

export function adjustTray(get: () => PhotoLayer, set: (a: Adjust, live: boolean) => void, commit: () => void, memo: Memo, toAll: () => void): Tray {
  const filters = () => {
    const l = get(), img = l.asset ? preview(l.asset) : null, S = 104;
    let data: ImageData | null = null;
    if (img) {
      const c = h('canvas', { width: S, height: S }), x = c.getContext('2d')!, k = S / Math.min(img.naturalWidth, img.naturalHeight);
      x.drawImage(img, (S - img.naturalWidth * k) / 2, (S - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
      data = x.getImageData(0, 0, S, S);
    }
    const btns = PRESETS.map((p) => {
      const c = h('canvas', { width: S, height: S });
      if (data) { const x = c.getContext('2d')!, out = x.createImageData(S, S); applyAdjust(data.data, out.data, p.adj); x.putImageData(out, 0, 0); }
      return h('button', { type: 'button', class: 'filter-chip', onclick: () => set({ ...p.adj }, false) }, c, h('span', null, p.name));
    });
    return { el: h('div', { class: 'panel-row' }, ...btns), sync: () => PRESETS.forEach((p, i) => btns[i].setAttribute('aria-pressed', String(sameAdjust(get()?.adj, p.adj)))) };
  };
  return tabTray([
    { id: 'filtry', label: 'Filtry', body: filters },
    ...PARAMS.map((p) => ({
      id: p.id, label: p.label,
      body: () => slider({ label: p.label, min: p.min, max: 1, step: 0.01, fmt: pct, commit, get: () => get()?.adj?.[p.id] ?? 0, set: (v) => set({ ...get()?.adj, [p.id]: v }, true) }),
    })),
  ], memo.start, memo.onTab, [{ label: 'Použít na všechny fotky', run: toAll }]);
}

// ---------- styl ----------

export function styleTray(get: () => PhotoLayer, set: (c: Partial<PhotoLayer>) => void, commit: () => void, memo: Memo, toAll: () => void): Tray {
  const l = get();
  return tabTray([
    { id: 'ram', label: 'Rámeček', body: () => slider({ label: 'Tloušťka rámečku', min: 0, max: 80, commit, get: () => get()?.bw ?? 0, set: (v) => set({ bw: v || undefined }) }) },
    { id: 'barva', label: 'Barva rámečku', body: () => colorRow(() => get()?.bc ?? '#FFFFFF', (c) => set({ bc: c, bw: get().bw ?? 14 }), commit) },
    { id: 'rohy', label: 'Rohy', body: () => slider({ label: 'Rohy', min: 0, max: 300, commit, get: () => get()?.r ?? 0, set: (v) => set({ r: v || undefined }) }) },
    ...(l.grid ? [] : [
      {
        id: 'tvar', label: 'Tvar', body: () => {
          const s = segmented<Mask>('Tvar', [{ v: 'rect', t: 'Obdélník' }, { v: 'circle', t: 'Ovál' }, { v: 'arch', t: 'Oblouk' }], get().mask, (mask) => { set({ mask }); commit(); });
          return { el: h('div', { class: 'panel-row' }, s.el), sync: () => s.set(get()?.mask ?? 'rect') };
        },
      },
      { id: 'stin', label: 'Stín', body: () => slider({ label: 'Stín', min: 0, max: 1, step: 0.01, fmt: pct, commit, get: () => get()?.sh ?? 0, set: (v) => set({ sh: v || undefined }) }) },
    ]),
    { id: 'pruhl', label: 'Krytí', body: () => slider({ label: 'Krytí', min: 0.05, max: 1, step: 0.01, zero: 1, fmt: pct, commit, get: () => get()?.op ?? 1, set: (v) => set({ op: v >= 1 ? undefined : v }) }) },
  ], memo.start, memo.onTab, [{ label: 'Použít na všechny fotky', run: toAll }]);
}

// ---------- výřez ----------

const Q = Math.PI / 2;
export function cropTray(get: () => PhotoLayer, patch: (fn: (l: PhotoLayer) => PhotoLayer) => void, commit: () => void): Tray {
  const base = (l: PhotoLayer) => Math.round((l.ct ?? 0) / Q) * Q;
  const act = (fn: (l: PhotoLayer) => PhotoLayer) => () => { patch(fn); commit(); };
  const lean = slider({
    label: 'Narovnat', min: -45, max: 45, step: 0.5, fmt: (v) => `${v.toLocaleString('cs-CZ')}°`, commit,
    get: () => { const l = get(); return l ? Math.round((((l.ct ?? 0) - base(l)) * 360) / Math.PI) / 2 : 0; },
    set: (v) => patch((l) => ({ ...l, ct: base(l) + (Math.max(-44.9, Math.min(44.9, v)) * Math.PI) / 180 })),
  });
  const row = buttonRow([
    // volná fotka se otočí i s rámečkem, v rozvržení jen uvnitř svého pole
    { icon: 'rotate', label: 'Otočit', run: act((l) => ({ ...l, ct: (l.ct ?? 0) + Q > Math.PI * 1.01 ? (l.ct ?? 0) + Q - 2 * Math.PI : (l.ct ?? 0) + Q, cx: 0, cy: 0, ...(l.grid ? {} : { w: l.h, h: l.w }) })) },
    { icon: 'flipX', label: 'Zrcadlit', run: act((l) => ({ ...l, fx: !l.fx })) },
    { icon: 'flipY', label: 'Převrátit', run: act((l) => ({ ...l, fy: !l.fy })) },
    { icon: 'undo', label: 'Vynulovat', run: act((l) => ({ ...l, ct: 0, fx: false, fy: false, cx: 0, cy: 0, cz: 1 })) },
  ]);
  return { el: h('div', { class: 'tray2' }, row, h('div', { class: 'tray-body' }, lean.el)), sync: lean.sync, tall: true };
}

// ---------- poloha volné fotky ----------

export function positionTray(ed: EditorState, stage: Stage): Tray {
  const set = (fn: (l: PhotoLayer, f: number, H: number) => PhotoLayer) => () => {
    const f = Math.max(0, Math.min(ed.doc.frames - 1, Math.floor((ed.layer as PhotoLayer).x / FRAME_W)));
    ed.patch(ed.selected!, (l) => clampCrop(fn(l as PhotoLayer, f, frameH(ed.doc.ratio))));
    ed.commit();
  };
  const to = (side: 'l' | 'r' | 't' | 'b') => set((l, f, H) => {
    const b = layerBounds({ ...l, sh: undefined });
    if (side === 'l') return { ...l, x: l.x + f * FRAME_W - b.l };
    if (side === 'r') return { ...l, x: l.x + (f + 1) * FRAME_W - b.r };
    return side === 't' ? { ...l, y: l.y - b.t } : { ...l, y: l.y + H - b.b };
  });
  const row = buttonRow([
    { icon: 'full', label: 'Vyplnit', run: set((l, f, H) => ({ ...l, x: (f + 0.5) * FRAME_W, y: H / 2, w: FRAME_W, h: H, rot: 0, cx: 0, cy: 0, cz: 1 })) },
    { icon: 'span', label: 'Přes dva', off: ed.doc.frames < 2, run: () => { set((l, f, H) => {
      const a = Math.min(f, ed.doc.frames - 2);
      return { ...l, x: (a + 1) * FRAME_W, y: H / 2, w: 2 * FRAME_W, h: H, rot: 0, cx: 0, cy: 0, cz: 1 };
    })(); stage.scrollTo((ed.layer as PhotoLayer).x, true); } },
    { icon: 'center', label: 'Na střed', run: set((l, f, H) => ({ ...l, x: (f + 0.5) * FRAME_W, y: H / 2 })) },
    { icon: 'back', label: 'Vlevo', run: to('l') },
    { icon: 'next', label: 'Vpravo', run: to('r') },
    { icon: 'up', label: 'Nahoru', run: to('t') },
    { icon: 'down', label: 'Dolů', run: to('b') },
    { icon: 'layout', label: 'Do rozvržení', run: () => {
      const l = ed.layer as PhotoLayer, f = Math.max(0, Math.min(ed.doc.frames - 1, Math.floor(l.x / FRAME_W)));
      const all = [...framePhotos(ed.doc, f).filter((p) => p.grid), l];
      if (all.length > MAX_CELLS) { toast(`Na snímek se vejde nejvýš ${MAX_CELLS} fotek.`); return; }
      ed.apply(layoutFrame(ed.doc, f, all));
    } },
  ]);
  return { el: row, sync: () => undefined };
}
