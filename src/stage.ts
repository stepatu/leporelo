import { layerPic } from './assets';
import { Baker } from './bake';
import { drawChrome, type Chrome } from './chrome';
import type { EditorState } from './editor-state';
import { dist, hits, mid, normAngle, pinch, rotate, snapAngle, snapAxis, snapMove, type Pt } from './geometry';
import { measure, moveDivider, setGrid, swapCells, type Divider } from './grid';
import { paneOf } from './frames';
import { lightProgress } from './light';
import { clamp, clampCrop, fixed, frameH, FRAME_W, isDark, MAX_FRAMES, resizeBox, scaleLayer, stripW, type Doc, type Grid, type Layer, type PhotoLayer } from './model';
import { moveFrame } from './ops';
import { livePic, phaseOf, sync } from './players';
import { drawContent, drawLayer, layerBounds, maskPath, sizeOf } from './render';
import { ACCENT, DARK, dark, INK, PAPER, veil } from './theme';

const TAP_SLOP = 7;
const MIN_HIT = 44;
const SNAP = 7;
const EDGE = 34;
const HOLD = 360;
const TOP = 18;
const BOTTOM = 58;

type Side = 't' | 'r' | 'b' | 'l';
type Handle =
  | { kind: 'corner'; p: Pt; sx: number; sy: number }
  | { kind: 'side'; p: Pt; side: Side }
  | { kind: 'turn'; p: Pt }
  | { kind: 'divider'; p: Pt; div: Divider; grid: Grid };

type Gesture =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'zoom'; a: Pt; b: Pt; view: { x: number; y: number; z: number } }
  | { kind: 'move'; from: Pt; layer: Layer }
  | { kind: 'transform'; a: Pt; b: Pt; layer: Layer }
  | { kind: 'handle'; from: Pt; layer: Layer; h: Exclude<Handle, { kind: 'divider' }> }
  | { kind: 'divider'; from: Pt; h: Extract<Handle, { kind: 'divider' }>; doc: Doc }
  | { kind: 'crop'; a: Pt; b: Pt | null; layer: PhotoLayer }
  | { kind: 'swap'; id: string; over: string | null }
  | { kind: 'page'; from: number; to: number };

export interface StageEvents {
  /** klepnutí na vrstvu nebo mimo (null); `again` = vrstva už byla vybraná */
  onTap: (l: Layer | null, again: boolean) => void;
  /** klepnutí na záložku pod snímkem a na plus za posledním snímkem */
  onPage: (frame: number) => void;
  onAddPage: () => void;
  /** dotyk mimo psaný text */
  onWriteEnd: () => void;
  onView: () => void;
}

/**
 * Plátno editoru. Pravidlo pro prsty: jedním prstem se listuje, dokud není
 * vybraná vrstva; vybranou vrstvu jeden prst posouvá a dva prsty zvětšují a otáčejí.
 * U fotky v mřížce se stejnými gesty hýbe její výřez a tahem za čáru se mění pole.
 */
export class Stage {
  view = { x: FRAME_W / 2, y: 0, z: 0.3 };
  /** snímek zvýrazněný při výběru rozvržení */
  focus: number | null = null;
  /** prázdný snímek, na který míří poslední klepnutí */
  tappedEmpty: number | null = null;
  /** náhled ovládacích prvků Instagramu přes snímky */
  chrome: Chrome | null = null;
  /** při úpravě vzhledu se výběr nekreslí, jinak by zakryl kraj fotky */
  bare = false;
  /** klepnutí bere jen fotky a podržení je neprohazuje (roznášení vzhledu) */
  photosOnly = false;
  private writing: string | null = null;
  private moved = new Set<() => void>();
  private W = 0;
  private H = 0;
  private dpr = 1;
  private ctx: CanvasRenderingContext2D;
  private dirty = true;
  private raf = 0;
  private fingers = new Map<number, Pt>();
  private g: Gesture | null = null;
  private down: { at: Pt; moved: boolean; multi: boolean } | null = null;
  private tap: Pt | null = null;
  private tapTimer = 0;
  private guides: { x: number | null; y: number | null; rot: boolean } = { x: null, y: null, rot: false };
  private vel = 0;
  private lastMove = 0;
  private ro: ResizeObserver;
  private stopSub: () => void;
  private fitted = false;
  private holdTimer = 0;
  private anim: { x0: number; z0: number; x1: number; z1: number; t0: number } | null = null;
  private even = false;
  private baker = new Baker(44e6, livePic);
  private aheadTimer = 0;

  /** `pad` leží nad plátnem a přijímá dotyky */
  constructor(private canvas: HTMLCanvasElement, private pad: HTMLElement, private ed: EditorState, private ev: StageEvents) {
    this.ctx = canvas.getContext('2d')!;
    this.view.y = frameH(ed.doc.ratio) / 2;
    pad.addEventListener('pointerdown', this.onDown);
    pad.addEventListener('pointermove', this.onMove);
    pad.addEventListener('pointerup', this.onUp);
    pad.addEventListener('pointercancel', this.onUp);
    pad.addEventListener('click', this.onClick);
    pad.addEventListener('wheel', this.onWheel, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    document.addEventListener('close', this.wake, true);
    document.addEventListener('visibilitychange', this.wake);
    this.stopSub = ed.on(() => { this.clampView(); this.redraw(); });
    this.resize(false);
  }

  destroy(): void {
    this.ro.disconnect();
    document.removeEventListener('close', this.wake, true);
    document.removeEventListener('visibilitychange', this.wake);
    this.stopSub();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.tapTimer);
    clearTimeout(this.holdTimer);
    clearTimeout(this.aheadTimer);
    this.baker.clear();
    this.canvas.width = 0;
  }

  private wake = (): void => this.redraw();

  redraw(): void {
    this.dirty = true;
    this.raf ||= requestAnimationFrame(this.tick);
  }

  // ---------- pohled ----------

