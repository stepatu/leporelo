/**
 * Pracovní kopie náročných videí (4K, 60 fps, HDR) ve Full HD. Vyrábějí se na pozadí
 * jedna po druhé; editor a náhled z nich přehrávají plynule a export z nich čte,
 * kdykoli na daný snímek stačí jejich rozlišení.
 */
import { videoBlob } from './assets';
import type { PhotoLayer } from './model';
import { getAsset, putLight } from './store';

const LONG = 1920, MAX_SEC = 150;
/** hotovost v procentech pro značku na videu */
const progress = new Map<string, number>();
/** hotová, lehká a nepovedená; znovu se nezkouší */
const settled = new Set<string>();
let queue: string[] = [];
let running: AbortController | null = null;
let paused = false;
let waiting: { promise: Promise<void>; go: () => void } | null = null;
/** `ready` = vznikla nová kopie, přehrávač na ni má přejít */
let changed: (id: string, ready: boolean) => void = () => undefined;

export const lightProgress = (id: string | null): number | undefined => (id ? progress.get(id) : undefined);
export const onLight = (fn: (id: string, ready: boolean) => void): void => { changed = fn; };

/** Zařadí videa z projektu; hotová a lehká se přeskočí. */
export function prepare(layers: { type: string }[]): void {
  for (const l of layers as PhotoLayer[]) {
    if (l.type === 'photo' && l.video && l.asset && l.video.dur <= MAX_SEC && !queue.includes(l.asset) && !settled.has(l.asset)) queue.push(l.asset);
  }
  void work();
}

/** Export a zavření editoru mají přednost; rozdělaná kopie se zahodí a udělá se příště. */
export function hold(on: boolean): void {
  paused = on;
  if (on) { rest(false); running?.abort(); } else void work();
}
/** Při náhledu příprava jen počká, aby se přehrávání nesekalo; rozdělaná práce zůstává. */
export function rest(on: boolean): void {
  if (on && !waiting) { let go = () => {}; const promise = new Promise<void>((r) => { go = r; }); waiting = { promise, go }; }
  if (!on) { waiting?.go(); waiting = null; }
}
export function stopAll(): void { rest(false); paused = false; queue = []; running?.abort(); progress.clear(); }

async function work(): Promise<void> {
  if (running || paused) return;
  const id = queue[0];
  if (!id) return;
  const stop = (running = new AbortController());
  let ready = false;
  try {
    const rec = await getAsset(id);
    if (rec && !rec.light && !rec.easy) {
      const blob = await videoBlob(id), { weigh, makeLight } = await import('./video');
      const size = blob && await weigh(blob, LONG);
      if (blob && size) {
        progress.set(id, 0);
        const light = await makeLight(blob, size.w, size.h, stop.signal, (p) => { progress.set(id, Math.round(p * 100)); changed(id, false); }, undefined, () => waiting?.promise);
        await putLight(id, light);
        ready = true;
      } else if (blob) await putLight(id, null);
    }
    settled.add(id);
    queue = queue.filter((x) => x !== id);
    progress.delete(id);
    changed(id, ready);
  } catch (e) {
    progress.delete(id);
    if (!stop.signal.aborted) { console.warn('Pracovní kopie se nepovedla', e); settled.add(id); queue = queue.filter((x) => x !== id); }
  } finally {
    running = null;
    if (!paused && queue.length) setTimeout(() => void work(), 200);
  }
}
