/** Průchod sestavenou appkou jako na iPhonu: prsty, galerie, rozvržení, stránky, úpravy, export, offline. */
import { touches } from './touch.mjs';

const VIEW = { width: 393, height: 760 };

/** Čte projekt rovnou z IndexedDB, appka kvůli testům nic navíc neposkytuje. */
const saved = (page) => page.evaluate(() => new Promise((ok, fail) => {
  const r = indexedDB.open('leporelo');
  r.onerror = () => fail(r.error);
  r.onsuccess = () => {
    const q = r.result.transaction('projects').objectStore('projects').getAll();
    q.onsuccess = () => { r.result.close(); ok(q.result.sort((a, b) => b.updated - a.updated).map(({ cover, ...p }) => ({ ...p, cover: cover?.byteLength ?? 0 }))); };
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

const exif = (when) => {
  const t = Buffer.alloc(64);
  t.write('II', 0, 'latin1'); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4);
  t.writeUInt16LE(1, 8); t.writeUInt16LE(0x8769, 10); t.writeUInt16LE(4, 12); t.writeUInt32LE(1, 14); t.writeUInt32LE(26, 18);
  t.writeUInt16LE(1, 26); t.writeUInt16LE(0x9003, 28); t.writeUInt16LE(2, 30); t.writeUInt32LE(20, 32); t.writeUInt32LE(44, 36);
  t.write(when, 44, 'latin1');
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]), head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};

export async function open(browser, base, device) {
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
  const doc = async () => {
    // stejná cesta jako na telefonu: odchod z appky hned uloží rozdělanou práci
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.visibilityState;
    });
    await page.waitForTimeout(120);
    return (await saved(page))[0].doc;
  };
  const files = {};
  for (const [name, w, h, hue] of [['L1', 1800, 1200, 0], ['L2', 1800, 1200, 60], ['P1', 1200, 1800, 120], ['P2', 1200, 1800, 200], ['S1', 1400, 1400, 260], ['PAN', 5400, 1500, 300]]) {
    files[name] = { name: `${name}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(await picture(page, w, h, hue), 'base64') };
  }
  // fotka s časem vyfocení uvnitř, jak ji ukládá foťák
  files.EXIF = { ...files.L1, name: 'EXIF.jpg', buffer: Buffer.concat([files.L1.buffer.subarray(0, 2), exif('2026:05:23 14:07:31'), files.L1.buffer.subarray(2)]) };
  const pick = async (act, names) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), typeof act === 'string' ? tool(act) : act()]);
    await fc.setFiles(names.map((n) => files[n]));
    await page.waitForFunction(() => ![...document.querySelectorAll('.toast')].some((t) => t.textContent.startsWith('Načítám')), null, { timeout: 15000 });
    await page.waitForTimeout(250);
  };
  /** Pohled v základním přiblížení, stejný výpočet jako v appce. */
  const view = async (d, frame) => {
    const b = await page.locator('.stage').boundingBox(), H = { '3:4': 1440, '9:16': 1920, '1:1': 1080 }[d.ratio];
    const z = Math.min((b.height - 76) / H, (b.width * 0.83) / 1080), cy = b.y + (b.height - 40) / 2;
    return { z, H, at: (x, y) => ({ x: b.x + b.width / 2 + (x - (frame + 0.5) * 1080) * z, y: cy + (y - H / 2) * z }) };
  };
  return { ctx, page, T, tool, doc, files, pick, view, errors, foreign };
}
const leaves = (t) => ('l' in t ? [t.l] : t.k.flatMap(leaves));
export const cells = (d, frame) => { const g = d.grids.find((x) => x.frame === frame); return g ? leaves(g.tree).map((id) => d.layers.find((l) => l.id === id)) : []; };
export const start = async (page, format = '3:4') => { await page.locator('.home-foot .btn').click(); if (format === '3:4') await page.locator('.start', { hasText: 'Příspěvek' }).click(); else if (format === 'Reel') await page.locator('.start', { hasText: 'Reel' }).click(); else { await page.locator('.start', { hasText: 'Jiné' }).click(); await page.locator('.formats button', { hasText: format }).click(); } await page.waitForSelector('.stage'); await page.waitForTimeout(250); };

/** Rozvržení, stránky a volné fotky. */
export async function layouts(browser, base, device, check) {
  const { ctx, page, T, tool, doc, pick, view, errors } = await open(browser, base, device);
  await page.locator('.home-foot .btn').click();
  check('nový projekt: Příspěvek, Story, Reel, Jiné', (await page.locator('.start > span:last-child').allTextContents()).slice(0, 3).join() === '3:4,9:16,9:16');
  await page.locator('.start', { hasText: 'Jiné' }).click();
  check('formáty: 3:4 první, vše na výšku', (await page.locator('.formats strong').allTextContents()).join() === '3:4,9:16,4:5,1:1' && await page.locator('dialog .segmented [aria-pressed="true"]').textContent() === 'Na výšku');
  await page.locator('.formats button').first().click();
  await page.waitForSelector('.stage');
  await page.waitForTimeout(250);

  // --- víc fotek na jeden snímek ---
  const mid = await view({ ratio: '3:4' }, 0).then((v) => v.at(540, 720));
  await pick(async () => { await T.tap(mid.x, mid.y); }, ['L1', 'L2', 'P1', 'P2']);
  check('klepnutí na prázdný snímek otevře galerii a po výběru nabídne rozložení', await page.locator('dialog[open]').count() === 1);
  await page.locator('dialog .btn', { hasText: 'Jiné rozvržení' }).click();
  await page.locator('dialog .btn-main').click();
  let d = await doc();
  check('čtyři fotky na jednom snímku', d.frames === 1 && cells(d, 0).length === 4 && cells(d, 0).every((l) => l.asset));
  await page.locator('.layout-chip').first().click();
  await tool('Rozvržení');
  await tool('Rozvržení');
  await page.waitForTimeout(300);
  check('přehled rozvržení: skupina pro moje fotky je první, dole i 4 × 4', (await page.locator('.lay-all h3').first().textContent()).includes('4') && await page.locator('.lay').count() > 85);
  await page.locator('.lay-tabs .tab', { hasText: /^4$/ }).click();
  await page.locator('.lay').nth(1).click();
  await page.waitForTimeout(350);
  d = await doc();
  let c = cells(d, 0);
  check('rozvržení 1 / 1 / 2: naležato přes šířku, nastojato vedle sebe', c[0].w === 1080 && c[1].w === 1080 && c[2].w === 540 && c[0].iw > c[0].ih && c[2].iw < c[2].ih);
  check('vybrané rozvržení je v nabídce označené', await page.locator('.layout-chip[aria-pressed="true"]').count() === 1);
  await page.locator('.tab', { hasText: 'Mezery' }).first().click();
  await page.getByLabel('Mezery', { exact: true }).fill('20');
  await page.locator('.tab', { hasText: 'Okraj' }).click();
  await page.getByLabel('Okraj', { exact: true }).fill('30');
  d = await doc();
  c = cells(d, 0);
  check('mezery a okraj', c[0].w === 1020 && c[3].x - c[3].w / 2 - (c[2].x + c[2].w / 2) === 20);
  await tool('Rozvržení');
  await page.waitForTimeout(300);
  check('druhé klepnutí panel zavře', await page.locator('.mini').count() === 1);

  // --- tah za dělicí čáru ---
  let v = await view(d, 0);
  const tapCell = async (l) => { const p = v.at(l.x, l.y); await T.tap(p.x, p.y); await page.waitForTimeout(300); };
  await tapCell(c[2]);
  check('klepnutí vybere fotku v mřížce', await page.locator('.tool', { hasText: 'Uvolnit' }).count() === 1);
  const line = v.at(c[2].x + c[2].w / 2 + 10, c[2].y);
  await T.gesture([[line, { x: line.x + 50, y: line.y }]]);
  let e = cells(await doc(), 0);
  check('tah za čáru mezi fotkami mění jejich šířku', Math.abs(e[2].w - c[2].w - 50 / v.z) < 9 / v.z && e[2].w + e[3].w === c[2].w + c[3].w, `${c[2].w} → ${e[2].w}`);

  // --- výřez jen prstem uvnitř pole ---
  const p2 = v.at(e[2].x, e[2].y);
  await T.gesture([[{ x: p2.x - 20, y: p2.y }, { x: p2.x - 45, y: p2.y }], [{ x: p2.x + 20, y: p2.y }, { x: p2.x + 45, y: p2.y }]]);
  await T.gesture([[p2, { x: p2.x + 25, y: p2.y }]]);
  const z = cells(await doc(), 0);
  check('prsty hýbou výřezem, pole zůstává', z[2].cz > 1.6 && z[2].cx > 0.02 && z[2].w === e[2].w, `${z[2].cz.toFixed(2)}×`);
  await tool('Hotovo');

  // --- prohození podržením ---
  const a = v.at(z[0].x, z[0].y), b = v.at(z[3].x, z[3].y);
  await T.hold([a, b], 480);
  const s = cells(await doc(), 0);
  check('podržením a přetažením se dvě fotky prohodí', s[0].asset === z[3].asset && s[3].asset === z[0].asset && s[0].w === z[0].w);

  // --- smazání fotky z mřížky a vrácení ---
  await tapCell(s[1]);
  await tool('Smazat');
  check('po smazání se ostatní roztáhnou', cells(await doc(), 0).length === 3);
  await page.locator('.toast button', { hasText: 'Vrátit' }).click();
  check('smazání jde vrátit', cells(await doc(), 0).length === 4);

  // --- další fotky na další snímky ---
  await pick('Galerie', ['S1', 'L1', 'P2']);
  await page.locator('dialog .segmented button', { hasText: 'Na další' }).click();
  await page.getByLabel('Méně na snímek').click();
  await page.locator('dialog .btn-main').click();
  await page.waitForTimeout(350);
  d = await doc();
  check('zbytek se rozdělí na nové snímky', d.frames === 3 && cells(d, 0).length === 4 && cells(d, 1).length === 2 && cells(d, 2).length === 1);
  await tool('Rozvržení');
  await page.waitForTimeout(350);

  // --- stránky: nabídka a tažení ---
  const key = (doc) => Array.from({ length: doc.frames }, (_, f) => cells(doc, f).length).join('');
  v = await view(d, 1);
  const tab = async () => { const h = v.at(1.5 * 1080, v.H); await T.tap(h.x, h.y + 30); await page.waitForTimeout(350); };
  const menu = async (t, then) => { await tab(); await page.locator('.menu button', { hasText: t }).click(); await page.waitForTimeout(450); if (then) { await then(); await page.waitForTimeout(450); } return doc(); };
  check('výchozí pořadí', key(d) === '421', key(d));
  d = await menu('Posunout doleva');
  check('posunout doleva', key(d) === '241', key(d));
  await page.getByLabel('Zpět o krok').click();
  await page.locator('.mini').tap({ position: { x: 196, y: 30 } });
  await page.waitForTimeout(200);
  d = await menu('Duplikovat');
  check('duplikovat', key(d) === '4221' && new Set(d.layers.map((l) => l.id)).size === d.layers.length, key(d));
  await page.getByLabel('Zpět o krok').click();
  await page.locator('.mini').tap({ position: { x: 196, y: 30 } });
  d = await menu('Přidat snímek vpravo', () => page.locator('.lay', { hasText: 'Prázdný' }).click());
  check('přidat prázdný vpravo', key(d) === '4201', key(d));
  await page.getByLabel('Zpět o krok').click();
  await page.locator('.mini').tap({ position: { x: 196, y: 30 } });
  d = await menu('Přidat snímek vlevo', async () => { await page.locator('.lay-tabs .tab', { hasText: /^16$/ }).click(); await page.locator('.lay').first().click(); });
  check('přidat vlevo rovnou s mřížkou 4 × 4', d.frames === 4 && cells(d, 1).length === 16 && cells(d, 1).every((l) => !l.asset));
  await page.getByLabel('Zpět o krok').click();
  await page.locator('.mini').tap({ position: { x: 196, y: 30 } });
  d = await menu('Smazat snímek');
  check('smazat snímek', key(d) === '41', key(d));
  await page.locator('.toast button', { hasText: 'Vrátit' }).click();
  await page.locator('.mini').tap({ position: { x: 196, y: 30 } });
  await page.waitForTimeout(250);
  const grip = v.at(1.5 * 1080, v.H);
  await T.gesture([[{ x: grip.x - 30, y: grip.y + 30 }, { x: 388, y: grip.y + 20 }]], 14, 350);
  await page.waitForTimeout(400);
  d = await doc();
  check('tažením za záložku se snímek přesune', key(d) === '412', key(d));

  // --- volná fotka navrch: úchyty, rámeček, přes dva snímky ---
  await page.locator('.mini').tap({ position: { x: 150, y: 30 } });
  await pick('Galerie', ['S1']);
  await page.locator('dialog .segmented button', { hasText: 'Volně' }).click();
  await page.locator('dialog .btn-main').click();
  await page.waitForTimeout(400);
  d = await doc();
  let free = d.layers.find((l) => l.type === 'photo' && !l.grid);
  v = await view(d, Math.floor(free.x / 1080));
  const right = v.at(free.x + free.w / 2, free.y);
  await T.gesture([[right, { x: right.x - 40, y: right.y }]]);
  let n = (await doc()).layers.find((l) => l.id === free.id);
  check('tah za stranu ořízne fotku', Math.abs(free.w - n.w - 40 / v.z) < 9 / v.z && n.h === free.h && Math.abs(n.x - n.w / 2 - (free.x - free.w / 2)) < 0.01);
  const corner = v.at(n.x + n.w / 2, n.y + n.h / 2);
  await T.gesture([[corner, { x: corner.x + 30, y: corner.y + 40 }]]);
  let m = (await doc()).layers.find((l) => l.id === free.id);
  check('tah za roh zvětší, protější roh stojí', m.w > n.w * 1.1 && Math.abs(m.x - m.w / 2 - (n.x - n.w / 2)) < 0.01 && Math.abs(m.w / m.h - n.w / n.h) < 0.001);
  await tool('Styl');
  await page.locator('.tab', { hasText: 'Okraj' }).first().click();
  await page.getByLabel('Tloušťka okraje', { exact: true }).fill('16');
  await page.locator('.tab', { hasText: 'Stín' }).click();
  await page.getByLabel('Stín', { exact: true }).fill('0.6');
  await tool('Poloha');
  await page.locator('.act', { hasText: 'Přes dva' }).click();
  await page.waitForTimeout(350);
  m = (await doc()).layers.find((l) => l.id === free.id);
  check('styl a roztažení přes hranu dvou snímků', m.bw === 16 && m.sh === 0.6 && m.w === 2160 && m.x % 1080 === 0);
  await tool('Hotovo');

  // --- panorama přidá snímky samo ---
  await page.getByLabel('Zpět na přehled').click();
  await page.waitForSelector('.card');
  await start(page, '1:1');
  await pick('Galerie', ['PAN']);
  d = await doc();
  check('panorama se rozprostře přes nové snímky', d.frames === 4 && d.layers[0].w === 4320 && d.layers[0].h === 1080, `${d.frames} snímky`);
  check('žádná chyba v konzoli (rozvržení)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

/** Úpravy fotky, text, tvary, formát, náhled, export, ukládání a offline. */
export async function editing(browser, base, device, check, { goOffline }) {
  const { ctx, page, T, tool, doc, pick, errors, foreign } = await open(browser, base, device);
  await start(page);
  await pick('Galerie', ['L1']);
  let d = await doc();
  check('jedna fotka rovnou vyplní snímek a je vybraná', cells(d, 0).length === 1 && await page.locator('.tool-done').count() === 1);
  await page.waitForTimeout(900);
  const photo = async () => (await doc()).layers[0];

  await tool('Úpravy');
  await page.locator('.filter-chip', { hasText: 'Chrom' }).click();
  await page.getByLabel('Intenzita', { exact: true }).fill('0.6');
  await page.locator('.tab', { hasText: 'Jas' }).click();
  await page.getByLabel('Jas', { exact: true }).fill('0.4');
  let p = await photo();
  check('filtr s intenzitou a jas zvlášť', p.adj.bri === 0.4 && p.flt.id === 'chrom' && p.flt.k === 0.6);
  await page.getByLabel('Vrátit: Jas').click();
  check('jas jde vynulovat, filtr zůstane', !(await photo()).adj && (await photo()).flt.k === 0.6);
  await tool('Efekty');
  for (const [name, v] of [['Rozmazání', '0.5'], ['Zrno', '0.4'], ['Škrábance', '0.7'], ['Prach', '0.3'], ['Prosvícení', '0.6']]) {
    await page.locator('.tab', { hasText: name }).click();
    await page.getByLabel(name, { exact: true }).fill(v);
  }
  p = (await photo()).adj;
  check('efekty: rozmazání, zrno, škrábance, prach, prosvícení', [p.blur, p.gr, p.scr, p.dust, p.leak].join() === '0.5,0.4,0.7,0.3,0.6');
  await tool('Výřez');
  await page.locator('.act', { hasText: 'Otočit' }).click();
  await page.locator('.act', { hasText: 'Zrcadlit' }).click();
  await page.getByLabel('Narovnat', { exact: true }).fill('-7');
  p = await photo();
  check('výřez: otočení, zrcadlení, narovnání', Math.abs(p.ct - Math.PI / 2 + (7 * Math.PI) / 180) < 0.01 && p.fx === true && p.w === 1080);
  await tool('Hotovo');
  await pick('Vyměnit', ['P1']);
  p = await photo();
  check('výměna fotky nechá úpravy', p.iw < p.ih && p.flt.id === 'chrom' && p.ct === 0);
  await tool('Uvolnit');
  check('uvolnění z rozvržení', !(await photo()).grid);
  await tool('Hotovo');

  // --- psaní přímo na plátně ---
  await tool('Text');
  check('text se píše přímo na snímku', await page.locator('.stage-wrap .write').count() === 1 && await page.evaluate(() => document.activeElement?.className === 'write') && await page.locator('dialog[open]').count() === 0);
  await page.keyboard.type('Žluťoučký kůň');
  await page.keyboard.press('Enter');
  await page.keyboard.type('u řeky');
  const caret = await page.locator('.write').boundingBox(), stageBox = await page.locator('.stage').boundingBox();
  check('psaný text je celý vidět', caret.x > stageBox.x - 2 && caret.y > stageBox.y && caret.y < stageBox.y + stageBox.height / 2 + 60);
  await page.locator('.write-bar .btn', { hasText: 'Hotovo' }).click();
  await page.waitForTimeout(200);
  await tool('Písmo');
  check('skupiny písem', (await page.locator('.tabs .tab').allTextContents()).join() === 'Svatební,Tučná,Ručně psaná,Klasická,Typewriter');
  const names = [];
  for (const g of ['Svatební', 'Tučná', 'Ručně psaná', 'Klasická', 'Typewriter']) { await page.locator('.tab', { hasText: g }).click(); names.push(...await page.locator('.font-chip').allTextContents()); }
  check('nová písma bez Mříže', names.length === 26 && !names.includes('Mříž') && names.includes('Typewriter'), names.join(', '));
  await page.locator('.tab', { hasText: 'Svatební' }).click();
  await page.locator('.font-chip', { hasText: 'Podpis' }).click();
  await tool('Barva');
  await page.getByLabel('Rajče').click();
  await tool('Podklad');
  await page.locator('.segmented button', { hasText: 'Řádky' }).click();
  await page.locator('.tab', { hasText: 'Barva podkladu' }).click();
  await page.getByLabel('Bílá').click();
  await page.locator('.tab', { hasText: 'Rohy' }).click();
  await page.getByLabel('Rohy podkladu', { exact: true }).fill('0.5');
  await page.locator('.tab', { hasText: /^Stín$/ }).click();
  await page.getByLabel('Stín textu', { exact: true }).fill('0.6');
  await page.locator('.tab', { hasText: 'Barva stínu' }).click();
  await page.getByLabel('Bílá').click();
  await tool('Velikost');
  await page.getByLabel('Velikost textu').fill('500');
  await page.getByLabel('Vlevo').click();
  const text = (await doc()).layers.find((l) => l.type === 'text');
  check('text: obsah, písmo, barva, podklad, stín, zarovnání', text.text === 'Žluťoučký kůň\nu řeky' && text.font === 'podpis' && text.color === '#E5412B' && text.bg.kind === 'radky' && text.bg.c === '#FFFFFF' && text.bg.r === 0.5 && text.sh === 0.6 && text.shc === '#FFFFFF' && text.align === 'left');
  await tool('Psát');
  await page.keyboard.type('!');
  await page.locator('.write-bar .btn', { hasText: 'Zrušit' }).click();
  await page.waitForTimeout(150);
  check('zrušit vrátí původní text', (await doc()).layers.find((l) => l.type === 'text').text === text.text);
  await tool('Dozadu');
  check('pořadí vrstev', (await doc()).layers[0].type === 'text');
  await tool('Duplikovat');
  check('duplikovat vrstvu', (await doc()).layers.length === 3);
  await tool('Hotovo');
  await tool('Tvary');
  check('tvary po skupinách', (await page.locator('.tabs .tab').allTextContents()).join() === 'Srdce,Hvězdičky,Od ruky,Moderní,Základní' && await page.locator('.shape-chip').count() === 7);
  await page.getByLabel('Srdce od ruky').click();
  const heart = (await doc()).layers.find((l) => l.type === 'shape');
  check('srdce od ruky je linka', !!heart?.stroke && heart.w > 200);
  await tool('Tloušťka');
  await page.getByLabel('Tloušťka čáry', { exact: true }).fill('40');
  check('tloušťka čáry jde měnit', (await doc()).layers.find((l) => l.type === 'shape').stroke > heart.stroke * 2);
  await tool('Hotovo');
  // --- okna se zavírají stažením dolů ---
  const pull = async (from, dy, hold = 0) => { await T.gesture([[from, { x: from.x, y: from.y + dy }]], 12, hold); await page.waitForTimeout(350); };
  const isOpen = () => page.locator('dialog.sheet[open]').count();
  await tool('Vrstvy');
  await page.waitForTimeout(350);
  let sb = await page.locator('.sheet-in').boundingBox();
  await pull({ x: 150, y: sb.y + 30 }, 40, 150);
  check('krátké stažení okno nezavře', await isOpen() === 1 && Math.abs((await page.locator('.sheet-in').boundingBox()).y - sb.y) < 2);
  // iPhone hlásí i pohyb o jediný bod; klepnutí se tím nesmí ztratit ani zdvojit
  const shaky = (dy) => page.evaluate((dy) => {
    const b = document.querySelector('.sheet .layer-pick, .sheet .sheet-body button'), r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    let n = 0;
    const count = (e) => { n++; e.stopPropagation(); };
    b.addEventListener('click', count, { capture: true });
    const at = (type, d) => { const t = new Touch({ identifier: 1, target: b, clientX: x, clientY: y + d }); b.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true })); };
    at('touchstart', 0); at('touchmove', dy / 2); at('touchmove', dy); at('touchend', dy);
    b.removeEventListener('click', count, { capture: true });
    return n;
  }, dy);
  check('klepnutí s roztřeseným prstem tlačítko zmáčkne právě jednou', await shaky(1) === 1 && await shaky(6) === 1 && await shaky(40) === 0);
  await page.waitForTimeout(350);
  await pull({ x: 150, y: sb.y + 30 }, 200, 150);
  check('okno jde zavřít stažením za hlavičku', await isOpen() === 0);
  await tool('Rozvržení');
  if (!(await isOpen())) await page.locator('.tab', { hasText: 'Všechna' }).click();
  await page.waitForTimeout(350);
  sb = await page.locator('.sheet-in').boundingBox();
  await pull({ x: 200, y: sb.y + 500 }, -300);
  check('obsah okna pořád roluje', await isOpen() === 1 && await page.evaluate(() => [...document.querySelectorAll('.sheet *')].some((e) => e.scrollTop > 100)));
  await pull({ x: 200, y: sb.y + 300 }, 60);
  check('odrolované okno se tahem dolů nezavře', await isOpen() === 1);
  await page.evaluate(() => { for (const e of document.querySelectorAll('.sheet *')) e.scrollTop = 0; });
  await pull({ x: 200, y: sb.y + 250 }, 330);
  check('odrolovaný nahoru se zavře i tahem za obsah', await isOpen() === 0);
  if (await page.getByText('Hotovo', { exact: true }).count()) await tool('Hotovo');

  // --- hláška u galerie ---
  const chooser = page.waitForEvent('filechooser');
  await tool('Galerie');
  await chooser;
  await page.locator('.tool', { hasText: 'Galerie' }).click().catch(() => undefined);
  check('hláška u galerie je jen jedna', await page.locator('.toast').count() <= 1);
  await page.waitForTimeout(500);
  await T.tap(20, 200);
  check('hláška zmizí s prvním dotykem', await page.locator('.toast').count() === 0);
  await tool('Pozadí');
  check('pozadí je jedna řada bez záložek: galerie, kapátko, barvy', await page.locator('.tray .tab').count() === 0 && (await page.locator('.tray .panel-row > *').evaluateAll((l) => l.slice(0, 3).map((e) => e.className.split(' ')[1] ?? e.getAttribute('aria-label')))).join() === 'swatch-photo,swatch-own,Bílá');
  await page.getByLabel('Máta').click();
  check('barva pozadí', (await doc()).bg === '#A9D3C8');
  await tool('Vrstvy');
  check('seznam vrstev', await page.locator('.layers li').count() === 4);
  await page.getByLabel('Zavřít').click();

  await tool('Formát');
  await page.locator('.formats button', { hasText: '9:16' }).click();
  check('změna formátu', (await doc()).ratio === '9:16');
  await page.locator('dialog .segmented button', { hasText: 'Na šířku' }).click();
  check('orientace na šířku', (await doc()).ratio === '16:9');
  await page.locator('dialog .segmented button', { hasText: 'Na výšku' }).click();
  await page.getByLabel('Zavřít').click();
  const undo = page.getByLabel('Zpět o krok'), redo = page.getByLabel('Znovu');
  for (let i = 0; i < 40 && !(await undo.isDisabled()); i++) await undo.click();
  check('zpět až na začátek', (await doc()).layers.length === 0);
  for (let i = 0; i < 40 && !(await redo.isDisabled()); i++) await redo.click();
  d = await doc();
  check('znovu až na konec', d.layers.length === 4 && d.ratio === '9:16');

  await pick('Galerie', ['L1', 'P2', 'S1']);
  await page.locator('dialog .segmented button', { hasText: 'Na další' }).click();
  await page.locator('dialog .btn-main').click();
  await page.waitForTimeout(350);
  d = await doc();
  await page.getByLabel('Náhled', { exact: true }).click();
  check('náhled Story ukazuje ovládání Instagramu', await page.locator('.pv-chrome').isVisible() && (await page.locator('.pv .segmented button').allTextContents()).join() === 'Story,Reel,Bez ovládání');
  await page.locator('.pv-track').evaluate((el) => el.scrollTo({ left: el.clientWidth, behavior: 'instant' }));
  await page.waitForTimeout(200);
  check('náhled listuje po snímcích', await page.locator('.pv-count').textContent() === `2 / ${d.frames}`);
  await page.locator('.pv .segmented button', { hasText: 'Bez' }).click();
  check('ovládání jde vypnout', !(await page.locator('.pv-chrome').isVisible()));
  await page.getByLabel('Zavřít náhled').click();
  await tool('Ovládání');
  await tool('Ovládání');

  await page.locator('.topbar .btn', { hasText: 'Export' }).click();
  check('nabídka rozlišení', (await page.locator('.size-px').allTextContents()).join() === '720 × 1280,1080 × 1920,2160 × 3840' && await page.locator('.size-card[aria-pressed="true"]').textContent().then((t) => t.includes('Instagram')));
  const dims = () => page.locator('.thumbs img').first().evaluate(async (i) => { await i.decode(); return `${i.naturalWidth}×${i.naturalHeight}`; });
  await page.locator('.size-card').last().click();
  await page.locator('.btn', { hasText: 'Vytvořit' }).click();
  await page.waitForSelector('.thumbs', { timeout: 20000 });
  check('maximální rozlišení', await dims() === '2160×3840', await dims());
  await page.locator('.link', { hasText: 'Změnit' }).click();
  await page.locator('.size-card').nth(1).click();
  await page.locator('.btn', { hasText: 'Vytvořit' }).click();
  await page.waitForSelector('.thumbs', { timeout: 20000 });
  const size = await page.locator('.thumbs img').first().evaluate(async (i) => { await i.decode(); return `${i.naturalWidth}×${i.naturalHeight}`; });
  check('export v rozměru formátu', size === '1080×1920', size);
  await page.waitForTimeout(5300); // čerstvé klepnutí mezitím vyprší, jako u pomalejšího telefonu
  check('uložení a sdílení jsou zvlášť', (await page.locator('.export-go .btn').allTextContents()).join() === 'Uložit do Fotek,Sdílet');
  await page.locator('.btn', { hasText: 'Uložit do Fotek' }).click();
  const shared = await page.evaluate(() => window.shared);
  check('sdílení souborů z klepnutí', shared.length === d.frames && shared.every((f) => f.type === 'image/jpeg' && f.size > 5000), shared.map((f) => f.name).join(', '));
  const got = [];
  page.on('download', (x) => got.push(x.suggestedFilename()));
  await page.locator('.link-wide', { hasText: 'Stáhnout do Souborů' }).click();
  await page.waitForTimeout(d.frames * 400 + 300);
  check('záložní stažení', got.length === d.frames && got[0].endsWith('-01.jpg'));
  await page.getByLabel('Zavřít', { exact: true }).click();

  // --- chyba při načtení řekne, co se stalo ---
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), tool('Galerie')]);
  await fc.setFiles([{ name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('tohle není obrázek') }]);
  await page.waitForSelector('text=se nepodařilo načíst');
  check('nečitelný soubor popíše příčinu', (await page.locator('.toast', { hasText: 'nepodařilo' }).textContent()).includes('dekódování'));

  // --- ukládání a offline ---
  await page.getByLabel('Zpět na přehled').click();
  await page.waitForSelector('.card');
  const rec = (await saved(page))[0];
  check('projekt má čtvercový náhled v mřížce', rec.cover > 1000 && await page.locator('.card-pic img').first().evaluate((c) => c.decode().then(() => c.naturalWidth === c.naturalHeight && c.naturalWidth > 300)));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await goOffline();
  await page.reload();
  await page.waitForSelector('.card');
  await page.locator('.card-open').click();
  await page.waitForSelector('.stage');
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length);
  check('offline: otevře se projekt i s písmy', fonts >= 4 && await page.evaluate(() => document.fonts.check('500 20px "Svenk Podpis"', 'řž')), `${fonts} řezů`);
  await pick('Galerie', ['S1']);
  await page.locator('dialog .btn-main').click();
  check('offline: jde přidat další fotku', (await doc()).layers.filter((l) => l.asset).length === d.layers.filter((l) => l.asset).length + 1);
  await page.locator('.topbar .btn', { hasText: 'Export' }).click();
  await page.locator('.btn', { hasText: 'Vytvořit' }).click();
  await page.waitForSelector('.thumbs', { timeout: 20000 });
  check('offline: export funguje', await page.locator('.thumbs li').count() >= rec.doc.frames);
  await page.getByLabel('Zavřít', { exact: true }).click();
  await page.getByLabel('Zpět na přehled').click();

  // --- správa projektů ---
  await page.getByLabel(/^Možnosti/).click();
  await page.getByLabel('Název').fill('Léto u řeky');
  await page.locator('.btn', { hasText: 'Přejmenovat' }).click();
  await page.getByLabel(/^Léto u řeky,/).waitFor();
  await page.getByLabel(/^Možnosti/).click();
  await page.locator('.menu button', { hasText: 'Duplikovat s' }).click();
  await page.getByLabel(/^Léto u řeky \(kopie\),/).waitFor();
  const tiles = await page.locator('.card').evaluateAll((l) => l.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.width), Math.round(r.height)]));
  check('projekty jsou dlaždice vedle sebe po třech', tiles[0][0] === tiles[1][0] && tiles[0][1] === tiles[0][2] && tiles[0][1] > 120 && tiles[0][1] < 135, tiles[0].slice(1).join('×'));
  await page.getByLabel(/^Možnosti.*kopie/).click();
  await page.locator('.menu button', { hasText: 'Smazat' }).click();
  await page.locator('.btn-main', { hasText: 'Smazat' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  await page.locator('.card-open').click();
  await page.waitForSelector('.stage');
  await page.waitForTimeout(300);
  check('přejmenování, kopie a smazání; fotky originálu zůstaly', await page.locator('.toast', { hasText: 'chybí' }).count() === 0);

  check('žádný požadavek mimo appku', foreign.length === 0, foreign.join(' '));
  check('žádná chyba v konzoli (úpravy)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
