const ua = navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const isStandalone = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;

/** Skrytý výběr souborů. Musí být ve stránce a otevírat se přímo z klepnutí. */
let input: HTMLInputElement | null = null;
export function pickPhotos(multiple: boolean, onFiles: (f: File[]) => void, done: () => void = () => undefined): void {
  input?.remove();
  const el = (input = document.createElement('input'));
  el.type = 'file';
  // Bez HEIC v seznamu převede iOS fotku na JPEG už při výběru. S obecným `image/*`
  // dostane appka z plochy syrový HEIC, který nemusí jít přečíst.
  el.accept = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm';
  el.multiple = multiple;
  el.className = 'visually-hidden';
  el.tabIndex = -1;
  el.setAttribute('aria-hidden', 'true');
  el.addEventListener('cancel', done);
  el.addEventListener('change', () => {
    done();
    const files = [...(el.files ?? [])];
    if (files.length) onFiles(files); // pole zůstává ve stránce, dokud se nevybírá znovu
  });
  document.body.append(el);
  el.click();
}
