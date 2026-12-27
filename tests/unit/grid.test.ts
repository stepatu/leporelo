import { lookOf, plainLook, sameLook, wear } from '../../src/look';
import { takenAt } from '../../src/exif';
import { edgeId, edgeOf } from '../../src/edges';
import { DATE_STYLES, dateText, edgeAround, FRAMES, paneOf } from '../../src/frames';
import { describe, expect, it } from 'vitest';
import { applyLook, cleanAdjust, curves, drawnLook, FILTERS, needsPixels, upgradeLook } from '../../src/adjust';
import { blurPixels, workSize } from '../../src/develop';
import { drawChrome, outside, safeBox } from '../../src/chrome';
import { outSize, timeline } from '../../src/export';
import { FONTS } from '../../src/fonts';
import {
  autoTree, catalog, dropLeaf, framePhotos, gridAt, layoutFrame, leaves, MAX_CELLS, measure, moveDivider, parse, release, sameLayout, setGrid, shape, swapCells,
} from '../../src/grid';
import { clampCrop, coverScale, emptyDoc, newPhoto, type Doc, type PhotoLayer } from '../../src/model';
import { deleteFrame, duplicateFrame, groups, insertFrame, moveFrame, removeLayer, setRatio, spread, fontsOf, normalize } from '../../src/ops';

const L = (id: string) => newPhoto(id, 3000, 2000), P = (id: string) => newPhoto(id, 2000, 3000);
const names = (d: Doc, f: number) => framePhotos(d, f).map((p) => p.asset).join('');
const boxes = (d: Doc) => d.layers.filter((l): l is PhotoLayer => l.type === 'photo' && !!l.grid);
/** Pole mřížky bez mezer musí beze zbytku pokrýt snímek. */
const area = (d: Doc, f: number) => boxes(d).filter((l) => Math.floor(l.x / 1080) === f).reduce((s, l) => s + l.w * l.h, 0);

describe('nabídka rozvržení', () => {
  it('každé má správný počet polí, pokryje snímek a neopakuje se', () => {
    for (const aspect of [0.75, 1.33]) for (let n = 1; n <= MAX_CELLS; n++) {
      const list = catalog(n, aspect);
      const trees = list.map(parse);
      trees.forEach((t, i) => trees.slice(i + 1).forEach((u, j) => expect(sameLayout(t, u), `${list[i]} = ${list[i + 1 + j]}`).toBe(false)));
      for (const src of list) {
        const t = parse(src), { rects } = measure({ tree: t, gap: 0, margin: 0 }, 1080, 1440);
        expect(leaves(t), src).toHaveLength(n);
        let sum = 0;
        for (const b of rects.values()) {
          sum += (b.r - b.l) * (b.b - b.t);
          expect([b.l, b.r, b.t, b.b].every(Number.isInteger)).toBe(true);
          expect(Math.min(b.r - b.l, b.b - b.t), src).toBeGreaterThan(150);
        }
        expect(sum, src).toBe(1080 * 1440);
      }
    }
  });
  it('obsahuje pruhy, sloupce i mřížku 4 × 4', () => {
    for (const [n, src] of [[4, 'c(1,1,1,1)'], [5, 'r(1,1,1,1,1)'], [5, 'c(1,1,1,1,1)'], [8, 'r(c(1,1,1,1),c(1,1,1,1))'], [9, 'r(c(1,1,1),c(1,1,1),c(1,1,1))'],
      [16, 'r(c(1,1,1,1),c(1,1,1,1),c(1,1,1,1),c(1,1,1,1))']] as const) expect(catalog(n, 0.75)).toContain(src);
  });
  it('mezery a okraj', () => {
    const { rects, dividers } = measure({ tree: parse('r(1,c(1,1))'), gap: 20, margin: 40 }, 1080, 1440);
    const [a, b, c] = [...rects.values()];
    expect([a.l, a.t, a.r]).toEqual([40, 40, 1040]);
    expect(b.t - a.b).toBe(20);
    expect(c.l - b.r).toBe(20);
    expect(dividers.map((d) => d.d)).toEqual(['r', 'c']);
  });
});

