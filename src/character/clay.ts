/**
 * Clay: the modelling tool behind the hero, its gloves and its hats.
 *
 * A shape is a signed distance function, blended out of rounded primitives the way a clay maquette
 * is: smooth unions give the soft creases between a fender and a door, smooth cuts the wheel wells.
 * `meshClay` turns it into triangles with surface nets (one vertex per grid cell the surface
 * passes, so the triangles are even and nearly square), pulls every vertex exactly on to the
 * surface, and takes its normal from the function's gradient rather than from the triangles: a coarse
 * mesh then shades, and reflects, like the smooth shape. Ambient occlusion comes from the same
 * function, asked how much room there is above each vertex.
 *
 * Distances need not be exact (blends and tapers bend them a little); the mesher only assumes they
 * are never more than about 1.6 times too big.
 */

/** Signed distance (m, negative inside) at a point. */
export type Clay = (x: number, y: number, z: number) => number;

// ---------------------------------------------------------------------------------------------
// Primitives

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Union with a fillet about `k` wide. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Intersection with a rounded edge about `k` wide (`smax(a, -b, k)` cuts b out of a). */
export function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

/** A box of half-size (hx, hy, hz), its edges rounded by r (the half-size includes the rounding). */
export function box(x: number, y: number, z: number, hx: number, hy: number, hz: number, r = 0): number {
  const qx = Math.abs(x) - hx + r;
  const qy = Math.abs(y) - hy + r;
  const qz = Math.abs(z) - hz + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

export const ball = (x: number, y: number, z: number, r: number): number => Math.sqrt(x * x + y * y + z * z) - r;

/** An ellipsoid of radii (rx, ry, rz) (a good approximation near its surface). */
export function egg(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const k0 = Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry) + (z * z) / (rz * rz));
  const k1 = Math.sqrt((x * x) / (rx * rx * rx * rx) + (y * y) / (ry * ry * ry * ry) + (z * z) / (rz * rz * rz * rz));
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

/** A line from a to b, r0 thick at a and r1 at b, with round ends. */
export function capsule(
  x: number, y: number, z: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r0: number, r1 = r0,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const t = clamp01(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz || 1e-9));
  return ball(x - ax - dx * t, y - ay - dy * t, z - az - dz * t, r0 + (r1 - r0) * t);
}

/** A disc or cylinder along an axis: `across` from the axis, `along` it; radius r, half-length h, edges rounded by e. */
export function drum(across: number, along: number, r: number, h: number, e = 0): number {
  const a = across - r + e;
  const b = Math.abs(along) - h + e;
  const oa = Math.max(a, 0);
  const ob = Math.max(b, 0);
  return Math.sqrt(oa * oa + ob * ob) + Math.min(Math.max(a, b), 0) - e;
}

/** A ring: `across` from its axis, `along` it; radius r, thickness t. */
export function ring(across: number, along: number, r: number, t: number): number {
  const a = across - r;
  return Math.sqrt(a * a + along * along) - t;
}

// ---------------------------------------------------------------------------------------------
// Meshing

export interface ClayMesh {
  position: Float32Array;
  normal: Float32Array;
  /** Room above each vertex: 1 in the open … 0 in a crevice. */
  ao: Float32Array;
  index: Uint32Array;
}

export interface ClayOptions {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  /** Grid spacing (m). */
  cell: number;
  /** The shape is its own mirror image in x (and min[0] = −max[0]): half the work, exact symmetry. */
  mirror?: boolean;
  /** What casts ambient occlusion, when that is more than the shape itself. */
  occluder?: Clay;
  /** How far up the occlusion looks (m). */
  aoReach?: number;
  /** Even out the normals so many times where they nearly agree, so that a line of light flows over the shape. */
  flow?: number;
  /**
   * Cut edges in two where the normal halfway along is more than `off` (radians) from what its two ends
   * would make of it, or they are more than `turn` apart; so many times over. A line of light in lacquer
   * goes by how the normal *changes*, and where a flat side runs into a round corner triangles get that
   * wrong by a whole cell: the line comes out as a zigzag. More of them just there cure it for a fraction
   * of what a finer grid would cost everywhere.
   */
  finer?: { off: number; turn: number; rounds: number };
  /**
   * Where a vertex lies on this shape its normal is taken from it, measured `wide` metres to either side.
   * A corner rounded off with a radius bends at once from not at all to all it has, and a line of light
   * kinks there. Measured widely it eases in, which is what car makers spend their clay on.
   */
  sleek?: { f: Clay; wide: number };
  /** Leave out triangles whose centre this rejects (surfaces nobody can see). */
  keep?: (x: number, y: number, z: number) => boolean;
}

