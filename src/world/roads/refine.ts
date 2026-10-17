/**
 * Subdivide flat road geometry before it is bent onto the planet (DESIGN §15.3: roads are
 * subdivided to 2.5 m or less while flat, then bent vertex by vertex).
 *
 * **The rule is per edge.** An edge longer than `cell` is cut into `ceil(length / cell)` equal
 * parts, and whether and where an edge is cut depends on nothing but that edge. Two triangles that
 * share an edge therefore cut it at the same points and stay joined; two pieces that merely meet
 * along the same segment (neighbouring strips of a road, which do not share vertices) cut it at
 * the same positions. Where pieces meet with different vertices along a line (a road's gate
 * against a junction's apron: a T-junction), every boundary edge is still at most `cell` long, so
 * after bending the two sides can part by no more than the sag of one such chord, L²/(8R):
 * 1.1 mm for 2.5 m on the 700 m planet.
 *
 * **Quads become grids.** The road generator lays strips as quads (two triangles sharing a
 * diagonal, emitted back to back). A quad whose opposite sides are cut into the same numbers of
 * parts is re-laid as a grid of cells no bigger than `cell` × `cell`, each split along its shorter
 * diagonal: the diagonals are interior, never shared with another piece, and at most `cell`·√2
 * (3.5 mm of sag for 2.5 m). Splitting those diagonals too would roughly triple the paving's
 * triangles for a millimetre of fidelity nobody can see.
 *
 * **Other triangles are re-tiled**, by how many of their edges were cut:
 * - one: a fan from the opposite corner, whose two edges were short enough already;
 * - two: a zipper between the two cut edges from the corner they share, closing on the uncut edge;
 * - three: a fan from the centroid, whose spokes are cut in the next round.
 * Rounds repeat until no edge of these is longer than `cell` (two or three on road geometry).
 */

export interface FlatMesh {
  /** x, y, z per vertex (chart metres). Plain numbers: chart x runs to ~5 km, past float32 comfort. */
  positions: number[];
  /** Three vertex indices per triangle. */
  indices: number[];
}

const EDGE_KEY = 67108864; // 2^26: vertex counts stay far below this per mesh
const SLACK = 1e-6;

interface Splits {
  map: Map<number, number>;
  runs: number[][];
}

export interface RefineOptions {
  /** Grid recognised quads (default true). Off, every edge longer than `cell` is cut. */
  quads?: boolean;
  maxRounds?: number;
}

