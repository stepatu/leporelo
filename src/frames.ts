/**
 * Rámečky k fotkám: okraje filmu, zvětšeniny z temné komory a papírové rámečky.
 * Všechno je kresba, žádné obrázky; na okraji filmu jsou jen čísla políček a citlivost.
 * Nepravidelnosti vycházejí z id fotky, takže editor i export kreslí totéž.
 */
type Ctx = CanvasRenderingContext2D;
export interface Inset { t: number; r: number; b: number; l: number }
/** okno pro fotku: posun středu a rozměr */
export interface Pane { x: number; y: number; w: number; h: number }
interface Brush { ctx: Ctx; w: number; h: number; u: number; p: Pane; rnd: () => number; wide: boolean; n: number }
export interface FrameDef { id: string; name: string; group: 'film' | 'komora' | 'papir'; inset: (wide: boolean) => Inset; draw: (b: Brush) => void }
/** `n` = číslo políčka na filmu */
export interface PhotoFrame { id: string; k: number; n?: number }

export const FRAME_GROUPS: { id: FrameDef['group']; label: string }[] = [{ id: 'film', label: 'Film' }, { id: 'komora', label: 'Okraje' }, { id: 'papir', label: 'Papír a instant' }];

const BLACK = '#070606', AMBER = '#F47A1C';
const even = (v: number): Inset => ({ t: v, r: v, b: v, l: v });
/** kratší kraje a delší kraje; perforace běží podél delší strany */
const sides = (wide: boolean, long: number, short: number): Inset => (wide ? { t: long, b: long, l: short, r: short } : { t: short, b: short, l: long, r: long });

// ---------- kreslení ----------

type P = [number, number];
/** Obdélník s nepravidelným okrajem: pomalé vlnění a sem tam schůdek jako po pilníku. */
function rough(x: number, y: number, w: number, h: number, amp: number, rnd: () => number, corner = 0): P[] {
  const out: P[] = [], side = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
    const len = Math.hypot(bx - ax, by - ay), n = Math.max(6, Math.round(len / 9));
    let level = 0, wave = rnd() * 6.28;
    const f = 1.5 + rnd() * 2.5;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (rnd() < 0.045) level = (rnd() - 0.5) * 1.3;
      wave += (rnd() - 0.5) * 0.5;
      const e = Math.min(1, t * 9, (1 - t) * 9), o = amp * e * (level + 0.5 * Math.sin(t * f * 6.28 + wave) + (rnd() - 0.5) * 0.34);
      out.push([ax + (bx - ax) * t + nx * o, ay + (by - ay) * t + ny * o]);
    }
  };
  const c = corner;
  side(x + c, y, x + w - c, y, 0, -1);
  side(x + w, y + c, x + w, y + h - c, 1, 0);
  side(x + w - c, y + h, x + c, y + h, 0, 1);
  side(x, y + h - c, x, y + c, -1, 0);
  return out;
}
const trace = (ctx: Ctx, p: P[]): void => { p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
const hole = (ctx: Ctx, p: Pane, grow = -0.6): void => ctx.rect(p.x - p.w / 2 - grow, p.y - p.h / 2 - grow, p.w + 2 * grow, p.h + 2 * grow);
/** Plocha kolem okna. */
function border(b: Brush, color: string, outer: (ctx: Ctx) => void, inner: (ctx: Ctx) => void = (c) => hole(c, b.p)): void {
  b.ctx.fillStyle = color;
  b.ctx.beginPath();
  outer(b.ctx);
  inner(b.ctx);
  b.ctx.fill('evenodd');
}
const box = (b: Brush, r = 0) => (ctx: Ctx): void => ctx.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, r);

/** Okno se zaoblenými rohy. */
const inner = (p: Pane, r: number) => (ctx: Ctx): void => ctx.roundRect(p.x - p.w / 2 + 0.6, p.y - p.h / 2 + 0.6, p.w - 1.2, p.h - 1.2, r);