/**
 * Work that can be put down and picked up again: it yields wherever somebody may want to draw a frame.
 * The studio's closeup meshes take a second or two to make, which nobody should have to wait for with a
 * finger on a button (Studio.warm).
 */
export type Slices<T> = Generator<undefined, T, undefined>;

/** All of it, now. */
export function atOnce<T>(work: Slices<T>): T {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

const FAR = 1e3;

export const meshClay = (f: Clay, o: ClayOptions): ClayMesh => atOnce(claySlices(f, o));

/** `meshClay`, a few milliseconds at a time. */
export function* claySlices(f: Clay, o: ClayOptions): Slices<ClayMesh> {
  const h = o.cell;
  const mirror = o.mirror ?? false;
  let nx = Math.max(2, Math.ceil((o.max[0] - o.min[0]) / h));
  // Symmetric grids have an even number of cells, so x = 0 is a plane of nodes.
  if (mirror && nx % 2) nx++;
  const ny = Math.max(2, Math.ceil((o.max[1] - o.min[1]) / h));
  const nz = Math.max(2, Math.ceil((o.max[2] - o.min[2]) / h));
  const x0 = mirror ? -(nx / 2) * h : o.min[0];
  const y0 = o.min[1];
  const z0 = o.min[2];
  const mx = nx + 1;
  const my = ny + 1;
  const mz = nz + 1;
  const node = new Float32Array(mx * my * mz).fill(NaN);
  const at = (i: number, j: number, k: number) => i + mx * (j + my * k);
  const iStart = mirror ? nx / 2 : 0;

  // Nodes in blocks: a block whose centre is far from the surface is filled with its sign.
  const B = 4;
  const reach = (Math.sqrt(3) * (B * h)) / 2 + h;
  const blocks = (bk: number): void => {
    for (let bj = 0; bj < ny; bj += B) {
      for (let bi = iStart; bi < nx; bi += B) {
        const c = f(x0 + (bi + B / 2) * h, y0 + (bj + B / 2) * h, z0 + (bk + B / 2) * h);
        const far = Math.abs(c) > reach * 1.6;
        for (let k = bk; k <= Math.min(bk + B, nz); k++) {
          for (let j = bj; j <= Math.min(bj + B, ny); j++) {
            for (let i = bi; i <= Math.min(bi + B, nx); i++) {
              const q = at(i, j, k);
              if (far) {
                if (Number.isNaN(node[q])) node[q] = c > 0 ? FAR : -FAR;
              } else if (Number.isNaN(node[q]) || Math.abs(node[q]) === FAR) {
                node[q] = f(x0 + i * h, y0 + j * h, z0 + k * h);
              }
            }
          }
        }
      }
    }
  };
  for (let bk = 0; bk < nz; bk += B) {
    blocks(bk);
    yield;
  }
  if (mirror) {
    for (let k = 0; k < mz; k++) for (let j = 0; j < my; j++) for (let i = 0; i < nx / 2; i++) node[at(i, j, k)] = node[at(nx - i, j, k)];
  }

  // One vertex for each cell the surface passes: the mean of its edges' crossings, then on to the
  // surface along the gradient.
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const cat = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const pos: number[] = [];
  const nrm: number[] = [];
  const e = h * 0.12;
  const corner = new Float64Array(8);
  const vertices = (k: number): void => {
    for (let j = 0; j < ny; j++) {
      for (let i = iStart; i < nx; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = node[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (let a = 0; a < 8; a++) {
          for (let axis = 0; axis < 3; axis++) {
            const b = a | (1 << axis);
            if (b === a) continue;
            const va = corner[a];
            const vb = corner[b];
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            sx += (a & 1) + (axis === 0 ? t : 0);
            sy += ((a >> 1) & 1) + (axis === 1 ? t : 0);
            sz += ((a >> 2) & 1) + (axis === 2 ? t : 0);
            n++;
          }
        }
        let x = x0 + (i + sx / n) * h;
        let y = y0 + (j + sy / n) * h;
        let z = z0 + (k + sz / n) * h;
        const ox = x;
        const oy = y;
        const oz = z;
        let gx = 0;
        let gy = 0;
        let gz = 0;
        for (let it = 0; it < 3; it++) {
          const d = f(x, y, z);
          gx = (f(x + e, y, z) - f(x - e, y, z)) / (2 * e);
          gy = (f(x, y + e, z) - f(x, y - e, z)) / (2 * e);
          gz = (f(x, y, z + e) - f(x, y, z - e)) / (2 * e);
          const g2 = gx * gx + gy * gy + gz * gz || 1;
          const step = d / g2;
          x -= gx * step;
          y -= gy * step;
          z -= gz * step;
        }
        // A vertex never leaves its cell's neighbourhood: at a sharp crease the steps can overshoot.
        const lim = 0.9 * h;
        x = clamp(x, ox - lim, ox + lim);
        y = clamp(y, oy - lim, oy + lim);
        z = clamp(z, oz - lim, oz + lim);
        cell[cat(i, j, k)] = pos.length / 3;
        pos.push(x, y, z);
        facing(f, o.sleek, x, y, z, e, nrm);
      }
    }
  };
  for (let k = 0; k < nz; k++) {
    vertices(k);
    yield;
  }
  if (mirror) {
    const half = pos.length / 3;
    const twin = new Int32Array(half);
    for (let v = 0; v < half; v++) {
      twin[v] = half + v;
      pos.push(-pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      nrm.push(-nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]);
    }
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx / 2; i++) {
          const v = cell[cat(nx - 1 - i, j, k)];
          if (v >= 0) cell[cat(i, j, k)] = twin[v];
        }
      }
    }
  }

  // A quad round every grid edge the surface crosses, cut along the diagonal its normals agree on.
  const idx: number[] = [];
  const agree = (a: number, b: number) => nrm[a * 3] * nrm[b * 3] + nrm[a * 3 + 1] * nrm[b * 3 + 1] + nrm[a * 3 + 2] * nrm[b * 3 + 2];
  const keep = o.keep;
  const tri = (a: number, b: number, c: number) => {
    if (keep) {
      const x = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
      const y = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
      const z = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
      if (!keep(x, y, z)) return;
    }
    idx.push(a, b, c);
  };
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) [b, d] = [d, b];
    if (agree(a, c) >= agree(b, d)) {
      tri(a, b, c);
      tri(a, c, d);
    } else {
      tri(a, b, d);
      tri(b, c, d);
    }
  };
  const quads = (k: number): void => {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const inside = node[at(i, j, k)] < 0;
        if (j > 0 && k > 0 && inside !== node[at(i + 1, j, k)] < 0) {
          quad(cell[cat(i, j - 1, k - 1)], cell[cat(i, j, k - 1)], cell[cat(i, j, k)], cell[cat(i, j - 1, k)], !inside);
        }
        if (i > 0 && k > 0 && inside !== node[at(i, j + 1, k)] < 0) {
          quad(cell[cat(i - 1, j, k - 1)], cell[cat(i - 1, j, k)], cell[cat(i, j, k)], cell[cat(i, j, k - 1)], !inside);
        }
        if (i > 0 && j > 0 && inside !== node[at(i, j, k + 1)] < 0) {
          quad(cell[cat(i - 1, j - 1, k)], cell[cat(i, j - 1, k)], cell[cat(i, j, k)], cell[cat(i - 1, j, k)], !inside);
        }
      }
    }
  };
  for (let k = 0; k < nz; k++) {
    quads(k);
    if (k % 8 === 7) yield;
  }

  let all = idx;
  if (o.finer) {
    const whole = new Map<number, number>();
    for (let r = 0; r < o.finer.rounds; r++) all = yield* divide(f, o, pos, nrm, all, e, whole);
  }

  const position = new Float32Array(pos);
  const normal = new Float32Array(nrm);
  for (let r = 0; r < (o.flow ?? 0); r++) {
    flow(normal, all);
    yield;
  }
  const count = normal.length / 3;
  const ao = new Float32Array(count);
  const LOT = 1500;
  for (let v = 0; v < count; v += LOT) {
    occlude(position, normal, o.occluder ?? f, o.aoReach ?? 0.4, ao, v, Math.min(count, v + LOT));
    yield;
  }
  smoothOver(ao, all, 3);
  return { position, normal, ao, index: new Uint32Array(all) };
}

