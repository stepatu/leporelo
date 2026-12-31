import { takenAt } from './exif';
import { applyLook, lookKey, needsPixels } from './adjust';
import { blank, develop, type Dev } from './develop';
import { MAX_CLIP, uid, type PhotoLayer, type VideoClip } from './model';
import { getAsset, putAsset, putVideo, type AssetRec } from './store';

/**
 * iOS Safari dovolí plátno nejvýš 16,7 Mpx. Fotky proto ukládáme do 12,5 Mpx
 * (běžná fotka z iPhonu projde beze změny, panorama si nechá šířku).
 * Editor pracuje s náhledem do 1,5 Mpx, plné rozlišení se čte až při exportu.
 */
export const FULL_AREA = 12_500_000;
export const PREVIEW_AREA = 1_500_000;
const KEEP_BYTES = 9_000_000;

export function fitArea(w: number, h: number, area: number): { w: number; h: number } {
  const k = Math.min(1, Math.sqrt(area / (w * h)));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Chyba s krokem, ve kterém nastala – aby šlo poznat, proč fotka z telefonu neprošla. */
export class PhotoError extends Error {
  constructor(readonly step: 'prázdná' | 'čtení' | 'dekódování' | 'zmenšení' | 'uložení', readonly info: string) {
    super(`${step}: ${info}`);
  }
}

/** Chyba, jejíž text je rovnou určený člověku. */
export class Notice extends Error {}

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => (img.naturalWidth ? ok(img) : fail(new Error('nulový rozměr')));
    img.onerror = () => fail(new Error('img onerror'));
    img.src = src;
  });

export async function decode(blob: Blob): Promise<{ img: HTMLImageElement; free: () => void }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    await img.decode().catch(() => undefined);
    return { img, free: () => { URL.revokeObjectURL(url); img.src = ''; } };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Skutečný typ podle obsahu; iOS občas pošle prázdný nebo nesprávný. */
export function sniff(b: Uint8Array): string {
  const s = String.fromCharCode(...b.subarray(0, 16));
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (s.startsWith('\x89PNG')) return 'image/png';
  if (s.startsWith('GIF8')) return 'image/gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp';
  if (s.slice(4, 8) === 'ftyp') return /avi[fs]/.test(s.slice(8, 12)) ? 'image/avif' : /hei|hev|mif1|msf1/.test(s.slice(8, 12)) ? 'image/heic' : 'video/mp4';
  if (/^(moov|mdat|wide|free)$/.test(s.slice(4, 8))) return 'video/quicktime';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return '';
}

/** Celý soubor hned do paměti; odkaz na soubor z galerie může v iOS přestat platit. */
async function readBytes(file: Blob): Promise<ArrayBuffer> {
  let why = '';
  try {
    const buf = await file.arrayBuffer();
    if (buf.byteLength) return buf;
  } catch (e) { why = e instanceof Error ? e.name : ''; }
  const buf = await new Promise<ArrayBuffer | null>((ok) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as ArrayBuffer);
    r.onerror = () => { why = r.error?.name ?? why; ok(null); };
    r.readAsArrayBuffer(file);
  });
  if (!buf) throw new PhotoError('čtení', why || 'soubor nejde otevřít');
  if (!buf.byteLength) throw new PhotoError('prázdná', 'telefon poslal prázdný soubor');
  return buf;
}

type Source = { pic: CanvasImageSource; w: number; h: number; free: () => void };

/** Tři nezávislé cesty, jak obrázek rozbalit. */
async function decodeAny(blob: Blob): Promise<Source> {
  const errs: string[] = [];
  const note = (e: unknown) => { errs.push(e instanceof Error ? e.message || e.name : String(e)); };
  try {
    const { img, free } = await decode(blob);
    return { pic: img, w: img.naturalWidth, h: img.naturalHeight, free };
  } catch (e) { note(e); }
  try {
    const bm = await createImageBitmap(blob);
    return { pic: bm, w: bm.width, h: bm.height, free: () => bm.close() };
  } catch (e) { note(e); }
  try {
    const url = await new Promise<string>((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => fail(r.error);
      r.readAsDataURL(blob);
    });
    const img = await loadImage(url);
    return { pic: img, w: img.naturalWidth, h: img.naturalHeight, free: () => { img.src = ''; } };
  } catch (e) { note(e); }
  throw new PhotoError('dekódování', errs.join(', '));
}

export function toBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((ok, fail) =>
    c.toBlob((b) => (b ? ok(b) : fail(new Error('Obrázek se nepodařilo vytvořit'))), type, q));
}