/** Tečkové písmo, jaké exponuje fabrika na okraj filmu. */
const DOTS: Record<string, string> = {
  A: '01110 10001 10001 11111 10001 10001 10001',
  0: '01110 10001 10001 10001 10001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 5: '11111 10000 11110 00001 00001 10001 01110', 9: '01110 10001 10001 01111 00001 00001 01110', 2: '01110 10001 00001 00110 01000 10000 11111', 3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010', 6: '01110 10000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
};
const dotsWidth = (text: string, h: number): number => ([...text].reduce((v, ch) => v + (DOTS[ch] ? 6 : 3.4), 0) * h) / 7;
/** `h` je výška písma; vrací šířku. `turn` otočí text podél svislé strany. */
function dots(ctx: Ctx, text: string, x: number, y: number, h: number, color: string, turn = 0): number {
  const s = h / 7;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.fillStyle = color;
  let at = 0;
  for (const ch of text) {
    if (DOTS[ch]) DOTS[ch].split(' ').forEach((row, j) => [...row].forEach((v, i) => { if (v === '1') ctx.fillRect(at + i * s, j * s - h / 2, s * 0.86, s * 0.86); }));
    at += (DOTS[ch] ? 6 : 3.4) * s;
  }
  ctx.restore();
  return at;
}
/** Popisek podél horní nebo levé (`-1`) a dolní nebo pravé (`1`) delší strany; `t` 0–1 podél ní, `off` od vnějšího kraje. */
function edge(b: Brush, text: string, side: -1 | 1, t: number, off: number, size: number, color = AMBER): void {
  if (b.wide) dots(b.ctx, text, -b.w / 2 + b.w * t, side * (b.h / 2 - off), size, color);
  else dots(b.ctx, text, side * (b.w / 2 - off), -b.h / 2 + b.h * t, size, color, Math.PI / 2);
}
/** Trojúhelníček u čísla políčka. */
function arrow(b: Brush, side: -1 | 1, t: number, off: number, s: number): void {
  const { ctx } = b;
  ctx.save();
  if (b.wide) ctx.translate(-b.w / 2 + b.w * t, side * (b.h / 2 - off)); else { ctx.translate(side * (b.w / 2 - off), -b.h / 2 + b.h * t); ctx.rotate(Math.PI / 2); }
  ctx.fillStyle = AMBER;
  ctx.beginPath(); ctx.moveTo(0, -s / 2); ctx.lineTo(s * 0.8, 0); ctx.lineTo(0, s / 2); ctx.fill();
  ctx.restore();
}
/** Čárka světla, která se na okraj dostala náhodou. */
function spark(b: Brush, x: number, y: number, len: number, color: string): void {
  const { ctx, u, rnd } = b;
  ctx.strokeStyle = color;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = u * 0.0028;
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let i = 1; i <= 5; i++) ctx.lineTo(x + (len * i) / 5, y + (rnd() - 0.4) * u * 0.007);
  ctx.stroke();
}

