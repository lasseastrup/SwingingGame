/**
 * What the Moon is made of: its ground as a mesh, taken from the relief the wheels stand on
 * (`moonShape.ts`), fine where that bends and coarse where it does not, and the dust that lies on it
 * as a small texture that repeats.
 *
 * Both are worked out a little at a time (generators), while the city is being played in.
 */
import { BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, Sphere, UnsignedByteType, Vector3 } from 'three';
import { mulberry32 } from '../../../../core/rng';
import { FACE, relief, reliefSeen, reliefShade } from '../../moonShape';

const { sqrt, hypot, abs, max, min, floor, exp, sin, cos, PI } = Math;

/**
 * How far a triangle whose corners are on the ground may be under or over it elsewhere (radii): 6 cm on
 * the Moon of the story. Then the corners give way, and the difference is shared out: half of that.
 */
const TOLERANCE = 0.06 / 60;
/**
 * The longest edge (radii): 3 m. Whoever drives there has the horizon 15 m ahead, and sees every
 * corner in it. (40 000 triangles, then: it is all there is to draw up there.)
 */
const LONGEST = 0.05;

/** Dust, seen from near by: rgb slope along u, slope along v, how light it is. */
export const DUST_SIZE = 256;

/** Where a triangle is held against the ground under it: shares of its three corners. */
const SAMPLES: readonly (readonly [number, number, number])[] = [
  [1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.25, 0.75, 0], [0.75, 0.25, 0], [0, 0.25, 0.75], [0.25, 0, 0.75], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6],
];

/** The ground: position (radii; x to the right of whoever looks at its face), normal, and `aTone`: how light, and 1 for a stone. */
export function* moonGround(): Generator<void, BufferGeometry> {
  const dir: number[] = [];
  const high: number[] = [];
  /** How high it looks there: what has to be fine enough for the light. */
  const seen: number[] = [];
  const add = (x: number, y: number, z: number): number => {
    const l = hypot(x, y, z);
    dir.push(x / l, y / l, z / l);
    high.push(relief(x / l, y / l, z / l));
    seen.push(reliefSeen(x / l, y / l, z / l));
    return high.length - 1;
  };
  // Triangles a, b, c (counterclockwise from outside), always cut in the middle of a–b, across the
  // newest corner c: so they stay well shaped however often it is done. Beginning with a cube, each
  // side in two halves that share their longest edge.
  const tri: number[] = [];
  /** For an edge, in the direction its triangle goes round: that triangle. */
  const edges = new Map<number, number>();
  const key = (a: number, b: number) => a * 1048576 + b;
  const queue: number[] = [];
  const put = (a: number, b: number, c: number) => {
    const t = tri.length / 3;
    tri.push(a, b, c);
    edges.set(key(a, b), t);
    edges.set(key(b, c), t);
    edges.set(key(c, a), t);
    queue.push(t);
  };
  for (let i = 0; i < 8; i++) add(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1);
  for (const [a, b, c, d] of [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [6, 7, 3, 2], [0, 1, 5, 4]]) {
    put(a, c, d);
    put(c, a, b);
  }
  const cut = (t: number, m: number) => {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    tri[t * 3] = -1;
    edges.delete(key(a, b));
    put(c, a, m);
    put(b, c, m);
  };
  const refine = (t: number) => {
    const a = tri[t * 3], b = tri[t * 3 + 1];
    let n = edges.get(key(b, a))!;
    // The neighbour has to be cut along the same edge: if it is not its turn yet, that comes first.
    if (tri[n * 3] !== b || tri[n * 3 + 1] !== a) {
      refine(n);
      n = edges.get(key(b, a))!;
    }
    const m = add(dir[a * 3] + dir[b * 3], dir[a * 3 + 1] + dir[b * 3 + 1], dir[a * 3 + 2] + dir[b * 3 + 2]);
    cut(t, m);
    cut(n, m);
  };
  const good = (t: number): boolean => {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    const ax = dir[a * 3], ay = dir[a * 3 + 1], az = dir[a * 3 + 2];
    const bx = dir[b * 3], by = dir[b * 3 + 1], bz = dir[b * 3 + 2];
    const cx = dir[c * 3], cy = dir[c * 3 + 1], cz = dir[c * 3 + 2];
    if (hypot(ax - bx, ay - by, az - bz) > LONGEST) return false;
    for (const [i, j, k] of SAMPLES) {
      const u = i * seen[a], v = j * seen[b], w = k * seen[c];
      const x = ax * u + bx * v + cx * w, y = ay * u + by * v + cy * w, z = az * u + bz * v + cz * w;
      const l = hypot(x, y, z);
      if (abs(l - reliefSeen(x / l, y / l, z / l)) > TOLERANCE) return false;
    }
    return true;
  };
  // (The queue grows as it is worked off.)
  for (let i = 0; i < queue.length; i++) {
    if (tri[queue[i] * 3] >= 0 && !good(queue[i])) refine(queue[i]);
    if (i % 80 === 79) yield;
  }
  const done: number[] = [];
  /** For each corner: by how much the triangles round it are over the ground in their middles, and how many they are. */
  const over = new Float32Array(high.length * 2);
  for (let i = 0; i < tri.length; i += 3) {
    if (tri[i] < 0) continue;
    const t = [tri[i], tri[i + 1], tri[i + 2]];
    done.push(...t);
    const [x, y, z] = [0, 1, 2].map((k) => (dir[t[0] * 3 + k] * high[t[0]] + dir[t[1] * 3 + k] * high[t[1]] + dir[t[2] * 3 + k] * high[t[2]]) / 3);
    const l = hypot(x, y, z);
    for (const v of t) {
      over[v * 2] += l - relief(x / l, y / l, z / l);
      over[v * 2 + 1]++;
    }
    if (done.length % 900 === 0) yield;
  }

  const stones = yield* scatter();
  const ground = high.length;
  const count = ground + stones.length * STONE.length;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const tone = new Float32Array(count * 2);
  for (let i = 0; i < ground; i++) {
    const x = dir[i * 3], y = dir[i * 3 + 1], z = dir[i * 3 + 2];
    slope(x, y, z, n3);
    for (let k = 0; k < 3; k++) {
      position[i * 3 + k] = dir[i * 3 + k] * (high[i] - (0.6 * over[i * 2]) / over[i * 2 + 1]);
      normal[i * 3 + k] = n3[k];
    }
    tone[i * 2] = reliefShade(x, y, z);
    if (i % 60 === 0) yield;
  }
  const index = done;
  stones.forEach((s, i) => {
    const from = ground + i * STONE.length;
    const [x, y, z, size, turn, light] = s;
    slope(x, y, z, n3);
    const h = relief(x, y, z);
    // Two ways along the ground there.
    const a = abs(n3[1]) < 0.9 ? [n3[2], 0, -n3[0]] : [0, -n3[2], n3[1]];
    const l = hypot(a[0], a[1], a[2]);
    const u = a.map((v) => v / l);
    const w = [n3[1] * u[2] - n3[2] * u[1], n3[2] * u[0] - n3[0] * u[2], n3[0] * u[1] - n3[1] * u[0]];
    STONE.forEach(([sx, sy, sz], j) => {
      // Each a little different, and sunk by a third.
      const wob = 1 + 0.22 * sin(j * 2.4 + turn * 5) + 0.12 * sin(j * 5.1 + turn);
      const px = (sx * cos(turn) - sz * sin(turn)) * wob, pz = (sx * sin(turn) + sz * cos(turn)) * wob * 0.8, py = (sy * 0.68 * wob + 0.2);
      const at = (from + j) * 3;
      for (let k = 0; k < 3; k++) {
        position[at + k] = [x, y, z][k] * h + size * (u[k] * px + n3[k] * py + w[k] * pz);
        normal[at + k] = u[k] * sx + n3[k] * (sy + 0.15) + w[k] * sz;
      }
      const nl = hypot(normal[at], normal[at + 1], normal[at + 2]);
      for (let k = 0; k < 3; k++) normal[at + k] /= nl;
      tone[(from + j) * 2] = light + (sy < -0.2 ? -0.25 : 0);
      tone[(from + j) * 2 + 1] = 1;
    });
    for (const t of STONE_FACES) index.push(from + t);
  });
  yield;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setAttribute('aTone', new BufferAttribute(tone, 2));
  g.setIndex(count > 65535 ? new BufferAttribute(new Uint32Array(index), 1) : new BufferAttribute(new Uint16Array(index), 1));
  g.boundingSphere = new Sphere(new Vector3(), 1.09);
  return g;
}

