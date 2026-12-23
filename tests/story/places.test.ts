/** The location scout, sent into the real city. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/contracts/world';
import { newGroundSample, newSphereContact } from '../../src/contracts/world';
import { Places } from '../../src/story/places';
import { buildHeadlessCity } from '../../src/modes/bot/world';
import { DEFAULT_PLANET_SEED } from '../../src/world/planet/config';

const len = (p: Vec3) => Math.hypot(p.x, p.y, p.z);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

let places: Places;
beforeAll(() => {
  const city = buildHeadlessCity(DEFAULT_PLANET_SEED);
  places = new Places(city.layout, city.query);
}, 60_000);

describe('places', () => {
  it('finds a straight high street near the centre, with kerbs facing each other', () => {
    const s = places.stretch([0, 0], 150, { minWidth: 6 });
    expect(s.length).toBeGreaterThan(140);
    const [a, b] = [s.points[0], s.points[s.points.length - 1]];
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.97 * s.length);
    const l = places.kerb(s, 60, 'left');
    const r = places.kerb(s, 60, 'right');
    expect(dot(l.ahead, r.ahead)).toBeLessThan(-0.95);
    expect(Math.hypot(l.x - r.x, l.z - r.z)).toBeCloseTo(s.width + 2.2, 0);
    // They look at each other across the street, and nobody stands inside a house.
    expect(dot(l.ahead, { x: r.point.x - l.point.x, y: r.point.y - l.point.y, z: r.point.z - l.point.z })).toBeGreaterThan(0);
    for (let k = 10; k < 140; k += 10) for (const side of ['left', 'right'] as const) {
      const p = places.kerb(s, k, side);
      expect(places.blocked(p.x, p.z), `kerb ${k} ${side}`).toBe(false);
    }
  });

  it('spots are on the ground', () => {
    const g = newGroundSample();
    for (const [x, z] of [[0, 30], [120, -80], [-200, 140]] as const) {
      const s = places.spot(x, z);
      expect(len(s.point)).toBeCloseTo(places.query.groundAt(s.point, g).radius, 5);
      expect(Math.abs(dot(s.ahead, s.point)) / len(s.point)).toBeLessThan(1e-6);
    }
  });

  it('finds roofs by height, and their edge towards the street', () => {
    expect(places.roofs.length).toBeGreaterThan(80);
    const s = places.stretch([0, 0], 150, { minWidth: 6 });
    const mid = places.on(s, 75);
    const roof = places.roof([mid.x, mid.z], { min: 12, max: 60, within: 220 })!;
    expect(roof).toBeTruthy();
    const e = places.edge(roof, mid.x, mid.z);
    expect(Math.abs(e.height - roof.height)).toBeLessThan(0.6);
    expect(Math.hypot(e.x - mid.x, e.z - mid.z)).toBeLessThan(Math.hypot(roof.x - mid.x, roof.z - mid.z));
  });

  it('knows the Needle, the crane, the square, the meadow and the sea', () => {
    const needle = places.landmark('needle')!;
    // Its very tip, not the roof under it.
    expect(needle.height).toBeGreaterThan(170);
    expect(places.query.collideSphere(needle.top, 0.2, [newSphereContact()])).toBe(1);
    expect(places.landmark('crane')).toBeTruthy();
    const sq = places.square();
    expect(sq.room).toBeGreaterThan(8);
    const m = places.meadow([1, 0.2]);
    const g = newGroundSample();
    expect(places.query.groundAt(m.point, g).water).toBe(false);
    const w = places.water([300, 100]);
    if (w) expect(places.query.groundAt(w.point, g).water).toBe(true);
    console.log(JSON.stringify({ needle: needle.height, crane: places.landmark('crane')?.height, square: sq, meadow: [m.x, m.z], water: w && [w.x, w.z], roofs: places.roofs.length }));
  });
});
