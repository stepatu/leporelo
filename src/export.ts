import { freeCanvas, FullLoader, makeCanvas, toBlob } from './assets';
import { loadFonts } from './fonts';
import { frameH, FRAME_W, slug, type Doc } from './model';
import { drawLayer, frameLayers } from './render';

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
    ctx.setTransform(1, 0, 0, 1, -i * FRAME_W, 0);
    drawLayer(ctx, l, pic, false);
  }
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