export const FRAMES: FrameDef[] = [
  // ---------- film ----------
  { id: 'stredni', name: 'Středoformát', group: 'film', inset: () => ({ t: 0.019, r: 0.021, b: 0.024, l: 0.015 }), draw(b) {
    const { ctx, w, h, u, p, rnd, n } = b, k = (h - p.h) / u / 0.043, c = 0.012 * u * k;
    border(b, BLACK, (x) => trace(x, rough(-w / 2, -h / 2, w, h, 0.0052 * u * k, rnd, c)));
    const base = p.y + p.h / 2, deep = h / 2 - base, right = p.x + p.w / 2;
    // dvojitá linka vpravo a popisek na spodním okraji
    ctx.strokeStyle = 'rgba(190,190,196,.5)';
    ctx.lineWidth = Math.max(0.8, u * 0.0012);
    ctx.beginPath(); ctx.moveTo(right + (w / 2 - right) * 0.72, -h / 2 + c * 2); ctx.lineTo(right + (w / 2 - right) * 0.72, h / 2 - deep); ctx.stroke();
    ctx.strokeStyle = 'rgba(40,110,190,.85)';
    ctx.lineWidth = u * 0.0026;
    ctx.beginPath(); ctx.moveTo(right + (w / 2 - right) * 0.8, h * 0.02); ctx.quadraticCurveTo(right + (w / 2 - right) * 0.25, h * 0.045, right + (w / 2 - right) * 0.7, h * 0.075); ctx.stroke();
    const size = deep * 0.62, y = base + deep * 0.52, tag = deep * 1.7;
    ctx.fillStyle = AMBER;
    ctx.beginPath(); ctx.roundRect(w / 2 - tag, base + deep * 0.2, tag - deep * 0.06, deep * 0.66, [0, deep * 0.3, deep * 0.3, 0]); ctx.fill();
    const mark = `160  ${n}A`, len = dotsWidth(mark, size);
    dots(ctx, mark, w / 2 - tag - deep * 0.8 - len, y, size, AMBER);
    dots(ctx, `${n}`, -w * 0.37, y + deep * 0.28, size, 'rgba(244,122,28,.55)');
    spark(b, w / 2 - tag - deep * 2.4 - len, y - deep * 0.1, deep * 4, '#EFF0B0');
    for (let i = 0; i < 16; i++) { ctx.fillStyle = ['#F2E14C', '#5CC8E8', '#E8622A', '#7BE07A', '#FFFFFF'][Math.floor(rnd() * 5)]; ctx.fillRect(-w * 0.2 + rnd() * w * 0.12, y + (rnd() - 0.3) * deep * 0.6, deep * 0.12, deep * 0.12); }
  } },
  { id: 'policko', name: 'Políčko', group: 'film', inset: () => ({ t: 0.024, r: 0.007, b: 0.016, l: 0.017 }), draw(b) {
    const { ctx, w, h, u, p, rnd, n } = b, k = (h - p.h) / u / 0.04, dark = '#0A1509', top = 0.024 * u * k, low = 0.016 * u * k;
    border(b, dark, (x) => trace(x, rough(-w / 2, -h / 2, w, h, 0.0022 * u * k, rnd, 0.006 * u)), (x) => x.roundRect(p.x - p.w / 2 + 0.6, p.y - p.h / 2 + 0.6, p.w - 1.2, p.h - 1.2, [0.014 * u, 0.018 * u, 0.004 * u, 0.004 * u]));
    // popisky jsou na kraji uříznuté, jako když se políčko vystřihne z pásu
    ctx.save();
    ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
    dots(ctx, `${n}    160    ${n}A`, -w * 0.44, -h / 2 + top * 0.16, top * 0.8, '#D8571F');
    dots(ctx, `${n}`, -w * 0.38, h / 2 - low * 0.1, low * 1.1, '#E9E4D4');
    dots(ctx, `${n}A`, -w * 0.1, h / 2 - low * 0.02, low * 1.1, 'rgba(233,228,212,.8)');
    ctx.restore();
    ctx.fillStyle = '#C9763A';
    ctx.fillRect(w * 0.27, h / 2 - low * 0.62, w * 0.22, low * 0.3);
  } },
  { id: 'okraj', name: 'Okraj filmu', group: 'film', inset: (x) => sides(x, 0.056, 0.022), draw(b) {
    const { u, rnd, w, h } = b, k = ((b.wide ? b.h - b.p.h : b.w - b.p.w) / u) / 0.112;
    border(b, BLACK, (x) => trace(x, rough(-w / 2, -h / 2, w, h, 0.003 * u * k, rnd, 0.006 * u)));
    edge(b, '400', -1, 0.08, 0.029 * u * k, 0.024 * u * k);
    edge(b, '7', -1, 0.82, 0.029 * u * k, 0.03 * u * k);
    arrow(b, 1, 0.12, 0.029 * u * k, 0.022 * u * k);
    edge(b, '7A', 1, 0.16, 0.029 * u * k, 0.03 * u * k);
    edge(b, '160 23', 1, 0.6, 0.029 * u * k, 0.02 * u * k, 'rgba(244,122,28,.7)');
  } },
  { id: 'tenky', name: 'Tenký negativ', group: 'film', inset: () => ({ t: 0.017, r: 0.017, b: 0.04, l: 0.017 }), draw(b) {
    const { ctx, h, u, p, n } = b, k = (h - p.h) / u / 0.057, deep = h / 2 - (p.y + p.h / 2), y = h / 2 - deep / 2, s = 0.0145 * u * k;
    border(b, '#0D0C0D', box(b, 0.012 * u), inner(p, 0.016 * u));
    dots(ctx, '160', p.x - p.w / 2 + 0.012 * u, y, s, 'rgba(255,170,96,.92)');
    dots(ctx, `${n}`, 0, y, s, 'rgba(255,170,96,.92)');
    dots(ctx, `${n}A`, p.x + p.w / 2 - 0.066 * u * k, y, s, 'rgba(255,170,96,.92)');
  } },
  { id: 'prosvit', name: 'Prosvícený okraj', group: 'film', inset: () => ({ t: 0.016, r: 0.016, b: 0.016, l: 0.016 }), draw(b) {
    const { ctx, w, h, u, p, rnd } = b;
    // světlo pronikne k filmu u jednoho kraje a zapálí ho do oranžova
    ctx.save();
    ctx.beginPath(); hole(ctx, p, 0); ctx.clip();
    ctx.globalCompositeOperation = 'screen';
    const side = rnd() < 0.5 ? -1 : 1, e = (side * w) / 2, g = ctx.createLinearGradient(e, 0, e - side * 0.3 * w, 0);
    g.addColorStop(0, 'rgba(255,214,150,.95)'); g.addColorStop(0.12, 'rgba(255,126,48,.8)'); g.addColorStop(0.45, 'rgba(226,58,40,.3)'); g.addColorStop(1, 'rgba(200,40,40,0)');
    ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h);
    const y = (rnd() - 0.5) * h * 0.7, r = ctx.createRadialGradient(e, y, 0, e, y, h * 0.42);
    r.addColorStop(0, 'rgba(255,196,110,.7)'); r.addColorStop(0.4, 'rgba(255,110,50,.28)'); r.addColorStop(1, 'rgba(255,90,40,0)');
    ctx.fillStyle = r; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
    border(b, '#0D0B0A', (x) => trace(x, rough(-w / 2, -h / 2, w, h, 0.0032 * u, rnd, 0.008 * u)), inner(p, 0.01 * u));
  } },
  { id: 'okno', name: 'Filmové okno', group: 'film', inset: () => ({ t: 0.1, b: 0.1, l: 0, r: 0 }), draw(b) {
    const { ctx, w, h, u, p, n } = b, k = (h - p.h) / u / 0.2, s = 0.017 * u * k;
    border(b, '#0B0A0B', box(b), (c) => c.rect(p.x - p.w / 2 - 2, p.y - p.h / 2 + 0.6, p.w + 4, p.h - 1.2));
    ctx.fillStyle = 'rgba(236,230,220,.72)';
    ctx.font = `600 ${s}px "Svenk Grotesk", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left'; ctx.fillText(`${n}A`, -w / 2 + 0.04 * u, h / 2 - 0.05 * u * k);
    ctx.textAlign = 'right'; ctx.fillText(`ZÁBĚR ${n}`, w / 2 - 0.04 * u, h / 2 - 0.05 * u * k);
  } },
  { id: 'plochy', name: 'Plochý film', group: 'film', inset: () => even(0.036), draw(b) {
    const { ctx, w, h, u, p, n: nr } = b, k = (h - p.h) / u / 0.072, n = 0.02 * u * k;
    border(b, BLACK, (x) => {
      // zářezy v rohu, podle kterých se film pozná potmě
      const cut = (cx: number) => { x.lineTo(cx - n * 0.7, -h / 2); x.lineTo(cx - n * 0.35, -h / 2 + n * 0.8); x.lineTo(cx + n * 0.35, -h / 2 + n * 0.8); x.lineTo(cx + n * 0.7, -h / 2); };
      x.moveTo(-w / 2, -h / 2);
      for (const q of [6.4, 4.2, 2.6]) cut(w / 2 - n * q);
      x.lineTo(w / 2, -h / 2); x.lineTo(w / 2, h / 2); x.lineTo(-w / 2, h / 2); x.closePath();
    }, (x) => x.roundRect(p.x - p.w / 2 + 0.6, p.y - p.h / 2 + 0.6, p.w - 1.2, p.h - 1.2, 0.006 * u));
    dots(ctx, `4  ${nr}`, -w / 2 + n * 1.4, h / 2 - 0.018 * u * k, 0.014 * u * k, 'rgba(244,122,28,.8)');
  } },
  { id: 'archiv', name: 'Archivní arch', group: 'film', inset: (x) => (x ? { t: 0.1, b: 0.1, l: 0.035, r: 0.035 } : { t: 0.035, b: 0.035, l: 0.086, r: 0.081 }), draw(b) {
    const { ctx, w, h, u, p, n } = b, k = ((b.wide ? h - p.h : w - p.w) / u) / (b.wide ? 0.2 : 0.167), s = 0.036 * u * k;
    border(b, '#0B0A0B', box(b));
    ctx.save();
    if (b.wide) ctx.rotate(-Math.PI / 2);
    // nápisy běží podél delších stran, čtou se shora dolů
    const W = b.wide ? h : w, H = b.wide ? w : h, side = (W - (b.wide ? p.h : p.w)) / 4;
    ctx.fillStyle = 'rgba(214,210,202,.86)';
    ctx.font = `600 ${s}px "Svenk Grotesk", sans-serif`;
    ctx.textBaseline = 'middle';
    const put = (t: string, x: number, y: number) => { ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 2); ctx.textAlign = 'left'; ctx.fillText(t, 0, 0); ctx.restore(); };
    put(String(n), -W / 2 + side, -H * 0.38);
    put(`${n}A`, -W / 2 + side, H * 0.31);
    ctx.strokeStyle = 'rgba(214,210,202,.86)';
    ctx.lineWidth = Math.max(0.8, 0.0045 * u);
    ctx.beginPath(); ctx.moveTo(-W / 2 + side - s * 0.42, H * 0.2); ctx.lineTo(-W / 2 + side + s * 0.42, H * 0.2); ctx.lineTo(-W / 2 + side, H * 0.27); ctx.closePath(); ctx.stroke();
    ctx.restore();
  } },
  // ---------- temná komora ----------
  { id: 'hruby', name: 'Hrubý okraj', group: 'komora', inset: () => even(0.026), draw(b) {
    const { w, h, u, p, rnd } = b, k = (h - p.h) / u / 0.052, d = 0.009 * u * k;
    border(b, BLACK, (x) => trace(x, rough(-w / 2, -h / 2, w, h, 0.012 * u * k, rnd)), (x) => trace(x, rough(p.x - p.w / 2 + d, p.y - p.h / 2 + d, p.w - 2 * d, p.h - 2 * d, 0.007 * u * k, rnd)));
  } },
  { id: 'siroky', name: 'Široký bílý', group: 'komora', inset: () => even(0.1), draw(b) { border(b, '#FEFDFB', box(b)); } },
  { id: 'kremovy', name: 'Krémová fotka', group: 'komora', inset: () => even(0.042), draw(b) {
    const { ctx, u, p } = b;
    border(b, '#F4ECDC', box(b, 0.03 * u), inner(p, 0.014 * u));
    ctx.strokeStyle = 'rgba(96,72,40,.2)';
    ctx.lineWidth = Math.max(0.8, 0.0022 * u);
    ctx.beginPath(); inner(p, 0.014 * u)(ctx); ctx.stroke();
    paperEdge(b, 0.02 * u, 0.03 * u);
  } },
  { id: 'bily', name: 'Bílý okraj', group: 'komora', inset: () => even(0.05), draw(b) {
    const { ctx, p, u } = b;
    border(b, '#FFFFFF', box(b));
    ctx.strokeStyle = 'rgba(10,8,8,.9)';
    ctx.lineWidth = Math.max(1, u * 0.003);
    ctx.strokeRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
  } },
  { id: 'cerny', name: 'Černá linka', group: 'komora', inset: () => even(0.014), draw(b) { border(b, BLACK, box(b)); } },
  // ---------- papír a instant ----------
  { id: 'instant-mini', name: 'Instantní úzký', group: 'papir', inset: () => ({ t: 0.134, l: 0.076, r: 0.076, b: 0.31 }), draw(b) {
    const { ctx, w, h, u, p } = b, deep = h / 2 - (p.y + p.h / 2), fold = p.y + p.h / 2 + deep * 0.25;
    instant(b, '#F7F6F3', '#F1F0EC', 'rgba(20,18,16,.3)');
    // pod fotkou je váček s vývojkou, o kousek tmavší a s ohybem
    ctx.fillStyle = 'rgba(40,36,30,.03)';
    ctx.fillRect(-w / 2, fold, w, h / 2 - fold - 0.012 * u);
    for (const [dy, c] of [[0, 'rgba(60,54,46,.22)'], [0.005, 'rgba(255,255,255,.9)']] as const) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(0.8, 0.0035 * u); ctx.beginPath(); ctx.moveTo(-w / 2, fold + dy * u); ctx.lineTo(w / 2, fold + dy * u); ctx.stroke(); }
    paperEdge(b, 0.03 * u);
  } },
  { id: 'instant-pomackany', name: 'Pomačkaný', group: 'papir', inset: () => ({ t: 0.072, l: 0.032, r: 0.028, b: 0.235 }), draw(b) {
    const { ctx, w, h, u, p, rnd } = b, base = p.y + p.h / 2;
    instant(b, '#F1F0F4', '#E9E8EE', 'rgba(30,28,40,.28)');
    ctx.save();
    ctx.beginPath(); box(b, 0.006 * u)(ctx); hole(ctx, p, 0); ctx.clip('evenodd');
    // ohyby papíru: tmavší stín a hned vedle světlá hrana
    const crease = (x: number, y: number, X: number, Y: number, a: number) => {
      const bend = (rnd() - 0.5) * 0.05 * u, nx = (Y - y) / Math.hypot(X - x, Y - y), ny = -(X - x) / Math.hypot(X - x, Y - y);
      for (const [o, c, lw] of [[0, `rgba(84,80,104,${a})`, 0.006], [0.0055, `rgba(255,255,255,${Math.min(1, a * 3.4)})`, 0.005]] as const) {
        ctx.strokeStyle = c; ctx.lineWidth = lw * u; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x + nx * o * u, y + ny * o * u);
        ctx.quadraticCurveTo((x + X) / 2 + nx * (bend + o * u), (y + Y) / 2 + ny * (bend + o * u), X + nx * o * u, Y + ny * o * u); ctx.stroke();
      }
    };
    crease(-w * 0.5, -h * 0.5 + 0.03 * u, w * 0.5, -h * 0.5 + 0.024 * u, 0.2);
    crease(-w * 0.46, base + 0.028 * u, w * 0.48, base + 0.022 * u, 0.14);
    crease(-w * 0.22, base + 0.03 * u, -w * 0.18, h * 0.47, 0.15);
    crease(w * 0.16, base + 0.025 * u, w * 0.12, h * 0.49, 0.12);
    crease(-w * 0.485, base, -w * 0.47, h * 0.5, 0.17);
    crease(-w * 0.45, h * 0.485, w * 0.46, h * 0.478, 0.13);
    ctx.restore();
    paperEdge(b, 0.022 * u);
  } },
  { id: 'instant', name: 'Instantní', group: 'papir', inset: () => ({ t: 0.07, l: 0.062, r: 0.062, b: 0.23 }), draw(b) { instant(b, '#FBFAF6', '#EFECE4', 'rgba(30,24,18,.34)'); } },
  { id: 'instant-cerny', name: 'Instantní černý', group: 'papir', inset: () => ({ t: 0.07, l: 0.062, r: 0.062, b: 0.23 }), draw(b) { instant(b, '#1C1B1D', '#121113', 'rgba(255,255,255,.16)'); } },
  { id: 'dia', name: 'Diapozitiv', group: 'papir', inset: () => even(0.15), draw(b) {
    const { ctx, w, h, u, p } = b, k = (h - p.h) / u / 0.3, r = 0.022 * u;
    border(b, '#EFE9DC', box(b, 0.02 * u), (x) => x.roundRect(p.x - p.w / 2 + 0.6, p.y - p.h / 2 + 0.6, p.w - 1.2, p.h - 1.2, r));
    ctx.lineWidth = Math.max(1, 0.004 * u);
    ctx.strokeStyle = 'rgba(70,52,30,.55)';
    ctx.beginPath(); ctx.roundRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,98,64,.28)';
    const o = 0.03 * u * k;
    ctx.beginPath(); ctx.roundRect(p.x - p.w / 2 - o, p.y - p.h / 2 - o, p.w + 2 * o, p.h + 2 * o, r + o * 0.5); ctx.stroke();
    ctx.fillStyle = '#B4392B';
    ctx.font = `600 ${0.036 * u * k}px "Svenk Grotesk", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('DIAPOZITIV', p.x - p.w / 2, -h / 2 + 0.062 * u * k);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(50,40,28,.8)';
    ctx.fillText('24', p.x + p.w / 2, h / 2 - 0.058 * u * k);
    void w;
  } },
  { id: 'vroubky', name: 'Vroubkovaný papír', group: 'papir', inset: () => even(0.066), draw(b) {
    const { ctx, w, h, u, p } = b, r = 0.0115 * u;
    const along = (len: number, at: (t: number, o: number) => P): P[] => { const n = Math.max(8, Math.round(len / (2 * r))), out: P[] = []; for (let i = 0; i < n * 6; i++) out.push(at((i / (n * 6)) * len, r * 0.62 * (0.5 + 0.5 * Math.cos((i / 6) * 6.283)))); return out; };
    border(b, '#F7F1E3', (x) => trace(x, [...along(w, (t, o) => [-w / 2 + t, -h / 2 + o]), ...along(h, (t, o) => [w / 2 - o, -h / 2 + t]), ...along(w, (t, o) => [w / 2 - t, h / 2 - o]), ...along(h, (t, o) => [-w / 2 + o, h / 2 - t])]));
    ctx.strokeStyle = 'rgba(90,66,36,.3)';
    ctx.lineWidth = Math.max(0.8, 0.002 * u);
    ctx.strokeRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
  } },
];

