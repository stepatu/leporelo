/**
 * Hotové obrázky fotek s rámečkem, zrnem, stínem nebo filtrem. Bez nich by se všechny efekty
 * malovaly znovu při každém pohybu prstu; takhle se vrstva nakreslí jednou a dál se jen posouvá.
 */
import { drawnLook, needsPixels } from './adjust';
import { freeCanvas, seeThrough } from './assets';
import { coverScale, type PhotoLayer } from './model';
import { drawLayer, layerBounds, type Pic } from './render';

interface Baked { like: PhotoLayer; k: number; canvas: HTMLCanvasElement; cx: number; cy: number; bytes: number; turn: number }
/** Obrázek pro vrstvu; `area` = kolik pixelů z celé fotky je při tomhle zvětšení potřeba. */
export type Source = (l: PhotoLayer, area: number) => Pic;

/** Poloha a otočení na obrázku nic nemění. */
const PLACE = new Set(['x', 'y', 'rot']);
export function sameFace(a: PhotoLayer, b: PhotoLayer): boolean {
  if (a === b) return true;
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) if (x[key] !== y[key] && !PLACE.has(key)) return false;
  return true;
}
const near = (a: number, b: number): boolean => Math.abs(a / b - 1) < 1e-4;

export class Baker {
  private done = new Map<string, Baked>();
  private last = new Map<string, PhotoLayer>();
  private turn = 0;
  private bytes = 0;
  /** `all` = i fotky bez efektů a videa (minimapa, kde se nic nehýbe) */
  constructor(private budget: number, private source: Source, private all = false) {}

  /** Začátek nového překreslení. */
  next(): void { this.turn++; }

  private fits(l: PhotoLayer): boolean {
    // poloprůhledná fotka a průhledné PNG se s efekty míchají podle toho, co je pod nimi
    if (!l.asset || (l.op !== undefined && l.op < 1) || seeThrough(l.asset)) return false;
    return this.all || (!l.video && !!(l.frm || l.sh || l.adj?.blur || needsPixels(l) || drawnLook(l)));
  }

  /** Nakreslí vrstvu z hotového obrázku. `false` = nejde to, má se nakreslit přímo. `still` = zvětšení se zrovna nemění. */
  draw(ctx: CanvasRenderingContext2D, l: PhotoLayer, still = true): boolean {
    if (!this.fits(l)) return false;
    const m = ctx.getTransform(), k = Math.hypot(m.a, m.b), was = this.last.get(l.id);
    this.last.set(l.id, l);
    // vrstva se právě upravuje: obrázek by se zahodil dřív, než by k něčemu byl
    if (was && !sameFace(was, l)) return false;
    let b = this.done.get(l.id);
    const off = b ? b.k / k : 1;
    if (!b || !sameFace(b.like, l) || (!near(b.k, k) && (still || off < 0.4 || off > 2.5))) b = this.bake(l, k);
    if (!b) return false;
    this.touch(l.id, b);
    ctx.save();
    ctx.translate(l.x, l.y);
    if (near(b.k, k) && !l.rot && !m.b && !m.c) {
      // na celé pixely, ať posun nerozmazává zrno a hrany
      const t = ctx.getTransform();
      ctx.setTransform(1, 0, 0, 1, Math.round(t.e) - b.cx, Math.round(t.f) - b.cy);
      ctx.drawImage(b.canvas, 0, 0);
    } else {
      if (l.rot) ctx.rotate(l.rot);
      ctx.scale(1 / b.k, 1 / b.k);
      ctx.drawImage(b.canvas, -b.cx, -b.cy);
    }
    ctx.restore();
    return true;
  }

  /** Připraví vrstvu dřív, než přijede do záběru. Vrací, jestli měla co dělat. */
  warm(l: PhotoLayer, k: number): boolean {
    if (!this.fits(l)) return false;
    const b = this.done.get(l.id);
    if (b && near(b.k, k) && sameFace(b.like, l)) { this.touch(l.id, b); return false; }
    return !!this.bake(l, k);
  }

  clear(): void {
    for (const id of [...this.done.keys()]) this.drop(id);
    this.last.clear();
  }

  private touch(id: string, b: Baked): void {
    b.turn = this.turn;
    this.done.delete(id);
    this.done.set(id, b);
  }
  private drop(id: string): void {
    const b = this.done.get(id);
    if (!b) return;
    freeCanvas(b.canvas);
    this.bytes -= b.bytes;
    this.done.delete(id);
  }

  private bake(l: PhotoLayer, k: number): Baked | undefined {
    const flat = { ...l, x: 0, y: 0, rot: 0 }, box = layerBounds(flat), cx = Math.ceil(box.r * k) + 1, cy = Math.ceil(box.b * k) + 1, bytes = cx * cy * 16;
    this.drop(l.id);
    if (bytes > this.budget / 2) return undefined;
    // nejdřív ven to, co je nejdéle mimo záběr; co se kreslí v tomhle kole, zůstává
    for (const [id, b] of this.done) {
      if (this.bytes + bytes <= this.budget) break;
      if (b.turn < this.turn) this.drop(id);
    }
    if (this.bytes + bytes > this.budget) return undefined;
    const pic = this.source(l, l.iw * l.ih * (coverScale(l) * l.cz * k) ** 2);
    if (!pic) return undefined;
    const canvas = document.createElement('canvas');
    canvas.width = 2 * cx;
    canvas.height = 2 * cy;
    const x = canvas.getContext('2d');
    if (!x) return undefined;
    x.imageSmoothingQuality = this.all ? 'high' : 'medium';
    x.setTransform(k, 0, 0, k, cx, cy);
    drawLayer(x, flat, pic);
    const b = { like: l, k, canvas, cx, cy, bytes, turn: this.turn };
    this.bytes += bytes;
    this.done.set(l.id, b);
    return b;
  }
}
