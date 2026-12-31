/** Šablony, rámečky k fotkám a rozvržení, která nejdou až do kraje. */
import { cells, open, start } from './ui.mjs';

export async function analog(browser, base, device, check) {
  const { ctx, page, tool, doc, pick, view, T, errors } = await open(browser, base, device);
  const photos = (d) => d.layers.filter((l) => l.type === 'photo');

  // --- šablona ---
  const shelf = async (t) => { await page.locator('.home-tabs button', { hasText: t }).click(); await page.waitForTimeout(250); };
  const part = (t) => page.locator('.tpl-folder section', { has: page.locator('h2', { hasText: t }) }).locator('.tpl strong').allTextContents();
  await shelf('Šablony');
  await page.waitForFunction(() => document.querySelectorAll('.tpl canvas').length > 5 && [...document.querySelectorAll('.tpl canvas')].every((c) => c.width > 0));
  check('šablony mají na úvodu složku s oddíly', (await part('Příspěvek')).join() === 'Analog z cest,Svatba,Deník,Galerie' && (await part('Story')).join() === 'Náš okamžik,Pár cvaků,Tři instantní,Rok na filmu');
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
  await shelf('Projekty');
  await page.locator('.card').first().waitFor();

  // --- rámečky ---
  await start(page);
  await pick('Galerie', ['EXIF']);
  if (await page.getByText('Hotovo', { exact: true }).count()) await tool('Hotovo');
  d = await doc();
  const v = await view(d, 0), c = v.at(photos(d)[0].x, photos(d)[0].y);
  await T.tap(c.x, c.y);
  await page.waitForTimeout(350);
  // kolik bodů na plátně má barvu výběru
  const marked = () => page.evaluate(() => { const c = document.querySelector('.stage'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 201 && d[i + 1] === 186 && d[i + 2] === 236) n++; return n; });
  const framed = await marked();
  await tool('Rámečky');
  await page.waitForTimeout(200);
  check('při výběru rámečku nezakrývá fotku obrys výběru', framed > 800 && (await marked()) < framed / 4, `${framed} → ${await marked()}`);
  check('skupiny rámečků', (await page.locator('.tabs .tab').allTextContents()).slice(0, 4).join() === 'Film,Okraje,Papír a instant,Datum');
  const names = [];
  for (const g of ['Film', 'Okraje', 'Papír a instant']) { await page.locator('.tab', { hasText: g }).first().click(); names.push(...(await page.locator('.frame-chip').allTextContents()).slice(1)); }
  check('rámečků je dost a vyřazené chybí', names.length >= 17 && !['Kinofilm', 'Přes perforaci', 'Kontaktní kopie', 'Vypilovaný okraj'].some((n) => names.includes(n)), `${names.length}`);
  await page.locator('.frame-chip', { hasText: 'Instantní úzký' }).click();
  await page.locator('.tab', { hasText: 'Šířka' }).click();
  await page.getByLabel('Šířka rámečku', { exact: true }).fill('1.5');
  d = await doc();
  check('rámeček a jeho šířka se uloží', photos(d)[0].frm.id === 'instant-mini' && photos(d)[0].frm.k === 1.5);
  // --- nápis na okraji filmu ---
  {
    await page.locator('.tab', { hasText: 'Nápis' }).click();
    const field = page.getByLabel('Vlastní nápis na rámečku');
    check('rámeček bez nápisu to řekne', await page.locator('.tray-note').isVisible() && !(await field.isVisible()));
    const now = photos(d)[0].frm;
    await page.locator('.tab', { hasText: 'Film' }).click();
    await page.locator('.frame-chip', { hasText: 'Perforace' }).first().click();
    await page.locator('.tab', { hasText: 'Nápis' }).click();
    const usual = page.locator('.date-chip', { hasText: 'ANALOG' }), pressed = (l) => l.getAttribute('aria-pressed');
    check('výchozí nápis je ANALOG', await pressed(usual) === 'true' && await field.inputValue() === '' && photos(await doc())[0].frm.t === undefined);
    const picture = () => page.evaluate(() => { const c = document.querySelector('.stage'); return c.toDataURL().length + ':' + c.height; });
    const plain = await picture(), size = await page.locator('.stage').boundingBox();
    await field.tap();
    await field.pressSequentially('Anna a Petr ');
    const typing = await page.locator('.stage').boundingBox(), low = await field.boundingBox();
    check('při psaní nápisu zůstane nad klávesnicí fotka i pole', typing.height < size.height && typing.height > 120 && low.y + low.height < page.viewportSize().height * 0.6 && !(await page.locator('.toolbar').isVisible()), `${typing.height} z ${size.height}`);
    // klepnutí na plochu psaní jen ukončí, fotka zůstane vybraná
    await page.locator('.type-cover').tap({ position: { x: 190, y: 150 } });
    await page.waitForTimeout(400);
    const back = await page.locator('.stage').boundingBox();
    check('vlastní nápis se uloží a plocha se vrátí', photos(await doc())[0].frm.t === 'Anna a Petr' && Math.abs(back.height - size.height) < 1 && await field.isVisible() && await page.locator('.type-cover').count() === 0 && await picture() !== plain);
    await page.locator('.tab', { hasText: 'Film' }).click();
    await page.locator('.frame-chip', { hasText: 'Svitek' }).click();
    check('nápis zůstane i po změně rámečku', photos(await doc())[0].frm.t === 'Anna a Petr' && photos(await doc())[0].frm.id === 'svitek');
    await page.locator('.tab', { hasText: 'Nápis' }).click();
    check('uložený nápis je v poli', await field.inputValue() === 'Anna a Petr');
    await page.locator('.date-chip', { hasText: 'Bez nápisu' }).click();
    const blank = photos(await doc())[0].frm.t;
    await usual.click();
    check('nápis jde vypnout i vrátit výchozí', blank === '' && photos(await doc())[0].frm.t === undefined && await pressed(usual) === 'true');
    await page.locator('.tab', { hasText: 'Papír a instant' }).click();
    await page.locator('.frame-chip', { hasText: 'Instantní úzký' }).click();
    check('šířka rámečku změnu přežije', photos(await doc())[0].frm.k === now.k);
  }
  // --- datum, okraj a rohy fungují i s rámečkem ---
  await page.locator('.tab', { hasText: /^Datum$/ }).click();
  await page.locator('.date-lit').first().click();
  await page.waitForTimeout(250);
  check('datum se předvyplní podle času vyfocení', photos(await doc())[0].date === '2026-05-23T14:07');
  // iPhone kreslí pole s datem širší než ikonu; vedlejší tlačítko musí zůstat klepnutelné
  check('kalendář nepřekrývá vedlejší tlačítko', await page.evaluate(() => {
    const pole = document.querySelector('.date-pick input'), c = document.querySelector('.date-lit').getBoundingClientRect();
    pole.style.cssText = 'min-width:260px;max-width:none;width:260px';
    const hit = document.elementFromPoint(c.x + 20, c.y + c.height / 2)?.className ?? '';
    pole.style.cssText = '';
    return hit.includes('date-lit');
  }));
  await page.locator('.date-lit').nth(2).click();
  await page.waitForTimeout(200);
  check('jde mít na fotce jen samotný čas', photos(await doc())[0].clock === 'only' && (await page.locator('.date-lit[aria-pressed="true"]').allTextContents()).join('|') === '14:07');
  await page.locator('.date-lit').nth(3).click();
  await page.waitForTimeout(200);
  check('jde ukázat i čas', photos(await doc())[0].clock === 'after');
  await page.locator('.date-lit').nth(4).click();
  await page.waitForTimeout(200);
  check('čas může být i před datem a vybraná je vždy jedna podoba', photos(await doc())[0].clock === 'before' && (await page.locator('.date-lit[aria-pressed="true"]').allTextContents()).join('|') === "14:07   23 05 '26");
  await page.getByLabel('Datum a čas na fotce').fill('2026-05-24T18:30');
  await page.waitForTimeout(150);
  d = await doc();
  check('datum jde přidat k rámečku a vybrat den', photos(d)[0].date === '2026-05-24T18:30' && photos(d)[0].dateAs === 'dmr' && photos(d)[0].frm.id === 'instant-mini');
  await page.locator('.date-chip', { hasText: 'Podle fotky' }).click();
  await page.waitForTimeout(150);
  check('jde se vrátit k času vyfocení', photos(await doc())[0].date === '2026-05-23T14:07' && await page.locator('.date-chip', { hasText: 'Podle fotky' }).isHidden());
  await page.getByLabel('Datum a čas na fotce').fill('2026-05-24T18:30');
  await page.waitForTimeout(120);
  check('datum nabízí pět podob s vybraným dnem', (await page.locator('.date-lit').allTextContents()).join('|') === "24 05 '26|24 05 2026|18:30|24 05 '26 18:30|18:30   24 05 '26");
  await page.locator('.date-lit').nth(1).click();
  await page.waitForTimeout(120);
  check('podoba data se uloží', photos(await doc())[0].dateAs === 'dmrrrr');
  const red = () => page.evaluate(() => { const c = document.querySelector('.stage'), p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < p.length; i += 4) if (p[i] === 229 && p[i + 1] === 65 && p[i + 2] === 43) n++; return n; });
  await tool('Styl');
  await page.locator('.tab', { hasText: 'Barva okraje' }).click();
  await page.getByLabel('Rajče').click();
  await page.locator('.tab', { hasText: /^Okraj$/ }).click();
  await page.getByLabel('Tloušťka okraje', { exact: true }).fill('0');
  await page.waitForTimeout(150);
  const none = await red();
  await page.getByLabel('Tloušťka okraje', { exact: true }).fill('60');
  await page.waitForTimeout(150);
  check('okraj ze Stylu se kreslí i kolem rámečku', (await red()) > none + 5000, `${none} → ${await red()}`);
  check('ani ve Stylu fotku nezakrývá obrys výběru', (await marked()) < framed / 4);
  await tool('Hotovo');

  // --- další snímek přidá jen samotné plus ---
  const side = v.at(1080, 720);
  await T.tap(side.x + 24, side.y - 120);
  await page.waitForTimeout(450);
  check('místo vedle plus nic nedělá', await page.locator('dialog[open]').count() === 0);
  await T.tap(side.x + 24, side.y);
  await page.waitForTimeout(450);
  check('plus otevře nový snímek', (await page.locator('dialog[open] h2').textContent()) === 'Nový snímek');
  await page.keyboard.press('Escape');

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
  // --- fotka na pozadí pod rozvržením ---
  await page.keyboard.press('Escape');
  if (await page.getByText('Hotovo', { exact: true }).count()) await tool('Hotovo');
  await tool('Pozadí');
  await pick(() => page.getByLabel('Fotka na pozadí', { exact: true }).click(), ['L2']);
  d = await doc();
  const back = () => photos(d).find((l) => l.back);
  check('fotka na pozadí vyplní snímek a leží vespod', d.layers[0].id === back()?.id && back().w === 1080 && back().h === 1440 && cells(d, 0).length === 3);
  const v2 = await view(d, 0), rim = v2.at(40, 700), was2 = back().cx;
  await T.gesture([[rim, { x: rim.x + 60, y: rim.y }]]);
  await page.waitForTimeout(200);
  d = await doc();
  check('pozadí jde prstem posunout, rámeček drží', back().cx !== was2 && back().x === 540 && back().w === 1080, `${was2} → ${back().cx}`);
  const one0 = cells(d, 0).find((l) => l.asset), spot = v2.at(one0.x, one0.y), assets = [back().asset, one0.asset];
  await tool('Hotovo');
  await T.hold([rim, spot], 520);
  await page.waitForTimeout(300);
  d = await doc();
  check('podržením se pozadí prohodí s fotkou v rozvržení', back().asset === assets[1] && d.layers.find((l) => l.id === one0.id).asset === assets[0]);
  await tool('Pozadí');
  await page.getByLabel('Odebrat fotku z pozadí').click();
  d = await doc();
  check('pozadí jde odebrat, rozvržení zůstane', !back() && cells(d, 0).length === 3);
  await tool('Pozadí');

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
  await shelf('Šablony');
  check('vlastní šablona je ve svém oddílu první', (await part('Příspěvek')).length === 5 && await page.locator('.tpl-del').count() === 1);
  await page.locator('.tpl').first().click();
  await page.waitForSelector('.stage');
  d = await doc();
  check('z vlastní šablony vznikne nový projekt', photos(d).length === 3 && photos(d).every((l) => !l.asset));
  await page.getByLabel('Zpět na přehled').click();
  await page.locator('.tpl-del').click();
  await page.locator('dialog .btn-main', { hasText: 'Smazat' }).click();
  await page.waitForTimeout(200);
  check('vlastní šablona jde smazat', await page.locator('.tpl-del').count() === 0);
  // --- řazení projektů ---
  await shelf('Projekty');
  await page.locator('.card').nth(2).waitFor();
  const order = () => page.locator('.card').evaluateAll((l) => l.map((e) => e.dataset.id)), was = await order();
  const mid = async (i) => { const b = await page.locator('.card').nth(i).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height * 0.6 }; };
  await T.hold([await mid(0), await mid(2)], 480);
  await page.waitForTimeout(400);
  const moved = await order();
  check('projekt jde podržením přetáhnout jinam', moved.join() === [was[1], was[2], was[0], ...was.slice(3)].join() && await page.locator('.stage').count() === 0);
  await page.reload();
  await page.locator('.card').nth(2).waitFor();
  check('pořadí se pamatuje i po znovuotevření', (await order()).join() === moved.join());
  await T.gesture([[await mid(1), await mid(0)]]);
  check('rychlé přejetí pořadí nemění', (await order()).join() === moved.join());
  await page.locator('.card-open').nth(1).click();
  await page.waitForSelector('.stage');
  check('klepnutí projekt pořád otevře', true);
  check('šablony a rámečky bez chyby v konzoli', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
