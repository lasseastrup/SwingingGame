/**
 * Small polygon tools for the layout, in chart metres. Polygons are `Point2[]` with a positive
 * shoelace area (the contract's orientation, `contracts/city.ts`): walking the outline, the inside
 * is on the left, so an edge a → b has its inward normal at (−dz, dx).
 *
 * **The same city everywhere.** Sines, arctangents and `Math.hypot` may end in another last bit in another
 * JavaScript engine. That is no matter as long as nothing is decided by it; but the city is full of equal sides,
 * and the one of two equals that is "longer" by a rounding error would put other houses on everybody's planet
 * than the ones the tests and the bots know. So whatever is closer than `SAME` counts as equal, and the first of
 * equals wins (tests/roads/engines.test.ts).
 */
import { shoelace2, type Point2 } from '../../contracts/city';

export type Polygon = Point2[];

/** Lengths and distances (m), and angles (degrees), closer than this are equal. */
export const SAME = 1e-6;

/** A length (or an area, or an angle) in whole steps, to put things in order by: equals stay in the order they are in. */
export function steps(x: number): number {
  return Math.round(x / SAME);
}

/** Which side of a line a point is on, from its distance: 1 inside, −1 outside, 0 on it. */
export function sideOf(d: number): -1 | 0 | 1 {
  return d > SAME ? 1 : d < -SAME ? -1 : 0;
}

export function area(p: Polygon): number {
  return shoelace2(p) / 2;
}

export function centroid(p: Polygon): Point2 {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, z0] = p[i];
    const [x1, z1] = p[(i + 1) % p.length];
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  if (Math.abs(a) < 1e-12) {
    let sx = 0, sz = 0;
    for (const [x, z] of p) { sx += x; sz += z; }
    return [sx / p.length, sz / p.length];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

/** Keep the part of a polygon where nx·x + nz·z ≥ c (Sutherland–Hodgman against one line). */
export function clipHalfPlane(p: Polygon, nx: number, nz: number, c: number): Polygon {
  const out: Polygon = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const da = nx * a[0] + nz * a[1] - c;
    const db = nx * b[0] + nz * b[1] - c;
    const sa = sideOf(da);
    if (sa >= 0) out.push(a);
    if (sa * sideOf(db) < 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** The inward unit normal of edge i (from vertex i to vertex i + 1). */
export function inwardNormal(p: Polygon, i: number): [number, number] {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  return [-dz / l, dx / l];
}

/** Clip a polygon to the inside of edge i's line moved inward by `d`. */
export function clipInsideEdge(p: Polygon, edge: Polygon, i: number, d: number): Polygon {
  const [nx, nz] = inwardNormal(edge, i);
  const a = edge[i];
  return clipHalfPlane(p, nx, nz, nx * a[0] + nz * a[1] + d);
}

/** A convex polygon moved inward by `d` on every side (empty if nothing is left). */
export function insetConvex(p: Polygon, d: number): Polygon {
  let out = p;
  for (let i = 0; i < p.length && out.length >= 3; i++) out = clipInsideEdge(out, p, i, d);
  return out.length >= 3 && area(out) > 1e-6 ? out : [];
}

/** Interior angle at vertex i, in degrees (reflex angles come out over 180). */
export function interiorAngle(p: Polygon, i: number): number {
  const n = p.length;
  const prev = p[(i + n - 1) % n];
  const cur = p[i];
  const next = p[(i + 1) % n];
  const ax = prev[0] - cur[0], az = prev[1] - cur[1];
  const bx = next[0] - cur[0], bz = next[1] - cur[1];
  // Positive orientation: the turn from the outgoing edge back to the incoming one, counter-clockwise
  // in (x, z), is the interior angle.
  let ang = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  ang = -ang;
  if (ang < 0) ang += 2 * Math.PI;
  return (ang * 180) / Math.PI;
}

export function edgeLength(p: Polygon, i: number): number {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/**
 * Drop vertices closer than `minEdge` to the one before, and vertices where the outline runs straight
 * on (within `straightDeg`), so every edge is real.
 */
export function cleanPolygon(p: Polygon, minEdge = 0.3, straightDeg = 0.5): Polygon {
  let out = p.slice();
  for (let pass = 0; pass < 4; pass++) {
    const next: Polygon = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const b = next[next.length - 1];
      if (b && Math.hypot(a[0] - b[0], a[1] - b[1]) < minEdge) continue;
      next.push(a);
    }
    while (next.length > 2) {
      const f = next[0];
      const l = next[next.length - 1];
      if (Math.hypot(f[0] - l[0], f[1] - l[1]) < minEdge) next.pop();
      else break;
    }
    const straight: Polygon = [];
    for (let i = 0; i < next.length; i++) {
      const ang = interiorAngle(next, i);
      if (Math.abs(ang - 180) < straightDeg) continue;
      straight.push(next[i]);
    }
    const changed = straight.length !== out.length;
    out = straight;
    if (!changed || out.length < 3) break;
  }
  return out;
}

/** Contract checks for a lot outline (positive area, edges ≥ 0.3 m, no angle under `minAngle`). */
export function validOutline(p: Polygon, minAngle = 70): boolean {
  if (p.length < 3 || shoelace2(p) <= 0) return false;
  for (let i = 0; i < p.length; i++) {
    if (edgeLength(p, i) < 0.3) return false;
    if (interiorAngle(p, i) < minAngle) return false;
  }
  return simple(p);
}

/** The narrowest a convex polygon is: over its edges, the least of the furthest any corner stands from one. */
export function minWidth(p: Polygon): number {
  let w = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [ax, az] = p[i];
    const [bx, bz] = p[(i + 1) % p.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-9) continue;
    let far = 0;
    for (const [x, z] of p) far = Math.max(far, Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / l);
    w = Math.min(w, far);
  }
  return w;
}

/** No two non-adjacent edges cross. */
export function simple(p: Polygon): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsCross(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false;
    }
  }
  return true;
}

