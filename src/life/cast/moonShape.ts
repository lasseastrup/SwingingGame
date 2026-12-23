/**
 * The ground of the Moon: how far its surface is from its middle, in every direction. The last
 * mission drives on this (`world/roundWorld.ts`), and what is drawn (parts/moon/) is built from the
 * same function, so the wheels stand on what one sees.
 *
 * Engine-free, and it allocates nothing: the simulation asks for it a few hundred times a frame.
 *
 * Its large craters are those of the Moon on the sky dome (`render/sky/moon.ts`), found with the same
 * hash and left out only where there is a face: one Moon is cut to the other. Lengths are in radii;
 * the metres in the comments are for the Moon of the story, which has 60 of them.
 *
 * It is made to be driven on: nothing is steeper than 25°.
 */

import { hypot } from './puppet/hypot';

const { sqrt, floor, abs, min, sin } = Math;

/** Where the face is, as the picture on the dome has it: x and y of the direction, x to the right of whoever looks at it. */
export const FACE = {
  /** The middle of an eye (the other is its mirror image) and its half width and height. */
  eye: [0.335, 0.115, 0.148, 0.2],
  brow: [0.33, 0.42],
  cheek: [0.56, -0.155],
  mouth: [0, -0.33],
} as const;

/** The tip of its nose, as a unit direction (right, up, ahead): straight ahead. */
export const NOSE_TIP = { x: 0, y: 0, z: 1 } as const;
/** The nose: how high, how far its top is as good as flat, and where it ends (1.6 m, 5.4 m, 12 m). */
const NOSE = { high: 0.0267, flat: 0.09, end: 0.2 };

export interface Crater {
  /** Direction of its middle: x to the right of whoever looks at the face. */
  x: number;
  y: number;
  z: number;
  /** Radius of the rim, and depth of the floor. */
  r: number;
  deep: number;
  /** How deep it looks: what light and shade are worked out for. */
  seen: number;
}

// ---------------------------------------------------------------------------------------------
// Craters

const f32 = Math.fround;
const fract = (x: number) => f32(x - floor(x));

/** `moonHash` of the sky's shader, with the precision it has there. */
function hash(x: number, y: number, z: number, out: number[]): number[] {
  let a = fract(f32(x * 0.1031)), b = fract(f32(y * 0.103)), c = fract(f32(z * 0.0973));
  const d = f32(f32(f32(a * f32(b + 33.33)) + f32(b * f32(a + 33.33))) + f32(c * f32(c + 33.33)));
  a = f32(a + d);
  b = f32(b + d);
  c = f32(c + d);
  out[0] = fract(f32(f32(a + b) * c));
  out[1] = fract(f32(f32(a + a) * b));
  out[2] = fract(f32(f32(b + a) * a));
  return out;
}

/** What has to stay smooth: [x, y, radius] on the face's side. */
const KEEP: readonly (readonly [number, number, number])[] = [
  [0, 0, NOSE.end],
  [0.335, 0.02, 0.17],
  [-0.335, 0.02, 0.17],
  [0.335, 0.2, 0.17],
  [-0.335, 0.2, 0.17],
  [0, -0.33, 0.15],
  [0.56, -0.155, 0.17],
  [-0.56, -0.155, 0.17],
];

