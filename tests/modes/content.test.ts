/**
 * The content on the game's city (src/world/content): deterministic per seed, sparks clear of the
 * world with stable ids, rings clear of buildings and laid along the streets, the City Circuit's
 * gates round the Ring and the Summit at the Needle's tip.
 */
import { describe, expect, it } from 'vitest';
import { STAND_HEIGHT } from '../../src/contracts/game';
import { newSphereContact, type AnchorFeature } from '../../src/contracts/world';
import { GROUND_RADIUS, chartToLocal, localToChart } from '../../src/world/chart';
import { GATE_RADII, LAP_ID, RING_RUNS, hoopClear, lineClear } from '../../src/world/content/courses';
import { generateContent } from '../../src/world/content/generate';
import { kerbWidth } from '../../src/world/content/route';
import { SPARK_TARGETS } from '../../src/world/content/sparks';
import type { RingCourse } from '../../src/world/content/types';
import { buildHeadlessCity } from '../../src/modes/bot/world';
import { CITY_SEED, realCity, ringsAlong } from './helpers';

const city = realCity();
const content = generateContent({ seed: CITY_SEED, layout: city.layout, query: city.leafy });
const chartOf = (p: { x: number; y: number; z: number }) => localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
const ring = city.layout.streets.find((s) => s.role === 'ring')!;

/** Chart distance from (x, z) to the nearest point of a street line. */
function fromLine(points: readonly [number, number][], closed: boolean, x: number, z: number): number {
  let best = Infinity;
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[(i + 1) % points.length];
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  }
  return best;
}

describe('content generation', () => {
  it('is the same every time for a seed', () => {
    const again = generateContent({ seed: CITY_SEED, layout: city.layout, query: city.leafy });
    const strip = (c: typeof content) => JSON.stringify({ sparks: c.sparks, courses: c.courses, freeSpawn: c.freeSpawn, tutorial: c.tutorial });
    expect(strip(again)).toBe(strip(content));
  });

  it('places everything as designed on the game’s city, quickly', () => {
    expect(content.warnings).toEqual([]);
    console.info(`content: ${content.sparks.length} sparks; ${Object.keys(content.courses).length} courses; ms ${JSON.stringify(content.timings, (_k, v) => (typeof v === 'number' ? Math.round(v) : v))}`);
    expect(Object.keys(content.courses).sort()).toEqual(
      ['circuit', 'flow-level3', 'flow-perfect10', 'rings-avenue', 'rings-corners', 'rings-oldtown', 'rings-ring', 'rings-slalom', 'summit'].sort(),
    );
  });
});

describe('sparks', () => {
  it('number about 150 with the countryside, ids 0…n−1 in kind order', () => {
    const n = content.sparks.length;
    expect(n).toBeGreaterThan(110);
    expect(n + SPARK_TARGETS.countryside).toBeGreaterThan(130);
    content.sparks.forEach((s, i) => expect(s.id).toBe(i));
    const order = ['street', 'roof', 'landmark', 'park', 'countryside'];
    const kinds = content.sparks.map((s) => order.indexOf(s.kind));
    expect([...kinds].sort((a, b) => a - b)).toEqual(kinds);
    for (const k of ['street', 'roof', 'landmark', 'park'] as const) expect(content.sparks.filter((s) => s.kind === k).length).toBeGreaterThan(3);
  });

  it('are clear of buildings and trees and above the ground', () => {
    const contacts = [newSphereContact()];
    for (const s of content.sparks) {
      expect(city.query.collideSphere(s.position, 1.9, contacts), `spark ${s.id} (${s.kind})`).toBe(0);
      expect(Math.hypot(s.position.x, s.position.y, s.position.z) - GROUND_RADIUS).toBeGreaterThan(2);
    }
  });

  it('crown the Needle: one just above its spire tip', () => {
    const tip = content.sparks.filter((s) => s.kind === 'landmark').map((s) => chartOf(s.position).y);
    expect(Math.max(...tip)).toBeGreaterThan(180);
  });

  it('add the countryside last, so the city sparks keep their ids', () => {
    // Trees round the city, outside its outline, as the planet's anchors would give them.
    const trees: AnchorFeature[] = Array.from({ length: 60 }, (_, i) => {
      const a = (i / 60) * Math.PI * 2;
      const r = i % 2 ? 640 : 700;
      return { position: chartToLocal(r * Math.cos(a), 8, r * Math.sin(a), { x: 0, y: 0, z: 0 }), normal: { x: 0, y: 1, z: 0 }, kind: 'tree', objectId: 1_000_000 + i };
    });
    const withTrees = generateContent({ seed: CITY_SEED, layout: city.layout, query: city.leafy, countryside: trees });
    const n = content.sparks.length;
    expect(withTrees.sparks.slice(0, n)).toEqual(content.sparks);
    const extra = withTrees.sparks.slice(n);
    expect(extra.length).toBeGreaterThan(10);
    for (const s of extra) expect(s.kind).toBe('countryside');
  });
});

