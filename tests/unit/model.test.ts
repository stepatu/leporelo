import { describe, expect, it } from 'vitest';
import {
  clampCrop, duplicateLayer, emptyDoc, frameH, framesLabel, freePhoto, moveLayer, patchLayer, putPhoto, removeLayer,
  scaleLayer, setFrames, setRatio, slug, type Doc, type PhotoLayer, type TextLayer,
} from '../../src/model';
import { History } from '../../src/history';
import { fitArea, FULL_AREA } from '../../src/assets';

const doc = (): Doc => {
  const d = emptyDoc('4:5', 5);
  return { ...d, layers: [freePhoto(d, 'a', 4000, 3000, 0), freePhoto(d, 'b', 3000, 4000, 1), freePhoto(d, 'c', 1000, 1000, 2)] };
};
const ids = (d: Doc) => d.layers.map((l) => (l as PhotoLayer).asset);

describe('dokument', () => {
  it('počet snímků drží mezi 2 a 20', () => {
    expect(setFrames(doc(), 1).frames).toBe(2);
    expect(setFrames(doc(), 99).frames).toBe(20);
  });
  it('změna formátu nechá obsah svisle uprostřed a jde vrátit', () => {
    const d = doc(), sq = setRatio(d, '1:1');
    expect(frameH(sq.ratio)).toBe(1080);
    expect(sq.layers[0].y - 540).toBeCloseTo(d.layers[0].y - 675);
    expect(setRatio(sq, '4:5').layers[0].y).toBeCloseTo(d.layers[0].y);
  });
  it('pořadí vrstev', () => {
    const d = doc();
    expect(ids(moveLayer(d, d.layers[0].id, 2))).toEqual(['b', 'c', 'a']);
    expect(ids(moveLayer(d, d.layers[2].id, -5))).toEqual(['c', 'a', 'b']);
    expect(moveLayer(d, d.layers[2].id, 9)).toBe(d);
  });
  it('kopie je hned nad originálem a má vlastní id', () => {
    const d = doc(), r = duplicateLayer(d, d.layers[0].id)!;
    expect(ids(r.doc)).toEqual(['a', 'a', 'b', 'c']);
    expect(r.doc.layers[1].id).toBe(r.id);
    expect(new Set(r.doc.layers.map((l) => l.id)).size).toBe(4);
    expect(removeLayer(r.doc, r.id).layers).toHaveLength(3);
  });
  it('úprava nemění původní objekt a beze změny vrací tentýž', () => {
    const d = doc(), x = d.layers[0].x;
    expect(patchLayer(d, d.layers[0].id, (l) => ({ ...l, x: 5 })).layers[0].x).toBe(5);
    expect(d.layers[0].x).toBe(x);
    expect(patchLayer(d, 'nic', (l) => ({ ...l, x: 5 }))).toBe(d);
  });
});

describe('fotky', () => {
  it('běžná fotka se vejde do snímku, panorama přejde přes několik', () => {
    const d = emptyDoc('4:5', 5);
    const a = freePhoto(d, 'a', 4032, 3024, 0);
    expect(a.w).toBeLessThanOrEqual(1080);
    expect(a.w / a.h).toBeCloseTo(4 / 3);
    const p = freePhoto(d, 'p', 12000, 3000, 1);
    expect(p.h).toBe(1350);
    expect(p.x - p.w / 2).toBeCloseTo(1080);
    expect(p.w).toBeGreaterThan(4 * 1080);
  });
  it('výřez nikdy neodkryje prázdno', () => {
    const d = emptyDoc('4:5', 5);
    const l = putPhoto({ ...freePhoto(d, 'a', 100, 100, 0), w: 400, h: 800 }, 'b', 4000, 3000);
    const c = clampCrop({ ...l, cx: 99, cy: 99, cz: 0.2 });
    expect(c.cz).toBe(1);
    const s = Math.max(c.w / c.iw, c.h / c.ih) * c.cz;
    expect(c.cx * c.w - (c.iw * s) / 2).toBeLessThanOrEqual(-c.w / 2 + 1e-6);
    expect(c.cy).toBeCloseTo(0);
  });
  it('uložená fotka se vejde pod limit plátna v iOS i s poměrem stran', () => {
    for (const [w, h] of [[8064, 6048], [16000, 3900], [4032, 3024], [300, 200]]) {
      const f = fitArea(w, h, FULL_AREA);
      expect(f.w * f.h).toBeLessThan(16_777_216);
      expect(f.w / f.h).toBeCloseTo(w / h, 1);
    }
    expect(fitArea(4032, 3024, FULL_AREA)).toEqual({ w: 4032, h: 3024 });
  });
});

describe('zvětšování', () => {
  it('text škáluje písmo i zalomení', () => {
    const t = { type: 'text', size: 100, wrap: 900 } as TextLayer;
    expect(scaleLayer(t, 2)).toMatchObject({ size: 200, wrap: 1800 });
    expect(scaleLayer(t, 0.0001).size).toBe(10);
  });
  it('fotka nejde zmenšit do ztracena', () => {
    const l = freePhoto(emptyDoc('1:1', 3), 'a', 2000, 1000, 0);
    const s = scaleLayer(l, 0.00001);
    expect(Math.min(s.w, s.h)).toBeCloseTo(30);
    expect(s.w / s.h).toBeCloseTo(2);
  });
});

describe('historie', () => {
  it('zpět, znovu a zahození budoucnosti po nové úpravě', () => {
    const h = new History('a');
    h.commit('b'); h.commit('c');
    expect(h.undo()).toBe('b');
    expect(h.undo()).toBe('a');
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe('b');
    h.commit('d');
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe('b');
  });
  it('beze změny nevzniká krok a délka je omezená', () => {
    const h = new History(0, 3);
    expect(h.commit(0)).toBe(false);
    for (let i = 1; i <= 10; i++) h.commit(i);
    let n = 0;
    while (h.undo() !== null) n++;
    expect(n).toBe(3);
  });
});

it('české tvary a názvy souborů', () => {
  expect([1, 2, 4, 5, 20].map(framesLabel)).toEqual(['1 snímek', '2 snímky', '4 snímky', '5 snímků', '20 snímků']);
  expect(slug('Léto u řeky!')).toBe('leto-u-reky');
  expect(slug('🌊')).toBe('leporelo');
});
