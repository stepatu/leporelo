import { canShare, downloadFiles, renderFrames, shareFiles } from '../export';
import { frameH, framesLabel, plural, type Doc } from '../model';
import { h, icon, sheet, toast } from './dom';

/**
 * Export má dva kroky: nejdřív se snímky vykreslí, pak se objeví tlačítko.
 * Nabídku sdílení totiž iOS otevře jen hned po klepnutí, ne po delším výpočtu.
 */
export function exportSheet(doc: Doc, name: string): void {
  const stop = new AbortController();
  const urls: string[] = [];
  const text = h('p', { class: 'lead' }, 'Připravuji snímky');
  const meter = h('progress', { max: doc.frames, value: 0, aria: { label: 'Průběh vykreslování' } });
  const body = h('div', { class: 'export' }, text, meter);
  sheet('Export snímků', [body], {
    onClose: () => { stop.abort(); urls.forEach((u) => URL.revokeObjectURL(u)); },
  });

  void renderFrames(doc, name, (n) => {
    meter.value = n;
    text.textContent = n < doc.frames ? `Kreslím snímek ${n + 1} z ${doc.frames}` : 'Hotovo';
  }, stop.signal).then((files) => {
    if (!stop.signal.aborted) finish(files);
  }, (e: unknown) => {
    if (stop.signal.aborted) return;
    body.replaceChildren(
      h('p', { class: 'lead' }, e instanceof Error && e.message ? e.message : 'Snímky se nepodařilo vykreslit.'),
      h('p', { class: 'note' }, 'Zavři ostatní appky, ať má telefon víc paměti, a zkus to znovu.'));
  });

  function finish(files: File[]): void {
    const empty = doc.layers.filter((l) => l.type === 'photo' && !l.asset).length;
    const share = canShare(files);
    const thumbs = h('ol', { class: 'thumbs' }, ...files.map((f, i) => {
      const url = URL.createObjectURL(f);
      urls.push(url);
      return h('li', null, h('img', { src: url, alt: `Snímek ${i + 1}`, loading: 'lazy' }), h('span', null, String(i + 1)));
    }));
    const save = h('button', { type: 'button', class: share ? 'btn btn-wide' : 'btn btn-main btn-big' }, 'Stáhnout JPG');
    save.onclick = async () => {
      save.disabled = true;
      await downloadFiles(files);
      save.disabled = false;
    };
    const send = share && h('button', {
      type: 'button', class: 'btn btn-main btn-big',
      onclick: async () => {
        try { if (await shareFiles(files)) toast('Hotovo'); }
        catch { toast('Sdílení se nepovedlo. Zkus Stáhnout JPG.', { ms: 5000 }); }
      },
    }, icon('save'), 'Uložit do Fotek nebo sdílet');
    body.replaceChildren(...[
      h('p', { class: 'lead' }, `${framesLabel(doc.frames)}, 1080 × ${frameH(doc.ratio)} px`),
      thumbs,
      empty ? h('p', { class: 'note' }, `${plural(empty, 'prázdný rámeček', 'prázdné rámečky', 'prázdných rámečků')} v obrázcích neuvidíš, zůstane po nich pozadí.`) : null,
      send || save,
      h('p', { class: 'note' }, share
        ? `V\u00a0nabídce zvol uložení obrázků. Na Instagramu je pak vyber v\u00a0pořadí 1–${doc.frames}.`
        : `Na Instagramu snímky vyber v\u00a0pořadí 1–${doc.frames}.`),
      share ? save : null,
    ].filter((n) => n !== null));
  }
}