describe('automatické rozvržení', () => {
  const o = { W: 1080, H: 1920, gap: 0, margin: 0 };
  it('dvě naležato a dvě nastojato: naležato přes celou šířku, nastojato vedle sebe', () => {
    const { tree } = autoTree([1.5, 1.5, 0.75, 0.75], o);
    const { rects } = measure({ tree, gap: 0, margin: 0 }, 1080, 1920);
    const w = (i: number) => { const b = rects.get(String(i))!; return b.r - b.l; };
    expect([w(0), w(1)]).toEqual([1080, 1080]);
    expect(w(2) + w(3)).toBe(1080);
  });
  it('použije každou fotku právě jednou, až do šestnácti', () => {
    for (let n = 1; n <= MAX_CELLS; n++) for (let pick = 0; pick < 6; pick++) {
      const r = Array.from({ length: n }, (_, i) => (i % 3 ? 1.5 : 0.67));
      expect(leaves(autoTree(r, { ...o, pick }).tree).sort()).toEqual(r.map((_, i) => String(i)).sort());
    }
  });
  it('sousední snímky nedostanou stejné rozvržení', () => {
    const d = spread({ ...emptyDoc('3:4', 1) }, Array.from({ length: 12 }, (_, i) => L(String.fromCharCode(97 + i))), 4, 0);
    expect(d.frames).toBe(3);
    expect(shape(gridAt(d, 0)!.tree)).not.toBe(shape(gridAt(d, 1)!.tree));
    expect([0, 1, 2].map((f) => framePhotos(d, f).length)).toEqual([4, 4, 4]);
    for (const f of [0, 1, 2]) expect(area(d, f)).toBe(1080 * 1440);
  });
  it('rozdělení do skupin je rovnoměrné', () => {
    expect(groups(10, 4)).toEqual([4, 3, 3]);
    expect(groups(3, 9)).toEqual([3]);
  });
});

describe('práce s mřížkou', () => {
  const base = () => layoutFrame(emptyDoc('3:4', 2), 0, [L('a'), L('b'), P('c'), P('d')], 'r(1,1,c(1,1))');
  it('naležato přijde do širokých polí, ostatní drží pořadí', () => { expect(names(base(), 0)).toBe('abcd'); });
  it('víc polí než fotek nechá prázdná, míň polí přebytek vyřadí', () => {
    const d = layoutFrame(base(), 0, framePhotos(base(), 0), 'r(1,c(1,1),c(1,1),c(1,1))');
    expect(boxes(d).filter((l) => !l.asset)).toHaveLength(3);
    const e = layoutFrame(base(), 0, framePhotos(base(), 0), 'r(1,1)');
    expect(boxes(e)).toHaveLength(2);
    expect(e.grids).toHaveLength(1);
  });
  it('po smazání fotky si místo rozdělí sousedé', () => {
    const d = base(), e = removeLayer(d, framePhotos(d, 0)[2].id);
    expect(names(e, 0)).toBe('abd');
    expect(area(e, 0)).toBe(1080 * 1440);
    expect(dropLeaf(parse('r(1,c(1,1))'), '2')).toEqual({ d: 'r', w: [1, 1], k: [{ l: '0' }, { l: '1' }] });
  });
  it('tah za čáru mění jen sousedy a přichytí se na půlku', () => {
    const d = base(), g = gridAt(d, 0)!, div = measure(g, 1080, 1440).dividers.find((x) => x.d === 'c')!;
    const e = setGrid(d, moveDivider(g, div, 120, 1080, 1440).grid), [a, , c, x] = framePhotos(e, 0);
    expect([a.w, c.w, x.w]).toEqual([1080, 660, 420]);
    expect(moveDivider(g, div, 3, 1080, 1440, 8).even).toBe(true);
    const far = setGrid(d, moveDivider(g, div, 9999, 1080, 1440).grid);
    expect(framePhotos(far, 0)[3].w).toBeGreaterThanOrEqual(110);
  });
  it('prohození, uvolnění a návrat', () => {
    const d = base(), [a, , c] = framePhotos(d, 0), s = swapCells(d, a.id, c.id);
    expect(names(s, 0)).toBe('cbad');
    const r = release(d, a.id), l = r.layers.find((x) => x.id === a.id) as PhotoLayer;
    expect(l.grid).toBeUndefined();
    expect(leaves(gridAt(r, 0)!.tree)).toHaveLength(3);
    expect(area(r, 0)).toBeGreaterThan(1080 * 1440 - 5);
  });
  it('pozná vybrané rozvržení i po přepočtu', () => {
    expect(sameLayout(gridAt(base(), 0)!.tree, parse('r(1,1,c(1,1))'))).toBe(true);
    expect(sameLayout(parse('r(1,1)'), parse('r(2,1)'))).toBe(false);
  });
  it('změna formátu mřížku přepočítá', () => { expect(area(setRatio(base(), '9:16'), 0)).toBe(1080 * 1920); });
});

