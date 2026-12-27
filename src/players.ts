/** Živé přehrávání videí v editoru a náhledu. Kreslí se do stejného plátna jako fotky. */
import { applyLook, lookKey, needsPixels } from './adjust';
import { fitArea, layerPic } from './assets';
import { develop, type Dev } from './develop';
import type { PhotoLayer } from './model';
import { getAsset } from './store';

interface Player {
  el: HTMLVideoElement;
  asset: string;
  layer: PhotoLayer;
  want: boolean;
  tuned?: Dev & { at: number; key: string; soft: boolean };
}

/** Víc současně běžících videí starší iPhony nezvládají; ostatní ukazují náhled. */
const MAX_LIVE = 4;
const players = new Map<string, Player>();
const urls = new Map<string, string>();
let box: HTMLElement | null = null;
let onFrame: () => void = () => undefined;
let claimed = false;
let sound = false;

/** Náhled si přehrávání vezme pro sebe, aby mu ho editor pod ním nezastavoval. */
export const claim = (on: boolean): void => { claimed = on; if (!on) { sound = false; for (const p of players.values()) p.el.muted = true; } };

async function make(l: PhotoLayer): Promise<void> {
  const asset = l.asset!;
  // iOS přehrává spolehlivě jen videa, která jsou ve stránce
  if (!box) { box = document.createElement('div'); box.className = 'players'; box.setAttribute('aria-hidden', 'true'); document.body.append(box); }
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.preload = 'auto';
  el.setAttribute('playsinline', '');
  el.setAttribute('muted', '');
  const p: Player = { el, asset, layer: l, want: false };
  players.set(l.id, p);
  box.append(el);
  if (!urls.has(asset)) {
    const blob = (await getAsset(asset))?.video;
    if (!blob) return;
    if (!urls.has(asset)) urls.set(asset, URL.createObjectURL(blob));
  }
  el.src = urls.get(asset)!;
  el.addEventListener('loadeddata', () => { el.currentTime = p.layer.video?.in ?? 0; onFrame(); }, { once: true });
  const next = () => {
    if (players.get(l.id) !== p) return;
    loop(p);
    onFrame();
    if ('requestVideoFrameCallback' in el) el.requestVideoFrameCallback(next); else setTimeout(next, 33);
  };
  if ('requestVideoFrameCallback' in el) (el as HTMLVideoElement).requestVideoFrameCallback(next); else setTimeout(next, 33);
  el.addEventListener('ended', () => { loop(p); if (p.want) void start(p); });
}

/** Drží přehrávání mezi začátkem a koncem střihu. */
function loop(p: Player): void {
  const v = p.layer.video;
  if (!v) return;
  if (p.el.ended || p.el.currentTime >= v.out - 0.04 || p.el.currentTime < v.in - 0.2) p.el.currentTime = v.in;
}

let blocked = false;
async function start(p: Player): Promise<void> {
  if (!p.el.src || !p.el.paused) return;
  try { await p.el.play(); } catch (e) {
    // v režimu nízké spotřeby iOS pustí video až po dotyku
    if (e instanceof DOMException && e.name === 'NotAllowedError' && !blocked) {
      blocked = true;
      const go = () => { blocked = false; for (const x of players.values()) if (x.want) void start(x); };
      document.addEventListener('touchend', go, { once: true });
      document.addEventListener('click', go, { once: true });
    }
  }
}

/** Spustí videa z vrstev, které jsou právě vidět, a ostatní zastaví. */
export function sync(layers: PhotoLayer[], run: boolean, frame: () => void, owner: 'editor' | 'preview' = 'editor'): void {
  if (claimed && owner !== 'preview') return;
  onFrame = frame;
  const live = run ? layers.filter((l) => l.video && l.asset).slice(0, MAX_LIVE) : [];
  const ids = new Set(live.map((l) => l.id));
  for (const [id, p] of players) {
    p.want = ids.has(id);
    if (!p.want && !p.el.paused) p.el.pause();
    if (!p.want && players.size > MAX_LIVE + 2) drop(id);
  }
  for (const l of live) {
    let p = players.get(l.id);
    if (p && p.asset !== l.asset) { drop(l.id); p = undefined; }
    if (!p) { void make(l).then(() => { const n = players.get(l.id); if (n?.want) void start(n); }); p = players.get(l.id)!; }
    p.layer = l;
    p.want = true;
    p.el.muted = !(sound && l.video!.audio && !l.video!.mute);
    void start(p);
  }
}

/** Skočí ve videu na daný čas, aby byl při stříhání vidět správný záběr. */
export function seek(id: string, t: number): void {
  const p = players.get(id);
  if (p && p.el.readyState > 0) p.el.currentTime = Math.max(0, t);
}

/** Zapnutí zvuku v náhledu; musí přijít přímo z klepnutí. */
export function setSound(on: boolean): void {
  sound = on;
  for (const p of players.values()) {
    if (!p.want) continue;
    p.el.muted = !(on && p.layer.video?.audio && !p.layer.video.mute);
    void p.el.play().catch(() => undefined);
  }
}

/** Aktuální záběr videa; dokud není připravený, poslouží náhled. */
export function livePic(l: PhotoLayer): CanvasImageSource | null {
  const p = l.video ? players.get(l.id) : undefined;
  if (!p || p.asset !== l.asset || p.el.readyState < 2 || !p.el.videoWidth) return layerPic(l);
  if (!l.adj?.blur && !needsPixels(l)) return p.el;
  if (l.adj?.blur) {
    const key = lookKey(l);
    if (!p.tuned || !p.tuned.soft || p.tuned.at !== p.el.currentTime || p.tuned.key !== key) {
      const d = develop(p.el, p.el.videoWidth, p.el.videoHeight, l, p.tuned?.soft ? p.tuned : undefined);
      p.tuned = { canvas: d.canvas, ctx: d.ctx, at: p.el.currentTime, key, soft: true };
    }
    return p.tuned.canvas;
  }
  // úpravy barev se u živého obrazu počítají v menším rozlišení, export je plný
  const s = fitArea(p.el.videoWidth, p.el.videoHeight, 230_000), key = lookKey(l);
  if (!p.tuned || p.tuned.soft || p.tuned.canvas.width !== s.w || p.tuned.canvas.height !== s.h) {
    const canvas = document.createElement('canvas');
    canvas.width = s.w;
    canvas.height = s.h;
    p.tuned = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })!, at: -1, key: '', soft: false };
  }
  const t = p.tuned;
  if (t.at !== p.el.currentTime || t.key !== key) {
    t.ctx.drawImage(p.el, 0, 0, s.w, s.h);
    const d = t.ctx.getImageData(0, 0, s.w, s.h);
    applyLook(d.data, d.data, l);
    t.ctx.putImageData(d, 0, 0);
    t.at = p.el.currentTime;
    t.key = key;
  }
  return t.canvas;
}

/** Posun zrna podle času videa. */
export const phaseOf = (l: PhotoLayer): number => { const p = l.video ? players.get(l.id) : undefined; return p ? 1 + Math.floor(p.el.currentTime * 24) : 0; };

function drop(id: string): void {
  const p = players.get(id);
  if (!p) return;
  players.delete(id);
  p.el.pause();
  p.el.removeAttribute('src');
  p.el.load();
  p.el.remove();
}

export function dropPlayers(): void {
  for (const id of [...players.keys()]) drop(id);
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  claimed = false;
  sound = false;
}