/** The craters of the sky's `moonCraters(n, 2.3, 0.62)`: the largest of any that overlap. */
function craters(): Crater[] {
  const SCALE = 2.3;
  const all: Crater[] = [];
  const h = [0, 0, 0];
  for (let i = -5; i < 5; i++) {
    for (let j = -5; j < 5; j++) {
      for (let k = -5; k < 5; k++) {
        hash(i + 17, j + 17, k + 17, h);
        if (h[2] > 0.62) continue;
        const x = i + 0.5 + (h[0] - 0.5) * 0.5, y = j + 0.5 + (h[1] - 0.5) * 0.5, z = k + 0.5 + (h[2] - 0.5) * 0.5;
        const d = hypot(x, y, z);
        const s = SCALE / d;
        // The shader looks into the eight cells round a point: is this one of them where it would be?
        const near = (v: number, cell: number) => cell - floor(v * s - 0.5) >>> 0 <= 1;
        if (!near(x, i) || !near(y, j) || !near(z, k)) continue;
        const r = (0.16 + 0.3 * h[0] * h[0]) / d;
        all.push({ x: x / d, y: y / d, z: z / d, r, deep: 0, seen: 0 });
      }
    }
  }
  all.sort((a, b) => b.r - a.r);
  const out: Crater[] = [];
  for (const c of all) {
    // The very largest are seas in all but name, and too shallow to notice.
    c.r = min(c.r, 0.21);
    if (c.z > 0) for (const [x, y, r] of KEEP) c.r = min(c.r, (hypot(c.x - x, c.y - y) - r) * 0.8);
    if (c.r < 0.045) continue;
    // (Those before it are larger. On the outer slope of another it would be too steep.)
    if (out.some((o) => hypot(c.x - o.x, c.y - o.y, c.z - o.z) < 1.25 * o.r + 0.9 * c.r)) continue;
    c.seen = min(0.115 * c.r, 0.025);
    // On the face they are as faint as on the dome.
    if (c.z > 0) c.seen *= c.z > 0.4 ? 0.7 : 0.55;
    // What can come to lie on its outline is hardly a dish: seen from the side, a crater as deep as the arc
    // over it is high cuts a straight line out of a circle, and a Moon with a few of those is a polygon.
    // The light makes up for it. (Down over the chin is where one drives: there the wheels get a little more.)
    c.deep = c.z < -0.35 ? c.seen : min(c.seen, c.y < -0.8 ? 0.0045 : min(0.0035, 0.17 * c.r * c.r));
    out.push(c);
  }
  return out;
}

export const CRATERS: readonly Crater[] = craters();

/** Packed for the hot path: direction, the cosine beyond which it is not felt, 1/r², depth, and how deep it looks. */
const EACH = 7;
const PACKED = new Float64Array(CRATERS.length * EACH);
/** Where the outer slope of a rim ends, in radii of the crater. */
const SKIRT = 1.42;
CRATERS.forEach((c, i) => PACKED.set([c.x, c.y, c.z, 1 - (SKIRT * c.r) ** 2 / 2, 1 / (c.r * c.r), c.deep, c.seen], i * EACH));

/** Which craters are felt where: the sphere as a cube of 6 × GRID² tiles, for each the ones that reach into it. */
const GRID = 9;
const REACH: readonly Uint8Array[] = tiles();

function tiles(): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let t = 0; t < 6 * GRID * GRID; t++) {
    const side = floor(t / (GRID * GRID));
    const u = ((t % GRID) + 0.5) / GRID * 2 - 1, v = ((floor(t / GRID) % GRID) + 0.5) / GRID * 2 - 1;
    const s = side % 2 ? -1 : 1;
    const d = side < 2 ? [s, u, v] : side < 4 ? [u, s, v] : [u, v, s];
    const l = hypot(d[0], d[1], d[2]);
    // Half the diagonal of the largest tile, and a little.
    const half = (Math.SQRT2 / GRID) * 1.02;
    out.push(Uint8Array.from(CRATERS.flatMap((c, i) => (hypot(d[0] / l - c.x, d[1] / l - c.y, d[2] / l - c.z) < SKIRT * c.r + half ? [i] : []))));
  }
  return out;
}
function tileAt(x: number, y: number, z: number): Uint8Array {
  const a = abs(x), b = abs(y), c = abs(z);
  let side: number, u: number, v: number;
  if (a >= b && a >= c) {
    side = x < 0 ? 1 : 0;
    u = y / a;
    v = z / a;
  } else if (b >= c) {
    side = y < 0 ? 3 : 2;
    u = x / b;
    v = z / b;
  } else {
    side = z < 0 ? 5 : 4;
    u = x / c;
    v = y / c;
  }
  const i = min(GRID - 1, floor((u + 1) * 0.5 * GRID)), j = min(GRID - 1, floor((v + 1) * 0.5 * GRID));
  return REACH[(side * GRID + j) * GRID + i];
}

