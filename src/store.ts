import type { Project } from './model';

/**
 * IndexedDB. Obrázky ukládáme jako ArrayBuffer (ne Blob) – WebKit měl
 * opakovaně potíže s Bloby, které po restartu nešly přečíst.
 */
export interface AssetRec {
  id: string;
  w: number;
  h: number;
  created: number;
  /** kdy byla fotka nebo video pořízené, místní čas RRRR-MM-DDTHH:MM */
  taken?: string;
  type: string;
  full: ArrayBuffer;
  prevType: string;
  prev: ArrayBuffer;
  /** původní soubor videa; na rozdíl od fotek zůstává na disku a nečte se celý do paměti */
  video?: Blob;
  /** pracovní kopie ve Full HD, nebo příznak, že ji video nepotřebuje */
  light?: Blob;
  easy?: boolean;
}

export interface ProjectRec extends Project {
  /** první snímek jako čtvercový JPEG pro úvodní obrazovku */
  cover?: ArrayBuffer;
  /** ruční pořadí na úvodní obrazovce; bez něj jsou nové a naposledy upravené první */
  order?: number;
  /** vlastní šablona; mezi projekty se neukazuje */
  tpl?: boolean;
  /** `updated` v okamžiku, kdy náhled vznikl; jinak je zastaralý */
  coverAt?: number;
}

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('leporelo', 1) /* původní název appky; změna by smazala projekty */;
    r.onupgradeneeded = () => {
      r.result.createObjectStore('projects', { keyPath: 'id' });
      r.result.createObjectStore('assets', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      const db = r.result;
      // iOS může spojení při uspání appky zavřít; příště se otevře znovu
      db.onclose = () => { dbp = null; };
      db.onversionchange = () => { db.close(); dbp = null; };
      resolve(db);
    };
    r.onerror = () => { dbp = null; reject(r.error); };
  });
  return dbp;
}

type StoreName = 'projects' | 'assets';

async function run<T>(
  stores: StoreName | StoreName[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest<T> | void, retry = true,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const req = fn(tx);
      tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
      tx.onerror = () => reject(tx.error ?? new DOMException('Zápis selhal', 'UnknownError'));
      tx.onabort = () => reject(tx.error ?? new DOMException('Zápis byl přerušen', 'AbortError'));
    });
  } catch (e) {
    if (retry && e instanceof DOMException && e.name === 'InvalidStateError') {
      dbp = null;
      return run(stores, mode, fn, false);
    }
    throw e;
  }
}

export const putProject = (p: ProjectRec) => run('projects', 'readwrite', (tx) => { tx.objectStore('projects').put(p); });
export const getProject = (id: string) =>
  run<ProjectRec | undefined>('projects', 'readonly', (tx) => tx.objectStore('projects').get(id));
export const listProjects = async (): Promise<ProjectRec[]> =>
  (await run<ProjectRec[]>('projects', 'readonly', (tx) => tx.objectStore('projects').getAll()))
    .sort((a, b) => b.updated - a.updated);

/** Uloží jen náhled; projekt mezitím mohl někdo přejmenovat nebo upravit. */
export const putCover = (id: string, cover: ArrayBuffer, coverAt: number): Promise<void> => run<void>('projects', 'readwrite', (tx) => {
  const st = tx.objectStore('projects'), q = st.get(id);
  q.onsuccess = () => { if (q.result) st.put({ ...q.result, cover, coverAt }); };
});

export const putAsset = (a: AssetRec) => run('assets', 'readwrite', (tx) => { tx.objectStore('assets').put(a); });
export async function getAsset(id: string): Promise<AssetRec | undefined> {
  const rec = await run<(Omit<AssetRec, 'video' | 'light'> & { video?: Blob | ArrayBuffer; light?: Blob | ArrayBuffer }) | undefined>('assets', 'readonly', (tx) => tx.objectStore('assets').get(id));
  if (!rec) return undefined;
  const file = (b: Blob | ArrayBuffer | undefined) => (b instanceof ArrayBuffer ? new Blob([b], { type: 'video/mp4' }) : b);
  return { ...rec, video: file(rec.video), light: file(rec.light) };
}

/** Doplní údaje k uloženému záznamu. Čte a zapisuje v jednom kroku, aby se souběžné zápisy nepřepsaly. */
const extend = (id: string, extra: object): Promise<void> => run<void>('assets', 'readwrite', (tx) => {
  const st = tx.objectStore('assets'), q = st.get(id);
  q.onsuccess = () => { if (q.result) st.put({ ...q.result, ...extra }); };
});

/** Soubor jako takový; kde to Safari nedovolí (třeba v anonymním panelu), uloží se jeho bajty. */
async function attach(id: string, key: 'video' | 'light', file: Blob): Promise<void> {
  try { await extend(id, { [key]: file }); } catch (e) {
    if ((e instanceof DOMException && e.name === 'QuotaExceededError') || file.size > 400e6) throw e;
    await extend(id, { [key]: await file.arrayBuffer() });
  }
}
export const putVideo = (id: string, file: Blob): Promise<void> => attach(id, 'video', file);
/** Pracovní kopie videa; `null` = není potřeba. */
export const putLight = (id: string, light: Blob | null): Promise<void> => (light ? attach(id, 'light', light) : extend(id, { easy: true }));

export function assetsOf(p: Project): string[] {
  return p.doc.layers.flatMap((l) => (l.type === 'photo' && l.asset ? [l.asset] : []));
}

/** Je fotka uložená? Bez načítání celého záznamu. */
export const hasAsset = async (id: string): Promise<boolean> =>
  (await run<IDBValidKey | undefined>('assets', 'readonly', (tx) => tx.objectStore('assets').getKey(id))) !== undefined;

/** Při obnově ze zálohy se neuklízí. */
export const cleaning = { paused: false };
/**
 * Smaže fotky, které už žádný projekt nepoužívá. Čerstvé vynechá: mohly se
 * právě načíst do projektu, který se ještě nestihl uložit.
 */
export async function collectGarbage(): Promise<number> {
  if (cleaning.paused) return 0;
  const used = new Set((await listProjects()).flatMap(assetsOf));
  const keys = await run<IDBValidKey[]>('assets', 'readonly', (tx) => tx.objectStore('assets').getAllKeys());
  const recent = Date.now() - 10 * 60_000;
  const dead = keys.map(String).filter((k) => !used.has(k) && createdAt(k) < recent);
  if (dead.length && !cleaning.paused) {
    await run('assets', 'readwrite', (tx) => { for (const k of dead) tx.objectStore('assets').delete(k); });
  }
  return dead.length;
}

/** Identifikátor začíná časem vzniku (viz `uid`). */
const createdAt = (id: string): number => parseInt(id.slice(0, 8), 36);

export const deleteProject = (id: string) =>
  run('projects', 'readwrite', (tx) => { tx.objectStore('projects').delete(id); });

/** Požádá prohlížeč, aby data sám nemazal. */
export async function persist(): Promise<void> {
  try { await navigator.storage?.persist?.(); } catch { /* nevadí */ }
}
