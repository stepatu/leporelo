/** Video ve stejných místech jako fotka: rozvržení, střih, efekty, náhled a export do MP4. */
import { cells, open, start } from './ui.mjs';

export async function video(browser, base, device, fixture, check, { keep } = {}) {
  const { ctx, page, T, tool, doc, files, view, errors } = await open(browser, base, device);
  const tag = fixture.includes('h264') ? 'H.264: ' : 'VP9: ';
  const ok = (name, v, d) => check(tag + name, v, d);
  await start(page);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), tool('Galerie')]);
  await fc.setFiles([]).catch(() => undefined);
  const tmp = `/tmp/svenk-${process.pid}-${Math.random().toString(36).slice(2)}.jpg`;
  (await import('node:fs')).writeFileSync(tmp, files.L1.buffer);
  await fc.setFiles([tmp, `tests/fixtures/${fixture}`]);
  await page.waitForSelector('dialog[open]', { timeout: 15000 });
  ok('fotka i video v jednom výběru', (await page.locator('dialog h2').textContent()) === '1 fotka a 1 video');
  await page.locator('dialog .btn-main').click();
  await page.waitForTimeout(400);
  let d = await doc();
  const clip = () => cells(d, 0).find((l) => l.video);
  const upright = fixture.includes('otocene');
  ok('video je v rozvržení jako fotka a drží otočení z telefonu', !!clip() && Math.abs(clip().video.dur - 2) < 0.1 && clip().video.audio && (clip().iw < clip().ih) === upright, `${clip()?.iw}×${clip()?.ih}, ${clip()?.video.dur} s`);
  await tool('Rozvržení');
  await page.waitForTimeout(900);

  // --- běží v editoru ---
  const v = await view(d, 0), c = v.at(clip().x, clip().y);
  const shot = async () => (await page.locator('.stage').screenshot()).toString('base64');
  const a = await shot();
  await page.waitForTimeout(350);
  ok('v editoru se přehrává', a !== (await shot()) && await page.evaluate(() => [...document.querySelectorAll('.players video')].some((e) => !e.paused && e.currentTime > 0)));

  // --- střih, zvuk, filtr a efekty ---
  await T.tap(c.x, c.y);
  await page.waitForTimeout(350);
  await tool('Střih');
  await page.getByLabel('Začátek', { exact: true }).fill('0.5');
  await page.locator('.tab', { hasText: 'Konec' }).click();
  await page.getByLabel('Konec', { exact: true }).fill('1.5');
  d = await doc();
  ok('střih', clip().video.in === 0.5 && clip().video.out === 1.5);
  await page.locator('.tab', { hasText: 'Zvuk' }).click();
  await page.locator('.segmented button', { hasText: 'Bez zvuku' }).click();
  d = await doc();
  ok('zvuk jde vypnout', clip().video.mute === true);
  await page.locator('.segmented button', { hasText: 'Se zvukem' }).click();
  await tool('Úpravy');
  await page.locator('.filter-chip', { hasText: 'Černobílá' }).click();
  await tool('Efekty');
  await page.locator('.tab', { hasText: 'Zrno' }).click();
  await page.getByLabel('Zrno', { exact: true }).fill('0.3');
  await page.waitForTimeout(300);
  d = await doc();
  ok('filtr a efekt na videu', clip().flt.id === 'cb' && clip().adj.gr === 0.3 && clip().video.mute === false);
  await tool('Hotovo');

  // --- náhled ---
  await page.getByLabel('Náhled', { exact: true }).click();
  await page.waitForTimeout(500);
  const shots = new Set(), snap = async () => shots.add((await page.locator('.pv-track').screenshot()).toString('base64'));
  await snap();
  await page.getByLabel('Zvuk', { exact: true }).click();
  await page.waitForTimeout(300);
  // video se opakuje po vteřině, takže pravidelný odstup by mohl trefovat pořád stejné záběry
  const heard = () => page.evaluate(() => [...document.querySelectorAll('.players video')].map((e) => ({ t: +e.currentTime.toFixed(2), paused: e.paused, muted: e.muted, ready: e.readyState })));
  const seen = [];
  for (const ms of [70, 190, 310, 130]) { await snap(); seen.push(...await heard()); await page.waitForTimeout(ms); }
  ok('v náhledu běží a jde zapnout zvuk', shots.size >= 2 && seen.some((v) => !v.muted && !v.paused) && new Set(seen.map((v) => v.t)).size >= 2, `${shots.size} různé záběry z 5, časy ${seen.map((v) => v.t).join(' ')}${seen.every((v) => v.muted) ? ', bez zvuku' : ''}`);
  await page.getByLabel('Zavřít náhled').click();

  // --- export: snímek s videem je MP4, ostatní JPG ---
  await page.waitForTimeout(300);
  const plus = v.at(1080, 720);
  await T.tap(plus.x + 20, plus.y);
  await page.waitForTimeout(400);
  await page.locator('.lay', { hasText: 'Prázdný' }).click();
  await page.waitForTimeout(400);
  await page.locator('.topbar .btn', { hasText: 'Export' }).click();
  await page.locator('.size-card').first().click();
  const t0 = Date.now();
  await page.locator('.btn', { hasText: 'Vytvořit' }).click();
  const state = await page.waitForFunction(() => document.querySelector('.thumbs, .export .btn-wide') && document.querySelector('dialog[open]').innerText, null, { timeout: 40000 }).then((h) => h.jsonValue(), async () => `nedoběhl: ${await page.locator('dialog[open]').innerText()}`);
  if (!(await page.locator('.thumbs').count())) throw new Error(`export videa: ${state.replace(/\n+/g, ' / ')} ${errors.join(' | ')}`);
  const ms = Date.now() - t0;
  await page.locator('.btn', { hasText: 'Uložit do Fotek' }).click();
  const shared = await page.evaluate(() => window.shared);
  ok('snímek s videem je MP4, druhý JPG', shared.map((f) => f.type).join() === 'video/mp4,image/jpeg' && shared[0].name.endsWith('-01.mp4'));
  const m = await page.locator('.thumbs video').evaluate(async (e) => {
    if (e.readyState < 2) await new Promise((r) => e.addEventListener('loadeddata', r, { once: true }));
    const bytes = new Uint8Array(await (await fetch(e.src)).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { w: e.videoWidth, h: e.videoHeight, dur: e.duration, b64: btoa(s) };
  });
  ok('rozměr a délka podle střihu', m.w === 720 && m.h === 960 && Math.abs(m.dur - 1) < 0.08, `${m.w}×${m.h}, ${m.dur.toFixed(2)} s, hotovo za ${ms} ms`);
  if (keep) (await import('node:fs')).writeFileSync(keep, Buffer.from(m.b64, 'base64'));
  await page.getByLabel('Zavřít', { exact: true }).click();

  // --- po znovuotevření video pořád běží ---
  await page.getByLabel('Zpět na přehled').click();
  await page.locator('.card-open').click();
  await page.waitForSelector('.stage');
  await page.waitForFunction(() => [...document.querySelectorAll('.players video')].some((e) => !e.paused && e.currentTime > 0), null, { timeout: 6000 });
  ok('po znovuotevření projektu běží dál', true);
  ok('žádná chyba v konzoli', errors.length === 0, errors.join(' | '));
  (await import('node:fs')).unlinkSync(tmp);
  await ctx.close();
}
