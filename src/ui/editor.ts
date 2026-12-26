import { drawAccordion, foldBox, strip } from '../accordion';
import { dropPreviews, importPhoto, loadPreviews, preview, toBlob } from '../assets';
import { EditorState } from '../editor-state';
import { cssFont, FONTS, loadFonts } from '../fonts';
import {
  duplicateLayer, frameH, framesLabel, FRAME_W, freePhoto, MAX_FRAMES, MIN_FRAMES, moveLayer, newText, plural, putPhoto,
  removeLayer, setFrames, setRatio, stripW, type Align, type Layer, type PhotoLayer, type Ratio, type TextLayer,
} from '../model';
import { drawLayer, layerBounds, sizeOf } from '../render';
import { Stage } from '../stage';
import { assetsOf, getProject, putProject, type ProjectRec } from '../store';
import { h, icon, iconButton, segmented, sheet, stepper, toast } from './dom';
import { exportSheet } from './export-sheet';
import type { IconName } from './icons';
import { pickPhotos } from './platform';
import { openPreview } from './preview';
import { editText } from './text-editor';

const SWATCHES: [string, string][] = [
  ['#FFFFFF', 'Bílá'], ['#12181B', 'Černá'], ['#0F3B45', 'Petrolejová'], ['#24596A', 'Modrozelená'], ['#D7E5EC', 'Obloha'],
  ['#A9D3C8', 'Máta'], ['#1F5A4C', 'Smrk'], ['#F0B429', 'Hořčice'], ['#E5412B', 'Rajče'], ['#8E2F3F', 'Višeň'],
  ['#F7C6BD', 'Růžová'], ['#C9BFE3', 'Šeřík'], ['#ECEAE4', 'Papír'], ['#7A7F80', 'Šedá'],
];

type PanelId = 'bg' | 'color' | 'font' | 'size';