export function refineMesh(mesh: FlatMesh, cell: number, options: RefineOptions = {}): FlatMesh {
  const pos = mesh.positions;
  const quads = options.quads ?? true;
  const maxRounds = options.maxRounds ?? 16;
  const tri = quads ? collapseFans(pos, mesh.indices) : mesh.indices;
  const splits: Splits = { map: new Map(), runs: [] };
  const out: number[] = [];
  let loose: number[] = [];

  // Quads first: two triangles back to back that make one, either the way `GeoBuilder.quad` emits
  // them, (a, b, d) then (b, c, d), or as a fan pair, (a, b, c) then (a, c, d).
  let t = 0;
  while (t < tri.length) {
    if (quads && t + 5 < tri.length) {
      let quad: [number, number, number, number] | null = null;
      if (tri[t + 3] === tri[t + 1] && tri[t + 5] === tri[t + 2]) quad = [tri[t], tri[t + 1], tri[t + 4], tri[t + 2]];
      else if (tri[t + 3] === tri[t] && tri[t + 4] === tri[t + 2]) quad = [tri[t], tri[t + 1], tri[t + 2], tri[t + 5]];
      if (quad) {
        const [a, b, c, d] = quad;
        if (a !== c && b !== d && convexQuad(pos, a, b, c, d) && gridQuad(pos, splits, cell, a, b, c, d, out)) {
          t += 6;
          continue;
        }
      }
    }
    loose.push(tri[t], tri[t + 1], tri[t + 2]);
    t += 3;
  }

  // Then everything else, in rounds, sharing the cuts the quads already made.
  for (let round = 0; round < maxRounds && loose.length > 0; round++) {
    const fresh = splitAll(pos, splits, cell, loose);
    if (!fresh && round > 0) break;
    const next: number[] = [];
    let changed = false;
    for (let k = 0; k < loose.length; k += 3) {
      const v0 = loose[k], v1 = loose[k + 1], v2 = loose[k + 2];
      const c0 = chain(splits, v0, v1);
      const c1 = chain(splits, v1, v2);
      const c2 = chain(splits, v2, v0);
      const cut = (c0 ? 1 : 0) + (c1 ? 1 : 0) + (c2 ? 1 : 0);
      if (cut === 0) {
        out.push(v0, v1, v2);
        continue;
      }
      changed = true;
      if (cut === 1) {
        if (c0) fan(c0, v2, next);
        else if (c1) fan(c1, v0, next);
        else fan(c2!, v1, next);
      } else if (cut === 2) {
        if (!c1) zipper(c0!, reversed(c2!), pos, next);
        else if (!c2) zipper(c1, reversed(c0!), pos, next);
        else zipper(c2, reversed(c1), pos, next);
      } else {
        const g = pos.length / 3;
        pos.push(
          (pos[v0 * 3] + pos[v1 * 3] + pos[v2 * 3]) / 3,
          (pos[v0 * 3 + 1] + pos[v1 * 3 + 1] + pos[v2 * 3 + 1]) / 3,
          (pos[v0 * 3 + 2] + pos[v1 * 3 + 2] + pos[v2 * 3 + 2]) / 3,
        );
        const ring = [...c0!.slice(0, -1), ...c1!.slice(0, -1), ...c2!.slice(0, -1)];
        for (let r = 0; r < ring.length; r++) next.push(ring[r], ring[(r + 1) % ring.length], g);
      }
    }
    loose = next;
    if (!changed) break;
  }
  for (let k = 0; k < loose.length; k++) out.push(loose[k]);
  return { positions: pos, indices: out };
}

/**
 * Replace each run of fan triangles over a straight rim by one triangle.
 *
 * Where a road meets a junction the road generator keeps every slot of its cross-section on the end
 * station and fans the next step of carriageway over them, from the far corner: a dozen triangles
 * a few metres long and up to fifteen across, which is the worst possible shape to subdivide. On a
 * flat road those slots lie on one straight line, so the fan is one triangle drawn as many; the
 * slots between its ends are used by nothing else (each strip has its own vertices) and can go. The
 * one triangle then pairs with the step's other triangle into a quad and is gridded like the rest.
 */
function collapseFans(pos: number[], tri: number[]): number[] {
  const uses = new Map<number, number>();
  for (let k = 0; k < tri.length; k++) uses.set(tri[k], (uses.get(tri[k]) ?? 0) + 1);
  const out: number[] = [];
  let t = 0;
  while (t < tri.length) {
    // A run of triangles (apex, r_j, r_j+1) with the same apex and a continuous rim.
    const apex = tri[t];
    let end = t + 3;
    while (end < tri.length && tri[end] === apex && tri[end + 1] === tri[end - 1]) end += 3;
    if (end - t < 6) {
      out.push(tri[t], tri[t + 1], tri[t + 2]);
      t += 3;
      continue;
    }
    // Rim r_0..r_m; walk it and merge every maximal straight stretch whose inner points are free.
    const rim: number[] = [tri[t + 1]];
    for (let k = t; k < end; k += 3) rim.push(tri[k + 2]);
    let i = 0;
    while (i < rim.length - 1) {
      let j = i + 1;
      while (j + 1 < rim.length && collinear(pos, rim[i], rim[j], rim[j + 1]) && uses.get(rim[j]) === 2) j++;
      out.push(apex, rim[i], rim[j]);
      i = j;
    }
    t = end;
  }
  return out;
}

