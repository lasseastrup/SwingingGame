/**
 * 2D vector maths on the XZ ground plane.
 *
 * The whole intersection/junction layer is a planar problem, so it works in
 * `Vec2 = {x, z}` and lets the mesh layer re-attach height afterwards. Keeping
 * this separate from THREE.Vector3 avoids a lot of accidental `.y` bugs.
 *
 * Handedness note (this trips people up constantly): three.js is Y-up
 * right-handed. For a heading `d = (dx, dz)`, the driver's right-hand side is
 * `right(d) = (-dz, dx)`, which is `cross(tangent, worldUp)` written out in 2D.
 * Every lateral offset in this codebase is signed with **positive = right of
 * travel**.
 */

export interface Vec2 {
  x: number;
  z: number;
}

/** Distances below this are considered the same point (metres). */
export const EPS = 1e-6;

export const v2 = (x: number, z: number): Vec2 => ({ x, z });
export const clone2 = (a: Vec2): Vec2 => ({ x: a.x, z: a.z });
export const add2 = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z });
export const sub2 = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
export const scale2 = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, z: a.z * s });
export const dot2 = (a: Vec2, b: Vec2): number => a.x * b.x + a.z * b.z;

/** Z-component of the 3D cross product; sign tells you which side b is on. */
export const cross2 = (a: Vec2, b: Vec2): number => a.x * b.z - a.z * b.x;

export const len2 = (a: Vec2): number => Math.hypot(a.x, a.z);
export const dist2 = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
export const distSq2 = (a: Vec2, b: Vec2): number => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export function norm2(a: Vec2): Vec2 {
  const l = Math.hypot(a.x, a.z);
  return l < EPS ? { x: 0, z: 0 } : { x: a.x / l, z: a.z / l };
}

/** Right-hand side of a heading — see the handedness note at the top. */
export const right2 = (d: Vec2): Vec2 => ({ x: -d.z, z: d.x });

export const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
});

/** Heading angle in radians. Increasing angle turns to the driver's right. */
export const angleOf = (d: Vec2): number => Math.atan2(d.z, d.x);

/** Wrap to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r <= -Math.PI) r += Math.PI * 2;
  return r;
}

/** Smallest signed rotation from `from` to `to`. */
export const angleDelta = (from: number, to: number): number => wrapAngle(to - from);

/** Positive CCW-in-atan2-terms sweep from `from` to `to`, always in [0, 2PI). */
export function anglePositive(from: number, to: number): number {
  let r = (to - from) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r;
}

export function rotate2(a: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: a.x * c - a.z * s, z: a.x * s + a.z * c };
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Hermite smoothstep on [0,1]; used for every profile/elevation blend. */
export function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

// ---------------------------------------------------------------------------
// Line / segment intersection
// ---------------------------------------------------------------------------

export interface SegHit {
  /** Parameter along the first segment, 0..1. */
  s: number;
  /** Parameter along the second segment, 0..1. */
  t: number;
  point: Vec2;
}

/**
 * Proper segment-segment intersection. Returns null for parallel segments and
 * for hits outside either segment.
 *
 * `endpointSlack` widens the accepted parameter range slightly so that a
 * junction landing exactly on a polyline vertex is not missed by floating point
 * — without it, a spline endpoint that lands precisely on a sample point can
 * fall through the crack between two adjacent segments.
 */
export function segmentIntersect(
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  p4: Vec2,
  endpointSlack = 0,
): SegHit | null {
  const r = sub2(p2, p1);
  const s = sub2(p4, p3);
  const denom = cross2(r, s);
  if (Math.abs(denom) < 1e-12) return null; // parallel or degenerate

  const qp = sub2(p3, p1);
  const tParam = cross2(qp, s) / denom;
  const uParam = cross2(qp, r) / denom;

  const lo = -endpointSlack;
  const hi = 1 + endpointSlack;
  if (tParam < lo || tParam > hi || uParam < lo || uParam > hi) return null;

  return { s: tParam, t: uParam, point: add2(p1, scale2(r, tParam)) };
}

/**
 * Intersection of two infinite lines given as point + direction.
 * Used for junction corner construction, where the "corner" is where two road
 * edges would meet if they carried on through each other.
 */
export function lineIntersect(p1: Vec2, d1: Vec2, p2: Vec2, d2: Vec2): Vec2 | null {
  const denom = cross2(d1, d2);
  if (Math.abs(denom) < 1e-9) return null;
  const t = cross2(sub2(p2, p1), d2) / denom;
  return add2(p1, scale2(d1, t));
}

/** Closest point on segment [a,b] to p, plus the segment parameter. */
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { t: number; point: Vec2 } {
  const ab = sub2(b, a);
  const lenSq = dot2(ab, ab);
  if (lenSq < 1e-12) return { t: 0, point: clone2(a) };
  const t = clamp(dot2(sub2(p, a), ab) / lenSq, 0, 1);
  return { t, point: add2(a, scale2(ab, t)) };
}

/** Signed area; positive means counter-clockwise in (x, z) with atan2(z, x). */
export function polygonArea(pts: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j].x * pts[i].z - pts[i].x * pts[j].z;
  }
  return a * 0.5;
}
