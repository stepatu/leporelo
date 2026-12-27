/** Šablony, rámečky k fotkám a rozvržení, která nejdou až do kraje. */
import { cells, open, start } from './ui.mjs';

export async function analog(browser, base, device, check) {
  const { ctx, page, tool, doc, pick, view, T, errors } = await open(browser, base, device);
  const photos = (d) => d.layers.filter((l) => l.type === 'photo');

  // --- šablona ---
  await page.locator('.home-foot .btn').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.tpl canvas')].every((c) => c.width > 0));
  check('šablony v novém projektu', (await page.locator('.tpl strong').allTextContents()).join() === 'Analog z cest,Svatba,Deník,Galerie,Náš okamžik,Pár cvaků,Tři instantní,Rok na filmu');
  await page.getByLabel('Šablona Analog z cest').click();
  await page.waitForSelector('.stage');
  await page.waitForTimeout(300);
  let d = await doc();
  check('Analog z cest má 11 snímků a 23 míst', d.ratio === '4:5' && d.frames === 11 && photos(d).length === 23 && photos(d).every((l) => !l.asset) && d.layers.filter((l) => l.type === 'text').length === 2);
  const film = photos(d).find((l) => l.frm);
  check('políčko filmu přechází přes hranu snímků', film.x - film.w / 2 < 1080 && film.x + film.w / 2 > 1080);
  await pick('Galerie', ['L1', 'P1', 'L2', 'P2', 'S1', 'L1', 'P1']);
  d = await doc();
  check('víc fotek naráz se rozmístí i na další snímky', photos(d).filter((l) => l.asset).length === 7 && cells(d, 3).every((l) => l.asset) && await page.locator('dialog[open]').count() === 0);
  check('fotky v šabloně mají filmový vzhled', photos(d).filter((l) => l.asset).every((l) => l.flt?.id === 'cesty'));
  await page.getByLabel('Zpět na přehled').click();
  await page.locator('.card').first().waitFor();

  // --- rámečky ---
  await start(page);
  await pick('Galerie', ['L1']);
  if (await page.getByText('Hotovo', { exact: true }).count()) await tool('Hotovo');
  d = await doc();
  const v = await view(d, 0), c = v.at(photos(d)[0].x, photos(d)[0].y);
  await T.tap(c.x, c.y);
  await page.waitForTimeout(350);
  await tool('Rámečky');
  check('skupiny rámečků', (await page.locator('.tabs .tab').allTextContents()).slice(0, 4).join() === 'Film,Okraje,Papír a instant,Šířka');
  const names = [];
  for (const g of ['Film', 'Okraje', 'Papír a instant']) { await page.locator('.tab', { hasText: g }).first().click(); names.push(...(await page.locator('.frame-chip').allTextContents()).slice(1)); }
  check('rámečků je dost a vyřazené chybí', names.length >= 17 && !['Kinofilm', 'Přes perforaci', 'Kontaktní kopie', 'Vypilovaný okraj'].some((n) => names.includes(n)), `${names.length}`);
  await page.locator('.frame-chip', { hasText: 'Instantní úzký' }).click();
  await page.locator('.tab', { hasText: 'Šířka' }).click();
  await page.getByLabel('Šířka rámečku', { exact: true }).fill('1.5');
  d = await doc();
  check('rámeček a jeho šířka se uloží', photos(d)[0].frm.id === 'instant-mini' && photos(d)[0].frm.k === 1.5);
  await tool('Hotovo');

  // --- rozvržení s okrajem ---
  await tool('Rozvržení');
  await page.waitForTimeout(300);
  await page.locator('.lay-edges button', { hasText: 'Vzdušné' }).click();
  await page.locator('.lay-tabs .tab', { hasText: /^2$/ }).click();
  await page.locator('.lay').first().click();
  await page.waitForTimeout(300);
  d = await doc();
  check('vzdušné rozvržení nechá kolem fotek místo', cells(d, 0).length === 2 && cells(d, 0).every((l) => l.x - l.w / 2 >= 148 && l.x + l.w / 2 <= 932 && l.y - l.h / 2 >= 100));
  await tool('Rozvržení').catch(() => undefined);
  if (!(await page.locator('.lay-edges').count())) await tool('Rozvržení');
  await page.waitForTimeout(300);
  await page.locator('.lay-edges button', { hasText: 'S popiskem' }).click();
  await page.locator('.lay-tabs .tab', { hasText: /^3$/ }).click();
  await page.locator('.lay').first().click();
  await page.waitForTimeout(500);
  d = await doc();
  const words = d.layers.filter((l) => l.type === 'text');
  check('rozvržení s popiskem přidá řádek pod fotky', words.length === 2 && words.every((t) => cells(d, 0).every((l) => t.y > l.y + l.h / 2)));
  // --- vlastní šablona a kopie bez fotek ---
  await page.getByLabel('Zpět na přehled').click();
  const menu = async (t) => { await page.locator('.card-more').first().click(); await page.locator('.menu button', { hasText: t }).click(); await page.waitForTimeout(400); };
  await page.locator('.card').nth(1).waitFor();
  const before = await page.locator('.card').count();
  await menu('Uložit jako šablonu');
  check('šablona se neplete mezi projekty', await page.locator('.card').count() === before);
  await menu('Duplikovat bez fotek');
  await page.locator('.card-open').first().click();
  await page.waitForSelector('.stage');
  d = await doc();
  check('kopie bez fotek má stejné rozvržení a texty', photos(d).length === 3 && photos(d).every((l) => !l.asset) && d.grids[0].pad.x === 82 && d.layers.filter((l) => l.type === 'text').length === 2);
  await page.getByLabel('Zpět na přehled').click();
  await page.locator('.home-foot .btn').click();
  await page.getByText('Moje šablony').waitFor();
  await page.locator('.tpl').first().click();
  await page.waitForSelector('.stage');
  d = await doc();
  check('z vlastní šablony vznikne nový projekt', photos(d).length === 3 && photos(d).every((l) => !l.asset));
  await page.getByLabel('Zpět na přehled').click();
  await page.locator('.home-foot .btn').click();
  await page.locator('.tpl-del').click();
  await page.locator('dialog .btn-main', { hasText: 'Smazat' }).click();
  await page.waitForTimeout(200);
  check('vlastní šablona jde smazat', await page.locator('.tpl-del').count() === 0);
  check('šablony a rámečky bez chyby v konzoli', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
