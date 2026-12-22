/**
 * The traffic's roads against the roads that are painted (the road generator's graph): the same
 * junctions, gates in the same places, lanes inside the carriageway, and every lane leads somewhere.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LANE, TURN, buildRoadsNow, type Roads } from '../../src/life/traffic/roads';
import { localToChart } from '../../src/world/chart';
import { generateCityPlan, type CityPlan } from '../../src/world/layout/index';

const SEED = 5150;
let city: CityPlan;
let roads: Roads;

beforeAll(() => {
  city = generateCityPlan(SEED);
  roads = buildRoadsNow(city.layout.streets, SEED);
});

describe('the traffic roads', () => {
  it('has the junctions the road generator built', () => {
    const real = city.flat.graph.junctions.filter((j) => j.arms.length >= 3);
    expect(roads.nodes.length).toBe(real.length);
    for (const j of real) {
      const mine = roads.nodes.find((n) => Math.hypot(n.x - j.center.x, n.z - j.center.z) < 4);
      expect(mine, `junction at ${j.center.x.toFixed(0)}, ${j.center.z.toFixed(0)}`).toBeDefined();
      expect(mine!.arms.length).toBe(j.arms.length);
    }
  });

  it('ends its lanes at the painted gates', () => {
    let worst = 0;
    let sum = 0;
    let count = 0;
    for (const j of city.flat.graph.junctions) {
      if (j.arms.length < 3) continue;
      const mine = roads.nodes.find((n) => Math.hypot(n.x - j.center.x, n.z - j.center.z) < 4)!;
      for (const a of j.arms) {
        const arm = mine.arms.reduce((p, q) => (p.hx * a.heading.x + p.hz * a.heading.z > q.hx * a.heading.x + q.hz * a.heading.z ? p : q));
        const off = Math.abs(arm.trim - a.trim);
        worst = Math.max(worst, off);
        sum += off;
        count++;
      }
    }
    // The generator measures widths and headings along its splines; a car's length is four metres.
    expect(sum / count).toBeLessThan(0.15);
    expect(worst).toBeLessThan(1.2);
  });

  it('keeps every lane inside its carriageway, on the right', () => {
    const T = roads.tracks;
    const p = { x: 0, y: 0, z: 0 };
    const c = { x: 0, y: 0, z: 0 };
    const q = { x: 0, y: 0, z: 0 };
    for (let t = 0; t < T.count; t++) {
      if (T.kind[t] !== LANE) continue;
      const e = roads.edges[T.edge[t]];
      for (let s = 0; s <= T.length[t]; s += 7) {
        T.at(t, s, p);
        expect(Math.abs(Math.hypot(p.x, p.y, p.z) - 700)).toBeLessThan(0.01);
        localToChart(p.x, p.y, p.z, c);
        T.at(t, Math.min(T.length[t], s + 0.5), q);
        localToChart(q.x, q.y, q.z, q);
        let best = Infinity;
        let side = 0;
        for (let i = 0; i + 1 < e.at.length; i++) {
          const ax = e.line[i * 2], az = e.line[i * 2 + 1];
          const ux = e.line[i * 2 + 2] - ax, uz = e.line[i * 2 + 3] - az;
          const l2 = ux * ux + uz * uz;
          const k = Math.max(0, Math.min(1, ((c.x - ax) * ux + (c.z - az) * uz) / l2));
          const d = Math.hypot(c.x - ax - ux * k, c.z - az - uz * k);
          if (d < best) {
            best = d;
            // Right of a heading (dx, dz) is (−dz, dx).
            const fwd = Math.sign((q.x - c.x) * ux + (q.z - c.z) * uz) || 1;
            side = ((c.x - ax) * -uz + (c.z - az) * ux) * fwd;
          }
        }
        if (s + 0.5 < T.length[t]) expect(side).toBeGreaterThan(0);
        expect(best).toBeGreaterThan(1.2);
        expect(best).toBeLessThan(e.cls === 'boulevard' ? 7.8 : e.cls === 'avenue' ? 5.8 : 1.8);
      }
    }
  });

  it('gives every lane a way on, and every turn joins two lanes end to end', () => {
    const T = roads.tracks;
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 0, y: 0, z: 0 };
    let lanes = 0;
    let turns = 0;
    for (let t = 0; t < T.count; t++) {
      if (T.kind[t] === LANE) {
        lanes++;
        expect(T.exits[t].length, `lane ${t} of ${city.layout.streets[roads.edges[T.edge[t]].street].id}`).toBeGreaterThan(0);
        // Buses must always have another wide road to go on to.
        if (T.wide[t]) expect(T.exits[t].some((x) => T.wide[x])).toBe(true);
        continue;
      }
      expect(T.kind[t]).toBe(TURN);
      turns++;
      T.at(T.source[t], T.length[T.source[t]], a);
      T.at(t, 0, b);
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.05);
      T.at(T.target[t], 0, a);
      T.at(t, T.length[t], b);
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.05);
      expect(T.length[t]).toBeGreaterThan(3);
    }
    expect(lanes).toBeGreaterThan(400);
    expect(turns).toBeGreaterThan(800);
  });

  it('is the same every time, and works on other cities', () => {
    const again = buildRoadsNow(city.layout.streets, SEED);
    expect(again.tracks.count).toBe(roads.tracks.count);
    expect(again.tracks.used).toBe(roads.tracks.used);
    for (const seed of [7, 99]) {
      const other = buildRoadsNow(generateCityPlan(seed).layout.streets, seed);
      const T = other.tracks;
      for (let t = 0; t < T.count; t++) if (T.kind[t] === LANE) expect(T.exits[t].length).toBeGreaterThan(0);
    }
  });
});
