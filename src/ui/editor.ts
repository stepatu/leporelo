import { saveTemplate } from '../templates';
import { drawRow, fitRow, strip } from '../strip';
import { ACCENT, INK, veil } from '../theme';
import { cleanAdjust } from '../adjust';
import { dropPreviews, importMedia, layerPic, loadPreviews, lostVideos, PhotoError, watchSaving, takenOf } from '../assets';
import { EditorState } from '../editor-state';
import { loadFont, loadFonts } from '../fonts';
import { backAt, setBack, frameOf, framePhotos, gridAt, layoutFrame, release } from '../grid';
import { fixed, clampCrop, frameH, FRAME_W, moveLayer, newPhoto, newText, plural, putPhoto, stripW, type Adjust, type Align, type Doc, type FontId, type Layer, type PhotoLayer, type ShapeLayer, type TextLayer } from '../model';
import { duplicateLayer, fontsOf, normalize, panorama, removeLayer, setRatio } from '../ops';
import { keepLook, keptLook, lookOf, plainLook, sameLook, wear, type Look } from '../look';
import { hold, onLight, prepare, rest, stopAll } from '../light';
import { dropPlayers, refresh } from '../players';
import { FRAME_FONTS } from '../frames';
import { drawLayer, layerBounds, sizeOf } from '../render';
import { newShape, SHAPE_GROUPS } from '../shapes';
import { Stage } from '../stage';
import { assetsOf, getProject, putProject, type ProjectRec } from '../store';
import { Baker } from '../bake';
import { coverOf, sameCover } from '../cover';
import { arrangeSheet, itemsLabel } from './arrange-sheet';
import { dispose, h, icon, iconButton, segmented, sheet, toast } from './dom';
import { exportSheet } from './export-sheet';
import { formatPicker } from './format-picker';
import type { IconName } from './icons';
import { addPage, pickLayout } from './layout-sheet';
import { pageMenu } from './page-menu';
import { adjustTray, cropTray, effectsTray, layoutTray, positionTray, frameTray, styleTray, videoTray } from './photo-trays';
import { pickPhotos } from './platform';
import { openPreview } from './preview';
import { fontTray, textStyleTray } from './text-trays';
import { colorRow, slider, tabTray, type Tray } from './tray';
import { aboveKeyboard } from './keyboard';
import { writeOnCanvas, type Writing } from './write';

type PanelId = 'bg' | 'color' | 'font' | 'size' | 'textstyle' | 'layout' | 'shapes' | 'line' | 'adjust' | 'effects' | 'video' | 'style' | 'frame' | 'position' | 'crop';

