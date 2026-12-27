import { canShare, downloadFiles, hasVideo, outSize, renderFrames, shareFiles, SIZES } from '../export';
import { framesLabel, FRAME_W, plural, type Doc } from '../model';
import { h, icon, sheet, toast } from './dom';

const KEY = 'svenk-rozliseni';
const lastSize = (): number => {
  try { const v = Number(localStorage.getItem(KEY)); return SIZES.some((s) => s.w === v) ? v : FRAME_W; } catch { return FRAME_W; }
};

/**
 * Export má tři kroky: volba rozlišení, výpočet a tlačítko ke sdílení.
 * Nabídku sdílení totiž iOS otevře jen hned po klepnutí, ne po delším výpočtu.
 */
export function exportSheet(doc: Doc, name: string): void {
  let stop = new AbortController();
  const urls: string[] = [];
  const drop = () => { urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); };
  const body = h('div', { class: 'export' });
  sheet('Export', [body], { onClose: () => { stop.abort(); drop(); } });
  const video = Array.from({ length: doc.frames }, (_, i) => hasVideo(doc, i)), clips = video.filter(Boolean).length;
  choose();

  function choose(): void {
    drop();
    let width = lastSize();
    const cards = SIZES.map((s) => {
      const o = outSize(doc, s.w);
      return h('button', { type: 'button', class: 'size-card', onclick: () => { width = s.w; mark(); } },
        h('strong', null, s.name), h('span', { class: 'size-px' }, `${o.w} × ${o.h}`), h('span', null, s.use));
    });
    const slow = h('p', { class: 'note' }, 'Video se skládá přímo v\u00a0telefonu. V\u00a0maximálním rozlišení to trvá několikrát déle a\u00a0Instagram ho stejně zmenší.');
    const mark = () => {
      cards.forEach((c, i) => c.setAttribute('aria-pressed', String(SIZES[i].w === width)));
      slow.hidden = !clips || width <= FRAME_W;
    };
    mark();
    body.replaceChildren(
      h('p', { class: 'lead' }, clips ? `${framesLabel(doc.frames)}, z\u00a0toho ${plural(clips, 'video', 'videa', 'videí')}` : framesLabel(doc.frames)),
      h('div', { class: 'size-cards', aria: { role: 'group', label: 'Rozlišení' } }, ...cards), slow,
      h('button', { type: 'button', class: 'btn btn-main btn-big', onclick: () => { try { localStorage.setItem(KEY, String(width)); } catch { /* jen pohodlí */ } run(width); } }, 'Vytvořit'));
  }

  function run(width: number): void {
    stop = new AbortController();
    const { signal } = stop;
    const text = h('p', { class: 'lead' }, 'Připravuji snímky');
    const meter = h('progress', { max: 1, value: 0, aria: { label: 'Průběh vykreslování' } });
    const hint = h('p', { class: 'note' }, 'Video se skládá přímo v\u00a0telefonu, chvíli to trvá. Nech appku otevřenou.');
    hint.hidden = !clips;
    body.replaceChildren(text, meter, hint);
    // video zabere mnohem víc času než fotka, v ukazateli má proto větší díl
    const cost = video.map((v) => (v ? 25 : 1)), sum = cost.reduce((a, b) => a + b, 0);
    renderFrames(doc, name, width, (i, part, clip) => {
      meter.value = (cost.slice(0, i).reduce((a, b) => a + b, 0) + cost[i] * part) / sum;
      text.textContent = clip ? `Skládám video na snímku ${i + 1} z\u00a0${doc.frames}, ${Math.round(part * 100)} %` : `Kreslím snímek ${i + 1} z\u00a0${doc.frames}`;
    }, signal).then((files) => {
      if (!signal.aborted) finish(files, width);
    }, (e: unknown) => {
      if (signal.aborted) return;
      console.warn(e);
      body.replaceChildren(
        h('p', { class: 'lead' }, e instanceof Error && e.message ? e.message : 'Snímky se nepodařilo vykreslit.'),
        h('p', { class: 'note' }, 'Zavři ostatní appky, ať má telefon víc paměti, nebo zkus menší rozlišení.'),
        h('button', { type: 'button', class: 'btn btn-wide', onclick: choose }, 'Zpět na rozlišení'));
    });
  }

  function finish(files: File[], width: number): void {
    const empty = doc.layers.filter((l) => l.type === 'photo' && !l.asset).length, share = canShare(files), o = outSize(doc, width);
    const mb = files.reduce((s, f) => s + f.size, 0) / 1e6;
    const thumbs = h('ol', { class: 'thumbs' }, ...files.map((f, i) => {
      const url = URL.createObjectURL(f), clip = f.type.startsWith('video/');
      urls.push(url);
      const pic = clip
        ? h('video', { src: `${url}#t=0.01`, muted: true, loop: true, playsInline: true, autoplay: true, aria: { label: `Snímek ${i + 1}, video` } })
        : h('img', { src: url, alt: `Snímek ${i + 1}`, loading: 'lazy' });
      return h('li', null, pic, h('span', null, clip ? `${i + 1} video` : String(i + 1)));
    }));
    const save = h('button', { type: 'button', class: share ? 'btn btn-wide' : 'btn btn-main btn-big' }, clips ? 'Stáhnout soubory' : 'Stáhnout JPG');
    save.onclick = async () => {
      save.disabled = true;
      await downloadFiles(files);
      save.disabled = false;
    };
    const send = share && h('button', {
      type: 'button', class: 'btn btn-main btn-big',
      onclick: async () => {
        try { if (await shareFiles(files)) toast('Hotovo'); }
        catch { toast('Sdílení se nepovedlo. Zkus soubory stáhnout.', { ms: 5000 }); }
      },
    }, icon('save'), 'Uložit do Fotek nebo sdílet');
    body.replaceChildren(...[
      h('p', { class: 'lead size-line' }, `${o.w} × ${o.h} px, ${mb.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} MB`,
        h('button', { type: 'button', class: 'link', onclick: choose }, 'Změnit rozlišení')),
      thumbs,
      empty ? h('p', { class: 'note' }, `${plural(empty, 'prázdný rámeček', 'prázdné rámečky', 'prázdných rámečků')} ve výsledku neuvidíš, zůstane po nich pozadí.`) : null,
      send || save,
      h('p', { class: 'note' }, share
        ? `V\u00a0nabídce zvol uložení do Fotek. Na Instagramu je pak vyber v\u00a0pořadí 1–${doc.frames}.`
        : `Na Instagramu snímky vyber v\u00a0pořadí 1–${doc.frames}.`),
      share ? save : null,
    ].filter((n) => n !== null));
  }
}
