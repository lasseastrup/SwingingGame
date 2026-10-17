/**
 * Re-mesh a flat polygonal surface (a junction apron, a lawn) into near-equilateral triangles of
 * about `cell` metres, keeping its boundary cut exactly the way `refine.ts` cuts every edge (into
 * `ceil(length / cell)` equal parts), so it still meets its neighbours point for point.
 *
 * The road generator paves a junction apron as a fan from the node, which is the right shape for
 * a flat apron and the wrong one to subdivide: refining a fan of thin wedges for bending gives
 * hundreds of slivers. A lattice of interior points kept clear of the boundary, triangulated by
 * Delaunay, covers the same polygon with about a third of the triangles, all well shaped.
 *
 * It refuses (returns null) rather than guess whenever the input is not one simple flat loop or
 * the triangulation does not reproduce every boundary segment and the polygon's area; the caller
 * then falls back to plain refinement.
 */
import { refineMesh, type FlatMesh } from './refine';

const EDGE_KEY = 67108864;

export function remeshFlat(mesh: FlatMesh, cell: number): FlatMesh | null {
  const pos = mesh.positions;
  const tri = mesh.indices;
  if (tri.length < 3) return null;

  // Flat: every vertex at one height.
  const y = pos[tri[0] * 3 + 1];
  for (let k = 0; k < tri.length; k++) if (Math.abs(pos[tri[k] * 3 + 1] - y) > 1e-6) return null;

  // Which way the triangles face (the sign of their area in x, z), which the output keeps.
  let area2 = 0;
  for (let k = 0; k < tri.length; k += 3) area2 += signedArea2(pos, tri[k], tri[k + 1], tri[k + 2]);
  if (Math.abs(area2) < 1e-9) return null;
  const facing = Math.sign(area2);

  // The boundary: edges used once, chained into one loop.
  const uses = new Map<number, number>();
  for (let k = 0; k < tri.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tri[k + e];
      const b = tri[k + ((e + 1) % 3)];
      const key = Math.min(a, b) * EDGE_KEY + Math.max(a, b);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const next = new Map<number, number>();
  for (let k = 0; k < tri.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tri[k + e];
      const b = tri[k + ((e + 1) % 3)];
      if (uses.get(Math.min(a, b) * EDGE_KEY + Math.max(a, b)) !== 1) continue;
      if (next.has(a)) return null; // a vertex where the boundary touches itself
      next.set(a, b);
    }
  }
  if (next.size < 3) return null;
  const start = next.keys().next().value as number;
  const loop: number[] = [start];
  for (let v = next.get(start)!; v !== start; v = next.get(v)!) {
    if (v === undefined || loop.length > next.size) return null;
    loop.push(v);
  }
  if (loop.length !== next.size) return null; // more than one loop: a hole, or two pieces

  // The boundary cut as `refine.ts` cuts it, as a ring of 2D points.
  const ring: number[] = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const ax = pos[a * 3], az = pos[a * 3 + 2], bx = pos[b * 3], bz = pos[b * 3 + 2];
    const len = Math.hypot(bx - ax, bz - az);
    const n = len <= cell * (1 + 1e-6) ? 1 : Math.ceil(len / cell - 1e-6);
    // Cut from the lower vertex index, exactly as `refine.ts` does, so the points coincide.
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    ring.push(ax, az);
    for (let k = 1; k < n; k++) {
      const f = (a === lo ? k : n - k) / n;
      ring.push(pos[lo * 3] + (pos[hi * 3] - pos[lo * 3]) * f, pos[lo * 3 + 2] + (pos[hi * 3 + 2] - pos[lo * 3 + 2]) * f);
    }
  }
  const boundaryCount = ring.length / 2;

  // Interior points: a triangular lattice, kept clear of the boundary so no sliver forms there.
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    minX = Math.min(minX, ring[i]); maxX = Math.max(maxX, ring[i]);
    minZ = Math.min(minZ, ring[i + 1]); maxZ = Math.max(maxZ, ring[i + 1]);
  }
  const spacing = cell * 1.1;
  const rowGap = (spacing * Math.sqrt(3)) / 2;
  const clear2 = (0.6 * cell) ** 2;
  const pts = ring.slice();
  let row = 0;
  for (let z = minZ + rowGap / 2; z < maxZ; z += rowGap, row++) {
    for (let x = minX + ((row & 1) * spacing) / 2 + spacing / 4; x < maxX; x += spacing) {
      // A whisker of deterministic jitter, so lattice points are never exactly cocircular.
      const jx = x + ((((row * 73856093) ^ Math.round(x * 19.349663)) & 1023) / 1023 - 0.5) * spacing * 0.02;
      const jz = z + ((((row * 83492791) ^ Math.round(x * 31.7)) & 1023) / 1023 - 0.5) * spacing * 0.02;
      if (!insideRing(ring, jx, jz)) continue;
      if (nearRing(ring, jx, jz) < clear2) continue;
      pts.push(jx, jz);
    }
  }

  const triangles = delaunay(pts);
  const kept: number[] = [];
  let keptArea2 = 0;
  for (let k = 0; k < triangles.length; k += 3) {
    const a = triangles[k], b = triangles[k + 1], c = triangles[k + 2];
    const cx = (pts[a * 2] + pts[b * 2] + pts[c * 2]) / 3;
    const cz = (pts[a * 2 + 1] + pts[b * 2 + 1] + pts[c * 2 + 1]) / 3;
    if (!insideRing(ring, cx, cz)) continue;
    const s = (pts[b * 2] - pts[a * 2]) * (pts[c * 2 + 1] - pts[a * 2 + 1]) - (pts[c * 2] - pts[a * 2]) * (pts[b * 2 + 1] - pts[a * 2 + 1]);
    if (Math.abs(s) < 1e-10) continue;
    keptArea2 += Math.abs(s);
    if (Math.sign(s) === facing) kept.push(a, b, c);
    else kept.push(a, c, b);
  }

  // Every boundary segment must be an edge of the result, and the area must be the polygon's.
  const edges = new Set<number>();
  for (let k = 0; k < kept.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = kept[k + e], b = kept[k + ((e + 1) % 3)];
      edges.add(Math.min(a, b) * EDGE_KEY + Math.max(a, b));
    }
  }
  for (let i = 0; i < boundaryCount; i++) {
    const a = i, b = (i + 1) % boundaryCount;
    if (!edges.has(Math.min(a, b) * EDGE_KEY + Math.max(a, b))) return null;
  }
  if (Math.abs(keptArea2 - Math.abs(area2)) > 1e-6 * Math.abs(area2) + 1e-6) return null;

  const positions: number[] = [];
  for (let i = 0; i < pts.length; i += 2) positions.push(pts[i], y, pts[i + 1]);
  // Anything the lattice left a little long (near awkward corners) is cut like any interior edge.
  return refineMesh({ positions, indices: kept }, cell * Math.SQRT2, { quads: false });
}