/** Whether b lies on the line a–c, between them, within a micrometre. */
function collinear(pos: number[], a: number, b: number, c: number): boolean {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
  const ux = pos[c * 3] - ax, uy = pos[c * 3 + 1] - ay, uz = pos[c * 3 + 2] - az;
  const vx = pos[b * 3] - ax, vy = pos[b * 3 + 1] - ay, vz = pos[b * 3 + 2] - az;
  const l2 = ux * ux + uy * uy + uz * uz;
  if (l2 < 1e-12) return false;
  const f = (vx * ux + vy * uy + vz * uz) / l2;
  if (f <= 0 || f >= 1) return false;
  const ex = vx - ux * f, ey = vy - uy * f, ez = vz - uz * f;
  return ex * ex + ey * ey + ez * ez < 1e-12;
}

/** Number of parts an edge of this length is cut into. */
function partsFor(len: number, cell: number): number {
  return len <= cell * (1 + SLACK) ? 1 : Math.ceil(len / cell - SLACK);
}

/** Cut an edge if it needs it (once); return how many parts it has. */
function ensureSplit(pos: number[], splits: Splits, cell: number, a: number, b: number): number {
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  const key = lo * EDGE_KEY + hi;
  const known = splits.map.get(key);
  if (known !== undefined) return splits.runs[known].length + 1;
  const dx = pos[hi * 3] - pos[lo * 3];
  const dy = pos[hi * 3 + 1] - pos[lo * 3 + 1];
  const dz = pos[hi * 3 + 2] - pos[lo * 3 + 2];
  const n = partsFor(Math.sqrt(dx * dx + dy * dy + dz * dz), cell);
  if (n === 1) return 1;
  const run: number[] = [];
  for (let k = 1; k < n; k++) {
    const f = k / n;
    run.push(pos.length / 3);
    pos.push(pos[lo * 3] + dx * f, pos[lo * 3 + 1] + dy * f, pos[lo * 3 + 2] + dz * f);
  }
  splits.map.set(key, splits.runs.length);
  splits.runs.push(run);
  return n;
}

/** Cut every edge of a triangle list that needs it; true if anything new was cut. */
function splitAll(pos: number[], splits: Splits, cell: number, tri: number[]): boolean {
  const before = splits.runs.length;
  for (let k = 0; k < tri.length; k += 3) {
    ensureSplit(pos, splits, cell, tri[k], tri[k + 1]);
    ensureSplit(pos, splits, cell, tri[k + 1], tri[k + 2]);
    ensureSplit(pos, splits, cell, tri[k + 2], tri[k]);
  }
  return splits.runs.length > before;
}

/** The points along edge a→b, both ends included, or null if it is not cut. */
function chain(splits: Splits, a: number, b: number): number[] | null {
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  const r = splits.map.get(lo * EDGE_KEY + hi);
  if (r === undefined) return null;
  const run = splits.runs[r];
  const pts = [a];
  if (a === lo) for (let k = 0; k < run.length; k++) pts.push(run[k]);
  else for (let k = run.length - 1; k >= 0; k--) pts.push(run[k]);
  pts.push(b);
  return pts;
}

/**
 * Lay a quad out as a grid, if its opposite sides are cut alike; false (and nothing emitted) if not.
 * Corners a, b, c, d in winding order; the grid keeps that winding.
 */
function gridQuad(
  pos: number[],
  splits: Splits,
  cell: number,
  a: number,
  b: number,
  c: number,
  d: number,
  out: number[],
): boolean {
  const nu = ensureSplit(pos, splits, cell, a, b);
  const nv = ensureSplit(pos, splits, cell, b, c);
  if (ensureSplit(pos, splits, cell, d, c) !== nu || ensureSplit(pos, splits, cell, a, d) !== nv) return false;
  if (nu === 1 && nv === 1) {
    cellTriangles(pos, a, b, c, d, out);
    return true;
  }
  const bottom = chain(splits, a, b) ?? [a, b];
  const top = chain(splits, d, c) ?? [d, c];
  const left = chain(splits, a, d) ?? [a, d];
  const right = chain(splits, b, c) ?? [b, c];
  // Grid of vertex indices: rows j = 0..nv (bottom to top), columns i = 0..nu (left to right).
  const grid: number[][] = [bottom];
  for (let j = 1; j < nv; j++) {
    const row: number[] = [left[j]];
    const f = j / nv;
    for (let i = 1; i < nu; i++) {
      const p = bottom[i] * 3;
      const q = top[i] * 3;
      row.push(pos.length / 3);
      pos.push(pos[p] + (pos[q] - pos[p]) * f, pos[p + 1] + (pos[q + 1] - pos[p + 1]) * f, pos[p + 2] + (pos[q + 2] - pos[p + 2]) * f);
    }
    row.push(right[j]);
    grid.push(row);
  }
  grid.push(top);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      cellTriangles(pos, grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i], out);
    }
  }
  return true;
}

