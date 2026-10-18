/**
 * The terrain and the sea cut into patches, so a frame draws only the patches that can be seen
 * (DESIGN §15.7: "each cell and chunk is horizon- and frustum-culled").
 *
 * Tiny Planet draws its terrain as one mesh of the whole planet: 288k triangles in every frame,
 * though from a street or a roof most of the planet is behind the horizon or behind the camera.
 * Here every triangle goes into the patch its centroid's direction falls in: a cell of an
 * equal-angle cube map, 6 × n × n cells round the sphere (about 120 m across for n = 8). The
 * render index lists each patch's triangles together, the patches in Hilbert order within each cube
 * face, so the patches in view lie in a few runs of the index and each run is one draw.
 *
 * Only what is drawn changes: the simulation's collider, the ground lookup and the props keep the
 * mesh's own index (`MeshData.indices`), which this leaves as it is. Plain typed arrays, built in
 * the planet worker and transferred.
 */

export interface PatchIndex {
  /** The source triangles' vertex indices, reordered patch by patch. */
  index: Uint32Array;
  /** Per patch, in index order: its first entry in `index` and its number of entries. */
  start: Uint32Array;
  count: Uint32Array;
  /** Per patch, a bounding sphere in mesh units: x, y, z, radius. */
  spheres: Float32Array;
}

/** Cells per cube-face edge: a power of two (the Hilbert order). 8 gives 384 patches. */
export const PATCH_GRID = 8;

/**
 * Patches over `indices` (triangles of `positions`). `keep(a, b, c)` selects triangles (the sea's
 * subset of the terrain); `radius`, when given, puts every vertex at that distance from the centre
 * for the bounding spheres (the ocean's shader moves its vertices onto the sea's sphere).
 */
export function buildPatchIndex(
  positions: Float32Array,
  indices: Uint32Array,
  options: { grid?: number; keep?: (a: number, b: number, c: number) => boolean; radius?: number } = {},
): PatchIndex {
  const n = options.grid ?? PATCH_GRID;
  const keep = options.keep;
  const cells = 6 * n * n;
  const tris = indices.length / 3;
  const cellOf = new Int32Array(tris);
  const counts = new Uint32Array(cells);
  const order = hilbertOrder(n);
  const P = positions;
  for (let t = 0; t < tris; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    if (keep && !keep(a, b, c)) {
      cellOf[t] = -1;
      continue;
    }
    const x = P[a * 3] + P[b * 3] + P[c * 3];
    const y = P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1];
    const z = P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2];
    const cell = cubeCell(x, y, z, n, order);
    cellOf[t] = cell;
    counts[cell]++;
  }
  // Patches in cell order (face by face, Hilbert within a face), empty cells left out.
  const used: number[] = [];
  for (let c = 0; c < cells; c++) if (counts[c] > 0) used.push(c);
  const patchOf = new Int32Array(cells).fill(-1);
  used.forEach((c, p) => (patchOf[c] = p));
  const start = new Uint32Array(used.length);
  const count = new Uint32Array(used.length);
  let total = 0;
  used.forEach((c, p) => {
    start[p] = total;
    count[p] = counts[c] * 3;
    total += counts[c] * 3;
  });
  const index = new Uint32Array(total);
  const fill = Uint32Array.from(start);
  for (let t = 0; t < tris; t++) {
    const cell = cellOf[t];
    if (cell < 0) continue;
    const p = patchOf[cell];
    const o = fill[p];
    index[o] = indices[t * 3];
    index[o + 1] = indices[t * 3 + 1];
    index[o + 2] = indices[t * 3 + 2];
    fill[p] = o + 3;
  }
  return { index, start, count, spheres: patchSpheres(positions, index, start, count, options.radius) };
}

/** Bounding spheres of the patches: the centre of each one's box, and its farthest vertex. */
function patchSpheres(P: Float32Array, index: Uint32Array, start: Uint32Array, count: Uint32Array, radius?: number): Float32Array {
  const out = new Float32Array(start.length * 4);
  const at = (v: number, k: number): number => {
    if (radius === undefined) return P[v * 3 + k];
    const l = Math.hypot(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) || 1;
    return (P[v * 3 + k] / l) * radius;
  };
  for (let p = 0; p < start.length; p++) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const s = start[p], e = s + count[p];
    for (let i = s; i < e; i++) {
      const v = index[i];
      const x = at(v, 0), y = at(v, 1), z = at(v, 2);
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    let r2 = 0;
    for (let i = s; i < e; i++) {
      const v = index[i];
      const dx = at(v, 0) - cx, dy = at(v, 1) - cy, dz = at(v, 2) - cz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d > r2) r2 = d;
    }
    out[p * 4] = cx;
    out[p * 4 + 1] = cy;
    out[p * 4 + 2] = cz;
    // A hair over, for float rounding.
    out[p * 4 + 3] = Math.sqrt(r2) * 1.0001 + 1e-6;
  }
  return out;
}

