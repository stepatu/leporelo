const KEY = 'svenk-klavesnice';

/**
 * Klávesnice zabere spodek obrazovky; editor se po dobu psaní vejde do toho, co zbylo.
 * Výšku iOS ohlásí až po vyjetí klávesnice, odhad předem zabrání poskočení stránky.
 * Vrací ukončení, které editoru vrátí celou plochu.
 */
export function aboveKeyboard(shell: HTMLElement, onFit: () => void): () => void {
  const vv = window.visualViewport, touch = matchMedia('(pointer: coarse)').matches;
  const fit = (height: number, top = 0) => {
    shell.style.height = `${Math.round(height)}px`;
    shell.style.transform = top ? `translateY(${Math.round(top)}px)` : '';
    onFit();
  };
  const onView = () => {
    if (!vv) return;
    if (touch && window.innerHeight - vv.height > 120) { try { localStorage.setItem(KEY, String(Math.round(window.innerHeight - vv.height))); } catch { /* jen odhad pro příště */ } }
    fit(vv.height, vv.offsetTop);
  };
  vv?.addEventListener('resize', onView);
  vv?.addEventListener('scroll', onView);
  if (touch) {
    let guess = 0;
    try { guess = Number(localStorage.getItem(KEY)); } catch { /* bez odhadu */ }
    fit(window.innerHeight - (guess || window.innerHeight * 0.44));
  } else onFit();
  // bez klávesnice na obrazovce (třeba bezdrátová) se plocha vrátí na plnou výšku
  const late = window.setTimeout(() => { if (touch) onView(); }, 900);
  return () => {
    vv?.removeEventListener('resize', onView);
    vv?.removeEventListener('scroll', onView);
    clearTimeout(late);
    shell.style.height = shell.style.transform = '';
    window.scrollTo(0, 0);
  };
}