describe('ring runs', () => {
  const runs = RING_RUNS.map((r) => content.courses[r.id] as RingCourse);

  it('have their rings, each on the course path in order', () => {
    for (const c of runs) {
      expect(c.rings.length, c.id).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < c.rings.length; i++) {
        expect(c.rings[i].along - c.rings[i - 1].along, `${c.id} ring ${i}`).toBeGreaterThan(30);
        expect(c.rings[i].along - c.rings[i - 1].along).toBeLessThan(130);
      }
      expect(c.rings[c.rings.length - 1].along).toBeLessThan(c.length);
    }
  });

  it('hang at swing heights over the street, facing along it', () => {
    for (const c of runs) {
      for (const r of c.rings) {
        const h = Math.hypot(r.center.x, r.center.y, r.center.z) - GROUND_RADIUS;
        expect(h, `${c.id} ring ${r.index}`).toBeGreaterThan(r.radius + 1);
        expect(h).toBeLessThan(40);
        // The normal is (nearly) level: rings face along the street, not up or down.
        const up = (r.normal.x * r.center.x + r.normal.y * r.center.y + r.normal.z * r.center.z) / Math.hypot(r.center.x, r.center.y, r.center.z);
        expect(Math.abs(up)).toBeLessThan(0.3);
      }
    }
  });

  it('are clear of buildings: the hoops, and the line from each ring to the next unless a corner lies between', () => {
    for (const c of runs) {
      let from = c.start.position;
      for (const r of c.rings) {
        expect(hoopClear(city.query, r.center, r.normal, r.radius), `${c.id} ring ${r.index} hoop`).toBe(true);
        if (!r.turnBefore && r.index > 0) expect(lineClear(city.query, from, r.center), `${c.id} line to ring ${r.index}`).toBe(true);
        from = r.center;
      }
    }
    // One ring after each corner of the route: none on the avenue, four for the S-bends and the Ring.
    const turns = Object.fromEntries(runs.map((c) => [c.id, c.rings.filter((r) => r.turnBefore).length]));
    expect(turns).toMatchObject({ 'rings-avenue': 0, 'rings-corners': 4, 'rings-ring': 4, 'rings-slalom': 4 });
    expect(turns['rings-oldtown']).toBeGreaterThanOrEqual(1);
  });

  it('come one after the other: on the way to one, down the street or over the roofs, nobody passes a later one', () => {
    for (const c of runs) for (const [high, aside] of [[0, 0], [0, 12], [0, -12], [60, 0]]) expect(ringsAlong(c, high, aside), `${c.id} ${high} m up, ${aside} m aside`).toEqual(c.rings.map((r) => r.index));
  });

  it('start the Ring run on its carriageway, off the trees of its median', () => {
    const s = chartOf((content.courses['rings-ring'] as RingCourse).start.position);
    const off = fromLine(ring.points, true, s.x, s.z);
    expect(off).toBeGreaterThan(4);
    expect(off).toBeLessThan(kerbWidth(city.layout, 'ring') / 2 - 1);
  });

  it('are laid out on another seed too, without dropping a ring', () => {
    const other = buildHeadlessCity(2);
    const c2 = generateContent({ seed: 2, layout: other.layout, query: other.leafy });
    expect(c2.warnings).toEqual([]);
    // The old town is two small neighbourhoods, and on some seeds a short run.
    for (const spec of RING_RUNS) expect((c2.courses[spec.id] as RingCourse).rings.length, spec.id).toBeGreaterThanOrEqual(spec.id === 'rings-oldtown' ? 3 : 6);
    // The Needle stands elsewhere on this seed, and the Summit follows it.
    expect(JSON.stringify(c2.courses.summit)).not.toBe(JSON.stringify(content.courses.summit));
  }, 60000);
});

