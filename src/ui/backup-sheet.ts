import { BackupError, lastBackup, markBackup, packBackup, PART, planBackup, restoreBackup } from '../backup';
import { canShare, downloadFiles, shareFiles } from '../export';
import { plural, slug } from '../model';
import type { ProjectRec } from '../store';
import { h, icon, sheet, toast } from './dom';
import { pickFiles } from './platform';

const mb = (n: number): string => `${(n / 1e6).toLocaleString('cs-CZ', { maximumFractionDigits: n < 1e7 ? 1 : 0 })} MB`;
const count = (list: ProjectRec[]): string => {
  const t = list.filter((p) => p.tpl).length, p = list.length - t;
  return [p && plural(p, 'projekt', 'projekty', 'projektů'), t && plural(t, 'šablona', 'šablony', 'šablon')].filter(Boolean).join(' a ');
};
const reason = (e: unknown): string => (e instanceof DOMException && e.name === 'QuotaExceededError' ? 'V\u00a0telefonu není dost místa.'
  : e instanceof BackupError ? e.message : `Nepovedlo se to. (${e instanceof Error ? `${e.name} ${e.message}` : 'neznámá chyba'})`);

/** Záloha a obnova. S `only` se rovnou zálohuje jeden projekt. */
export function backupSheet(all: ProjectRec[], refresh: () => Promise<void>, only?: ProjectRec): void {
  const body = h('div', { class: 'backup' }), stop = new AbortController();
  let running = false;
  const s = sheet(only ? `Záloha: ${only.name}` : 'Záloha', [body], { locked: () => running, onClose: () => stop.abort() });
  const show = (...n: (Node | null)[]) => body.replaceChildren(...n.filter((x) => x !== null));
  const progress = (label: string) => {
    const text = h('p', { class: 'lead' }, label), meter = h('progress', { max: 1, value: 0, aria: { label } });
    show(text, meter, h('p', { class: 'note' }, 'Nech appku otevřenou.'));
    return (part: number) => { meter.value = part; text.textContent = `${label}, ${Math.round(part * 100)} %`; };
  };
  const failed = (e: unknown) => {
    running = false;
    if (stop.signal.aborted) return;
    console.warn(e);
    show(h('p', { class: 'lead' }, reason(e)), h('button', { type: 'button', class: 'btn btn-wide', onclick: () => (only ? s.close() : start()) }, only ? 'Zavřít' : 'Zpět'));
  };

  function start(): void {
    const last = lastBackup();
    show(
      h('p', { class: 'lead' }, 'Projekty jsou jen v\u00a0tomhle telefonu. Zálohu si ulož do Souborů, nejlíp na iCloud Drive, a\u00a0obnovíš je kdykoli i\u00a0na jiném telefonu.'),
      h('button', { type: 'button', class: 'btn btn-main btn-big', disabled: !all.length, onclick: () => void run(all) }, icon('save'), 'Zálohovat všechno'),
      h('p', { class: 'note' }, all.length ? `${count(all)} i\u00a0s fotkami a\u00a0videi. ${last ? `Naposledy ${new Date(last).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' })}.` : 'Zatím žádná záloha.'}` : 'Zatím není co zálohovat.'),
      h('button', { type: 'button', class: 'btn btn-wide', onclick: () => pickFiles('.zip,application/zip,application/x-zip-compressed', true, (f) => void restore(f)) }, icon('undo'), 'Obnovit ze zálohy'),
      h('p', { class: 'note' }, 'Obnova projekty jen přidá, nic v\u00a0appce nepřepíše.'));
  }

  async function run(list: ProjectRec[]): Promise<void> {
    running = true;
    try {
      progress('Počítám velikost');
      const { sets } = await planBackup(list), day = new Date().toLocaleDateString('sv-SE'), base = `svenk-${only ? slug(only.name) : 'zaloha'}-${day}`;
      let lost = 0;
      for (const [i, set] of sets.entries()) {
        running = true;
        const made = await packBackup(set, `${base}${sets.length > 1 ? `-${i + 1}z${sets.length}` : ''}.zip`, progress(sets.length > 1 ? `Připravuji část ${i + 1} z\u00a0${sets.length}` : 'Připravuji zálohu'), stop.signal);
        lost += made.lost;
        running = false;
        await hand(made.file, sets.length > 1 ? `Část ${i + 1} z\u00a0${sets.length}, ${count(set)}` : count(set), i + 1 < sets.length);
        if (stop.signal.aborted) return;
      }
      if (!only) markBackup();
      show(
        h('p', { class: 'lead' }, sets.length > 1 ? `Hotovo, všech ${sets.length} částí si nech pohromadě.` : 'Hotovo.'),
        lost ? h('p', { class: 'note' }, `${plural(lost, 'soubor', 'soubory', 'souborů')} se v\u00a0telefonu nenašlo, v\u00a0záloze ${lost === 1 ? 'chybí' : 'chybějí'}.`) : null,
        h('p', { class: 'note' }, 'Zpátky projekty dostaneš na úvodní obrazovce přes Záloha a\u00a0Obnovit ze zálohy.'),
        h('button', { type: 'button', class: 'btn btn-wide', onclick: s.close }, 'Zavřít'));
    } catch (e) { failed(e instanceof RangeError ? new BackupError('Projekt má přes 4\u00a0GB, tak velký soubor telefon nezvládne.') : e); }
  }

  /** Předá hotový soubor. Nabídku iPhone otevře jen z čerstvého klepnutí, proto tlačítko. */
  const hand = (file: File, label: string, more: boolean) => new Promise<void>((next) => {
    stop.signal.addEventListener('abort', () => next(), { once: true });
    const share = canShare([file]), big = file.size > PART * 2;
    const on = h('button', { type: 'button', class: 'btn btn-wide', hidden: true, onclick: () => next() }, more ? 'Pokračovat další částí' : 'Mám uloženo');
    const save = h('button', { type: 'button', class: share && !big ? 'link link-wide' : 'btn btn-main btn-big', onclick: () => void downloadFiles([file]).then(() => { on.hidden = false; }) },
      share && !big ? null : icon('save'), share && !big ? 'Stáhnout přímo' : 'Stáhnout zálohu');
    const go = share && h('button', {
      type: 'button', class: big ? 'btn btn-wide' : 'btn btn-main btn-big',
      onclick: async () => {
        try { if (await shareFiles([file])) next(); }
        catch (e) { console.warn(e); toast(`Nabídka se neotevřela (${e instanceof Error ? e.name : 'neznámá chyba'}). Zkus Stáhnout.`, { ms: 8000 }); }
      },
    }, icon(big ? 'share' : 'save'), big ? 'Uložit přes nabídku' : 'Uložit do Souborů');
    show(h('p', { class: 'lead' }, `${label}, ${mb(file.size)}`),
      ...(big ? [save, h('p', { class: 'note' }, 'Soubor je kvůli videím hodně velký, stažení je pro telefon lehčí než nabídka sdílení.'), go || null]
        : [go || null, go ? h('p', { class: 'note' }, 'iPhone otevře nabídku, zvol v\u00a0ní Uložit do Souborů a\u00a0vyber složku.') : null, save]), on);
  });

  async function restore(files: File[]): Promise<void> {
    running = true;
    try {
      const r = await restoreBackup(files, progress('Obnovuji ze zálohy'));
      running = false;
      const got = [r.projects && plural(r.projects, 'projekt', 'projekty', 'projektů'), r.templates && plural(r.templates, 'šablona', 'šablony', 'šablon')].filter(Boolean).join(' a ');
      await refresh();
      s.close();
      toast(got ? `Obnoveno: ${got}.${r.known ? ' Ostatní už tu byly.' : ''}` : 'Všechno z\u00a0téhle zálohy už v\u00a0appce je.', { ms: 6000 });
    } catch (e) { failed(e); void refresh(); }
  }

  if (only) void run([only]); else start();
}
