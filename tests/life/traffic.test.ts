/**
 * The traffic on the shipped city, driven by itself for ten minutes: no car ever inside another, all
 * of them in their lanes, no junction that never clears, and the same run twice.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { LifeFocus } from '../../src/contracts/life';
import { newLifeFocus } from '../../src/life/index';
import { Population } from '../../src/life/traffic/population';
import { buildRoadsNow, type Roads } from '../../src/life/traffic/roads';
import { TICK, TrafficSim, newPose, type Car, type CarPose } from '../../src/life/traffic/sim';
import { chartToLocal } from '../../src/world/chart';
import { generateCityPlan, type CityPlan } from '../../src/world/layout/index';

const SEED = 5150;
let city: CityPlan;
let roads: Roads;

beforeAll(() => {
  city = generateCityPlan(SEED);
  roads = buildRoadsNow(city.layout.streets, SEED);
});

function world(count = 60): { sim: TrafficSim; people: Population; focus: LifeFocus } {
  const sim = new TrafficSim(roads, count + 6, 99);
  const people = new Population(sim, roads, 7);
  people.target = count;
  const focus = newLifeFocus();
  chartToLocal(0, 1, 0, focus.position);
  return { sim, people, focus };
}

const hidden = (): boolean => false;
const none = (): boolean => false;
const nothing = (): void => {};

/** How deep two cars' boxes are in each other (m), 0 when apart: separating axes on the ground plane. */
function overlap(a: Car, pa: CarPose, b: Car, pb: CarPose): number {
  const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z;
  const reach = a.halfLength + b.halfLength + 1;
  if (dx * dx + dy * dy + dz * dz > reach * reach) return 0;
  let least = Infinity;
  for (let k = 0; k < 4; k++) {
    const p = k < 2 ? pa : pb;
    const nx = k % 2 === 0 ? p.fx : p.rx, ny = k % 2 === 0 ? p.fy : p.ry, nz = k % 2 === 0 ? p.fz : p.rz;
    const along = Math.abs(dx * nx + dy * ny + dz * nz);
    const size = (c: Car, q: CarPose): number => c.halfLength * Math.abs(q.fx * nx + q.fy * ny + q.fz * nz) + c.halfWidth * Math.abs(q.rx * nx + q.ry * ny + q.rz * nz);
    least = Math.min(least, size(a, pa) + size(b, pb) - along);
  }
  return Math.max(0, least);
}

/** Runs `seconds` of traffic; `each` sees every tick. */
function drive(w: ReturnType<typeof world>, seconds: number, each: (t: number) => void = nothing): void {
  for (let t = 0; t < Math.round(seconds / TICK); t++) {
    if (t % 4 === 0) {
      Object.assign(w.sim.heart, w.focus.position);
      w.people.update(w.focus, hidden, none, nothing);
    }
    w.sim.tick();
    each(t);
  }
}

