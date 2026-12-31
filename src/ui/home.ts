import { panPic, strip } from '../strip';
import { dropPreviews } from '../assets';
import { loadFonts } from '../fonts';
import { layoutFrame, setGrid } from '../grid';
import { emptyDoc, frameH, framesLabel, FRAME_W, uid, plural, type Doc, type PhotoLayer, type Project, type Ratio } from '../model';
import { collectGarbage, deleteProject, listProjects, persist, putCover, putProject, type ProjectRec } from '../store';
import { backupSheet } from './backup-sheet';
import { confirmSheet, dispose, h, icon, iconButton, sheet, toast, segmented } from './dom';
import { formatPicker } from './format-picker';
import { coverFromStore } from '../cover';
import { grainJobs } from '../effects';
import { drawSlice } from '../render';
import { fromTemplate, ownTemplate, saveTemplate, TEMPLATES, type Template } from '../templates';
import { normalize, withoutPhotos } from '../ops';
import { layoutPic } from './layout-sheet';
import { isIOS, isStandalone } from './platform';
import { sortable } from './sort';

const heightRatio = (r: Ratio): number => frameH(r) / FRAME_W;

export function wordmark(): HTMLElement {
  return h('h1', { class: 'wordmark' }, h('img', { src: './icons/svenk.svg', alt: '', width: 54, height: 54 }), 'Švenk');
}

function when(t: number): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(new Date(t))) / 86_400_000);
  if (diff <= 0) return 'dnes';
  if (diff === 1) return 'včera';
  if (diff < 5) return `před ${diff} dny`;
  return new Date(t).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
}

type Folder = 'projekty' | 'sablony';
let folder: Folder = 'projekty';

/** Obrázky na dlaždicích. Kreslí je prohlížeč, takže v paměti drží jen ty, které jsou vidět. */
const faces = new Map<string, { at: number; img: HTMLImageElement }>();
function face(id: string, at: number, bytes: ArrayBuffer): HTMLImageElement {
  const hit = faces.get(id);
  if (hit?.at === at) return hit.img;
  forget(id);
  const img = h('img', { alt: '', draggable: false, src: URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) });
  faces.set(id, { at, img });
  return img;
}
function forget(id: string): void {
  const f = faces.get(id);
  if (f) URL.revokeObjectURL(f.img.src);
  faces.delete(id);
}

export async function renderHome(root: HTMLElement, go: (id: string) => void): Promise<void> {
  const open = (id: string) => {
    missing = [];
    go(id);
    for (const f of [...faces.keys()]) forget(f);
  };
  await loadFonts();
  const list = h('ul', { class: 'cards' });
  const scroller = h('main', { class: 'home-scroll' });
  root.replaceChildren(h('div', { class: 'home' },
    scroller,
    h('footer', { class: 'home-foot' },
      h('button', { type: 'button', class: 'btn btn-main btn-big', onclick: () => newProject(projects.length, open) },
        icon('plus'), 'Nový projekt'))));

  let projects: ProjectRec[] = [], mine: ProjectRec[] = [];
  const tabs = segmented<Folder>('Složka', [{ v: 'projekty', t: 'Projekty' }, { v: 'sablony', t: 'Šablony' }], folder, (v) => { folder = v; void refresh(); scroller.scrollTop = 0; });
  sortable(list, scroller, (items) => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    projects = items.flatMap((el) => byId.get(el.dataset.id!) ?? []);
    void Promise.all(projects.map((p, i) => { p.order = i; return putProject(p); })).catch(() => toast('Pořadí se nepodařilo uložit.'));
  });
  const refresh = async () => {
    // co ještě nemá ruční pořadí, je nahoře; ostatní drží místo, i když se upraví
    const all = await listProjects();
    mine = all.filter((p) => p.tpl);
    projects = all.filter((p) => !p.tpl).sort((a, b) => (a.order ?? -1) - (b.order ?? -1));
    const alive = new Set(projects.map((p) => p.id));
    for (const id of [...faces.keys()]) if (!alive.has(id)) forget(id);
    dispose(scroller);
    const kids: Node[] = [h('div', { class: 'home-top' }, wordmark(), h('button', { type: 'button', class: 'link', onclick: () => backupSheet([...projects, ...mine], refresh) }, 'Záloha')), h('div', { class: 'home-tabs' }, tabs.el)];
    if (isIOS && !isStandalone()) kids.push(installHint());
    missing = [];
    if (folder === 'sablony') kids.push(templateFolder(mine, projects.length, open, refresh));
    else if (projects.length) {
      list.replaceChildren(...projects.map((p) => card(p, open, refresh)));
      const todo = missing;
      void (async () => {
        for (const job of todo) {
          if (todo !== missing) return;
          await job().catch(() => undefined);
          // fotky po každém projektu ven, jinak by se jich v paměti sešly stovky; otevřený editor už má svoje
          if (todo === missing) dropPreviews();
        }
      })();
      kids.push(list);
    } else kids.push(emptyState());
    scroller.replaceChildren(...kids);
  };
  try {
    await refresh();
    void collectGarbage().catch(() => undefined);
    warmUp(scroller, projects);
  } catch {
    scroller.replaceChildren(wordmark(), h('div', { class: 'empty' },
      h('h2', null, 'Úložiště není dostupné'),
      h('p', null, 'Prohlížeč nedovolil uložit projekty. V\u00a0Safari vypni anonymní panel a otevři appku znovu.')));
  }
}