describe('přehazování snímků', () => {
  const three = () => ['a', 'b', 'c'].reduce((d, id, f) => layoutFrame(d, f, [L(id), P(id.toUpperCase())]), emptyDoc('3:4', 3));
  const order = (d: Doc) => Array.from({ length: d.frames }, (_, f) => names(d, f).slice(0, 1).toLowerCase() || '-').join('');
  it('přidat, přesunout, duplikovat, smazat', () => {
    const d = three();
    expect(order(d)).toBe('abc');
    expect(order(insertFrame(d, 1))).toBe('a-bc');
    expect(order(insertFrame(d, 3))).toBe('abc-');
    expect(order(moveFrame(d, 0, 2))).toBe('bca');
    expect(order(moveFrame(d, 2, 0))).toBe('cab');
    expect(order(duplicateFrame(d, 1))).toBe('abbc');
    expect(order(deleteFrame(d, 0))).toBe('bc');
    for (const e of [moveFrame(d, 0, 2), duplicateFrame(d, 1), deleteFrame(d, 0)]) for (let f = 0; f < e.frames; f++) expect(area(e, f)).toBe(1080 * 1440);
  });
  it('kopie snímku je na originálu nezávislá', () => {
    const d = duplicateFrame(three(), 0), id = framePhotos(d, 1)[0].id, e = removeLayer(d, id);
    expect(framePhotos(e, 0)).toHaveLength(2);
    expect(framePhotos(e, 1)).toHaveLength(1);
    expect(new Set(d.layers.map((l) => l.id)).size).toBe(d.layers.length);
  });
  it('volné vrstvy se stěhují se snímkem, panorama přežije smazání', () => {
    const wide: PhotoLayer = { ...L('w'), x: 1620, y: 720, w: 3240, h: 1440 }, text = { ...L('t'), x: 540, y: 100, w: 300, h: 200 };
    const d = { ...three(), layers: [...three().layers, wide, text] };
    expect(moveFrame({ ...d, grids: [] }, 0, 2).layers.find((l) => l.id === text.id)!.x).toBe(540 + 2160);
    expect(deleteFrame(d, 1).layers.some((l) => l.id === wide.id)).toBe(true);
  });
});

