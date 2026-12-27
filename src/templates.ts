/** Hotová rozvržení celého carouselu s prázdnými místy pro fotky. */
import { edgeOf, withCaption } from './edges';
import { loadFonts } from './fonts';
import { emptySlot, gridAt, layoutFrame, leaves } from './grid';
import { emptyDoc, frameH, FRAME_W, newText, uid, type Doc, type PhotoLayer, type Ratio, type TextLayer } from './model';
import { fontsOf, normalize, withoutPhotos } from './ops';
import { sizeOf } from './render';
import { putProject, type ProjectRec } from './store';

export interface Template { id: string; name: string; ratio: Ratio; frames: number; photos: number; make: () => Doc | Promise<Doc> }

const LOOK = { flt: { id: 'cesty', k: 1 } };

/** Volné místo pro fotku; `x`, `y` je střed. */
const slot = (x: number, y: number, w: number, h: number, extra: Partial<PhotoLayer> = {}): PhotoLayer => ({ ...emptySlot(), ...LOOK, x, y, w, h, ...extra });

function analog(): Doc {
  const H = frameH('4:5'), film = { frm: { id: 'stredni', k: 1 } };
  let doc: Doc = { ...emptyDoc('4:5', 11), kind: 'post', bg: '#0B1A18' };
  // čtvercová políčka filmu leží přes fotky na pozadí, první přechází z titulního snímku na druhý
  const cells: [number, string][] = [[0, '1'], [3, 'r(c(1,1),1)'], [4, '1'], [5, '1'], [6, 'r(c(1,1),c(1,1))'], [7, '1'], [8, 'r(c(1,1),c(1,1))'], [9, '1'], [10, 'r(c(1,2),c(2,1))']];
  for (const [f, src] of cells) doc = layoutFrame(doc, f, [], src);
  doc = { ...doc, layers: doc.layers.map((l, i) => (l.type === 'photo' ? { ...l, ...LOOK, tint: ['#8FA39A', '#A8B3A2', '#7E9793', '#B9B49C', '#9AA7B0'][i % 5] } : l)) };
  const wide = slot(2.5 * FRAME_W - FRAME_W / 2, H / 2, 2 * FRAME_W, H, { tint: '#6F8F83' });
  doc = { ...doc, layers: [...doc.layers, wide, slot(1327, 715, 711, 719, { ...film, tint: '#B7A98C' }), slot(5 * FRAME_W + 541, 676, 723, 730, { ...film, tint: '#B7A98C' })] };
  const title = (text: string, size: number, y: number) => {
    const t = { ...newText(doc, text, 0), font: 'cesta' as const, size, y, color: '#0F231F', align: 'left' as const, wrap: null };
    doc = { ...doc, layers: [...doc.layers, { ...t, x: 96 + sizeOf(t).w / 2 }] };
  };
  title('analog', 112, 146);
  title('z cest', 226, 300);
  return doc;
}

const text = (doc: Doc, t: string, x: number, y: number, o: Partial<TextLayer>): TextLayer => ({ ...newText(doc, t, 0), wrap: null, x, y, ...o });

/** Jedna fotka přes celý snímek a na ní pomačkaná instantní s popiskem. */
function moment(): Doc {
  const doc: Doc = { ...emptyDoc('9:16', 1), kind: 'story', bg: '#D9DEDC' }, a = -0.021, C = { x: 558, y: 872 };
  // popisek leží na papíru, proto se otáčí s ním
  const on = (x: number, y: number) => ({ x: C.x + x * Math.cos(a) - y * Math.sin(a), y: C.y + x * Math.sin(a) + y * Math.cos(a) });
  const words = [text(doc, 'Náš', 0, 0, { font: 'kniha', size: 37 }), text(doc, 'OKAMŽIK', 0, 0, { font: 'elite', size: 35 })].map((t) => ({ ...t, color: '#24242A', rot: a }));
  const right = 300, w1 = sizeOf(words[1]).w, w0 = sizeOf(words[0]).w;
  const line = Array.from({ length: 26 }, (_, i) => `M${4 + i * 11} 4h.01`).join('');
  return { ...doc, layers: [
    slot(540, 960, 1080, 1920, { flt: undefined, tint: '#9DB0A6' }),
    slot(C.x, C.y, 676, 832, { flt: undefined, tint: '#7F9CAE', rot: a, sh: 0.35, frm: { id: 'instant-pomackany', k: 1 } }),
    { ...words[1], ...on(right - w1 / 2, 344) }, { ...words[0], ...on(right - w1 - 12 - w0 / 2, 342) },
    { id: uid(), type: 'shape', kind: 'path', d: line, vw: 283, vh: 8, w: 283, h: 8, stroke: 4.5, color: '#24242A', rot: a, ...on(right - 141, 382) },
  ] };
}