/** `solid` = bez průhlednosti, rychlejší předání kodéru videa. */
export function makeCanvas(w: number, h: number, solid = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', solid ? { alpha: false } : undefined);
  if (!ctx) throw new Error('Telefonu došla paměť na obrázky. Zavři ostatní appky a zkus to znovu.');
  return [c, ctx];
}
/** iOS drží paměť plátna, dokud se nezmenší. */
export const freeCanvas = (c: HTMLCanvasElement): void => { c.width = 0; c.height = 0; };

function hasAlpha(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

/** Zmenší obrázek; když telefonu nestačí paměť, zkusí to znovu v menším. */
async function resized(src: Source, area: number, type: string, q: number): Promise<{ blob: Blob; w: number; h: number }> {
  let why = '';
  for (const k of [1, 0.55, 0.25]) {
    const { w, h } = fitArea(src.w, src.h, area * k);
    let c: HTMLCanvasElement | null = null;
    try {
      let ctx: CanvasRenderingContext2D;
      [c, ctx] = makeCanvas(w, h);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src.pic, 0, 0, w, h);
      return { blob: await toBlob(c, type, q), w, h };
    } catch (e) { why = e instanceof Error ? e.message : String(e); } finally { if (c) freeCanvas(c); }
  }
  throw new PhotoError('zmenšení', why);
}

const previews = new Map<string, HTMLImageElement>();
/** fotky s průhledností (ukládají se jako PNG) */
const clear = new Set<string>();
const keepUrl = async (id: string, blob: Blob, alive = () => true): Promise<void> => {
  const { img, free } = await decode(blob);
  if (!alive()) { free(); return; }
  if (blob.type === 'image/png') clear.add(id);
  previews.set(id, img);
};
export const seeThrough = (id: string): boolean => clear.has(id);

export const preview = (id: string): HTMLImageElement | null => previews.get(id) ?? null;

export interface Imported { id: string; w: number; h: number; video?: VideoClip }

/** Fotka i video z galerie; pozná se podle obsahu, ne podle přípony. */
export async function importMedia(file: File): Promise<Imported> {
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer().catch(() => new ArrayBuffer(0)));
  const mime = sniff(head) || file.type;
  return mime.startsWith('video/') ? importVideo(file) : importPhoto(file);
}

/** Čas pořízení. U fotek přidaných dřív se dočte z uloženého originálu, pokud ho appka nemusela zmenšit. */
export async function takenOf(id: string): Promise<string | undefined> {
  const rec = await getAsset(id);
  if (!rec || rec.taken) return rec?.taken;
  const clip = await videoBlob(id);
  return clip ? (await import('./video')).recorded(clip) : takenAt(new Uint8Array(rec.full));
}

/** Čerstvě vybraná videa, než se dopíšou na disk; pracovat se s nimi dá hned. */
const fresh = new Map<string, Blob>();
export const videoBlob = async (id: string): Promise<Blob | undefined> => fresh.get(id) ?? (await getAsset(id))?.video;

let onSaving: ((count: number, failed: boolean) => void) | null = null;
export function watchSaving(fn: (count: number, failed: boolean) => void): () => void {
  onSaving = fn;
  fn(fresh.size, false);
  return () => { if (onSaving === fn) onSaving = null; };
}

export async function lostVideos(layers: { type: string }[]): Promise<number> {
  const ids = new Set(layers.flatMap((l) => { const p = l as PhotoLayer; return p.type === 'photo' && p.video && p.asset ? [p.asset] : []; }));
  let n = 0;
  for (const id of ids) if (!(await videoBlob(id))) n++;
  return n;
}

async function importVideo(file: File): Promise<Imported> {
  const { probe, recorded } = await import('./video');
  const v = await probe(file).catch((e: unknown) => {
    throw e instanceof PhotoError ? e : new PhotoError('dekódování', `video, ${(file.size / 1e6).toFixed(0)} MB, ${e instanceof Error ? e.message || e.name : 'neznámá chyba'}`);
  });
  const src: Source = { pic: v.poster, w: v.poster.width, h: v.poster.height, free: () => freeCanvas(v.poster) };
  try {
    const prev = await resized(src, PREVIEW_AREA, 'image/jpeg', 0.84), bytes = await prev.blob.arrayBuffer();
    const rec: AssetRec = {
      id: uid(), w: v.w, h: v.h, created: Date.now(), taken: await recorded(file), type: 'image/jpeg', full: bytes, prevType: 'image/jpeg', prev: bytes,
    };
    try { await putAsset(rec); } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') throw e;
      throw new PhotoError('uložení', e instanceof Error ? `${e.name} ${e.message}` : 'databáze');
    }
    await keepUrl(rec.id, prev.blob);
    // stovky megabajtů se zapisují na pozadí, na to se nečeká
    fresh.set(rec.id, file);
    onSaving?.(fresh.size, false);
    void putVideo(rec.id, file).then(() => { fresh.delete(rec.id); onSaving?.(fresh.size, false); }, (e: unknown) => { console.warn(e); onSaving?.(0, true); });
    return { id: rec.id, w: v.w, h: v.h, video: { dur: v.dur, in: 0, out: Math.min(v.dur, MAX_CLIP), audio: v.audio, mute: false } };
  } finally { src.free(); }
}

