/** Co jde přenést dál: vzhled z fotky na fotku. */
import { cells, open, start } from './ui.mjs';

export async function carry(browser, base, device, check) {
  const { ctx, page, tool, doc, pick, view, T, errors } = await open(browser, base, device);
  const wait = (ms) => page.waitForTimeout(ms);
  await start(page);
  await tool('Rozvržení');
  await wait(300);
  await page.locator('.lay-tabs .tab', { hasText: /^3$/ }).click();
  await page.locator('.lay').first().click();
  await wait(350);
  await tool('Rozvržení');
  await pick('Galerie', ['L1', 'P1', 'EXIF']);
  if (await page.locator('.tool-done').count()) await tool('Hotovo');
  let d = await doc();
  const v = await view(d, 0), at = (l) => v.at(l.x, l.y), all = async () => { const x = await doc(); return cells(x, 0).map((c) => x.layers.find((l) => l.id === c.id)); };
  let [a, b, c] = await all();
  // zdrojem je fotka, která v sobě čas vyfocení nemá
  const exif = [a, b, c].find((l) => l.iw === 1800 && l.asset && l !== a) ?? c;
  await T.tap(at(a).x, at(a).y);
  await wait(300);
  check('bez úprav není co kopírovat', await page.locator('.tool', { hasText: 'Kopírovat vzhled' }).isDisabled() && await page.locator('.tool', { hasText: 'Vložit vzhled' }).count() === 0);
  await tool('Úpravy');
  await page.locator('.filter-chip').nth(3).click();
  await page.locator('.tab', { hasText: /^Jas$/ }).click();
  await page.getByLabel('Jas', { exact: true }).fill('0.3');
  await tool('Efekty');
  await page.locator('.tab', { hasText: /^Zrno$/ }).click();
  await page.getByLabel('Zrno', { exact: true }).fill('0.5');
  await tool('Rámečky');
  await page.locator('.tab', { hasText: /^Film$/ }).click();
  await page.locator('.frame-chip').nth(2).click();
  await page.locator('.tab', { hasText: /^Datum$/ }).click();
  await page.locator('.date-lit').first().click();
  await wait(200);
  await tool('Kopírovat vzhled');
  await wait(150);
  check('kopírování čeká na klepnutí na fotky', (await page.locator('.toolbar-note').textContent()).startsWith('Ťukni na fotky') && await page.locator('.tool').count() === 1);
  [a] = await all();
  for (const l of [b, c]) { await T.tap(at(l).x, at(l).y); await wait(350); }
  const [a2, b2, c2] = await all(), look = (l) => JSON.stringify([l.flt, Object.entries(l.adj ?? {}).sort(), l.frm, l.dateAs]);
  check('klepnutí dá fotce celý vzhled', !!a.flt && a.adj.gr === 0.5 && !!a.frm && look(b2) === look(a) && look(c2) === look(a), look(b2));
  check('výřez, místo i soubor fotky zůstanou', [[b, b2], [c, c2]].every(([x, y]) => x.asset === y.asset && x.x === y.x && x.w === y.w && x.cz === y.cz) && JSON.stringify(a2) === JSON.stringify(a));
  check('datum má každá fotka svoje', [b2, c2].find((l) => l.id === exif.id)?.date === '2026-05-23T14:07' || [b2, c2].some((l) => l.date === '2026-05-23T14:07'));
  check('je vidět, kolik fotek vzhled dostalo', (await page.locator('.toolbar-note').textContent()).includes('2 další fotky'));
  await page.getByLabel('Zpět o krok').click();
  await wait(150);
  check('krok zpět vezme vzhled jen poslední fotce', !(await all())[2].flt && !!(await all())[1].flt && (await page.locator('.toolbar-note').textContent()).includes('1 další fotka'));
  await tool('Hotovo');
  check('Hotovo vrátí běžnou lištu', await page.locator('.tool', { hasText: 'Galerie' }).count() === 1);

  // --- vzhled vydrží i do dalšího projektu ---
  await page.getByLabel('Zpět na přehled').click();
  await page.locator('.card').first().waitFor();
  await page.reload();
  await page.locator('.card').first().waitFor();
  await start(page);
  await pick('Galerie', ['L2']);
  if (await page.locator('dialog[open] .btn-main').count()) await page.locator('dialog[open] .btn-main').click();
  await wait(300);
  if (!await page.locator('.tool', { hasText: 'Vložit vzhled' }).count()) { await T.tap(at(a).x, at(a).y); await wait(300); }
  await tool('Vložit vzhled');
  await wait(400);
  d = await doc();
  const p = d.layers.find((l) => l.asset);
  check('zkopírovaný vzhled jde vložit i v jiném projektu', look({ ...p, dateAs: a.dateAs }) === look(a) && !p.date, look(p));
  check('po vložení tlačítko zmizí', await page.locator('.tool', { hasText: 'Vložit vzhled' }).count() === 0);

  check('přenášení: žádná chyba v konzoli', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
