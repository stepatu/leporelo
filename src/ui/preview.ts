import { layerPic } from '../assets';
import { frameH, FRAME_W, type Doc } from '../model';
import { drawSlice } from '../render';
import { h, iconButton } from './dom';

/** Náhled: snímky těsně vedle sebe, listuje se přirozeným přejížděním. */
export function openPreview(doc: Doc, start: number, onClose: (frame: number) => void): void {
  const H = frameH(doc.ratio);
  const slides = Array.from({ length: doc.frames }, (_, i) =>
    h('canvas', { width: 0, height: 0, aria: { role: 'img', label: `Snímek ${i + 1}` } }));
  const track = h('div', { class: 'pv-track', tabIndex: 0, aria: { label: 'Snímky' } }, ...slides);
  const dots = slides.map(() => h('i'));
  const count = h('output', { class: 'pv-count' });
  let cur = -1;

  const show = (i: number) => {
    if (i === cur) return;
    cur = i;
    count.textContent = `${i + 1} / ${doc.frames}`;
    dots.forEach((d, j) => d.classList.toggle('on', j === i));
    const w = track.clientWidth * Math.min(window.devicePixelRatio || 1, 2.5);
    slides.forEach((c, j) => {
      if (Math.abs(j - i) > 2) { c.width = 0; c.height = 0; return; }
      if (c.width) return;
      const k = Math.min(1, w / FRAME_W);
      c.width = Math.round(FRAME_W * k);
      c.height = Math.round(H * k);
      drawSlice(c.getContext('2d')!, doc, layerPic, j * FRAME_W, FRAME_W, c.width / FRAME_W, false);
    });
  };
  const dlg = h('dialog', { class: 'pv', aria: { label: 'Náhled' } },
    h('header', null, count, iconButton('close', 'Zavřít náhled', () => dlg.close())),
    track,
    h('div', { class: 'pv-dots', aria: { hidden: 'true' } }, ...dots));
  dlg.style.setProperty('--ar', String(FRAME_W / H));
  track.addEventListener('scroll', () => {
    show(Math.min(doc.frames - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth))));
  }, { passive: true });
  dlg.addEventListener('close', () => { slides.forEach((c) => { c.width = 0; }); dlg.remove(); onClose(cur); });
  document.body.append(dlg);
  dlg.showModal();
  track.focus({ preventScroll: true });
  track.scrollTo({ left: start * track.clientWidth, behavior: 'instant' });
  show(start);
}