function segmentsCross(a: Point2, b: Point2, c: Point2, d: Point2): boolean {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function orient(a: Point2, b: Point2, c: Point2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/**
 * Whether a point is inside a polygon (even–odd). Points on the border itself are common (the middle of a street
 * between two districts, the edge of a yard), and there the rounding would decide: so the point is moved a hair
 * first, to the same side everywhere.
 */
export function contains(p: Polygon, x: number, z: number): boolean {
  x += 1.3 * SAME;
  z += 0.7 * SAME;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Squared distance between segments ab and cd. */
export function segmentDistance2(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
  if (segmentsCross([ax, az], [bx, bz], [cx, cz], [dx, dz])) return 0;
  return Math.min(
    pointSegment2(ax, az, cx, cz, dx, dz),
    pointSegment2(bx, bz, cx, cz, dx, dz),
    pointSegment2(cx, cz, ax, az, bx, bz),
    pointSegment2(dx, dz, ax, az, bx, bz),
  );
}

export function pointSegment2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const ex = ax + dx * t - px, ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

/** Translate a polygon. */
export function shifted(p: Polygon, dx: number, dz = 0): Polygon {
  return p.map(([x, z]) => [x + dx, z + dz] as Point2);
}

/**
 * Cut a convex polygon into convex tiles of at most `maxArea`, halving across the longer side of
 * its bounding box each time. Neighbouring tiles share their cut exactly, so meshes made of them
 * meet point for point.
 */
export function tileConvex(p: Polygon, maxArea: number): Polygon[] {
  if (p.length < 3) return [];
  if (area(p) <= maxArea) return [p];
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of p) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const alongX = maxX - minX >= maxZ - minZ;
  const mid = alongX ? (minX + maxX) / 2 : (minZ + maxZ) / 2;
  const [nx, nz] = alongX ? [1, 0] : [0, 1];
  const a = clipHalfPlane(p, nx, nz, mid);
  const b = clipHalfPlane(p, -nx, -nz, -mid);
  return [...tileConvex(a, maxArea), ...tileConvex(b, maxArea)];
}