/** Tři úzké instantní fotky pod sebou na fotce v pozadí. */
function three(): Doc {
  const doc: Doc = { ...emptyDoc('9:16', 1), kind: 'story', bg: '#E8A04A' };
  return { ...doc, layers: [
    slot(540, 960, 1080, 1920, { flt: undefined, tint: '#E2A35A' }),
    ...[322, 960, 1598].map((y, i) => slot(540, y, 376, 596, { flt: undefined, tint: ['#8FB3CC', '#A7C4D2', '#C9B79A'][i], sh: 0.22, frm: { id: 'instant-mini', k: 1 } })),
  ] };
}

/** Svatební příběh: celé snímky se střídají s mozaikou, část fotek je černobílá. */
function wedding(): Doc {
  let doc: Doc = { ...emptyDoc('3:4', 8), kind: 'post' };
  // [rozvržení, místo po stranách, která pole jsou černobílá]
  const rows: [string, number, number[]][] = [['1', 0, []], ['1', 0, []], ['r(1,1,1)', 0, [2]], ['1', 59, []], ['r(c(1,1),c(1,1))', 0, [0, 3]], ['1', 59, []], ['c(1,r(1,1))', 0, []], ['1', 0, [0]]];
  const soft = ['#E6DED2', '#DCD3C6', '#D3CDC4', '#EAE3D9'], grey = ['#C9C8C8', '#B9B8B9'];
  rows.forEach(([src, x, mono], f) => {
    doc = layoutFrame(doc, f, [], src, { edge: { gap: 0, margin: 0, ...(x ? { pad: { x, t: 0, b: 0 } } : {}) } });
    const ids = leaves(gridAt(doc, f)!.tree);
    doc = { ...doc, layers: doc.layers.map((l) => {
      const i = ids.indexOf(l.id), bw = mono.includes(i);
      return l.type === 'photo' && i >= 0 ? { ...l, tint: bw ? grey[i % 2] : soft[(i + f) % 4], adj: { gr: 0.22, grs: 0.1 }, ...(bw ? { flt: { id: 'cb', k: 1 } } : {}) } : l;
    }) };
  });
  return doc;
}

/** Tři políčka filmu přes sebe na zrnité fotce v pozadí; text je pod jménem profilu, které Story kreslí nahoře. */
function clicks(): Doc {
  const doc: Doc = { ...emptyDoc('9:16', 1), kind: 'story', bg: '#B99A62' }, film = { flt: undefined, adj: { gr: 0.3, grs: 0.1 } };
  const t = text(doc, 'pár cvaků při focení', 0, 322, { font: 'kniha', size: 57, color: '#14130F' });
  return { ...doc, layers: [
    slot(540, 960, 1080, 1920, { flt: undefined, adj: { gr: 0.75, grs: 0.5 }, tint: '#C9AE7C' }),
    ...([[295, 393, 486, 655, -0.003, '#A9B7A2'], [423, 951, 457, 611, -0.009, '#9DB2BC'], [275, 1547, 482, 650, -0.002, '#B3AF94']] as const)
      .map(([x, y, w, h, rot, tint], i) => slot(x, y, w, h, { ...film, rot, tint, frm: { id: 'policko', k: 1, n: 22 + i } })),
    { ...t, x: 1044 - sizeOf(t).w / 2 },
  ] };
}