/** V klidu připraví zrno pro nejbližší projekty, aby na něj nečekalo první otevření. */
function warmUp(scroller: HTMLElement, projects: ProjectRec[]): void {
  const jobs = grainJobs(projects.slice(0, 12).flatMap((p) => p.doc.layers.filter((l) => l.type === 'photo' && l.asset) as PhotoLayer[]));
  let busy = 0;
  for (const t of ['pointerdown', 'scroll']) scroller.addEventListener(t, () => { busy = Date.now(); }, { passive: true, capture: true });
  const next = () => {
    if (!jobs.length || !scroller.isConnected) return;
    if (Date.now() - busy > 600) jobs.shift()!();
    setTimeout(next, 250);
  };
  setTimeout(next, 500);
}

function installHint(): HTMLElement {
  return h('aside', { class: 'hint' }, icon('share'),
    h('p', null, h('strong', null, 'Nejdřív si appku přidej na plochu. '),
      'V\u00a0Safari otevři Sdílet (v\u00a0novém iOS pod třemi tečkami) a\u00a0zvol Přidat na plochu. Appka na ploše má vlastní úložiště, takže projekty založené tady se do ní nepřenesou.'));
}

/** Ukázka na prázdné úvodní obrazovce: čtyři snímky s různým rozvržením. */
function demo(): Doc {
  const tints = ['#FF4B2B', '#3A1D8A', '#FFC23D', '#7C54F0', '#FF8A6B', '#5B34C9', '#A58BFF'];
  let doc: Doc = { ...emptyDoc('3:4', 4), bg: '#FFFFFF' }, i = 0;
  for (const [f, src] of ['r(1,1,c(1,1))', 'r(3,2*c(1,1))', 'c(1,r(1,1,1))', 'r(c(1,1),1,c(1,1))'].entries()) {
    doc = layoutFrame(doc, f, [], src);
    const g = doc.grids[f];
    doc = setGrid(doc, { ...g, gap: 26, margin: 0 });
    doc = { ...doc, layers: doc.layers.map((l) => (l.type === 'photo' && l.grid === g.id ? { ...l, tint: tints[i++ % 7] } : l)) };
  }
  return doc;
}

function emptyState(): HTMLElement {
  const s = strip(demo(), 280, () => null);
  const c = panPic(s, s.width, s.height, 4, heightRatio('3:4'), 353, 150);
  s.width = 0;
  c.setAttribute('aria-hidden', 'true');
  return h('div', { class: 'empty' }, c,
    h('h2', null, 'Víc fotek na snímek, víc snímků v\u00a0řadě'),
    h('p', null, 'Vyber fotky, appka je rozloží a\u00a0ty si je upravíš. Hotové snímky uložíš jako carousel na Instagram. Fotky zůstávají v\u00a0telefonu.'));
}

