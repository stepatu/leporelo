import { preview } from './assets';
import type { EditorState } from './editor-state';
import { dist, hits, mid, normAngle, pinch, rotate, snapAngle, snapMove, type Pt } from './geometry';
import { clamp, clampCrop, frameH, FRAME_W, scaleLayer, stripW, type Layer, type PhotoLayer } from './model';
import { contentRect, drawLayer, layerBounds, maskPath, sizeOf } from './render';

const TAP_SLOP = 7;
const MIN_HIT = 44;
const SNAP = 7;
const EDGE = 34;
const HANDLE = 11;
const ACCENT = '#D93A22';
const INK = '#0F3B45';

type Gesture =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'zoom'; a: Pt; b: Pt; view: { x: number; y: number; z: number } }
  | { kind: 'move'; from: Pt; layer: Layer }
  | { kind: 'transform'; a: Pt; b: Pt; layer: Layer }
  | { kind: 'handle'; from: Pt; layer: Layer }
  | { kind: 'crop'; a: Pt; b: Pt | null; layer: PhotoLayer };

export interface StageEvents {
  /** klepnutí na vrstvu nebo mimo (null); `again` = vrstva už byla vybraná */
  onTap: (l: Layer | null, again: boolean) => void;
  onView: () => void;
}

/**
 * Plátno editoru. Pravidlo pro prsty: jedním prstem se listuje, dokud není
 * vybraná vrstva; vybranou vrstvu jeden prst posouvá a dva prsty zvětšují a otáčejí.
 */
export class Stage {
  view = { x: FRAME_W / 2, y: 0, z: 0.3 };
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

  constructor(private canvas: HTMLCanvasElement, private ed: EditorState, private ev: StageEvents) {
    this.ctx = canvas.getContext('2d')!;
    this.view.y = frameH(ed.doc.ratio) / 2;
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('click', this.onClick);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.stopSub = ed.on(() => { this.clampView(); this.redraw(); });
    this.resize(false);
  }

