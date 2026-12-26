/** Průchod sestavenou appkou jako na iPhonu: prsty, galerie, úpravy, export, offline. */
import { touches } from './touch.mjs';

const VIEW = { width: 393, height: 760 };

/** Čte projekt rovnou z IndexedDB, appka kvůli testům nic navíc neposkytuje. */
const saved = (page) => page.evaluate(() => new Promise((ok, fail) => {
  const r = indexedDB.open('leporelo');
  r.onerror = () => fail(r.error);
  r.onsuccess = () => {
    const q = r.result.transaction('projects').objectStore('projects').getAll();
    q.onsuccess = () => { r.result.close(); ok(q.result.sort((a, b) => b.updated - a.updated).map(({ thumb, ...p }) => ({ ...p, thumb: thumb?.byteLength ?? 0 }))); };
  };
}));
const picture = (page, w, h, hue) => page.evaluate(async ([w, h, hue]) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue} 80% 60%)`); g.addColorStop(1, `hsl(${hue + 90} 70% 35%)`);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.9).split(',')[1];
}, [w, h, hue]);

export async function ui(browser, base, device, check, { goOffline }) {
  const ctx = await browser.newContext({ ...device, defaultBrowserType: undefined, viewport: VIEW, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [], foreign = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) foreign.push(r.url()); });
  // napodobí iOS: sdílení projde jen s čerstvým klepnutím
  await page.addInitScript(() => {
    window.shared = [];
    navigator.canShare = (d) => !!d.files?.length;
    navigator.share = async (d) => {
      if (!navigator.userActivation.isActive) throw new DOMException('bez klepnutí', 'NotAllowedError');
      window.shared.push(...d.files.map((f) => ({ name: f.name, type: f.type, size: f.size })));
    };
  });
  await page.goto(base);
  const T = await touches(page);
  const tool = (t) => page.locator('.tool', { hasText: t }).click();
  // stejná cesta jako na telefonu: odchod z appky hned uloží rozdělanou práci
  const doc = async () => {
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.visibilityState;
    });
    await page.waitForTimeout(120);
    return (await saved(page))[0].doc;
  };
  // stejný výpočet pohledu jako v appce: první snímek uprostřed plochy
  const box = async () => page.locator('.stage').boundingBox();
  let b, z;
  const at = (x, y, H = 1350, frame = 0) => ({ x: b.x + b.width / 2 + (x - (frame + 0.5) * 1080) * z, y: b.y + b.height / 2 + (y - H / 2) * z });

  // --- nový projekt a fotky ---
  await page.click('text=Nové leporelo');
  await page.click('.tpl:has-text("Prázdné plátno")');
  await page.waitForSelector('.stage');
  b = await box();
  z = Math.min((b.height - 64) / 1350, (b.width * 0.9) / 1080);
  const files = [];
  for (const [i, s] of [[2400, 1800], [1500, 2000], [6000, 1500]].entries()) {
    files.push({ name: `f${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(await picture(page, ...s, i * 100), 'base64') });
  }
  const pick = async (open, list) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), open()]); await fc.setFiles(list); await page.waitForSelector('.toast'); await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 15000 }); };
  await pick(() => tool('Fotky'), files);
  await page.waitForTimeout(1500);
  let d = (await saved(page))[0].doc;
  check('změny se uloží samy', d.layers.length === 3);
  check('více fotek najednou, každá na dalším snímku', d.layers.length === 3 && d.layers.map((l) => Math.floor((l.x - l.w / 2 + 1) / 1080)).join() === '0,1,2');

  // --- posun, zvětšení, otočení ---
  const [p0] = d.layers;
  const c0 = at(p0.x, p0.y);
  await T.gesture([[c0, { x: c0.x - 120, y: c0.y }]]);
  let after = await doc();
  check('bez výběru jeden prst jen listuje', after.layers[0].x === p0.x);
  await page.waitForTimeout(500);
  await page.locator('.mini').tap({ position: { x: 100, y: 30 } });
  // zpět na první snímek
  await T.gesture([[{ x: 60, y: 300 }, { x: 380, y: 300 }]], 6);
  await T.gesture([[{ x: 60, y: 300 }, { x: 380, y: 300 }]], 6);
  await page.waitForTimeout(700);
  await T.tap(c0.x, c0.y);
  await page.waitForTimeout(300);
  check('klepnutí vybere fotku', await page.locator('.tool', { hasText: 'Výřez' }).count() === 1);
  await T.gesture([[c0, { x: c0.x + 62, y: c0.y + 47 }]]);
  after = (await doc()).layers[0];
  const tapSlop = 8 / z; // práh, který odlišuje klepnutí od tahu
  check('vybranou fotku jeden prst posune', Math.abs(after.x - p0.x - 62 / z) < tapSlop + 1 && Math.abs(after.y - p0.y - 47 / z) < tapSlop + 1,
    `o ${Math.round(after.x - p0.x)}, ${Math.round(after.y - p0.y)} jednotek`);

  const c1 = at(after.x, after.y), R = 40, turn = (30 * Math.PI) / 180, k = 1.5;
  await T.gesture([
    [{ x: c1.x - R, y: c1.y }, { x: c1.x - R * k * Math.cos(turn), y: c1.y - R * k * Math.sin(turn) }],
    [{ x: c1.x + R, y: c1.y }, { x: c1.x + R * k * Math.cos(turn), y: c1.y + R * k * Math.sin(turn) }],
  ], 16);
  const big = (await doc()).layers[0];
  check('dva prsty zvětší a otočí', Math.abs(big.w / after.w - k) < 0.12 && Math.abs(big.rot - turn) < 0.12, `${(big.w / after.w).toFixed(2)}×, ${((big.rot * 180) / Math.PI).toFixed(0)}°`);
  check('fotka přesahuje přes hranu dvou snímků', big.x + big.w / 2 > 1080 && big.x - big.w / 2 < 1080);

  // tažení ke kraji obrazovky popotáhne pás
  const c2 = at(big.x, big.y);
  await T.gesture([[c2, { x: 386, y: c2.y }]], 10, 700);
  const far = (await doc()).layers[0];
  check('u kraje obrazovky se pás sám posouvá', far.x - big.x > (386 - c2.x) / z + 150, `o ${Math.round(far.x - big.x)} jednotek`);

  // --- zpět / znovu ---
  const undo = page.getByLabel('Zpět o krok'), redo = page.getByLabel('Znovu');
  await undo.click();
  check('zpět vrátí poslední gesto', Math.abs((await doc()).layers[0].x - big.x) < 1e-6);
  await redo.click();
  check('znovu ho zopakuje', Math.abs((await doc()).layers[0].x - far.x) < 1e-6);
  for (let i = 0; i < 8 && !(await undo.isDisabled()); i++) await undo.click();
  check('zpět až na prázdné plátno', (await doc()).layers.length === 0 && await undo.isDisabled());
  while (!(await redo.isDisabled())) await redo.click();
  d = await doc();
  check('znovu až na konec', d.layers.length === 3 && Math.abs(d.layers[0].x - far.x) < 1e-6);

  // --- vrstvy přes seznam a lištu ---
  await tool('Vrstvy');
  check('seznam vrstev', await page.locator('.layers li').count() === 3);
  await page.locator('.layer-pick').last().click();
  const bottom = d.layers[0].id, order = async () => (await doc()).layers.map((l) => l.id);
  await tool('Dopředu');
  check('dopředu', (await order()).indexOf(bottom) > 0);
  await tool('Dozadu');
  check('dozadu', (await order()).indexOf(bottom) === 0);
  await tool('Duplikovat');
  check('duplikovat', (await order()).length === 4);
  await tool('Smazat');
  check('smazat', (await order()).length === 3);
  await page.locator('.toast button', { hasText: 'Vrátit' }).click();
  check('smazanou vrstvu jde vrátit z hlášky', (await order()).length === 4);

  // --- výřez ---
  await tool('Vrstvy');
  await page.locator('.layer-pick').nth(2).click();
  await page.waitForTimeout(350);
  const sel = async () => page.locator('.tool', { hasText: 'Výřez' });
  await (await sel()).click();
  const mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await T.gesture([[{ x: mid.x - 40, y: mid.y }, { x: mid.x - 80, y: mid.y }], [{ x: mid.x + 40, y: mid.y }, { x: mid.x + 80, y: mid.y }]]);
  await T.gesture([[mid, { x: mid.x + 30, y: mid.y + 30 }]]);
  d = await doc();
  const cropped = d.layers.find((l) => l.cz > 1.5);
  check('výřez: zvětšení a posun uvnitř rámečku', !!cropped && cropped.cx > 0 && cropped.cy > 0, cropped && `${cropped.cz.toFixed(2)}×`);
  await tool('Hotovo'); await tool('Hotovo');

  // --- text ---
  await tool('Text');
  await page.locator('.write').fill('Žluťoučký kůň\nu řeky');
  await page.locator('.writer .btn', { hasText: 'Hotovo' }).click();
  await tool('Písmo');
  await page.locator('.font-chip', { hasText: 'Plakát' }).click();
  await tool('Barva');
  await page.getByLabel('Rajče').click();
  await tool('Velikost');
  await page.getByLabel('Velikost textu').fill('700');
  await page.getByLabel('Vlevo').click();
  const text = (await doc()).layers.find((l) => l.type === 'text');
  check('text: obsah, písmo, barva, velikost, zarovnání',
    text.text === 'Žluťoučký kůň\nu řeky' && text.font === 'plakat' && text.color === '#E5412B' && text.size > 300 && text.align === 'left', `velikost ${text.size}`);
  await tool('Hotovo');

  // --- pozadí a snímky ---
  await tool('Pozadí');
  await page.getByLabel('Máta').click();
  check('barva pozadí', (await doc()).bg === '#A9D3C8');
  await tool('Snímky');
  await page.getByLabel('Přidat snímek').click();
  await page.locator('dialog button', { hasText: '1:1' }).click();
  await page.getByRole('slider', { name: 'Počet snímků' }).fill('20');
  await page.getByLabel('Zavřít').click();
  d = await doc();
  check('až 20 snímků a formát 1:1', d.frames === 20 && d.ratio === '1:1');
  await undo.click();
  await undo.click();
  d = await doc();
  check('počet i formát jdou vrátit', d.frames < 20 && d.ratio === '4:5', `${d.frames} snímků, ${d.ratio}`);

  // --- náhled ---
  await page.getByLabel('Náhled', { exact: true }).click();
  const before = await page.locator('.pv-count').textContent();
  await page.locator('.pv-track').evaluate((el) => el.scrollTo({ left: el.clientWidth * 3, behavior: 'instant' }));
  await page.waitForTimeout(200);
  check('náhled listuje po snímcích', (await page.locator('.pv-count').textContent()).startsWith('4 /') && before !== '4 / 5');
  await page.getByLabel('Zavřít náhled').click();

  // --- export ---
  await page.locator('.topbar .btn', { hasText: 'Export' }).click();
  await page.waitForSelector('.thumbs');
  await page.waitForTimeout(5500); // čerstvé klepnutí mezitím vyprší, jako u pomalejšího telefonu
  await page.locator('.btn', { hasText: 'Uložit do Fotek' }).click();
  const shared = await page.evaluate(() => window.shared);
  check('sdílení souborů z klepnutí', shared.length === d.frames && shared.every((f) => f.type === 'image/jpeg' && f.size > 5000), shared.map((f) => f.name).join(', '));
  const got = [];
  page.on('download', (x) => got.push(x.suggestedFilename()));
  await page.locator('.btn', { hasText: 'Stáhnout JPG' }).click();
  await page.waitForTimeout(d.frames * 400 + 300);
  check('záložní stažení', got.length === d.frames && got[0].endsWith('-01.jpg'), `${got.length} souborů`);
  await page.getByLabel('Zavřít', { exact: true }).click();

  // --- ukládání a offline ---
  await page.getByLabel('Zpět na přehled').click();
  await page.waitForSelector('.card');
  const rec = (await saved(page))[0];
  check('projekt má uložený náhled', rec.thumb > 1000);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await goOffline();
  await page.reload();
  await page.waitForSelector('.card');
  await page.locator('.card-open').click();
  await page.waitForSelector('.stage');
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length);
  check('offline: otevře se projekt i s písmy', fonts === 16, `${fonts} z 16 řezů`);
  await page.locator('.topbar .btn', { hasText: 'Export' }).click();
  await page.waitForSelector('.thumbs');
  check('offline: export funguje', await page.locator('.thumbs li').count() === rec.doc.frames);
  await page.getByLabel('Zavřít', { exact: true }).click();
  await page.getByLabel('Zpět na přehled').click();

  // --- šablona: rámečky mají přednost, přebytek se nabídne ---
  await page.click('text=Nové leporelo');
  await page.click('.tpl:has-text("Vlna")');
  await page.waitForSelector('.stage');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), tool('Fotky')]);
  await fc.setFiles(Array.from({ length: 7 }, (_, i) => ({ ...files[1], name: `v${i}.jpg` })));
  await page.waitForSelector('text=Rámečky jsou plné', { timeout: 15000 });
  const photos = async () => (await doc()).layers.filter((l) => l.type === 'photo');
  let ph = await photos();
  const slots = ph.length;
  check('šablona: fotky vyplní rámečky, zbytek čeká', slots === 5 && ph.every((l) => l.asset && l.mask === 'circle'));
  await page.locator('.toast button', { hasText: 'Přidat volně' }).click();
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 15000 });
  ph = await photos();
  check('zbylé fotky jdou přidat volně', ph.length === slots + 2, `${ph.length} fotek`);
  await page.getByLabel('Zpět na přehled').click();
  await page.getByLabel(/^Možnosti: Leporelo 2/).click();
  await page.locator('.menu button', { hasText: 'Smazat' }).click();
  await page.locator('.btn-main', { hasText: 'Smazat' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);

  // --- správa projektů ---
  await page.getByLabel(/^Možnosti/).click();
  await page.getByLabel('Název').fill('Léto u řeky');
  await page.locator('.btn', { hasText: 'Přejmenovat' }).click();
  await page.waitForSelector('text=Léto u řeky');
  await page.getByLabel(/^Možnosti/).click();
  await page.locator('.menu button', { hasText: 'Duplikovat' }).click();
  await page.waitForSelector('text=(kopie)');
  check('přejmenování a kopie projektu', await page.locator('.card').count() === 2);
  await page.getByLabel(/^Možnosti.*kopie/).click();
  await page.locator('.menu button', { hasText: 'Smazat' }).click();
  await page.locator('.btn-main', { hasText: 'Smazat' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  await page.locator('.card-open').click();
  await page.waitForSelector('.stage');
  await page.waitForTimeout(300);
  check('smazání kopie nesebere fotky originálu', await page.locator('.toast', { hasText: 'chybí' }).count() === 0);

  check('žádný požadavek mimo appku', foreign.length === 0, foreign.join(' '));
  check('žádná chyba v konzoli', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
