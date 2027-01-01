/** Počítadlo Carcassonne: body, displej, uložení, offline a soužití se service workerem Švenku. */
export async function carcassonne(browser, base, device, check, { goOffline }) {
  const ctx = await browser.newContext({ ...device }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // zámek displeje napodobíme: první pokus telefon odmítne, po klepnutí ho dá
  await page.addInitScript(() => {
    window.locks = [];
    let n = 0;
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => {
      if (!n++) throw new DOMException('bez klepnutí', 'NotAllowedError');
      const l = new EventTarget(); window.locks.push(l); return l;
    } } });
  });
  const scores = () => page.locator('.players button > strong').allTextContents().then((a) => a.join(' '));
  const write = async (who, type, n, more) => {
    await page.click('#torec');
    await page.click(`#types [data-t=${type}]`);
    if (n) await page.click(`#quick button:text-is("${n}")`);
    await more?.();
    for (const c of who) await page.click(`#who [data-c=${c}]`);
    await page.click('#ok');
  };
  try {
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.goto(`${base}carcassonne/`);
    check('počítadlo se otevře i s nainstalovaným Švenkem', await page.title() === 'Počítadlo Carcassonne');
    check('displej: odmítnutý zámek je vidět', await page.locator('#awake').textContent() === 'Displej zhasíná');

    await page.fill('#name-blue', 'Řehoř');
    await page.click('.seat[data-c=yellow] button');
    await page.click('#start');
    await page.waitForSelector('#awake.on');
    check('displej: po klepnutí zůstane zapnutý', await page.evaluate(() => window.locks.length) === 1);
    await page.evaluate(() => window.locks[0].dispatchEvent(new Event('release')));
    check('displej: pád zámku je vidět', await page.locator('#awake').textContent() === 'Displej zhasíná');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForSelector('#awake.on');
    check('displej: po návratu do appky se zámek obnoví', await page.evaluate(() => window.locks.length) === 2);

    await write(['blue'], 'city', 6, () => page.click('[data-s="1"]'));
    await write(['yellow'], 'mon');
    await write(['blue', 'yellow'], 'road', 3);
    check('body: město s erbem, klášter a společná cesta', await scores() === '17 12', await scores());
    await page.click('#undo');
    check('zpět smaže poslední zápis', await scores() === '14 9', await scores());
    await page.click('[data-a=end]');
    await write(['yellow'], 'city', 4);
    await write(['yellow'], 'field', 3);
    check('závěr: nedokončené město po bodu a louka', await scores() === '22 14', await scores());

    await page.evaluate(() => navigator.serviceWorker.getRegistration('./').then((r) => r.scope.endsWith('/carcassonne/') || Promise.reject(r.scope)));
    await page.waitForFunction(() => caches.keys().then((k) => k.some((n) => n.startsWith('carcassonne-'))));
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/carcassonne/sw.js'));
    await goOffline();
    await page.reload();
    await page.waitForSelector('.players button');
    check('offline: počítadlo běží a hra zůstala', await scores() === '22 14', await scores());
    await page.evaluate(() => document.fonts.ready);
    check('offline: písma jsou uložená', await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length) >= 4);
    await page.goto(base);
    check('offline: Švenk se dál otevře sám', (await page.title()).includes('Švenk'), await page.title());
    check('počítadlo bez chyb', !errors.length, errors.join('; '));
  } finally { await ctx.close(); }
}