const n3 = [0, 0, 0];

/** The normal of the ground in a direction, as it looks. */
function slope(x: number, y: number, z: number, out: number[]): void {
  const e = 0.004;
  const side = abs(y) < 0.9;
  let ax = side ? z : 0, ay = side ? 0 : -z, az = side ? -x : y;
  const l = hypot(ax, ay, az);
  ax /= l;
  ay /= l;
  az /= l;
  const bx = y * az - z * ay, by = z * ax - x * az, bz = x * ay - y * ax;
  const h = reliefSeen(x, y, z);
  const at = (ux: number, uy: number, uz: number, k: number) => {
    const px = x + ux * k, py = y + uy * k, pz = z + uz * k;
    const m = hypot(px, py, pz);
    return reliefSeen(px / m, py / m, pz / m);
  };
  const da = (at(ax, ay, az, e) - at(ax, ay, az, -e)) / (2 * e * h);
  const db = (at(bx, by, bz, e) - at(bx, by, bz, -e)) / (2 * e * h);
  const nx = x - ax * da - bx * db, ny = y - ay * da - by * db, nz = z - az * da - bz * db;
  const m = hypot(nx, ny, nz);
  out[0] = nx / m;
  out[1] = ny / m;
  out[2] = nz / m;
}

// ---------------------------------------------------------------------------------------------
// Stones: small enough to be driven over without anybody asking

const STONE: readonly (readonly [number, number, number])[] = (() => {
  const p = (1 + sqrt(5)) / 2, l = hypot(1, p);
  return ([[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]] as const).map(([x, y, z]) => [x / l, y / l, z / l] as const);
})();
const STONE_FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

