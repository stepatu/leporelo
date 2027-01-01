/** npm run build && npm run e2e; jen některé části: npm run e2e -- core editing layouts analog carcassonne carry backup smooth vp9 h264 reel */
import { chromium, devices } from 'playwright';
import { createServer as vite } from 'vite';
import { pages } from './pages.mjs';
import { core } from './core.mjs';
import { analog } from './analog.mjs';
import { backup } from './backup.mjs';
import { carcassonne } from './carcassonne.mjs';
import { carry } from './carry.mjs';
import { reel } from './reel.mjs';
import { editing, layouts } from './ui.mjs';
import { smooth } from './smooth.mjs';
import { video } from './video.mjs';

const only = process.argv.slice(2).filter((a) => !a.startsWith('-')), want = (part) => !only.length || only.includes(part);
let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? '  ok ' : 'CHYBA'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch();
const dev = await vite({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error' });
await dev.listen();
const site = await pages(), site2 = await pages(), site3 = await pages();
// Chromium z Playwrightu neumí H.264; s cestou k běžnému Chromu v CHROME se zkusí i záznam z telefonu
const chrome = process.env.CHROME ? await chromium.launch({ executablePath: process.env.CHROME }) : null;
const jobs = [
  want('core') && (async () => { const p = await browser.newPage(); await core(p, dev.resolvedUrls.local[0].replace(/\/$/, ''), check); await p.close(); })(),
  want('editing') && editing(browser, site.url, devices['iPhone 15'], check, { goOffline: site.stop }),
  want('layouts') && layouts(browser, site2.url, devices['iPhone 15'], check),
  want('analog') && analog(browser, site2.url, devices['iPhone 15'], check),
  want('carcassonne') && carcassonne(browser, site3.url, devices['iPhone 15'], check, { goOffline: site3.stop }),
  want('carry') && carry(browser, site2.url, devices['iPhone 15'], check),
  want('backup') && backup(browser, site2.url, devices['iPhone 15'], check),
  want('smooth') && smooth(browser, site2.url, devices['iPhone 15'], check),
  want('vp9') && video(browser, site2.url, devices['iPhone 15'], 'clip-vp9.mp4', check),
  want('reel') && (async () => { const p = await (chrome ?? browser).newPage(); await reel(p, dev.resolvedUrls.local[0].replace(/\/$/, ''), chrome ? 'clip-h264-otocene.mov' : 'clip-vp9.mp4', check); await p.close(); })(),
  chrome && want('h264') && video(chrome, site2.url, devices['iPhone 15'], 'clip-h264-otocene.mov', check, { keep: process.env.KEEP }),
].filter(Boolean);
for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') check('test doběhl', false, r.reason.message.split('\n').slice(0, 4).join(' '));
await browser.close();
await chrome?.close();
await dev.close();
console.log(`\n${total - failed} z ${total} prošlo`);
process.exit(failed ? 1 : 0);
