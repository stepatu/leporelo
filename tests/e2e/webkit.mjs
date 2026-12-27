/**
 * Volitelná zkouška ve WebKitu (jádro Safari). Na Ubuntu:
 *   apt install webkit2gtk-driver xvfb && xvfb-run -a npm run e2e:webkit
 */
import { spawn } from 'node:child_process';
import { globSync } from 'node:fs';
import { createServer as vite } from 'vite';
import { core } from './core.mjs';
import { pages } from './pages.mjs';

const PORT = 4477;
const driver = spawn('WebKitWebDriver', [`--port=${PORT}`], { stdio: 'ignore' });
const wd = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (j.value?.error) throw new Error(`${path.split('/').slice(3).join('/')}: ${j.value.message || j.value.error}`);
  return j.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (!ok) failed++; console.log(`${ok ? '  ok ' : 'CHYBA'}  ${n}${d ? `  (${d})` : ''}`); };

let sid, dev, site;
try {
  await sleep(500);
  const s = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'MiniBrowser', 'webkitgtk:browserOptions': { binary: globSync('/usr/lib/*/webkit2gtk-4*/MiniBrowser')[0], args: ['--automation'] } } } });
  sid = `/session/${s.sessionId}`;
  console.log('WebKit', s.capabilities.browserVersion);
  await wd('POST', `${sid}/timeouts`, { script: 60000, pageLoad: 20000 });
  await wd('POST', `${sid}/window/rect`, { width: 420, height: 860 });
  const page = {
    goto: (url) => wd('POST', `${sid}/url`, { url }),
    async evaluate(fn, arg) {
      const r = await wd('POST', `${sid}/execute/async`, {
        script: `const cb = arguments[1]; Promise.resolve().then(() => (${fn})(arguments[0])).then((v) => cb({ v }), (e) => cb({ e: String(e && e.stack || e) }));`, args: [arg ?? null],
      });
      if (r.e) throw new Error(r.e);
      return r.v;
    },
  };
  const click = async (css, text) => {
    for (let i = 0; i < 60; i++) {
      const el = await wd('POST', `${sid}/execute/sync`, { script: `return [...document.querySelectorAll(arguments[0])].find((e) => !arguments[1] || e.textContent.includes(arguments[1])) ?? null`, args: [css, text ?? null] });
      if (el) { await wd('POST', `${sid}/element/${Object.values(el)[0]}/click`, {}); await sleep(150); return; }
      await sleep(100);
    }
    throw new Error(`nenalezeno: ${css} ${text ?? ''}`);
  };
  const drag = async (a, b) => {
    await wd('POST', `${sid}/actions`, { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [
      { type: 'pointerMove', x: a[0], y: a[1], duration: 0 }, { type: 'pointerDown', button: 0 },
      ...(b ? [1, 2, 3, 4, 5, 6].map((i) => ({ type: 'pointerMove', duration: 20, x: Math.round(a[0] + ((b[0] - a[0]) * i) / 6), y: Math.round(a[1] + ((b[1] - a[1]) * i) / 6) })) : []),
      { type: 'pointerUp', button: 0 },
    ] }] });
    await sleep(350);
  };

  dev = await vite({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error' });
  await dev.listen();
  await core(page, dev.resolvedUrls.local[0].replace(/\/$/, ''), check);

  site = await pages();
  await page.goto(site.url);
  await click('.btn', 'Nový projekt');
  await click('.start', 'Příspěvek');
  await sleep(400);
  // galerii v automatu otevřít nejde, soubory proto vložíme do pole přímo
  await page.evaluate(() => { HTMLInputElement.prototype.click = function () { window.picker = this; }; });
  const add = async (n) => {
    await click('.tool', 'Galerie');
    await page.evaluate(async (n) => {
      const dt = new DataTransfer();
      for (let i = 0; i < n; i++) {
        const c = document.createElement('canvas'), wide = i % 2 === 0; c.width = wide ? 1800 : 1200; c.height = wide ? 1200 : 1800;
        const x = c.getContext('2d'); x.fillStyle = `hsl(${i * 60} 70% 50%)`; x.fillRect(0, 0, 1800, 1800); x.fillStyle = '#fff'; x.font = '600px sans-serif'; x.fillText(String(i + 1), 400, 900);
        dt.items.add(new File([await new Promise((ok) => c.toBlob(ok, 'image/jpeg'))], `${i}.jpg`, { type: 'image/jpeg' }));
      }
      window.picker.files = dt.files;
      window.picker.dispatchEvent(new Event('change'));
      for (let i = 0; i < 150 && !document.querySelector('dialog[open]'); i++) await new Promise((r) => setTimeout(r, 100));
    }, n);
    await sleep(300);
  };
  const read = () => page.evaluate(() => new Promise((ok, fail) => {
    const r = indexedDB.open('leporelo');
    r.onerror = () => fail(r.error);
    r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result[0].doc); }; };
  }));
  await add(6);
  await click('dialog .btn-main');
  await sleep(1500);
  let d = await read();
  check('WebKit: 6 fotek rozložených a uložených do IndexedDB', d.frames === 2 && d.layers.length === 6 && d.layers.every((l) => l.asset && l.grid));
  await click('.tool', 'Rozvržení');
  await sleep(400);
  const r = await page.evaluate(() => { const b = document.querySelector('.stage').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; });
  const c = [Math.round(r[0] + r[2] / 2 - 60), Math.round(r[1] + r[3] / 2 - 120)];
  await drag(c);
  await click('.tool', 'Úpravy');
  await click('.filter-chip', 'Černobílá');
  await click('.tab', 'Kontrast');
  await click('.tool', 'Efekty');
  await click('.tool', 'Styl');
  await sleep(1200);
  d = await read();
  check('WebKit: výběr klepnutím a barevné úpravy', d.layers.filter((l) => l.flt?.id === 'cb').length === 1);
  if (process.env.SHOT) (await import('node:fs')).writeFileSync(process.env.SHOT, Buffer.from(await wd('GET', `${sid}/screenshot`), 'base64'));
  await click('.topbar .btn', 'Export');
  await click('.export .btn', 'Vytvořit');
  const sizes = await page.evaluate(async () => {
    while (!document.querySelector('.thumbs')) await new Promise((r) => setTimeout(r, 100));
    return Promise.all([...document.querySelectorAll('.thumbs img')].map(async (i) => { i.loading = 'eager'; await i.decode(); return `${i.naturalWidth}×${i.naturalHeight}`; }));
  });
  check('WebKit: export', sizes.length === 2 && sizes.every((x) => x === '1080×1440'), sizes.join());
  if (process.env.SHOT) (await import('node:fs')).writeFileSync(process.env.SHOT.replace('.png', '-2.png'), Buffer.from(await wd('GET', `${sid}/screenshot`), 'base64'));
  // --- video přímo v jádru Safari ---
  const can = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.4d0028', width: 720, height: 960 }).catch(() => ({}))).supported === true);
  if (!can) console.log('  --   WebKit: tahle sestava neumí vyrobit H.264, video přeskakuji');
  else {
    await page.goto(site.url);
    await click('.btn', 'Nový projekt');
    await click('.start', 'Příspěvek');
    await sleep(400);
    await page.evaluate(() => { HTMLInputElement.prototype.click = function () { window.picker = this; }; });
    await click('.tool', 'Galerie');
    const b64 = (await import('node:fs')).readFileSync('tests/fixtures/clip-h264-otocene.mov').toString('base64');
    await page.evaluate(async (b64) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'IMG_1.MOV', { type: 'video/quicktime' }));
      window.picker.files = dt.files;
      window.picker.dispatchEvent(new Event('change'));
      for (let i = 0; i < 100 && !document.querySelector('.tool-done') && ![...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('nepodařilo')); i++) await new Promise((r) => setTimeout(r, 100));
    }, b64);
    const state = await page.evaluate(() => ({ ok: !!document.querySelector('.tool-done'), toast: document.querySelector('.toast')?.textContent ?? '' }));
    check('WebKit: import videa z telefonu', state.ok, state.toast);
    await sleep(900);
    check('WebKit: video v editoru běží', await page.evaluate(() => [...document.querySelectorAll('.players video')].some((e) => !e.paused && e.currentTime > 0)));
    if (state.ok) {
      await click('.tool', 'Hotovo');
      await click('.topbar .btn', 'Export');
      await click('.size-card', 'Menší');
      await click('.export .btn', 'Vytvořit');
      const out = await page.evaluate(async () => {
        for (let i = 0; i < 400 && !document.querySelector('.thumbs') && !document.querySelector('.export .btn-wide'); i++) await new Promise((r) => setTimeout(r, 100));
        const v = document.querySelector('.thumbs video');
        if (!v) return document.querySelector('.export')?.textContent;
        if (v.readyState < 1) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
        return `${v.videoWidth}×${v.videoHeight}, ${v.duration.toFixed(1)} s`;
      });
      check('WebKit: export videa do MP4', out === '720×960, 2.0 s', out);
    }
  }
  // --- záloha a obnova po smazání všeho ---
  await page.goto(site.url);
  await sleep(500);
  await page.evaluate(() => { HTMLInputElement.prototype.click = function () { window.picker = this; }; HTMLAnchorElement.prototype.click = function () {}; const make = URL.createObjectURL; URL.createObjectURL = (b) => { if (b.type === 'application/zip') window.zip = b; return make.call(URL, b); }; });
  /** Kolik je v úložišti čeho a součet délek; `clear` ho zároveň vyprázdní. */
  const store = (clear) => page.evaluate((clear) => new Promise((ok, fail) => {
    const r = indexedDB.open('leporelo');
    r.onerror = () => fail(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction(['projects', 'assets'], 'readwrite'), p = tx.objectStore('projects').getAll(), a = tx.objectStore('assets').getAll();
      a.onsuccess = () => { if (clear) { tx.objectStore('projects').clear(); tx.objectStore('assets').clear(); } };
      tx.oncomplete = () => { r.result.close(); ok([p.result.length, a.result.length, a.result.reduce((s, x) => s + x.full.byteLength + x.prev.byteLength + (x.video?.size ?? x.video?.byteLength ?? 0), 0)].join()); };
    };
  }), clear);
  await click('.home-top .link', 'Záloha');
  await click('.backup .btn', 'Zálohovat všechno');
  await page.evaluate(async () => { for (let i = 0; i < 100 && ![...document.querySelectorAll('.backup button')].some((b) => b.textContent.startsWith('Stáhnout')); i++) await new Promise((r) => setTimeout(r, 100)); [...document.querySelectorAll('.backup button')].find((b) => b.textContent.startsWith('Stáhnout')).click(); });
  await sleep(600);
  await click('.backup .btn', 'Mám uloženo');
  await click('.backup .btn', 'Zavřít');
  const before = await store(true), none = await store(false);
  await click('.home-top .link', 'Záloha');
  await click('.backup .btn', 'Obnovit ze zálohy');
  const told = await page.evaluate(async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([window.zip], 'zaloha.zip', { type: 'application/zip' }));
    window.picker.files = dt.files;
    window.picker.dispatchEvent(new Event('change'));
    for (let i = 0; i < 100 && ![...document.querySelectorAll('.toast')].some((t) => t.textContent.startsWith('Obnoveno')); i++) await new Promise((r) => setTimeout(r, 100));
    return [...document.querySelectorAll('.toast')].at(-1)?.textContent ?? document.querySelector('.backup')?.textContent;
  });
  const after = await store(false);
  check('WebKit: záloha vrátí i smazané projekty s fotkami a videi', none === '0,0,0' && after === before && told.startsWith('Obnoveno'), `${before} → ${after}, ${told}`);
  await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 400)); [...document.querySelectorAll('.card-open')][0].click(); });
  await sleep(1200);
  check('WebKit: obnovený projekt jde otevřít', await page.evaluate(() => !!document.querySelector('.stage') && ![...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('chybí'))));

  const sw = await page.evaluate(async () => { if (!navigator.serviceWorker) return null; await navigator.serviceWorker.ready; return (await caches.keys()).join(); });
  if (sw === null) console.log('  --   WebKit: service worker není v této verzi zapnutý');
  else {
    check('WebKit: service worker a mezipaměť', sw.startsWith('leporelo-'), sw);
    await page.goto(site.url); await sleep(300);
    await site.stop(); site = null;
    await wd('POST', `${sid}/refresh`, {});
    await sleep(700);
    check('WebKit: offline start', await page.evaluate(() => document.querySelectorAll('.card').length) >= 1);
  }
} catch (e) { check('zkouška doběhla', false, e.message); }
finally {
  if (sid) await wd('DELETE', sid).catch(() => {});
  driver.kill();
  await dev?.close(); await site?.stop();
}
console.log(`\n${total - failed} z ${total} prošlo`);
process.exit(failed ? 1 : 0);
