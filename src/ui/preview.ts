import { layerPic } from '../assets';
import { frameH, FRAME_W, type Doc, type PhotoLayer } from '../model';
import { claim, livePic, phaseOf, setSound, sync } from '../players';
import { drawSlice, frameLayers } from '../render';
import { h, icon, iconButton } from './dom';

/** Náhled: snímky těsně vedle sebe, listuje se přirozeným přejížděním. Videa na aktuálním snímku běží. */
export function openPreview(doc: Doc, start: number, onClose: (frame: number) => void): void {
  const H = frameH(doc.ratio);
  const slides = Array.from({ length: doc.frames }, (_, i) =>
    h('canvas', { width: 0, height: 0, aria: { role: 'img', label: `Snímek ${i + 1}` } }));
  const clips = slides.map((_, i) => frameLayers(doc, i).filter((l): l is PhotoLayer => l.type === 'photo' && !!l.video && !!l.asset));
  const loud = clips.map((c) => c.some((l) => l.video!.audio && !l.video!.mute));
  const track = h('div', { class: 'pv-track', tabIndex: 0, aria: { label: 'Snímky' } }, ...slides);
  const dots = slides.map(() => h('i'));
  const count = h('output', { class: 'pv-count' });
  let cur = -1, on = false;
  const speaker = h('button', { type: 'button', class: 'icon-btn', aria: { label: 'Zvuk' }, onclick: () => { on = !on; setSound(on); face(); } });
  const face = () => { speaker.replaceChildren(icon(on ? 'sound' : 'mute')); speaker.setAttribute('aria-pressed', String(on)); speaker.hidden = !loud[cur]; };

  const paint = (j: number, live: boolean) => {
    const c = slides[j];
    if (c.width) drawSlice(c.getContext('2d')!, doc, live ? livePic : layerPic, j * FRAME_W, FRAME_W, c.width / FRAME_W, false, live ? phaseOf : undefined);
  };
  const show = (i: number) => {
    if (i === cur) return;
    cur = i;
    count.textContent = `${i + 1} / ${doc.frames}`;
    dots.forEach((d, j) => d.classList.toggle('on', j === i));
    const w = track.clientWidth * Math.min(window.devicePixelRatio || 1, clips[i].length ? 2 : 2.5);
    slides.forEach((c, j) => {
      if (Math.abs(j - i) > 2) { c.width = 0; c.height = 0; return; }
      if (c.width) return;
      const k = Math.min(1, w / FRAME_W);
      c.width = Math.round(FRAME_W * k);
      c.height = Math.round(H * k);
      paint(j, false);
    });
    sync(clips[i], true, () => paint(cur, true), 'preview');
    face();
  };
  const dlg: HTMLDialogElement = h('dialog', { class: 'pv', aria: { label: 'Náhled' } },
    h('header', null, count, h('span', { class: 'topbar-gap' }), speaker, iconButton('close', 'Zavřít náhled', () => dlg.close())),
    track,
    h('div', { class: 'pv-dots', aria: { hidden: 'true' } }, ...dots));
  dlg.style.setProperty('--ar', String(FRAME_W / H));
  track.addEventListener('scroll', () => {
    show(Math.min(doc.frames - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth))));
  }, { passive: true });
  dlg.addEventListener('close', () => {
    sync([], false, () => undefined, 'preview');
    claim(false);
    slides.forEach((c) => { c.width = 0; });
    dlg.remove();
    onClose(cur);
  });
  claim(true);
  document.body.append(dlg);
  dlg.showModal();
  track.focus({ preventScroll: true });
  track.scrollTo({ left: start * track.clientWidth, behavior: 'instant' });
  show(start);
}
