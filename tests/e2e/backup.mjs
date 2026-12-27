/** Záloha na jednom telefonu, obnova na druhém. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open, start } from './ui.mjs';

/** Všechno, co je v úložišti, bez náhledů obálek; soubory jako délka a otisk. */
const inside = (page) => page.evaluate(() => new Promise((ok, fail) => {
  const r = indexedDB.open('leporelo');
  r.onerror = () => fail(r.error);
  r.onsuccess = () => {
    const tx = r.result.transaction(['projects', 'assets']), p = tx.objectStore('projects').getAll(), a = tx.objectStore('assets').getAll();
    tx.oncomplete = async () => {
      r.result.close();
      const print = async (b) => (b ? [...new Uint8Array(await crypto.subtle.digest('SHA-1', b instanceof Blob ? await b.arrayBuffer() : b))].map((x) => x.toString(16).padStart(2, '0')).join('') : '');
      const assets = {};
      for (const x of a.result) assets[x.id] = [x.w, x.h, x.taken ?? '', x.type, await print(x.full), await print(x.prev), await print(x.video)].join();
      ok({ projects: p.result.map(({ cover, coverAt, order, ...q }) => q).sort((x, y) => (x.id < y.id ? -1 : 1)), assets });
    };
  };
}));

export async function backup(browser, base, device, check) {
  const dir = mkdtempSync(join(tmpdir(), 'svenk-')), zip = join(dir, 'zaloha.zip');
  const A = await open(browser, base, device), wait = (ms) => A.page.waitForTimeout(ms);
  try {
    const { page, tool, files } = A;
    check('prázdná appka nemá co zálohovat', await (async () => { await page.getByText('Záloha', { exact: true }).click(); await wait(300); const off = await page.locator('.backup .btn-main').isDisabled(); await page.getByLabel('Zavřít').click(); await wait(250); return off; })());
    await start(page);
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), tool('Galerie')]);
    writeFileSync(join(dir, 'a.jpg'), files.EXIF.buffer);
    await fc.setFiles([join(dir, 'a.jpg'), 'tests/fixtures/clip-vp9.mp4']);
    await page.waitForSelector('dialog[open]', { timeout: 15000 });
    await page.locator('dialog .btn-main').click();
    await wait(600);
    await page.getByLabel('Zpět na přehled').click();
    await page.locator('.card').first().waitFor();
    await page.locator('.card-more').first().click();
    await page.locator('.menu button', { hasText: 'Uložit jako šablonu' }).click();
    await wait(400);

    await page.getByText('Záloha', { exact: true }).click();
    await wait(300);
    check('záloha napíše, co v ní bude', (await page.locator('.backup').textContent()).includes('1 projekt a 1 šablona') && (await page.locator('.backup').textContent()).includes('Zatím žádná záloha'));
    await page.locator('.backup .btn-main').click();
    await page.locator('.backup .btn-main', { hasText: 'Uložit do Souborů' }).waitFor({ timeout: 15000 });
    const [down] = await Promise.all([page.waitForEvent('download'), page.locator('.link-wide', { hasText: 'Stáhnout přímo' }).click()]);
    await down.saveAs(zip);
    await page.locator('.backup .btn-main').click();
    await wait(300);
    check('nabídka dostane jeden ZIP', await page.evaluate(() => window.shared.length === 1 && window.shared[0].type === 'application/zip' && /^svenk-zaloha-\d{4}-\d\d-\d\d\.zip$/.test(window.shared[0].name)));
    check('po uložení je hotovo a pamatuje si datum', (await page.locator('.backup').textContent()).startsWith('Hotovo') && await page.evaluate(() => Date.now() - Number(localStorage.getItem('svenk-zaloha')) < 60_000));
    const was = await inside(page);

    // --- druhý telefon ---
    const B = await open(browser, base, device), restore = async (path) => {
      await B.page.getByText('Záloha', { exact: true }).click();
      await B.page.waitForTimeout(300);
      const [pickr] = await Promise.all([B.page.waitForEvent('filechooser'), B.page.locator('.backup .btn', { hasText: 'Obnovit ze zálohy' }).click()]);
      await pickr.setFiles(path);
      // po úspěchu se okno zavře samo, chyba v něm zůstane
      await B.page.waitForFunction(() => !document.querySelector('dialog[open]') || document.querySelector('.backup .btn-wide')?.textContent === 'Zpět', null, { timeout: 15000 });
      const stays = await B.page.locator('dialog[open]').count() > 0;
      const text = stays ? await B.page.locator('.backup .lead').textContent() : await B.page.locator('.toast').last().textContent();
      if (stays) await B.page.getByLabel('Zavřít').click();
      await B.page.waitForTimeout(350);
      return text;
    };
    const whole = readFileSync(zip), torn = join(dir, 'pul.zip');
    writeFileSync(torn, whole.subarray(0, whole.length >> 1));
    check('nedotažený soubor se odmítne a nic nepřidá', (await restore(torn)).includes('poškozený') && (await inside(B.page)).projects.length === 0);
    const said = await restore(zip), now = await inside(B.page);
    check('na druhém telefonu je všechno stejné, i s videem', said.startsWith('Obnoveno: 1 projekt a 1 šablona') && JSON.stringify(now) === JSON.stringify(was) && Object.keys(now.assets).length === 2, said);
    await B.page.locator('.card-open').first().click();
    await B.page.waitForSelector('.stage');
    await B.page.waitForTimeout(900);
    check('obnovený projekt jde otevřít a video běží', await B.page.locator('.toast', { hasText: 'chybí' }).count() === 0 && await B.page.evaluate(() => [...document.querySelectorAll('.players video')].some((e) => !e.paused && e.currentTime > 0)));
    await B.tool('Pozadí');
    await B.page.getByLabel('Máta').click();
    await B.page.waitForTimeout(150);
    await B.page.getByLabel('Zpět na přehled').click();
    await B.page.locator('.card').first().waitFor();
    await restore(zip);
    const cards = await B.page.locator('.card-more').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')));
    check('změněný projekt se nepřepíše, verze ze zálohy přibude vedle', cards.length === 2 && cards.filter((c) => c.endsWith('(ze zálohy)')).length === 1, cards.join(', '));
    const again = await restore(zip);
    check('opakovaná obnova nic nezdvojí', again.includes('už v') && await B.page.locator('.card').count() === 2, again);
    check('záloha: žádná chyba v konzoli', !A.errors.length && !B.errors.length, [...A.errors, ...B.errors].join(' | '));
    if (process.env.KEEP_ZIP) writeFileSync(process.env.KEEP_ZIP, whole);
    await B.ctx.close();
  } finally { await A.ctx.close(); rmSync(dir, { recursive: true, force: true }); }
}
