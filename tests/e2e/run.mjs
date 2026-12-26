/** npm run build && npm run e2e */
import { chromium, devices } from 'playwright';
import { createServer as vite } from 'vite';
import { pages } from './pages.mjs';
import { core } from './core.mjs';
import { editing, layouts } from './ui.mjs';

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? '  ok ' : 'CHYBA'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch();
const dev = await vite({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error' });
await dev.listen();
const site = await pages(), site2 = await pages();
const jobs = [
  (async () => { const p = await browser.newPage(); await core(p, dev.resolvedUrls.local[0].replace(/\/$/, ''), check); await p.close(); })(),
  editing(browser, site.url, devices['iPhone 15'], check, { goOffline: site.stop }),
  layouts(browser, site2.url, devices['iPhone 15'], check),
];
for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') check('test doběhl', false, r.reason.message.split('\n').slice(0, 4).join(' '));
await browser.close();
await dev.close();
console.log(`\n${total - failed} z ${total} prošlo`);
process.exit(failed ? 1 : 0);
