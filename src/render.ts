/**
 * Jediné místo, které kreslí obsah. Editor, minimapa, náhled i export
 * volají tytéž funkce, takže výsledek vypadá všude stejně.
 */
import { boundsOf, type Box } from './geometry';
import { drawnLook, isGrey } from './adjust';
import { drawEffects, random, seedOf } from './effects';
import { drawDate, drawFrame, edgeAround, lacePath, paneOf } from './frames';
import { cssFont, fontDef } from './fonts';
import { layoutText } from './text';
import { dark, TINTS } from './theme';
import { coverScale, fixed, frameH, FRAME_W, isDark, type Doc, type Layer, type PhotoLayer, type ShapeLayer, type TextLayer } from './model';

/** Obrázek videa se kreslí sám, protože zná své otočení. */
export interface Frame { draw(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void }
export type Pic = CanvasImageSource | Frame | null;
export type GetPic = (l: PhotoLayer) => Pic;
type Ctx = CanvasRenderingContext2D;

/** rozostření plného stínu v jednotkách plátna */
const SHADOW = 60;

/** odsazení podkladu textu v násobcích písma */
const PAD_X = 0.3, PAD_Y = 0.12;

export function sizeOf(l: Layer): { w: number; h: number } {
  if (l.type !== 'text') return { w: l.w, h: l.h };
  const t = layoutText(l), p = l.bg ? 1 : 0;
  return { w: (t.w + 2 * PAD_X * p) * l.size, h: (t.h + 2 * PAD_Y * p) * l.size };
}

/** Světlý stín se nepokládá pod písmo, ale svítí rovnoměrně kolem něj. */
const glows = (l: TextLayer): boolean => !!l.sh && !!l.shc && !isDark(l.shc);
const rgba = (hex: string, a: number): string => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join()},${a})`;

/** Viditelné ohraničení včetně stínu a tloušťky čáry. */
export function layerBounds(l: Layer): Box {
  const { w, h } = sizeOf(l);
  const m = l.type === 'photo' ? (l.sh ? SHADOW * 1.6 : l.frm ? 0.015 * Math.min(w, h) : 0) : l.type === 'shape' && l.stroke ? l.stroke : l.type === 'text' ? l.size * (glows(l) ? 0.75 : 0.3) : 0;
  return boundsOf(l, w + 2 * m, h + 2 * m);
}

type MaskBox = Pick<PhotoLayer, 'mask' | 'w' | 'h' | 'r'>;

/** `grow` rozšíří tvar na všechny strany (záporné číslo zmenší). */
export function maskPath(ctx: Ctx, l: MaskBox, grow = 0): void {
  const w = Math.max(0, l.w + 2 * grow), h = Math.max(0, l.h + 2 * grow);
  ctx.beginPath();
  if (l.mask === 'circle') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (l.mask === 'arch') {
    const r = Math.min(w / 2, h);
    ctx.moveTo(-w / 2, h / 2);
    ctx.lineTo(-w / 2, -h / 2 + r);
    ctx.ellipse(0, -h / 2 + r, w / 2, r, 0, Math.PI, 0);
    ctx.lineTo(w / 2, h / 2);
    ctx.closePath();
  } else if (l.r) ctx.roundRect(-w / 2, -h / 2, w, h, Math.max(0, Math.min(l.r + grow, w / 2, h / 2)));
  else ctx.rect(-w / 2, -h / 2, w, h);
}

/** Celá fotka vůči středu rámečku: posun, otočení a zrcadlení výřezu. */
export function drawContent(ctx: Ctx, l: PhotoLayer, pic: CanvasImageSource | Frame): void {
  const k = coverScale(l) * l.cz, w = l.iw * k, h = l.ih * k;
  const p = paneOf(l);
  ctx.save();
  ctx.translate(p.x + l.cx * p.w, p.y + l.cy * p.h);
  if (l.ct) ctx.rotate(l.ct);
  if (l.fx || l.fy) ctx.scale(l.fx ? -1 : 1, l.fy ? -1 : 1);
  if ('draw' in pic) pic.draw(ctx, -w / 2, -h / 2, w, h); else ctx.drawImage(pic, -w / 2, -h / 2, w, h);
  ctx.restore();
}

const scaleOf = (ctx: Ctx): number => { const m = ctx.getTransform(); return Math.hypot(m.a, m.b); };

/** Už hotová a upravená plocha v pixelech výstupu, z níž se jen vyřízne tvar (export). */
export interface Flat { pic: CanvasImageSource; x: number; y: number }

function drawPhoto(ctx: Ctx, l: PhotoLayer, pic: Pic, slots: boolean, flat?: Flat, phase = 0): void {
  const empty = l.asset === null;
  if (empty && !slots) return;
  // v rámečku je fotka vidět jen oknem; okraj, rohy a tvar ze Stylu platí pro celek i s rámečkem
  const k = scaleOf(ctx), p = l.frm ? paneOf(l) : null, outer = p ? { ...l, mask: 'rect' as const, r: undefined } : l, box = p ? { ...outer, w: p.w, h: p.h } : l, { w, h } = box;
  const ring = edgeAround(l), cut = !!p && (ring > 0 || !!l.r || l.mask !== 'rect');
  if (l.op !== undefined) ctx.globalAlpha *= l.op;
  if (l.sh && !empty) {
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${0.25 + 0.4 * l.sh})`;
    ctx.shadowBlur = SHADOW * (0.4 + 0.6 * l.sh) * k; // stín se nezvětšuje s transformací
    ctx.shadowOffsetY = SHADOW * 0.28 * l.sh * k;
    ctx.fillStyle = l.bw ? l.bc ?? '#FFFFFF' : p ? '#101010' : '#888888';
    const lace = p && !ring ? lacePath(ctx, l) : null;
    if (lace) {
      // otvory musí zůstat průhledné: plný tvar leží daleko mimo a sem dopadne jen jeho stín
      const m = ctx.getTransform(), far = 6000;
      ctx.shadowOffsetX += far * m.a;
      ctx.shadowOffsetY += far * m.b;
      ctx.translate(-far, 0);
      ctx.beginPath();
      lace(ctx);
      ctx.fill('evenodd');
    } else {
      maskPath(ctx, l, p && !ring ? -0.02 * Math.min(l.w, l.h) : -1);
      ctx.fill();
    }
    ctx.restore();
  }
  if (cut) {
    ctx.save();
    if (ring) { maskPath(ctx, l); ctx.fillStyle = l.bc ?? '#FFFFFF'; ctx.fill(); }
    maskPath(ctx, l, -ring);
    ctx.clip();
  }
  const inPane = (draw: () => void) => { ctx.save(); if (p) ctx.translate(p.x, p.y); draw(); ctx.restore(); };
  // v náhledu by mezi těsnými poli mřížky prosvítalo pozadí; v exportu jsou hrany na celých pixelech
  const bleed = fixed(l) && !l.r && !p && k !== 1 ? 0.6 / k : 0;
  if (empty || (!pic && !flat)) {
    inPane(() => {
      maskPath(ctx, box, bleed);
      ctx.fillStyle = l.tint ?? TINTS[0];
      ctx.fill();
      if (empty) drawSlotPicture(ctx, box);
    });
  } else {
    const exact = !flat && !p && l.mask === 'rect' && !l.r && !l.ct && l.cz === 1 && !bleed
      && Math.abs(w / h - l.iw / l.ih) * h < 0.5;
    ctx.save();
    if (!exact) {
      if (p) ctx.translate(p.x, p.y);
      maskPath(ctx, box, bleed);
      if (p) ctx.translate(-p.x, -p.y);
      ctx.clip();
    }
    if (flat) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(flat.pic, flat.x, flat.y); ctx.restore(); } else drawContent(ctx, l, pic!);
    const fx = drawnLook(l);
    if (fx) inPane(() => drawEffects(ctx, w, h, fx, l.asset ?? l.id, phase, isGrey(l)));
    ctx.restore();
  }
  if (p) drawFrame(ctx, l, random(seedOf(l.id)));
  else if (l.bw && !empty) {
    maskPath(ctx, l, -l.bw / 2);
    ctx.strokeStyle = l.bc ?? '#FFFFFF';
    ctx.lineWidth = l.bw;
    ctx.stroke();
  }
  if (cut) ctx.restore();
  if (l.date && !empty) drawDate(ctx, p ?? { x: 0, y: 0, w: l.w - 2 * (l.bw ?? 0), h: l.h - 2 * (l.bw ?? 0) }, l.date, l.dateAs, l.clock);
}