describe('the City Circuit, the Summit and the spots', () => {
  it('gives the City Circuit a gate in the middle of every side of the Ring, the last on the first', () => {
    const lap = content.courses[LAP_ID];
    expect(lap.kind).toBe('lap');
    if (lap.kind !== 'lap') return;
    expect(lap.gates).toHaveLength(9);
    // An eighth of the way round from one to the next, all one way.
    const steps = lap.gates.slice(1).map((g, k) => {
      let d = g.angle - lap.gates[k].angle;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      return d;
    });
    for (const d of steps) expect(Math.abs(Math.abs(d) - Math.PI / 4)).toBeLessThan(0.15);
    expect(new Set(steps.map(Math.sign)).size).toBe(1);
    expect(lap.gates[8].angle).toBeCloseTo(lap.gates[0].angle, 9);
    for (const g of lap.gates) expect([g.minRadius, g.maxRadius]).toEqual([...GATE_RADII]);
    // Once round the Ring and a little more: about 1.3 km.
    expect(lap.length).toBeGreaterThan(1150);
    expect(lap.length).toBeLessThan(1450);
    // The hero starts just behind the line, on the carriageway (off the median's trees).
    const s = chartOf(lap.start.position);
    const a = chartOf(lap.line.a);
    const b = chartOf(lap.line.b);
    const behind = Math.hypot(s.x - (a.x + b.x) / 2, s.z - (a.z + b.z) / 2);
    expect(behind).toBeGreaterThan(12);
    expect(behind).toBeLessThan(15);
    expect(fromLine(ring.points, true, s.x, s.z)).toBeGreaterThan(4);
  });

  it('starts the Summit on the street in front of the Needle and ends it at the spire tip', () => {
    const summit = content.courses.summit;
    if (summit.kind !== 'summit') throw new Error('no summit');
    const tip = chartOf(summit.goal);
    expect(tip.y).toBeGreaterThan(175);
    const start = chartOf(summit.start.position);
    expect(start.y).toBeCloseTo(STAND_HEIGHT, 3);
    expect(Math.hypot(start.x - tip.x, start.z - tip.z)).toBeLessThan(80);
  });

  it('spawns Free Swing on a roof near the Needle, and finds the tutorial a place with nothing to swing from', () => {
    const spawn = chartOf(content.freeSpawn.position);
    expect(spawn.y).toBeGreaterThan(15);
    const needle = city.layout.lots.find((l) => l.landmark === 'needle')!;
    const nx = needle.outline.reduce((s, p) => s + p[0], 0) / needle.outline.length;
    const nz = needle.outline.reduce((s, p) => s + p[1], 0) / needle.outline.length;
    expect(Math.hypot(spawn.x - nx, spawn.z - nz)).toBeLessThan(270);
    expect(chartOf(content.tutorial.start.position).y).toBeCloseTo(STAND_HEIGHT, 3);
    expect(content.tutorial.turnSpot).not.toBeNull();
  });
});