const MONTHS = ['LEDEN', 'ÚNOR', 'BŘEZEN', 'DUBEN', 'KVĚTEN', 'ČERVEN', 'ČERVENEC', 'SRPEN', 'ZÁŘÍ', 'ŘÍJEN', 'LISTOPAD', 'PROSINEC'];
/** Dvanáct políček filmu, měsíce jdou po sloupcích a dají se přepsat. */
function year(): Doc {
  const doc: Doc = { ...emptyDoc('9:16', 1), kind: 'story', bg: '#0B0A0B' }, cells: PhotoLayer[] = [], names: TextLayer[] = [];
  MONTHS.forEach((m, i) => {
    const x = 180 + 360 * Math.floor(i / 4), y = 285 + 450 * (i % 4), t = text(doc, m, 0, 0, { font: 'grotesk', size: 15, color: '#D6D2CA', rot: Math.PI / 2 });
    cells.push(slot(x, y, 360, 450, { flt: undefined, tint: ['#5E6A70', '#6E7A66', '#7C6E60', '#5B6478'][i % 4], frm: { id: 'archiv', k: 1, n: i + 1 } }));
    names.push({ ...t, x: x + 180 - 14.6, y: y + 206 - sizeOf(t).w / 2 });
  });
  return { ...doc, layers: [...cells, ...names] };
}

/** Bílý okraj a pod fotkami řádek na popisek a datum. */
async function diary(): Promise<Doc> {
  let doc: Doc = { ...emptyDoc('4:5', 6), kind: 'post' };
  const rows = ['r(1,c(1,1))', '1', 'c(1,1)', 'r(1,1)', 'r(c(1,1),1)', '1'];
  for (const [f, src] of rows.entries()) doc = await withCaption(layoutFrame(doc, f, [], src, { edge: edgeOf('popisek', '4:5') }), f);
  return doc;
}
/** Stěna galerie: každý snímek jinak velký a jinak rozvěšený, jedna fotka visí přes dva. */
function gallery(): Doc {
  let doc: Doc = { ...emptyDoc('4:5', 9), kind: 'post' };
  const air = (x: number, y: number, gap = 0) => ({ gap, margin: 0, pad: { x, t: y, b: y } });
  const wall: [number, string, ReturnType<typeof air>][] = [
    [0, '1', air(200, 190)], [1, 'r(1,1)', air(148, 115, 82)],
    [4, 'r(c(1,1),c(1,1))', air(118, 200, 44)], [5, '1', air(262, 397)],
    [6, 'c(3,2*r(1,1))', air(104, 170, 44)], [7, 'c(1,1)', air(96, 330, 60)], [8, '1', air(0, 0)],
  ];
  for (const [f, src, edge] of wall) doc = layoutFrame(doc, f, [], src, { edge });
  const x = 2 * FRAME_W;
  return { ...doc, layers: [...doc.layers, slot(x + 148 + 706, 675, 1412, 760, { flt: undefined }), slot(x + FRAME_W + 747, 795, 370, 520, { flt: undefined, tint: '#CAC5D5' })] };
}

export const TEMPLATES: Template[] = [
  { id: 'analog', name: 'Analog z cest', ratio: '4:5', frames: 11, photos: 23, make: analog },
  { id: 'svatba', name: 'Svatba', ratio: '3:4', frames: 8, photos: 15, make: wedding },
  { id: 'denik', name: 'Deník', ratio: '4:5', frames: 6, photos: 12, make: diary },
  { id: 'galerie', name: 'Galerie', ratio: '4:5', frames: 9, photos: 16, make: gallery },
  { id: 'okamzik', name: 'Náš okamžik', ratio: '9:16', frames: 1, photos: 2, make: moment },
  { id: 'cvaky', name: 'Pár cvaků', ratio: '9:16', frames: 1, photos: 4, make: clicks },
  { id: 'tri', name: 'Tři instantní', ratio: '9:16', frames: 1, photos: 4, make: three },
  { id: 'rok', name: 'Rok na filmu', ratio: '9:16', frames: 1, photos: 12, make: year },
];

/** Vlastní šablona z uloženého projektu. */
export const ownTemplate = (p: ProjectRec): Template => ({
  id: p.id, name: p.name, ratio: p.doc.ratio, frames: p.doc.frames, photos: p.doc.layers.filter((l) => l.type === 'photo').length, make: () => normalize(p.doc),
});
export async function saveTemplate(name: string, doc: Doc): Promise<void> {
  const now = Date.now();
  await putProject({ id: uid(), name, created: now, updated: now, doc: withoutPhotos(doc), tpl: true });
}

/** Texty se zarovnávají podle skutečné šířky písma, proto musí být načtené předem. */
export async function fromTemplate(t: Template): Promise<Doc> {
  await loadFonts(['cesta', 'kniha', 'elite', 'grotesk']);
  const doc = await t.make();
  await loadFonts(fontsOf(doc));
  return doc;
}
