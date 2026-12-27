/**
 * Řazení dlaždic podržením a přetažením. Dokud se prst nezdrží na místě, seznam normálně roluje
 * a klepnutí otevírá; po zvednutí jde dlaždice za prstem a ostatní jí uhýbají.
 */
const HOLD = 320, SLOP = 9;

export function sortable(list: HTMLElement, scroller: HTMLElement, onDone: (items: HTMLElement[]) => void): void {
  let item: HTMLElement | null = null, lifted = false, timer = 0, raf = 0, justDragged = false;
  let from = { x: 0, y: 0 }, now = { x: 0, y: 0 }, grip = { x: 0, y: 0 }, id = -1;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Místo v mřížce bez ohledu na posun prstem. */
  const home = (el: HTMLElement) => ({ x: el.offsetLeft - scroller.scrollLeft + scroller.getBoundingClientRect().left, y: el.offsetTop - scroller.scrollTop + scroller.getBoundingClientRect().top });
  const follow = () => {
    if (!item) return;
    const h = home(item);
    item.style.transform = `translate(${now.x - grip.x - h.x}px, ${now.y - grip.y - h.y}px) scale(1.06)`;
  };
  const reorder = () => {
    const kids = [...list.children] as HTMLElement[], at = kids.indexOf(item!), cx = now.x - grip.x + item!.offsetWidth / 2, cy = now.y - grip.y + item!.offsetHeight / 2;
    let best = at, near = Infinity;
    kids.forEach((k, i) => { const h = home(k), d = Math.hypot(h.x + k.offsetWidth / 2 - cx, h.y + k.offsetHeight / 2 - cy); if (d < near) { near = d; best = i; } });
    if (best === at) return;
    const old = new Map(kids.map((k) => [k, home(k)]));
    list.insertBefore(item!, best > at ? kids[best].nextSibling : kids[best]);
    for (const k of kids) {
      const a = old.get(k)!, b = home(k);
      if (k === item || calm || (a.x === b.x && a.y === b.y)) continue;
      k.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: 'none' }], { duration: 190, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  };
  // u horního a dolního kraje se seznam sám posouvá
  const edge = () => {
    if (!lifted) return;
    const r = scroller.getBoundingClientRect(), v = now.y < r.top + 70 ? -1 : now.y > r.bottom - 70 ? 1 : 0;
    if (v) { scroller.scrollTop += v * 7; reorder(); follow(); }
    raf = requestAnimationFrame(edge);
  };
  const lift = () => {
    if (!item) return;
    lifted = true;
    const h = home(item);
    grip = { x: from.x - h.x, y: from.y - h.y };
    item.classList.add('lifted');
    list.classList.add('sorting');
    follow();
    raf = requestAnimationFrame(edge);
  };
  const end = (keep: boolean) => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    const el = item;
    item = null;
    if (!lifted || !el) return;
    lifted = false;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 60);
    el.classList.remove('lifted');
    list.classList.remove('sorting');
    const was = el.style.transform;
    el.style.transform = '';
    if (!calm) el.animate([{ transform: was, zIndex: 2 }, { transform: 'none', zIndex: 2 }], { duration: 190, easing: 'cubic-bezier(.2,.8,.3,1)' });
    if (keep) onDone([...list.children] as HTMLElement[]);
  };

  list.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest('li');
    if (!el || item || (e.pointerType === 'mouse' && e.button) || (e.target as HTMLElement).closest('.card-more') || list.children.length < 2) return;
    item = el;
    id = e.pointerId;
    from = now = { x: e.clientX, y: e.clientY };
    timer = window.setTimeout(lift, HOLD);
  });
  window.addEventListener('pointermove', (e) => {
    if (!item || e.pointerId !== id) return;
    if (!list.isConnected) { end(false); return; }
    now = { x: e.clientX, y: e.clientY };
    if (lifted) { reorder(); follow(); } else if (Math.hypot(now.x - from.x, now.y - from.y) > SLOP) { clearTimeout(timer); item = null; }
  });
  window.addEventListener('pointerup', (e) => { if (e.pointerId === id) end(true); });
  window.addEventListener('pointercancel', (e) => { if (e.pointerId === id) end(true); });
  // po zvednutí už stránka nesmí začít rolovat
  list.addEventListener('touchmove', (e) => { if (lifted) e.preventDefault(); }, { passive: false });
  list.addEventListener('contextmenu', (e) => e.preventDefault());
  list.addEventListener('click', (e) => { if (justDragged) { e.preventDefault(); e.stopPropagation(); } }, true);
}
