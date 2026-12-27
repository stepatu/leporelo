/** Čtvercový náhled prvního snímku pro mřížku projektů. */
import { freeCanvas, layerPic, loadPreviews, makeCanvas, toBlob } from './assets';
import { loadFonts } from './fonts';
import { frameH, FRAME_W, type Doc } from './model';
import { fontsOf } from './ops';
import { drawSlice, frameLayers } from './render';

const SIDE = 420;

/** Výřez prostředku snímku; počítá s tím, že náhledy fotek už jsou načtené. */
export async function coverOf(doc: Doc): Promise<ArrayBuffer> {
  const H = frameH(doc.ratio), k = SIDE / Math.min(FRAME_W, H), w = Math.round(FRAME_W * k), h = Math.round(H * k);
  const [whole, ctx] = makeCanvas(w, h), [c, x] = makeCanvas(SIDE, SIDE);
  drawSlice(ctx, doc, layerPic, 0, FRAME_W, k);
  x.drawImage(whole, (SIDE - w) / 2, (SIDE - h) / 2);
  const blob = await toBlob(c, 'image/jpeg', 0.84);
  freeCanvas(whole);
  freeCanvas(c);
  return blob.arrayBuffer();
}

/** Pro projekty z dřívějška, které čtvercový náhled ještě nemají. */
export async function coverFromStore(doc: Doc): Promise<ArrayBuffer> {
  await loadFonts(fontsOf(doc));
  await loadPreviews(frameLayers(doc, 0).flatMap((l) => (l.type === 'photo' && l.asset ? [l.asset] : [])));
  return coverOf(doc);
}