/** Kresbička krajiny v prázdném rámečku, ať je šablona čitelná i bez fotek. */
function drawSlotPicture(ctx: Ctx, l: PhotoLayer): void {
  const { w, h } = l;
  ctx.save();
  maskPath(ctx, l);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.34)';
  ctx.beginPath();
  ctx.arc(w * 0.2, -h * 0.12, Math.min(w, h) * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.2)';
  ctx.beginPath();
  ctx.moveTo(-w / 2, h * 0.24);
  ctx.quadraticCurveTo(-w * 0.2, -h * 0.06, w * 0.12, h * 0.26);
  ctx.quadraticCurveTo(w * 0.3, h * 0.1, w / 2, h * 0.2);
  ctx.lineTo(w / 2, h / 2);
  ctx.lineTo(-w / 2, h / 2);
  ctx.fill();
  ctx.fillStyle = dark(0.16);
  ctx.beginPath();
  ctx.moveTo(-w / 2, h * 0.36);
  ctx.quadraticCurveTo(0, h * 0.16, w / 2, h * 0.38);
  ctx.lineTo(w / 2, h / 2);
  ctx.lineTo(-w / 2, h / 2);
  ctx.fill();
  ctx.restore();
}

function drawText(ctx: Ctx, l: TextLayer): void {
  const t = layoutText(l), k = scaleOf(ctx), W = t.w * l.size, top = (-t.h * l.size) / 2;
  const at = (lw: number) => (l.align === 'left' ? -W / 2 : l.align === 'right' ? W / 2 - lw : -lw / 2);
  const shade = () => {
    const glow = glows(l), s = l.sh!;
    ctx.shadowColor = rgba(l.shc ?? '#000000', glow ? 0.5 + 0.5 * s : 0.2 + 0.6 * s);
    ctx.shadowBlur = l.size * (glow ? 0.12 + 0.45 * s : 0.05 + 0.3 * s) * k; // stín se nezvětšuje s transformací
    ctx.shadowOffsetY = glow ? 0 : l.size * 0.05 * s * k;
  };
  if (l.bg) {
    ctx.save();
    ctx.globalAlpha *= l.bg.op;
    ctx.fillStyle = l.bg.c;
    if (l.sh) shade();
    // všechny pásy v jedné cestě, aby se průhlednost v překryvu nesčítala
    ctx.beginPath();
    const px = PAD_X * l.size, py = PAD_Y * l.size, lh = t.lh * l.size;
    const plate = (x: number, y: number, w: number, h: number) => ctx.roundRect(x, y, w, h, (l.bg!.r * Math.min(w, h)) / 2);
    if (l.bg.kind === 'blok') plate(-W / 2 - px, top - py, W + 2 * px, t.h * l.size + 2 * py);
    else t.lines.forEach((line, i) => { if (line.t.trim()) plate(at(line.w * l.size) - px, top + i * lh - py, line.w * l.size + 2 * px, lh + 2 * py); });
    ctx.fill();
    ctx.restore();
  }
  ctx.font = cssFont(fontDef(l.font), l.size);
  ctx.fillStyle = l.color;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  if (l.sh && !l.bg) shade();
  // záře jedním tahem je na fotce slabá, proto dvakrát
  for (let pass = glows(l) && !l.bg ? 2 : 1; pass; pass--) t.lines.forEach((line, i) => {
    ctx.fillText(line.t, at(line.w * l.size), top + (i + 0.5) * t.lh * l.size + (t.cap * l.size) / 2);
  });
}