describe('úpravy fotek', () => {
  const run = (r: number, g: number, b: number, l: object) => { const s = Uint8ClampedArray.from([r, g, b, 255]), o = new Uint8ClampedArray(4); applyLook(s, o, l); return [...o]; };
  const px = (r: number, g: number, b: number, adj: object) => run(r, g, b, { adj });
  it('nula nic nemění a prázdné úpravy se neukládají', () => {
    expect(px(12, 130, 240, {})).toEqual([12, 130, 240, 255]);
    expect(cleanAdjust({ bri: 0, sat: 0.001 })).toBeUndefined();
  });
  it('každý směr dělá, co má', () => {
    expect(px(100, 100, 100, { bri: 0.5 })[0]).toBeGreaterThan(110);
    expect(px(60, 60, 60, { con: 0.5 })[0]).toBeLessThan(60);
    expect(px(200, 200, 200, { con: 0.5 })[0]).toBeGreaterThan(200);
    const bw = px(200, 80, 40, { sat: -1 });
    expect(bw[0]).toBe(bw[1]);
    const warm = px(128, 128, 128, { tmp: 0.5 });
    expect(warm[0]).toBeGreaterThan(warm[2]);
    expect(px(40, 40, 40, { lo: 0.6 })[0]).toBeGreaterThan(48);
    expect(px(220, 220, 220, { hi: -0.6 })[0]).toBeLessThan(215);
  });
  it('intenzita filtru jde plynule od originálu po plný účinek', () => {
    for (const f of FILTERS.slice(1)) {
      const at = (k: number) => run(180, 90, 60, { flt: { id: f.id, k } })[0];
      expect(at(0), f.name).toBe(180);
      expect(Math.abs(at(0.5) - (180 + at(1)) / 2), f.name).toBeLessThanOrEqual(1);
    }
  });
  it('kreslené efekty filtru se mění s intenzitou a sčítají s ručními', () => {
    const half = drawnLook({ flt: { id: 'archiv', k: 0.5 }, adj: { gr: 0.2 } })!;
    expect(half.scr).toBeCloseTo(0.31);
    expect(half.gr).toBeCloseTo(0.525);
    expect(drawnLook({ adj: { bri: 1 } })).toBeUndefined();
    expect(needsPixels({ adj: { gr: 1, scr: 1, dust: 1, leak: 1, vig: 1, blur: 1 } })).toBe(false);
  });
  it('křivky všech filtrů rostou, takže nevznikají zlomy', () => {
    for (const f of FILTERS) for (const c of curves(f.look, f.tone)) for (let i = 1; i < 256; i++) expect(c[i], f.name).toBeGreaterThanOrEqual(c[i - 1]);
  });
  it('filtry bez opakování; Mlha a Sál jsou pryč, staré projekty se převedou', () => {
    expect(new Set(FILTERS.map((f) => f.id)).size).toBe(FILTERS.length);
    expect(FILTERS.some((f) => /Mlha|Sál/.test(f.name))).toBe(false);
    const old = upgradeLook({ ...L('a'), adj: { fade: 0.6, con: 0.14, sat: -0.2, tmp: 0.14, hi: -0.15 } });
    expect([old.flt, old.adj]).toEqual([{ id: '35mm', k: 1 }, undefined]);
    expect(upgradeLook({ ...L('a'), adj: { bri: 0.3 } }).flt).toBeUndefined();
  });
});

describe('rozmazání a rozlišení', () => {
  it('zachová průměrný jas, vyhladí hranu a neztmaví okraje', () => {
    const w = 60, h = 40, d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(x < 30 ? [200, 200, 200, 255] : [40, 40, 40, 255], (y * w + x) * 4);
    blurPixels(d, w, h, 4);
    const at = (x: number) => d[(20 * w + x) * 4];
    expect(at(0)).toBeGreaterThan(196);
    expect(at(59)).toBeLessThan(44);
    expect(Math.abs(at(29) + at(30) - 240)).toBeLessThan(6);
    for (let x = 1; x < w; x++) expect(at(x)).toBeLessThanOrEqual(at(x - 1));
    expect(d[3]).toBe(255);
  });
  it('pracovní velikost nezávisí na rozlišení zdroje, proto editor odpovídá exportu', () => {
    for (const b of [0.3, 0.6, 1]) expect(workSize(4000, 3000, b).w).toBe(workSize(1414, 1060, b).w);
    expect(workSize(4000, 3000, 1).w).toBeLessThan(workSize(4000, 3000, 0.3).w);
  });
  it('rozlišení exportu: sudé rozměry pro všechny formáty', () => {
    for (const ratio of ['3:4', '9:16', '4:5', '1:1', '4:3', '16:9', '5:4'] as const) for (const w of [720, 1080, 2160]) {
      const o = outSize(emptyDoc(ratio, 1), w);
      expect(o.w).toBe(w);
      expect(o.h % 2).toBe(0);
    }
    expect(outSize(emptyDoc('3:4', 1), 2160)).toMatchObject({ w: 2160, h: 2880, k: 2 });
  });
});

