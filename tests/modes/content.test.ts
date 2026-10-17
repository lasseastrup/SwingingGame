/**
 * The content on the real city (src/world/content): deterministic per seed, sparks clear of the
 * world with stable ids, rings clear of buildings and laid along the streets, the Lap's gates round
 * the planet and the Summit at the Needle's tip.
 */
import { describe, expect, it } from 'vitest';
import { newSphereContact, type AnchorFeature } from '../../src/contracts/world';
import { CIRCUMFERENCE, GROUND_RADIUS, chartToLocal, localToChart } from '../../src/world/chart';
import { RING_RUNS, hoopClear, lineClear } from '../../src/world/content/courses';
import { generateContent } from '../../src/world/content/generate';
import { SPARK_TARGETS } from '../../src/world/content/sparks';
import type { RingCourse } from '../../src/world/content/types';
import { buildHeadlessCity } from '../../src/modes/bot/world';
import { realCity } from './helpers';

const city = realCity();
const content = generateContent({ seed: 1, layout: city.layout, query: city.query });
const chartOf = (p: { x: number; y: number; z: number }) => localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });

describe('content generation', () => {
  it('is the same every time for a seed', () => {
    const again = generateContent({ seed: 1, layout: city.layout, query: city.query });
    const strip = (c: typeof content) => JSON.stringify({ sparks: c.sparks, courses: c.courses, freeSpawn: c.freeSpawn, tutorial: c.tutorial });
    expect(strip(again)).toBe(strip(content));
  });

  it('places everything as designed on the default planet, quickly', () => {
    expect(content.warnings).toEqual([]);
    console.info(`content: ${content.sparks.length} sparks; ${Object.keys(content.courses).length} courses; ms ${JSON.stringify(content.timings, (_k, v) => (typeof v === 'number' ? Math.round(v) : v))}`);
    expect(Object.keys(content.courses).sort()).toEqual(
      ['flow-level3', 'flow-perfect10', 'lap', 'rings-avenue', 'rings-boulevard', 'rings-corners', 'rings-oldtown', 'rings-slalom', 'summit'].sort(),
    );
  });
});

describe('sparks', () => {
  it('number about 150 with the countryside, ids 0…n−1 in kind order', () => {
    const n = content.sparks.length;
    expect(n).toBeGreaterThan(115);
    expect(n + SPARK_TARGETS.countryside).toBeGreaterThan(135);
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
    // Trees outside the belt, as the planet's anchors would give them.
    const trees: AnchorFeature[] = Array.from({ length: 60 }, (_, i) => ({
      position: chartToLocal((i * CIRCUMFERENCE) / 60, 8, i % 2 ? 420 : -430, { x: 0, y: 0, z: 0 }),
      normal: { x: 0, y: 1, z: 0 },
      kind: 'tree',
      objectId: 1_000_000 + i,
    }));
    const withTrees = generateContent({ seed: 1, layout: city.layout, query: city.query, countryside: trees });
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
      expect(c.rings.length, c.id).toBeGreaterThanOrEqual(7);
      for (let i = 1; i < c.rings.length; i++) {
        expect(c.rings[i].along).toBeGreaterThan(c.rings[i - 1].along + 40);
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
    // One ring after each corner of the route.
    const turns = Object.fromEntries(runs.map((c) => [c.id, c.rings.filter((r) => r.turnBefore).length]));
    expect(turns).toMatchObject({ 'rings-avenue': 0, 'rings-corners': 4, 'rings-oldtown': 2, 'rings-slalom': 4 });
  });

  it('are laid out on another seed too, without dropping a ring', () => {
    const other = buildHeadlessCity(2);
    const c2 = generateContent({ seed: 2, layout: other.layout, query: other.query });
    expect(c2.warnings).toEqual([]);
    for (const spec of RING_RUNS) expect((c2.courses[spec.id] as RingCourse).rings.length, spec.id).toBeGreaterThanOrEqual(7);
    // The Needle stands elsewhere on this seed, and the Summit follows it.
    expect(JSON.stringify(c2.courses.summit)).not.toBe(JSON.stringify(content.courses.summit));
  }, 60000);
});

describe('the Lap, the Summit and the spots', () => {
  it('gives the Lap a gate every eighth of the way round, the last on the first', () => {
    const lap = content.courses.lap;
    expect(lap.kind).toBe('lap');
    if (lap.kind !== 'lap') return;
    expect(lap.gates).toHaveLength(9);
    for (let k = 1; k < 9; k++) expect(lap.gates[k].longitude - lap.gates[k - 1].longitude).toBeCloseTo((2 * Math.PI) / 8, 9);
    expect(lap.length).toBeGreaterThan(CIRCUMFERENCE * 0.95);
    // The hero starts just behind the line, on the avenue.
    const s = chartOf(lap.start.position);
    expect(chartOf(lap.line.a).x - s.x).toBeCloseTo(12, 3);
  });

  it('starts the Summit on the street in front of the Needle and ends it at the spire tip', () => {
    const summit = content.courses.summit;
    if (summit.kind !== 'summit') throw new Error('no summit');
    const tip = chartOf(summit.goal);
    expect(tip.y).toBeGreaterThan(175);
    const start = chartOf(summit.start.position);
    expect(start.y).toBeCloseTo(1, 3);
    expect(Math.hypot(start.x - tip.x, start.z - tip.z)).toBeLessThan(80);
  });

  it('spawns Free Swing on a roof downtown, and finds the tutorial a place with nothing to swing from', () => {
    const spawn = chartOf(content.freeSpawn.position);
    expect(spawn.y).toBeGreaterThan(10);
    const dt = city.layout.districts.find((d) => d.id === 'downtown')!;
    expect(spawn.x).toBeGreaterThan(dt.x0 - 100);
    expect(spawn.x).toBeLessThan(dt.x1 + 100);
    expect(chartOf(content.tutorial.start.position).y).toBeCloseTo(1, 3);
    expect(content.tutorial.turnSpot).not.toBeNull();
  });
});
