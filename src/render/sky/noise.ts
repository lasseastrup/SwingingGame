/**
 * Two small volumes of noise that everything in the sky, the sea and the weather is cut from, tiling
 * in every direction (a volume wraps round a planet without seams or poles, where a picture cannot):
 * - **shapes** (64³, RGBA): r broad billows (where the clouds are), g rounded lumps (the cauliflower
 *   on them), b smaller lumps, a drifts (high cloud, fog, the wind's gusts);
 * - **flow** (32³, RGBA): four unrelated smooth noises (the slopes of waves, ripples, foam).
 *
 * Every channel is evened out: its values are spread uniformly over 0…1, so "more than 0.65" is a
 * third of the space, and the clouds' coverage means what it says.
 *
 * Baked on the CPU in the sky worker (about 60 ms); no three.js here.
 */

export const SHAPES_SIZE = 64;
export const FLOW_SIZE = 32;

/** A repeatable hash of a lattice point: 0…1. */
function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Gradient noise with `cells` lattice cells across the volume, added to `out` times `amp`. */
function addGradient(out: Float32Array, size: number, cells: number, amp: number, seed: number): void {
  const n = cells;
  const grad = new Float32Array(n * n * n * 3);
  for (let z = 0, i = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++, i += 3) {
        const c = hash(x, y, z, seed) * 2 - 1;
        const a = hash(x, y, z, seed + 101) * 2 * Math.PI;
        const s = Math.sqrt(1 - c * c);
        grad[i] = s * Math.cos(a);
        grad[i + 1] = s * Math.sin(a);
        grad[i + 2] = c;
      }
    }
  }
  const at = new Int32Array(size), next = new Int32Array(size);
  const frac = new Float32Array(size), ease = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const p = (i * cells) / size;
    const c = Math.floor(p);
    const t = p - c;
    at[i] = c;
    next[i] = (c + 1) % n;
    frac[i] = t;
    ease[i] = t * t * t * (t * (t * 6 - 15) + 10);
  }
  const dot = (x: number, y: number, z: number, fx: number, fy: number, fz: number): number => {
    const g = (x + n * (y + n * z)) * 3;
    return grad[g] * fx + grad[g + 1] * fy + grad[g + 2] * fz;
  };
  for (let z = 0, o = 0; z < size; z++) {
    const z0 = at[z], z1 = next[z], fz = frac[z], ez = ease[z];
    for (let y = 0; y < size; y++) {
      const y0 = at[y], y1 = next[y], fy = frac[y], ey = ease[y];
      for (let x = 0; x < size; x++, o++) {
        const x0 = at[x], x1 = next[x], fx = frac[x], ex = ease[x];
        const a = dot(x0, y0, z0, fx, fy, fz), b = dot(x1, y0, z0, fx - 1, fy, fz);
        const c = dot(x0, y1, z0, fx, fy - 1, fz), d = dot(x1, y1, z0, fx - 1, fy - 1, fz);
        const e = dot(x0, y0, z1, fx, fy, fz - 1), f = dot(x1, y0, z1, fx - 1, fy, fz - 1);
        const g = dot(x0, y1, z1, fx, fy - 1, fz - 1), h = dot(x1, y1, z1, fx - 1, fy - 1, fz - 1);
        const p = a + (b - a) * ex, q = c + (d - c) * ex, r = e + (f - e) * ex, s = g + (h - g) * ex;
        const u = p + (q - p) * ey, v = r + (s - r) * ey;
        out[o] += (u + (v - u) * ez) * amp;
      }
    }
  }
}