/** Which way the surface faces at a point on it, added to `out`. */
function facing(f: Clay, sleek: ClayOptions['sleek'], x: number, y: number, z: number, e: number, out: number[]): void {
  if (sleek && Math.abs(sleek.f(x, y, z)) < 0.003) {
    f = sleek.f;
    e = sleek.wide;
  }
  const gx = f(x + e, y, z) - f(x - e, y, z);
  const gy = f(x, y + e, z) - f(x, y - e, z);
  const gz = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  out.push(gx / l, gy / l, gz / l);
}

/**
 * Every edge that two ends cannot answer for (`ClayOptions.finer`) is cut in two, its middle put on the
 * surface; the triangles anew. `middles` remembers the edges that were found good from one round to the next.
 */
function* divide(f: Clay, o: ClayOptions, pos: number[], nrm: number[], idx: readonly number[], e: number, middles: Map<number, number>): Slices<number[]> {
  const agree = (a: number, b: number) => nrm[a * 3] * nrm[b * 3] + nrm[a * 3 + 1] * nrm[b * 3 + 1] + nrm[a * 3 + 2] * nrm[b * 3 + 2];
  const turn = Math.cos(o.finer!.turn);
  const off = Math.cos(o.finer!.off);
  // Two ends that are nearly of one mind are taken at their word: that is most of a car.
  const same = Math.cos(o.finer!.off * 2);
  /** The vertex in the middle of an edge, or −1: it stays whole. */
  const middle = (a: number, b: number): number => {
    const key = a < b ? a * 0x400000 + b : b * 0x400000 + a;
    const known = middles.get(key);
    if (known !== undefined) return known;
    const d = agree(a, b);
    if (d > same) {
      middles.set(key, -1);
      return -1;
    }
    let x = (pos[a * 3] + pos[b * 3]) / 2;
    let y = (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2;
    let z = (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2;
    // On to the surface, in a step short enough to stay by its edge.
    const lim = 0.35 * Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
    const gx = f(x + e, y, z) - f(x - e, y, z);
    const gy = f(x, y + e, z) - f(x, y - e, z);
    const gz = f(x, y, z + e) - f(x, y, z - e);
    const g = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    const step = clamp((f(x, y, z) * 2 * e) / g, -lim, lim) / g;
    x -= gx * step;
    y -= gy * step;
    z -= gz * step;
    let m = pos.length / 3;
    pos.push(x, y, z);
    facing(f, o.sleek, x, y, z, e, nrm);
    // (Halfway between two unit vectors is √((1 + d) / 2) long.)
    if (d > turn && (agree(a, m) + agree(b, m)) / Math.sqrt(2 + 2 * d) > off) {
      pos.length -= 3;
      nrm.length -= 3;
      m = -1;
    }
    middles.set(key, m);
    return m;
  };
  const out: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    let a = idx[t];
    let b = idx[t + 1];
    let c = idx[t + 2];
    let ab = middle(a, b);
    let bc = middle(b, c);
    let ca = middle(c, a);
    const n = +(ab >= 0) + +(bc >= 0) + +(ca >= 0);
    if (n === 0) out.push(a, b, c);
    else if (n === 3) out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    else {
      // Turned until ab is cut, and ca is not.
      while (ab < 0 || ca >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
      if (n === 1) out.push(a, ab, c, ab, b, c);
      else {
        out.push(ab, b, bc);
        if (agree(a, bc) >= agree(ab, c)) out.push(a, ab, bc, a, bc, c);
        else out.push(a, ab, c, ab, bc, c);
      }
    }
    if (t % 6000 === 5997) yield;
  }
  return out;
}

/** Normals drawn towards their neighbours', but not round corners: once. */
function flow(n: Float32Array, idx: readonly number[]): void {
  const sum = new Float32Array(n.length);
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k] * 3;
      const b = idx[t + ((k + 1) % 3)] * 3;
      const d = n[a] * n[b] + n[a + 1] * n[b + 1] + n[a + 2] * n[b + 2];
      const w = d > 0.5 ? d ** 6 : 0;
      for (let i = 0; i < 3; i++) {
        sum[a + i] += n[b + i] * w;
        sum[b + i] += n[a + i] * w;
      }
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    // (Every edge has been counted from both of its triangles: half a dozen neighbours, a dozen shares.)
    const x = n[i] * 4 + sum[i];
    const y = n[i + 1] * 4 + sum[i + 1];
    const z = n[i + 2] * 4 + sum[i + 2];
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    n[i] = x / l;
    n[i + 1] = y / l;
    n[i + 2] = z / l;
  }
}