  /** Zapne režim psaní: přiblíží na text a uvolní běžné hranice pohledu. */
  write(id: string | null): void {
    this.writing = id;
    this.anim = null;
    if (id) this.aim();
    else { this.measure(); this.view.z = this.fit; this.view.y = frameH(this.ed.doc.ratio) / 2; this.clampView(); this.ev.onView(); }
    this.redraw();
  }
  /** Drží psaný text uprostřed a tak velký, aby byl čitelný. */
  aim(): void {
    const l = this.ed.doc.layers.find((x) => x.id === this.writing);
    if (l?.type !== 'text') return;
    const s = sizeOf(l), w = Math.max(s.w, l.size * 3);
    const z = Math.min((this.W * 0.86) / w, (this.H - 24) / Math.max(s.h, l.size * 1.2));
    this.view.z = clamp(z, this.fit * 0.5, Math.max(this.fit * 1.25, 17 / l.size));
    this.view.x = l.x;
    this.view.y = l.y;
    this.redraw();
    for (const f of this.moved) f();
  }
  onMoved(fn: () => void): () => void { this.moved.add(fn); return () => this.moved.delete(fn); }
  at(p: Pt): Pt { return this.toScreen(p); }
  /** Okamžitý přepočet velikosti, nečeká na ResizeObserver. */
  measure(): void { this.resize(false); }

  private get fit(): number {
    return Math.min((this.H - TOP - BOTTOM) / frameH(this.ed.doc.ratio), (this.W * 0.83) / FRAME_W);
  }
  /** Střed plochy pro pás; dole je místo na záložky. */
  private get cy(): number { return this.writing ? this.H / 2 : (this.H + TOP - BOTTOM) / 2; }

  private resize(notify = true): void {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // základní přiblížení se drží i při otevření panelu, ruční zůstává
    const target = this.anim ? this.anim.z1 : this.view.z;
    const free = this.fitted && Math.abs(target - this.fit) > 1e-4;
    this.W = r.width;
    this.H = r.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    if (!free) { if (this.anim) this.anim.z1 = this.fit; else this.view.z = this.fit; }
    this.fitted = true;
    if (this.writing) this.aim();
    this.clampView();
    this.redraw();
    if (notify) this.ev.onView();
  }

  /** Vrátí základní přiblížení (např. po změně formátu). */
  refit(): void {
    this.view.z = this.fit;
    this.clampView();
    this.redraw();
    this.ev.onView();
  }

  private clampView(): void {
    if (this.writing) return;
    const v = this.view, T = stripW(this.ed.doc), FH = frameH(this.ed.doc.ratio);
    const minZ = Math.min(this.fit, (this.W * 0.94) / T);
    v.z = clamp(v.z, minZ, Math.max(3, this.fit));
    const halfW = this.W / 2 / v.z;
    const inset = Math.min(T / 2, Math.max(FRAME_W / 2, halfW - 28 / v.z));
    const plus = this.ed.doc.frames < MAX_FRAMES ? 74 / v.z : 0;
    v.x = clamp(v.x, Math.min(inset, T / 2), Math.max(T - inset, T / 2) + plus);
    const slack = FH / 2 - ((this.H - TOP - BOTTOM) / 2) / v.z;
    v.y = slack <= 0 ? FH / 2 : clamp(v.y, FH / 2 - slack, FH / 2 + slack);
  }

  /** Rozsah pásu, který je právě vidět. */
  visible(): { l: number; r: number } {
    const half = this.W / 2 / this.view.z;
    return { l: this.view.x - half, r: this.view.x + half };
  }
  get frame(): number {
    return clamp(Math.floor(this.view.x / FRAME_W), 0, this.ed.doc.frames - 1);
  }

  scrollTo(x: number, smooth = false): void {
    this.vel = 0;
    if (smooth) { this.glide(x, this.view.z); return; }
    this.anim = null;
    this.view.x = x;
    this.clampView();
    this.redraw();
    this.ev.onView();
  }
  /** Plynule přejde na snímek v základním přiblížení. */
  showFrame(i: number): void { this.glide((i + 0.5) * FRAME_W, this.fit); }

  private glide(x: number, z: number): void {
    this.vel = 0;
    this.anim = { x0: this.view.x, z0: this.view.z, x1: x, z1: z, t0: performance.now() };
    this.redraw();
  }

  private toWorld(p: Pt, v = this.view): Pt {
    return { x: (p.x - this.W / 2) / v.z + v.x, y: (p.y - this.cy) / v.z + v.y };
  }
  private toScreen(p: Pt): Pt {
    return { x: (p.x - this.view.x) * this.view.z + this.W / 2, y: (p.y - this.view.y) * this.view.z + this.cy };
  }
  private local(e: { clientX: number; clientY: number }): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---------- zásahy ----------

  private hitLayer(p: Pt): Layer | null {
    const w = this.toWorld(p), min = MIN_HIT / this.view.z;
    for (let i = this.ed.doc.layers.length - 1; i >= 0; i--) {
      const l = this.ed.doc.layers[i], s = sizeOf(l);
      if (this.photosOnly && l.type !== 'photo') continue;
      if (hits(w, l, s.w, s.h, min)) return l;
    }
    return null;
  }