function signedArea2(pos: number[], a: number, b: number, c: number): number {
  return (pos[b * 3] - pos[a * 3]) * (pos[c * 3 + 2] - pos[a * 3 + 2]) - (pos[c * 3] - pos[a * 3]) * (pos[b * 3 + 2] - pos[a * 3 + 2]);
}

function insideRing(ring: number[], x: number, z: number): boolean {
  let inside = false;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i * 2], zi = ring[i * 2 + 1], xj = ring[j * 2], zj = ring[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Squared distance from a point to the nearest point of the ring. */
function nearRing(ring: number[], x: number, z: number): number {
  let best = Infinity;
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = ring[i * 2], az = ring[i * 2 + 1];
    const bx = ring[((i + 1) % n) * 2], bz = ring[((i + 1) % n) * 2 + 1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const ex = ax + dx * t - x, ez = az + dz * t - z;
    const d = ex * ex + ez * ez;
    if (d < best) best = d;
  }
  return best;
}

/**
 * Bowyer–Watson Delaunay triangulation of 2D points (x, z pairs), as index triples. Quadratic, which
 * is fine for the hundred or two points of an apron or a lawn tile; everything lives in typed
 * arrays, compacted in place, so it makes almost no garbage.
 */
export function delaunay(pts: number[]): number[] {
  const n = pts.length / 2;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, pts[i * 2]); maxX = Math.max(maxX, pts[i * 2]);
    minZ = Math.min(minZ, pts[i * 2 + 1]); maxZ = Math.max(maxZ, pts[i * 2 + 1]);
  }
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  const mx = (minX + maxX) / 2, mz = (minZ + maxZ) / 2;
  const P = new Float64Array(pts.length + 6);
  P.set(pts);
  P.set([mx - 20 * span, mz - span, mx, mz + 20 * span, mx + 20 * span, mz - span], pts.length);

  // Up to 2n + 1 triangles at any time, plus room for one cavity's worth while it is re-filled.
  const cap = 2 * (n + 3) + 64;
  let tri = new Int32Array(cap * 3);
  let circ = new Float64Array(cap * 3);
  let count = 0;
  const add = (a: number, b: number, c: number) => {
    if (count >= tri.length / 3) {
      const t2 = new Int32Array(tri.length * 2);
      t2.set(tri);
      tri = t2;
      const c2 = new Float64Array(circ.length * 2);
      c2.set(circ);
      circ = c2;
    }
    tri[count * 3] = a;
    tri[count * 3 + 1] = b;
    tri[count * 3 + 2] = c;
    circumcircle(P, a, b, c, circ, count * 3);
    count++;
  };
  add(n, n + 1, n + 2);

  const edgeA: number[] = [];
  const edgeB: number[] = [];
  for (let p = 0; p < n; p++) {
    const px = P[p * 2], pz = P[p * 2 + 1];
    edgeA.length = 0;
    edgeB.length = 0;
    // Remove every triangle whose circumcircle holds the point, collecting their edges; an edge
    // seen twice is inside the cavity and cancels.
    let w = 0;
    for (let t = 0; t < count; t++) {
      const dx = px - circ[t * 3], dz = pz - circ[t * 3 + 1];
      if (dx * dx + dz * dz < circ[t * 3 + 2]) {
        for (let e = 0; e < 3; e++) {
          const a = tri[t * 3 + e], b = tri[t * 3 + ((e + 1) % 3)];
          let found = -1;
          for (let k = 0; k < edgeA.length; k++) {
            if (edgeA[k] === b && edgeB[k] === a) {
              found = k;
              break;
            }
          }
          if (found >= 0) {
            edgeA[found] = edgeA[edgeA.length - 1];
            edgeB[found] = edgeB[edgeB.length - 1];
            edgeA.pop();
            edgeB.pop();
          } else {
            edgeA.push(a);
            edgeB.push(b);
          }
        }
      } else {
        if (w !== t) {
          tri[w * 3] = tri[t * 3]; tri[w * 3 + 1] = tri[t * 3 + 1]; tri[w * 3 + 2] = tri[t * 3 + 2];
          circ[w * 3] = circ[t * 3]; circ[w * 3 + 1] = circ[t * 3 + 1]; circ[w * 3 + 2] = circ[t * 3 + 2];
        }
        w++;
      }
    }
    count = w;
    for (let k = 0; k < edgeA.length; k++) add(edgeA[k], edgeB[k], p);
  }
  const out: number[] = [];
  for (let t = 0; t < count; t++) {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    if (a >= n || b >= n || c >= n) continue;
    out.push(a, b, c);
  }
  return out;
}

function circumcircle(P: Float64Array, a: number, b: number, c: number, out: Float64Array, o: number): void {
  const ax = P[a * 2], az = P[a * 2 + 1];
  const bx = P[b * 2] - ax, bz = P[b * 2 + 1] - az;
  const cx = P[c * 2] - ax, cz = P[c * 2 + 1] - az;
  const d = 2 * (bx * cz - bz * cx);
  if (Math.abs(d) < 1e-18) {
    out[o] = ax;
    out[o + 1] = az;
    out[o + 2] = Infinity;
    return;
  }
  const b2 = bx * bx + bz * bz;
  const c2 = cx * cx + cz * cz;
  const ux = (cz * b2 - bz * c2) / d;
  const uz = (bx * c2 - cx * b2) / d;
  out[o] = ax + ux;
  out[o + 1] = az + uz;
  out[o + 2] = ux * ux + uz * uz;
}