export async function renderEditor(root: HTMLElement, id: string, goHome: () => void): Promise<void> {
  const found = await getProject(id);
  if (!found) { goHome(); return; }
  const rec: ProjectRec = { ...found, doc: normalize(found.doc) };
  // čeká se jen na fotky, které budou hned vidět; zbytek se dočte, když už se dá pracovat
  const near = rec.doc.layers.flatMap((l) => (l.type === 'photo' && l.asset && layerBounds(l).l < FRAME_W * 1.3 ? [l.asset] : []));
  await Promise.all([loadFonts([...fontsOf(rec.doc), ...FRAME_FONTS]), loadPreviews(near)]);
  let here = true;

  const ed = new EditorState(rec.doc);
  let panel: PanelId | null = null;
  /** roznášení vzhledu; `done` drží fotky tak, jak je vzhled zanechal, ať počet sedí i po kroku zpět */
  let painting: { look: Look; done: Map<string, Layer> } | null = null;

  // ---------- kostra ----------
  const canvas = h('canvas', { class: 'stage', aria: { role: 'img', label: 'Plátno. Klepnutím vybereš vrstvu.' } });
  const miniCanvas = h('canvas', { class: 'mini', aria: { role: 'img', label: 'Přehled celého pásu. Tažením se posuneš.' } });
  const tray = h('div', { class: 'tray' }, miniCanvas);
  const bar = h('div', { class: 'toolbar', aria: { role: 'toolbar', label: 'Nástroje' } });
  const undo = iconButton('undo', 'Zpět o krok', () => ed.undo());
  const redo = iconButton('redo', 'Znovu', () => ed.redo());
  const leave = async () => { await flush(); cleanup(); goHome(); };
  const quiet = () => { painting = null; ed.select(null); panel = null; update(); };
  // Safari vyklápí nabídku galerie z prvku pod prstem. Plátno je na to moc velké, proto na něm leží malá políčka.
  const pad = h('div', { class: 'pad', aria: { hidden: 'true' } }, ...Array.from({ length: 200 }, () => h('i')));
  const host = h('div', { class: 'stage-wrap' }, canvas, pad);
  const shell = h('div', { class: 'editor' },
    h('header', { class: 'topbar' },
      iconButton('back', 'Zpět na přehled', () => void leave()),
      h('span', { class: 'topbar-pair' }, undo, redo),
      h('span', { class: 'topbar-gap' }),
      iconButton('play', 'Náhled', () => { quiet(); rest(true); openPreview(ed.doc, stage.frame, (i) => { rest(false); stage.showFrame(i); }); }),
      h('button', { type: 'button', class: 'btn btn-main', onclick: () => { quiet(); exportSheet(ed.doc, rec.name, (reel) => { ed.apply({ ...ed.doc, reel }); }, hold); } }, 'Export')),
    host, tray, bar);
  dispose(root);
  root.replaceChildren(shell);

  // ---------- ukládání ----------
  let timer = 0, savedDoc = rec.doc, thumbDoc = rec.cover && rec.coverAt === rec.updated ? rec.doc : null;
  const write = async (withThumb: boolean) => {
    const doc = ed.doc;
    if (doc !== savedDoc) { rec.doc = doc; rec.updated = Date.now(); }
    else if (!withThumb || thumbDoc === doc) return;
    if (withThumb && thumbDoc !== doc) {
      if (!thumbDoc || !sameCover(thumbDoc, doc)) rec.cover = await coverOf(doc);
      rec.coverAt = rec.updated;
      thumbDoc = doc;
    }
    try {
      await putProject({ ...rec });
      savedDoc = doc;
    } catch {
      toast('Změny se nepodařilo uložit. Uvolni místo v telefonu.', { ms: 6000 });
    }
  };
  const flush = () => { clearTimeout(timer); return write(true); };
  // obsah hned, náhled na úvodní obrazovku až když se chvíli nic neděje
  const later = () => { clearTimeout(timer); timer = window.setTimeout(() => { timer = window.setTimeout(() => void write(true), 1800); void write(false); }, 700); };
  // při odchodu z appky není čas na náhled, hlavní je uložit obsah
  const onHide = () => { if (document.visibilityState === 'hidden') { clearTimeout(timer); void write(false); } };
  document.addEventListener('visibilitychange', onHide);

  // ---------- plátno ----------
  const stage = new Stage(canvas, pad, ed, {
    onView: () => { mini.compose(); if (panel === 'layout' || panel === 'bg') followLayout(); },
    onTap: (l, again) => {
      if (painting) { if (l?.type === 'photo') void dress(l.id, painting.look); return; }
      if (ed.crop) { ed.setCrop(false); panel = null; update(); return; }
      if (!l) {
        if (!ed.selected && !panel && stage.tappedEmpty !== null) { addPhotos(); return; }
        quiet();
        return;
      }
      ed.select(l.id);
      if (l.type === 'photo' && !l.asset) addPhotos(l.id);
      else if (again && l.type === 'text') writeText(l.id, ed.doc, false);
      else if (again && l.type === 'photo') startCrop();
    },
    onPage: (i) => {
      quiet();
      stage.showFrame(i);
      pageMenu(ed, i, (to) => stage.showFrame(to), () => openLayouts(i));
    },
    onWriteEnd: () => writing?.finish(),
    onAddPage: () => { quiet(); addPage(ed, ed.doc.frames, (i) => stage.showFrame(i)); },
  });
  if (import.meta.env.DEV) Object.assign(window, { ed, stage });

  // ---------- fotky ----------
  /**
   * Hláška běží od otevření galerie: iPhone delší video po výběru nejdřív převádí a stránka o tom neví.
   * Jakmile se někdo dotkne stránky, galerie už otevřená není a hláška nemá na co čekat.
   */
  let unwait = () => {};
  function waiting(): () => void {
    unwait();
    const note = toast('Čekám na galerii', { ms: 0, busy: true });
    const done = () => { document.removeEventListener('pointerdown', done, true); note.close(); };
    // klepnutí, které galerii otevřelo, ještě dobíhá
    setTimeout(() => document.addEventListener('pointerdown', done, true), 350);
    return (unwait = done);
  }
  function addPhotos(slot?: string): void {
    const frame = stage.frame;
    pickPhotos(true, (files) => void place(files, frame, slot), waiting);
  }

  async function load(files: File[]): Promise<PhotoLayer[]> {
    const note = toast('Načítám', { ms: 0, busy: true }), out: PhotoLayer[] = [], bad: unknown[] = [];
    for (const [i, f] of files.entries()) {
      if (files.length > 1) note.set(`Načítám ${i + 1} z ${files.length}`);
      try {
        const a = await importMedia(f);
        out.push({ ...newPhoto(a.id, a.w, a.h), video: a.video });
      } catch (e) {
        console.warn(e);
        bad.push(e);
        if (e instanceof DOMException && e.name === 'QuotaExceededError') break;
      }
    }
    note.close();
    if (bad.length) {
      const e = bad[0], full = e instanceof DOMException && e.name === 'QuotaExceededError';
      toast(full ? 'V telefonu není dost místa.'
        : `${plural(bad.length, 'soubor', 'soubory', 'souborů')} se nepodařilo načíst. (${e instanceof PhotoError ? e.message : e instanceof Error ? `${e.name} ${e.message}` : 'neznámá chyba'})`, { ms: 12000 });
    }
    return out;
  }

  /** Nejdřív prázdná pole, zbytek podle počtu: jedna fotka rovnou, víc fotek přes náhled rozložení. */
  async function place(files: File[], frame: number, slot?: string): Promise<void> {
    const photos = await load(files);
    if (!photos.length) return;
    // zvuk nechá jen první video, víc zvuků přes sebe by nebylo k poslechu
    let loud = false;
    for (const p of photos) if (p.video?.audio) { if (loud) p.video = { ...p.video, mute: true }; loud = true; }
    const free = ed.doc.layers
      .filter((l): l is PhotoLayer => l.type === 'photo' && !l.asset)
      // nejdřív ťuknuté místo a tenhle snímek, pak prázdná místa na dalších a nakonec na předchozích
      .map((l) => ({ l, f: frameOf(ed.doc, l) - frame }))
      .sort((p, q) => Number(q.l.id === slot) - Number(p.l.id === slot) || Number(p.f < 0) - Number(q.f < 0) || p.f - q.f || p.l.y - q.l.y || p.l.x - q.l.x)
      .map((p) => p.l);
    for (const l of free) {
      const p = photos.shift();
      if (!p) break;
      ed.patch(l.id, (x) => clampCrop(putPhoto(x as PhotoLayer, p)));
    }
    ed.commit();
    if (!photos.length) return;

    const empty = !ed.doc.layers.some((l) => layerBounds(l).l < (frame + 1) * FRAME_W && layerBounds(l).r > frame * FRAME_W);
    if (photos.length === 1 && empty) {
      const p = photos[0];
      if (p.iw / p.ih >= 2.1) ed.apply(panorama(ed.doc, p, frame));
      else ed.apply(layoutFrame(ed.doc, frame, photos));
      ed.select(p.id);
      return;
    }
    arrangeSheet(ed.doc, frame, photos, (doc, at, mode) => {
      ed.apply(doc);
      stage.showFrame(at);
      if (mode === 'free') ed.select(photos[photos.length - 1].id);
      else { ed.select(null); panel = 'layout'; update(); }
    });
  }

  /** Fotka přes celý snímek pod rozvržením; hned zůstane vybraná, aby se dala posunout. */
  function pickBack(frame: number): void {
    pickPhotos(false, async (files) => {
      const [p] = await load(files.slice(0, 1));
      if (!p) return;
      ed.apply(setBack(ed.doc, frame, p));
      ed.select(backAt(ed.doc, frame)!.id);
      toast('Prstem pozadí posuneš, dvěma zvětšíš. Podržením ho přetáhneš na jinou fotku a\u00a0prohodí se.', { ms: 7000, brief: true });
    }, waiting);
  }

  function replacePhoto(l: PhotoLayer): void {
    pickPhotos(false, async (files) => {
      const [p] = await load(files.slice(0, 1));
      if (!p) return;
      ed.patch(l.id, (x) => clampCrop(putPhoto(x as PhotoLayer, p)));
      ed.commit();
    }, waiting);
  }

  // ---------- přenášení vzhledu ----------
  /** Dá fotce zkopírovaný vzhled, každé klepnutí je jeden krok zpět. */
  async function dress(id: string, look: Look): Promise<void> {
    const find = () => ed.doc.layers.find((x): x is PhotoLayer => x.id === id && x.type === 'photo'), asset = find()?.asset;
    if (!asset) { toast('Sem nejdřív vlož fotku.', { brief: true }); return; }
    const taken = look.dated ? (await Promise.all([takenOf(asset).catch(() => undefined), loadFont('stroj')]))[0] : undefined, l = find();
    if (!l) return;
    const next = wear(l, look, taken);
    painting?.done.set(id, next);
    ed.apply({ ...ed.doc, layers: ed.doc.layers.map((x) => (x === l ? next : x)) });
    update();
    if (look.dated && !next.date) toast('Tahle fotka v\u00a0sobě datum nemá, přidáš ho v\u00a0Rámečcích.', { ms: 5000, brief: true });
  }
  function copyLook(l: PhotoLayer): void {
    const look = lookOf(l);
    keepLook(look);
    painting = { look, done: new Map() };
    ed.select(null);
    update();
  }

  const startCrop = () => { ed.setCrop(true); panel = 'crop'; update(); };

  // ---------- text ----------
  let writing: Writing | null = null;
  /** Psaní do pole v panelu: nad klávesnicí zůstane fotka i pole a klepnutí jinam psaní jen ukončí. */
  const rise = (): (() => void) => {
    const cover = h('div', { class: 'type-cover', onclick: () => (document.activeElement as HTMLElement | null)?.blur() });
    shell.append(cover);
    if (matchMedia('(pointer: coarse)').matches) shell.classList.add('typing');
    const lower = aboveKeyboard(shell, () => stage.measure());
    return () => { cover.remove(); shell.classList.remove('typing'); lower(); stage.measure(); };
  };
  let lastFont: FontId = 'grotesk';
  function addText(): void {
    panel = null;
    const before = ed.doc, l = { ...newText(ed.doc, '', (stage.frame + 0.5) * FRAME_W), font: lastFont };
    if (framePhotos(ed.doc, stage.frame).length) l.color = '#FFFFFF';
    ed.live({ ...ed.doc, layers: [...ed.doc.layers, l] });
    ed.select(l.id);
    writeText(l.id, before, true);
  }
  function writeText(id: string, before: Doc, fresh: boolean): void {
    const frame = stage.frame;
    writing = writeOnCanvas({ ed, stage, host, shell, id, before, fresh, reflow, onEnd: () => { writing = null; update(); mini.resize(); stage.scrollTo((frame + 0.5) * FRAME_W); } });
  }
  /** Po změně obsahu nebo písma drž text za hranu, ke které je zarovnaný. */
  function reflow(l: TextLayer, change: Partial<TextLayer>): TextLayer {
    const next = { ...l, ...change };
    const dw = sizeOf(next).w - sizeOf(l).w;
    const k = next.align === 'left' ? 0.5 : next.align === 'right' ? -0.5 : 0;
    return { ...next, x: l.x + Math.cos(l.rot) * dw * k, y: l.y + Math.sin(l.rot) * dw * k };
  }

  // ---------- dolní lišta ----------
  interface Tool { icon: IconName; label: string; run: () => void; off?: boolean; on?: boolean }
  const togglePanel = (p: PanelId) => { ed.commit(); panel = panel === p ? null : p; update(); };
  /** Nejdřív přehled všech rozvržení, pod ním zůstane panel na doladění. */
  const openLayouts = (frame = stage.frame) => {
    panel = 'layout';
    update();
    pickLayout(ed, frame, () => { panelKey = ''; update(); });
  };
  const tab = (i: IconName, label: string, p: PanelId): Tool => ({ icon: i, label, run: () => togglePanel(p), on: panel === p });
  const remove = () => {
    if (!ed.selected) return;
    ed.apply(removeLayer(ed.doc, ed.selected));
    ed.select(null);
    toast('Smazáno', { action: 'Vrátit', onAction: () => ed.undo() });
  };
  const duplicate = () => {
    const r = ed.selected ? duplicateLayer(ed.doc, ed.selected) : null;
    if (r) { ed.apply(r.doc); ed.select(r.id); }
  };

  function tools(): Tool[] {
    const l = ed.layer;
    if (!l) {
      return [
        { icon: 'photo', label: 'Galerie', run: () => addPhotos() },
        { icon: 'layout', label: 'Rozvržení', run: () => (panel === 'layout' ? togglePanel('layout') : openLayouts()), on: panel === 'layout' },
        { icon: 'text', label: 'Text', run: addText },
        tab('shape', 'Tvary', 'shapes'),
        tab('fill', 'Pozadí', 'bg'),
        { icon: 'layers', label: 'Vrstvy', run: layersSheet, off: !ed.doc.layers.length },
        { icon: 'format', label: 'Formát', run: formatSheet },
        { icon: 'save', label: 'Do šablon', off: !ed.doc.layers.length, run: () => void saveTemplate(rec.name, ed.doc).then(() => toast('Uloženo bez fotek, najdeš ji na úvodní obrazovce v\u00a0Šablonách', { ms: 5000 }), () => toast('Šablonu se nepodařilo uložit. Zkontroluj volné místo v\u00a0telefonu.')) },
        ...(ed.doc.ratio === '9:16' ? [{ icon: 'zones' as const, label: 'Ovládání', on: !!stage.chrome, run: () => { stage.chrome = stage.chrome ? null : ed.doc.kind === 'reel' ? 'reel' : 'story'; update(); } }] : []),
      ];
    }
    const order: Tool[] = [
      { icon: 'forward', label: 'Dopředu', run: () => ed.step(1), off: ed.stepTarget(1) === null },
      { icon: 'backward', label: 'Dozadu', run: () => ed.step(-1), off: ed.stepTarget(-1) === null },
    ];
    const end: Tool[] = [
      { icon: 'duplicate', label: 'Duplikovat', run: duplicate },
      { icon: 'trash', label: 'Smazat', run: remove },
    ];
    if (l.type === 'photo' && !l.asset) return [{ icon: 'photo', label: 'Vložit', run: () => addPhotos(l.id) }, end[1]];
    if (l.type === 'photo') {
      const mine = lookOf(l), kept = keptLook();
      return [
        { icon: 'swap', label: 'Vyměnit', run: () => replacePhoto(l) },
        { icon: 'crop', label: 'Výřez', run: startCrop },
        ...(l.video ? [tab('video', 'Střih', 'video')] : []),
        tab('adjust', 'Úpravy', 'adjust'),
        tab('effects', 'Efekty', 'effects'),
        tab('frame', 'Rámečky', 'frame'),
        tab('style', 'Styl', 'style'),
        { icon: 'roller', label: 'Kopírovat vzhled', off: plainLook(mine), run: () => copyLook(l) },
        ...(kept && !sameLook({ ...kept, dated: kept.dated && mine.dated }, mine) ? [{ icon: 'paste' as const, label: 'Vložit vzhled', run: () => void dress(l.id, kept) }] : []),
        ...(fixed(l)
          ? [{ icon: 'release' as const, label: 'Uvolnit', run: () => { ed.apply(release(ed.doc, l.id)); toast('Fotka je teď volná, můžeš ji posouvat kamkoli.'); } }]
          : [tab('position', 'Poloha', 'position'), ...order]),
        ...end,
      ];
    }
    if (l.type === 'text') {
      return [
        { icon: 'edit', label: 'Psát', run: () => writeText(l.id, ed.doc, false) },
        tab('font', 'Písmo', 'font'), tab('color', 'Barva', 'color'), tab('style', 'Podklad', 'textstyle'), tab('size', 'Velikost', 'size'), ...order, ...end,
      ];
    }
    return [tab('color', 'Barva', 'color'), ...(l.stroke ? [tab('size', 'Tloušťka', 'line')] : []), ...order, ...end];
  }

  /** Které panely patří k čemu; při změně výběru se nevhodný zavře. */
  const fits = (p: PanelId, l: Layer | null): boolean => {
    if (!l) return ['bg', 'layout', 'shapes'].includes(p);
    if (l.type === 'photo') return !!l.asset && (['adjust', 'effects', 'style', 'frame'].includes(p) || (p === 'video' && !!l.video) || (p === 'position' && !fixed(l)) || (p === 'crop' && ed.crop));
    return p === 'color' || (p === 'line' && l.type === 'shape' && !!l.stroke) || (l.type === 'text' && ['font', 'size', 'textstyle'].includes(p));
  };

  let barFor: string | null | undefined;
  function update(): void {
    const l = ed.layer;
    if (panel && !fits(panel, l)) panel = null;
    undo.disabled = !ed.canUndo;
    redo.disabled = !ed.canRedo;
    stage.photosOnly = !!painting;
    stage.focus = panel === 'layout' ? stage.frame : null;
    stage.bare = !!panel && ['frame', 'style', 'adjust', 'effects', 'color', 'textstyle', 'line'].includes(panel);
    stage.redraw();

    const keep = barFor === ed.selected ? bar.scrollLeft : 0;
    barFor = ed.selected;
    if (ed.crop) {
      bar.replaceChildren(done(() => { ed.setCrop(false); panel = null; update(); }),
        h('p', { class: 'toolbar-note' }, 'Jedním prstem fotku v rámečku posuneš, dvěma zvětšíš.'));
    } else if (painting) {
      const n = ed.doc.layers.filter((x) => painting!.done.get(x.id) === x).length;
      bar.replaceChildren(done(quiet),
        h('p', { class: 'toolbar-note', aria: { live: 'polite' } }, n ? `Vzhled ${n === 1 ? 'má' : n < 5 ? 'mají' : 'má'} ${plural(n, 'další fotka', 'další fotky', 'dalších fotek')}. Ťukni na další, nebo dej Hotovo.` : 'Ťukni na fotky, které mají vypadat stejně.'));
    } else {
      bar.replaceChildren(
        ...(l ? [done(() => ed.select(null))] : []),
        ...tools().map((t) => h('button', {
          type: 'button', class: 'tool', disabled: !!t.off, onclick: t.run,
          aria: t.on === undefined ? {} : { pressed: String(t.on) },
        }, icon(t.icon), h('span', null, t.label))));
    }
    bar.scrollLeft = keep;
    drawPanel();
  }
  const done = (run: () => void) =>
    h('button', { type: 'button', class: 'tool tool-done', onclick: run }, icon('check'), h('span', null, 'Hotovo'));

  // ---------- panely (nahradí minimapu) ----------
  let panelKey = '', open: Tray | null = null, layoutFor = -1;
  /** naposledy otevřená záložka v každém panelu */
  const lastTab: Record<string, string> = {};
  const memo = (p: string) => ({ start: lastTab[p] ?? '', onTab: (t: string) => { lastTab[p] = t; } });
  const photoNow = () => ed.layer as PhotoLayer;

  function followLayout(): void {
    if (stage.frame === layoutFor) return;
    panelKey = '';
    update();
  }

  function drawPanel(): void {
    const l = ed.layer, frame = stage.frame;
    const key = !panel ? '' : panel === 'layout' || panel === 'bg' ? `${panel}:${frame}` : `${panel}:${ed.selected}`;
    if (key && key === panelKey) { open?.sync(); return; }
    panelKey = key;
    open = makePanel(l, frame);
    dispose(tray, miniCanvas);
    tray.classList.toggle('tall', !!open?.tall);
    tray.classList.toggle('extra', !!open?.extra);
    if (open) { tray.replaceChildren(open.el); open.sync(); } else { tray.replaceChildren(miniCanvas); mini.resize(); }
  }

  function makePanel(l: Layer | null, frame: number): Tray | null {
    const commit = () => ed.commit();
    switch (panel) {
      case 'bg': {
        layoutFor = frame;
        const back = backAt(ed.doc, frame), pic = back?.asset ? layerPic(back) : null;
        const photo = h('button', { type: 'button', class: 'swatch swatch-photo', aria: { label: pic ? 'Vyměnit fotku na pozadí' : 'Fotka na pozadí' }, onclick: () => pickBack(frame) }, pic ? null : icon('photo', 21));
        if (pic) {
          const c = h('canvas', { width: 102, height: 102 }), x = c.getContext('2d')!, { width, height } = pic as HTMLImageElement, k = 102 / Math.min(width, height);
          x.drawImage(pic, (102 - width * k) / 2, (102 - height * k) / 2, width * k, height * k);
          photo.append(c);
        }
        const drop = pic && iconButton('trash', 'Odebrat fotku z pozadí', () => { ed.apply(removeLayer(ed.doc, back!.id)); panelKey = ''; update(); }, 'swatch-drop');
        return colorRow(() => ed.doc.bg, (c) => ed.live({ ...ed.doc, bg: c }), commit, [photo, ...(drop ? [drop] : [])]);
      }
      case 'layout': layoutFor = frame; return layoutTray(ed, frame, memo('layout'), () => { panelKey = ''; update(); }, () => openLayouts(frame));
      case 'shapes': {
        const tint = gridAt(ed.doc, frame) ? '#FFFFFF' : '#FF4B2B';
        return tabTray(SHAPE_GROUPS.map((g) => ({
          id: g.id, label: g.label,
          body: () => ({ el: h('div', { class: 'panel-row' }, ...g.shapes.map((s) => {
            const c = h('canvas', { width: 132, height: 132 }), x = c.getContext('2d')!, k = 108 / Math.max(s.w, s.h);
            x.translate(66, 66);
            x.scale(k, k);
            drawLayer(x, { ...newShape(ed.doc, s, 0, INK), x: 0, y: 0, ...(s.stroke ? { stroke: s.stroke * 1.35 } : {}) }, null);
            return h('button', {
              type: 'button', class: 'shape-chip', aria: { label: s.name },
              onclick: () => {
                const n = newShape(ed.doc, s, stage.frame, tint);
                ed.apply({ ...ed.doc, layers: [...ed.doc.layers, n] });
                ed.select(n.id);
              },
            }, c);
          })) }),
        })), memo('shapes').start, memo('shapes').onTab);
      }
      case 'line': {
        const px = (x: ShapeLayer) => (x.stroke ?? 0) * (x.w / (x.vw ?? x.w));
        return slider({ label: 'Tloušťka čáry', min: 2, max: 60, zero: 10, fmt: (v) => String(Math.round(v)), commit, get: () => px(ed.layer as ShapeLayer), set: (v) => ed.patch(l!.id, (x) => ({ ...x, stroke: (v * ((x as ShapeLayer).vw ?? 1)) / (x as ShapeLayer).w }) as ShapeLayer) });
      }
      case 'color':
        return colorRow(() => (ed.layer as TextLayer | null)?.color ?? '#000000',
          (c) => ed.patch(l!.id, (x) => (x.type === 'photo' ? x : { ...x, color: c })), commit);
      case 'font':
        return fontTray(() => ed.layer as TextLayer, (font) => { lastFont = font; ed.patch(l!.id, (x) => reflow(x as TextLayer, { font })); ed.commit(); }, memo('font'));
      case 'textstyle':
        return textStyleTray(() => ed.layer as TextLayer, (ch) => ed.patch(l!.id, (x) => ({ ...(x as TextLayer), ...ch })), commit, memo('textstyle'));
      case 'size': return sizeRow(l as TextLayer);
      case 'adjust':
      case 'effects': {
        const own = (c: Partial<PhotoLayer>, live: boolean) => { ed.patch(l!.id, (x) => ({ ...(x as PhotoLayer), ...c })); if (!live) ed.commit(); };
        const setAdj = (adj: Adjust, live: boolean) => own({ adj: cleanAdjust(adj) }, live);
        const all = () => {
          const { adj, flt } = photoNow(), list = ed.doc.layers.filter((x): x is PhotoLayer => x.type === 'photo' && !!x.asset);
          // rozmazání se nepřenáší: patří k jedné fotce v pozadí, ne ke všem
          ed.apply({ ...ed.doc, layers: ed.doc.layers.map((x) => (x.type === 'photo' && x.asset ? { ...x, flt, adj: cleanAdjust({ ...adj, blur: x.adj?.blur }) } : x)) });
          toast(`Stejný vzhled: ${itemsLabel(list)}`, { action: 'Vrátit', onAction: () => ed.undo() });
        };
        return panel === 'adjust'
          ? adjustTray(photoNow, setAdj, (flt, live) => own({ flt }, live), commit, memo('adjust'), all)
          : effectsTray(photoNow, setAdj, commit, memo('effects'), all);
      }
      case 'video':
        return videoTray(photoNow, (v) => ed.patch(l!.id, (x) => ({ ...(x as PhotoLayer), video: { ...(x as PhotoLayer).video!, ...v } })), commit, memo('video'), () => {
          const f = frameOf(ed.doc, l!);
          ed.apply({ ...ed.doc, layers: ed.doc.layers.map((x) => (x.type === 'photo' && x.video && frameOf(ed.doc, x) === f ? { ...x, video: { ...x.video, mute: x.id !== l!.id } } : x)) });
        });
      case 'style':
        return styleTray(photoNow, (ch) => ed.patch(l!.id, (x) => clampCrop({ ...(x as PhotoLayer), ...ch })), commit, memo('style'), () => {
          const { r, bw, bc, sh, op } = photoNow();
          ed.apply({ ...ed.doc, layers: ed.doc.layers.map((x) => (x.type === 'photo' && x.asset ? clampCrop({ ...x, r, bw, bc, sh, op }) : x)) });
          toast('Styl mají teď všechny fotky', { action: 'Vrátit', onAction: () => ed.undo() });
        });
      case 'frame':
        return frameTray(photoNow, (ch) => ed.patch(l!.id, (x) => clampCrop({ ...(x as PhotoLayer), ...ch })), commit, memo('frame'), () => {
          const { frm, date, dateAs, clock, asset } = photoNow();
          void (async () => {
            // datum podle vyfocení dostane každá fotka svoje, ručně nastavené je pro všechny stejné
            const own = new Map<string, string | undefined>();
            if (date && date === await takenOf(asset!)) for (const x of ed.doc.layers) if (x.type === 'photo' && x.asset) own.set(x.id, await takenOf(x.asset));
            ed.apply({ ...ed.doc, layers: ed.doc.layers.map((x) => (x.type === 'photo' && x.asset ? clampCrop({ ...x, frm, date: own.get(x.id) ?? date, dateAs, clock }) : x)) });
            toast(frm || date ? 'Mají to teď všechny fotky' : 'Rámečky jsou pryč ze všech fotek', { action: 'Vrátit', onAction: () => ed.undo() });
          })();
        }, rise);
      case 'position': return positionTray(ed, stage);
      case 'crop': return cropTray(photoNow, (fn) => ed.patch(l!.id, (x) => clampCrop(fn(x as PhotoLayer))), commit);
      default: return null;
    }
  }

  function sizeRow(l: TextLayer): Tray {
    const LO = Math.log(28), HI = Math.log(1200);
    const range = h('input', {
      type: 'range', min: '0', max: '1000', step: '1', aria: { label: 'Velikost textu' },
      oninput: () => {
        const size = Math.round(Math.exp(LO + (Number(range.value) / 1000) * (HI - LO)));
        ed.patch(l.id, (x) => reflow(x as TextLayer, { size }));
      },
      onchange: () => ed.commit(),
    });
    const align = segmented<Align>('Zarovnání', [
      { v: 'left', t: icon('alignLeft', 22), label: 'Vlevo' }, { v: 'center', t: icon('alignCenter', 22), label: 'Na střed' }, { v: 'right', t: icon('alignRight', 22), label: 'Vpravo' },
    ], l.align, (a) => { ed.patch(l.id, (x) => ({ ...(x as TextLayer), align: a })); ed.commit(); });
    const num = h('output', { class: 'size-num' });
    return {
      el: h('div', { class: 'panel-row panel-size' }, range, num, align.el),
      sync: () => {
        const t = ed.layer as TextLayer | null;
        if (!t) return;
        num.textContent = String(Math.round(t.size));
        range.value = String(Math.round(((Math.log(t.size) - LO) / (HI - LO)) * 1000));
        align.set(t.align);
      },
    };
  }

  // ---------- formát ----------
  function formatSheet(): void {
    sheet('Formát', [formatPicker(ed.doc.ratio, (r) => { ed.apply(setRatio(ed.doc, r)); stage.refit(); })]);
  }

  // ---------- vrstvy ----------
  function layersSheet(): void {
    const list = h('ol', { class: 'layers' });
    const name = (l: Layer) =>
      l.type === 'text' ? l.text.replace(/\s+/g, ' ') : l.type === 'shape' ? 'Tvar' : !l.asset ? 'Prázdné pole' : `${l.video ? 'Video' : 'Fotka'}${l.back ? ' na pozadí' : l.grid ? ' v rozvržení' : ''}`;
    const where = (l: Layer) => {
      const b = layerBounds(l), n = ed.doc.frames;
      if (b.r <= 0 || b.l >= stripW(ed.doc)) return 'mimo plátno';
      const a = Math.max(1, Math.floor(b.l / FRAME_W + 0.02) + 1), z = Math.min(n, Math.ceil(b.r / FRAME_W - 0.02));
      return a >= z ? `snímek ${a}` : `snímky ${a}–${z}`;
    };
    const thumb = (l: Layer) => {
      const s = 44, c = h('canvas', { width: s * 2, height: s * 2, aria: { hidden: 'true' } }), x = c.getContext('2d')!;
      const b = layerBounds(l), k = (s * 2 - 8) / Math.max(b.r - b.l, b.b - b.t);
      x.setTransform(k, 0, 0, k, s - ((b.l + b.r) / 2) * k, s - ((b.t + b.b) / 2) * k);
      drawLayer(x, l, l.type === 'photo' && l.asset ? layerPic(l) : null);
      return c;
    };
    const draw = () => {
      const all = ed.doc.layers;
      list.replaceChildren(...all.map((l, i) => {
        const up = iconButton('up', 'O vrstvu výš', () => { ed.apply(moveLayer(ed.doc, l.id, i + 1)); draw(); });
        const down = iconButton('down', 'O vrstvu níž', () => { ed.apply(moveLayer(ed.doc, l.id, i - 1)); draw(); });
        up.disabled = i === all.length - 1;
        down.disabled = i === 0;
        return h('li', null,
          h('button', { type: 'button', class: 'layer-pick', onclick: () => { s.close(); ed.select(l.id); stage.scrollTo(l.x, true); } },
            thumb(l), h('span', { class: 'layer-name' }, name(l)), h('span', { class: 'layer-where' }, where(l))),
          up, down);
      }).reverse());
    };
    const s = sheet('Vrstvy', [list]);
    draw();
  }

  // ---------- minimapa: celý pás ----------
  const mini = (() => {
    const ctx = miniCanvas.getContext('2d')!;
    let flat: HTMLCanvasElement | null = null, W = 0, H = 0, dpr = 1, busy = 0;
    const small = (l: PhotoLayer) => layerPic(l, 0), baker = new Baker(8e6, small, true);
    const box = () => fitRow(ed.doc.frames, frameH(ed.doc.ratio) / FRAME_W, W - 24, H - 14, 48);
    const compose = () => {
      if (!flat || !W || !miniCanvas.isConnected) return;
      const b = box(), n = ed.doc.frames, v = stage.visible(), k = (b.pw + b.gap) / FRAME_W;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.translate(12, 4);
      drawRow(ctx, flat, flat.width, flat.height, n, b);
      const l = Math.max(b.x, b.x + v.l * k), end = b.x + n * (b.pw + b.gap) - b.gap, r = Math.min(end, b.x + v.r * k);
      ctx.fillStyle = veil(0.62);
      ctx.fillRect(b.x - 2, 0, l - b.x + 2, H - 9);
      ctx.fillRect(r, 0, end - r + 2, H - 9);
      ctx.fillStyle = ACCENT;
      ctx.beginPath(); ctx.roundRect(l, b.y + b.ph + 4, Math.max(3, r - l), 3, 1.5); ctx.fill();
    };
    const paint = () => {
      busy = 0;
      if (!W || !miniCanvas.isConnected) return;
      flat = strip(ed.doc, Math.min(150, Math.round(box().ph * dpr)), small, flat ?? undefined, baker);
      compose();
    };
    const resize = () => {
      const r = miniCanvas.getBoundingClientRect();
      if (!r.width) return;
      W = r.width; H = r.height;
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      miniCanvas.width = Math.round(W * dpr);
      miniCanvas.height = Math.round(H * dpr);
      // při otevření má přednost plátno
      if (flat) paint(); else busy ||= window.setTimeout(paint, 60);
    };
    const go = (e: PointerEvent) => {
      const b = box(), r = miniCanvas.getBoundingClientRect();
      stage.scrollTo(((e.clientX - r.left - 12 - b.x) / (b.pw + b.gap)) * FRAME_W);
    };
    miniCanvas.addEventListener('pointerdown', (e) => { try { miniCanvas.setPointerCapture(e.pointerId); } catch { /* nevadí */ } go(e); });
    miniCanvas.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') go(e); });
    const free = () => { clearTimeout(busy); baker.clear(); miniCanvas.width = 0; if (flat) flat.width = 0; };
    return { compose, resize, free, soon: () => { busy ||= window.setTimeout(paint, 110); } };
  })();

  // ---------- propojení ----------
  // velké video se ukládá na pozadí; dokud to běží, nesmí se appka zavřít
  let saveNote: ReturnType<typeof toast> | null = null, saveTimer = 0;
  onLight((id, ready) => { if (ready) refresh(id); stage.redraw(); });
  prepare(ed.doc.layers);
  const offSaving = watchSaving((count, failed) => {
    clearTimeout(saveTimer);
    if (!count) { saveNote?.close(); saveNote = null; } else if (!saveNote) saveTimer = window.setTimeout(() => { saveNote = toast('Ukládám video, nech appku otevřenou', { ms: 0, busy: true }); }, 1200);
    if (failed) toast('Video se nevešlo do úložiště telefonu. Po zavření appky v\u00a0projektu nebude.', { ms: 9000 });
  });
  const off = ed.on((c) => {
    mini.soon();
    if (c === 'live') { open?.sync(); return; }
    if (c === 'commit') { later(); prepare(ed.doc.layers); }
    update();
  });
  const onKey = (e: KeyboardEvent) => {
    if (writing || document.querySelector('dialog[open]') || (e.target as HTMLElement).tagName === 'INPUT') return;
    const cmd = e.metaKey || e.ctrlKey;
    if (cmd && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); }
    else if (cmd && e.key.toLowerCase() === 'y') { e.preventDefault(); ed.redo(); }
    else if (cmd && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && ed.selected) { e.preventDefault(); remove(); }
    else if (e.key === 'Escape') quiet();
  };
  document.addEventListener('keydown', onKey);
  const onResize = () => mini.resize();
  window.addEventListener('resize', onResize);

  function cleanup(): void {
    here = false;
    off();
    unwait();
    offSaving();
    clearTimeout(saveTimer);
    saveNote?.close();
    clearTimeout(timer);
    stage.destroy();
    document.removeEventListener('visibilitychange', onHide);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    stopAll();
    dropPlayers();
    dropPreviews();
    mini.free();
    dispose(shell);
  }

  update();
  if (!thumbDoc) later();
  void (async () => {
    const missing = await loadPreviews(assetsOf(rec), () => here, () => { if (here) { stage.redraw(); mini.soon(); } }) + (here ? await lostVideos(rec.doc.layers) : 0);
    if (here && missing) toast(`${plural(missing, 'soubor chybí', 'soubory chybí', 'souborů chybí')} v úložišti telefonu. Přidej je znovu.`, { ms: 6000 });
  })().catch((e: unknown) => console.warn(e));
}