type Stone = [x: number, y: number, z: number, size: number, turn: number, light: number];

/** In families, a large one and what came off it; none where there is a face. */
function* scatter(): Generator<void, Stone[]> {
  const rng = mulberry32(0x3007);
  const out: Stone[] = [];
  while (out.length < 130) {
    const z = 1 - 2 * rng(), a = rng() * 2 * PI, s = sqrt(1 - z * z);
    const x = s * cos(a), y = s * sin(a);
    if (z > 0.3 && !bare(x, y)) continue;
    const family = 1 + floor(rng() * 4);
    for (let i = 0; i < family; i++) {
      const off = i ? 0.012 + 0.022 * rng() : 0, b = rng() * 2 * PI;
      let px = x + cos(b) * off, py = y + sin(b) * off, pz = z + sin(b * 1.7) * off;
      const l = hypot(px, py, pz);
      px /= l;
      py /= l;
      pz /= l;
      if (pz > 0.3 && !bare(px, py)) continue;
      out.push([px, py, pz, (i ? 0.08 + 0.12 * rng() : 0.16 + 0.17 * rng()) / 60, rng() * 6.28, -0.12 + 0.2 * rng()]);
    }
    yield;
  }
  return out;
}
function bare(x: number, y: number): boolean {
  const [ex, ey, ew, eh] = FACE.eye;
  const a = abs(x);
  return hypot(x, y) > 0.24 && hypot((a - ex) / (ew + 0.06), (y - ey) / (eh + 0.06)) > 1 && hypot(x / 0.24, (y - FACE.mouth[1]) / 0.12) > 1 && hypot((a - FACE.brow[0]) / 0.2, (y - FACE.brow[1]) / 0.09) > 1;
}

// ---------------------------------------------------------------------------------------------
// Dust

/** A square of ground that repeats: small craters, pebbles and what is finer. */
export function* moonDust(): Generator<void, DataTexture> {
  const n = DUST_SIZE;
  const rng = mulberry32(0xd057);
  const h = new Float32Array(n * n);
  const light = new Float32Array(n * n);
  // Something soft first, in waves that fit the square.
  for (let o = 0; o < 9; o++) {
    const kx = floor(rng() * 9) - 4, ky = floor(rng() * 9) - 4, p = rng() * 6.28;
    if (!kx && !ky) continue;
    const a = 1.6 / hypot(kx, ky);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] += a * sin(((kx * i + ky * j) / n) * 2 * PI + p);
    yield;
  }
  const round = (cx: number, cy: number, r: number, put: (i: number, t: number) => void) => {
    const m = Math.ceil(r);
    for (let y = -m; y <= m; y++) {
      for (let x = -m; x <= m; x++) {
        const t = hypot(floor(cx) + x - cx, floor(cy) + y - cy) / r;
        if (t < 1) put((((floor(cy) + y) % n) + n) % n * n + (((floor(cx) + x) % n) + n) % n, t);
      }
    }
  };
  for (let c = 0; c < 92; c++) {
    // Few large ones, many small ones.
    const r = 3.2 + 23 * rng() ** 4.5;
    const deep = r * (0.16 + 0.1 * rng());
    round(rng() * n, rng() * n, r * 1.5, (i, t) => {
      const u = t * 1.5;
      const bowl = u < 1 ? -(1 - u * u) * (1 - u * u) * deep : 0;
      const rim = deep * 0.34 * exp(-(((u - 1.02) / 0.2) ** 2));
      h[i] += bowl + rim;
      light[i] += u < 1 ? -0.1 * (1 - u) : 0;
      light[i] += 0.1 * exp(-(((u - 1.02) / 0.2) ** 2));
    });
    if (c % 6 === 0) yield;
  }
  for (let c = 0; c < 170; c++) {
    const r = 1.6 + 2.6 * rng() ** 2;
    const tint = rng() * 0.3 - 0.15;
    round(rng() * n, rng() * n, r, (i, t) => {
      h[i] += r * 0.55 * sqrt(1 - t * t);
      light[i] += tint;
    });
  }
  yield;
  const grain = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) grain[i] = rng() - 0.5;
  yield;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const l = j * n + ((i + n - 1) % n), r = j * n + ((i + 1) % n), d = ((j + n - 1) % n) * n + i, u = ((j + 1) % n) * n + i;
      const at = j * n + i;
      // Every grain a slope of its own; and what stands low is darker.
      const sx = (h[r] - h[l]) * 0.5 + (grain[r] - grain[l]) * 0.22, sy = (h[u] - h[d]) * 0.5 + (grain[u] - grain[d]) * 0.22;
      data[at * 4] = byte(0.5 + sx * 0.5);
      data[at * 4 + 1] = byte(0.5 + sy * 0.5);
      data[at * 4 + 2] = byte(0.5 + light[at] + grain[at] * 0.09);
      data[at * 4 + 3] = byte(0.5 + h[at] * 0.06);
    }
    if (j % 24 === 0) yield;
  }
  const t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
const byte = (x: number) => max(0, min(255, Math.round(x * 255)));
