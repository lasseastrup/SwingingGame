/**
 * Small polygon helpers for footprints in a building's own metres ({x, z}: x east, z south, as Storey's
 * footprints are). Storey accepts either winding; these keep whatever winding they are given.
 */
import type { XZ } from '../../vendor/storey/storey.js';

/** Twice the signed area (Storey's `area2`: positive for the lot contract's winding). */
export function area2(p: readonly XZ[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a.x * b.z - b.x * a.z;
  }
  return s;
}

/** The area centroid of a simple polygon given as [x, z] pairs. */
export function areaCentroid(p: readonly (readonly [number, number])[]): [number, number] {
  let a = 0;
  let cx = 0;
  let cz = 0;
  const [ox, oz] = p[0];
  for (let i = 0; i < p.length; i++) {
    const x0 = p[i][0] - ox, z0 = p[i][1] - oz;
    const x1 = p[(i + 1) % p.length][0] - ox, z1 = p[(i + 1) % p.length][1] - oz;
    const c = x0 * z1 - x1 * z0;
    a += c;
    cx += (x0 + x1) * c;
    cz += (z0 + z1) * c;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sz = 0;
    for (const q of p) {
      sx += q[0];
      sz += q[1];
    }
    return [sx / p.length, sz / p.length];
  }
  return [ox + cx / (3 * a), oz + cz / (3 * a)];
}

/**
 * Every edge moved outward by `d` (inward for negative d), each corner where its two moved edges meet. Edges
 * that a large inward move turns round are dropped and the rest met again, so a short cut corner disappears
 * rather than crossing over. Returns null when less than a triangle is left.
 */
export function offsetPolygon(poly: readonly XZ[], d: number): XZ[] | null {
  let p = poly.map((q) => ({ x: q.x, z: q.z }));
  for (let pass = 0; pass < poly.length; pass++) {
    if (p.length < 3) return null;
    const sg = area2(p) > 0 ? 1 : -1;
    const n = p.length;
    // Outward normal of edge i for this winding: (dz, -dx) when area2 > 0.
    const lines = p.map((a, i) => {
      const b = p[(i + 1) % n];
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
      const nx = sg * uz, nz = -sg * ux;
      return { ox: a.x + nx * d, oz: a.z + nz * d, ux, uz };
    });
    const out: XZ[] = [];
    for (let i = 0; i < n; i++) {
      const A = lines[(i - 1 + n) % n];
      const B = lines[i];
      const den = A.ux * B.uz - A.uz * B.ux;
      if (Math.abs(den) < 1e-9) {
        out.push({ x: B.ox, z: B.oz });
        continue;
      }
      const t = ((B.ox - A.ox) * B.uz - (B.oz - A.oz) * B.ux) / den;
      out.push({ x: A.ox + A.ux * t, z: A.oz + A.uz * t });
    }
    // An edge that now runs backwards collapsed: drop it (merge its two ends) and meet the rest again.
    const flipped: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = out[i];
      const b = out[(i + 1) % n];
      if ((b.x - a.x) * lines[i].ux + (b.z - a.z) * lines[i].uz <= 1e-6) flipped.push(i);
    }
    if (!flipped.length) return Math.abs(area2(out)) > 1e-6 && Math.sign(area2(out)) === Math.sign(area2(poly)) ? out : null;
    // Remove the collapsed edges from the original polygon (their start vertex) and offset again.
    const drop = new Set(flipped.map((i) => (i + 1) % n));
    p = p.filter((_, i) => !drop.has(i));
  }
  return null;
}

/**
 * The polygon with every edge shorter than `min` closed up by dropping one of its two corners: the convex one
 * that cuts off less, so the result stays inside the polygon. Insetting a lot whose corner was cut back a little
 * to clear the paving leaves a sliver of wall a few centimetres long, which Storey refuses (every edge 0.3 m or
 * more) and which keeps the lot from counting as a quad. Gives up on an edge between two reflex corners.
 */
