/** Jádro: návaznost hran, rozměry exportu a gesta – bez uživatelského rozhraní. */
export async function core(page, base, check) {
  await page.goto(`${base}/tests/e2e/blank.html`);
  const r = await page.evaluate(async () => {
    const { importPhoto, FullLoader, makeCanvas } = await import('/src/assets.ts');
    const { renderFrame, renderFrames } = await import('/src/export.ts');
    const { drawSlice } = await import('/src/render.ts');
    const { loadFonts } = await import('/src/fonts.ts');
    await loadFonts();

    const photo = async (w, h, type = 'image/jpeg') => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, w, h);
      ['#e5412b', '#f0b429', '#0f3b45', '#8cc7bd', '#ffffff'].forEach((s, i) => g.addColorStop(i / 4, s));
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#000';
      for (let i = 0; i < 60; i++) { x.lineWidth = 1 + (i % 7); x.beginPath(); x.arc((i * 911) % w, (i * 577) % h, 40 + i * 9, 0, 7); x.stroke(); }
      const b = await new Promise((ok) => c.toBlob(ok, type, 0.95));
      return new File([b], 'x', { type });
    };
    const big = await importPhoto(await photo(8064, 6048));
    const pano = await importPhoto(await photo(12000, 2600));
    const mk = (a, x, y, w, rot, extra = {}) => ({ id: a.id + x, type: 'photo', x, y, rot, w, h: (w * a.h) / a.w, mask: 'rect', asset: a.id, iw: a.w, ih: a.h, cx: 0, cy: 0, cz: 1, ...extra });
    const doc = (ratio) => ({
      ratio, frames: 4, bg: '#dce7ec', grids: [], layers: [
        mk(pano, 2160, 500, 4000, 0),
        mk(big, 1111, 620, 903, 0.21),
        mk(big, 2160, 700, 700, -0.1, { h: 700, mask: 'circle', cz: 1.4 }),
        { id: 't', type: 'text', text: 'Příliš žluťoučký kůň', font: 'plakat', size: 333, color: '#0f3b45', align: 'center', wrap: null, rot: 0.03, x: 2100, y: 850 },
        { id: 's', type: 'shape', kind: 'ellipse', w: 500, h: 500, color: '#e5412b', rot: 0, x: 3240, y: 300 },
      ],
    });
    const out = { big, pano, seams: {}, sizes: {} };
    for (const key of ['4:5 fotky', '1:1 fotky', '4:5', '1:1']) {
      const ratio = key.slice(0, 3), H = ratio === '4:5' ? 1350 : 1080, d = doc(ratio);
      if (key !== ratio) d.layers = d.layers.filter((l) => l.type === 'photo' && l.mask === 'rect' && !l.rot);
      const [wide, wctx] = makeCanvas(4320, H);
      const L = new FullLoader();
      const pics = { [big.id]: await L.get(big.id), [pano.id]: await L.get(pano.id) };
      drawSlice(wctx, d, (l) => pics[l.asset], 0, 4320, 1);
      let max = 0, off = 0, total = 0;
      const [c, ctx] = makeCanvas(1080, H);
      for (let i = 0; i < 4; i++) {
        await renderFrame(d, i, ctx, L);
        const a = ctx.getImageData(0, 0, 1080, H).data, b = wctx.getImageData(i * 1080, 0, 1080, H).data;
        for (let p = 0; p < a.length; p++) {
          const e = Math.abs(a[p] - b[p]);
          total++;
          if (e > max) max = e;
          if (e > 5) off++;
        }
      }
      out.seams[key] = { max, share: off / total };
      if (key !== ratio) continue;
      const files = await renderFrames(d, 'Léto u řeky!', 1080, () => {}, new AbortController().signal);
      out.sizes[ratio] = await Promise.all(files.map(async (f) => {
        const bm = await createImageBitmap(f);
        const head = new Uint8Array(await f.arrayBuffer());
        return { n: f.name, t: f.type, w: bm.width, h: bm.height, jpeg: head[0] === 0xff && head[1] === 0xd8, kb: Math.round(f.size / 1024) };
      }));
    }
    return out;
  });
  // upravená, natočená a zrcadlená fotka přes hranu + shoda exportu s editorem
  const t = await page.evaluate(async () => {
    const { importPhoto, FullLoader, makeCanvas, layerPic } = await import('/src/assets.ts');
    const { renderFrame } = await import('/src/export.ts');
    const { drawSlice } = await import('/src/render.ts');
    const { clampCrop, emptyDoc, newPhoto } = await import('/src/model.ts');
    const c = document.createElement('canvas');
    c.width = 1600; c.height = 1200;
    const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 1600, 1200);
    ['#e5412b', '#f0b429', '#0f3b45', '#8cc7bd'].forEach((s, i) => g.addColorStop(i / 3, s));
    x.fillStyle = g; x.fillRect(0, 0, 1600, 1200);
    const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95));
    const a = await importPhoto(new File([b], 'x.jpg', { type: '' }));
    const base = clampCrop({ ...newPhoto(a.id, a.w, a.h), x: 1080, y: 700, w: 1500, h: 1000, rot: 0.1, ct: 0.3, fx: true, cz: 1.2, flt: { id: '35mm', k: 0.7 }, adj: { bri: 0.2, con: 0.3, sat: 0.3, vig: 0.6, scr: 0.8, dust: 0.6, leak: 0.7, gr: 0.5 } });
    const d = { ...emptyDoc('3:4', 2), layers: [base] }, L = new FullLoader();
    const [f0, x0] = makeCanvas(1080, 1440), [f1, x1] = makeCanvas(1080, 1440), [w, wx] = makeCanvas(2160, 1440);
    await renderFrame(d, 0, x0, L);
    await renderFrame(d, 1, x1, L);
    drawSlice(wx, d, layerPic, 0, 2160, 1);
    const L0 = x0.getImageData(1079, 300, 1, 700).data, R0 = x1.getImageData(0, 300, 1, 700).data;
    // zrno a škrábance se mezi sousedními sloupci liší vždycky, proto se hrana porovnává s jedním širokým plátnem
    const L1 = wx.getImageData(1079, 300, 1, 700).data, R1 = wx.getImageData(1080, 300, 1, 700).data;
    let jump = 0, diff = 0, n = 0;
    for (let i = 0; i < L0.length; i++) jump += (Math.abs(L0[i] - L1[i]) + Math.abs(R0[i] - R1[i])) / 2 / L0.length;
    for (const [cx, off] of [[x0, 0], [x1, 1080]]) {
      const p = cx.getImageData(200, 400, 600, 600).data, q = wx.getImageData(off + 200, 400, 600, 600).data;
      for (let i = 0; i < p.length; i++) { diff += Math.abs(p[i] - q[i]); n++; }
    }
    // rozmazané pozadí: editor kreslí z náhledu, export z plného rozlišení
    const soft = { ...emptyDoc('3:4', 1), layers: [clampCrop({ ...newPhoto(a.id, a.w, a.h), x: 540, y: 720, w: 1080, h: 1440, adj: { blur: 0.7 } })] };
    await renderFrame(soft, 0, x0, L);
    drawSlice(x1, soft, layerPic, 0, 1080, 1);
    const p = x0.getImageData(0, 0, 1080, 1440).data, q = x1.getImageData(0, 0, 1080, 1440).data;
    let blur = 0;
    for (let i = 0; i < p.length; i++) blur += Math.abs(p[i] - q[i]);
    return { jump, mean: diff / n, blur: blur / p.length };
  });
  check('filtr, zrno a škrábance přes hranu navazují', t.jump < 2, `průměrná odchylka na hraně ${t.jump.toFixed(2)} z 255`);
  check('rozmazání je v exportu stejné jako v editoru', t.blur < 1.2, `průměrná odchylka ${t.blur.toFixed(2)} z 255`);
  check('export vypadá stejně jako editor', t.mean < 1.5, `průměrná odchylka ${t.mean.toFixed(2)} z 255`);
  check('fotka 48 Mpx se zmenší pod limit iOS', r.big.w * r.big.h <= 12.6e6 && Math.abs(r.big.w / r.big.h - 4 / 3) < 0.01, `${r.big.w}×${r.big.h}`);
  check('panorama si nechá šířku', r.pano.w > 7000, `${r.pano.w}×${r.pano.h}`);
  for (const ratio of ['4:5', '1:1']) {
    // vnitřek fotek je totožný; u okrajů mimo celé pixely, písma a masek smí
    // lišit jen vyhlazení několika krajních bodů
    const p = r.seams[`${ratio} fotky`], s = r.seams[ratio];
    check(`${ratio}: fotky přes hranu navazují`, p.max <= 16 && p.share < 1e-5, JSON.stringify(p));
    check(`${ratio}: text a tvary přes hranu navazují`, s.share < 2e-4 && s.max < 80, JSON.stringify(s));
    const H = ratio === '4:5' ? 1350 : 1080;
    check(`${ratio}: JPG 1080×${H}`, r.sizes[ratio].length === 4 && r.sizes[ratio].every((f) => f.w === 1080 && f.h === H && f.jpeg && f.t === 'image/jpeg'), r.sizes[ratio].map((f) => `${f.n} ${f.kb} kB`).join(', '));
  }

  // šablony: slíbený počet snímků a fotek, žádná fotka neleží mimo carousel
  const wrong = await page.evaluate(async () => {
    const { TEMPLATES, fromTemplate } = await import('/src/templates.ts'), out = [];
    for (const t of TEMPLATES) {
      const d = await fromTemplate(t), p = d.layers.filter((l) => l.type === 'photo');
      if (d.frames !== t.frames || p.length !== t.photos || p.some((l) => l.x - l.w / 2 < -2 || l.x + l.w / 2 > d.frames * 1080 + 2)) out.push(`${t.name}: ${d.frames} snímků, ${p.length} fotek`);
    }
    return out;
  });
  check('šablony mají tolik snímků a fotek, kolik slibují', !wrong.length, wrong.join('; '));

  // hotový obrázek vrstvy musí vypadat stejně jako přímé kreslení, jinak by fotka při posunu blikla
  const baked = await page.evaluate(async () => {
    const { Baker } = await import('/src/bake.ts'), { drawLayer } = await import('/src/render.ts'), { FRAMES } = await import('/src/frames.ts');
    const pic = document.createElement('canvas'); pic.width = 600; pic.height = 450;
    const q = pic.getContext('2d'), g = q.createLinearGradient(0, 0, 600, 450);
    g.addColorStop(0, '#d8b48a'); g.addColorStop(0.5, '#6f7f8c'); g.addColorStop(1, '#2a2320'); q.fillStyle = g; q.fillRect(0, 0, 600, 450);
    const base = { type: 'photo', x: 540, y: 500, w: 820, h: 640, rot: 0, mask: 'rect', asset: 'zkouska', iw: 600, ih: 450, cx: 0, cy: 0, cz: 1 }, k = 0.62;
    const kinds = [...FRAMES.map((f) => [f.id, { frm: { id: f.id, k: 1 } }]), ['zrno', { adj: { gr: 0.6 } }], ['vše', { adj: { gr: 0.4, vig: 0.4, dust: 0.4, scr: 0.3, leak: 0.4 }, frm: { id: 'policko', k: 1 } }], ['stín', { sh: 0.7 }], ['rohy a linka', { r: 60, bw: 20, bc: '#ffffff', adj: { vig: 0.5 } }], ['kruh', { mask: 'circle', adj: { gr: 0.5 } }], ['otočená', { rot: 0.3, frm: { id: 'bily', k: 1 } }], ['s datem', { date: '2025-06-14T10:00', adj: { gr: 0.3 } }]];
    const shot = (draw) => { const c = document.createElement('canvas'); c.width = 700; c.height = 640; const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 700, 640); x.setTransform(k, 0, 0, k, 0, 0); x.imageSmoothingQuality = 'medium'; draw(x); return x.getImageData(0, 0, 700, 640).data; };
    let worst = ['', 0], used = 0, same = true;
    for (const [name, extra] of kinds) {
      const l = { ...base, id: `v-${name}`, ...extra }, b = new Baker(50e6, () => pic);
      const a = shot((x) => drawLayer(x, l, pic)), c = shot((x) => { if (b.draw(x, l)) used++; });
      let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - c[i]);
      if (sum / a.length > worst[1]) worst = [name, sum / a.length];
      // posunutá vrstva jede z hotového, změněná se kreslí přímo
      same &&= b.draw(document.createElement('canvas').getContext('2d'), { ...l, x: 1 }) && !b.draw(document.createElement('canvas').getContext('2d'), { ...l, w: 700 });
      b.clear();
    }
    return { worst, all: used === kinds.length, same };
  });
  check('hotový obrázek vypadá stejně jako přímé kreslení', baked.all && baked.same && baked.worst[1] < 1.2, `nejvíc se liší ${baked.worst[0]}: ${baked.worst[1].toFixed(2)} z 255`);

  // perforací musí být vidět pozadí, a to i když má fotka stín
  const seen = await page.evaluate(async () => {
    const { drawLayer } = await import('/src/render.ts'), pic = document.createElement('canvas'); pic.width = 600; pic.height = 450;
    const at = (id, w, h, x, y, extra = {}) => {
      const c = document.createElement('canvas'); c.width = c.height = 1000; const q = c.getContext('2d', { willReadFrequently: true }); q.fillStyle = '#ff0000'; q.fillRect(0, 0, 1000, 1000);
      drawLayer(q, { id: 'dira', type: 'photo', x: 500, y: 500, w, h, rot: 0, mask: 'rect', asset: 'a', iw: 600, ih: 450, cx: 0, cy: 0, cz: 1, frm: { id, k: 1, n: 5 }, ...extra }, pic);
      const d = q.getImageData(x, y, 1, 1).data; return d[0];
    };
    // střed prvního otvoru vlevo u kraje: x = 0,084 šířky, y = půl rozteče
    const n = Math.round(900 / (0.132 * 600)), y = Math.round(50 + 900 / n / 2), x = Math.round(200 + 0.084 * 600);
    return [at('perforace', 600, 900, x, y), at('perforace', 900, 600, 950 - (y - 50), x), at('perforace', 600, 900, x, y, { sh: 0.8 }), at('zlata', 600, 900, x, 60 + 20), at('svitek', 600, 900, 795, 500), at('svitek', 600, 900, 795, 500, { sh: 0.8 })];
  });
  check('perforací a zářezy je vidět pozadí, i se stínem', seen[0] === 255 && seen[1] === 255 && seen[2] > 60 && seen[2] < 255 && seen[3] < 40 && seen[4] === 255 && seen[5] > 60, seen.join());

  // velká záloha se dělí na části, každá drží celé projekty a společná fotka se počítá jednou
  const parts = await page.evaluate(async () => {
    const { planBackup } = await import('/src/backup.ts'), { putAsset } = await import('/src/store.ts');
    const bytes = (n) => new ArrayBuffer(n);
    for (const id of ['x1', 'x2', 'x3']) await putAsset({ id, w: 1, h: 1, created: 0, type: 'image/jpeg', full: bytes(900), prevType: 'image/jpeg', prev: bytes(100) });
    const p = (id, ...assets) => ({ id, name: id, created: 0, updated: 0, doc: { ratio: '3:4', frames: 1, bg: '#fff', grids: [], layers: assets.map((asset) => ({ type: 'photo', asset })) } });
    const cut = async (limit) => (await planBackup([p('a', 'x1'), p('b', 'x1', 'x2'), p('c', 'x3'), p('d', 'x1', 'x2', 'x3')], limit)).sets.map((s) => s.map((q) => q.id).join('')).join('|');
    return [await cut(1e6), await cut(2000), await cut(500)].join(' ');
  });
  check('záloha se dělí po celých projektech', parts === 'abcd ab|c|d a|b|c|d', parts);
}