  /** Úchyty vybrané vrstvy v souřadnicích obrazovky. */
  private handles(l: Layer): Handle[] {
    if (this.ed.crop) return [];
    const doc = this.ed.doc;
    if (l.type === 'photo' && l.back) return [];
    if (l.type === 'photo' && l.grid) {
      const g = doc.grids.find((x) => x.id === l.grid);
      if (!g) return [];
      return measure(g, FRAME_W, frameH(doc.ratio), g.frame * FRAME_W).dividers
        .map((div) => ({ kind: 'divider' as const, p: this.toScreen(div), div, grid: g }));
    }
    const s = sizeOf(l), z = this.view.z, out: Handle[] = [];
    const at = (x: number, y: number): Pt => {
      const v = rotate({ x: x * s.w * 0.5, y: y * s.h * 0.5 }, l.rot);
      return this.toScreen({ x: l.x + v.x, y: l.y + v.y });
    };
    const seen = (p: Pt) => p.x > 4 && p.x < this.W - 4 && p.y > 4 && p.y < this.H - 4;
    const small = Math.min(s.w, s.h) * z < 74;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (small && !(sx > 0 && sy > 0)) continue;
      const p = at(sx, sy);
      if (seen(p)) out.push({ kind: 'corner', p, sx, sy });
    }
    if (l.type !== 'text' && !small) {
      for (const [x, y, side] of [[0, -1, 't'], [1, 0, 'r'], [0, 1, 'b'], [-1, 0, 'l']] as const) {
        const p = at(x, y);
        if (seen(p)) out.push({ kind: 'side', p, side });
      }
    }
    for (const dir of [1, -1]) {
      const e = at(0, dir), v = rotate({ x: 0, y: dir * 36 }, l.rot), p = { x: e.x + v.x, y: e.y + v.y };
      if (seen(p) && p.y < this.H - 20 && p.y > 20) { out.push({ kind: 'turn', p }); break; }
    }
    return out;
  }

  private grab(a: Pt, l: Layer): Handle | null {
    if (this.bare) return null;
    let best: Handle | null = null, d = 24;
    for (const h of this.handles(l)) { const x = dist(a, h.p); if (x < d) { d = x; best = h; } }
    return best;
  }

  /** Záložka pod snímkem: úchyt k přesunu, číslo a nabídka. */
  private tab(i: number): { x: number; y: number; w: number; h: number } | null {
    const fw = FRAME_W * this.view.z;
    if (fw < 34) return null;
    const c = this.toScreen({ x: (i + 0.5) * FRAME_W, y: frameH(this.ed.doc.ratio) }), w = Math.min(104, fw - 8);
    return { x: c.x - w / 2, y: Math.min(c.y + 13, this.H - 40), w, h: 34 };
  }
  private tabAt(p: Pt): number | null {
    for (let i = 0; i < this.ed.doc.frames; i++) {
      const t = this.tab(i);
      if (t && p.x >= t.x - 4 && p.x <= t.x + t.w + 4 && p.y >= t.y - 6 && p.y <= t.y + t.h + 8) return i;
    }
    return null;
  }
  /** Plus za posledním snímkem; reaguje jen ono samo, ne místo kolem. */
  private plusAt(): Pt | null {
    if (this.ed.doc.frames >= MAX_FRAMES) return null;
    const p = this.toScreen({ x: stripW(this.ed.doc), y: frameH(this.ed.doc.ratio) / 2 });
    return { x: p.x + 28, y: p.y };
  }
  private blank(f: number): boolean {
    const doc = this.ed.doc;
    return f >= 0 && f < doc.frames && !doc.layers.some((l) => { const b = layerBounds(l); return b.l < (f + 1) * FRAME_W - 1 && b.r > f * FRAME_W + 1; });
  }
  private cellAt(p: Pt): PhotoLayer | null {
    const l = this.hitLayer(p);
    return l && fixed(l) ? l : null;
  }

  // ---------- prsty ----------

  private onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.fingers.size >= 2) return;
    if (this.writing) { e.preventDefault(); this.ev.onWriteEnd(); return; }
    try { this.pad.setPointerCapture(e.pointerId); } catch { /* prst už je pryč */ }
    this.anim = null;
    clearTimeout(this.holdTimer);
    const p = this.local(e);
    this.fingers.set(e.pointerId, p);
    this.vel = 0;
    this.tap = null;
    clearTimeout(this.tapTimer);
    if (this.fingers.size === 1) this.down = { at: p, moved: false, multi: false };
    else if (this.down) this.down.multi = true;
    this.begin();
    // podržení fotky v mřížce ji zvedne a dovolí ji pustit na jiné pole
    if (this.fingers.size === 1 && !this.ed.crop && !this.photosOnly && this.tabAt(p) === null) {
      const cell = this.cellAt(p);
      if (cell?.asset && !(this.ed.layer && this.grab(p, this.ed.layer))) {
        this.holdTimer = window.setTimeout(() => {
          if (!this.down || this.down.moved || this.fingers.size !== 1) return;
          this.down.moved = true;
          this.g = { kind: 'swap', id: cell.id, over: null };
          this.redraw();
        }, HOLD);
      }
    }
  };

  /** Začátek gesta; volá se znovu při každé změně počtu prstů. */
  private begin(): void {
    const pts = [...this.fingers.values()];
    const l = this.ed.layer;
    this.guides = { x: null, y: null, rot: false };
    if (!pts.length) { this.g = null; return; }
    const [a, b] = pts;
    const wa = this.toWorld(a);
    this.even = false;

    if (l && this.ed.crop && l.type === 'photo') {
      this.g = { kind: 'crop', a: wa, b: b ? this.toWorld(b) : null, layer: l };
    } else if (b) {
      this.g = l && fixed(l) && l.asset
        ? { kind: 'crop', a: wa, b: this.toWorld(b), layer: l }
        : l && !fixed(l)
        ? { kind: 'transform', a: wa, b: this.toWorld(b), layer: l }
        : { kind: 'zoom', a, b, view: { ...this.view } };
    } else if (l) {
      const s = sizeOf(l), min = MIN_HIT / this.view.z, h = this.grab(a, l);
      if (h?.kind === 'divider') this.g = { kind: 'divider', from: wa, h, doc: this.ed.doc };
      else if (h) this.g = { kind: 'handle', from: wa, layer: l, h };
      else if (this.tabAt(a) !== null) this.g = { kind: 'page', from: this.tabAt(a)!, to: -1 };
      else if (hits(wa, l, s.w, s.h, min)) {
        this.g = fixed(l)
          ? l.asset ? { kind: 'crop', a: wa, b: null, layer: l } : { kind: 'pan', x: a.x, y: a.y }
          : { kind: 'move', from: wa, layer: l };
      } else this.g = { kind: 'pan', x: a.x, y: a.y };
    } else {
      const page = this.tabAt(a);
      this.g = page !== null ? { kind: 'page', from: page, to: -1 } : { kind: 'pan', x: a.x, y: a.y };
    }
  }

  private onMove = (e: PointerEvent): void => {
    if (!this.fingers.has(e.pointerId)) return;
    const p = this.local(e);
    this.fingers.set(e.pointerId, p);
    if (this.down && !this.down.moved) {
      const { at, multi } = this.down, d = dist(p, at);
      if (!multi && d < TAP_SLOP) return;
      this.down.moved = true;
      clearTimeout(this.holdTimer);
      if (!multi) {
        // tah začíná na hranici klepnutí: vrstva neposkočí a za prstem zaostane jen o ni
        const t = TAP_SLOP / d;
        this.fingers.set(e.pointerId, { x: at.x + (p.x - at.x) * t, y: at.y + (p.y - at.y) * t });
      }
      this.begin();
      this.fingers.set(e.pointerId, p);
      if (this.g?.kind === 'page') {
        this.g.to = this.g.from;
        // oddálit, ať je vidět, kam stránka půjde
        this.glide(this.view.x, Math.min(this.view.z, this.W / (3.3 * FRAME_W)));
      }
    }
    this.update(e.timeStamp);
  };

  private update(time = 0): void {
    const g = this.g;
    if (!g) return;
    const pts = [...this.fingers.values()];
    const [a, b] = pts;
    if (!a) return;

    if (g.kind === 'pan') {
      const dx = a.x - g.x;
      const dt = Math.max(1, time - this.lastMove);
      this.vel = 0.7 * this.vel + 0.3 * (dx / dt);
      this.lastMove = time;
      this.view.x -= dx / this.view.z;
      this.view.y -= (a.y - g.y) / this.view.z;
      g.x = a.x;
      g.y = a.y;
      this.clampView();
      this.ev.onView();
    } else if (g.kind === 'zoom' && b) {
      const m0 = mid(g.a, g.b), m1 = mid(a, b);
      const anchor = this.toWorld(m0, g.view);
      this.view.z = g.view.z * (dist(a, b) / Math.max(1, dist(g.a, g.b)));
      this.clampView();
      this.view.x = anchor.x - (m1.x - this.W / 2) / this.view.z;
      this.view.y = anchor.y - (m1.y - this.cy) / this.view.z;
      this.clampView();
      this.ev.onView();
    } else if (g.kind === 'move') {
      this.applyMove(g, a);
    } else if (g.kind === 'transform' && b) {
      const r = pinch(g.layer, g.a, g.b, this.toWorld(a), this.toWorld(b), { rotate: true });
      this.guides = { x: null, y: null, rot: r.snapped };
      this.ed.patch(g.layer.id, () => ({ ...scaleLayer(g.layer, r.k), x: r.x, y: r.y, rot: r.rot }));
    } else if (g.kind === 'handle') this.applyHandle(g, this.toWorld(a));
    else if (g.kind === 'divider') {
      const w = this.toWorld(a), H = frameH(g.doc.ratio);
      const delta = g.h.div.d === 'r' ? w.y - g.from.y : w.x - g.from.x;
      const r = moveDivider(g.h.grid, g.h.div, delta, FRAME_W, H, SNAP / this.view.z);
      this.even = r.even;
      this.ed.live(setGrid(g.doc, r.grid));
    } else if (g.kind === 'swap') {
      const over = this.cellAt(a);
      g.over = over && over.id !== g.id ? over.id : null;
    } else if (g.kind === 'page' && g.to >= 0) {
      g.to = clamp(Math.floor(this.toWorld(a).x / FRAME_W), 0, this.ed.doc.frames - 1);
    } else if (g.kind === 'crop') this.applyCrop(g, a, b);
    this.redraw();
  }

  private applyHandle(g: Extract<Gesture, { kind: 'handle' }>, w: Pt): void {
    const { layer: l, h } = g, s = sizeOf(l);
    this.guides = { x: null, y: null, rot: false };
    if (h.kind === 'turn') {
      const turn = normAngle(Math.atan2(w.y - l.y, w.x - l.x) - Math.atan2(g.from.y - l.y, g.from.x - l.x));
      const a = snapAngle(l.rot + turn);
      this.guides.rot = a.snapped;
      this.ed.patch(l.id, () => ({ ...l, rot: a.rot }));
    } else if (h.kind === 'corner') {
      // protější roh zůstává na místě
      const v = rotate({ x: (-h.sx * s.w) / 2, y: (-h.sy * s.h) / 2 }, l.rot), pin = { x: l.x + v.x, y: l.y + v.y };
      const next = scaleLayer(l, Math.max(0.02, dist(w, pin) / Math.max(1, dist(g.from, pin)))), n = sizeOf(next);
      const u = rotate({ x: (h.sx * n.w) / 2, y: (h.sy * n.h) / 2 }, l.rot);
      this.ed.patch(l.id, () => ({ ...next, x: pin.x + u.x, y: pin.y + u.y }));
    } else {
      if (l.type === 'text') return;
      const d = rotate({ x: w.x - g.from.x, y: w.y - g.from.y }, -l.rot);
      const flat = h.side === 'l' || h.side === 'r', dir = h.side === 'r' || h.side === 'b' ? 1 : -1;
      let grow = (flat ? d.x : d.y) * dir;
      if (!l.rot) {
        const edge = (flat ? l.x + (dir * s.w) / 2 : l.y + (dir * s.h) / 2) + dir * grow, doc = this.ed.doc;
        const lines = flat ? Array.from({ length: doc.frames * 2 + 1 }, (_, i) => (i * FRAME_W) / 2) : [0, frameH(doc.ratio) / 2, frameH(doc.ratio)];
        const near = snapAxis([edge], lines, SNAP / this.view.z);
        grow += dir * near.d;
        if (flat) this.guides.x = near.line; else this.guides.y = near.line;
      }
      const W = flat ? Math.max(30, s.w + grow) : s.w, H = flat ? s.h : Math.max(30, s.h + grow);
      const v = rotate({ x: flat ? (dir * (W - s.w)) / 2 : 0, y: flat ? 0 : (dir * (H - s.h)) / 2 }, l.rot);
      const x = l.x + v.x, y = l.y + v.y;
      this.ed.patch(l.id, () => (l.type === 'photo' ? resizeBox(l, x, y, W, H) : { ...l, x, y, w: W, h: H }));
    }
  }

  private applyMove(g: Extract<Gesture, { kind: 'move' }>, a: Pt): void {
    const w = this.toWorld(a), l = g.layer, doc = this.ed.doc;
    const moved = { ...l, x: l.x + w.x - g.from.x, y: l.y + w.y - g.from.y };
    const s = sizeOf(moved);
    const c = Math.abs(Math.cos(l.rot)), n = Math.abs(Math.sin(l.rot));
    const hw = (s.w * c + s.h * n) / 2, hh = (s.w * n + s.h * c) / 2;
    const FH = frameH(doc.ratio), tol = SNAP / this.view.z;
    const xs: number[] = [], ys: number[] = [0, FH / 2, FH];
    for (let i = 0; i <= doc.frames; i++) {
      xs.push(i * FRAME_W);
      if (i < doc.frames) xs.push((i + 0.5) * FRAME_W);
    }
    const see = this.visible();
    for (const o of doc.layers) {
      if (o.id === l.id || o.type === 'shape') continue;
      const b = layerBounds(o);
      if (b.r < see.l || b.l > see.r) continue;
      xs.push(b.l, b.r);
      ys.push(b.t, b.b);
    }
    const r = snapMove({ l: moved.x - hw, r: moved.x + hw, t: moved.y - hh, b: moved.y + hh }, xs, ys, tol);
    this.guides = { x: r.gx, y: r.gy, rot: false };
    this.ed.patch(l.id, () => ({ ...moved, x: moved.x + r.dx, y: moved.y + r.dy }));
  }

  private applyCrop(g: Extract<Gesture, { kind: 'crop' }>, a: Pt, b: Pt | undefined): void {
    const l = g.layer;
    const pane = paneOf(l);
    const inBox = (p: Pt): Pt => { const q = rotate({ x: p.x - l.x, y: p.y - l.y }, -l.rot); return { x: q.x - pane.x, y: q.y - pane.y }; };
    const c0 = { x: l.cx * pane.w, y: l.cy * pane.h, rot: 0 };
    let x: number, y: number, k = 1;
    if (g.b && b) {
      const r = pinch(c0, inBox(g.a), inBox(g.b), inBox(this.toWorld(a)), inBox(this.toWorld(b)), {
        rotate: false, minK: 1 / l.cz, maxK: 8 / l.cz,
      });
      ({ x, y, k } = r);
    } else {
      const p0 = inBox(g.a), p1 = inBox(this.toWorld(a));
      x = c0.x + p1.x - p0.x;
      y = c0.y + p1.y - p0.y;
    }
    this.ed.patch(l.id, () => clampCrop({ ...l, cx: x / pane.w, cy: y / pane.h, cz: l.cz * k }));
  }

  private onUp = (e: PointerEvent): void => {
    if (!this.fingers.delete(e.pointerId)) return;
    clearTimeout(this.holdTimer);
    if (this.fingers.size) { this.begin(); return; }
    const d = this.down;
    this.down = null;
    const g = this.g;
    this.g = null;
    this.guides = { x: null, y: null, rot: false };
    if (d && !d.moved && !d.multi && e.type === 'pointerup') {
      this.tap = d.at;
      // po rychlém listování prohlížeč `click` někdy nepošle
      this.tapTimer = window.setTimeout(this.onClick, 250);
    }
    if (g?.kind === 'pan' && e.timeStamp - this.lastMove > 60) this.vel = 0;
    if (g?.kind !== 'pan') this.vel = 0;
    if (g?.kind === 'swap' && g.over && e.type === 'pointerup') this.ed.live(swapCells(this.ed.doc, g.id, g.over));
    if (g?.kind === 'page' && g.to >= 0) {
      if (e.type === 'pointerup') this.ed.live(moveFrame(this.ed.doc, g.from, g.to));
      this.showFrame(e.type === 'pointerup' ? g.to : g.from);
    }
    this.ed.commit();
    this.redraw();
  };

  /** Klepnutí řešíme až v `click`: jen odtud iOS dovolí otevřít galerii a klávesnici. */
  private onClick = (): void => {
    clearTimeout(this.tapTimer);
    const p = this.tap;
    this.tap = null;
    if (!p) return;
    const page = this.tabAt(p), plus = this.plusAt();
    if (page !== null) { this.ev.onPage(page); return; }
    if (plus && dist(p, plus) <= 25) { this.ev.onAddPage(); return; }
    const hit = this.hitLayer(p), f = Math.floor(this.toWorld(p).x / FRAME_W);
    this.tappedEmpty = !hit && this.blank(f) ? f : null;
    this.ev.onTap(hit, hit !== null && hit.id === this.ed.selected);
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const p = this.local(e), w = this.toWorld(p);
      this.view.z *= Math.exp(-e.deltaY * 0.004);
      this.clampView();
      this.view.x = w.x - (p.x - this.W / 2) / this.view.z;
      this.view.y = w.y - (p.y - this.cy) / this.view.z;
    } else {
      this.view.x += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / this.view.z;
    }
    this.clampView();
    this.redraw();
    this.ev.onView();
  };

  // ---------- kreslení ----------

  private tick = (): void => {
    this.raf = 0;
    // posun vrstvy u kraje obrazovky popotahuje i pás
    if (this.anim) {
      const { x0, z0, x1, z1, t0 } = this.anim, p = clamp((performance.now() - t0) / 240, 0, 1), e = 1 - (1 - p) ** 3;
      this.view.z = z0 + (z1 - z0) * e;
      this.view.x = x0 + (x1 - x0) * e;
      this.clampView();
      if (p >= 1) this.anim = null;
      if (this.g) this.update();
      this.ev.onView();
      this.redraw();
    } else if (this.g && ['move', 'swap', 'page'].includes(this.g.kind) && this.down?.moved) {
      const p = [...this.fingers.values()][0];
      const push = p.x < EDGE ? p.x - EDGE : p.x > this.W - EDGE ? p.x - this.W + EDGE : 0;
      if (push) {
        const before = this.view.x;
        this.view.x += (push * 0.28) / this.view.z;
        this.clampView();
        if (this.view.x !== before) { this.update(); this.ev.onView(); }
      }
    } else if (!this.g && Math.abs(this.vel) > 0.02) {
      const before = this.view.x;
      this.view.x -= (this.vel * 16) / this.view.z;
      this.vel *= 0.945;
      this.clampView();
      if (this.view.x === before) this.vel = 0;
      this.ev.onView();
      this.redraw();
    }
    if (this.dirty) { this.dirty = false; this.draw(); }
  };

  private draw(): void {
    const { ctx, ed, view: v, dpr } = this;
    const doc = ed.doc, FH = frameH(doc.ratio), T = stripW(doc), sel = ed.layer;
    const world = () =>
      ctx.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * (this.W / 2 - v.x * v.z), dpr * (this.cy - v.y * v.z));
    const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pic = (l: Layer) => (l.type === 'photo' && l.asset ? livePic(l) : null);
    const still = !this.anim && this.g?.kind !== 'zoom';
    /** hotový obrázek, a když vrstva žádný nemá, tak celá znovu */
    const put = (l: Layer) => { if (l.type !== 'photo' || !this.baker.draw(ctx, l, still)) drawLayer(ctx, l, pic(l), true, undefined, l.type === 'photo' ? phaseOf(l) : 0); };
    this.baker.next();
    const clips: PhotoLayer[] = [];
    const cell = !!sel && fixed(sel);

    screen();
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    const o = this.toScreen({ x: 0, y: 0 }), end = this.toScreen({ x: T, y: FH });

    // stín listu a přesah vybrané vrstvy mimo plátno
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(o.x + 2, o.y + 5, end.x - o.x - 4, end.y - o.y);
    if (sel && !cell && !this.writing) {
      ctx.save();
      world();
      ctx.globalAlpha = 0.28;
      put(sel);
      ctx.restore();
    }

    // obsah
    ctx.save();
    ctx.beginPath();
    ctx.rect(o.x, o.y, end.x - o.x, end.y - o.y);
    ctx.clip();
    ctx.fillStyle = doc.bg;
    ctx.fillRect(o.x, o.y, end.x - o.x, end.y - o.y);
    world();
    let cropGhost: (() => void) | null = null;
    const see = this.visible();
    for (const l of doc.layers) {
      const b = layerBounds(l);
      if (b.r < see.l || b.l > see.r) continue;
      if (ed.crop && l === sel && l.type === 'photo') {
        const p = pic(l);
        if (p) cropGhost = () => {
          ctx.save();
          world();
          ctx.translate(l.x, l.y);
          ctx.rotate(l.rot);
          ctx.globalAlpha = 0.3;
          ctx.beginPath();
          ctx.rect(-1e5, -1e5, 2e5, 2e5);
          ctx.rect(-l.w / 2, -l.h / 2, l.w, l.h);
          ctx.clip('evenodd');
          drawContent(ctx, l, p);
          ctx.restore();
        };
      }
      if (l.type === 'photo' && l.video) clips.push(l);
      put(l);
      if (l.type === 'photo' && !l.asset) this.drawPlus(l);
    }
    for (let i = 0; i < doc.frames; i++) if (this.blank(i)) this.drawInvite(i, FH);
    ctx.restore();
    (cropGhost as (() => void) | null)?.();

    // videa běží jen v tom, co je vidět, a jen když nad plátnem není otevřený panel
    sync(clips, !document.hidden && !document.querySelector('dialog[open]'), this.wake);
    for (const l of clips) if (l !== sel) this.drawBadge(l);

    this.drawFolds(o, end);
    if (!this.writing) this.drawPages();
    if (this.chrome && FH === 1920 && this.g?.kind !== 'page') {
      for (let i = 0; i < doc.frames; i++) {
        if ((i + 1) * FRAME_W < see.l || i * FRAME_W > see.r) continue;
        ctx.save();
        world();
        ctx.translate(i * FRAME_W, 0);
        drawChrome(ctx, this.chrome, i, doc.frames);
        ctx.restore();
      }
    }
    screen();
    if (this.focus !== null && this.focus < doc.frames && this.g?.kind !== 'page') {
      const fw = FRAME_W * v.z;
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(o.x + this.focus * fw + 1, o.y + 1, fw - 2, end.y - o.y - 2);
    }

    // vodicí čáry
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1;
    if (this.guides.x !== null) {
      const x = this.toScreen({ x: this.guides.x, y: 0 }).x;
      ctx.beginPath(); ctx.moveTo(x, o.y - 14); ctx.lineTo(x, end.y + 14); ctx.stroke();
    }
    if (this.guides.y !== null) {
      const y = this.toScreen({ x: 0, y: this.guides.y }).y;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.W, y); ctx.stroke();
    }
    if (sel && !this.bare && !this.writing && this.g?.kind !== 'swap' && this.g?.kind !== 'page') this.drawSelection(sel);
    if (this.g?.kind === 'swap') this.drawSwap(this.g);
    if (this.g?.kind === 'page' && this.g.to >= 0) this.drawPageDrag(this.g);
    clearTimeout(this.aheadTimer);
    if (!this.g && !this.anim && !this.writing) this.aheadTimer = window.setTimeout(this.ahead, 140);
  }

  /** V klidu připraví po jedné fotky těsně za krajem obrazovky, aby se při listování nečekalo. */
  private ahead = (): void => {
    if (this.g || this.anim || Math.abs(this.vel) > 0.02 || document.hidden) return;
    const see = this.visible(), mid = (see.l + see.r) / 2, reach = (see.r - see.l) / 2 + FRAME_W * 1.3, k = this.dpr * this.view.z;
    const next = this.ed.doc.layers.filter((l): l is PhotoLayer => l.type === 'photo' && Math.abs(l.x - mid) - l.w / 2 < reach).sort((a, b) => Math.abs(a.x - mid) - Math.abs(b.x - mid));
    if (next.some((l) => this.baker.warm(l, k))) this.aheadTimer = window.setTimeout(this.ahead, 30);
  };

  /** Plus v prázdném rámečku – jen v editoru, nikdy v exportu. */
  private drawPlus(l: PhotoLayer): void {
    const { ctx } = this, r = 17 / this.view.z;
    if (Math.min(l.w, l.h) < r * 2.4) return;
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.fillStyle = l.id ? '#FFFFFF' : ACCENT;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = DARK;
    ctx.lineWidth = r * 0.13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, 0); ctx.lineTo(r * 0.42, 0);
    ctx.moveTo(0, -r * 0.42); ctx.lineTo(0, r * 0.42);
    ctx.stroke();
    ctx.restore();
  }

  /** Značka s délkou, aby šlo video poznat od fotky; v exportu není. */
  private drawBadge(l: PhotoLayer): void {
    const { ctx } = this, z = this.view.z, v = l.video!;
    if (Math.min(l.w, l.h) * z < 64) return;
    const p = this.toScreen({ x: l.x - (l.rot ? 0 : l.w / 2), y: l.y + (l.rot ? 0 : l.h / 2) }), s = Math.round(v.out - v.in);
    const part = lightProgress(l.asset), label = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}${part === undefined ? '' : ` připravuji ${part}\u00a0%`}`;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = '700 12px "Svenk Grotesk", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(label).width + 25, x = p.x + 7, y = p.y - 27;
    ctx.fillStyle = dark(0.78);
    ctx.beginPath(); ctx.roundRect(x, y, w, 20, 4); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.moveTo(x + 7, y + 5.5); ctx.lineTo(x + 14.5, y + 10); ctx.lineTo(x + 7, y + 14.5); ctx.fill();
    ctx.fillText(label, x + 18, y + 10.5);
    ctx.restore();
  }

  /** Výzva na prázdném snímku; v exportu není. */
  private drawInvite(i: number, FH: number): void {
    const { ctx } = this, x = (i + 0.5) * FRAME_W, y = FH * 0.66, z = this.view.z; // níž, ať na to dosáhne palec
    this.drawPlus({ x, y, w: FRAME_W, h: FH } as PhotoLayer);
    if (z * FRAME_W < 150) return;
    ctx.font = `600 ${15 / z}px "Svenk Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = isDark(this.ed.doc.bg) ? '#FFFFFF' : DARK;
    ctx.fillText('Přidat fotky a videa', x, y + 42 / z);
  }

  /** Sklady mezi snímky: zářezy nad a pod listem a jemná čárka přes obsah. */
  private drawFolds(o: Pt, end: Pt): void {
    const { ctx } = this, n = this.ed.doc.frames, fw = (end.x - o.x) / n;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (let i = 0; i < n; i++) {
      const x = o.x + i * fw;
      if (x > this.W + 20 || x + fw < -20) continue;
      if (i === 0) continue;
      ctx.fillStyle = INK;
      for (const [y, d] of [[o.y - 3, -1], [end.y + 3, 1]] as const) {
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x - 5, y + d * 7); ctx.lineTo(x + 5, y + d * 7);
        ctx.fill();
      }
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = 'rgba(255,255,255,.8)';
      ctx.beginPath(); ctx.moveTo(x, o.y); ctx.lineTo(x, end.y); ctx.stroke();
      ctx.lineDashOffset = 4.5;
      ctx.strokeStyle = dark(0.6);
      ctx.beginPath(); ctx.moveTo(x, o.y); ctx.lineTo(x, end.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }
  }

  /** Záložky pod snímky a plus za posledním. */
  private drawPages(): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.ed.doc.frames; i++) {
      const t = this.tab(i);
      if (!t || t.x > this.W || t.x + t.w < 0) continue;
      const cy = t.y + t.h / 2, wide = t.w > 80;
      ctx.fillStyle = PAPER;
      ctx.beginPath(); ctx.roundRect(t.x, t.y, t.w, t.h, 6); ctx.fill();
      ctx.fillStyle = INK;
      ctx.font = '700 15px "Svenk Grotesk", sans-serif';
      ctx.fillText(String(i + 1), t.x + t.w / 2, cy + 1);
      if (!wide) continue;
      for (let k = 0; k < 3; k++) for (const dx of [0, 6]) {
        ctx.beginPath(); ctx.arc(t.x + 15 + dx, cy - 6 + k * 6, 1.6, 0, 7); ctx.fill();
      }
      for (const dx of [0, 6, 12]) { ctx.beginPath(); ctx.arc(t.x + t.w - 26 + dx, cy, 1.9, 0, 7); ctx.fill(); }
    }
    const c = this.plusAt();
    if (!c || c.x - 20 > this.W) return;
    ctx.fillStyle = PAPER;
    ctx.beginPath(); ctx.arc(c.x, c.y, 18, 0, 7); ctx.fill();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2.25;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(c.x - 7, c.y); ctx.lineTo(c.x + 7, c.y); ctx.moveTo(c.x, c.y - 7); ctx.lineTo(c.x, c.y + 7); ctx.stroke();
  }

  private outline(l: PhotoLayer, color: string, width: number): void {
    const { ctx } = this, z = this.view.z, c = this.toScreen(l);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(l.rot);
    maskPath(ctx, { mask: l.mask, w: l.w * z, h: l.h * z, r: (l.r ?? 0) * z }, -width / 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.restore();
  }

  /** Zvednutá fotka jde za prstem, cílové pole svítí. */
  private drawSwap(g: Extract<Gesture, { kind: 'swap' }>): void {
    const { ctx } = this, src = this.ed.doc.layers.find((l) => l.id === g.id), p = [...this.fingers.values()][0];
    if (src?.type !== 'photo' || !p) return;
    const c = this.toScreen(src), z = this.view.z;
    ctx.fillStyle = veil(0.72);
    ctx.fillRect(c.x - (src.w * z) / 2, c.y - (src.h * z) / 2, src.w * z, src.h * z);
    const over = this.ed.doc.layers.find((l) => l.id === g.over);
    if (over?.type === 'photo') this.outline(over, ACCENT, 4);
    const k = Math.min(1, 150 / (Math.max(src.w, src.h) * z)) * z;
    ctx.save();
    ctx.translate(p.x, p.y - 26);
    ctx.rotate(-0.04);
    ctx.shadowColor = 'rgba(0,0,0,.4)';
    ctx.shadowBlur = 18 * this.dpr;
    ctx.fillStyle = '#fff';
    ctx.fillRect((-src.w * k) / 2 - 3, (-src.h * k) / 2 - 3, src.w * k + 6, src.h * k + 6);
    ctx.shadowColor = 'transparent';
    ctx.scale(k, k);
    if (src.sh || !this.baker.draw(ctx, { ...src, x: 0, y: 0 }, false)) drawLayer(ctx, { ...src, x: 0, y: 0, op: undefined, sh: undefined }, layerPic(src));
    ctx.restore();
  }

  private drawPageDrag(g: Extract<Gesture, { kind: 'page' }>): void {
    const { ctx, dpr } = this, doc = this.ed.doc, fw = FRAME_W * this.view.z, H = frameH(doc.ratio), p = [...this.fingers.values()][0];
    if (!p) return;
    const o = this.toScreen({ x: 0, y: 0 }), h = H * this.view.z;
    ctx.fillStyle = veil(0.75);
    ctx.fillRect(o.x + g.from * fw, o.y, fw, h);
    if (g.to !== g.from) {
      const x = o.x + (g.to + (g.to > g.from ? 1 : 0)) * fw;
      ctx.fillStyle = ACCENT;
      ctx.beginPath(); ctx.roundRect(x - 3, o.y - 10, 6, h + 20, 3); ctx.fill();
    }
    const w = fw * 0.92, th = (w * H) / FRAME_W, x = p.x - w / 2, y = Math.max(6, p.y - th - 18);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 20 * dpr;
    ctx.fillStyle = doc.bg;
    ctx.fillRect(x, y, w, th);
    ctx.shadowColor = 'transparent';
    ctx.beginPath(); ctx.rect(x, y, w, th); ctx.clip();
    const k = w / FRAME_W;
    // stejné kreslení jako všude jinde, jen posunuté pod prst
    ctx.translate(x - g.from * w, y);
    ctx.scale(k, k);
    for (const l of doc.layers) {
      const b = layerBounds(l);
      if (b.r <= g.from * FRAME_W || b.l >= (g.from + 1) * FRAME_W) continue;
      if (l.type !== 'photo' || !this.baker.draw(ctx, l, false)) drawLayer(ctx, l, l.type === 'photo' && l.asset ? layerPic(l) : null);
    }
    ctx.restore();
  }

  private drawSelection(l: Layer): void {
    const { ctx } = this, z = this.view.z, s = sizeOf(l), c = this.toScreen(l);
    const w = s.w * z, h = s.h * z, crop = this.ed.crop;
    if (l.type === 'photo') {
      this.outline(l, 'rgba(255,255,255,.95)', 5);
      this.outline(l, crop ? INK : ACCENT, 2.5);
    } else {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(l.rot);
      for (const [color, width] of [[dark(0.55), 4], [ACCENT, 2]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.strokeRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8);
      }
      ctx.restore();
    }
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(l.rot);
    if (crop) {
      ctx.strokeStyle = 'rgba(255,255,255,.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const t of [-1 / 6, 1 / 6]) {
        ctx.moveTo(w * t, -h / 2); ctx.lineTo(w * t, h / 2);
        ctx.moveTo(-w / 2, h * t); ctx.lineTo(w / 2, h * t);
      }
      ctx.stroke();
    }
    if (this.guides.rot && this.g) {
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-w / 2 - 24, 0); ctx.lineTo(w / 2 + 24, 0); ctx.stroke();
    }
    ctx.restore();

    for (const k of this.handles(l)) {
      ctx.save();
      ctx.translate(k.p.x, k.p.y);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = k.kind === 'divider' && this.even && this.g?.kind === 'divider' && this.g.h.div.i === k.div.i ? INK : ACCENT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (k.kind === 'side' || k.kind === 'divider') {
        const tall = k.kind === 'side' ? k.side === 'l' || k.side === 'r' : k.div.d === 'c';
        ctx.rotate(k.kind === 'side' ? l.rot : 0);
        ctx.roundRect(tall ? -5 : -15, tall ? -15 : -5, tall ? 10 : 30, tall ? 30 : 10, 5);
      } else ctx.arc(0, 0, k.kind === 'turn' ? 13 : 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (k.kind === 'turn') {
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, 0, 5.5, -0.5, Math.PI * 1.35); ctx.stroke();
        ctx.fillStyle = ACCENT;
        ctx.beginPath(); ctx.moveTo(8.6, -4.6); ctx.lineTo(1.8, -3.4); ctx.lineTo(6.3, 1.4); ctx.fill();
      }
      ctx.restore();
    }
  }
}
