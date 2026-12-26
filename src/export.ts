import { applyAdjust, needsPixels } from './adjust';
import { freeCanvas, FullLoader, makeCanvas, toBlob } from './assets';
import { loadFonts } from './fonts';
import { frameH, FRAME_W, slug, type Doc, type PhotoLayer } from './model';
import { drawContent, drawLayer, frameLayers, layerBounds } from './render';

export const JPEG_QUALITY = 0.92;

/**
 * Každý snímek se kreslí zvlášť na jedno opakovaně použité plátno 1080×1350
 * (nebo 1080×1080). Posun je vždy celé číslo pixelů, takže obsah na hraně
 * dvou snímků přesně naváže.
 */
export async function renderFrame(doc: Doc, i: number, ctx: CanvasRenderingContext2D, photos: FullLoader): Promise<void> {
  const H = frameH(doc.ratio);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = doc.bg;
  ctx.fillRect(0, 0, FRAME_W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const l of frameLayers(doc, i)) {
    const pic = l.type === 'photo' && l.asset ? await photos.get(l.asset) : null;
    if (l.type === 'photo' && !pic) continue;
    const flat = l.type === 'photo' && pic && needsPixels(l.adj) ? tune(l, pic, i, H) : undefined;
    ctx.setTransform(1, 0, 0, 1, -i * FRAME_W, 0);
    drawLayer(ctx, l, pic, false, flat);
  }
}

let work: CanvasRenderingContext2D | null = null;

/**
 * Upravená fotka jen v ploše jednoho snímku. Přepočet se tak vejde do paměti
 * i u velkých fotek a na hranách dvou snímků vyjde stejně.
 */
function tune(l: PhotoLayer, pic: CanvasImageSource, i: number, H: number): HTMLCanvasElement {
  work ??= makeCanvas(FRAME_W, H)[1];
  const c = work.canvas;
  if (c.width !== FRAME_W || c.height !== H) { c.width = FRAME_W; c.height = H; }
  work.setTransform(1, 0, 0, 1, 0, 0);
  work.clearRect(0, 0, FRAME_W, H);
  work.imageSmoothingQuality = 'high';
  work.translate(l.x - i * FRAME_W, l.y);
  work.rotate(l.rot);
  drawContent(work, l, pic);
  const b = layerBounds(l);
  const x = Math.max(0, Math.floor(b.l - i * FRAME_W) - 1), y = Math.max(0, Math.floor(b.t) - 1);
  const w = Math.min(FRAME_W, Math.ceil(b.r - i * FRAME_W) + 1) - x, h = Math.min(H, Math.ceil(b.b) + 1) - y;
  if (w > 0 && h > 0) {
    const d = work.getImageData(x, y, w, h);
    applyAdjust(d.data, d.data, l.adj!);
    work.putImageData(d, x, y);
  }
  return c;
}

export async function renderFrames(
  doc: Doc, name: string, onProgress: (done: number) => void, signal: AbortSignal,
): Promise<File[]> {
  await loadFonts();
  const [canvas, ctx] = makeCanvas(FRAME_W, frameH(doc.ratio));
  const photos = new FullLoader();
  const files: File[] = [];
  try {
    for (let i = 0; i < doc.frames; i++) {
      signal.throwIfAborted();
      await renderFrame(doc, i, ctx, photos);
      const blob = await toBlob(canvas, 'image/jpeg', JPEG_QUALITY);
      files.push(new File([blob], `${slug(name)}-${String(i + 1).padStart(2, '0')}.jpg`, {
        type: 'image/jpeg', lastModified: Date.now() + i * 1000,
      }));
      onProgress(i + 1);
    }
  } finally {
    photos.close();
    freeCanvas(canvas);
    if (work) { freeCanvas(work.canvas); work = null; }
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