/**
 * The cell of a direction (any length): the cube face of its largest component, then the cell of
 * the equal-angle map on that face (atan evens the cells' sizes out to within a few per cent),
 * numbered face-major and in Hilbert order within the face.
 */
export function cubeCell(x: number, y: number, z: number, n: number, order: Int32Array = hilbertOrder(n)): number {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let face: number, u: number, v: number;
  if (ax >= ay && ax >= az) {
    face = x > 0 ? 0 : 1;
    u = z / ax;
    v = y / ax;
  } else if (ay >= az) {
    face = y > 0 ? 2 : 3;
    u = x / ay;
    v = z / ay;
  } else {
    face = z > 0 ? 4 : 5;
    u = x / az;
    v = y / az;
  }
  const k = 4 / Math.PI;
  const i = Math.min(n - 1, Math.max(0, Math.floor(((Math.atan(u) * k + 1) / 2) * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(((Math.atan(v) * k + 1) / 2) * n)));
  return face * n * n + order[j * n + i];
}

/** Position along a Hilbert curve of each cell of an n × n grid (n a power of two), by j * n + i. */
export function hilbertOrder(n: number): Int32Array {
  const out = new Int32Array(n * n);
  for (let d = 0; d < n * n; d++) {
    let x = 0, y = 0, t = d;
    for (let s = 1; s < n; s *= 2) {
      const rx = 1 & (t >> 1);
      const ry = 1 & (t ^ rx);
      if (ry === 0) {
        if (rx === 1) {
          x = s - 1 - x;
          y = s - 1 - y;
        }
        const tmp = x;
        x = y;
        y = tmp;
      }
      x += s * rx;
      y += s * ry;
      t >>= 2;
    }
    out[y * n + x] = d;
  }
  return out;
}

/**
 * Whether a sphere (c, r) is wholly hidden from the eye e by a sphere of radius R at the origin
 * (the planet's sea or ground): behind the plane of the horizon circle and inside the occluder's
 * cone as seen from the eye. Conservative: false whenever any part could show.
 */
export function behindHorizon(ex: number, ey: number, ez: number, cx: number, cy: number, cz: number, r: number, R: number): boolean {
  const d2 = ex * ex + ey * ey + ez * ez;
  if (d2 <= R * R) return false;
  const d = Math.sqrt(d2);
  // In front of the horizon plane (the plane through the horizon circle, normal to the eye).
  if ((cx * ex + cy * ey + cz * ez) / d + r >= (R * R) / d) return false;
  const wx = cx - ex, wy = cy - ey, wz = cz - ez;
  // (Math.hypot allocates in V8; this runs for every patch every frame.)
  const L = Math.sqrt(wx * wx + wy * wy + wz * wz);
  if (L <= r) return false;
  const cosT = -(wx * ex + wy * ey + wz * ez) / (L * d);
  const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));
  return theta + Math.asin(Math.min(1, r / L)) < Math.asin(R / d);
}

/**
 * Turn per-patch visibility into draw ranges: consecutive visible patches make one run, runs whose
 * gap is at most `maxGap` index entries are joined (drawing a few hidden triangles is cheaper than
 * another draw), and then the closest runs are joined until there are at most `maxRuns`. Writes
 * [start, count] pairs into `out` and returns the number of runs.
 */
export function patchRuns(visible: Uint8Array, start: Uint32Array, count: Uint32Array, maxGap: number, maxRuns: number, out: Uint32Array): number {
  let runs = 0;
  for (let p = 0; p < visible.length; p++) {
    if (!visible[p]) continue;
    const s = start[p], e = s + count[p];
    if (runs > 0) {
      const prevEnd = out[(runs - 1) * 2] + out[(runs - 1) * 2 + 1];
      if (s - prevEnd <= maxGap) {
        out[(runs - 1) * 2 + 1] = e - out[(runs - 1) * 2];
        continue;
      }
    }
    out[runs * 2] = s;
    out[runs * 2 + 1] = e - s;
    runs++;
  }
  while (runs > maxRuns) {
    // Join the pair of neighbouring runs with the smallest gap.
    let best = 1;
    let bestGap = Infinity;
    for (let k = 1; k < runs; k++) {
      const gap = out[k * 2] - (out[(k - 1) * 2] + out[(k - 1) * 2 + 1]);
      if (gap < bestGap) {
        bestGap = gap;
        best = k;
      }
    }
    out[(best - 1) * 2 + 1] = out[best * 2] + out[best * 2 + 1] - out[(best - 1) * 2];
    for (let k = best; k < runs - 1; k++) {
      out[k * 2] = out[(k + 1) * 2];
      out[k * 2 + 1] = out[(k + 1) * 2 + 1];
    }
    runs--;
  }
  return runs;
}
