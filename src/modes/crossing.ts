/**
 * When the hero has gone through something: a ring, a Lap gate, the Summit's goal. Each test takes
 * the hero's centre at the previous and the current update (a segment, so a fast hero cannot skip
 * through between frames) and reports where along the segment it happened, so finish times can be
 * placed between two updates. Plain maths on `{x, y, z}`; allocates nothing.
 */
import type { Vec3 } from '../contracts/world';

export interface RingLike {
  center: Vec3;
  /** Unit vector: the way through. */
  normal: Vec3;
  radius: number;
}

/**
 * - `pass`: crossed the ring's plane along its normal, within its radius;
 * - `miss`: crossed the plane along the normal outside the radius but within three radii (it was
 *   meant for this ring and went wide);
 * - `back`: crossed the plane against the normal within the radius (does not count);
 * - `none`: anything else.
 */
export type RingCrossing = 'pass' | 'miss' | 'back' | 'none';

/** Where along the last segment the last crossing happened (0 at p0, 1 at p1). */
export const crossingAt = { fraction: 0, offset: 0 };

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
  if (off <= ring.radius) return forward ? 'pass' : 'back';
  return forward && off <= ring.radius * 3 ? 'miss' : 'none';
}

/**
 * A Lap gate: the meridian half-plane at `longitude` across the belt. Returns where along p0→p1 the
 * hero crossed it eastward (toward increasing longitude) at a latitude within ±`maxLatitude`
 * (radians), or −1. The meridian's plane also holds the opposite meridian, which never counts.
 */
export function crossGate(longitude: number, maxLatitude: number, p0: Vec3, p1: Vec3): number {
  // East at the gate's longitude, which is the plane's normal: chart x grows along it.
  const ex = -Math.sin(longitude);
  const ez = -Math.cos(longitude);
  const d0 = p0.x * ex + p0.z * ez;
  const d1 = p1.x * ex + p1.z * ez;
  if (!(d0 < 0 && d1 >= 0)) return -1;
  const f = d0 / (d0 - d1);
  const x = p0.x + (p1.x - p0.x) * f;
  const y = p0.y + (p1.y - p0.y) * f;
  const z = p0.z + (p1.z - p0.z) * f;
  // On the gate's side of the planet, not the opposite meridian.
  if (x * Math.cos(longitude) - z * Math.sin(longitude) <= 0) return -1;
  const r = Math.sqrt(x * x + y * y + z * z);
  if (Math.abs(Math.asin(Math.max(-1, Math.min(1, y / r)))) > maxLatitude) return -1;
  return f;
}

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
