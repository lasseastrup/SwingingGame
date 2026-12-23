/**
 * When the hero has gone through something: a ring, a City Circuit gate, the Summit's goal. Each test takes
 * the hero's centre at the previous and the current update (a segment, so a fast hero cannot skip
 * through between frames) and reports where along the segment it happened, so finish times can be
 * placed between two updates. Plain maths on `{x, y, z}`; allocates nothing.
 */
import type { Vec3 } from '../contracts/world';
import { localToChart } from '../world/chart';

export interface RingLike {
  center: Vec3;
  /** Unit vector: the way through. */
  normal: Vec3;
  radius: number;
}

/**
 * Going past a ring no further than this to the side of it (m) is missing it, however high above it: from here the way
 * through it leads back. Half way to the next street, so that it does not matter how wide a corner was taken, or
 * whether it was taken over the roofs.
 */
const MISS_REACH = 45;
/**
 * The hero is a car and not a point: with its middle this far outside the hoop (m) a wheel or a hand still goes
 * through it, and nobody who saw themselves touch a ring wants to be told they missed it.
 */
export const RING_TOUCH = 1.5;
/** Going through or past one of this many after the next ring says that the ones before it were left out. */
const SKIP = 2;

/**
 * - `pass`: crossed the ring's plane along its normal, within its radius or touching it (`RING_TOUCH`);
 * - `miss`: crossed the plane along the normal outside the radius, but not so far to the side that it
 *   is somebody else's business (`MISS_REACH`);
 * - `back`: crossed the plane against the normal within the radius (does not count);
 * - `none`: anything else.
 */
export type RingCrossing = 'pass' | 'miss' | 'back' | 'none';

/** Where along the last segment the last crossing happened (0 at p0, 1 at p1), how far off the ring's middle, and whether that was through it. */
export const crossingAt = { fraction: 0, offset: 0, through: false };

export function crossRing(ring: RingLike, p0: Vec3, p1: Vec3): RingCrossing {
  const c = ring.center;
  const n = ring.normal;
  const d0 = (p0.x - c.x) * n.x + (p0.y - c.y) * n.y + (p0.z - c.z) * n.z;
  const d1 = (p1.x - c.x) * n.x + (p1.y - c.y) * n.y + (p1.z - c.z) * n.z;
  const forward = d0 < 0 && d1 >= 0;
  const backward = d0 >= 0 && d1 < 0;
  if (!forward && !backward) return 'none';
  const f = d0 / (d0 - d1);
  const x = p0.x + (p1.x - p0.x) * f - c.x;
  const y = p0.y + (p1.y - p0.y) * f - c.y;
  const z = p0.z + (p1.z - p0.z) * f - c.z;
  const off = Math.sqrt(x * x + y * y + z * z);
  crossingAt.fraction = f;
  crossingAt.offset = off;
  crossingAt.through = off <= ring.radius + RING_TOUCH;
  if (crossingAt.through) return forward ? 'pass' : 'back';
  if (!forward) return 'none';
  // Up is away from the planet's middle.
  const high = (x * c.x + y * c.y + z * c.z) / Math.sqrt(c.x * c.x + c.y * c.y + c.z * c.z);
  return off * off - high * high <= MISS_REACH * MISS_REACH ? 'miss' : 'none';
}

/**
 * How far this step brought somebody whose next ring is `next`: the index of the ring they went through or
 * past, that one or one of the `SKIP` after it, or −1. Whatever they left out on the way to it is gone.
 * `crossingAt` says where it was, and whether it was through.
 */
export function ringReached(rings: readonly RingLike[], next: number, p0: Vec3, p1: Vec3): number {
  for (let k = next; k <= next + SKIP && k < rings.length; k++) {
    const r = crossRing(rings[k], p0, p1);
    if (r === 'pass' || r === 'miss') return k;
  }
  return -1;
}

/**
 * A City Circuit gate (content/types.ts `Gate`): the line out from the city's centre at `gate.angle`
 * between `minRadius` and `maxRadius` chart metres. Returns where along p0→p1 the hero crossed it
 * the way the circuit runs (toward increasing angle round the centre), or −1. Measured in the chart,
 * where the gate is a straight line; allocates nothing.
 */
export function crossGate(gate: GateLike, p0: Vec3, p1: Vec3): number {
  localToChart(p0.x, p0.y, p0.z, c0);
  localToChart(p1.x, p1.y, p1.z, c1);
  // Signed distance from the gate's line through the centre: its normal points the way the angle grows.
  const nx = -Math.sin(gate.angle);
  const nz = Math.cos(gate.angle);
  const d0 = c0.x * nx + c0.z * nz;
  const d1 = c1.x * nx + c1.z * nz;
  if (!(d0 < 0 && d1 >= 0)) return -1;
  const f = d0 / (d0 - d1);
  const x = c0.x + (c1.x - c0.x) * f;
  const z = c0.z + (c1.z - c0.z) * f;
  // On the gate's side of the centre, within its stretch.
  const along = x * Math.cos(gate.angle) + z * Math.sin(gate.angle);
  if (along < gate.minRadius || along > gate.maxRadius) return -1;
  return f;
}

/** What `crossGate` reads of a gate. */
export interface GateLike {
  angle: number;
  minRadius: number;
  maxRadius: number;
}
const c0 = { x: 0, y: 0, z: 0 };
const c1 = { x: 0, y: 0, z: 0 };

/**
 * Where along p0→p1 the hero first comes within `radius` of `goal`, or −1 if they do not (a start
 * already inside counts at 0).
 */
export function reachSphere(goal: Vec3, radius: number, p0: Vec3, p1: Vec3): number {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const fx = p0.x - goal.x;
  const fy = p0.y - goal.y;
  const fz = p0.z - goal.z;
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-12) return -1;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

/** Squared distance from point q to the segment p0→p1. */
export function segmentDistanceSq(q: Vec3, p0: Vec3, p1: Vec3): number {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  let t = l2 > 1e-12 ? ((q.x - p0.x) * dx + (q.y - p0.y) * dy + (q.z - p0.z) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = p0.x + dx * t - q.x;
  const y = p0.y + dy * t - q.y;
  const z = p0.z + dz * t - q.z;
  return x * x + y * y + z * z;
}