/** Two triangles for a cell (p, q, r, s in winding order), split along the shorter diagonal. */
function cellTriangles(pos: number[], p: number, q: number, r: number, s: number, out: number[]): void {
  if (dist2(pos, p, r) <= dist2(pos, q, s)) out.push(p, q, r, p, r, s);
  else out.push(p, q, s, q, r, s);
}

function dist2(pos: number[], a: number, b: number): number {
  const dx = pos[a * 3] - pos[b * 3];
  const dy = pos[a * 3 + 1] - pos[b * 3 + 1];
  const dz = pos[a * 3 + 2] - pos[b * 3 + 2];
  return dx * dx + dy * dy + dz * dz;
}

/** Whether a, b, c, d (in order) is a planar-enough convex quad that both diagonals split cleanly. */
function convexQuad(pos: number[], a: number, b: number, c: number, d: number): boolean {
  const n1 = normal(pos, a, b, d);
  const n2 = normal(pos, b, c, d);
  const n3 = normal(pos, a, b, c);
  const n4 = normal(pos, a, c, d);
  const len = Math.hypot(n1[0], n1[1], n1[2]);
  if (len < 1e-12) return false;
  const dot = (m: number[]) => (m[0] * n1[0] + m[1] * n1[1] + m[2] * n1[2]) / (len * Math.hypot(m[0], m[1], m[2]) || 1);
  return dot(n2) > 0.98 && dot(n3) > 0.98 && dot(n4) > 0.98;
}

function normal(pos: number[], a: number, b: number, c: number): number[] {
  const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
  const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

/** Triangles (p_i, p_{i+1}, apex) along a cut edge, in the winding of (start, end, apex). */
function fan(pts: number[], apex: number, out: number[]): void {
  for (let k = 0; k + 1 < pts.length; k++) out.push(pts[k], pts[k + 1], apex);
}

function reversed(pts: number[]): number[] {
  return pts.slice().reverse();
}

/**
 * Tile the wedge between two chains that start at the same corner (X toward the triangle's second
 * corner, Y toward its third), choosing at each step the shorter rung, so the rungs grow evenly
 * toward the closing edge.
 */
function zipper(x: number[], y: number[], pos: number[], out: number[]): void {
  let i = 1;
  let j = 1;
  out.push(x[0], x[1], y[1]);
  while (i < x.length - 1 || j < y.length - 1) {
    const advanceX = j >= y.length - 1 || (i < x.length - 1 && dist2(pos, x[i + 1], y[j]) <= dist2(pos, x[i], y[j + 1]));
    if (advanceX) {
      out.push(x[i], x[i + 1], y[j]);
      i += 1;
    } else {
      out.push(x[i], y[j + 1], y[j]);
      j += 1;
    }
  }
}

/** Edge length statistics of a mesh, for tests and reports. */
export function edgeStats(mesh: FlatMesh): { longest: number; count: number } {
  const { positions: p, indices: t } = mesh;
  let worst = 0;
  for (let k = 0; k < t.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = t[k + e] * 3;
      const b = t[k + ((e + 1) % 3)] * 3;
      const l = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
      if (l > worst) worst = l;
    }
  }
  return { longest: worst, count: t.length / 3 };
}
