import type { EditorState } from '../editor-state';
import { cssFont, fontDef } from '../fonts';
import { removeLayer } from '../ops';
import type { Doc, TextLayer } from '../model';
import type { Stage } from '../stage';
import { layoutText } from '../text';
import { h } from './dom';

export interface Writing { finish: () => void }

const KEY = 'svenk-klavesnice';

/**
 * Psaní přímo na plátně. Text kreslí plátno (i s podkladem a stínem), nad ním leží
 * neviditelné pole, které má jen kurzor a klávesnici. Musí se volat přímo z klepnutí,
 * jinak by iOS klávesnici neukázal.
 */
export function writeOnCanvas(o: {
  ed: EditorState; stage: Stage; host: HTMLElement; shell: HTMLElement; id: string;
  /** dokument před psaním; k němu se vrací Zrušit i prázdný nový text */
  before: Doc; fresh: boolean;
  reflow: (l: TextLayer, change: Partial<TextLayer>) => TextLayer;
  onEnd: () => void;
}): Writing {
  const { ed, stage, host, shell, id } = o;
  const layer = () => ed.doc.layers.find((l) => l.id === id) as TextLayer | undefined;
  const start = layer()!.text;
  let over = false;

  const area = h('textarea', { class: 'write', value: start, maxLength: 400, placeholder: '', spellcheck: false, rows: 1, aria: { label: 'Text' } });
  const bar = h('div', { class: 'write-bar' },
    h('button', { type: 'button', class: 'btn', onpointerdown: (e: Event) => { e.preventDefault(); end(false); } }, 'Zrušit'),
    h('span', null, 'Piš přímo na snímek'),
    h('button', { type: 'button', class: 'btn btn-main', onclick: () => end(true) }, 'Hotovo'));

  const place = () => {
    const l = layer();
    if (!l) return;
    const t = layoutText(l), z = stage.view.z, px = l.size * z, c = stage.at(l), W = t.w * px, H = t.h * px;
    const wide = l.wrap === null ? W + px * 2 : l.wrap * z + 1;
    // pole začíná tam, kde začínají řádky na plátně
    const left = l.align === 'left' ? c.x - W / 2 : l.align === 'right' ? c.x + W / 2 - wide : c.x - wide / 2;
    area.style.cssText = `left:${left}px;top:${c.y - H / 2}px;width:${wide}px;height:${H + px * t.lh * 1.5}px;`
      + `font:${cssFont(fontDef(l.font), px)};line-height:${t.lh * px}px;text-align:${l.align};white-space:${l.wrap === null ? 'pre' : 'pre-wrap'};`
      + `caret-color:${l.color};transform-origin:${c.x - left}px ${H / 2}px;transform:rotate(${l.rot}rad)`;
    area.scrollTop = 0;
  };

  // klávesnice zabere spodek obrazovky; editor se vejde do toho, co zbylo
  const vv = window.visualViewport, touch = matchMedia('(pointer: coarse)').matches;
  const fit = (height: number, top = 0) => {
    shell.style.height = `${Math.round(height)}px`;
    shell.style.transform = top ? `translateY(${Math.round(top)}px)` : '';
    stage.measure();
    place();
  };
  const onView = () => {
    if (!vv || over) return;
    if (touch && window.innerHeight - vv.height > 120) { try { localStorage.setItem(KEY, String(Math.round(window.innerHeight - vv.height))); } catch { /* jen odhad pro příště */ } }
    fit(vv.height, vv.offsetTop);
  };

  function end(keep: boolean): void {
    if (over) return;
    over = true;
    vv?.removeEventListener('resize', onView);
    vv?.removeEventListener('scroll', onView);
    offView();
    clearTimeout(late);
    area.remove();
    bar.remove();
    shell.classList.remove('writing');
    shell.style.height = shell.style.transform = '';
    window.scrollTo(0, 0);
    const text = area.value.normalize('NFC').replace(/\s+$/, ''), l = layer();
    if (!keep || (o.fresh && !text)) ed.live(o.before);
    else if (!text) ed.live(removeLayer(ed.doc, id));
    else if (l && l.text !== text) ed.patch(id, (x) => o.reflow(x as TextLayer, { text }));
    ed.commit();
    stage.write(null);
    if (!layer()) ed.select(null);
    o.onEnd();
  }

  area.addEventListener('input', () => {
    ed.patch(id, (x) => o.reflow(x as TextLayer, { text: area.value.normalize('NFC') }));
    stage.aim();
    place();
  });
  area.addEventListener('blur', () => end(true));
  area.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); end(true); } });
  vv?.addEventListener('resize', onView);
  vv?.addEventListener('scroll', onView);
  const offView = stage.onMoved(place);

  host.append(area);
  shell.append(bar);
  shell.classList.add('writing');
  stage.write(id);
  if (touch) {
    // výšku klávesnice iOS ohlásí až po jejím vyjetí; odhad předem zabrání poskočení stránky
    let guess = 0;
    try { guess = Number(localStorage.getItem(KEY)); } catch { /* bez odhadu */ }
    fit(window.innerHeight - (guess || window.innerHeight * 0.44));
  } else { stage.measure(); place(); }
  area.focus({ preventScroll: true });
  area.setSelectionRange(area.value.length, area.value.length);
  // bez klávesnice na obrazovce (třeba bezdrátová) se plocha vrátí na plnou výšku
  const late = window.setTimeout(() => { if (vv && touch) onView(); }, 900);
  return { finish: () => end(true) };
}
