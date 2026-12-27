import { applyLook, needsPixels } from './adjust';
import { blank, develop, type Dev } from './develop';
import { freeCanvas, FullLoader, makeCanvas, Notice, PhotoError, toBlob } from './assets';
import { loadFonts } from './fonts';
import { frameH, FRAME_W, MAX_CLIP, slug, type Cut, type Doc, type Layer, type PhotoLayer } from './model';
import { fontsOf } from './ops';
import { drawContent, drawLayer, frameLayers, layerBounds, type Flat, type Pic } from './render';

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
export function paint(ctx: CanvasRenderingContext2D, l: Layer, pic: Pic, i: number, o: Out, pool: Pool, phase = 0): void {
  let flat: Flat | undefined;
  // obrázky videa přicházejí už s hotovými barvami
  if (l.type === 'photo' && pic && !phase && !('draw' in pic)) {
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

/** Jak dlouho je v Reelu vidět každý snímek: videa mají svou délku, ostatní zvolenou. */
export const reelLengths = (doc: Doc, sec: number): number[] => Array.from({ length: doc.frames }, (_, i) => {
  const v = frameLayers(doc, i).flatMap((l) => (l.type === 'photo' && l.video && l.asset ? [l.video.out - l.video.in] : []));
  return v.length ? Math.min(MAX_CLIP, Math.max(...v)) : sec;
});
/** Délka přechodu; o ni se sousední snímky překrývají. */
const CUT: Record<Cut, number> = { svenk: 0.55, prolnuti: 0.5, strih: 0 };
/** Začátky snímků na časové ose a celková délka. */
export function timeline(lengths: number[], cut: Cut): { starts: number[]; total: number; over: number } {
  const over = Math.min(CUT[cut], ...lengths.map((l) => l / 3)), starts: number[] = [];
  let t = 0;
  lengths.forEach((l, i) => { starts.push(t); t += l - (i < lengths.length - 1 ? over : 0); });
  return { starts, total: t, over };
}

/**
 * Když se skládání videa nepovede (nejčastěji telefonu dojde paměť), zkusí se to znovu úsporněji:
 * videa se nejdřív jedno po druhém zmenší a pak se skládá z malých souborů.
 */
const WEAK = 'svenk-uspora', BUSY = 'svenk-export-bezi';
const note = (k: string, on: boolean): void => { try { if (on) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch { /* jen pohodlí */ } };
const noted = (k: string): boolean => { try { return !!localStorage.getItem(k); } catch { return false; } };
/** iOS stránku bez paměti rovnou zabije. Značka pak zůstane a příště se začne úsporně. */
if (typeof window !== 'undefined') {
  if (noted(BUSY)) { note(BUSY, false); note(WEAK, true); }
  window.addEventListener('pagehide', () => note(BUSY, false));
}

async function sparing<T>(width: number, signal: AbortSignal, onRetry: (width: number) => void, job: (width: number, lean: boolean) => Promise<T>): Promise<{ out: T; width: number }> {
  const small = Math.min(width, FRAME_W), tries: [number, boolean][] = [...(noted(WEAK) ? [] : [[width, false] as [number, boolean]]), [small, true], [Math.min(small, 720), true]];
  for (let n = 0; ; n++) {
    note(BUSY, true);
    try {
      const out = await job(...tries[n]);
      if (n) note(WEAK, true);
      if (tries[n][0] < width) onRetry(tries[n][0]);
      return { out, width: tries[n][0] };
    } catch (e) {
      if (signal.aborted || n === tries.length - 1 || e instanceof Notice || (e instanceof PhotoError && e.step === 'čtení')) throw e;
      console.warn('Export se opakuje úsporněji', e);
      onRetry(tries[n + 1][0]);
      await new Promise((ok) => setTimeout(ok, 400)); // ať stihne prohlížeč uvolnit paměť
    } finally { note(BUSY, false); }
  }
}

/** Průběh: kolikátý snímek se právě dělá a jaká jeho část je hotová (0–1). `reduced` = šířka, na kterou se muselo ustoupit. */
export type Progress = (frame: number, part: number, video: boolean, reduced?: number) => void;

export async function renderFrames(doc: Doc, name: string, width: number, onProgress: Progress, signal: AbortSignal): Promise<File[]> {
  await loadFonts(fontsOf(doc));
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
        let slow: number | undefined;
        const { out: blob } = await sparing(width, signal, (w) => { slow = w; }, (w, lean) =>
          renderClip(doc, i, outSize(doc, w), photos, (part) => onProgress(i, part, true, slow), signal, lean));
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

/** Celý projekt jako jedno video na výšku. */
export async function renderReelFile(doc: Doc, name: string, o: { sec: number; cut: Cut; width: number }, onProgress: (part: number, sparing: boolean) => void, signal: AbortSignal): Promise<{ file: File; silent: boolean; width: number }> {
  await loadFonts(fontsOf(doc));
  const awake = await navigator.wakeLock?.request('screen').catch(() => null), photos = new FullLoader();
  try {
    const { renderReel } = await import('./video');
    let slow = false;
    const { out: { blob, silent }, width } = await sparing(o.width, signal, () => { slow = true; }, (w, lean) =>
      renderReel(doc, { ...o, width: w }, photos, (part) => onProgress(part, slow), signal, lean));
    return { width, file: new File([blob], `${slug(name)}-reel.mp4`, { type: 'video/mp4', lastModified: Date.now() }), silent };
  } finally {
    photos.close();
    void awake?.release().catch(() => undefined);
  }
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
