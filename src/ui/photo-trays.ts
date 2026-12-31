import { localTime } from '../exif';
import { loadFont } from '../fonts';
import { type Clock, DATE_STYLES, type DateStyle, dateText, FRAME_GROUPS, FRAMES, hasText } from '../frames';
import { drawLayer } from '../render';
import { applyLook, drawnLook, isGrey, FILTERS } from '../adjust';
import { layerPic, preview, takenOf } from '../assets';
import type { EditorState } from '../editor-state';
import { catalog, framePhotos, gridAt, layoutFrame, leaves, MAX_CELLS, parse, sameLayout, setGrid } from '../grid';
import { drawEffects } from '../effects';
import { clampCrop, fixed, frameH, FRAME_W, MAX_CLIP, type Adjust, type Mask, type PhotoLayer, type VideoClip } from '../model';
import { seek } from '../players';
import { layerBounds } from '../render';
import type { Stage } from '../stage';
import { h, icon, iconButton, segmented, toast } from './dom';
import { applyLayout, layoutPic } from './layout-sheet';
import { buttonRow, colorRow, slider, tabTray, type Tray } from './tray';

interface Memo { start: string; onTab: (id: string) => void }
const pct = (v: number): string => String(Math.round(v * 100));

// ---------- rozvržení snímku ----------

export function layoutTray(ed: EditorState, frame: number, memo: Memo, redraw: () => void, all: () => void): Tray {
  const doc = ed.doc, H = frameH(doc.ratio), have = framePhotos(doc, frame), grid = gridAt(doc, frame);
  let n = Math.max(1, Math.min(MAX_CELLS, grid ? leaves(grid.tree).length : have.length || 3));

  const pick = () => {
    const row = h('div', { class: 'layout-row' });
    const count = h('output', { class: 'layout-n' });
    const less = iconButton('minus', 'Méně polí', () => { n--; draw(); });
    const more = iconButton('plus', 'Víc polí', () => { n++; draw(); });
    const chip = (src: string | null) => {
      const w = Math.round((FRAME_W * 56) / Math.max(FRAME_W, H)), now = gridAt(ed.doc, frame);
      return h('button', {
        type: 'button', class: 'layout-chip', aria: { pressed: String(!!src && !!now && sameLayout(now.tree, parse(src))), label: src ? `Rozvržení pro ${n}` : 'Podle fotek' },
        onclick: () => { applyLayout(ed, frame, src); redraw(); },
      }, src ? layoutPic(src, doc.ratio, w) : h('span', { class: 'layout-auto', style: `height:${Math.round((w * H) / FRAME_W)}px` }, icon('shuffle', 22), 'Podle fotek'));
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
  ], memo.start, memo.onTab, [{ label: 'Všechna rozvržení', run: all }, ...(grid && doc.grids.length > 1 ? [{
    label: 'Mezery na všechny',
    run: () => {
      const g = gridAt(ed.doc, frame)!, r = cells()[0]?.r;
      let d = { ...ed.doc, layers: ed.doc.layers.map((l) => (l.type === 'photo' && l.grid ? { ...l, r } : l)) };
      for (const x of ed.doc.grids) d = setGrid(d, { ...x, gap: g.gap, margin: g.margin, pad: g.pad });
      ed.apply(d);
      toast('Mezery, okraj a rohy mají teď všechny snímky', { action: 'Vrátit', onAction: () => ed.undo() });
    },
  }] : [])]);
}

// ---------- barevné úpravy ----------

type Param = { id: keyof Adjust; label: string; min: number; zero?: number };
const PARAMS: Param[] = [
  { id: 'bri', label: 'Jas', min: -1 }, { id: 'con', label: 'Kontrast', min: -1 }, { id: 'lo', label: 'Stíny', min: -1 }, { id: 'hi', label: 'Světla', min: -1 },
  { id: 'sat', label: 'Sytost', min: -1 }, { id: 'tmp', label: 'Teplota', min: -1 }, { id: 'fade', label: 'Vyblednutí', min: 0 },
];
const EFFECTS: Param[] = [
  { id: 'blur', label: 'Rozmazání', min: 0 }, { id: 'gr', label: 'Zrno', min: 0 }, { id: 'grs', label: 'Velikost zrna', min: 0.02, zero: 0.2 }, { id: 'scr', label: 'Škrábance', min: 0 },
  { id: 'dust', label: 'Prach', min: 0 }, { id: 'leak', label: 'Prosvícení', min: 0 }, { id: 'vig', label: 'Vinětace', min: 0 },
];

