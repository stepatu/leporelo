import { expect, it } from 'vitest';
import { boundsOf, hits, pinch, rotate, snapAngle, snapMove } from '../../src/geometry';

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

it('při gestu dvěma prsty zůstane obsah přesně pod prsty', () => {
  const start = { x: 300, y: 400, rot: 0.2 };
  const a0 = { x: 250, y: 380 }, b0 = { x: 420, y: 500 }, a1 = { x: 180, y: 300 }, b1 = { x: 470, y: 610 };
  const r = pinch(start, a0, b0, a1, b1, { rotate: true });
  const follow = (p: { x: number; y: number }) => {
    const v = rotate({ x: p.x - start.x, y: p.y - start.y }, r.rot - start.rot);
    return { x: r.x + v.x * r.k, y: r.y + v.y * r.k };
  };
  near(follow(a0), a1);
  near(follow(b0), b1);
});
it('otočení přes hranici ±180° neskočí', () => {
  const s = { x: 0, y: 0, rot: 0 };
  const at = (deg: number) => ({ x: Math.cos((deg * Math.PI) / 180) * 100, y: Math.sin((deg * Math.PI) / 180) * 100 });
  const r = pinch(s, { x: 0, y: 0 }, at(170), { x: 0, y: 0 }, at(190), { rotate: true });
  expect(r.rot).toBeCloseTo((20 * Math.PI) / 180);
});
it('úhel se přichytí jen blízko násobků 90°', () => {
  expect(snapAngle(0.03)).toEqual({ rot: 0, snapped: true });
  expect(snapAngle(Math.PI / 2 - 0.02).rot).toBeCloseTo(Math.PI / 2);
  expect(snapAngle(0.2).snapped).toBe(false);
});
it('posun se přichytí k nejbližší hraně snímku', () => {
  const r = snapMove({ l: 1074, r: 1500, t: 100, b: 300 }, [0, 540, 1080, 1620], [0, 675, 1350], 10);
  expect(r.dx).toBe(6);
  expect(r.gx).toBe(1080);
  expect(r.dy).toBe(0);
  expect(r.gy).toBeNull();
});
it('ohraničení a zásah počítají s otočením', () => {
  const b = boundsOf({ x: 0, y: 0, rot: Math.PI / 2 }, 200, 100);
  expect(b.r).toBeCloseTo(50);
  expect(b.b).toBeCloseTo(100);
  expect(hits({ x: 0, y: 90 }, { x: 0, y: 0, rot: Math.PI / 2 }, 200, 100)).toBe(true);
  expect(hits({ x: 90, y: 0 }, { x: 0, y: 0, rot: Math.PI / 2 }, 200, 100)).toBe(false);
  expect(hits({ x: 20, y: 0 }, { x: 0, y: 0, rot: 0 }, 5, 5, 44)).toBe(true);
});
