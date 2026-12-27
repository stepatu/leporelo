import { panPic, strip } from '../strip';
import { decode } from '../assets';
import { loadFonts } from '../fonts';
import { layoutFrame, setGrid } from '../grid';
import { emptyDoc, frameH, framesLabel, FRAME_W, uid, plural, type Doc, type Project, type Ratio } from '../model';
import { collectGarbage, deleteProject, listProjects, persist, putProject, type ProjectRec } from '../store';
import { confirmSheet, h, icon, iconButton, sheet, toast } from './dom';
import { formatPicker } from './format-picker';
import { coverFromStore } from '../cover';
import { drawSlice } from '../render';
import { fromTemplate, ownTemplate, saveTemplate, TEMPLATES, type Template } from '../templates';
import { normalize, withoutPhotos } from '../ops';
import { layoutPic } from './layout-sheet';
import { isIOS, isStandalone } from './platform';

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
    projects = (await listProjects()).filter((p) => !p.tpl);
    const kids: Node[] = [wordmark()];
    if (isIOS && !isStandalone()) kids.push(installHint());
    if (projects.length) {
      missing = [];
      list.replaceChildren(...projects.map((p) => card(p, open, refresh)));
      const todo = missing;
      void (async () => { for (const job of todo) if (todo === missing) await job().catch(() => undefined); })();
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
  c.setAttribute('aria-hidden', 'true');
  return h('div', { class: 'empty' }, c,
    h('h2', null, 'Víc fotek na snímek, víc snímků v\u00a0řadě'),
    h('p', null, 'Vyber fotky, appka je rozloží a\u00a0ty si je upravíš. Hotové snímky uložíš jako carousel na Instagram. Fotky zůstávají v\u00a0telefonu.'));
}

/** Dlaždice v mřížce: čtverec z prvního snímku a nabídka v rohu. */
function card(p: ProjectRec, open: (id: string) => void, refresh: () => Promise<void>): HTMLElement {
  const pic = h('span', { class: 'card-pic' }), clips = p.doc.layers.some((l) => l.type === 'photo' && l.video);
  const show = async (bytes: ArrayBuffer) => {
    const { img, free } = await decode(new Blob([bytes], { type: 'image/jpeg' })), c = h('canvas', { width: img.naturalWidth, height: img.naturalHeight });
    c.getContext('2d')!.drawImage(img, 0, 0);
    c.setAttribute('aria-hidden', 'true');
    free();
    pic.replaceChildren(c);
  };
  if (p.cover) void show(p.cover).catch(() => undefined);
  else missing.push(async () => { const cover = await coverFromStore(normalize(p.doc)); await putProject({ ...p, cover, coverAt: p.updated }); await show(cover); });
  return h('li', { class: 'card' },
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
        onclick: () => void done(putProject({ ...p, id: uid(), name: `${p.name} (kopie)`, created: Date.now(), updated: Date.now() })),
      }, icon('duplicate'), 'Duplikovat s\u00a0fotkami'),
      h('button', {
        type: 'button',
        onclick: () => void done(putProject({ ...p, id: uid(), name: `${p.name} (bez fotek)`, created: Date.now(), updated: Date.now(), doc: withoutPhotos(p.doc), cover: undefined, coverAt: undefined })),
      }, icon('layout'), 'Duplikovat bez fotek'),
      h('button', {
        type: 'button',
        onclick: () => void done(saveTemplate(p.name, p.doc)).then(() => toast('Uloženo do šablon, najdeš ji v\u00a0Novém projektu')),
      }, icon('save'), 'Uložit jako šablonu'),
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
  const create = async (ratio: Ratio, kind: NonNullable<Doc['kind']>, from?: Template) => {
    if (busy) return;
    busy = true;
    const p: Project = { id: uid(), name: from?.name ?? `Projekt ${count + 1}`, created: Date.now(), updated: Date.now(), doc: from ? await fromTemplate(from) : { ...emptyDoc(ratio, 1), kind } };
    try { await putProject(p); } catch { busy = false; toast('Projekt se nepodařilo uložit. Zkontroluj volné místo v telefonu.'); return; }
    void persist();
    s.close();
    open(p.id);
    if (from) toast(`Klepni na místo pro fotku a\u00a0vyber jich klidně ${from.photos} najednou, rozmístí se samy.`, { ms: 9000, brief: true });
  };
  /** Karta ve skutečném poměru stran s náznakem příspěvku, Story nebo Reelu. */
  const kinds: [Ratio, NonNullable<Doc['kind']>, string, string][] = [['3:4', 'post', 'Příspěvek', 'r(1,1,c(1,1))'], ['9:16', 'story', 'Story', 'r(2,1)'], ['9:16', 'reel', 'Reel', '1']];
  const cards = kinds.map(([ratio, kind, title, src]) => h('button', { type: 'button', class: `start start-${kind}`, onclick: () => void create(ratio, kind) },
    h('span', { class: 'start-art', style: `aspect-ratio:${FRAME_W}/${frameH(ratio)}` }, layoutPic(src, ratio, 150), h('i', { class: 'start-top' }), h('i', { class: 'start-bottom' })),
    h('strong', null, title), h('span', null, ratio)));
  const other = h('button', { type: 'button', class: 'start start-other', onclick: () => body.replaceChildren(formatPicker(null, (r) => void create(r, 'post'))) },
    h('span', { class: 'start-art' }, icon('format', 26)), h('strong', null, 'Jiné'), h('span', null, '4:5, 1:1, na\u00a0šířku'));
  const card = (t: Template, mine = false) => {
    const c = h('canvas', { width: 0, height: 0 }), label = `${framesLabel(t.frames)}, ${plural(t.photos, 'fotka', 'fotky', 'fotek')}`;
    void fromTemplate(t).then((doc) => {
      const n = Math.min(4.6, t.frames), k = (t.frames > 1 ? 240 : 420) / frameH(t.ratio);
      c.width = Math.round(n * FRAME_W * k);
      c.height = Math.round(frameH(t.ratio) * k);
      c.style.aspectRatio = `${c.width} / ${c.height}`;
      drawSlice(c.getContext('2d')!, doc, () => null, 0, n * FRAME_W, k);
    });
    const open = h('button', { type: 'button', class: 'tpl', aria: { label: `Šablona ${t.name}` }, onclick: () => void create(t.ratio, t.ratio === '9:16' ? 'story' : 'post', t) }, c, h('strong', null, t.name), h('span', null, label));
    const box = h('div', { class: `tpl-box${t.frames > 1 ? ' tpl-wide' : ''}` }, open, mine && iconButton('trash', `Smazat šablonu ${t.name}`, async () => {
      if (!(await confirmSheet('Smazat šablonu?', `„${t.name}“ zmizí ze šablon. Projekty, které z\u00a0ní vznikly, zůstanou.`, 'Smazat'))) return;
      await deleteProject(t.id);
      box.remove();
    }, 'tpl-del'));
    return box;
  };
  const own = h('div');
  void listProjects().then((all) => {
    const mine = all.filter((p) => p.tpl);
    if (mine.length) own.append(h('h3', { class: 'tpl-head' }, 'Moje šablony'), h('div', { class: 'tpls' }, ...mine.map((p) => card(ownTemplate(p), true))));
  });
  const body: HTMLElement = h('div', null, h('div', { class: 'starts' }, ...cards, other), own, h('h3', { class: 'tpl-head' }, 'Šablony'), h('div', { class: 'tpls' }, ...TEMPLATES.map((t) => card(t))));
  const s = sheet('Nový projekt', [body]);
}