describe('Reel', () => {
  it('snímky na sebe navazují a překrývají se jen o přechod', () => {
    const t = timeline([3, 8, 3], 'svenk');
    expect(t.starts[1]).toBeCloseTo(3 - t.over);
    expect(t.total).toBeCloseTo(14 - 2 * t.over);
    expect(timeline([3, 8, 3], 'strih')).toMatchObject({ starts: [0, 3, 11], total: 14, over: 0 });
    expect(timeline([2], 'prolnuti').total).toBe(2);
  });
  it('hlídá text pod ovládáním Instagramu', () => {
    const s = safeBox('reel');
    expect([Math.round(s.t), Math.round(s.b)]).toEqual([269, 1248]);
    expect(outside({ l: 100, r: 900, t: 400, b: 600 }, 'reel')).toBe(false);
    expect(outside({ l: 100, r: 900, t: 100, b: 200 }, 'story')).toBe(true);
    expect(outside({ l: 100, r: 900, t: 1400, b: 1500 }, 'reel')).toBe(true);
    expect(outside({ l: 100, r: 900, t: 1400, b: 1500 }, 'story')).toBe(false);
    expect(typeof drawChrome).toBe('function');
  });
});

it('písma mají jedinečná id a každá skupina něco nabízí', () => {
  expect(new Set(FONTS.map((f) => f.id)).size).toBe(FONTS.length);
  expect(['svatebni', 'tucna', 'psana', 'klasicka', 'stroj'].map((g) => FONTS.filter((f) => f.group === g).length)).toEqual([9, 7, 4, 3, 3]);
});

