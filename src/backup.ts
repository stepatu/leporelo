/** Záloha projektů do obyčejného ZIPu: `svenk.json` s projekty a vedle něj fotky, videa a náhledy jako samostatné soubory. */
import { uid } from './model';
import { videoBlob } from './assets';
import { assetsOf, cleaning, getAsset, hasAsset, listProjects, persist, putAsset, putProject, putVideo, type AssetRec, type ProjectRec } from './store';
import { readZip, ZipWriter } from './zip';

/**
 * Safari při sdílení načte celý soubor do paměti, a to dvakrát. Velká záloha se proto dělí
 * na části; každá obsahuje celé projekty a jde obnovit samostatně.
 */
export const PART = 150e6;
const VERSION = 1, INDEX = 'svenk.json';

type AssetNote = Omit<AssetRec, 'full' | 'prev' | 'video' | 'light' | 'easy'> & { files: { full: string; prev: string; video?: string } };
interface Index { app: 'svenk'; v: number; made: number; projects: ProjectRec[]; assets: AssetNote[] }
type Step = (part: number) => void;

const ids = (list: ProjectRec[]): string[] => [...new Set(list.flatMap(assetsOf))];
const same = (a: ProjectRec, b: ProjectRec): boolean => a.created === b.created && a.updated === b.updated;

export interface Plan { sets: ProjectRec[][]; sizes: Map<string, number> }
/** Rozdělí projekty na části podle toho, kolik místa zaberou jejich fotky a videa. */
export async function planBackup(projects: ProjectRec[], limit = PART): Promise<Plan> {
  const sizes = new Map<string, number>(), sets: ProjectRec[][] = [];
  for (const id of ids(projects)) {
    const a = await getAsset(id), clip = await videoBlob(id);
    sizes.set(id, a ? a.full.byteLength + a.prev.byteLength + (clip?.size ?? 0) : 0);
  }
  const weight = (list: ProjectRec[]) => ids(list).reduce((s, id) => s + sizes.get(id)!, 0);
  for (const p of projects) {
    const last = sets[sets.length - 1];
    if (last && weight([...last, p]) <= limit) last.push(p); else sets.push([p]);
  }
  return { sets, sizes };
}

const ext = (type: string): string => ({ 'image/png': 'png', 'image/webp': 'webp', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/mp4': 'mp4' })[type] ?? (type.startsWith('video/') ? 'mp4' : 'jpg');

/** Složí jednu část. Co v telefonu chybí, přeskočí a spočítá. */
export async function packBackup(projects: ProjectRec[], name: string, step: Step, signal: AbortSignal): Promise<{ file: File; lost: number }> {
  const zip = new ZipWriter(), assets: AssetNote[] = [], all = ids(projects);
  let lost = 0;
  for (const [i, id] of all.entries()) {
    signal.throwIfAborted();
    step(i / all.length);
    const a = await getAsset(id), clip = await videoBlob(id);
    if (!a) { lost++; continue; }
    const { full, prev, video: _, light: _l, easy: _e, ...rest } = a;
    const files: AssetNote['files'] = { full: `${clip ? 'nahledy/film-' : 'fotky/'}${id}.${ext(a.type)}`, prev: `nahledy/${id}.${ext(a.prevType)}` };
    await zip.add(files.full, new Blob([full]));
    await zip.add(files.prev, new Blob([prev]));
    if (clip) await zip.add((files.video = `videa/${id}.${ext(clip.type)}`), clip);
    assets.push({ ...rest, files });
  }
  const index: Index = {
    app: 'svenk', v: VERSION, made: Date.now(), assets,
    projects: projects.map(({ cover: _, coverAt: _a, order: _o, ...p }) => p),
  };
  await zip.add(INDEX, new Blob([JSON.stringify(index)]));
  signal.throwIfAborted();
  return { file: zip.finish(name), lost };
}

/** Srozumitelná chyba, text se ukazuje rovnou uživateli. */
export class BackupError extends Error {}

const isProject = (p: unknown): p is ProjectRec => {
  const x = p as ProjectRec | null;
  return !!x && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.created === 'number' && typeof x.updated === 'number'
    && typeof x.doc?.ratio === 'string' && x.doc.frames > 0 && Array.isArray(x.doc.layers);
};

export interface Restored { projects: number; templates: number; known: number }
/**
 * Přidá projekty ze zálohy. Nic v appce nepřepíše: stejný projekt vynechá
 * a rozdílnou verzi uloží vedle jako „(ze zálohy)“.
 */
export async function restoreBackup(files: File[], step: Step): Promise<Restored> {
  const out: Restored = { projects: 0, templates: 0, known: 0 };
  cleaning.paused = true; // úklid by nové fotky bral jako nepoužité, dokud projekt není zapsaný
  try {
    for (const [n, file] of files.entries()) {
      const zip = await readZip(file).catch(() => { throw new BackupError(`Soubor „${file.name}“ není záloha ze Švenku, nebo je poškozený.`); });
      // po zabalení celé složky je záloha o úroveň níž
      const key = [...zip.keys()].find((k) => (k === INDEX || k.endsWith(`/${INDEX}`)) && !k.startsWith('__MACOSX')), root = key?.slice(0, -INDEX.length) ?? '';
      const index = key ? await zip.get(key)!().then((b) => b.text()).then((t) => JSON.parse(t) as Index).catch(() => null) : null;
      if (index?.app !== 'svenk' || !Array.isArray(index.projects) || !Array.isArray(index.assets)) throw new BackupError(`Soubor „${file.name}“ není záloha ze Švenku.`);
      if (index.v > VERSION) throw new BackupError('Záloha je z\u00a0novější verze appky. Zavři appku, otevři ji znovu a potvrď Obnovit.');
      const part = (name: string, type: string) => {
        const get = zip.get(root + name);
        if (!get) throw new BackupError(`V\u00a0záloze „${file.name}“ část souborů chybí.`);
        return get(type).catch((e: unknown) => { throw e instanceof TypeError ? new BackupError(`Záloha „${file.name}“ je poškozená, nejspíš se celá nestáhla.`) : e; });
      };
      for (const [i, note] of index.assets.entries()) {
        step((n + i / index.assets.length) / files.length);
        const { files: f, ...rest } = note;
        // předchozí obnova mohla skončit mezi fotkou a videem
        if (await hasAsset(note.id) && (!f.video || (await getAsset(note.id))?.video)) continue;
        const [full, prev] = [await part(f.full, note.type), await part(f.prev, note.prevType)], clip = f.video ? await part(f.video, f.video.endsWith('.mov') ? 'video/quicktime' : f.video.endsWith('.webm') ? 'video/webm' : 'video/mp4') : null;
        await putAsset({ ...rest, full: await full.arrayBuffer(), prev: await prev.arrayBuffer() });
        if (clip) {
          await putVideo(note.id, clip);
          if ((await getAsset(note.id))?.video?.size !== clip.size) throw new Error('video se nezapsalo celé');
        }
      }
      const here = await listProjects();
      for (const p of index.projects.filter(isProject)) {
        if (here.some((q) => same(p, q))) { out.known++; continue; }
        await putProject(here.some((q) => q.id === p.id) ? { ...p, id: uid(), name: `${p.name} (ze zálohy)` } : p);
        if (p.tpl) out.templates++; else out.projects++;
      }
    }
    void persist();
    return out;
  } finally { cleaning.paused = false; }
}

// ---------- kdy naposledy ----------

const KEY = 'svenk-zaloha';
export const markBackup = (): void => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* jen připomínka */ } };
export const lastBackup = (): number => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