/** A crater's ground at t radii from its middle, for a depth of 1: a flat floor, a wall, a soft rim. */
function profile(t2: number): number {
  let h = 0;
  if (t2 < 1) h = -(1 - t2 * t2 * (3 - 2 * t2));
  const w = (sqrt(t2) - 1.06) / (SKIRT - 1.06);
  if (w > -1) {
    const q = 1 - w * w;
    h += 0.24 * q * q;
  }
  return h;
}

// ---------------------------------------------------------------------------------------------
// The whole

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A round-topped rise: 1 in the middle, 0 from q = 1 (the square of the distance) on. */
const rise = (q: number) => (q < 1 ? (1 - q) * (1 - q) : 0);

/** The relief in the picture's frame: x to the right of whoever looks at the face. */
export function relief(x: number, y: number, z: number): number {
  return raise(x, y, z, 5);
}
/** The same as it looks: for light and shade. */
export function reliefSeen(x: number, y: number, z: number): number {
  return raise(x, y, z, 6);
}
function raise(x: number, y: number, z: number, deep: number): number {
  // Hills as broad as a street is long, away from the face; so gentle that its outline stays round.
  const calm = 1 - 0.75 * smooth((z - 0.35) / 0.4);
  let h = 0.0062 * calm * (sin(3.3 * x + 1.1) * sin(3.1 * y + 0.4) + sin(3.5 * z + 2.2) * sin(3.2 * x + 2.9));
  const near = tileAt(x, y, z);
  for (let n = 0; n < near.length; n++) {
    const i = near[n] * EACH;
    const c = x * PACKED[i] + y * PACKED[i + 1] + z * PACKED[i + 2];
    if (c > PACKED[i + 3]) h += PACKED[i + deep] * profile(2 * (1 - c) * PACKED[i + 4]);
  }
  if (z > 0.2) {
    const a = abs(x);
    // The nose, on which a car can stand.
    const s = sqrt(x * x + y * y);
    if (s < NOSE.end) h += NOSE.high * (1 - smooth((s - NOSE.flat) / (NOSE.end - NOSE.flat)));
    // Eyes, under their lids; the ridges of the brows; cheeks and a chin.
    let u = (a - 0.335) / 0.2, v = (y - 0.115) / 0.255;
    h += 0.018 * rise(u * u + v * v);
    u = (a - 0.33) / 0.21;
    v = (y - 0.455 + 0.2 * (a - 0.33)) / 0.085;
    h += 0.013 * rise(u * u + v * v);
    u = (a - 0.56) / 0.24;
    v = (y + 0.18) / 0.22;
    h += 0.026 * rise(u * u + v * v);
    v = (y + 0.6) / 0.2;
    u = a / 0.26;
    h += 0.018 * rise(u * u + v * v);
    // The mouth lies in a little hollow.
    u = a / 0.21;
    v = (y + 0.335) / 0.095;
    h -= 0.007 * rise(u * u + v * v);
  }
  return 1 + h;
}

/**
 * The Moon's surface in a unit direction of its own frame (x to its right, y up, z the way it looks),
 * as a share of its radius.
 */
export function moonHeight(x: number, y: number, z: number): number {
  return relief(-x, y, z);
}

/** How much lighter (rims) or darker (floors) than the rest the ground is there. */
export function reliefShade(x: number, y: number, z: number): number {
  let k = 0;
  for (let i = 0; i < PACKED.length; i += EACH) {
    const c = x * PACKED[i] + y * PACKED[i + 1] + z * PACKED[i + 2];
    if (c <= PACKED[i + 3]) continue;
    const t = sqrt(max0(2 * (1 - c) * PACKED[i + 4]));
    k += (t < 1 ? -0.13 + 0.25 * smooth((t - 0.72) / 0.3) : 0.12 * (1 - smooth((t - 1) / (SKIRT - 1)))) * (PACKED[i + 2] > 0 ? 0.75 : 1);
  }
  return k;
}
const max0 = (x: number) => (x > 0 ? x : 0);