export async function importPhoto(file: File): Promise<{ id: string; w: number; h: number }> {
  const bytes = await readBytes(file);
  const mime = sniff(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength))) || file.type;
  const src = await decodeAny(new Blob([bytes], { type: mime })).catch((e: unknown) => {
    throw e instanceof PhotoError ? new PhotoError(e.step, `${mime || 'neznámý typ'}, ${(bytes.byteLength / 1e6).toFixed(1)} MB, ${e.info}`) : e;
  });
  try {
    let alpha = false;
    if (['image/png', 'image/webp', 'image/avif', 'image/gif'].includes(mime)) {
      const s = fitArea(src.w, src.h, 120_000);
      const [c, ctx] = makeCanvas(s.w, s.h);
      ctx.drawImage(src.pic, 0, 0, s.w, s.h);
      alpha = hasAlpha(ctx, s.w, s.h);
      freeCanvas(c);
    }
    const type = alpha ? 'image/png' : 'image/jpeg';
    const keep = src.w * src.h <= FULL_AREA * 1.01 && bytes.byteLength <= KEEP_BYTES && ['image/jpeg', 'image/png', 'image/webp'].includes(mime);
    const full = keep ? { blob: new Blob([bytes], { type: mime }), w: src.w, h: src.h } : await resized(src, FULL_AREA, type, 0.93);
    const prev = await resized(src, PREVIEW_AREA, type, 0.86);
    const rec: AssetRec = {
      id: uid(), w: full.w, h: full.h, created: Date.now(), taken: takenAt(new Uint8Array(bytes)),
      type: full.blob.type, full: keep ? bytes : await full.blob.arrayBuffer(),
      prevType: prev.blob.type, prev: await prev.blob.arrayBuffer(),
    };
    try { await putAsset(rec); } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') throw e;
      throw new PhotoError('uložení', e instanceof Error ? `${e.name} ${e.message}` : 'databáze');
    }
    await keepUrl(rec.id, prev.blob);
    return { id: rec.id, w: rec.w, h: rec.h };
  } finally {
    src.free();
  }
}

// ---------- barevně upravené náhledy ----------

interface Tuned { key: string; canvas: HTMLCanvasElement; dev?: Dev }
const tuned = new Map<string, Tuned>();
let raw: { asset: string; data: ImageData } | null = null;
const TUNED_MAX = 16;
const TUNED_AREA = 1_100_000;

/** Zmenšené předlohy pro minimapu a oddálený pohled; plné náhledy by se kvůli nim počítaly zbytečně. */
const SMALL = 90_000;
const smalls = new Map<string, Dev>();
let scratch: Dev | null = null;
/** Upravená fotka jen v takovém rozlišení, jaké je potřeba. Vrací společné plátno, které platí jen do dalšího volání. */
function quickPic(img: HTMLImageElement, l: PhotoLayer, area: number): HTMLCanvasElement {
  const { w, h } = fitArea(img.naturalWidth, img.naturalHeight, area * 1.3);
  scratch ??= blank();
  scratch.canvas.width = w;
  scratch.canvas.height = h;
  scratch.ctx.imageSmoothingQuality = 'high';
  scratch.ctx.drawImage(img, 0, 0, w, h);
  const d = scratch.ctx.getImageData(0, 0, w, h);
  applyLook(d.data, d.data, l);
  scratch.ctx.putImageData(d, 0, 0);
  return scratch.canvas;
}
function smallPic(img: HTMLImageElement, l: PhotoLayer): HTMLCanvasElement {
  let base = smalls.get(l.asset!);
  if (!base) {
    const s = fitArea(img.naturalWidth, img.naturalHeight, SMALL);
    base = blank();
    base.canvas.width = s.w;
    base.canvas.height = s.h;
    base.ctx.imageSmoothingQuality = 'high';
    base.ctx.drawImage(img, 0, 0, s.w, s.h);
    smalls.set(l.asset!, base);
  }
  const { width: w, height: h } = base.canvas;
  if (l.adj?.blur) return (scratch = develop(base.canvas, w, h, l, scratch ?? undefined)).canvas;
  scratch ??= blank();
  if (scratch.canvas.width !== w || scratch.canvas.height !== h) { scratch.canvas.width = w; scratch.canvas.height = h; }
  const d = base.ctx.getImageData(0, 0, w, h);
  applyLook(d.data, d.data, l);
  scratch.ctx.putImageData(d, 0, 0);
  return scratch.canvas;
}

