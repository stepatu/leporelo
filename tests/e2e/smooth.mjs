/** Hodně projektů s fotkami v rámečcích: paměť nesmí růst a při listování se nesmí nic malovat znovu. */
import { open } from './ui.mjs';

export async function smooth(browser, base, device, check) {
  const o = await open(browser, base, device), { page, T } = o, wait = (ms) => page.waitForTimeout(ms);
  try {
    await page.addInitScript(() => {
      const make = document.createElement.bind(document), all = [];
      document.createElement = (t, x) => { const e = make(t, x); if (t === 'canvas') all.push(e); return e; };
      window.canvasMB = () => all.reduce((s, c) => s + c.width * c.height * 4, 0) / 1e6;
      const p = CanvasRenderingContext2D.prototype, radial = p.createRadialGradient;
      window.painted = 0;
      p.createRadialGradient = function (...a) { window.painted++; return radial.apply(this, a); };
    });
    await page.evaluate(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open('leporelo'); r.onsuccess = () => ok(r.result); }), old = (Date.now() - 3600e3).toString(36), id = (n) => `${old}a${n}`;
      const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
      const x = c.getContext('2d'), bytes = [];
      for (let i = 0; i < 9; i++) { x.fillStyle = `hsl(${i * 40} 60% 55%)`; x.fillRect(0, 0, 1200, 900); x.fillStyle = '#fff'; x.fillRect(200, 200, 300 + i * 40, 300); bytes.push(await (await new Promise((r) => c.toBlob(r, 'image/jpeg'))).arrayBuffer()); }
      await new Promise((ok) => {
        const tx = db.transaction(['assets', 'projects'], 'readwrite');
        bytes.forEach((b, i) => tx.objectStore('assets').put({ id: id(i), w: 1200, h: 900, created: Date.now(), type: 'image/jpeg', full: b, prevType: 'image/jpeg', prev: b }));
        for (let p = 0; p < 24; p++) tx.objectStore('projects').put({ id: `p${p}`, name: `Projekt ${p}`, created: p, updated: 1e12 - p, doc: { ratio: '3:4', frames: 3, bg: '#FFFFFF', kind: 'post', grids: [], layers: bytes.map((_, i) => ({ id: `l${p}-${i}`, type: 'photo', x: Math.floor(i / 3) * 1080 + 540, y: 240 + (i % 3) * 470, w: 900, h: 440, rot: 0, mask: 'rect', asset: id(i), iw: 1200, ih: 900, cx: 0, cy: 0, cz: 1, frm: { id: 'policko', k: 1 }, adj: { bri: 0.1, gr: 0.4 } })) } });
        tx.oncomplete = ok;
      });
      db.close();
    });
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('.card-pic img').length >= 2, null, { timeout: 15000 });
    // projekt se otevře dřív, než se chybějící náhledy stihnou dodělat
    await page.locator('.card-open').nth(20).click();
    await page.waitForSelector('.stage');
    await wait(900);
    check('otevřít projekt jde i během doplňování náhledů', await page.locator('.toast', { hasText: 'chybí' }).count() === 0);
    await page.evaluate(() => { window.painted = 0; });
    for (let i = 0; i < 2; i++) { await T.gesture([[{ x: 330, y: 300 }, { x: 60, y: 300 }]]); await wait(350); }
    await T.gesture([[{ x: 60, y: 300 }, { x: 330, y: 300 }]]);
    await wait(350);
    // každá fotka se smí připravit nejvýš jednou, na jednu připadají nanejvýš čtyři přechody
    const painted = await page.evaluate(() => window.painted);
    check('při listování se hotové fotky nemalují znovu', painted <= 9 * 4, `${painted} přechodů`);
    await page.getByLabel('Zpět na přehled').click();
    await page.waitForFunction(() => document.querySelectorAll('.card-pic img').length === 24, null, { timeout: 20000 });
    check('všem projektům se doplní náhled', await page.locator('.card').count() === 24);
    await wait(400);
    const first = await page.evaluate(() => window.canvasMB());
    for (let i = 0; i < 3; i++) {
      await page.locator('.card-open').nth(i).click();
      await page.waitForSelector('.stage');
      await wait(350);
      await page.getByLabel('Zpět na přehled').click();
      await page.locator('.card').first().waitFor();
      await wait(200);
    }
    const last = await page.evaluate(() => window.canvasMB());
    check('otevírání dalších projektů nezabírá víc paměti', first < 8 && last < first + 1, `${first.toFixed(1)} → ${last.toFixed(1)} MB`);
    // chybějící soubor se ohlásí, i když je fotka až na dalším snímku a načítá se dodatečně
    await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('leporelo'); r.onsuccess = () => { const tx = r.result.transaction('assets', 'readwrite'), st = tx.objectStore('assets'), q = st.getAllKeys(); q.onsuccess = () => st.delete(q.result.at(-1)); tx.oncomplete = () => { r.result.close(); ok(); }; }; }));
    await page.locator('.card-open').first().click();
    await page.locator('.toast', { hasText: '1 soubor chybí' }).waitFor({ timeout: 5000 });
    check('chybějící fotka z dalšího snímku se ohlásí', true);
    check('hodně projektů: žádná chyba v konzoli', !o.errors.length, o.errors.join(' | '));
  } finally { await o.ctx.close(); }
}
