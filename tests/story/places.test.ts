/** The location scout, sent into the real city. */
import { beforeAll, describe, expect, it } from 'vitest';
import { newGroundSample, newSphereContact, OBJECT_IDS, type WorldQuery } from '../../src/contracts/world';
import { Places } from '../../src/story/places';
import { buildHeadlessCity } from '../../src/modes/bot/world';
import { addScaled, dot, len, scale, v3 } from '../../src/sim/vec';
import { DEFAULT_PLANET_SEED } from '../../src/world/planet/config';

let places: Places;
beforeAll(() => {
  const city = buildHeadlessCity(DEFAULT_PLANET_SEED);
  places = new Places(city.layout, city.leafy);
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

  it('finds a roof and a place in the air with the Moon in view', () => {
    const s = places.stretch([0, 0], 150, { minWidth: 6 });
    const mid = places.on(s, 75);
    const up = scale(v3(), mid.point, 1 / len(mid.point));
    const moon = addScaled(v3(), scale(v3(), up, Math.sin(0.5)), mid.ahead, Math.cos(0.5));
    const roof = places.roof([mid.x, mid.z], { min: 24, max: 110, within: 220, view: moon })!;
    expect(places.sees(roof.point, moon)).toBe(true);
    const eye = places.clearView(mid.point, moon, 7);
    expect(places.sees(eye, moon, 0)).toBe(true);
    expect(len(eye) - len(mid.point)).toBeGreaterThan(6.5);
  });

  it('knows the Needle, the crane, the square, the meadow and the sea', () => {
    const needle = places.landmark('needle')!;
    // Its very tip, not the roof under it.
    expect(needle.height).toBeGreaterThan(170);
    expect(places.query.collideSphere(needle.top, 0.2, [newSphereContact()])).toBe(1);
    const crane = places.landmark('crane')!;
    // It lets its hook down where a floor of a house has room to hang: out under the jib, away from the mast.
    const jib = places.jib(crane, 12, 5)!;
    expect(len(jib.hook) - len(crane.top)).toBeLessThan(-5);
    expect(len(jib.hook) - len(crane.top)).toBeGreaterThan(-9);
    const [hx, hz] = places.chart(jib.hook);
    expect(Math.hypot(hx - crane.x, hz - crane.z)).toBeGreaterThan(12);
    expect(places.query.collideSphere(addScaled(v3(), jib.hook, scale(v3(), jib.hook, 1 / len(jib.hook)), -12), 5, [newSphereContact()])).toBe(0);
    const sq = places.square();
    expect(sq.room).toBeGreaterThan(8);
    const m = places.meadow([1, 0.2]);
    const g = newGroundSample();
    expect(places.query.groundAt(m.point, g).water).toBe(false);
    const w = places.water([300, 100]);
    if (w) expect(places.query.groundAt(w.point, g).water).toBe(true);
    console.log(JSON.stringify({ needle: needle.height, crane: places.landmark('crane')?.height, square: sq, meadow: [m.x, m.z], water: w && [w.x, w.z], roofs: places.roofs.length }));
  });

  it('does not look at the sky through a palm', () => {
    const from = places.spot(0, 0).point;
    const r = len(from);
    const up = scale(v3(), from, 1 / r);
    const aside = places.spot(0, 0).ahead;
    const dir = v3();
    addScaled(dir, scale(dir, up, Math.sin(0.6)), aside, Math.cos(0.6));
    const city = places.query;
    // Eleven metres of palm in the way, which no ray knows about.
    const palm = addScaled(v3(), scale(v3(), from, (r + 11) / r), aside, 14);
    const wooded: WorldQuery = {
      raycast: () => false,
      collideSphere: city.collideSphere.bind(city),
      groundAt: city.groundAt.bind(city),
      anchorFeaturesNear(_center, _radius, out) {
        Object.assign(out[0], { position: palm, normal: up, kind: 'tree', objectId: OBJECT_IDS.COUNTRYSIDE });
        return 1;
      },
    };
    const eye = new Places(places.layout, wooded).clearView(from, dir, 2.2);
    const to = { x: palm.x - eye.x, y: palm.y - eye.y, z: palm.z - eye.z };
    const along = dot(to, dir);
    expect(along < 0 || Math.sqrt(Math.max(0, dot(to, to) - along * along)) > 6.8).toBe(true);
    // And where nothing grows it looks from where one stands.
    const open = new Places(places.layout, { ...wooded, anchorFeaturesNear: () => 0 }).clearView(from, dir, 2.2);
    expect(len(open) - r).toBeCloseTo(2.2, 3);
  });
});