/** Náhled fotky včetně úprav. Přepočítá se, jen když se úpravy změní. `area` = kolik pixelů z ní stačí. */
export function layerPic(l: PhotoLayer, area = Infinity): CanvasImageSource | null {
  const img = l.asset ? preview(l.asset) : null;
  if (!img || !l.asset || !(l.adj?.blur || needsPixels(l))) return img;
  const key = `${l.asset}|${lookKey(l)}`, hit = tuned.get(l.id);
  if (hit?.key === key) return hit.canvas;
  if (area < SMALL * 1.2) return smallPic(img, l);
  if (area < TUNED_AREA * 0.75 && !l.adj?.blur) return quickPic(img, l, area);
  if (l.adj?.blur) {
    if (hit && !hit.dev) freeCanvas(hit.canvas);
    const dev = develop(img, img.naturalWidth, img.naturalHeight, l, hit?.dev);
    remember(l.id, { key, canvas: dev.canvas, dev });
    return dev.canvas;
  }
  if (raw?.asset !== l.asset) {
    const s = fitArea(img.naturalWidth, img.naturalHeight, TUNED_AREA);
    const [c, ctx] = makeCanvas(s.w, s.h);
    ctx.drawImage(img, 0, 0, s.w, s.h);
    raw = { asset: l.asset, data: ctx.getImageData(0, 0, s.w, s.h) };
    freeCanvas(c);
  }
  const { width: w, height: h } = raw.data;
  let canvas = hit?.dev ? undefined : hit?.canvas;
  if (!canvas || canvas.width !== w || canvas.height !== h) {
    if (canvas) freeCanvas(canvas);
    [canvas] = makeCanvas(w, h);
  }
  const ctx = canvas.getContext('2d')!, out = ctx.createImageData(w, h);
  applyLook(raw.data.data, out.data, l);
  ctx.putImageData(out, 0, 0);
  remember(l.id, { key, canvas });
  return canvas;
}

function remember(id: string, t: Tuned): void {
  tuned.delete(id);
  tuned.set(id, t);
  if (tuned.size > TUNED_MAX) {
    const [old, v] = tuned.entries().next().value!;
    freeCanvas(v.canvas);
    tuned.delete(old);
  }
}

/** Načte náhledy pro editor; vrací počet fotek, které v úložišti chybí. `alive` = pořád o ně někdo stojí. */
export async function loadPreviews(ids: string[], alive = () => true, onEach?: () => void): Promise<number> {
  const todo = [...new Set(ids)].filter((id) => !previews.has(id));
  let missing = 0;
  const work = async () => {
    for (let id = todo.shift(); id !== undefined && alive(); id = todo.shift()) {
      const rec = await getAsset(id);
      if (!alive()) return;
      if (!rec) { missing++; continue; }
      try { await keepUrl(id, new Blob([rec.prev], { type: rec.prevType }), alive); } catch { missing++; }
      onEach?.();
    }
  };
  // po třech naráz; víc rozbalovaných fotek už by bralo moc paměti
  await Promise.all([work(), work(), work()]);
  return missing;
}

export function dropPreviews(): void {
  for (const img of previews.values()) { URL.revokeObjectURL(img.src); img.src = ''; }
  previews.clear();
  clear.clear();
  for (const d of smalls.values()) freeCanvas(d.canvas);
  smalls.clear();
  if (scratch) freeCanvas(scratch.canvas);
  scratch = null;
  for (const t of tuned.values()) freeCanvas(t.canvas);
  tuned.clear();
  raw = null;
}

/** Plné rozlišení pro export. V paměti jsou nejvýš dvě rozbalené fotky naráz. */
export class FullLoader {
  private live = new Map<string, { img: HTMLImageElement; free: () => void }>();
  async get(id: string): Promise<HTMLImageElement | null> {
    const hit = this.live.get(id);
    if (hit) {
      this.live.delete(id);
      this.live.set(id, hit);
      return hit.img;
    }
    const rec = await getAsset(id);
    if (!rec) return preview(id);
    while (this.live.size >= 2) {
      const [old, v] = this.live.entries().next().value!;
      v.free();
      this.live.delete(old);
    }
    const d = await decode(new Blob([rec.full], { type: rec.type }));
    this.live.set(id, d);
    return d.img;
  }
  close(): void {
    for (const v of this.live.values()) v.free();
    this.live.clear();
  }
}