  destroy(): void {
    this.ro.disconnect();
    this.stopSub();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.tapTimer);
    this.canvas.width = 0;
  }

  redraw(): void {
    this.dirty = true;
    this.raf ||= requestAnimationFrame(this.tick);
  }

  // ---------- pohled ----------

  private get fit(): number {
    return Math.min((this.H - 64) / frameH(this.ed.doc.ratio), (this.W * 0.9) / FRAME_W);
  }

  private resize(notify = true): void {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const keep = this.fitted && Math.abs(this.view.z - this.fit) > 1e-4 ? this.view.z : null;
    this.W = r.width;
    this.H = r.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.view.z = keep ?? this.fit;
    this.fitted = true;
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
    const v = this.view, T = stripW(this.ed.doc), FH = frameH(this.ed.doc.ratio);
    const minZ = Math.min(this.fit, (this.W * 0.94) / T);
    v.z = clamp(v.z, minZ, Math.max(3, this.fit));
    const halfW = this.W / 2 / v.z;
    const inset = Math.min(T / 2, Math.max(FRAME_W / 2, halfW - 28 / v.z));
    v.x = clamp(v.x, inset, T - inset);
    const slack = FH / 2 - (this.H / 2 - 32) / v.z;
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
    if (!smooth) { this.view.x = x; this.clampView(); this.redraw(); this.ev.onView(); return; }
    const from = this.view.x, t0 = performance.now();
    const step = (t: number) => {
      if (this.g) return;
      const p = clamp((t - t0) / 260, 0, 1), e = 1 - (1 - p) ** 3;
      this.view.x = from + (x - from) * e;
      this.clampView();
      this.redraw();
      this.ev.onView();
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private toWorld(p: Pt, v = this.view): Pt {
    return { x: (p.x - this.W / 2) / v.z + v.x, y: (p.y - this.H / 2) / v.z + v.y };
  }
  private toScreen(p: Pt): Pt {
    return { x: (p.x - this.view.x) * this.view.z + this.W / 2, y: (p.y - this.view.y) * this.view.z + this.H / 2 };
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
      if (hits(w, l, s.w, s.h, min)) return l;
    }
    return null;
  }

  private handlePos(l: Layer): Pt {
    const s = sizeOf(l), v = rotate({ x: s.w / 2, y: s.h / 2 }, l.rot);
    const c = this.toScreen({ x: l.x + v.x, y: l.y + v.y });
    // úchyt drž na obrazovce, i když roh velké vrstvy leží mimo
    return { x: clamp(c.x, 20, this.W - 20), y: clamp(c.y, 20, this.H - 20) };
  }

  // ---------- prsty ----------

  private onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.fingers.size >= 2) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    const p = this.local(e);
    this.fingers.set(e.pointerId, p);
    this.vel = 0;
    this.tap = null;
    clearTimeout(this.tapTimer);
    if (this.fingers.size === 1) this.down = { at: p, moved: false, multi: false };
    else if (this.down) this.down.multi = true;
    this.begin();
  };

  /** Začátek gesta; volá se znovu při každé změně počtu prstů. */
  private begin(): void {
    const pts = [...this.fingers.values()];
    const l = this.ed.layer;
    this.guides = { x: null, y: null, rot: false };
    if (!pts.length) { this.g = null; return; }
    const [a, b] = pts;
    const wa = this.toWorld(a);

    if (l && this.ed.crop && l.type === 'photo') {
      this.g = { kind: 'crop', a: wa, b: b ? this.toWorld(b) : null, layer: l };
    } else if (b) {
      this.g = l
        ? { kind: 'transform', a: wa, b: this.toWorld(b), layer: l }
        : { kind: 'zoom', a, b, view: { ...this.view } };
    } else if (l) {
      const s = sizeOf(l), min = MIN_HIT / this.view.z;
      if (dist(a, this.handlePos(l)) < 24) this.g = { kind: 'handle', from: wa, layer: l };
      else if (hits(wa, l, s.w, s.h, min)) this.g = { kind: 'move', from: wa, layer: l };
      else this.g = { kind: 'pan', x: a.x, y: a.y };
    } else this.g = { kind: 'pan', x: a.x, y: a.y };
  }

  private onMove = (e: PointerEvent): void => {
    if (!this.fingers.has(e.pointerId)) return;
    const p = this.local(e);
    this.fingers.set(e.pointerId, p);
    if (this.down && !this.down.moved) {
      const { at, multi } = this.down, d = dist(p, at);
      if (!multi && d < TAP_SLOP) return;
      this.down.moved = true;
      if (!multi) {
        // tah začíná na hranici klepnutí: vrstva neposkočí a za prstem zaostane jen o ni
        const t = TAP_SLOP / d;
        this.fingers.set(e.pointerId, { x: at.x + (p.x - at.x) * t, y: at.y + (p.y - at.y) * t });
      }
      this.begin();
      this.fingers.set(e.pointerId, p);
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
      this.view.y = anchor.y - (m1.y - this.H / 2) / this.view.z;
      this.clampView();
      this.ev.onView();
    } else if (g.kind === 'move') {
      this.applyMove(g, a);
    } else if (g.kind === 'transform' && b) {
      const r = pinch(g.layer, g.a, g.b, this.toWorld(a), this.toWorld(b), { rotate: true });
      this.guides = { x: null, y: null, rot: r.snapped };
      this.ed.patch(g.layer.id, () => ({ ...scaleLayer(g.layer, r.k), x: r.x, y: r.y, rot: r.rot }));
    } else if (g.kind === 'handle') {
      const w = this.toWorld(a), c = g.layer;
      const k = dist(w, c) / Math.max(1, dist(g.from, c));
      const turn = normAngle(Math.atan2(w.y - c.y, w.x - c.x) - Math.atan2(g.from.y - c.y, g.from.x - c.x));
      const s = snapAngle(c.rot + turn);
      this.guides = { x: null, y: null, rot: s.snapped };
      this.ed.patch(c.id, () => ({ ...scaleLayer(c, k), rot: s.rot }));
    } else if (g.kind === 'crop') this.applyCrop(g, a, b);
    this.redraw();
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
    const inBox = (p: Pt): Pt => rotate({ x: p.x - l.x, y: p.y - l.y }, -l.rot);
    const c0 = { x: l.cx * l.w, y: l.cy * l.h, rot: 0 };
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
    this.ed.patch(l.id, () => clampCrop({ ...l, cx: x / l.w, cy: y / l.h, cz: l.cz * k }));
  }

  private onUp = (e: PointerEvent): void => {
    if (!this.fingers.delete(e.pointerId)) return;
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
    this.ed.commit();
    this.redraw();
  };

  /** Klepnutí řešíme až v `click`: jen odtud iOS dovolí otevřít galerii a klávesnici. */
  private onClick = (): void => {
    clearTimeout(this.tapTimer);
    const p = this.tap;
    this.tap = null;
    if (!p) return;
    const hit = this.hitLayer(p);
    this.ev.onTap(hit, hit !== null && hit.id === this.ed.selected);
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const p = this.local(e), w = this.toWorld(p);
      this.view.z *= Math.exp(-e.deltaY * 0.004);
      this.clampView();
      this.view.x = w.x - (p.x - this.W / 2) / this.view.z;
      this.view.y = w.y - (p.y - this.H / 2) / this.view.z;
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
    if (this.g?.kind === 'move' && this.down?.moved) {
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
      ctx.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * (this.W / 2 - v.x * v.z), dpr * (this.H / 2 - v.y * v.z));
    const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pic = (l: Layer) => (l.type === 'photo' && l.asset ? preview(l.asset) : null);

    screen();
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    const o = this.toScreen({ x: 0, y: 0 }), end = this.toScreen({ x: T, y: FH });

    // stín listu a přesah vybrané vrstvy mimo plátno
    ctx.fillStyle = 'rgba(15,59,69,.16)';
    ctx.fillRect(o.x + 2, o.y + 5, end.x - o.x - 4, end.y - o.y);
    if (sel) {
      ctx.save();
      world();
      ctx.globalAlpha = 0.28;
      drawLayer(ctx, sel, pic(sel));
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
    const see = this.visible();
    for (const l of doc.layers) {
      const b = layerBounds(l);
      if (b.r < see.l || b.l > see.r) continue;
      if (ed.crop && l === sel && l.type === 'photo') {
        const p = pic(l);
        if (p) {
          const c = contentRect(l);
          ctx.save();
          ctx.translate(l.x, l.y);
          ctx.rotate(l.rot);
          ctx.globalAlpha = 0.35;
          ctx.drawImage(p, c.x, c.y, c.w, c.h);
          ctx.restore();
        }
      }
      drawLayer(ctx, l, pic(l));
      if (l.type === 'photo' && !l.asset) this.drawPlus(l);
    }
    ctx.restore();

    this.drawFolds(o, end);
    screen();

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
    if (sel) this.drawSelection(sel);
  }

  /** Plus v prázdném rámečku – jen v editoru, nikdy v exportu. */
  private drawPlus(l: PhotoLayer): void {
    const { ctx } = this, r = 17 / this.view.z;
    if (Math.min(l.w, l.h) < r * 2.4) return;
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = r * 0.13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, 0); ctx.lineTo(r * 0.42, 0);
    ctx.moveTo(0, -r * 0.42); ctx.lineTo(0, r * 0.42);
    ctx.stroke();
    ctx.restore();
  }

  /** Sklady mezi snímky: zářezy nad a pod listem, jemná čárka přes obsah a čísla. */
  private drawFolds(o: Pt, end: Pt): void {
    const { ctx } = this, n = this.ed.doc.frames, fw = (end.x - o.x) / n;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = '600 12px "Leporelo Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (let i = 0; i < n; i++) {
      const x = o.x + i * fw;
      if (x > this.W + 20 || x + fw < -20) continue;
      if (fw > 24) {
        ctx.fillStyle = 'rgba(15,59,69,.72)';
        ctx.fillText(String(i + 1), x + fw / 2, o.y - 9);
      }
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
      ctx.strokeStyle = 'rgba(15,59,69,.6)';
      ctx.beginPath(); ctx.moveTo(x, o.y); ctx.lineTo(x, end.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }
  }

  private drawSelection(l: Layer): void {
    const { ctx } = this, z = this.view.z, s = sizeOf(l), c = this.toScreen(l);
    const w = s.w * z, h = s.h * z, crop = this.ed.crop;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(l.rot);
    const box = () => {
      if (l.type === 'photo') maskPath(ctx, { mask: l.mask, w, h });
      else { ctx.beginPath(); ctx.rect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8); }
    };
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 4;
    box(); ctx.stroke();
    ctx.strokeStyle = crop ? INK : ACCENT;
    ctx.lineWidth = 2;
    box(); ctx.stroke();
    if (crop) {
      ctx.save();
      box(); ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const t of [-1 / 6, 1 / 6]) {
        ctx.moveTo(w * t, -h / 2); ctx.lineTo(w * t, h / 2);
        ctx.moveTo(-w / 2, h * t); ctx.lineTo(w / 2, h * t);
      }
      ctx.stroke();
      ctx.restore();
    }
    if (this.guides.rot && this.g) {
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-w / 2 - 24, 0); ctx.lineTo(w / 2 + 24, 0); ctx.stroke();
    }
    ctx.restore();
    if (!crop) {
      const p = this.handlePos(l);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(p.x, p.y, HANDLE, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = 1.75;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, -0.4, Math.PI * 1.35); ctx.stroke();
    }
  }
}
