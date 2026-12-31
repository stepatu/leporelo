import './fonts.css';
import './style.css';
import { dispose, h, toast } from './ui/dom';
import { renderEditor } from './ui/editor';
import { renderHome } from './ui/home';

const root = document.getElementById('app')!;

function home(): void { void renderHome(root, open).catch(fail); }
let opening = false;
function open(id: string): void {
  if (opening) return;
  opening = true;
  // projekt je obvykle hned; zpráva se ukáže, jen když ne, aby neproblikla
  const slow = setTimeout(() => { dispose(root); root.replaceChildren(h('p', { class: 'loading' }, 'Otevírám')); }, 300);
  void renderEditor(root, id, home).catch(fail).finally(() => { opening = false; clearTimeout(slow); });
}
function fail(e: unknown): void {
  console.error(e);
  root.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'empty' },
    h('h2', null, 'Něco se pokazilo'),
    h('p', null, 'Uložené projekty zůstaly v telefonu. Otevři appku znovu.'),
    h('button', { type: 'button', class: 'btn btn-main', onclick: () => location.reload() }, 'Otevřít znovu'))));
}
home();

// Safari by jinak dvěma prsty zvětšilo celou stránku
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const sw = navigator.serviceWorker;
  let asked = false;
  void sw.register('./sw.js').then((reg) => {
    const offer = (w: ServiceWorker) => {
      toast('Je tu nová verze', { action: 'Obnovit', ms: 0, onAction: () => { asked = true; w.postMessage('aktualizovat'); } });
    };
    if (reg.waiting && sw.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && sw.controller) offer(w); });
    });
    // appka na ploše běží i dny bez načtení, proto novou verzi zkoušíme při návratu
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
    });
  }).catch(() => undefined);
  sw.addEventListener('controllerchange', () => { if (asked) location.reload(); });
}