describe('the traffic', () => {
  it('knows two cars in one place when it sees them', () => {
    const { sim } = world(2);
    const p = newPose();
    const q = newPose();
    q.x = 0.5;
    expect(overlap(sim.cars[0], p, sim.cars[1], q)).toBeGreaterThan(1);
  });

  it('drives for ten minutes round downtown without a collision or a jam', () => {
    const w = world();
    const { sim } = w;
    const poses = sim.cars.map(() => newPose());
    let worst = 0;
    let deepest = '';
    let longest = 0;
    let moving = 0;
    let samples = 0;
    let speed = 0;
    drive(w, 600, (t) => {
      for (const c of sim.cars) if (c.on) longest = Math.max(longest, c.still);
      if (t % 5 !== 0) return;
      for (const c of sim.cars) if (c.on) sim.pose(c, 1, poses[c.index]);
      for (let i = 0; i < sim.cars.length; i++) {
        const a = sim.cars[i];
        if (!a.on) continue;
        samples++;
        speed += a.v;
        if (a.v > 1) moving++;
        for (let j = i + 1; j < sim.cars.length; j++) {
          const b = sim.cars[j];
          const d = b.on ? overlap(a, poses[i], b, poses[j]) : 0;
          if (d <= worst) continue;
          worst = d;
          deepest = `${a.spec.kind} and ${b.spec.kind} at ${(t * TICK).toFixed(1)} s, tracks ${a.cur}/${b.cur}`;
        }
      }
    });
    expect(worst, deepest).toBe(0);
    expect(longest).toBeLessThan(30);
    expect(moving / samples).toBeGreaterThan(0.9);
    expect(speed / samples).toBeGreaterThan(5);
    expect(sim.count).toBeGreaterThan(55);
  });

  it('stays in its lanes, and big vehicles on the big roads', () => {
    const w = world();
    const { sim } = w;
    const T = roads.tracks;
    const pose = newPose();
    const near = { d: 0 };
    drive(w, 60, (t) => {
      if (t % 10 !== 0) return;
      for (const c of sim.cars) {
        if (!c.on) continue;
        if (c.spec.wide) expect(T.wide[c.cur]).toBe(true);
        // Changing lanes takes it from the middle of one to the middle of the other; nothing else moves it.
        if (c.ghost < 0) expect(Math.abs(c.lat)).toBeLessThan(0.85);
        sim.pose(c, 1, pose);
        expect(Math.hypot(pose.x, pose.y, pose.z)).toBeCloseTo(700, 0);
        T.nearest(c.cur, pose.x, pose.y, pose.z, near);
        // The middle of a long vehicle cuts corners a little: both its axles are on the line.
        expect(near.d - Math.abs(c.lat)).toBeLessThan(c.spec.length > 8 ? 2.2 : 0.6);
      }
    });
  });

  it('is the same twice', () => {
    const run = (): string => {
      const w = world();
      drive(w, 45);
      return w.sim.cars.map((c) => (c.on ? `${c.kind}:${c.cur}:${c.s.toFixed(5)}:${c.v.toFixed(5)}` : '-')).join('|');
    };
    expect(run()).toBe(run());
  });

  it('stops for the hero, honks, and in the end drives round', () => {
    const w = world(1);
    const { sim } = w;
    // A street with nobody parked on it, driven by one car.
    const T = roads.tracks;
    const e = roads.edges.find((r) => r.cls === 'street' && !r.parkLeft && !r.parkRight && r.to - r.from > 70)!;
    const lane = e.ahead[0];
    const car = sim.spawn(0, lane, 6)!;
    const h = sim.hazards[0];
    const at = { x: 0, y: 0, z: 0 };
    T.at(lane, 42, at);
    Object.assign(h, at, { vx: 0, vy: 0, vz: 0, r: 0.9, hero: true, car: -1 });
    sim.hazardCount = 1;
    let honks = 0;
    sim.onHonk = (c, atHero) => {
      expect(c).toBe(car);
      expect(atHero).toBe(true);
      honks++;
    };
    const pose = newPose();
    let nearest = Infinity;
    let stopped = false;
    for (let t = 0; t < 20 * 25 && car.cur === lane; t++) {
      sim.tick();
      sim.pose(car, 1, pose);
      const dx = at.x - pose.x, dy = at.y - pose.y, dz = at.z - pose.z;
      const f = Math.max(0, Math.abs(dx * pose.fx + dy * pose.fy + dz * pose.fz) - car.halfLength);
      const r = Math.max(0, Math.abs(dx * pose.rx + dy * pose.ry + dz * pose.rz) - car.halfWidth);
      nearest = Math.min(nearest, Math.hypot(f, r) - h.r);
      if (car.v < 0.1 && car.s > 20) stopped = true;
    }
    expect(stopped).toBe(true);
    expect(honks).toBeGreaterThan(0);
    expect(nearest).toBeGreaterThan(0);
    // Round and on its way.
    expect(car.cur === lane ? car.s : 99).toBeGreaterThan(42 + car.halfLength);
    for (let t = 0; t < 60; t++) sim.tick();
    expect(Math.abs(car.lat)).toBeLessThan(0.1);
  });

  it('keeps out of a place it is asked to keep out of, and comes back', () => {
    const w = world();
    const { sim } = w;
    drive(w, 20);
    const z = { x: 0, y: 0, z: 0, r: 30, left: 60 };
    chartToLocal(0, 0, 0, z);
    sim.zones.push(z);
    const inside = (): number => sim.cars.filter((c) => c.on && Math.hypot(c.x - z.x, c.y - z.y, c.z - z.z) < 26).length;
    // Those inside drive out; nobody new comes in.
    drive(w, 25);
    let most = 0;
    drive(w, 30, () => (most = Math.max(most, inside())));
    expect(most).toBe(0);
    let later = 0;
    drive(w, 60, () => (later = Math.max(later, inside())));
    expect(sim.zones.length).toBe(0);
    expect(later).toBeGreaterThan(0);
  });
});
