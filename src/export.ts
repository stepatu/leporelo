import { applyLook, needsPixels } from './adjust';
import { blank, develop, type Dev } from './develop';
import { freeCanvas, FullLoader, makeCanvas, toBlob } from './assets';
import { loadFonts } from './fonts';
import { frameH, FRAME_W, slug, type Doc, type Layer, type PhotoLayer } from './model';
import { drawContent, drawLayer, frameLayers, layerBounds, type Flat } from './render';

export const JPEG_QUALITY = 0.92;

/** Nabídka rozlišení podle šířky snímku. */
export const SIZES = [
  { w: 720, name: 'Menší', use: 'rychlé poslání, malé soubory' },
  { w: 1080, name: 'Instagram', use: 'přesně to, co Instagram zobrazí' },
  { w: 2160, name: 'Maximální', use: 'tisk a velké obrazovky' },
] as const;

/** Rozměry výstupu v pixelech. Výška je sudá, jinak ji video nevezme. */
export interface Out { k: number; w: number; h: number }
export const outSize = (doc: Doc, width: number): Out => {
  const k = width / FRAME_W;
  return { k, w: width, h: 2 * Math.floor((frameH(doc.ratio) * k + 0.01) / 2) };
};

/**
 * Pomocná plátna, pro každou vrstvu jedno. Sdílet jediné nejde: WebKit kreslení odkládá
 * a do snímku by se dostal až pozdější obsah. Uvolní se teprve, když je snímek hotový.
 */
export class Pool {
  private all = new Map<string, Dev>();
  get(id: string): Dev | undefined { return this.all.get(id); }
  put(id: string, d: Dev): Dev { this.all.set(id, d); return d; }
  clear(): void { for (const d of this.all.values()) freeCanvas(d.canvas); this.all.clear(); }
}

/** Jedna vrstva v plném rozlišení na plátno snímku `i`. */
export async function paintLayer(ctx: CanvasRenderingContext2D, l: Layer, i: number, o: Out, photos: FullLoader, pool: Pool): Promise<void> {
  const pic = l.type === 'photo' && l.asset ? await photos.get(l.asset) : null;
  if (l.type === 'photo' && !pic) return;
  paint(ctx, l, pic, i, o, pool);
}

/** Nakreslí vrstvu s rozmazáním a barvami v rozlišení exportu; `phase` hýbe zrnem videa. */
export function paint(ctx: CanvasRenderingContext2D, l: Layer, pic: CanvasImageSource | null, i: number, o: Out, pool: Pool, phase = 0): void {
  let flat: Flat | undefined;
  if (l.type === 'photo' && pic) {
    if (l.adj?.blur) pic = pool.put(l.id, develop(pic, l.iw, l.ih, l, pool.get(l.id))).canvas;
    else if (needsPixels(l)) flat = tune(l, pic, i, o, pool);
  }
  ctx.setTransform(o.k, 0, 0, o.k, -i * o.w, 0);
  drawLayer(ctx, l, pic, false, flat, phase);
}

/**
 * Každý snímek se kreslí zvlášť na jedno opakovaně použité plátno.
 * Posun je vždy celé číslo pixelů, takže obsah na hraně dvou snímků přesně naváže.
 */
export async function renderFrame(doc: Doc, i: number, ctx: CanvasRenderingContext2D, photos: FullLoader, o: Out = outSize(doc, FRAME_W), pool = new Pool()): Promise<void> {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = doc.bg;
  ctx.fillRect(0, 0, o.w, o.h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const l of frameLayers(doc, i)) await paintLayer(ctx, l, i, o, photos, pool);
}

/**
 * Barevně upravená fotka jen v ploše, kterou na snímku zabírá. Přepočet se tak vejde
 * do paměti i u velkých fotek a na hranách dvou snímků vyjde stejně.
 */
function tune(l: PhotoLayer, pic: CanvasImageSource, i: number, o: Out, pool: Pool): Flat | undefined {
  const b = layerBounds(l);
  const x = Math.max(0, Math.floor(b.l * o.k - i * o.w) - 1), y = Math.max(0, Math.floor(b.t * o.k) - 1);
  const w = Math.min(o.w, Math.ceil(b.r * o.k - i * o.w) + 1) - x, h = Math.min(o.h, Math.ceil(b.b * o.k) + 1) - y;
  if (w <= 0 || h <= 0) return undefined;
  const { canvas, ctx } = pool.get(l.id) ?? pool.put(l.id, blank());
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(o.k, 0, 0, o.k, -i * o.w - x, -y);
  ctx.translate(l.x, l.y);
  ctx.rotate(l.rot);
  drawContent(ctx, l, pic);
  const d = ctx.getImageData(0, 0, w, h);
  applyLook(d.data, d.data, l);
  ctx.putImageData(d, 0, 0);
  return { pic: canvas, x, y };
}

export const hasVideo = (doc: Doc, i: number): boolean => frameLayers(doc, i).some((l) => l.type === 'photo' && !!l.video && !!l.asset);

/** Průběh: kolikátý snímek se právě dělá a jaká jeho část je hotová (0–1). */
export type Progress = (frame: number, part: number, video: boolean) => void;

export async function renderFrames(doc: Doc, name: string, width: number, onProgress: Progress, signal: AbortSignal): Promise<File[]> {
  await loadFonts();
  // s videem trvá export déle, displej nesmí mezitím zhasnout
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  const photos = new FullLoader(), files: File[] = [], base = slug(name), o = outSize(doc, width), pool = new Pool();
  let still: ReturnType<typeof makeCanvas> | null = null;
  try {
    for (let i = 0; i < doc.frames; i++) {
      signal.throwIfAborted();
      const video = hasVideo(doc, i), n = `${base}-${String(i + 1).padStart(2, '0')}`, lastModified = Date.now() + i * 1000;
      onProgress(i, 0, video);
      if (video) {
        const { renderClip } = await import('./video');
        const blob = await renderClip(doc, i, o, photos, (part) => onProgress(i, part, true), signal);
        files.push(new File([blob], `${n}.mp4`, { type: 'video/mp4', lastModified }));
      } else {
        still ??= makeCanvas(o.w, o.h);
        await renderFrame(doc, i, still[1], photos, o, pool);
        const blob = await toBlob(still[0], 'image/jpeg', JPEG_QUALITY);
        pool.clear();
        files.push(new File([blob], `${n}.jpg`, { type: 'image/jpeg', lastModified }));
      }
      onProgress(i, 1, video);
    }
  } finally {
    photos.close();
    if (still) freeCanvas(still[0]);
    pool.clear();
    void awake?.release().catch(() => undefined);
  }
  return files;
}

export function canShare(files: File[]): boolean {
  try { return !!navigator.share && !!navigator.canShare?.({ files }); } catch { return false; }
}

/** Musí se volat přímo z klepnutí. Vrací false, když ho uživatel zavře. */
export async function shareFiles(files: File[]): Promise<boolean> {
  try {
    // jen soubory: s titulkem by iOS místo „Uložit obrázky“ nabídl i text
    await navigator.share({ files });
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return false;
    throw e;
  }
}

export async function downloadFiles(files: File[]): Promise<void> {
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    await new Promise((r) => setTimeout(r, 350));
  }
}
