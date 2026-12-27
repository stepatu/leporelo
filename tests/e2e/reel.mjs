/** Skládání videa bez uživatelského rozhraní: Reel, zvuk, úsporný režim, pracovní kopie a barvy z grafického čipu. */
export async function reel(page, base, fixture, check) {
  const tag = fixture.includes('h264') ? 'H.264: ' : 'VP9: ', ok = (n, v, d) => check(tag + n, v, d);
  await page.goto(`${base}/tests/e2e/blank.html`);
  const r = await page.evaluate(async (fixture) => {
    const { importMedia, importPhoto, FullLoader, videoBlob } = await import('/src/assets.ts');
    const { renderFrames, renderReelFile, outSize } = await import('/src/export.ts');
    const { renderClip, makeLight, weigh } = await import('/src/video.ts');
    const { getAsset, putLight } = await import('/src/store.ts');
    const { emptyDoc, newPhoto } = await import('/src/model.ts');
    const { Tinter } = await import('/src/gpu.ts');
    const { applyLook, lookKey } = await import('/src/adjust.ts');
    const out = {}, signal = new AbortController().signal;

    const file = new File([await (await fetch(`/tests/fixtures/${fixture}`)).blob()], fixture, { type: 'video/mp4' });
    const clip = await importMedia(file);
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 1600;
    const x = c.getContext('2d');
    x.fillStyle = '#1e50c8'; x.fillRect(0, 0, 1200, 1600);
    const photo = await importPhoto(new File([await new Promise((f) => c.toBlob(f, 'image/jpeg', 0.95))], 'modra.jpg', { type: 'image/jpeg' }));
    // snímek 1: fotka přes celou plochu, snímek 2: video, snímek 3: fotka
    const at = (l, i, H) => ({ ...l, x: 1080 * (i + 0.5), y: H / 2, w: 1080, h: H });
    const make = (ratio, H) => {
      const v = { ...newPhoto(clip.id, clip.w, clip.h), video: { ...clip.video, in: 0.4, out: 1.6 } };
      return { ...emptyDoc(ratio, 3), bg: '#e5412b', layers: [at(newPhoto(photo.id, 1200, 1600), 0, H), at(v, 1, H), at(newPhoto(photo.id, 1200, 1600), 2, H)] };
    };
    const look = async (blob, times) => {
      const v = document.createElement('video');
      v.muted = true; v.src = URL.createObjectURL(blob);
      await new Promise((f, e) => { v.onloadeddata = f; v.onerror = () => e(new Error(v.error.message)); });
      const p = document.createElement('canvas'), shots = [];
      p.width = 180; p.height = Math.round((180 * v.videoHeight) / v.videoWidth);
      const px = p.getContext('2d', { willReadFrequently: true });
      px.imageSmoothingQuality = 'high'; // jinak by otočený obraz po zmenšení vyšel jinak
      for (const t of times) {
        v.currentTime = t;
        await new Promise((f) => { v.onseeked = f; });
        // `seeked` přijde dřív, než je nový obrázek opravdu k mání; pod zátěží by se vyfotil ten předchozí
        await new Promise((f) => { v.requestVideoFrameCallback(f); setTimeout(f, 400); });
        px.drawImage(v, 0, 0, p.width, p.height);
        const d = px.getImageData(0, 0, p.width, p.height).data, m = (X, Y) => [...d.subarray((Math.floor(Y * p.height) * p.width + Math.floor(X * p.width)) * 4).subarray(0, 3)];
        shots.push({ l: m(0.03, 0.5), c: m(0.5, 0.5), r: m(0.97, 0.5), all: d });
      }
      return { w: v.videoWidth, h: v.videoHeight, dur: v.duration, shots };
    };
    const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
    const loudness = async (blob, from, to) => {
      const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer()).catch(() => null);
      if (!a) return -1;
      const d = a.getChannelData(0).subarray(from * 48000, to * 48000);
      return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length);
    };

    // --- Reel ---
    const tall = make('9:16', 1920);
    for (const cut of ['svenk', 'prolnuti', 'strih']) {
      const { file: f, silent } = await renderReelFile(tall, 'Zkouška', { sec: 1, cut, width: 720 }, () => {}, signal);
      const over = { svenk: 0.4, prolnuti: 0.4, strih: 0 }[cut] && Math.min({ svenk: 0.55, prolnuti: 0.5 }[cut], 1 / 3), start = 1 - over;
      const m = await look(f, [0.2, start + over / 2 + 0.01, start + over + 0.2, 3.2 - 2 * over - 0.15]);
      out[cut] = { w: m.w, h: m.h, dur: m.dur, want: 3.2 - 2 * over, silent, name: f.name, type: f.type, pts: m.shots.map(({ l, c, r }) => ({ l, c, r })), quiet: await loudness(f, 0, start * 0.8), loud: await loudness(f, start + over, start + over + 0.6) };
    }
    const wide = await renderReelFile(make('1:1', 1080), 'Zkouška', { sec: 1, cut: 'strih', width: 720 }, () => {}, signal);
    out.wide = await look(wide.file, [0.2]).then((m) => ({ w: m.w, h: m.h }));

    // --- úsporný režim dá stejný obraz ---
    const o = outSize(tall, 720), full = await renderClip(tall, 1, o, new FullLoader(), () => {}, signal), lean = await renderClip(tall, 1, o, new FullLoader(), () => {}, signal, true);
    const A = await look(full, [0.1, 0.6, 1.1]), B = await look(lean, [0.1, 0.6, 1.1]);
    out.lean = { a: [A.w, A.h, A.dur], b: [B.w, B.h, B.dur], diff: A.shots.map((s, i) => diff(s.all, B.shots[i].all)), other: diff(A.shots[0].all, A.shots[2].all) };

    // --- když kodér selže, export se zopakuje a doběhne ---
    const real = VideoEncoder.prototype.encode;
    let n = 0;
    VideoEncoder.prototype.encode = function (...a) { if (++n === 5) throw new DOMException('Out of memory', 'OperationError'); return real.apply(this, a); };
    let reduced = 0;
    try { const f = await renderFrames({ ...tall, frames: 2 }, 'x', 1080, (i, p, v, w) => { if (w) reduced = w; }, signal); out.retry = { types: f.map((q) => q.type), w: (await look(f[1], [0.1])).w, reduced }; }
    catch (e) { out.retry = { error: String(e) }; } finally { VideoEncoder.prototype.encode = real; }
    out.weak = [localStorage.getItem('svenk-uspora'), localStorage.getItem('svenk-export-bezi')];
    localStorage.clear();

    // --- pracovní kopie ---
    const src = await videoBlob(clip.id), light = await makeLight(src, clip.w, clip.h, signal), L = await look(light, [0.516, 1.016]), O = await look(src, [0]);
    // střih začíná v 0,4 s; klip nemá uvedené barevné schéma, proto se porovnává s exportem a ne s přehrávačem
    const E = await look(full, [0.116, 0.616]);
    out.light = { easy: await weigh(src, 1920), heavy: await weigh(src, 200), size: [L.w, L.h], want: [O.w, O.h], dur: L.dur, diff: Math.max(...L.shots.map((s, i) => diff(s.all, E.shots[i].all))) };
    for (let i = 0; i < 50 && !(await getAsset(clip.id))?.video; i++) await new Promise((f) => setTimeout(f, 50));
    await putLight(clip.id, light);
    const rec = await getAsset(clip.id);
    out.stored = { video: rec.video?.size === file.size, light: rec.light?.size === light.size, full: rec.full.byteLength > 500 };
    const viaLight = await look(await renderClip(tall, 1, o, new FullLoader(), () => {}, signal), [0.1, 0.6]);
    out.viaLight = viaLight.shots.map((s, i) => diff(s.all, A.shots[i].all));

    // --- barvy: grafický čip proti procesoru ---
    const t = Tinter.create();
    if (t) {
      const p = document.createElement('canvas');
      p.width = 256; p.height = 64;
      const q = p.getContext('2d', { willReadFrequently: true }), g = q.createLinearGradient(0, 0, 256, 0);
      ['#000', '#c33', '#fd6', '#3a7', '#26c', '#fff'].forEach((s, i) => g.addColorStop(i / 5, s));
      q.fillStyle = g; q.fillRect(0, 0, 256, 64);
      const { FILTERS } = await import('/src/adjust.ts');
      out.gpu = FILTERS.map((f) => {
        const l = { flt: { id: f.id, k: 0.8 }, adj: { con: 0.2, sat: 0.3, tmp: -0.2 } }, d = q.getImageData(0, 0, 256, 64);
        const made = t.tint(p, 256, 64, l, lookKey(l)), e = document.createElement('canvas');
        e.width = 256; e.height = 64;
        const ex = e.getContext('2d');
        ex.drawImage(made, 0, 0);
        const got = ex.getImageData(0, 0, 256, 64).data;
        applyLook(d.data, d.data, l);
        let max = 0;
        for (let i = 0; i < got.length; i++) max = Math.max(max, Math.abs(got[i] - d.data[i]));
        return [f.id, max];
      });
    }
    return out;
  }, fixture);
  const blue = (p) => p[2] > 150 && p[0] < 80;
  for (const [cut, name] of [['svenk', 'Švenk'], ['prolnuti', 'Prolnutí'], ['strih', 'Střih']]) {
    const m = r[cut];
    ok(`Reel ${name}: jedno MP4 9:16 správné délky`, m.w === 720 && m.h === 1280 && Math.abs(m.dur - m.want) < 0.09 && m.type === 'video/mp4' && m.name === 'zkouska-reel.mp4', `${m.w}×${m.h}, ${m.dur.toFixed(2)} s`);
    ok(`Reel ${name}: fotka, video, fotka`, blue(m.pts[0].c) && !blue(m.pts[2].c) && blue(m.pts[3].c));
  }
  ok('Reel: švenk posouvá do strany', blue(r.svenk.pts[1].l) && !blue(r.svenk.pts[1].r), JSON.stringify(r.svenk.pts[1]));
  ok('Reel: zvuk hraje jen u videa', !r.svenk.silent && r.svenk.loud > 0.01 && r.svenk.quiet < r.svenk.loud / 10, `${r.svenk.quiet.toFixed(4)} / ${r.svenk.loud.toFixed(4)}`);
  ok('Reel z jiného formátu je taky 9:16', r.wide.w === 720 && r.wide.h === 1280);
  ok('úsporný režim dá stejné video', r.lean.a.slice(0, 2).join() === r.lean.b.slice(0, 2).join() && Math.abs(r.lean.a[2] - r.lean.b[2]) < 0.05 && Math.max(...r.lean.diff) < 5, `rozdíl ${r.lean.diff.map((d) => d.toFixed(1))}, jiné záběry ${r.lean.other.toFixed(1)}`);
  ok('po selhání kodéru se export zopakuje a doběhne', r.retry.types?.join() === 'image/jpeg,video/mp4' && r.retry.w === 1080 && r.retry.reduced === 1080, JSON.stringify(r.retry));
  ok('slabší telefon si appka pamatuje', r.weak[0] === '1' && r.weak[1] === null);
  ok('pracovní kopie: jen pro náročná videa, drží rozměr a otočení', r.light.easy === null && !!r.light.heavy && r.light.size.join() === r.light.want.join() && r.light.diff < 5, `${r.light.size.join('×')}, rozdíl ${r.light.diff.toFixed(1)}`);
  ok('kopie se uloží vedle originálu', r.stored.video && r.stored.light && r.stored.full);
  ok('export z pracovní kopie dá stejné záběry', Math.max(...r.viaLight) < 5, r.viaLight.map((d) => d.toFixed(1)).join());
  ok('barvy z grafického čipu sedí s procesorem', !!r.gpu && r.gpu.every(([, d]) => d <= 3), r.gpu ? `největší rozdíl ${Math.max(...r.gpu.map((g) => g[1]))} z 255` : 'bez WebGL');
}
