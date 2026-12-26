/**
 * Jediné místo, které kreslí obsah. Editor, minimapa, náhled i export
 * volají tytéž funkce, takže výsledek vypadá všude stejně.
 */
import { boundsOf, type Box } from './geometry';
import { cssFont, fontDef } from './fonts';
import { layoutText } from './text';
import { frameH, FRAME_W, type Doc, type Layer, type PhotoLayer, type ShapeLayer, type TextLayer } from './model';

export type Pic = CanvasImageSource | null;
export type GetPic = (asset: string) => Pic;
type Ctx = CanvasRenderingContext2D;

export function sizeOf(l: Layer): { w: number; h: number } {
  if (l.type !== 'text') return { w: l.w, h: l.h };
  const t = layoutText(l);
  return { w: t.w * l.size, h: t.h * l.size };
}

/** Viditelné ohraničení včetně bílého okraje a kolíčku. */
export function layerBounds(l: Layer): Box {
  const { w, h } = sizeOf(l);
  const m = l.type === 'photo' ? l.w * ((l.mat ?? 0) + (l.peg ? 0.14 : 0)) : l.type === 'shape' && l.stroke ? l.stroke : 0;
  return boundsOf(l, w + 2 * m, h + 2 * m);
}

export function maskPath(ctx: Ctx, l: Pick<PhotoLayer, 'mask' | 'w' | 'h'>): void {
  const { w, h } = l;
  ctx.beginPath();
  if (l.mask === 'circle') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (l.mask === 'arch') {
    const r = Math.min(w / 2, h);
    ctx.moveTo(-w / 2, h / 2);
    ctx.lineTo(-w / 2, -h / 2 + r);
    ctx.ellipse(0, -h / 2 + r, w / 2, r, 0, Math.PI, 0);
    ctx.lineTo(w / 2, h / 2);
    ctx.closePath();
  } else ctx.rect(-w / 2, -h / 2, w, h);
}

/** Umístění celé fotky vůči středu rámečku. */
export function contentRect(l: PhotoLayer): { x: number; y: number; w: number; h: number } {
  const s = Math.max(l.w / l.iw, l.h / l.ih) * l.cz;
  const w = l.iw * s, h = l.ih * s;
  return { x: l.cx * l.w - w / 2, y: l.cy * l.h - h / 2, w, h };
}

function drawPhoto(ctx: Ctx, l: PhotoLayer, pic: Pic, slots: boolean): void {
  const empty = l.asset === null;
  if (empty && !slots) return;
  const { w, h } = l;
  if (l.mat) {
    const m = l.mat * w;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-w / 2 - m, -h / 2 - m, w + 2 * m, h + 2 * m);
  }
  if (empty || !pic) {
    maskPath(ctx, l);
    ctx.fillStyle = l.tint ?? '#9FB4B5';
    ctx.fill();
    if (empty) drawSlotPicture(ctx, l);
  } else {
    const c = contentRect(l);
    const exact = l.mask === 'rect' && l.cz === 1 && Math.abs(c.w - w) < 0.5 && Math.abs(c.h - h) < 0.5;
    if (!exact) { ctx.save(); maskPath(ctx, l); ctx.clip(); }
    ctx.drawImage(pic, c.x, c.y, c.w, c.h);
    if (!exact) ctx.restore();
  }
  if (l.peg) {
    const pw = w * 0.055, ph = w * 0.19, top = -h / 2 - (l.mat ?? 0) * w;
    ctx.fillStyle = l.peg;
    ctx.beginPath();
    ctx.roundRect(-pw / 2, top - ph * 0.62, pw, ph, pw * 0.3);
    ctx.fill();
  }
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
  ctx.fillStyle = 'rgba(15,59,69,.16)';
  ctx.beginPath();
  ctx.moveTo(-w / 2, h * 0.36);
  ctx.quadraticCurveTo(0, h * 0.16, w / 2, h * 0.38);
  ctx.lineTo(w / 2, h / 2);
  ctx.lineTo(-w / 2, h / 2);
  ctx.fill();
  ctx.restore();
}

function drawText(ctx: Ctx, l: TextLayer): void {
  const t = layoutText(l);
  ctx.font = cssFont(fontDef(l.font), l.size);
  ctx.fillStyle = l.color;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const W = t.w * l.size, top = (-t.h * l.size) / 2;
  t.lines.forEach((line, i) => {
    const lw = line.w * l.size;
    const x = l.align === 'left' ? -W / 2 : l.align === 'right' ? W / 2 - lw : -lw / 2;
    ctx.fillText(line.t, x, top + (i + 0.5) * t.lh * l.size + (t.cap * l.size) / 2);
  });
}

const paths = new Map<string, Path2D>();
function path2d(d: string): Path2D {
  let p = paths.get(d);
  if (!p) {
    if (paths.size > 60) paths.clear();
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

export function drawLayer(ctx: Ctx, l: Layer, pic: Pic, slots = true): void {
  ctx.save();
  ctx.translate(l.x, l.y);
  if (l.rot) ctx.rotate(l.rot);
  if (l.type === 'photo') drawPhoto(ctx, l, pic, slots);
  else if (l.type === 'text') drawText(ctx, l);
  else drawShape(ctx, l);
  ctx.restore();
}

/**
 * Nakreslí výřez dokumentu začínající na `fromX` v měřítku `k`.
 * Plátno `ctx` má mít šířku `width * k` pixelů.
 */
export function drawSlice(
  ctx: Ctx, doc: Doc, getPic: GetPic, fromX: number, width: number, k: number, slots = true,
): void {
  const H = frameH(doc.ratio);
  ctx.save();
  ctx.setTransform(k, 0, 0, k, -fromX * k, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = doc.bg;
  ctx.fillRect(fromX, 0, width, H);
  const view = { l: fromX, r: fromX + width, t: 0, b: H };
  for (const l of doc.layers) {
    const b = layerBounds(l);
    if (b.l >= view.r || b.r <= view.l || b.t >= view.b || b.b <= view.t) continue;
    drawLayer(ctx, l, l.type === 'photo' && l.asset ? getPic(l.asset) : null, slots);
  }
  ctx.restore();
}

export const frameLayers = (doc: Doc, i: number): Layer[] =>
  doc.layers.filter((l) => {
    const b = layerBounds(l);
    return b.l < (i + 1) * FRAME_W && b.r > i * FRAME_W && b.t < frameH(doc.ratio) && b.b > 0;
  });
