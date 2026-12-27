const ua = navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const isStandalone = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;

/** Kam se naposledy sáhlo; u toho místa má vyjet systémová nabídka. */
let touch = { x: 0, y: 0 };
document.addEventListener('pointerdown', (e) => { touch = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

/**
 * Skrytý výběr souborů. Musí být ve stránce a otevírat se přímo z klepnutí.
 * Novější Safari ukotví nabídku k samotnému poli, proto leží neviditelné pod prstem.
 */
let input: HTMLInputElement | null = null, opened = -1e4;
// Bez HEIC v seznamu převede iOS fotku na JPEG už při výběru. S obecným `image/*`
// dostane appka z plochy syrový HEIC, který nemusí jít přečíst.
const PHOTOS = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm';
export const pickPhotos = (multiple: boolean, onFiles: (f: File[]) => void, waiting: () => () => void): void => pickFiles(PHOTOS, multiple, onFiles, waiting);
export function pickFiles(accept: string, multiple: boolean, onFiles: (f: File[]) => void, waiting: () => () => void = () => () => undefined): void {
  // druhé otevření přes první rozhodí animaci nabídky a první výběr už se nikdy neozve
  if (performance.now() - opened < 700) return;
  opened = performance.now();
  const done = waiting();
  input?.remove();
  const el = (input = document.createElement('input'));
  el.type = 'file';
  el.accept = accept;
  el.multiple = multiple;
  el.className = 'picker';
  el.style.left = `${Math.max(0, Math.min(window.innerWidth - 44, touch.x - 22))}px`;
  el.style.top = `${Math.max(0, Math.min(window.innerHeight - 44, touch.y - 22))}px`;
  el.tabIndex = -1;
  el.setAttribute('aria-hidden', 'true');
  el.addEventListener('cancel', done);
  el.addEventListener('change', () => {
    done();
    const files = [...(el.files ?? [])];
    if (files.length) onFiles(files); // pole zůstává ve stránce, dokud se nevybírá znovu
  });
  // nad otevřeným oknem je zbytek stránky neaktivní, pole proto patří do něj
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  el.click();
}