function instant(b: Brush, top: string, bottom: string, line: string): void {
  const { ctx, h, u, p } = b, g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.beginPath(); box(b, 0.012 * u)(ctx); hole(ctx, p); ctx.fill('evenodd');
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1, 0.0035 * u);
  ctx.strokeRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
}

/** Jemné ztmavení ke kraji, ať papír nevypadá jako bílý obdélník. */
function paperEdge(b: Brush, size: number, round = 0): void {
  const { ctx, w, h } = b;
  for (const [x, y, X, Y] of [[-w / 2, 0, -w / 2 + size, 0], [w / 2, 0, w / 2 - size, 0], [0, h / 2, 0, h / 2 - size], [0, -h / 2, 0, -h / 2 + size]]) {
    const g = ctx.createLinearGradient(x, y, X, Y);
    g.addColorStop(0, 'rgba(50,46,60,.1)'); g.addColorStop(1, 'rgba(50,46,60,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); hole(ctx, b.p); ctx.roundRect(-w / 2, -h / 2, w, h, round); ctx.fill('evenodd');
  }
}

const byId = new Map(FRAMES.map((f) => [f.id, f]));
interface Framed { w: number; h: number; frm?: PhotoFrame; bw?: number }
/** Okraj ze Stylu jde kolem rámečku; rámeček i s fotkou se o něj zmenší. */
export const edgeAround = (l: Framed): number => (l.frm && byId.has(l.frm.id) ? Math.min(l.bw ?? 0, Math.min(l.w, l.h) * 0.4) : 0);
const inside = (l: Framed): { w: number; h: number } => { const e = 2 * edgeAround(l); return { w: l.w - e, h: l.h - e }; };

/** Okno, ve kterém je v rámečku vidět fotka; bez rámečku celá plocha. */
export function paneOf(l: Framed): Pane {
  const f = l.frm && byId.get(l.frm.id);
  if (!f) return { x: 0, y: 0, w: l.w, h: l.h };
  const { w, h } = inside(l), u = Math.min(w, h) * l.frm!.k, i = f.inset(w >= h);
  return { x: ((i.l - i.r) * u) / 2, y: ((i.t - i.b) * u) / 2, w: Math.max(1, w - (i.l + i.r) * u), h: Math.max(1, h - (i.t + i.b) * u) };
}
/** Počátek je ve středu fotky. */
export function drawFrame(ctx: Ctx, l: Framed, rnd: () => number): void {
  const f = l.frm && byId.get(l.frm.id);
  if (!f) return;
  const { w, h } = inside(l);
  ctx.save();
  f.draw({ ctx, w, h, u: Math.min(w, h), p: paneOf(l), rnd, wide: w >= h, n: l.frm!.n ?? 1 + Math.floor(rnd() * 36) });
  ctx.restore();
}

/** Oranžové datum v rohu fotky jako z kompaktu; `date` je RRRR-MM-DD. */
export function drawDate(ctx: Ctx, p: Pane, date: string): void {
  const u = Math.min(p.w, p.h), s = 0.04 * u, m = ctx.getTransform();
  ctx.save();
  ctx.font = `700 ${s}px "Svenk Stroj", monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  // svítící číslice se na filmu trochu rozpijí
  ctx.shadowColor = 'rgba(255,84,20,.95)';
  ctx.shadowBlur = s * 0.4 * Math.hypot(m.a, m.b);
  ctx.fillStyle = '#FF9A3C';
  for (let i = 0; i < 2; i++) ctx.fillText(`'${date.slice(2).replaceAll('-', ' ')}`, p.x + p.w / 2 - 0.065 * u, p.y + p.h / 2 - 0.06 * u);
  ctx.restore();
}