export async function renderEditor(root: HTMLElement, id: string, goHome: () => void): Promise<void> {
  const found = await getProject(id);
  if (!found) { goHome(); return; }
  const rec: ProjectRec = found;
  await loadFonts();
  const missing = await loadPreviews(assetsOf(rec));
  if (missing) toast(`${plural(missing, 'fotka chybí', 'fotky chybí', 'fotek chybí')} v úložišti telefonu. Přidej je znovu.`, { ms: 6000 });

  const ed = new EditorState(rec.doc);
  let panel: PanelId | null = null;

  // ---------- kostra ----------
  const canvas = h('canvas', { class: 'stage', aria: { role: 'img', label: 'Plátno. Klepnutím vybereš vrstvu.' } });
  const miniCanvas = h('canvas', { class: 'mini', aria: { role: 'img', label: 'Přehled celého pásu. Tažením se posuneš.' } });
  const tray = h('div', { class: 'tray' }, miniCanvas);
  const bar = h('div', { class: 'toolbar', aria: { role: 'toolbar', label: 'Nástroje' } });
  const undo = iconButton('undo', 'Zpět o krok', () => ed.undo());
  const redo = iconButton('redo', 'Znovu', () => ed.redo());
  const leave = async () => { await flush(); cleanup(); goHome(); };
  root.replaceChildren(h('div', { class: 'editor' },
    h('header', { class: 'topbar' },
      iconButton('back', 'Zpět na přehled', () => void leave()),
      h('span', { class: 'topbar-pair' }, undo, redo),
      h('span', { class: 'topbar-gap' }),
      iconButton('play', 'Náhled', () => { ed.select(null); openPreview(ed.doc, stage.frame, (i) => stage.scrollTo((i + 0.5) * FRAME_W)); }),
      h('button', { type: 'button', class: 'btn btn-main', onclick: () => { ed.select(null); exportSheet(ed.doc, rec.name); } }, 'Export')),
    canvas, tray, bar));

  // ---------- ukládání ----------
  let timer = 0, savedDoc = rec.doc, thumbDoc = rec.thumb && rec.thumbAt === rec.updated ? rec.doc : null;
  const write = async (withThumb: boolean) => {
    const doc = ed.doc;
    if (doc !== savedDoc) { rec.doc = doc; rec.updated = Date.now(); }
    else if (!withThumb || thumbDoc === doc) return;
    if (withThumb && thumbDoc !== doc) {
      const c = strip(doc, 220, preview);
      rec.thumb = await (await toBlob(c, 'image/jpeg', 0.8)).arrayBuffer();
      c.width = 0;
      rec.thumbAt = rec.updated;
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
  const later = () => { clearTimeout(timer); timer = window.setTimeout(() => void write(true), 700); };
  // při odchodu z appky není čas na náhled, hlavní je uložit obsah
  const onHide = () => { if (document.visibilityState === 'hidden') { clearTimeout(timer); void write(false); } };
  document.addEventListener('visibilitychange', onHide);

  // ---------- plátno ----------
  const stage = new Stage(canvas, ed, {
    onView: () => mini.compose(),
    onTap: (l, again) => {
      if (ed.crop) { ed.setCrop(false); return; }
      if (!l) { ed.select(null); return; }
      ed.select(l.id);
      if (l.type === 'photo' && !l.asset) addPhotos(l.id);
      else if (again && l.type === 'text') changeText(l);
      else if (again && l.type === 'photo') ed.setCrop(true);
    },
  });

  // ---------- fotky ----------
  const freeSlots = (first?: string): PhotoLayer[] =>
    ed.doc.layers
      .filter((l): l is PhotoLayer => l.type === 'photo' && !l.asset)
      .sort((p, q) => Number(q.id === first) - Number(p.id === first) || p.x - q.x);

  function addPhotos(first?: string): void {
    pickPhotos(true, (files) => void placePhotos(files, first));
  }

  /**
   * Prázdné rámečky mají přednost. Když jsou plné, zbylé fotky se samy nepřidají,
   * aby nezakryly rozvržení – nabídne se to v hlášce. Bez rámečků jde každá fotka
   * doprostřed dalšího snímku.
   */
  async function placePhotos(files: File[], first?: string, loose = !freeSlots().length): Promise<void> {
    const at = stage.frame;
    const note = toast('Načítám fotku', { ms: 0 });
    let bad = 0, placed = 0, last: string | null = null, rest: File[] = [];
    for (const [i, f] of files.entries()) {
      if (!loose && !freeSlots().length) { rest = files.slice(i); break; }
      if (files.length > 1) note.set(`Načítám fotku ${i + 1} z ${files.length}`);
      try {
        const a = await importPhoto(f);
        const [slot] = loose ? [] : freeSlots(first);
        if (slot) {
          ed.patch(slot.id, (l) => putPhoto(l as PhotoLayer, a.id, a.w, a.h));
          last = slot.id;
        } else {
          const l = freePhoto(ed.doc, a.id, a.w, a.h, at + placed++);
          ed.live({ ...ed.doc, layers: [...ed.doc.layers, l] });
          last = l.id;
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === 'QuotaExceededError') {
          toast('V telefonu není dost místa na další fotky.', { ms: 6000 });
          break;
        }
        bad++;
      }
    }
    ed.commit();
    note.close();
    if (files.length === 1 && last) ed.select(last);
    if (bad) toast(`${plural(bad, 'fotku', 'fotky', 'fotek')} se nepodařilo přečíst. Zkus jiný formát.`, { ms: 5000 });
    if (rest.length) {
      toast(`Rámečky jsou plné, ${plural(rest.length, 'fotka zbyla', 'fotky zbyly', 'fotek zbylo')}`, {
        ms: 9000, action: 'Přidat volně', onAction: () => void placePhotos(rest, undefined, true),
      });
    }
  }

  function replacePhoto(l: PhotoLayer): void {
    pickPhotos(false, async ([f]) => {
      const note = toast('Načítám fotku', { ms: 0 });
      try {
        const a = await importPhoto(f);
        ed.patch(l.id, (x) => putPhoto(x as PhotoLayer, a.id, a.w, a.h));
        ed.commit();
        note.close();
      } catch { note.close(); toast('Fotku se nepodařilo přečíst. Zkus jiný formát.'); }
    });
  }

  // ---------- text ----------
  function addText(): void {
    editText('', 'grotesk', (t) => {
      if (!t) return;
      const l = newText(ed.doc, t, (stage.frame + 0.5) * FRAME_W);
      ed.apply({ ...ed.doc, layers: [...ed.doc.layers, l] });
      ed.select(l.id);
      stage.scrollTo(l.x, true);
    });
  }
  function changeText(l: TextLayer): void {
    editText(l.text, l.font, (t) => {
      if (!t) { ed.apply(removeLayer(ed.doc, l.id)); ed.select(null); return; }
      ed.patch(l.id, (x) => reflow(x as TextLayer, { text: t }));
      ed.commit();
    });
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
  const remove = () => {
    if (!ed.selected) return;
    ed.apply(removeLayer(ed.doc, ed.selected));
    ed.select(null);
    toast('Vrstva smazaná', { action: 'Vrátit', onAction: () => ed.undo() });
  };
  const duplicate = () => {
    const r = ed.selected ? duplicateLayer(ed.doc, ed.selected) : null;
    if (r) { ed.apply(r.doc); ed.select(r.id); }
  };

  function tools(): Tool[] {
    const l = ed.layer;
    if (!l) {
      return [
        { icon: 'photo', label: 'Fotky', run: () => addPhotos() },
        { icon: 'text', label: 'Text', run: addText },
        { icon: 'fill', label: 'Pozadí', run: () => togglePanel('bg'), on: panel === 'bg' },
        { icon: 'frames', label: 'Snímky', run: framesSheet },
        { icon: 'layers', label: 'Vrstvy', run: layersSheet, off: !ed.doc.layers.length },
      ];
    }
    const own: Tool[] =
      l.type === 'photo'
        ? l.asset
          ? [{ icon: 'crop', label: 'Výřez', run: () => ed.setCrop(true) }, { icon: 'swap', label: 'Vyměnit', run: () => replacePhoto(l) }]
          : [{ icon: 'photo', label: 'Vložit', run: () => addPhotos(l.id) }]
        : l.type === 'text'
          ? [
              { icon: 'edit', label: 'Upravit', run: () => changeText(l) },
              { icon: 'font', label: 'Písmo', run: () => togglePanel('font'), on: panel === 'font' },
              { icon: 'color', label: 'Barva', run: () => togglePanel('color'), on: panel === 'color' },
              { icon: 'size', label: 'Velikost', run: () => togglePanel('size'), on: panel === 'size' },
            ]
          : [{ icon: 'color', label: 'Barva', run: () => togglePanel('color'), on: panel === 'color' }];
    return [
      ...own,
      { icon: 'forward', label: 'Dopředu', run: () => ed.step(1), off: ed.stepTarget(1) === null },
      { icon: 'backward', label: 'Dozadu', run: () => ed.step(-1), off: ed.stepTarget(-1) === null },
      { icon: 'duplicate', label: 'Duplikovat', run: duplicate },
      { icon: 'trash', label: 'Smazat', run: remove },
    ];
  }

  let barFor: string | null | undefined;
  function update(): void {
    const l = ed.layer;
    if (panel === 'bg' ? !!l : panel && (!l || (l.type === 'photo') || (l.type === 'shape' && panel !== 'color'))) panel = null;
    undo.disabled = !ed.canUndo;
    redo.disabled = !ed.canRedo;

    const keep = barFor === ed.selected ? bar.scrollLeft : 0;
    barFor = ed.selected;
    bar.classList.toggle('has-done', !!l);
    if (ed.crop) {
      bar.replaceChildren(done(() => ed.setCrop(false)),
        h('p', { class: 'toolbar-note' }, 'Jedním prstem fotku v rámečku posuneš, dvěma zvětšíš.'));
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

  // ---------- jednořádkové panely (nahradí minimapu) ----------
  let panelKey = '';
  function drawPanel(): void {
    const l = ed.layer;
    const key = panel ? `${panel}:${ed.selected}` : '';
    if (key && key === panelKey) { syncPanel(); return; }
    panelKey = key;
    if (!panel) { tray.replaceChildren(miniCanvas); syncPanel = () => undefined; mini.resize(); return; }
    if (panel === 'bg') {
      tray.replaceChildren(colorRow(() => ed.doc.bg, (c) => ed.live({ ...ed.doc, bg: c })));
    } else if (panel === 'color' && l) {
      tray.replaceChildren(colorRow(
        () => (ed.layer as TextLayer | null)?.color ?? '#000000',
        (c) => ed.patch(l.id, (x) => (x.type === 'photo' ? x : { ...x, color: c }))));
    } else if (panel === 'font' && l?.type === 'text') {
      const btns = FONTS.map((f) => h('button', {
        type: 'button', class: 'font-chip', style: `font:${cssFont(f, 21)}`,
        onclick: () => { ed.patch(l.id, (x) => reflow(x as TextLayer, { font: f.id })); ed.commit(); },
      }, f.label));
      const row = h('div', { class: 'panel-row' }, ...btns);
      tray.replaceChildren(row);
      syncPanel = () => FONTS.forEach((f, i) => btns[i].setAttribute('aria-pressed', String((ed.layer as TextLayer)?.font === f.id)));
      syncPanel();
      row.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    } else if (panel === 'size' && l?.type === 'text') {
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
      tray.replaceChildren(h('div', { class: 'panel-row panel-size' }, range, num, align.el));
      syncPanel = () => {
        const t = ed.layer as TextLayer | null;
        if (!t) return;
        num.textContent = String(Math.round(t.size));
        range.value = String(Math.round(((Math.log(t.size) - LO) / (HI - LO)) * 1000));
        align.set(t.align);
      };
      syncPanel();
    }
  }
  let syncPanel: () => void = () => undefined;

  function colorRow(get: () => string, set: (c: string) => void): HTMLElement {
    const btns = SWATCHES.map(([c, name]) => h('button', {
      type: 'button', class: 'swatch', style: `--c:${c}`, aria: { label: name },
      onclick: () => { set(c); ed.commit(); },
    }));
    const custom = h('input', {
      type: 'color', aria: { label: 'Vlastní barva' },
      oninput: () => set(custom.value.toUpperCase()), onchange: () => { set(custom.value.toUpperCase()); ed.commit(); },
    });
    const own = h('label', { class: 'swatch swatch-own' }, icon('dropper', 20), custom);
    syncPanel = () => {
      const now = get().toUpperCase();
      let known = false;
      SWATCHES.forEach(([c], i) => { const on = c === now; known ||= on; btns[i].setAttribute('aria-pressed', String(on)); });
      own.classList.toggle('on', !known);
      own.style.setProperty('--c', known ? 'transparent' : now);
      custom.value = now.toLowerCase();
    };
    syncPanel();
    return h('div', { class: 'panel-row' }, own, ...btns);
  }

  // ---------- snímky ----------
  function framesSheet(): void {
    const format = segmented<Ratio>('Formát snímku', [{ v: '4:5', t: '4:5 na výšku' }, { v: '1:1', t: '1:1 čtverec' }],
      ed.doc.ratio, (r) => { ed.apply(setRatio(ed.doc, r)); stage.refit(); });
    const steps = stepper('Počet snímků', ed.doc.frames, MIN_FRAMES, MAX_FRAMES, framesLabel, (n) => { ed.live(setFrames(ed.doc, n)); });
    sheet('Snímky', [
      h('div', { class: 'opts' }, format.el, steps.el),
      h('p', { class: 'lead' }, 'Snímky přibývají a ubývají na konci pásu. Co se nevejde, zůstane schované a vrátí se, když pás zase prodloužíš.'),
    ], { onClose: () => { ed.commit(); stage.refit(); } });
  }

  // ---------- vrstvy ----------
  function layersSheet(): void {
    const list = h('ol', { class: 'layers' });
    const name = (l: Layer) =>
      l.type === 'text' ? l.text.replace(/\s+/g, ' ') : l.type === 'shape' ? 'Tvar' : l.asset ? 'Fotka' : 'Prázdný rámeček';
    const where = (l: Layer) => {
      const b = layerBounds(l), n = ed.doc.frames;
      if (b.r <= 0 || b.l >= stripW(ed.doc)) return 'mimo plátno';
      const a = Math.max(1, Math.floor(b.l / FRAME_W) + 1), z = Math.min(n, Math.ceil(b.r / FRAME_W));
      return a >= z ? `snímek ${a}` : `snímky ${a}–${z}`;
    };
    const thumb = (l: Layer) => {
      const s = 44, c = h('canvas', { width: s * 2, height: s * 2, aria: { hidden: 'true' } }), x = c.getContext('2d')!;
      const b = layerBounds(l), k = (s * 2 - 8) / Math.max(b.r - b.l, b.b - b.t);
      x.setTransform(k, 0, 0, k, s - ((b.l + b.r) / 2) * k, s - ((b.t + b.b) / 2) * k);
      drawLayer(x, l, l.type === 'photo' && l.asset ? preview(l.asset) : null);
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

  // ---------- minimapa: celý pás jako stojící leporelo ----------
  const mini = (() => {
    const ctx = miniCanvas.getContext('2d')!;
    let flat: HTMLCanvasElement | null = null, W = 0, H = 0, dpr = 1, busy = 0;
    const box = () => foldBox(ed.doc.frames, frameH(ed.doc.ratio) / FRAME_W, W - 24, H - 10, 54);
    const compose = () => {
      if (!flat || !W || !miniCanvas.isConnected) return;
      const b = box(), n = ed.doc.frames, v = stage.visible(), k = b.pw / FRAME_W;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.translate(12, 3);
      drawAccordion(ctx, flat, flat.width, flat.height, n, b);
      const l = Math.max(b.x, b.x + v.l * k), r = Math.min(b.x + n * b.pw, b.x + v.r * k);
      ctx.fillStyle = 'rgba(214,217,216,.58)';
      ctx.fillRect(b.x - 2, 0, l - b.x + 2, H - 6);
      ctx.fillRect(r, 0, b.x + n * b.pw - r + 2, H - 6);
      ctx.fillStyle = '#D93A22';
      ctx.fillRect(l, H - 6, r - l, 2.5);
    };
    const paint = () => {
      busy = 0;
      if (!W || !miniCanvas.isConnected) return;
      flat = strip(ed.doc, Math.min(150, Math.round(box().ph * dpr)), preview, flat ?? undefined);
      compose();
    };
    const resize = () => {
      const r = miniCanvas.getBoundingClientRect();
      if (!r.width) return;
      W = r.width; H = r.height;
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      miniCanvas.width = Math.round(W * dpr);
      miniCanvas.height = Math.round(H * dpr);
      paint();
    };
    const go = (e: PointerEvent) => {
      const b = box(), r = miniCanvas.getBoundingClientRect();
      stage.scrollTo(((e.clientX - r.left - 12 - b.x) / b.pw) * FRAME_W);
    };
    miniCanvas.addEventListener('pointerdown', (e) => { miniCanvas.setPointerCapture?.(e.pointerId); go(e); });
    miniCanvas.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') go(e); });
    return { compose, resize, soon: () => { busy ||= window.setTimeout(paint, 110); } };
  })();

  // ---------- propojení ----------
  const off = ed.on((c) => {
    mini.soon();
    if (c === 'live') { syncPanel(); return; }
    if (c === 'commit') later();
    update();
  });
  const onKey = (e: KeyboardEvent) => {
    if (document.querySelector('dialog[open]') || (e.target as HTMLElement).tagName === 'INPUT') return;
    const cmd = e.metaKey || e.ctrlKey;
    if (cmd && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); }
    else if (cmd && e.key.toLowerCase() === 'y') { e.preventDefault(); ed.redo(); }
    else if (cmd && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && ed.selected) { e.preventDefault(); remove(); }
    else if (e.key === 'Escape') { if (ed.crop) ed.setCrop(false); else ed.select(null); }
  };
  document.addEventListener('keydown', onKey);
  const onResize = () => mini.resize();
  window.addEventListener('resize', onResize);

  function cleanup(): void {
    off();
    clearTimeout(timer);
    stage.destroy();
    document.removeEventListener('visibilitychange', onHide);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    dropPreviews();
  }

  update();
  if (!thumbDoc) later();
}
