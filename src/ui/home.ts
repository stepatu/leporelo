import { accordionCanvas, strip } from '../accordion';
import { decode } from '../assets';
import { loadFonts } from '../fonts';
import { emptyDoc, frameH, framesLabel, FRAME_W, MAX_FRAMES, MIN_FRAMES, uid, type Doc, type Project, type Ratio } from '../model';
import { collectGarbage, deleteProject, listProjects, persist, putProject, type ProjectRec } from '../store';
import { TEMPLATES } from '../templates';
import { confirmSheet, h, icon, iconButton, segmented, sheet, stepper, toast } from './dom';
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
        icon('plus'), 'Nové leporelo'))));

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
    h('p', null, h('strong', null, 'Nejdřív si Leporelo přidej na plochu. '),
      'V\u00a0Safari otevři Sdílet (v\u00a0novém iOS pod třemi tečkami) a\u00a0zvol Přidat na plochu. Appka na ploše má vlastní úložiště, takže projekty založené tady se do ní nepřenesou.'));
}

function emptyState(): HTMLElement {
  const doc = TEMPLATES[1].build(4, '4:5');
  const s = strip(doc, 260, () => null);
  const c = accordionCanvas(s, s.width, s.height, 4, heightRatio('4:5'), 360, 130);
  c.setAttribute('aria-hidden', 'true');
  return h('div', { class: 'empty' }, c,
    h('h2', null, 'Jeden dlouhý pás, víc snímků'),
    h('p', null, 'Poskládej fotky přes hrany a\u00a0ulož je jako navazující carousel na Instagram. Fotky zůstávají v\u00a0telefonu.'));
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
          if (await confirmSheet('Smazat leporelo?', `„${p.name}“ zmizí i s fotkami, které v něm jsou. Originály v galerii zůstanou.`, 'Smazat')) {
            await done(deleteProject(p.id));
            void collectGarbage();
          }
        },
      }, icon('trash'), 'Smazat')),
  ]);
}

function newProject(count: number, open: (id: string) => void): void {
  let ratio: Ratio = '4:5';
  let frames = 5;
  const grid = h('div', { class: 'tpl-grid' });
  const options: { name: string; hint: string; build: (n: number, r: Ratio) => Doc }[] = [
    { name: 'Prázdné plátno', hint: 'Začni od nuly', build: (n, r) => emptyDoc(r, n) },
    ...TEMPLATES,
  ];

  const create = async (doc: Doc) => {
    const p: Project = { id: uid(), name: `Leporelo ${count + 1}`, created: Date.now(), updated: Date.now(), doc };
    try { await putProject(p); } catch { toast('Projekt se nepodařilo uložit. Zkontroluj volné místo v telefonu.'); return; }
    void persist();
    s.close();
    open(p.id);
  };

  let raf = 0;
  const draw = () => {
    raf = 0;
    grid.replaceChildren(...options.map((o) => {
      const n = frames;
      const doc = o.build(n, ratio);
      const st = strip(doc, 200, () => null);
      const c = accordionCanvas(st, st.width, st.height, n, heightRatio(ratio), 340, 104, 78);
      c.setAttribute('aria-hidden', 'true');
      st.width = 0;
      return h('button', { type: 'button', class: 'tpl', onclick: () => void create(o.build(frames, ratio)) },
        c, h('span', { class: 'tpl-name' }, o.name),
        h('span', { class: 'tpl-hint' }, o.hint));
    }));
  };
  const later = () => { raf ||= requestAnimationFrame(draw); };

  const format = segmented<Ratio>('Formát snímku', [
    { v: '4:5', t: '4:5 na výšku' }, { v: '1:1', t: '1:1 čtverec' },
  ], ratio, (r) => { ratio = r; later(); });
  const steps = stepper('Počet snímků', frames, MIN_FRAMES, MAX_FRAMES, framesLabel, (n) => { frames = n; later(); });

  const s = sheet('Nové leporelo', [
    h('div', { class: 'opts' }, format.el, steps.el),
    h('h3', null, 'Vyber začátek'),
    grid,
  ], { full: true });
  draw();
}
