import { cssFont, fontDef } from '../fonts';
import type { FontId } from '../model';
import { h } from './dom';

/**
 * Psaní textu přes celou obrazovku. Pole je nahoře, takže ho klávesnice nezakryje.
 * Otevírá se synchronně z klepnutí – jinak by iOS klávesnici neukázal.
 */
export function editText(value: string, font: FontId, onDone: (text: string | null) => void): void {
  let result: string | null = value || null;
  const area = h('textarea', {
    class: 'write', value, rows: 4, maxLength: 400, placeholder: 'Napiš text', spellcheck: false,
    style: `font:${cssFont(fontDef(font), 34)};line-height:1.2`, aria: { label: 'Text' },
  });
  let changed = false;
  const finish = (): void => {
    changed = true;
    result = area.value.normalize('NFC').replace(/\s+$/, '') || null;
    dlg.close();
  };
  const dlg: HTMLDialogElement = h('dialog', { class: 'writer', aria: { label: 'Text' } },
    h('header', null,
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => dlg.close() }, 'Zrušit'),
      h('button', { type: 'button', class: 'btn btn-main', onclick: finish }, 'Hotovo')),
    area);
  dlg.addEventListener('close', () => { dlg.remove(); if (changed) onDone(result); });
  document.body.append(dlg);
  dlg.showModal();
  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
}
