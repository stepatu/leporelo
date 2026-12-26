import { uid } from './model';
import { getAsset, putAsset, type AssetRec } from './store';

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

export async function decode(blob: Blob): Promise<{ img: HTMLImageElement; free: () => void }> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  try {
    await new Promise<void>((ok, fail) => {
      img.onload = () => ok();
      img.onerror = () => fail(new Error('Obrázek nejde přečíst'));
      img.src = url;
    });
    await img.decode().catch(() => undefined);
    if (!img.naturalWidth) throw new Error('Obrázek nejde přečíst');
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return { img, free: () => { URL.revokeObjectURL(url); img.src = ''; } };
}

export function toBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((ok, fail) =>
    c.toBlob((b) => (b ? ok(b) : fail(new Error('Obrázek se nepodařilo vytvořit'))), type, q));
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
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

async function resized(img: HTMLImageElement, w: number, h: number, type: string, q: number): Promise<Blob> {
  const [c, ctx] = makeCanvas(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  try { return await toBlob(c, type, q); } finally { freeCanvas(c); }
}

const previews = new Map<string, HTMLImageElement>();
const keepUrl = async (id: string, blob: Blob): Promise<void> => {
  previews.set(id, (await decode(blob)).img);
};

export const preview = (id: string): HTMLImageElement | null => previews.get(id) ?? null;

export async function importPhoto(file: File): Promise<{ id: string; w: number; h: number }> {
  const { img, free } = await decode(file);
  try {
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const full = fitArea(nw, nh, FULL_AREA);
    const prev = fitArea(nw, nh, PREVIEW_AREA);

    let alpha = false;
    if (file.type !== 'image/jpeg' && !/hei[cf]/.test(file.type)) {
      const s = fitArea(nw, nh, 120_000);
      const [c, ctx] = makeCanvas(s.w, s.h);
      ctx.drawImage(img, 0, 0, s.w, s.h);
      alpha = hasAlpha(ctx, s.w, s.h);
      freeCanvas(c);
    }
    const type = alpha ? 'image/png' : 'image/jpeg';
    const keep = full.w === nw && file.size <= KEEP_BYTES && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    const fullBlob: Blob = keep ? file : await resized(img, full.w, full.h, type, 0.93);
    const prevBlob = await resized(img, prev.w, prev.h, type, 0.86);

    const rec: AssetRec = {
      id: uid(), w: full.w, h: full.h, created: Date.now(),
      type: fullBlob.type, full: await fullBlob.arrayBuffer(),
      prevType: prevBlob.type, prev: await prevBlob.arrayBuffer(),
    };
    await putAsset(rec);
    await keepUrl(rec.id, prevBlob);
    return { id: rec.id, w: rec.w, h: rec.h };
  } finally {
    free();
  }
}

/** Načte náhledy pro editor; vrací počet fotek, které v úložišti chybí. */
export async function loadPreviews(ids: string[]): Promise<number> {
  let missing = 0;
  for (const id of new Set(ids)) {
    if (previews.has(id)) continue;
    const rec = await getAsset(id);
    if (!rec) { missing++; continue; }
    try { await keepUrl(id, new Blob([rec.prev], { type: rec.prevType })); } catch { missing++; }
  }
  return missing;
}

export function dropPreviews(): void {
  for (const img of previews.values()) URL.revokeObjectURL(img.src);
  previews.clear();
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