const paths = new Map<string, Path2D>();
function path2d(d: string): Path2D {
  let p = paths.get(d);
  if (!p) {
    if (paths.size > 200) paths.clear();
    paths.set(d, (p = new Path2D(d)));
  }
  return p;
}

function drawShape(ctx: Ctx, l: ShapeLayer): void {
  ctx.fillStyle = l.color;
  if (l.kind === 'rect') ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h);
  else if (l.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(0, 0, l.w / 2, l.h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (l.d && l.vw && l.vh) {
    ctx.translate(-l.w / 2, -l.h / 2);
    ctx.scale(l.w / l.vw, l.h / l.vh);
    if (l.stroke) {
      ctx.strokeStyle = l.color;
      ctx.lineWidth = l.stroke;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(path2d(l.d));
    } else ctx.fill(path2d(l.d));
  }
}

/** `phase` posouvá zrno mezi obrázky videa. */
export function drawLayer(ctx: Ctx, l: Layer, pic: Pic, slots = true, flat?: Flat, phase = 0): void {
  ctx.save();
  ctx.translate(l.x, l.y);
  if (l.rot) ctx.rotate(l.rot);
  if (l.type === 'photo') drawPhoto(ctx, l, pic, slots, flat, phase);
  else if (l.type === 'text') drawText(ctx, l);
  else drawShape(ctx, l);
  ctx.restore();
}

/**
 * Nakreslí výřez dokumentu začínající na `fromX` v měřítku `k`.
 * Plátno `ctx` má mít šířku `width * k` pixelů.
 */
export function drawSlice(
  ctx: Ctx, doc: Doc, getPic: GetPic, fromX: number, width: number, k: number, slots = true, phase?: (l: PhotoLayer) => number, over = false,
  /** nakreslí fotku z hotového obrázku, když ho má */ ready?: (ctx: Ctx, l: PhotoLayer) => boolean,
): void {
  const H = frameH(doc.ratio);
  ctx.save();
  ctx.setTransform(k, 0, 0, k, -fromX * k, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (!over) {
    ctx.fillStyle = doc.bg;
    ctx.fillRect(fromX, 0, width, H);
  }
  const view = { l: fromX, r: fromX + width, t: 0, b: H };
  for (const l of doc.layers) {
    const b = layerBounds(l);
    if (b.l >= view.r || b.r <= view.l || b.t >= view.b || b.b <= view.t) continue;
    if (l.type === 'photo' && ready?.(ctx, l)) continue;
    drawLayer(ctx, l, l.type === 'photo' && l.asset ? getPic(l) : null, slots, undefined, l.type === 'photo' && phase ? phase(l) : 0);
  }
  ctx.restore();
}

export const frameLayers = (doc: Doc, i: number): Layer[] =>
  doc.layers.filter((l) => {
    const b = layerBounds(l);
    return b.l < (i + 1) * FRAME_W && b.r > i * FRAME_W && b.t < frameH(doc.ratio) && b.b > 0;
  });
