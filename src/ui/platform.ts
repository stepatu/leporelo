const ua = navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const isStandalone = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;

/** Skrytý výběr souborů. Musí být ve stránce a otevírat se přímo z klepnutí. */
let input: HTMLInputElement | null = null;
export function pickPhotos(multiple: boolean, onFiles: (f: File[]) => void): void {
  input?.remove();
  const el = (input = document.createElement('input'));
  el.type = 'file';
  el.accept = 'image/*';
  el.multiple = multiple;
  el.className = 'visually-hidden';
  el.tabIndex = -1;
  el.setAttribute('aria-hidden', 'true');
  el.addEventListener('change', () => {
    const files = [...(el.files ?? [])];
    el.remove();
    if (files.length) onFiles(files);
  });
  document.body.append(el);
  el.click();
}
