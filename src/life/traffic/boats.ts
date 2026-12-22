/**
 * The harbour's boats: a few of them, going round and round out where the water is deep enough, at
 * the speed of somebody who has the day off. Their courses are ovals found at the start, every point
 * of them on open water.
 */
import { mixSeed, mulberry32 } from '../../core/rng';
import type { CityLayout } from '../../contracts/city';
import type { GroundSample, WorldQuery } from '../../contracts/world';
import { chartToLocal, frameAt, newFrame } from '../../world/chart';
import type { CarPose } from './sim';
import { square } from './vehicle';

export interface Course {
  /** Centre (chart m), the oval's half axes (m) and how it is turned. */
  x: number;
  z: number;
  a: number;
  b: number;
  turn: number;
  /** Where on it the boat starts, 0…2π; which way round; m/s. */
  phase: number;
  way: 1 | -1;
  speed: number;
}

const f = newFrame();
const P = { x: 0, y: 0, z: 0 };
const sample: GroundSample = { radius: 700, normal: { x: 0, y: 1, z: 0 }, water: false, surface: 'water' };

/** Up to `count` courses off the harbour, clear of the shore and of each other. */
export function* layCourses(layout: CityLayout, query: WorldQuery, seed: number, count: number, out: Course[]): Generator<void> {
  const r = mulberry32(mixSeed(seed, 0xb0a7));
  // The harbour's own shore first; a city without one has its boats wherever there is sea.
  const quays = layout.lots.filter((l) => l.district === 'harbour');
  const from: { x: number; z: number }[] = [];
  for (const l of quays) {
    let x = 0, z = 0;
    for (const p of l.outline) {
      x += p[0] / l.outline.length;
      z += p[1] / l.outline.length;
    }
    from.push({ x, z });
  }
  if (from.length === 0) for (const p of layout.outline) from.push({ x: p[0], z: p[1] });
  let tries = 0;
  while (out.length < count && tries++ < 700) {
    const at = from[Math.floor(r() * from.length)];
    const l = Math.hypot(at.x, at.z) || 1;
    const reach = 26 + r() * 150;
    const spread = (r() - 0.5) * 120;
    const x = at.x + (at.x / l) * reach - (at.z / l) * spread, z = at.z + (at.z / l) * reach + (at.x / l) * spread;
    const a = 14 + r() * 22, b = 8 + r() * 10, turn = r() * Math.PI;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(o.a, o.b) + Math.max(a, b) + 9)) continue;
    let wet = true;
    // The oval with five metres to spare, and its middle.
    for (let i = 0; i <= 16 && wet; i++) {
      const q = (i / 16) * Math.PI * 2;
      const k = i === 16 ? 0 : 1;
      const u = Math.cos(q) * (a + 6) * k, v = Math.sin(q) * (b + 6) * k;
      chartToLocal(x + u * Math.cos(turn) - v * Math.sin(turn), 0, z + u * Math.sin(turn) + v * Math.cos(turn), P);
      wet = query.groundAt(P, sample).water;
    }
    if (wet) out.push({ x, z, a, b, turn, phase: r() * Math.PI * 2, way: r() < 0.5 ? 1 : -1, speed: 2.2 + r() * 1.6 });
    if (tries % 12 === 0) yield;
  }
}

/** Where the boat on course `c` is at `time`, bobbing. */
export function sail(c: Course, time: number, query: WorldQuery, out: CarPose): void {
  const round = (c.speed / ((c.a + c.b) / 2)) * c.way;
  const q = c.phase + time * round;
  const cq = Math.cos(q), sq = Math.sin(q), ct = Math.cos(c.turn), st = Math.sin(c.turn);
  const u = cq * c.a, v = sq * c.b;
  const x = c.x + u * ct - v * st, z = c.z + u * st + v * ct;
  const du = -sq * c.a * round, dv = cq * c.b * round;
  const dx = du * ct - dv * st, dz = du * st + dv * ct;
  chartToLocal(x, 0, z, P);
  query.groundAt(P, sample);
  frameAt(x, z, f);
  const k = sample.radius + Math.sin(time * 1.3 + c.phase * 7) * 0.07;
  out.x = f.up.x * k;
  out.y = f.up.y * k;
  out.z = f.up.z * k;
  out.fx = f.east.x * dx + f.south.x * dz;
  out.fy = f.east.y * dx + f.south.y * dz;
  out.fz = f.east.z * dx + f.south.z * dz;
  // The swell leans it a little, both ways.
  const a = Math.sin(time * 0.9 + c.phase) * 0.045, b = Math.sin(time * 1.1 + c.phase * 3) * 0.035;
  out.ux = f.up.x + f.east.x * a + f.south.x * b;
  out.uy = f.up.y + f.east.y * a + f.south.y * b;
  out.uz = f.up.z + f.east.z * a + f.south.z * b;
  square(out);
}
