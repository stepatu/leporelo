import { describe, expect, it } from 'vitest';
import {
  clampCrop, coverScale, emptyDoc, FORMATS, frameH, framesLabel, moveLayer, newPhoto, patchLayer, resizeBox, scaleLayer, slug,
  type Doc, type PhotoLayer, type TextLayer,
} from '../../src/model';
import { duplicateLayer, removeLayer, setRatio } from '../../src/ops';
import { History } from '../../src/history';
import { fitArea, FULL_AREA, sniff } from '../../src/assets';

const free = (id: string, w: number, h: number, f: number): PhotoLayer => ({ ...newPhoto(id, w, h), x: (f + 0.5) * 1080, y: 700, w: 900, h: (900 * h) / w });
const doc = (): Doc => ({ ...emptyDoc('4:5', 5), layers: [free('a', 4000, 3000, 0), free('b', 3000, 4000, 1), free('c', 1000, 1000, 2)] });
const ids = (d: Doc) => d.layers.map((l) => (l as PhotoLayer).asset);

describe('dokument', () => {
  it('formáty jsou na výšku a hlavní je 3:4', () => {
    expect(FORMATS.map((f) => [f.up, frameH(f.up)])).toEqual([['3:4', 1440], ['9:16', 1920], ['4:5', 1350], ['1:1', 1080]]);
    expect(FORMATS.every((f) => frameH(f.wide) <= 1080)).toBe(true);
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
  /** Rohy rámečku musí ležet uvnitř (i natočené) fotky. */
  const covered = (l: PhotoLayer): boolean => {
    const k = coverScale(l) * l.cz, a = l.ct ?? 0;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([x, y]) => {
      const dx = (x * l.w) / 2 - l.cx * l.w, dy = (y * l.h) / 2 - l.cy * l.h;
      const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
      return Math.abs(u) <= (l.iw * k) / 2 + 1e-6 && Math.abs(v) <= (l.ih * k) / 2 + 1e-6;
    });
  };
  it('výřez nikdy neodkryje prázdno, ani natočený a posunutý na doraz', () => {
    for (const ct of [0, 0.2, -0.6, Math.PI / 2, Math.PI]) for (const [w, h] of [[400, 800], [900, 300]]) for (const cz of [0.2, 1, 2.5]) {
      const l = clampCrop({ ...free('b', 4000, 3000, 0), w, h, ct, cz, cx: 9, cy: -9 });
      expect(l.cz).toBeGreaterThanOrEqual(1);
      expect(covered(l)).toBe(true);
    }
  });
  it('změna rámečku za stranu nechá obsah na místě', () => {
    const l = clampCrop({ ...free('b', 4000, 3000, 0), w: 800, h: 600, cz: 2 });
    const n = resizeBox(l, l.x - 50, l.y, 700, 600);
    expect(n.x + n.cx * n.w).toBeCloseTo(l.x + l.cx * l.w);
    expect(coverScale(n) * n.cz).toBeCloseTo(coverScale(l) * l.cz);
    expect(covered(n)).toBe(true);
  });
  it('typ souboru se pozná podle obsahu', () => {
    const b = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
    expect(sniff(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniff(b('\x89PNG\r\n'))).toBe('image/png');
    expect(sniff(b('\0\0\0\x18ftypheic'))).toBe('image/heic');
    expect(sniff(b('RIFF1234WEBP'))).toBe('image/webp');
    expect(sniff(b('\0\0\0\x14ftypqt  '))).toBe('video/mp4');
    expect(sniff(b('\0\0\0\x20ftypisom'))).toBe('video/mp4');
    expect(sniff(b('nic'))).toBe('');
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
    const l = free('a', 2000, 1000, 0);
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
  expect(slug('🌊')).toBe('svenk');
});
