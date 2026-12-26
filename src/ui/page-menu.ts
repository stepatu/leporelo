import type { EditorState } from '../editor-state';
import { MAX_FRAMES, MIN_FRAMES } from '../model';
import { deleteFrame, duplicateFrame, frameEmpty, moveFrame } from '../ops';
import { h, icon, sheet, toast } from './dom';
import type { IconName } from './icons';
import { addPage } from './layout-sheet';

/** Nabídka stránky: přidat, duplikovat, přesunout, smazat. */
export function pageMenu(ed: EditorState, i: number, show: (frame: number) => void, layout: () => void): void {
  const n = ed.doc.frames, full = n >= MAX_FRAMES;
  const item = (ic: IconName, label: string, run: () => void, off = false, cls = '') =>
    h('button', { type: 'button', class: cls, disabled: off, onclick: () => { s.close(); run(); } }, icon(ic), label);
  const go = (doc: typeof ed.doc, frame: number) => { ed.apply(doc); show(frame); };
  const s = sheet(`Snímek ${i + 1} z ${n}`, [h('div', { class: 'menu' },
    item('layout', 'Rozvržení fotek', layout),
    item('addLeft', 'Přidat snímek vlevo', () => addPage(ed, i, show), full),
    item('addRight', 'Přidat snímek vpravo', () => addPage(ed, i + 1, show), full),
    item('duplicate', 'Duplikovat', () => go(duplicateFrame(ed.doc, i), i + 1), full),
    item('moveLeft', 'Posunout doleva', () => go(moveFrame(ed.doc, i, i - 1), i - 1), i === 0),
    item('moveRight', 'Posunout doprava', () => go(moveFrame(ed.doc, i, i + 1), i + 1), i === n - 1),
    item('trash', 'Smazat snímek', () => {
      const had = !frameEmpty(ed.doc, i);
      go(deleteFrame(ed.doc, i), Math.min(i, n - 2));
      if (had) toast('Snímek smazaný', { action: 'Vrátit', onAction: () => ed.undo() });
    }, n <= MIN_FRAMES, 'danger')),
  h('p', { class: 'note menu-note' }, 'Snímky přeházíš i tažením za záložku s\u00a0číslem pod nimi.')]);
}
