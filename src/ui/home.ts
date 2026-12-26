import { accordionCanvas, strip } from '../accordion';
import { decode } from '../assets';
import { loadFonts } from '../fonts';
import { layoutFrame, setGrid } from '../grid';
import { emptyDoc, frameH, framesLabel, FRAME_W, uid, type Doc, type Project, type Ratio } from '../model';
import { collectGarbage, deleteProject, listProjects, persist, putProject, type ProjectRec } from '../store';
import { confirmSheet, h, icon, iconButton, sheet, toast } from './dom';
import { formatPicker } from './format-picker';
import { layoutPic } from './layout-sheet';
import { isIOS, isStandalone } from './platform';

const heightRatio = (r: Ratio): number => frameH(r) / FRAME_W;

export function wordmark(): HTMLElement {
  return h('h1', { class: 'wordmark', aria: { label: 'Leporelo' } },
    ...['Le', 'po', 're', 'lo'].map((s) => h('span', { aria: { hidden: 'true' } }, s)));
}

function when(t: number): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(new Date(t))) / 86_400_000);
  if (diff <= 0) return 'dnes';
  if (diff === 1) return 'včera';
  if (diff < 5) return `před ${diff} dny`;
  return new Date(t).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
}

export async function renderHome(root: HTMLElement, open: (id: string) => void): Promise<void> {
  await loadFonts();
  const list = h('ul', { class: 'cards' });
  const scroller = h('main', { class: 'home-scroll' });
  root.replaceChildren(h('div', { class: 'home' },
    scroller,
    h('footer', { class: 'home-foot' },
      h('button', { type: 'button', class: 'btn btn-main btn-big', onclick: () => newProject(projects.length, open) },
        icon('plus'), 'Nový projekt'))));

  let projects: ProjectRec[] = [];
  const refresh = async () => {
    projects = await listProjects();
    const kids: Node[] = [wordmark()];
    if (isIOS && !isStandalone()) kids.push(installHint());
    if (projects.length) {
      list.replaceChildren(...(await Promise.all(projects.map((p) => card(p, open, refresh)))));
      kids.push(list);
    } else kids.push(emptyState());
    scroller.replaceChildren(...kids);
  };
  try {
    await refresh();
    void collectGarbage().catch(() => undefined);
  } catch {
    scroller.replaceChildren(wordmark(), h('div', { class: 'empty' },
      h('h2', null, 'Úložiště není dostupné'),
      h('p', null, 'Prohlížeč nedovolil uložit projekty. V\u00a0Safari vypni anonymní panel a otevři appku znovu.')));
  }
}

function installHint(): HTMLElement {
  return h('aside', { class: 'hint' }, icon('save'),
    h('p', null, h('strong', null, 'Nejdřív si appku přidej na plochu. '),
      'V\u00a0Safari otevři Sdílet (v\u00a0novém iOS pod třemi tečkami) a\u00a0zvol Přidat na plochu. Appka na ploše má vlastní úložiště, takže projekty založené tady se do ní nepřenesou.'));
}

/** Ukázka na prázdné úvodní obrazovce: čtyři snímky s různým rozvržením. */
function demo(): Doc {
  const tints = ['#E5412B', '#0F3B45', '#F0B429', '#3F7C85', '#F08E7E', '#24596A', '#A9D3C8'];
  let doc: Doc = { ...emptyDoc('3:4', 4), bg: '#FAFBFA' }, i = 0;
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
  const c = accordionCanvas(s, s.width, s.height, 4, heightRatio('3:4'), 360, 136);
  c.setAttribute('aria-hidden', 'true');
  return h('div', { class: 'empty' }, c,
    h('h2', null, 'Víc fotek na snímek, víc snímků v\u00a0řadě'),
    h('p', null, 'Vyber fotky, appka je rozloží a\u00a0ty si je upravíš. Hotové snímky uložíš jako carousel na Instagram. Fotky zůstávají v\u00a0telefonu.'));
}

async function card(p: ProjectRec, open: (id: string) => void, refresh: () => Promise<void>): Promise<HTMLElement> {
  const { doc } = p;
  let pic: Node | null = null;
  if (p.thumb) {
    try {
      const { img, free } = await decode(new Blob([p.thumb], { type: 'image/jpeg' }));
      const c = accordionCanvas(img, img.naturalWidth, img.naturalHeight, doc.frames, heightRatio(doc.ratio), 340, 118, 86);
      c.setAttribute('aria-hidden', 'true');
      free();
      pic = c;
    } catch { /* karta bude bez obrázku */ }
  }
  return h('li', { class: 'card' },
    h('button', { type: 'button', class: 'card-open', onclick: () => open(p.id) },
      pic ?? h('span', { class: 'card-blank' }),
      h('span', { class: 'card-name' }, p.name),
      h('span', { class: 'card-meta' }, `${framesLabel(doc.frames)}, ${doc.ratio}, ${when(p.updated)}`)),
    iconButton('more', `Možnosti: ${p.name}`, () => projectMenu(p, refresh), 'card-more'));
}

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
        onclick: () => void done(putProject({ ...p, id: uid(), name: `${p.name} (kopie)`, created: Date.now(), updated: Date.now() })),
      }, icon('duplicate'), 'Duplikovat'),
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

function newProject(count: number, open: (id: string) => void): void {
  let busy = false;
  const create = async (ratio: Ratio) => {
    if (busy) return;
    busy = true;
    const p: Project = { id: uid(), name: `Projekt ${count + 1}`, created: Date.now(), updated: Date.now(), doc: emptyDoc(ratio, 1) };
    try { await putProject(p); } catch { busy = false; toast('Projekt se nepodařilo uložit. Zkontroluj volné místo v telefonu.'); return; }
    void persist();
    s.close();
    open(p.id);
  };
  /** Karta ve skutečném poměru stran s náznakem příspěvku nebo Story. */
  const card = (ratio: Ratio, title: string, src: string, story: boolean) =>
    h('button', { type: 'button', class: `start${story ? ' start-story' : ''}`, onclick: () => void create(ratio) },
      h('span', { class: 'start-art', style: `aspect-ratio:${FRAME_W}/${frameH(ratio)}` },
        layoutPic(src, ratio, 150), h('i', { class: 'start-top' }), h('i', { class: 'start-bottom' })),
      h('strong', null, title), h('span', null, ratio));
  const other: HTMLElement = h('button', { type: 'button', class: 'start start-other', onclick: () => body.replaceChildren(formatPicker(null, (r) => void create(r))) },
    h('span', { class: 'start-art' }, icon('format', 28)), h('strong', null, 'Jiné'), h('span', null, '4:5, 1:1, na\u00a0šířku'));
  const body: HTMLElement = h('div', null, h('div', { class: 'starts' },
    card('3:4', 'Příspěvek', 'r(1,1,c(1,1))', false), card('9:16', 'Story', 'r(2,1)', true), other));
  const s = sheet('Nový projekt', [body]);
}
