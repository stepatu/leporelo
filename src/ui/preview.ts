import { layerPic } from '../assets';
import { Baker } from '../bake';
import { frameH, FRAME_W, type Doc, type PhotoLayer } from '../model';
import { claim, livePic, phaseOf, setSound, sync } from '../players';
import { drawSlice, frameLayers, layerBounds } from '../render';
import { drawChrome, outside, type Chrome } from '../chrome';
import { dispose, h, icon, iconButton, segmented } from './dom';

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

  // ovládací prvky Instagramu leží nad snímky na vlastním plátně, aby se s videem nepřekreslovaly
  const tall = doc.ratio === '9:16', cover = h('canvas', { class: 'pv-chrome', aria: { hidden: 'true' } }), warn = h('p', { class: 'pv-warn' });
  let chrome: Chrome | null = tall ? (doc.kind === 'reel' ? 'reel' : 'story') : null;
  const drape = () => {
    cover.hidden = !chrome;
    const hit = chrome && doc.layers.some((l) => {
      if (l.type !== 'text') return false;
      const b = layerBounds({ ...l, sh: undefined }), x = cur * FRAME_W;
      return b.r > x && b.l < x + FRAME_W && outside({ l: Math.max(0, b.l - x), r: Math.min(FRAME_W, b.r - x), t: b.t + l.size * 0.3, b: b.b - l.size * 0.3 }, chrome!);
    });
    warn.textContent = hit ? 'Text zasahuje tam, kde ho Instagram může zakrýt.' : '';
    if (!chrome) return;
    const w = Math.round(track.clientWidth * Math.min(window.devicePixelRatio || 1, 2.5));
    cover.width = w;
    cover.height = Math.round((w * H) / FRAME_W);
    const x = cover.getContext('2d')!;
    x.scale(w / FRAME_W, w / FRAME_W);
    drawChrome(x, chrome, cur, doc.frames);
  };

  const baker = new Baker(24e6, layerPic);
  // u snímku s videem se fotky a texty pod ním nakreslí jen jednou, pak už se mění jen video
  let under: { j: number; w: number; canvas: HTMLCanvasElement; from: number } | null = null;
  const paint = (j: number, live: boolean) => {
    const c = slides[j], x = c.width ? c.getContext('2d') : null, k = c.width / FRAME_W;
    if (!x) return;
    if (!live) { drawSlice(x, doc, layerPic, j * FRAME_W, FRAME_W, k, false); return; }
    if (under?.j !== j || under.w !== c.width) {
      const from = doc.layers.findIndex((l) => l.type === 'photo' && !!l.video && !!l.asset && frameLayers(doc, j).includes(l));
      const canvas = under?.canvas ?? document.createElement('canvas');
      canvas.width = c.width;
      canvas.height = c.height;
      drawSlice(canvas.getContext('2d')!, { ...doc, layers: doc.layers.slice(0, from) }, layerPic, j * FRAME_W, FRAME_W, k, false);
      under = { j, w: c.width, canvas, from };
    }
    baker.next();
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.drawImage(under.canvas, 0, 0);
    drawSlice(x, { ...doc, layers: doc.layers.slice(under.from) }, livePic, j * FRAME_W, FRAME_W, k, false, phaseOf, true, (ctx, l) => baker.draw(ctx, l));
  };
  const show = (i: number) => {
    if (i === cur) return;
    cur = i;
    count.textContent = `${i + 1} / ${doc.frames}`;
    dots.forEach((d, j) => d.classList.toggle('on', j === i));
    const w = track.clientWidth * Math.min(window.devicePixelRatio || 1, clips[i].length ? 1.8 : 2.5);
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
    drape();
  };
  const dlg: HTMLDialogElement = h('dialog', { class: 'pv', aria: { label: 'Náhled' } },
    h('header', null, count, h('span', { class: 'topbar-gap' }), speaker, iconButton('close', 'Zavřít náhled', () => dlg.close())),
    h('div', { class: 'pv-view' }, track, cover),
    warn,
    tall && segmented<'none' | Chrome>('Ovládací prvky', [{ v: 'story', t: 'Story' }, { v: 'reel', t: 'Reel' }, { v: 'none', t: 'Bez ovládání' }], chrome ?? 'none', (v) => { chrome = v === 'none' ? null : v; drape(); }).el,
    h('div', { class: 'pv-dots', aria: { hidden: 'true' } }, ...dots));
  dlg.style.setProperty('--ar', String(FRAME_W / H));
  if (tall) dlg.style.setProperty('--pv-ui', '176px');
  track.addEventListener('scroll', () => {
    show(Math.min(doc.frames - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth))));
  }, { passive: true });
  dlg.addEventListener('close', () => {
    sync([], false, () => undefined, 'preview');
    claim(false);
    dispose(dlg);
    if (under) under.canvas.width = 0;
    baker.clear();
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
