import { Notice } from '../assets';
import { canShare, downloadFiles, hasVideo, outSize, reelLengths, renderFrames, renderReelFile, shareFiles, SIZES, timeline } from '../export';
import { framesLabel, FRAME_W, plural, REEL_DEFAULT, type Cut, type Doc } from '../model';
import { dropPlayers } from '../players';
import { h, icon, iconButton, segmented, sheet, toast } from './dom';

const SLOW = 'První pokus nevyšel, zkouším úspornější postup. Potrvá to déle.';
const KEY = 'svenk-rozliseni';
const lastSize = (): number => {
  try { const v = Number(localStorage.getItem(KEY)); return SIZES.some((s) => s.w === v) ? v : FRAME_W; } catch { return FRAME_W; }
};

/**
 * Export má tři kroky: volba rozlišení, výpočet a tlačítko ke sdílení.
 * Nabídku sdílení totiž iOS otevře jen hned po klepnutí, ne po delším výpočtu.
 */
export function exportSheet(doc: Doc, name: string, onReel: (r: { sec: number; cut: Cut }) => void, busy: (on: boolean) => void): void {
  let mode: 'frames' | 'reel' = doc.kind === 'reel' ? 'reel' : 'frames', reel = doc.reel ?? REEL_DEFAULT;
  let stop = new AbortController(), began = 0, running = false;
  const urls: string[] = [];
  const drop = () => { urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); };
  const body = h('div', { class: 'export' });
  sheet('Export', [body], { onClose: () => { stop.abort(); drop(); busy(false); }, locked: () => running });
  const video = Array.from({ length: doc.frames }, (_, i) => hasVideo(doc, i)), clips = video.filter(Boolean).length;
  choose();

  function choose(): void {
    running = false;
    drop();
    let width = lastSize();
    const cards = SIZES.map((s) => h('button', { type: 'button', class: 'size-card', onclick: () => { width = s.w; mark(); } },
      h('strong', null, s.name), h('span', { class: 'size-px' }), h('span', null, s.use)));
    const slow = h('p', { class: 'note' }, 'Video se skládá přímo v\u00a0telefonu. V\u00a0maximálním rozlišení to trvá několikrát déle a\u00a0Instagram ho stejně zmenší.');
    const lead = h('p', { class: 'lead' });
    const secs = h('output', { class: 'stepper-val' });
    const less = iconButton('minus', 'Kratší snímek', () => { reel = { ...reel, sec: reel.sec - 0.5 }; mark(); });
    const more = iconButton('plus', 'Delší snímek', () => { reel = { ...reel, sec: reel.sec + 0.5 }; mark(); });
    const tune = h('div', { class: 'opts' },
      h('div', { class: 'stepper-row' }, less, secs, more),
      segmented<Cut>('Přechod', [{ v: 'svenk', t: 'Švenk' }, { v: 'prolnuti', t: 'Prolnutí' }, { v: 'strih', t: 'Střih' }], reel.cut, (cut) => { reel = { ...reel, cut }; mark(); }).el);
    const mark = () => {
      const r = mode === 'reel', clips = video.filter(Boolean).length;
      cards.forEach((c, i) => {
        const o = outSize(doc, SIZES[i].w);
        c.setAttribute('aria-pressed', String(SIZES[i].w === width));
        c.querySelector('.size-px')!.textContent = `${o.w} × ${r ? (o.w * 16) / 9 : o.h}`;
      });
      slow.hidden = !(clips || r) || width <= FRAME_W;
      tune.hidden = !r;
      secs.textContent = `${reel.sec.toLocaleString('cs-CZ')} s na snímek`;
      less.disabled = reel.sec <= 1;
      more.disabled = reel.sec >= 10;
      const total = Math.round(timeline(reelLengths(doc, reel.sec), reel.cut).total), long = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
      lead.textContent = r
        ? `${framesLabel(doc.frames)}${doc.frames > 1 ? ' za sebou' : ''} v\u00a0jednom videu 9:16, délka ${long}${clips ? '. Videa si nechají svou délku' : ''}${total > 180 ? '. Reel přes 3\u00a0minuty Instagram málo ukazuje' : ''}`
        : `${framesLabel(doc.frames)}${clips ? `, z\u00a0toho ${plural(clips, 'video', 'videa', 'videí')}` : ''}`;
    };
    mark();
    body.replaceChildren(
      segmented<'frames' | 'reel'>('Co vytvořit', [{ v: 'frames', t: 'Snímky' }, { v: 'reel', t: 'Reel, jedno video' }], mode, (v) => { mode = v; mark(); }).el,
      lead, tune,
      h('div', { class: 'size-cards', aria: { role: 'group', label: 'Rozlišení' } }, ...cards), slow,
      h('button', { type: 'button', class: 'btn btn-main btn-big', onclick: () => {
        try { localStorage.setItem(KEY, String(width)); } catch { /* jen pohodlí */ }
        if (mode === 'reel') { onReel(reel); runReel(width); } else run(width);
      } }, 'Vytvořit'));
  }

  function progress(first: string): { text: HTMLElement; meter: HTMLProgressElement; hint: HTMLElement } {
    const text = h('p', { class: 'lead' }, first), meter = h('progress', { max: 1, value: 0, aria: { label: 'Průběh vykreslování' } });
    const hint = h('p', { class: 'note' }, 'Video se skládá přímo v\u00a0telefonu, chvíli to trvá. Nech appku otevřenou.');
    body.replaceChildren(text, meter, hint);
    return { text, meter, hint };
  }
  function failed(e: unknown): void {
    running = false;
    console.warn(e);
    body.replaceChildren(
      ...(e instanceof Notice ? [h('p', { class: 'lead' }, e.message)] : [
        h('p', { class: 'lead' }, clips || mode === 'reel' ? 'Video se nepodařilo složit ani úsporným postupem.' : 'Snímky se nepodařilo vykreslit.'),
        h('p', { class: 'note' }, 'Zkus menší rozlišení nebo kratší video. Když to nepomůže, pošli mi snímek téhle obrazovky.'),
        h('p', { class: 'note reason' }, `Důvod: ${e instanceof Error ? `${e.name}, ${e.message}` : String(e)}`.slice(0, 260)),
      ]),
      h('button', { type: 'button', class: 'btn btn-wide', onclick: choose }, 'Zpět na nastavení'));
  }
  function runReel(width: number): void {
    stop = new AbortController();
    began = performance.now();
    running = true;
    const { signal } = stop, { text, meter, hint } = progress('Připravuji Reel');
    busy(true);
    dropPlayers();
    renderReelFile(doc, name, { ...reel, width }, (part, slow) => { if (slow) hint.textContent = SLOW; meter.value = part; text.textContent = `Skládám Reel, ${Math.round(part * 100)} %`; }, signal).then(({ file, silent, width: done }) => {
      if (signal.aborted) return;
      finish([file], done);
      if (silent) toast('Zvuk všech videí tenhle iOS spojit neumí. Přidej ho až v\u00a0Instagramu.', { ms: 8000 });
    }, (e: unknown) => { if (!signal.aborted) failed(e); });
  }

  function run(width: number): void {
    stop = new AbortController();
    began = performance.now();
    running = true;
    const { signal } = stop, { text, meter, hint } = progress('Připravuji snímky');
    hint.hidden = !clips;
    let least = width;
    // video zabere mnohem víc času než fotka, v ukazateli má proto větší díl
    const cost = video.map((v) => (v ? 25 : 1)), sum = cost.reduce((a, b) => a + b, 0);
    busy(true); // běžící videa a příprava kopií by exportu braly paměť i dekodér
    dropPlayers();
    renderFrames(doc, name, width, (i, part, clip, slow) => {
      if (slow) { hint.textContent = SLOW; least = Math.min(least, slow); }
      meter.value = (cost.slice(0, i).reduce((a, b) => a + b, 0) + cost[i] * part) / sum;
      text.textContent = clip ? `Skládám video na snímku ${i + 1} z\u00a0${doc.frames}, ${Math.round(part * 100)} %` : `Kreslím snímek ${i + 1} z\u00a0${doc.frames}`;
    }, signal).then((files) => {
      if (signal.aborted) return;
      finish(files, width);
      if (least < width) toast(`Některé video je kvůli výkonu telefonu jen v\u00a0šířce ${least} px.`, { ms: 8000 });
    }, (e: unknown) => { if (!signal.aborted) failed(e); });
  }

  function finish(files: File[], width: number): void {
    running = false;
    const empty = doc.layers.filter((l) => l.type === 'photo' && !l.asset).length, share = canShare(files), one = files.length === 1 && files[0].name.endsWith('-reel.mp4');
    const o = one ? { w: width, h: (width * 16) / 9 } : outSize(doc, width);
    const mb = files.reduce((s, f) => s + f.size, 0) / 1e6;
    const thumbs = h('ol', { class: `thumbs${one ? ' thumbs-one' : ''}` }, ...files.map((f, i) => {
      const url = URL.createObjectURL(f), clip = f.type.startsWith('video/');
      urls.push(url);
      const pic = clip
        ? h('video', { src: `${url}#t=0.01`, muted: true, loop: true, playsInline: true, autoplay: true, aria: { label: `Snímek ${i + 1}, video` } })
        : h('img', { src: url, alt: `Snímek ${i + 1}`, loading: 'lazy' });
      return h('li', null, pic, one ? null : h('span', null, clip ? `${i + 1} video` : String(i + 1)));
    }));
    const save = h('button', { type: 'button', class: share ? 'link link-wide' : 'btn btn-main btn-big' }, share ? 'Stáhnout do Souborů' : one ? 'Stáhnout video' : clips ? 'Stáhnout soubory' : 'Stáhnout JPG');
    save.onclick = async () => {
      save.disabled = true;
      await downloadFiles(files);
      save.disabled = false;
    };
    // webová appka smí do Fotek jen přes systémovou nabídku; obě tlačítka ji otevřou, liší se tím, co v ní člověk hledá
    const offer = (label: string, name: 'save' | 'share', cls: string) => h('button', {
      type: 'button', class: cls,
      onclick: async () => {
        try { if (await shareFiles(files)) toast('Hotovo'); }
        catch (e) { console.warn(e); toast(`Nabídka se neotevřela (${e instanceof Error ? e.name : 'neznámá chyba'}). Zkus to znovu, nebo dej Stáhnout.`, { ms: 8000 }); }
      },
    }, icon(name), label);
    const what = files.length > 1 ? 'Uložit' : files[0].type.startsWith('video/') ? 'Uložit video' : 'Uložit obrázek';
    body.replaceChildren(...[
      h('p', { class: 'lead size-line' }, `${o.w} × ${o.h} px, ${mb.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} MB${clips || one ? `, hotovo za ${Math.max(1, Math.round((performance.now() - began) / 1000))}\u00a0s` : ''}`,
        h('button', { type: 'button', class: 'link', onclick: choose }, 'Změnit')),
      thumbs,
      empty ? h('p', { class: 'note' }, `${plural(empty, 'prázdný rámeček', 'prázdné rámečky', 'prázdných rámečků')} ve výsledku neuvidíš, zůstane po nich pozadí.`) : null,
      share ? h('div', { class: 'export-go' },
        offer('Uložit do Fotek', 'save', 'btn btn-main btn-big'),
        h('p', { class: 'note' }, `iPhone otevře nabídku, klepni v\u00a0ní na „${what}“.${files.length > 1 ? ` Na Instagramu je pak vyber v\u00a0pořadí 1–${files.length}.` : ''}${one ? ' Hudbu přidáš až při nahrávání Reelu.' : ''}`),
        offer('Sdílet', 'share', 'btn btn-wide')) : save,
      share || files.length < 2 ? null : h('p', { class: 'note' }, `Na Instagramu snímky vyber v\u00a0pořadí 1–${files.length}.`),
      share ? save : null,
    ].filter((n) => n !== null));
  }
}