describe('rámečky k fotkám', () => {
  it('fotka vždy vyplní celé okno rámečku, i otočená a posunutá na doraz', () => {
    for (const f of FRAMES) for (const [w, h] of [[900, 600], [500, 900]]) for (const ct of [0, 0.2, Math.PI / 2]) for (const [cx, cy] of [[3, 3], [-3, 2]]) {
      const l = clampCrop({ ...newPhoto('a', 1600, 1200), w, h, ct, cx, cy, cz: 1.15, frm: { id: f.id, k: 1 } }), p = paneOf(l), k = coverScale(l) * l.cz;
      expect(p.w).toBeGreaterThan(w * 0.3);
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        // roh okna v osách fotky musí ležet uvnitř fotky
        const x = (sx * p.w) / 2 - l.cx * p.w, y = (sy * p.h) / 2 - l.cy * p.h, u = x * Math.cos(ct) + y * Math.sin(ct), v = -x * Math.sin(ct) + y * Math.cos(ct);
        expect(Math.abs(u)).toBeLessThanOrEqual((1600 * k) / 2 + 0.01);
        expect(Math.abs(v)).toBeLessThanOrEqual((1200 * k) / 2 + 0.01);
      }
    }
  });
  it('okraj ze Stylu jde kolem rámečku, fotka se o něj zmenší', () => {
    const l = { w: 900, h: 600, frm: { id: 'tenky', k: 1 } }, a = paneOf(l), b = paneOf({ ...l, bw: 50 });
    expect(a.w - b.w).toBeGreaterThan(95);
    expect(a.h - b.h).toBeGreaterThan(90);
    expect(edgeAround({ ...l, bw: 50 })).toBe(50);
    expect(edgeAround({ w: 900, h: 600, bw: 50 })).toBe(0);
  });
  it('datum má dvě podoby, vždy den první', () => {
    expect(DATE_STYLES.map((s) => dateText('2026-12-27', s))).toEqual(["27 12 '26", '27 12 2026']);
    expect(dateText('2005-01-09')).toBe("09 01 '05");
  });
  it('čas vyfocení se přečte z EXIF v obou pořadích bajtů a chybějící nevadí', () => {
    for (const le of [true, false]) {
      const t = new DataView(new ArrayBuffer(80)), order = le ? 0x4949 : 0x4d4d, text = '2026:05:23 14:07:31';
      t.setUint16(0, order); t.setUint16(2, 42, le); t.setUint32(4, 8, le);
      t.setUint16(8, 1, le); t.setUint16(10, 0x8769, le); t.setUint16(12, 4, le); t.setUint32(14, 1, le); t.setUint32(18, 26, le); t.setUint32(22, 0, le);
      t.setUint16(26, 1, le); t.setUint16(28, 0x9003, le); t.setUint16(30, 2, le); t.setUint32(32, 20, le); t.setUint32(36, 44, le); t.setUint32(40, 0, le);
      [...text].forEach((c, i) => t.setUint8(44 + i, c.charCodeAt(0)));
      const file = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 88, 0x45, 0x78, 0x69, 0x66, 0, 0, ...new Uint8Array(t.buffer), ...new Array(30).fill(0)]);
      expect(takenAt(file)).toBe('2026-05-23T14:07');
      expect(takenAt(file.slice(0, 60))).toBeUndefined();
    }
    expect(takenAt(new Uint8Array(500))).toBeUndefined();
    expect(dateText('2026-05-23T14:07', 'dmr', 'after')).toBe("23 05 '26 14:07");
    expect(dateText('2026-05-23T14:07', 'dmrrrr', 'before')).toBe('14:07   23 05 2026');
    expect(dateText('2026-05-23T14:07', 'dmr', 'only')).toBe('14:07');
    expect(dateText('2026-05-23', 'dmr', 'before')).toBe("23 05 '26");
    expect(dateText('2026-05-23T14:07', 'dmr')).toBe("23 05 '26");
  });
  it('vzhled se přenese bez rozmazání, výřezu a cizího data', () => {
    const from = { ...newPhoto('a', 300, 200), flt: { id: 'chrom', k: 0.6 }, adj: { gr: 0.4, blur: 0.5 }, frm: { id: 'film120', k: 1 }, date: '2026-12-18T21:15', clock: 'only' as const, cz: 2 };
    const to = { ...newPhoto('b', 300, 200), adj: { blur: 0.2, bri: 0.3 }, cx: 0.1, cz: 1.5 };
    const look = lookOf(from), got = wear(to, look, '2026-12-19T01:02');
    expect(got).toMatchObject({ asset: 'b', cz: 1.5, flt: from.flt, frm: from.frm, adj: { gr: 0.4, blur: 0.2 }, date: '2026-12-19T01:02', clock: 'only' });
    expect(got.adj).not.toHaveProperty('bri');
    expect(wear({ ...to, date: '2026-01-01' }, look, '2026-12-19T01:02').date).toBe('2026-01-01');
    expect(wear(to, { ...look, date: undefined }).date).toBeUndefined();
    expect(sameLook(look, lookOf(got))).toBe(true);
    expect(plainLook(lookOf(to))).toBe(false);
    expect(plainLook(lookOf(newPhoto('c', 1, 1)))).toBe(true);
  });
  it('datum z dřívějška se převede z rámečku na samostatný údaj', () => {
    const d = normalize({ ...emptyDoc('3:4', 1), layers: [{ ...newPhoto('a', 100, 100), frm: { id: 'datum', k: 1, n: 261227 } }] }), l = d.layers[0] as PhotoLayer;
    expect([l.frm, l.date]).toEqual([undefined, '2026-12-27']);
    expect(fontsOf(d)).toEqual(['stroj']);
    const old = normalize({ ...emptyDoc('3:4', 1), layers: [{ ...newPhoto('a', 100, 100), date: '2026-12-27', dateAs: 'rmd' as never, clock: true as never }] }).layers[0] as PhotoLayer;
    expect(dateText(old.date!, old.dateAs)).toBe("27 12 '26");
    expect(old.clock).toBe('after');
  });
  it('bez rámečku se nic nemění', () => expect(paneOf({ w: 300, h: 200 })).toEqual({ x: 0, y: 0, w: 300, h: 200 }));
});

it('rozvržení s okrajem nechá kolem fotek místo', () => {
  for (const id of ['okraj', 'vzduch', 'popisek'] as const) {
    const d = layoutFrame(emptyDoc('4:5', 1), 0, [], 'r(1,c(1,1))', { edge: edgeOf(id, '4:5') });
    for (const l of d.layers as PhotoLayer[]) { expect(l.x - l.w / 2).toBeGreaterThanOrEqual(60); expect(l.x + l.w / 2).toBeLessThanOrEqual(1020); expect(l.y + l.h / 2).toBeLessThanOrEqual(1290); }
    expect(edgeId(d.grids[0])).toBe(id);
  }
});