/** One minus the distance to the nearest of a scatter of points, one a cell: round lumps. */
function lumps(size: number, cells: number, seed: number): Float32Array {
  const n = cells;
  const best = new Float32Array(size * size * size).fill(9);
  const k = cells / size;
  // Each point reaches the texels within a cell and a half of its own cell's middle: the same work as
  // searching 27 cells for every texel, without the hashing.
  for (let cz = 0; cz < n; cz++) {
    for (let cy = 0; cy < n; cy++) {
      for (let cx = 0; cx < n; cx++) {
        const px = cx + 0.1 + 0.8 * hash(cx, cy, cz, seed);
        const py = cy + 0.1 + 0.8 * hash(cx, cy, cz, seed + 7);
        const pz = cz + 0.1 + 0.8 * hash(cx, cy, cz, seed + 13);
        const x0 = Math.ceil((px - 1.1) / k), x1 = Math.floor((px + 1.1) / k);
        const y0 = Math.ceil((py - 1.1) / k), y1 = Math.floor((py + 1.1) / k);
        const z0 = Math.ceil((pz - 1.1) / k), z1 = Math.floor((pz + 1.1) / k);
        for (let z = z0; z <= z1; z++) {
          const dz = (z * k - pz) ** 2;
          const oz = ((z + size) % size) * size;
          for (let y = y0; y <= y1; y++) {
            const dy = dz + (y * k - py) ** 2;
            if (dy > 1.21) continue;
            const oy = (oz + ((y + size) % size)) * size;
            for (let x = x0; x <= x1; x++) {
              const d = dy + (x * k - px) * (x * k - px);
              const o = oy + ((x + size) % size);
              if (d < best[o]) best[o] = d;
            }
          }
        }
      }
    }
  }
  for (let i = 0; i < best.length; i++) best[i] = 1 - Math.sqrt(Math.min(1.21, best[i]));
  return best;
}

/** Spread values evenly over 0…255 by rank (through a histogram), into one channel. */
function even(values: Float32Array, out: Uint8Array, channel: number): void {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const BINS = 2048;
  const count = new Float64Array(BINS + 1);
  const k = (BINS - 1) / (hi - lo || 1);
  for (let i = 0; i < values.length; i++) count[((values[i] - lo) * k) | 0]++;
  let sum = 0;
  for (let b = 0; b <= BINS; b++) {
    const c = count[b];
    count[b] = (sum / values.length) * 255;
    sum += c;
  }
  for (let i = 0; i < values.length; i++) {
    const p = (values[i] - lo) * k;
    const b = p | 0;
    out[i * 4 + channel] = Math.round(count[b] + (count[b + 1] - count[b]) * (p - b));
  }
}

export function bakeShapes(size = SHAPES_SIZE): Uint8Array {
  const out = new Uint8Array(size ** 3 * 4);
  const big = lumps(size, 4, 11);
  const mid = lumps(size, 8, 23);
  const small = lumps(size, 16, 37);
  const v = new Float32Array(size ** 3);
  addGradient(v, size, 4, 1, 5);
  addGradient(v, size, 8, 0.45, 6);
  addGradient(v, size, 16, 0.2, 7);
  for (let i = 0; i < v.length; i++) v[i] = v[i] * 0.75 + big[i] * 0.62 + mid[i] * 0.2;
  even(v, out, 0);
  for (let i = 0; i < v.length; i++) v[i] = mid[i] * 0.65 + small[i] * 0.35;
  even(v, out, 1);
  even(small, out, 2);
  v.fill(0);
  addGradient(v, size, 4, 1, 61);
  addGradient(v, size, 8, 0.5, 62);
  addGradient(v, size, 16, 0.25, 63);
  addGradient(v, size, 32, 0.12, 64);
  even(v, out, 3);
  return out;
}

export function bakeFlow(size = FLOW_SIZE): Uint8Array {
  const out = new Uint8Array(size ** 3 * 4);
  const v = new Float32Array(size ** 3);
  for (let c = 0; c < 4; c++) {
    v.fill(0);
    addGradient(v, size, 4, 1, 201 + c * 10);
    addGradient(v, size, 8, 0.5, 202 + c * 10);
    even(v, out, c);
  }
  return out;
}
