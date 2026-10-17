/**
 * Plain-number vector helpers on `{x, y, z}` (contracts/world.ts `Vec3`). Every function writes into
 * an `out` argument the caller owns, so the simulation's hot path allocates nothing. `out` may alias
 * an input.
 */
import type { Vec3 } from '../contracts/world';

export function v3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function set(out: Vec3, x: number, y: number, z: number): Vec3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function copy(out: Vec3, a: Vec3): Vec3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function add(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  out.x = a.x + b.x;
  out.y = a.y + b.y;
  out.z = a.z + b.z;
  return out;
}

export function sub(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  out.z = a.z - b.z;
  return out;
}

export function scale(out: Vec3, a: Vec3, s: number): Vec3 {
  out.x = a.x * s;
  out.y = a.y * s;
  out.z = a.z * s;
  return out;
}

/** out = a + b·s */
export function addScaled(out: Vec3, a: Vec3, b: Vec3, s: number): Vec3 {
  out.x = a.x + b.x * s;
  out.y = a.y + b.y * s;
  out.z = a.z + b.z * s;
  return out;
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(out: Vec3, a: Vec3, b: Vec3): Vec3 {
  const x = a.y * b.z - a.z * b.y;
  const y = a.z * b.x - a.x * b.z;
  const z = a.x * b.y - a.y * b.x;
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function len(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

export function lenSq(a: Vec3): number {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function dist(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * out = a / |a|. Returns |a|. A vector shorter than `eps` is left as `fallback` (if given) or
 * unchanged, so a degenerate direction never turns into NaN.
 */
export function normalize(out: Vec3, a: Vec3, fallback?: Vec3, eps = 1e-9): number {
  const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  if (l < eps) {
    if (fallback) copy(out, fallback);
    else if (out !== a) copy(out, a);
    return l;
  }
  out.x = a.x / l;
  out.y = a.y / l;
  out.z = a.z / l;
  return l;
}

/** out = a − n·(a·n): the part of `a` in the plane with unit normal `n`. */
export function projectOnPlane(out: Vec3, a: Vec3, n: Vec3): Vec3 {
  const d = a.x * n.x + a.y * n.y + a.z * n.z;
  out.x = a.x - n.x * d;
  out.y = a.y - n.y * d;
  out.z = a.z - n.z * d;
  return out;
}

/** Rotate `v` about the unit `axis` by `angle` (right-handed, Rodrigues). */
export function rotateAround(out: Vec3, v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = (v.x * axis.x + v.y * axis.y + v.z * axis.z) * (1 - c);
  const cx = axis.y * v.z - axis.z * v.y;
  const cy = axis.z * v.x - axis.x * v.z;
  const cz = axis.x * v.y - axis.y * v.x;
  const x = v.x * c + cx * s + axis.x * d;
  const y = v.y * c + cy * s + axis.y * d;
  const z = v.z * c + cz * s + axis.z * d;
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function lerpV(out: Vec3, a: Vec3, b: Vec3, t: number): Vec3 {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
}

export function isFiniteV(a: Vec3): boolean {
  return Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export const DEG = Math.PI / 180;

/**
 * Signed angle (rad) from `a` to `b` about the unit `axis`, both taken in the plane normal to it:
 * positive when turning from a to b is counter-clockwise seen from the tip of `axis`.
 */
export function signedAngle(a: Vec3, b: Vec3, axis: Vec3): number {
  const ax = a.x - axis.x * dot(a, axis);
  const ay = a.y - axis.y * dot(a, axis);
  const az = a.z - axis.z * dot(a, axis);
  const bx = b.x - axis.x * dot(b, axis);
  const by = b.y - axis.y * dot(b, axis);
  const bz = b.z - axis.z * dot(b, axis);
  const cx = ay * bz - az * by;
  const cy = az * bx - ax * bz;
  const cz = ax * by - ay * bx;
  const s = cx * axis.x + cy * axis.y + cz * axis.z;
  const c = ax * bx + ay * by + az * bz;
  return Math.atan2(s, c);
}