/** Even out a value over the mesh: each vertex halfway to its neighbours' mean, `rounds` times. */
function smoothOver(v: Float32Array, idx: readonly number[], rounds: number): void {
  const sum = new Float32Array(v.length);
  const n = new Float32Array(v.length);
  for (let r = 0; r < rounds; r++) {
    sum.fill(0);
    n.fill(0);
    for (let t = 0; t < idx.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = idx[t + k];
        const b = idx[t + ((k + 1) % 3)];
        sum[a] += v[b];
        sum[b] += v[a];
        n[a]++;
        n[b]++;
      }
    }
    for (let i = 0; i < v.length; i++) if (n[i] > 0) v[i] = 0.5 * v[i] + (0.5 * sum[i]) / n[i];
  }
}

/** How open the space above each vertex is, asked of a distance function at a few heights. */
export function occlusion(position: Float32Array, normal: Float32Array, f: Clay, reach: number): Float32Array {
  const out = new Float32Array(position.length / 3);
  occlude(position, normal, f, reach, out, 0, out.length);
  return out;
}

function occlude(position: Float32Array, normal: Float32Array, f: Clay, reach: number, out: Float32Array, from: number, to: number): void {
  for (let v = from; v < to; v++) {
    const x = position[v * 3];
    const y = position[v * 3 + 1];
    const z = position[v * 3 + 2];
    const nx = normal[v * 3];
    const ny = normal[v * 3 + 1];
    const nz = normal[v * 3 + 2];
    let occ = 0;
    let w = 1;
    let sum = 0;
    for (let s = 1; s <= 4; s++) {
      const d = reach * (s / 4) * (s / 4);
      occ += w * clamp01(1 - f(x + nx * d, y + ny * d, z + nz * d) / d);
      sum += w;
      w *= 0.75;
    }
    out[v] = clamp01(1 - (occ / sum) * 1.15);
  }
}

/**
 * Where a ray from outside first meets the shape, or null: for putting a door handle or a badge on
 * the paint rather than near it.
 */
export function strike(
  f: Clay,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  far = 4,
): { x: number; y: number; z: number; nx: number; ny: number; nz: number } | null {
  let t = 0;
  for (let i = 0; i < 160 && t < far; i++) {
    const d = f(ox + dx * t, oy + dy * t, oz + dz * t);
    if (d < 1e-5) {
      const x = ox + dx * t;
      const y = oy + dy * t;
      const z = oz + dz * t;
      const e = 2e-3;
      const nx = f(x + e, y, z) - f(x - e, y, z);
      const ny = f(x, y + e, z) - f(x, y - e, z);
      const nz = f(x, y, z + e) - f(x, y, z - e);
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      return { x, y, z, nx: nx / l, ny: ny / l, nz: nz / l };
    }
    t += Math.max(d * 0.6, 2e-5);
  }
  return null;
}
