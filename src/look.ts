/** Vzhled jedné fotky, který jde přenést na jinou: filtr, úpravy, efekty, rámeček a datum. */
import { cleanAdjust } from './adjust';
import { clampCrop, type PhotoLayer } from './model';

export type Look = Pick<PhotoLayer, 'flt' | 'adj' | 'frm' | 'date' | 'dateAs' | 'clock'> & { dated?: boolean };

/** Rozmazání k přenášenému vzhledu nepatří, to má jen fotka v pozadí. */
export function lookOf({ flt, adj, frm, date, dateAs, clock }: PhotoLayer): Look {
  return { flt, adj: cleanAdjust({ ...adj, blur: undefined }), frm, ...(date ? { dated: true, date, dateAs, clock } : {}) };
}

const sign = (l: Look): string => JSON.stringify([
  l.flt && l.flt.id !== 'nic' ? [l.flt.id, l.flt.k] : 0, Object.entries(l.adj ?? {}).sort(), l.frm ? [l.frm.id, l.frm.k, l.frm.t ?? null] : 0, l.dated ? [l.dateAs ?? 'dmr', l.clock ?? ''] : 0,
]);
export const sameLook = (a: Look, b: Look): boolean => sign(a) === sign(b);
export const plainLook = (l: Look): boolean => sameLook(l, {});

/** Oblékne fotku do vzhledu. Výřez i místo zůstanou a datum má každá fotka svoje; `taken` je čas jejího vyfocení. */
export function wear(l: PhotoLayer, look: Look, taken?: string): PhotoLayer {
  const date = look.dated ? l.date ?? taken ?? look.date : undefined;
  return clampCrop({
    ...l, flt: look.flt, adj: cleanAdjust({ ...look.adj, blur: l.adj?.blur }), frm: look.frm,
    date, dateAs: date ? look.dateAs : undefined, clock: date ? look.clock : undefined,
  });
}

// ---------- paměť mezi projekty ----------

const KEY = 'svenk-vzhled';
let kept: Look | null = null;
/** Konkrétní den se neukládá: v jiném projektu by k fotce nepatřil. */
export function keepLook(look: Look): void {
  kept = { ...look, date: undefined };
  try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* vydrží aspoň do zavření appky */ }
}
export function keptLook(): Look | null {
  if (kept) return kept;
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    kept = v && typeof v === 'object' ? v as Look : null;
  } catch { kept = null; }
  return kept;
}