export function dropShortEdges(poly: readonly XZ[], min: number): XZ[] {
  const p = poly.slice();
  const sg = area2(p) > 0 ? 1 : -1;
  while (p.length > 3) {
    const n = p.length;
    let edge = -1;
    let shortest = min;
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(p[(i + 1) % n].x - p[i].x, p[(i + 1) % n].z - p[i].z);
      if (l < shortest) {
        shortest = l;
        edge = i;
      }
    }
    if (edge < 0) break;
    let drop = -1;
    let cut = Infinity;
    for (const v of [edge, (edge + 1) % n]) {
      const a = p[(v + n - 1) % n], b = p[v], c = p[(v + 1) % n];
      // Twice the area of the triangle dropping corner v cuts off; negative (for this winding) at a reflex corner.
      const tri = ((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)) * sg;
      if (tri > -1e-9 && tri < cut) {
        cut = tri;
        drop = v;
      }
    }
    if (drop < 0) break;
    p.splice(drop, 1);
  }
  return p;
}

/** Whether every vertex of `inner` lies inside or on `outer` and no edges cross (a containment check). */
export function polygonInside(inner: readonly XZ[], outer: readonly XZ[], eps = 1e-6): boolean {
  for (const q of inner) if (!insideOrOn(outer, q.x, q.z, eps)) return false;
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i];
    const b = inner[(i + 1) % inner.length];
    for (let j = 0; j < outer.length; j++) {
      const c = outer[j];
      const e = outer[(j + 1) % outer.length];
      if (properCross(a, b, c, e, eps)) return false;
    }
  }
  return true;
}

function insideOrOn(poly: readonly XZ[], x: number, z: number, eps: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    // On an edge counts as inside.
    const dx = b.x - a.x, dz = b.z - a.z;
    const L2 = dx * dx + dz * dz;
    const t = L2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)) : 0;
    if (Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) <= eps) return true;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function properCross(a: XZ, b: XZ, c: XZ, d: XZ, eps: number): boolean {
  const o = (p: XZ, q: XZ, r: XZ) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

/** Interior angles in degrees (for the winding given). */
export function interiorAngles(p: readonly XZ[]): number[] {
  const sg = area2(p) > 0 ? 1 : -1;
  return p.map((v, i) => {
    const a = p[(i - 1 + p.length) % p.length];
    const c = p[(i + 1) % p.length];
    const ux = v.x - a.x, uz = v.z - a.z, wx = c.x - v.x, wz = c.z - v.z;
    const turn = Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz) * sg;
    return 180 - (turn * 180) / Math.PI;
  });
}

/** A polygon as a rectangle-like quad (four corners, every angle within `tol` degrees of square), or null. */
export function asQuad(p: readonly XZ[], tol = 12): [XZ, XZ, XZ, XZ] | null {
  if (p.length !== 4) return null;
  if (interiorAngles(p).some((a) => Math.abs(a - 90) > tol)) return null;
  return [p[0], p[1], p[2], p[3]];
}

/**
 * A point of a quad by its bilinear coordinates: s along edge 0 (q0 → q1), t from edge 0 toward the opposite
 * edge (q3 → q2). Shapes drawn in (s, t) keep straight edges wherever s or t is constant along them.
 */
export function bilerp(q: readonly [XZ, XZ, XZ, XZ], s: number, t: number): XZ {
  const ax = q[0].x + (q[1].x - q[0].x) * s, az = q[0].z + (q[1].z - q[0].z) * s;
  const bx = q[3].x + (q[2].x - q[3].x) * s, bz = q[3].z + (q[2].z - q[3].z) * s;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t };
}

/** The outline starting at vertex `i` (so edge i becomes edge 0). */
export function rotate<T>(p: readonly T[], i: number): T[] {
  const n = p.length;
  return p.map((_, j) => p[(i + j) % n]);
}