/** Dlaždice v mřížce: čtverec z prvního snímku a nabídka v rohu. */
function card(p: ProjectRec, open: (id: string) => void, refresh: () => Promise<void>): HTMLElement {
  const pic = h('span', { class: 'card-pic' }), clips = p.doc.layers.some((l) => l.type === 'photo' && l.video);
  const show = (bytes: ArrayBuffer) => pic.replaceChildren(face(p.id, p.coverAt ?? 0, bytes));
  if (p.cover) show(p.cover);
  else missing.push(async () => {
    const cover = await coverFromStore(normalize(p.doc));
    await putCover(p.id, cover, p.updated);
    Object.assign(p, { cover, coverAt: p.updated });
    show(cover);
  });
  return h('li', { class: 'card', data: { id: p.id } },
    h('button', { type: 'button', class: 'card-open', aria: { label: `${p.name}, ${framesLabel(p.doc.frames)}, ${p.doc.ratio}, ${when(p.updated)}` }, onclick: () => open(p.id) },
      pic, h('span', { class: 'card-tag', aria: { hidden: 'true' } }, clips && icon('video', 14), p.doc.kind === 'reel' ? 'Reel' : String(p.doc.frames))),
    iconButton('more', `Možnosti: ${p.name}`, () => projectMenu(p, refresh), 'card-more'));
}
/** Náhledy, které projektům z dřívějška chybí; doplňují se postupně, aby úvod nečekal. */
let missing: (() => Promise<void>)[] = [];

function projectMenu(p: ProjectRec, refresh: () => Promise<void>): void {
  const done = async (work: Promise<unknown>) => {
    s.close();
    try { await work; } catch { toast('Nepodařilo se to uložit. Zkontroluj volné místo v telefonu.'); }
    await refresh();
  };
  const name = h('input', { type: 'text', class: 'field', value: p.name, maxLength: 60, enterKeyHint: 'done', aria: { label: 'Název' } });
  const rename = () => void done(putProject({ ...p, name: name.value.trim() || p.name }));
  const s = sheet(p.name, [
    h('form', { class: 'inline-form', onsubmit: (e: Event) => { e.preventDefault(); rename(); } },
      name, h('button', { type: 'submit', class: 'btn' }, 'Přejmenovat')),
    h('div', { class: 'menu' },
      h('button', {
        type: 'button',
        onclick: () => void done(putProject({ ...p, id: uid(), order: undefined, name: `${p.name} (kopie)`, created: Date.now(), updated: Date.now() })),
      }, icon('duplicate'), 'Duplikovat s\u00a0fotkami'),
      h('button', {
        type: 'button',
        onclick: () => void done(putProject({ ...p, id: uid(), order: undefined, name: `${p.name} (bez fotek)`, created: Date.now(), updated: Date.now(), doc: withoutPhotos(p.doc), cover: undefined, coverAt: undefined })),
      }, icon('layout'), 'Duplikovat bez fotek'),
      h('button', {
        type: 'button',
        onclick: () => void done(saveTemplate(p.name, p.doc)).then(() => toast('Uloženo mezi šablony')),
      }, icon('layers'), 'Uložit jako šablonu'),
      h('button', { type: 'button', onclick: () => { s.close(); backupSheet([p], refresh, p); } }, icon('save'), 'Zálohovat do souboru'),
      h('button', {
        type: 'button', class: 'danger',
        onclick: async () => {
          s.close();
          if (await confirmSheet('Smazat projekt?', `„${p.name}“ zmizí i s fotkami, které v něm jsou. Originály v galerii zůstanou.`, 'Smazat')) {
            await done(deleteProject(p.id));
            void collectGarbage();
          }
        },
      }, icon('trash'), 'Smazat')),
  ]);
}

let busy = false;
async function create(count: number, open: (id: string) => void, ratio: Ratio, kind: NonNullable<Doc['kind']>, from?: Template): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const now = Date.now(), p: Project = { id: uid(), name: from?.name ?? `Projekt ${count + 1}`, created: now, updated: now, doc: from ? await fromTemplate(from) : { ...emptyDoc(ratio, 1), kind } };
    await putProject(p);
    void persist();
    document.querySelector<HTMLDialogElement>('dialog.sheet[open]')?.close();
    open(p.id);
    if (from) toast(`Klepni na místo pro fotku a\u00a0vyber jich klidně ${from.photos} najednou, rozmístí se samy.`, { ms: 9000, brief: true });
  } catch { toast('Projekt se nepodařilo uložit. Zkontroluj volné místo v\u00a0telefonu.'); } finally { busy = false; }
}