type SetAdjust = (a: Adjust, live: boolean) => void;
const sliders = (list: Param[], get: () => PhotoLayer, set: SetAdjust, commit: () => void) => list.map((p) => ({
  id: p.id, label: p.label,
  body: () => slider({ label: p.label, min: p.min, max: 1, step: 0.01, zero: p.zero, fmt: pct, commit, get: () => get()?.adj?.[p.id] ?? p.zero ?? 0, set: (v) => set({ ...get()?.adj, [p.id]: v }, true) }),
}));

export function effectsTray(get: () => PhotoLayer, set: SetAdjust, commit: () => void, memo: Memo, toAll: () => void): Tray {
  return tabTray(sliders(EFFECTS, get, set, commit), memo.start, memo.onTab, [{ label: 'Použít na všechny fotky', run: toAll }]);
}

type SetFilter = (f: PhotoLayer['flt'], live: boolean) => void;

/** Filtry s intenzitou a pod dalšími záložkami ruční úpravy barev. */
export function adjustTray(get: () => PhotoLayer, set: SetAdjust, setFilter: SetFilter, commit: () => void, memo: Memo, toAll: () => void): Tray {
  const filters = () => {
    const l = get(), img = l.asset ? preview(l.asset) : null, S = 156;
    let data: ImageData | null = null;
    if (img) {
      const c = h('canvas', { width: S, height: S }), x = c.getContext('2d')!, k = S / Math.min(img.naturalWidth, img.naturalHeight);
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, (S - img.naturalWidth * k) / 2, (S - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
      data = x.getImageData(0, 0, S, S);
    }
    const btns = FILTERS.map((f) => {
      const c = h('canvas', { width: S, height: S }), look = { flt: { id: f.id, k: 1 } };
      if (data) {
        const x = c.getContext('2d')!, out = x.createImageData(S, S), fx = drawnLook(look);
        applyLook(data.data, out.data, look);
        x.putImageData(out, 0, 0);
        if (fx) {
          // efekty ve stejném poměru jako na fotce široké asi půl snímku
          x.save();
          x.scale(S / 420, S / 420);
          x.translate(210, 210);
          drawEffects(x, 420, 420, fx, l.asset!, 0, isGrey(look));
          x.restore();
        }
      }
      return h('button', { type: 'button', class: 'filter-chip', onclick: () => setFilter(f.id === 'nic' ? undefined : { id: f.id, k: 1 }, false) }, c, h('span', null, f.name));
    });
    const power = slider({
      label: 'Intenzita', min: 0, max: 1, step: 0.01, zero: 1, fmt: (v) => `${pct(v)}\u00a0%`, commit,
      get: () => get()?.flt?.k ?? 1, set: (k) => { const f = get()?.flt; if (f) setFilter({ ...f, k }, true); },
    });
    power.el.prepend(h('span', { class: 'size-label' }, 'Intenzita'));
    return {
      el: h('div', { class: 'filters' }, h('div', { class: 'panel-row' }, ...btns), power.el),
      sync: () => {
        const id = get()?.flt?.id ?? 'nic';
        FILTERS.forEach((f, i) => btns[i].setAttribute('aria-pressed', String(f.id === id)));
        power.el.classList.toggle('off', id === 'nic');
        power.sync();
      },
    };
  };
  return { ...tabTray([{ id: 'filtry', label: 'Filtry', body: filters }, ...sliders(PARAMS, get, set, commit)], memo.start, memo.onTab, [{ label: 'Použít na všechny fotky', run: toAll }]), extra: true };
}

// ---------- video ----------

const time = (v: number): string => `${Math.floor(v / 60)}:${(v % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`;

/** Střih a zvuk. Délka je nejvýš 60 s, delší video Instagram v carouselu nevezme. */
export function videoTray(get: () => PhotoLayer, set: (v: Partial<VideoClip>) => void, commit: () => void, memo: Memo, alone: () => void): Tray {
  const v0 = get().video!, clip = () => get()?.video ?? v0;
  return tabTray([
    { id: 'od', label: 'Začátek', body: () => slider({ label: 'Začátek', min: 0, max: v0.dur, step: 0.1, fmt: time, commit, get: () => clip().in, set: (x) => {
      const start = Math.max(0, Math.min(x, v0.dur - 0.5));
      set({ in: start, out: Math.min(start + MAX_CLIP, Math.max(clip().out, start + 0.5)) });
      seek(get().id, start);
    } }) },
    { id: 'do', label: 'Konec', body: () => slider({ label: 'Konec', min: 0, max: v0.dur, step: 0.1, zero: Math.min(v0.dur, MAX_CLIP), fmt: time, commit, get: () => clip().out, set: (x) => {
      const out = Math.min(v0.dur, Math.max(x, 0.5)), start = Math.max(0, out - MAX_CLIP, Math.min(clip().in, out - 0.5));
      set({ out, in: start });
      seek(get().id, Math.max(start, out - 1.2));
    } }) },
    ...(v0.audio ? [{
      id: 'zvuk', label: 'Zvuk', body: () => {
        const s = segmented<'on' | 'off'>('Zvuk', [{ v: 'on', t: 'Se zvukem' }, { v: 'off', t: 'Bez zvuku' }], clip().mute ? 'off' : 'on', (x) => { if (x === 'on') alone(); else { set({ mute: true }); commit(); } });
        return { el: h('div', { class: 'panel-row' }, s.el), sync: () => s.set(clip().mute ? 'off' : 'on') };
      },
    }] : []),
  ], memo.start, memo.onTab);
}

// ---------- styl ----------

export function styleTray(get: () => PhotoLayer, set: (c: Partial<PhotoLayer>) => void, commit: () => void, memo: Memo, toAll: () => void): Tray {
  const l = get();
  return tabTray([
    { id: 'ram', label: 'Okraj', body: () => slider({ label: 'Tloušťka okraje', min: 0, max: 80, commit, get: () => get()?.bw ?? 0, set: (v) => set({ bw: v || undefined }) }) },
    { id: 'barva', label: 'Barva okraje', body: () => colorRow(() => get()?.bc ?? '#FFFFFF', (c) => set({ bc: c, bw: get().bw ?? 14 }), commit) },
    { id: 'rohy', label: 'Rohy', body: () => slider({ label: 'Rohy', min: 0, max: 300, commit, get: () => get()?.r ?? 0, set: (v) => set({ r: v || undefined }) }) },
    ...(fixed(l) ? [] : [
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

// ---------- rámečky ----------

const now = (): string => localTime(new Date());

/** Okraje filmu a papírové rámečky; na každé dlaždici je rovnou vybraná fotka. */
export function frameTray(get: () => PhotoLayer, set: (c: Partial<PhotoLayer>) => void, commit: () => void, memo: Memo, toAll: () => void, rise: () => () => void): Tray {
  const pic = layerPic(get());
  const chip = (id: string | null, name: string) => {
    const c = h('canvas', { width: 150, height: 186 }), x = c.getContext('2d')!, l = get(), long = 1000, W = 800;
    // světlý podklad, jinak by okraj filmu a jeho otvory splynuly s tmavým panelem
    if (id) { x.fillStyle = '#C9C4D4'; x.fillRect(0, 0, 150, 186); }
    x.scale(150 / 860, 150 / 860);
    x.translate(430, 533);
    drawLayer(x, clampCrop({ ...l, id: 'ukazka', x: 0, y: 0, w: W, h: long, rot: 0, mask: 'rect', grid: undefined, bw: undefined, sh: undefined, r: undefined, op: undefined, cx: 0, cy: 0, cz: 1, flt: undefined, adj: undefined, date: undefined, frm: id ? { id, k: 1, n: 7 } : undefined }), pic);
    const b = h('button', { type: 'button', class: 'frame-chip', onclick: () => { const f = get().frm; set({ frm: id ? { id, k: f?.k ?? 1, ...(f?.t !== undefined ? { t: f.t } : {}) } : undefined }); commit(); } }, c, h('span', null, name));
    return { id, b };
  };
  return tabTray([
    ...FRAME_GROUPS.map((g) => ({
      id: g.id, label: g.label, body: () => {
        const chips = [chip(null, 'Bez'), ...FRAMES.filter((f) => f.group === g.id).map((f) => chip(f.id, f.name))];
        return { el: h('div', { class: 'panel-row' }, ...chips.map((c) => c.b)), sync: () => chips.forEach((c) => c.b.setAttribute('aria-pressed', String((get()?.frm?.id ?? null) === c.id))) };
      },
    })),
    { id: 'datum', label: 'Datum', body: () => {
      // číslice se smí kreslit až s načteným písmem
      const put = (c: Partial<PhotoLayer>) => void loadFont('stroj').then(() => { set(c); commit(); });
      let own: string | undefined, known = false;
      /** Den a čas, který by podoba ukázala. Datum bez času je z doby, kdy appka dávala dnešek; čas patří jen ke dni vyfocení. */
      const when = (clock: boolean): string => {
        const { date } = get() ?? {};
        return !date || (clock && !date.includes('T')) ? own ?? `${date ?? now().slice(0, 10)}T${now().slice(11)}` : date;
      };
      const off = h('button', { type: 'button', class: 'date-chip', onclick: () => put({ date: undefined, clock: undefined }) }, 'Bez');
      const looks: { clock?: Clock; as?: DateStyle }[] = [...DATE_STYLES.map((as) => ({ as })), { clock: 'only' }, { clock: 'after' }, { clock: 'before' }];
      const chips = looks.map(({ clock, as }) => h('button', { type: 'button', class: 'date-chip date-lit', onclick: () => {
        if (!get().date && known && !own) toast('Tahle fotka v\u00a0sobě čas vyfocení nemá, nastav ho v\u00a0kalendáři.', { ms: 6000, brief: true });
        put({ date: when(!!clock), dateAs: as ?? get().dateAs ?? 'dmr', clock });
      } }));
      const back = h('button', { type: 'button', class: 'date-chip', onclick: () => put({ date: own }) }, 'Podle fotky');
      const day = h('input', { type: 'datetime-local', aria: { label: 'Datum a čas na fotce' }, onchange: () => { if (day.value) put({ date: day.value.slice(0, 16), dateAs: get().dateAs ?? 'dmr' }); } });
      const sync = () => {
        const { date, dateAs = 'dmr', clock } = get() ?? {};
        off.setAttribute('aria-pressed', String(!date));
        // na tlačítku je přesně to, co se objeví na fotce; podoby s časem přebírají zvolený rok
        chips.forEach((c, i) => {
          const l = looks[i];
          c.textContent = dateText(when(!!l.clock), l.as ?? dateAs, l.clock);
          c.setAttribute('aria-pressed', String(!!date && l.clock === clock && (l.as ?? dateAs) === dateAs));
        });
        day.value = `${when(false).slice(0, 10)}T${when(true).slice(11)}`;
        // návrat k času vyfocení, jen když je na fotce něco jiného
        back.hidden = !date || !own || (date.includes('T') ? date === own : date === own.slice(0, 10));
      };
      const { asset } = get();
      if (asset) void takenOf(asset).then((t) => { own = t; known = true; sync(); }, () => undefined);
      return { el: h('div', { class: 'panel-row' }, off, h('label', { class: 'date-pick' }, icon('calendar', 22), day), back, ...chips), sync };
    } },
    { id: 'napis', label: 'Nápis', body: () => {
      const put = (t: string | undefined) => { const f = get()?.frm; if (!f) return; const { t: _, ...rest } = f; set({ frm: t === undefined ? rest : { ...rest, t } }); };
      const pick = (t: string | undefined) => () => { put(t); commit(); };
      const field = h('input', { type: 'text', class: 'field', maxLength: 30, placeholder: 'Vlastní text', enterKeyHint: 'done', autocomplete: 'off', spellcheck: false, aria: { label: 'Vlastní nápis na rámečku' } });
      field.setAttribute('autocapitalize', 'words');
      const usual = h('button', { type: 'button', class: 'date-chip', onclick: pick(undefined) }, 'ANALOG'), none = h('button', { type: 'button', class: 'date-chip', onclick: pick('') }, 'Bez nápisu');
      const row = h('div', { class: 'panel-row' }, field, usual, none), note = h('p', { class: 'tray-note' }, 'Nápis mají Perforace, Zlatá perforace, Svitek, Jantarový popis a\u00a0Údaje o\u00a0expozici.');
      let lower: (() => void) | null = null;
      field.addEventListener('focus', () => { lower ??= rise(); });
      field.addEventListener('input', () => put(field.value.normalize('NFC').trim() || undefined));
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') field.blur(); });
      field.addEventListener('blur', () => { lower?.(); lower = null; commit(); sync(); });
      const sync = () => {
        const f = get()?.frm, able = hasText(f?.id);
        row.hidden = !able;
        note.hidden = able;
        usual.setAttribute('aria-pressed', String(f?.t === undefined));
        none.setAttribute('aria-pressed', String(f?.t === ''));
        if (document.activeElement !== field) field.value = f?.t ?? '';
      };
      return { el: h('div', { class: 'tray-swap' }, row, note), sync };
    } },
    { id: 'sirka', label: 'Šířka', body: () => slider({ label: 'Šířka rámečku', min: 0.4, max: 2, step: 0.05, zero: 1, fmt: (v) => `${Math.round(v * 100)}\u00a0%`, commit, get: () => get()?.frm?.k ?? 1, set: (k) => { const f = get()?.frm; if (f) set({ frm: { ...f, k } }); } }) },
  ], FRAMES.find((f) => f.id === get().frm?.id)?.group ?? memo.start, memo.onTab, [{ label: 'Použít na všechny fotky', run: toAll }]);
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
    { icon: 'rotate', label: 'Otočit', run: act((l) => ({ ...l, ct: (l.ct ?? 0) + Q > Math.PI * 1.01 ? (l.ct ?? 0) + Q - 2 * Math.PI : (l.ct ?? 0) + Q, cx: 0, cy: 0, ...(l.grid || l.back ? {} : { w: l.h, h: l.w }) })) },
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