const isStory = (t: Template): boolean => t.ratio === '9:16';
function templateCard(t: Template, use: () => void, remove?: () => Promise<void>): HTMLElement {
  const c = h('canvas', { width: 0, height: 0 }), label = `${framesLabel(t.frames)}, ${plural(t.photos, 'fotka', 'fotky', 'fotek')}`;
  void fromTemplate(t).then((doc) => {
    const n = Math.min(4.6, t.frames), k = (isStory(t) ? 420 : 240) / frameH(t.ratio);
    c.width = Math.round(n * FRAME_W * k);
    c.height = Math.round(frameH(t.ratio) * k);
    c.style.aspectRatio = `${c.width} / ${c.height}`;
    drawSlice(c.getContext('2d')!, doc, () => null, 0, n * FRAME_W, k);
  });
  return h('div', { class: `tpl-box${!isStory(t) || t.frames > 1 ? ' tpl-wide' : ''}` },
    h('button', { type: 'button', class: 'tpl', aria: { label: `Šablona ${t.name}` }, onclick: use }, c, h('strong', null, t.name), h('span', null, label)),
    remove && iconButton('trash', `Smazat šablonu ${t.name}`, async () => {
      if (await confirmSheet('Smazat šablonu?', `„${t.name}“ zmizí ze šablon. Projekty, které z\u00a0ní vznikly, zůstanou.`, 'Smazat')) await remove();
    }, 'tpl-del'));
}

/** Složka se šablonami: vlastní jsou v každém oddílu první. */
function templateFolder(mine: ProjectRec[], count: number, open: (id: string) => void, refresh: () => Promise<void>): HTMLElement {
  const own = mine.map(ownTemplate), part = (title: string, fits: (t: Template) => boolean) => {
    const cards = [
      ...own.filter(fits).map((t) => templateCard(t, () => void create(count, open, t.ratio, isStory(t) ? 'story' : 'post', t), async () => { await deleteProject(t.id); await refresh(); })),
      ...TEMPLATES.filter(fits).map((t) => templateCard(t, () => void create(count, open, t.ratio, isStory(t) ? 'story' : 'post', t))),
    ];
    return h('section', null, h('h2', { class: 'tpl-head' }, title), h('div', { class: 'tpls' }, ...cards));
  };
  return h('div', { class: 'tpl-folder' }, part('Příspěvek', (t) => !isStory(t)), part('Story', isStory),
    h('p', { class: 'note' }, 'Vlastní šablonu uložíš v\u00a0nabídce ••• u\u00a0projektu.'));
}

function newProject(count: number, open: (id: string) => void): void {
  /** Karta ve skutečném poměru stran s náznakem příspěvku, Story nebo Reelu. */
  const kinds: [Ratio, NonNullable<Doc['kind']>, string, string][] = [['3:4', 'post', 'Příspěvek', 'r(1,1,c(1,1))'], ['9:16', 'story', 'Story', 'r(2,1)'], ['9:16', 'reel', 'Reel', '1']];
  const cards = kinds.map(([ratio, kind, title, src]) => h('button', { type: 'button', class: `start start-${kind}`, onclick: () => void create(count, open, ratio, kind) },
    h('span', { class: 'start-art', style: `aspect-ratio:${FRAME_W}/${frameH(ratio)}` }, layoutPic(src, ratio, 150), h('i', { class: 'start-top' }), h('i', { class: 'start-bottom' })),
    h('strong', null, title), h('span', null, ratio)));
  const other = h('button', { type: 'button', class: 'start start-other', onclick: () => body.replaceChildren(formatPicker(null, (r) => void create(count, open, r, 'post'))) },
    h('span', { class: 'start-art' }, icon('format', 26)), h('strong', null, 'Jiné'), h('span', null, '4:5, 1:1, na\u00a0šířku'));
  const body: HTMLElement = h('div', null, h('div', { class: 'starts' }, ...cards, other));
  sheet('Nový projekt', [body]);
}
