/**
 * The set pieces of the squares, courts, lawns and quays (planned in yards.ts): the statue's plinth and the statue, a
 * fountain, two sculptures, chess for giants, a playground, stalls, boats, containers, a lighthouse. Built as the
 * things on the roofs are (things.ts), in the frame of their spot: x right, y up, z towards whoever looks at them.
 *
 * The ground is a planet's: a floor that touches it in the middle would hang in the air at its ends, so whatever is wide is
 * laid in pieces that follow it (`fall`), and whatever stands on feet reaches a little way into it.
 */
import { OBJECT_IDS } from '../../contracts/world';
import { Rng } from '../../core/rng';
import { apply } from '../buildings/massing';
import { GROUND_RADIUS, placementMatrix } from '../chart';
import { YARD_Y } from '../roads/yards';
import { SIGN_ATLAS, rectOf } from '../signs/atlas';
import { Dresser, FACE, KIND, LEAVES, PETALS, blend, tone, type Rect, type V3 } from './builder';
import { PATTERN, pot, topiary } from './facades';
import { CREAM, DARK, STEEL, TIMBER, allotment, band, chair, deckchair, duck, hang, lights, parasol, pigeon, table, type Kit } from './things';
import type { YardKind, YardSpot } from './yards';

const STONE = 0xe6dac4;
const BRONZE = 0x9c7347;
const NAVY = 0x2b3a52;
const CORAL = 0xd9645a;
const TEAL = 0x2f8a85;
const WHITE = 0xf7f1e4;
const PLAQUE = SIGN_ATLAS.plaques.map(rectOf);

/** How far the ground has dropped away at (x, z) from under a level floor, m. */
const fall = (x: number, z: number): number => -(x * x + z * z) / (2 * GROUND_RADIUS);

/** Part of a picture: fractions of it, x right and y down. */
const partOf = (r: Rect, x0: number, y0: number, x1: number, y1: number): Rect => [r[0] + (r[2] - r[0]) * x0, r[1] + (r[3] - r[1]) * y0, r[0] + (r[2] - r[0]) * x1, r[1] + (r[3] - r[1]) * y1];

/** Something level laid on the ground: paint, or a picture (`tint` it) spread over all of it, its top away from you. */
function carpet(d: Dresser, x0: number, x1: number, z0: number, z1: number, y: number, colour: number, picture: Rect | null = null, cell = 4): void {
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell)), nz = Math.max(1, Math.ceil((z1 - z0) / cell));
  d.paint(colour);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const a = x0 + ((x1 - x0) * i) / nx, b = x0 + ((x1 - x0) * (i + 1)) / nx, c = z0 + ((z1 - z0) * j) / nz, e = z0 + ((z1 - z0) * (j + 1)) / nz;
      if (picture) d.picture(partOf(picture, i / nx, j / nz, (i + 1) / nx, (j + 1) / nz), colour);
      d.quad([a, y + fall(a, e), e], [b, y + fall(b, e), e], [b, y + fall(b, c), c], [a, y + fall(a, c), c]);
    }
  }
}

/** A round patch of ground. */
function patch(d: Dresser, x: number, z: number, r: number, y: number, sides = 20): void {
  const c = d.vertex(x, y + fall(x, z), z, 0, 1, 0, 0, 0), at = c + 1;
  for (let i = 0; i < sides; i++) {
    const t = (i / sides) * Math.PI * 2, a = x + Math.cos(t) * r, b = z + Math.sin(t) * r;
    d.vertex(a, y + fall(a, b), b, 0, 1, 0, 0, 0);
  }
  for (let i = 0; i < sides; i++) d.triangle(c, at + ((i + 1) % sides), at + i);
}

/** A painted line on the ground. */
function stripe(d: Dresser, ax: number, az: number, bx: number, bz: number, width: number, y: number): void {
  const l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l / 4)), ux = (bx - ax) / l, uz = (bz - az) / l;
  const p = (s: number, side: number): V3 => {
    const x = ax + ux * s - uz * side, z = az + uz * s + ux * side;
    return [x, y + fall(x, z), z];
  };
  for (let i = 0; i < n; i++) d.quad(p((l * i) / n, width / 2), p((l * (i + 1)) / n, width / 2), p((l * (i + 1)) / n, -width / 2), p((l * i) / n, -width / 2));
}

/** The same along a circle, from an angle on (x towards z) for so much of it. */
function arcOf(d: Dresser, x: number, z: number, r: number, from: number, sweep: number, n: number, y: number, width = 0.09): void {
  for (let i = 0; i < n; i++) {
    const t = from + (sweep * i) / n, u = from + (sweep * (i + 1)) / n;
    stripe(d, x + Math.cos(t) * r, z + Math.sin(t) * r, x + Math.cos(u) * r, z + Math.sin(u) * r, width, y);
  }
}

/** A ring of round section about (x, y, z), standing up and facing the way `turn` (radians, from z towards x) says, or lying flat. */
function torus(d: Dresser, x: number, y: number, z: number, R: number, r: number, n: number, m: number, turn = 0, flat = false): { pos: number[]; idx: number[] } {
  const c = Math.cos(turn), s = Math.sin(turn), pos: number[] = [], idx: number[] = [], base = d.count;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = (i / n) * Math.PI * 2, b = (j / m) * Math.PI * 2;
      const u = Math.cos(a), v = Math.sin(a), k = R + r * Math.cos(b), h = r * Math.sin(b);
      // About z: across u, up v, out h; lying, its hole looks up.
      const p: V3 = flat ? [u * k, h, -v * k] : [u * k, v * k, h], q: V3 = flat ? [u * Math.cos(b), Math.sin(b), -v * Math.cos(b)] : [u * Math.cos(b), v * Math.cos(b), Math.sin(b)];
      const w: V3 = [x + p[0] * c + p[2] * s, y + p[1], z + p[2] * c - p[0] * s];
      d.vertex(w[0], w[1], w[2], q[0] * c + q[2] * s, q[1], q[2] * c - q[0] * s, 0, 0);
      pos.push(...w);
      const i1 = (i + 1) % n, j1 = (j + 1) % m;
      d.triangle(base + i * m + j, base + i1 * m + j, base + i1 * m + j1);
      d.triangle(base + i * m + j, base + i1 * m + j1, base + i * m + j1);
      idx.push(i * m + j, i1 * m + j, i1 * m + j1, i * m + j, i1 * m + j1, i * m + j1);
    }
  }
  return { pos, idx };
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * A bent pipe: one ring of corners a point, square to the bend and carried on without a twist, so the light runs along
 * all of it. A chain of a few points is an arm (a sharp bend gets an elbow), a chain of many a rope or an anchor.
 */
function hose(d: Dresser, points: readonly V3[], r: number, sides = 6): void {
  const n = points.length, rings: number[] = [], elbows: V3[] = [];
  const go = (i: number): V3 => unit([points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1], points[i + 1][2] - points[i][2]]);
  let e: V3 | null = null;
  for (let i = 0; i < n; i++) {
    const p = points[i], u = go(Math.max(0, i - 1)), v = go(Math.min(n - 2, i)), t = unit([u[0] + v[0], u[1] + v[1], u[2] + v[2]]);
    const from: V3 = e ?? (Math.abs(t[1]) < 0.8 ? [0, 1, 0] : [0, 0, 1]), k = dot(from, t);
    e = unit([from[0] - t[0] * k, from[1] - t[1] * k, from[2] - t[2] * k]);
    const f = cross(t, e), half = Math.sqrt(Math.max(0.3, (1 + dot(u, v)) / 2));
    // Cut on the slant, the pipe is wider along the bend than across it.
    const bend: V3 = [v[0] - u[0], v[1] - u[1], v[2] - u[2]], l = Math.hypot(...bend) || 1;
    rings.push(d.count);
    for (let j = 0; j < sides; j++) {
      const a = ((j + 0.5) / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const o: V3 = [e[0] * c + f[0] * s, e[1] * c + f[1] * s, e[2] * c + f[2] * s], w = (dot(o, bend) / (l * l)) * (1 / half - 1);
      d.vertex(p[0] + (o[0] + bend[0] * w) * r, p[1] + (o[1] + bend[1] * w) * r, p[2] + (o[2] + bend[2] * w) * r, o[0], o[1], o[2], 0, 0);
    }
    if (half < 0.95) elbows.push(p);
  }
  for (let i = 0; i + 1 < n; i++) {
    const a = rings[i], b = rings[i + 1];
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      d.triangle(a + j, a + k, b + k);
      d.triangle(a + j, b + k, b + j);
    }
  }
  for (const p of elbows) d.bead(...p, r * 1.12);
}

/** An open hand on the end of something: `dir` runs to its fingertips, `side` towards its thumb; both unit, at right angles. */
function hand(d: Dresser, p: V3, dir: V3, side: V3, s: number): V3[] {
  const at = (a: number, b: number): V3 => [p[0] + (dir[0] * a + side[0] * b) * s, p[1] + (dir[1] * a + side[1] * b) * s, p[2] + (dir[2] * a + side[2] * b) * s];
  d.rod(at(-0.05, 0), at(0.1, 0), 0.24 * s, 8, 0.24 * s, true);
  d.rod(at(0.06, 0), at(0.44, 0), 0.17 * s, 8, 0.27 * s, true);
  const tips: V3[] = [];
  for (let k = 0; k < 4; k++) {
    const b = 0.2 - k * 0.135, l = [0.82, 0.92, 0.9, 0.76][k];
    d.rod(at(0.38, b), at(l, b * 1.7), 0.085 * s, 6, 0.072 * s, true);
    d.bead(...at(l, b * 1.7), 0.072 * s);
    tips.push(at(l, b * 1.7));
  }
  d.rod(at(0.12, 0.16), at(0.5, 0.5), 0.09 * s, 6, 0.075 * s, true);
  d.bead(...at(0.5, 0.5), 0.075 * s);
  tips.push(at(0.5, 0.5));
  return tips;
}

/** A ring of a squarish oval, for `Dresser.skin` going along z (`xy`), up y (`zx`) or along x (`yz`). */
function oval(plane: 'xy' | 'zx' | 'yz', a: number, b: number, ha: number, hb: number, at: number, n = 14, square = 0.5): V3[] {
  return Array.from({ length: n }, (_, i) => {
    const t = ((i + 0.5) / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    const p = a + Math.sign(c) * Math.abs(c) ** square * ha, q = b + Math.sign(s) * Math.abs(s) ** square * hb;
    return plane === 'xy' ? [p, q, at] : plane === 'zx' ? [q, at, p] : [at, p, q];
  });
}

/** The one car everybody knows, its nose to z: body and cabin, 3.2 m long at scale 1, its wheels' foot at y. Paint first. */
function carShape(d: Dresser, y: number, s: number): void {
  const body = ([[-1.6, 0.5, 0.52, 0.86], [-1.5, 0.76, 0.4, 1.0], [-1.05, 0.86, 0.34, 1.08], [0.25, 0.88, 0.34, 1.06], [0.95, 0.86, 0.34, 0.98], [1.45, 0.78, 0.38, 0.9], [1.6, 0.52, 0.48, 0.78]] as const).map(([z, w, y0, y1]) =>
    oval('xy', 0, y + ((y0 + y1) / 2) * s, w * s, ((y1 - y0) / 2) * s, z * s),
  );
  d.skin(body, 3);
  const cabin = ([[0.96, 0.78, -1.2, 0.66], [1.24, 0.72, -1.12, 0.46], [1.54, 0.62, -0.98, 0.2], [1.7, 0.46, -0.8, 0.0]] as const).map(([h, w, z0, z1]) =>
    oval('zx', ((z0 + z1) / 2) * s, 0, ((z1 - z0) / 2) * s, w * s, y + h * s),
  );
  d.skin(cabin, 2);
}

/** Its wheels, and what it sees with. */
function carParts(d: Dresser, y: number, s: number, tyre: () => void, eye: () => void): void {
  for (const [x, z] of [[-1, -0.98], [1, -0.98], [-1, 0.98], [1, 0.98]]) {
    tyre();
    d.rod([x * 0.62 * s, y + 0.36 * s, z * s], [x * 0.98 * s, y + 0.36 * s, z * s], 0.37 * s, 12, 0.35 * s, true);
    eye();
    d.rod([x * 0.96 * s, y + 0.36 * s, z * s], [x * 1.02 * s, y + 0.36 * s, z * s], 0.18 * s, 8, 0.16 * s, true);
  }
  eye();
  for (const x of [-0.25, 0.25]) d.ball(x * s, y + 1.32 * s, 0.4 * s, 0.17 * s, 0.2 * s, 0.09 * s, 8, 4);
}

function cone(d: Dresser, x: number, y: number, z: number, s = 1): void {
  d.paint(0xe8623c);
  d.box(x - 0.2 * s, x + 0.2 * s, y, y + 0.05 * s, z - 0.2 * s, z + 0.2 * s, FACE.bottom);
  d.drum(x, z, y + 0.05 * s, y + 0.28 * s, 0.155 * s, 0.107 * s, 8, false);
  d.paint(WHITE).drum(x, z, y + 0.28 * s, y + 0.42 * s, 0.107 * s, 0.078 * s, 8, false);
  d.paint(0xe8623c).drum(x, z, y + 0.42 * s, y + 0.6 * s, 0.078 * s, 0.035 * s, 8);
}

/** A closed solid of the shape `drum` draws. */
function solidDrum(k: Kit, x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides = 10): void {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < sides; i++) {
    const t = (i / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    pos.push(x + c * r0, y0, z + s * r0, x + c * r1, y1, z + s * r1);
  }
  for (let i = 0; i < sides; i++) {
    const a = i * 2, b = ((i + 1) % sides) * 2;
    idx.push(a, a + 1, b + 1, a, b + 1, b);
    if (i > 1) idx.push(1, i * 2 + 1, i * 2 - 1, 0, i * 2 - 2, i * 2);
  }
  k.solidMesh(pos, idx);
}

/** A slab with a brass plate let into it, for whoever wants to know what it is. */
function lectern(d: Dresser, x: number, z: number, plaque: number): void {
  d.shift(x, 0, z).paint(tone(STONE, 0.94));
  d.box(-0.5, 0.5, -0.05, 0.5, -0.16, 0.16, FACE.bottom | FACE.top);
  d.quad([-0.5, 0.5, 0.16], [0.5, 0.5, 0.16], [0.5, 0.86, -0.16], [-0.5, 0.86, -0.16]);
  d.quad([0.5, 0.5, -0.16], [-0.5, 0.5, -0.16], [-0.5, 0.86, -0.16], [0.5, 0.86, -0.16]);
  for (const s of [-0.5, 0.5]) d.sheet([s, 0.5, 0.16], [s, 0.5, -0.16], [s, 0.86, -0.16], [s, 0.86, -0.16]);
  d.picture(PLAQUE[plaque], 0xffffff, 0.3);
  d.quad([-0.43, 0.53, 0.14], [0.43, 0.53, 0.14], [0.43, 0.845, -0.14], [-0.43, 0.845, -0.14]);
  d.shift(0, 0, 0);
}

// ------------------------------------------------------------------------------------------------ the statue

/** The top of the plinth, m, where the statue will be: there has been a vote. */
export const PLINTH = 2.85;

/** Steps, a plinth, a chain round it, and for the time being nothing on top. */
function statue(k: Kit): void {
  const { far: d, near } = k, w = 1.35, l = 1.75;
  for (const [r, y0, y1] of [[3.5, -0.08, 0.2], [2.95, 0.2, 0.42], [2.42, 0.42, 0.62]]) {
    d.paint(tone(STONE, 0.86)).drum(0, 0, y0, y1, r, r, 24, false);
    d.paint(STONE).disc(0, y1, 0, r, 24);
  }
  d.paint(tone(STONE, 0.97));
  d.box(-w - 0.26, w + 0.26, 0.6, 0.92, -l - 0.26, l + 0.26, FACE.bottom);
  d.box(-w - 0.13, w + 0.13, 0.92, 1.04, -l - 0.13, l + 0.13, FACE.bottom);
  d.picture(PATTERN.stone, 0xf1e6d2);
  for (const s of [-1, 1]) {
    d.quad([s * -w, 1.04, s * l], [s * w, 1.04, s * l], [s * w, 2.44, s * l], [s * -w, 2.44, s * l], 0.88, 1);
    for (const [a, b] of [[1, 0], [0, -1]]) d.quad([s * w, 1.04, s * l * a], [s * w, 1.04, s * l * b], [s * w, 2.44, s * l * b], [s * w, 2.44, s * l * a], 0.88, 1);
  }
  d.paint(tone(STONE, 0.97));
  d.box(-w - 0.12, w + 0.12, 2.44, 2.58, -l - 0.12, l + 0.12, 0);
  d.box(-w - 0.3, w + 0.3, 2.58, PLINTH, -l - 0.3, l + 0.3, 0);
  plate(d, 0, l);
  // A chain to keep people off, with a gap in it for people.
  const n = 10, R = 4.35, at = (i: number): [number, number] => [Math.sin(((i + 0.5) / n) * Math.PI * 2) * R, Math.cos(((i + 0.5) / n) * Math.PI * 2) * R];
  for (let i = 0; i < n; i++) {
    const [x, z] = at(i);
    near.paint(NAVY).drum(x, z, -0.1, 0.78, 0.11, 0.08, 8);
    near.paint(0xc79a55).bead(x, 0.86, z, 0.1);
    if (i === n - 1) continue;
    const [a, b] = at(i + 1);
    const p: V3[] = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => [x + (a - x) * t, 0.7 - 1.3 * t * (1 - t), z + (b - z) * t]);
    near.paint(NAVY);
    for (let j = 0; j < 5; j++) near.rod(p[j], p[j + 1], 0.028, 4);
  }
  // Beds in the corners, as every council has.
  for (const [i, [a, b]] of [[-1, -1], [1, -1], [-1, 1], [1, 1]].entries()) {
    near.shift(a * 1.95, 0.62, b * 0.85);
    near.paint(0xb0604a).drum(0, 0, 0, 0.36, 0.2, 0.29, 9, false);
    near.leaves(LEAVES[1], 0.12, 0.62, [0, 1, 2, 4][i]).ball(0, 0.3, 0, 0.4, 0.42, 0.4, 8, 3, true);
  }
  near.shift(0, 0, 0);
  solidDrum(k, 0, 0, -0.3, 0.6, 4.1, 2.36, 14);
  k.solid(-w - 0.28, w + 0.28, 0.4, PLINTH, -l - 0.28, l + 0.28);
}

/** What is cut in its front: one inscription for before, one for after. */
function plate(d: Dresser, which: number, l: number): void {
  d.paint(0x7a5c34).box(-0.98, 0.98, 1.26, 2.3, l, l + 0.05 + which * 0.02);
  d.picture(PLAQUE[which], 0xffffff, 0.35);
  d.panel(-0.92, 0.92, 1.31, 2.25, l + 0.056 + which * 0.02);
}

/** What stands on the plinth until then. */
export function statueBefore(d: Dresser): void {
  d.shift(-0.35, 0, 0.75, 0.4);
  cone(d, 0, PLINTH, 0, 1.15);
  d.shift(0, 0, 0);
  pigeon(d, 0.7, PLINTH, 0.9, 1.2);
}

/** Everybody agreed that it needed arms. Nobody agreed how many. */
export function statueAfter(d: Dresser): void {
  const y = PLINTH + 0.02;
  plate(d, 1, 1.75);
  d.paint(blend(BRONZE, 0x5f8f80, 0.18));
  carShape(d, y, 1);
  d.paint(tone(BRONZE, 0.86));
  d.rod([-0.72, y + 0.5, 1.56], [0.72, y + 0.5, 1.56], 0.11, 8, 0.11, true);
  d.rod([0.72, y + 0.5, 1.56], [-0.72, y + 0.5, 1.56], 0.11, 8, 0.11, true);
  d.rod([-0.72, y + 0.5, -1.56], [0.72, y + 0.5, -1.56], 0.11, 8, 0.11, true);
  carParts(d, y, 1, () => d.paint(tone(BRONZE, 0.6)), () => d.paint(0xd8b27c));
  d.paint(tone(BRONZE, 0.45));
  for (const x of [-0.22, 0.28]) d.bead(x, y + 1.3, 0.49, 0.075, 0.09);
  // Six of them, each with something to say; the hands are bright from being shaken.
  const arms: [V3[], V3, V3, number][] = [
    [[[0.8, 0.82, 0.62], [1.35, 0.86, 1.05], [1.28, 1.6, 1.35]], [0, 1, 0.1], [-1, 0, 0], 0.62],
    [[[-0.8, 0.82, 0.62], [-1.3, 0.75, 1.15], [-1.0, 0.95, 1.95]], [0.15, 0.2, 1], [0, 1, -0.2], 0.62],
    [[[0.84, 0.92, 0], [1.6, 1.35, 0.05], [1.75, 2.45, 0.1]], [0.15, 1, 0], [-1, 0.15, 0], 0.7],
    [[[-0.84, 0.92, 0], [-1.7, 1.1, -0.1], [-2.15, 2.05, 0]], [-0.45, 1, 0], [1, 0.45, 0], 0.7],
    [[[0.8, 0.85, -0.7], [1.55, 0.8, -1.0], [2.2, 1.2, -0.9]], [1, 0.35, 0.1], [0, 0, 1], 0.62],
    [[[-0.8, 0.85, -0.7], [-1.45, 1.1, -1.15], [-1.35, 1.95, -1.3]], [0, 1, -0.1], [1, 0, 0], 0.62],
  ];
  const tips = arms.map(([p, dir, side, s]) => {
    const q = p.map(([a, b, c]): V3 => [a, b + y, c]);
    d.paint(blend(BRONZE, 0x5f8f80, 0.12));
    hose(d, q, 0.115, 7);
    d.paint(0xcfa468);
    return hand(d, q[q.length - 1], unit(dir), unit(side), s);
  });
  // The council's contribution, and a pigeon's.
  d.shift(0.05, 0, -0.55, 0.3).tip(-0.08);
  cone(d, 0, y + 1.66, 0, 1.15);
  d.shift(0, 0, 0);
  const perch = tips[3][1];
  pigeon(d, perch[0], perch[1] + 0.04, perch[2], 0.4);
}

const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// ------------------------------------------------------------------------------------------------ squares

/** The water comes out of a hand, this being Handover. */
function fountain(k: Kit): void {
  const { far: d, near } = k;
  d.paint(tone(STONE, 0.93)).drum(0, 0, -0.1, 0.5, 3.55, 3.5, 24, false);
  d.paint(STONE).drum(0, 0, 0.5, 0.64, 3.68, 3.68, 24, false);
  d.rim(0, 0.64, 0, 3.2, 3.68, 24);
  // The inside of its wall.
  d.paint(0x9fc4c2);
  for (let i = 0; i < 24; i++) {
    const p = (j: number, y: number): V3 => [Math.cos((j / 24) * Math.PI * 2) * 3.2, y, Math.sin((j / 24) * Math.PI * 2) * 3.2];
    d.quad(p(i, 0.38), p(i + 1, 0.38), p(i + 1, 0.64), p(i, 0.64));
  }
  d.paint(0x59b9c9, 0.55, KIND.water).disc(0, 0.42, 0, 3.22, 24);
  d.paint(STONE).drum(0, 0, 0.3, 0.75, 0.95, 0.6, 12, false);
  d.drum(0, 0, 0.75, 1.5, 0.45, 0.4, 12, false);
  d.paint(tone(STONE, 0.95)).drum(0, 0, 1.45, 2.0, 0.4, 1.72, 18, false);
  d.paint(STONE).drum(0, 0, 2.0, 2.1, 1.78, 1.78, 18, false);
  d.rim(0, 2.1, 0, 1.5, 1.78, 18);
  d.paint(0x6cc6d2, 0.55, KIND.water).disc(0, 2.03, 0, 1.52, 18);
  d.paint(tone(STONE, 0.98)).drum(0, 0, 1.95, 2.35, 0.42, 0.34, 10, false);
  const tips = hand(d, [0, 2.36, 0], [0, 1, 0], [1, 0, 0], 1.5);
  // Out of every finger, into the basin.
  const water = (glow: number) => near.picture([0.1, 0.1, 0.16, 0.16], 0xbfeaf0, glow, KIND.water);
  tips.forEach((t, i) => {
    const a = [0.5, 1.45, 2.4, 3.6, 5.6][i], r = 2.55;
    const x1 = Math.cos(a) * r, z1 = Math.sin(a) * r, rise = 0.5;
    const p = Array.from({ length: 9 }, (_, j): V3 => {
      const s = j / 8;
      return [t[0] + (x1 - t[0]) * s, t[1] + 4 * rise * s * (1 - s) + (0.42 - t[1]) * s * s, t[2] + (z1 - t[2]) * s];
    });
    water(0.7);
    for (let j = 0; j < 8; j++) near.rod(p[j], p[j + 1], 0.045 + j * 0.005, 5);
    near.paint(0xf2fbfb, 0.25).ball(x1, 0.4, z1, 0.3, 0.13, 0.3, 7, 2, true);
  });
  // And over the lip of the bowl.
  for (let i = 0; i < 9; i++) {
    const a = ((i + 0.5) / 9) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), h = 0.16;
    const q = (r: number, y: number, b: number): V3 => [c * r - s * b, y, s * r + c * b];
    water(0.5);
    near.sheet(q(2.0, 1.55, h), q(2.0, 1.55, -h), q(1.8, 2.06, -h), q(1.8, 2.06, h));
    near.sheet(q(2.12, 0.42, h * 1.2), q(2.12, 0.42, -h * 1.2), q(2.0, 1.55, -h), q(2.0, 1.55, h));
    near.paint(0xf2fbfb, 0.25).ball(c * 2.12, 0.4, s * 2.12, 0.22, 0.09, 0.22, 6, 2, true);
  }
  lectern(d, 0, 3.95, 4);
  solidDrum(k, 0, 0, -0.2, 0.62, 3.66, 3.66, 14);
  solidDrum(k, 0, 0, 0.5, 2.1, 0.5, 1.76, 8);
  k.solid(-0.4, 0.4, 2.0, 3.7, -0.3, 0.3);
}

/** Lamps let into the ground, for what is worth looking at after dark too. */
function flood(d: Dresser, y: number, spots: readonly (readonly [number, number])[]): void {
  for (const [x, z] of spots) {
    d.paint(NAVY).drum(x, z, y - 0.02, y + 0.05, 0.21, 0.19, 8, false);
    d.paint(0xfff0d0, 0.95).disc(x, y + 0.05, z, 0.19, 8);
    d.light(x, y + 1.6, z, 0xffe2b8, 0.36);
  }
}

/** Two rings, one through the other. The artist lost the title. */
function ring(k: Kit): void {
  const { far: d } = k;
  d.paint(tone(STONE, 0.9)).box(-3.9, 3.9, -0.12, 0.3, -1.5, 1.5, FACE.bottom | FACE.top);
  carpetOn(d, -3.9, 3.9, -1.5, 1.5, 0.3, STONE);
  d.paint(CORAL);
  const a = torus(d, -0.75, 3.35, 0, 2.75, 0.36, 28, 9, 0.12);
  d.paint(TEAL);
  const b = torus(d, 2.1, 2.45, 0, 1.9, 0.3, 24, 9, 1.0);
  lectern(d, 3.1, 2.0, 2);
  flood(k.near, 0.3, [[-3.4, 1.05], [-0.6, -1.1], [1.0, 1.1], [3.4, -1.05]]);
  k.solid(-3.9, 3.9, -0.2, 0.3, -1.5, 1.5);
  k.solidMesh(a.pos, a.idx);
  k.solidMesh(b.pos, b.idx);
}

/** A level floor on something that stands: no need to follow the ground. */
function carpetOn(d: Dresser, x0: number, x1: number, z0: number, z1: number, y: number, colour: number): void {
  d.paint(colour).quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]);
}

/** A cone on its tip, a ball on that, a cube on that, and an arrow in two minds. */
function balls(k: Kit): void {
  const { far: d } = k;
  d.paint(tone(STONE, 0.9)).drum(0, 0, -0.1, 0.34, 2.2, 2.15, 20, false);
  d.paint(STONE).disc(0, 0.34, 0, 2.15, 20);
  d.paint(TEAL).drum(0, 0, 0.34, 2.1, 0.16, 1.25, 18);
  d.paint(CORAL).ball(0.12, 3.05, 0, 0.98, 0.98, 0.98, 14, 8);
  d.shift(0.1, 0, 0, 0.6).tip(0.13);
  d.paint(WHITE).box(-0.72, 0.72, 3.95, 5.35, -0.72, 0.72, 0);
  d.shift(0.1, 0, 0, 0.25).tip(0.05);
  d.paint(0xd9b25a);
  // Which way up it is depends on where one is from.
  const y = 5.35;
  d.rod([0, y + 0.55, 0], [0, y + 1.45, 0], 0.17, 10, 0.17, true);
  d.drum(0, 0, y + 0.62, y, 0.52, 0.02, 12, false);
  d.rim(0, y + 0.62, 0, 0.1, 0.52, 12);
  d.shift(0, 0, 0);
  lectern(d, 1.75, 2.15, 3);
  flood(k.near, 0.34, [[0, 1.75], [-1.52, -0.88], [1.52, -0.88]]);
  solidDrum(k, 0, 0, -0.2, 0.34, 2.15, 2.15, 12);
  solidDrum(k, 0, 0, 0.3, 2.1, 0.3, 1.2, 8);
  k.solid(-0.75, 0.95, 2.1, 5.4, -0.8, 0.8);
}

/** Chess for giants, or for anybody with a van. Two pieces have been replaced by the council. */
function floorChess(k: Kit): void {
  const { far, near, rng } = k;
  const wood = 0x3d4f58, pale = 0xf2e6cd;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) carpet(far, i - 4, i - 3, j - 4, j - 3, 0.02, (i + j) % 2 ? pale : wood);
  far.paint(0x9c5a44);
  for (const s of [-1, 1]) {
    stripe(far, -4.3, s * 4.15, 4.3, s * 4.15, 0.3, 0.03);
    stripe(far, s * 4.15, -4, s * 4.15, 4, 0.3, 0.03);
  }
  const free = Array.from({ length: 64 }, (_, i) => i);
  // Back ranks thin, pawns about: some way into a long afternoon.
  const men = ['king', 'queen', 'rook', 'rook', 'bishop', 'knight', 'pawn', 'pawn', 'pawn', 'pawn'] as const;
  for (const dark of [false, true]) {
    for (const man of men) {
      const near8 = free.filter((q) => (dark ? q >> 3 < 5 : q >> 3 > 2));
      const q = near8[rng.int(0, near8.length - 1)];
      free.splice(free.indexOf(q), 1);
      const x = (q & 7) - 3.5, z = (q >> 3) - 3.5, y = fall(x, z);
      near.shift(x, y, z, rng.range(0, 6));
      const h = chessman(near, dark && man === 'rook' && rng.chance(0.5) ? 'cone' : man, dark ? 0x2d3b45 : 0xf6edd9);
      k.solid(x - 0.27, x + 0.27, 0, h, z - 0.27, z + 0.27);
    }
  }
  near.shift(0, 0, 0);
}

function chessman(d: Dresser, man: 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn' | 'cone', c: number): number {
  if (man === 'cone') {
    cone(d, 0, 0, 0, 1.6);
    return 0.95;
  }
  const h = { king: 1.3, queen: 1.18, rook: 0.82, bishop: 1.05, knight: 0.62, pawn: 0.62 }[man];
  d.paint(c);
  d.drum(0, 0, 0.02, 0.14, 0.36, 0.34, 12);
  d.drum(0, 0, 0.14, 0.24, 0.3, 0.2, 12, false);
  d.drum(0, 0, 0.24, h, 0.2, man === 'rook' ? 0.18 : 0.12, 10, false);
  switch (man) {
    case 'rook':
      d.drum(0, 0, h, h + 0.2, 0.25, 0.27, 10);
      for (let i = 0; i < 5; i++) d.rod([Math.cos(i * 1.257) * 0.2, h + 0.2, Math.sin(i * 1.257) * 0.2], [Math.cos(i * 1.257) * 0.2, h + 0.32, Math.sin(i * 1.257) * 0.2], 0.07, 4, 0.07, true);
      return h + 0.3;
    case 'knight':
      // A horse, from memory.
      d.skin([oval('zx', 0.02, 0, 0.17, 0.13, 0.5, 8), oval('zx', 0.04, 0, 0.16, 0.12, 0.82, 8), oval('zx', 0.1, 0, 0.2, 0.11, 1.02, 8), oval('zx', 0.12, 0, 0.12, 0.08, 1.14, 8)], 2);
      d.skin([oval('xy', 0, 0.98, 0.1, 0.12, 0.12, 8), oval('xy', 0, 0.94, 0.08, 0.09, 0.4, 8), oval('xy', 0, 0.92, 0.05, 0.06, 0.46, 8)], 2);
      for (const s of [-1, 1]) d.rod([s * 0.06, 1.1, 0.04], [s * 0.08, 1.27, 0.02], 0.04, 4, 0.005);
      return 1.15;
    case 'pawn':
      d.drum(0, 0, h - 0.04, h + 0.02, 0.2, 0.18, 10);
      d.ball(0, h + 0.16, 0, 0.18, 0.18, 0.18, 9, 4);
      return h + 0.3;
    case 'bishop':
      d.drum(0, 0, h - 0.04, h + 0.02, 0.21, 0.19, 10);
      d.ball(0, h + 0.2, 0, 0.16, 0.24, 0.16, 9, 5);
      d.bead(0, h + 0.47, 0, 0.055);
      return h + 0.45;
    case 'queen':
      d.drum(0, 0, h, h + 0.26, 0.15, 0.25, 10);
      for (let i = 0; i < 6; i++) d.bead(Math.cos(i * 1.047) * 0.22, h + 0.31, Math.sin(i * 1.047) * 0.22, 0.05);
      d.bead(0, h + 0.33, 0, 0.09);
      return h + 0.35;
    default:
      d.drum(0, 0, h, h + 0.22, 0.17, 0.24, 10);
      d.box(-0.045, 0.045, h + 0.2, h + 0.56, -0.045, 0.045, 0);
      d.box(-0.14, 0.14, h + 0.34, h + 0.43, -0.045, 0.045, 0);
      return h + 0.5;
  }
}

/** A round kiosk, tables under parasols, and lights over all of it. */
function cafe(k: Kit): void {
  const { near: d, far, rng } = k;
  const [a, b] = rng.pick([[0xc2453f, CREAM], [TEAL, CREAM], [0x3f6aa0, WHITE], [0x3f7f55, CREAM]] as const);
  const kx = -2.7, kz = -1.2;
  // The kiosk: eight sides, a counter all round, a striped hat.
  far.paint(tone(a, 0.92)).drum(kx, kz, -0.1, 1.05, 1.2, 1.2, 8, false, false);
  far.paint(CREAM).drum(kx, kz, 1.05, 1.14, 1.42, 1.42, 8);
  d.paint(0xffdca6, 0.95).drum(kx, kz, 1.14, 2.2, 0.84, 0.84, 8, false, false);
  far.paint(tone(TIMBER, 0.8));
  for (let i = 0; i < 8; i++) far.rod([kx + Math.cos((i / 8) * 6.283) * 1.18, 1.1, kz + Math.sin((i / 8) * 6.283) * 1.18], [kx + Math.cos((i / 8) * 6.283) * 1.18, 2.3, kz + Math.sin((i / 8) * 6.283) * 1.18], 0.05, 4);
  far.paint(CREAM).drum(kx, kz, 2.2, 2.42, 1.62, 1.62, 16, false);
  hatOf(far, kx, kz, 2.42, 3.35, 1.7, a, b, 16);
  far.paint(0xc79a55).ball(kx, 3.45, kz, 0.16, 0.2, 0.16, 7, 4);
  // What it sells, on the counter.
  d.small();
  for (let i = 0; i < 5; i++) {
    const t = 0.5 + i * 0.52, x = kx + Math.cos(t) * 1.24, z = kz + Math.sin(t) * 1.24;
    if (i % 2) d.paint(WHITE).drum(x, z, 1.14, 1.27, 0.05, 0.075, 7);
    else d.paint(rng.pick([0xd9956a, 0xe98fa6, 0x8a5a3c])).ball(x, 1.17, z, 0.13, 0.1, 0.13, 7, 3);
  }
  d.small(false);
  const seat = rng.pick([TEAL, CORAL, 0x4a6fa8, 0x7a5a44]);
  for (const [i, [x, z]] of [[0.1, 1.9], [2.9, 1.5], [1.3, -1.5], [-2.9, 2.3], [3.6, -1.7]].entries()) {
    d.small(false);
    if (i !== 3) parasol(d, x, z, 1.35, i % 2 ? b : a, i % 2 ? a : b);
    table(d.small(), x, z, 0.5, CREAM);
    for (let j = 0, n = rng.int(2, 3), t0 = rng.range(0, 6); j < n; j++) {
      const t = t0 + (j / n) * Math.PI * 2;
      chair(d, x + Math.cos(t) * 0.95, z + Math.sin(t) * 0.95, t + Math.PI / 2, seat);
    }
    d.paint(WHITE).drum(x + 0.15, z + 0.1, 0.76, 0.86, 0.035, 0.05, 6);
  }
  d.small(false);
  overheadLights(k, 4.2, 3.3, 2.95);
  // One each side of the way in.
  const pots = [[-1.35, 3.3], [1.55, 3.3]];
  for (const [x, z] of pots) topiary(d, x, z, rng.next());
  k.solid(kx - 1.15, kx + 1.15, -0.1, 2.42, kz - 1.15, kz + 1.15);
  for (const [x, z] of pots) k.solid(x - 0.32, x + 0.32, 0, 1.7, z - 0.32, z + 0.32);
}

/** A pointed roof of two cloths. */
function hatOf(d: Dresser, x: number, z: number, y0: number, y1: number, r: number, a: number, b: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2, u = ((i + 1) / n) * Math.PI * 2, m = 0.52, y = y0 + (y1 - y0) * 0.36;
    const p = (q: number, s: number, h: number): V3 => [x + Math.cos(q) * r * s, h, z + Math.sin(q) * r * s];
    d.paint(i % 2 ? a : b);
    d.quad(p(u, 1, y0), p(t, 1, y0), p(t, m, y), p(u, m, y));
    d.quad(p(u, m, y), p(t, m, y), [x, y1, z], [x, y1, z]);
    d.paint(tone(i % 2 ? a : b, 0.55));
    d.quad(p(t, 1, y0), p(u, 1, y0), [x, y0 + 0.12, z], [x, y0 + 0.12, z]);
  }
}

/** Four poles and the lights between them. */
function overheadLights(k: Kit, x: number, z: number, h: number): void {
  const { near: d, rng } = k, c: V3[] = [[-x, h, -z], [x, h, -z], [x, h, z], [-x, h, z]];
  d.paint(NAVY);
  for (const p of c) d.rod([p[0], fall(x, z) - 0.05, p[2]], [p[0], h + 0.1, p[2]], 0.055, 5);
  const seed = rng.int(0, 9);
  for (let i = 0; i < 4; i++) lights(d, c[i], c[(i + 1) % 4], 0.4, i + seed);
  lights(d, c[0], c[2], 0.55, seed);
  lights(d, c[1], c[3], 0.5, seed + 2);
}

/** A row of stalls, each with its own cloth and its own idea of what people need. */
function market(k: Kit): void {
  const { near: d, rng } = k, n = 3, wide = 3.1;
  const trades = ['fruit', 'flowers', 'cheese', 'hats', 'fish', 'pots'] as const;
  const from = rng.int(0, 5), cloths = [[0xc2453f, CREAM], [TEAL, CREAM], [0x3f6aa0, WHITE], [0xd9698e, 0xfdf3e6], [0x3f7f55, CREAM]] as const;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * (wide + 0.55), [a, b] = cloths[(from + i * 2) % cloths.length];
    d.shift(x, fall(x, 0), rng.range(-0.25, 0.25), rng.range(-0.05, 0.05));
    stall(d, wide, a, b, trades[(from + i) % trades.length], rng);
    k.solid(x - wide / 2, x + wide / 2, 0, 0.95, -0.75, 0.95);
    k.solid(x - wide / 2 - 0.1, x + wide / 2 + 0.1, 2.15, 2.7, -1.0, 1.15);
  }
  d.shift(0, 0, 0);
  const h = 3.1, c: V3[] = [[-5.6, h, 1.9], [-1.85, h + 0.15, 1.9], [1.85, h + 0.15, 1.9], [5.6, h, 1.9]];
  d.paint(TIMBER);
  for (const p of c) d.rod([p[0], fall(p[0], p[2]) - 0.05, p[2]], p, 0.05, 5);
  for (let i = 0; i < 3; i++) lights(d, c[i], c[i + 1], 0.45, i + from);
}

function stall(d: Dresser, w: number, a: number, b: number, trade: 'fruit' | 'flowers' | 'cheese' | 'hats' | 'fish' | 'pots', rng: Kit['rng']): void {
  const h = w / 2, back = 2.75, front = 2.2;
  d.paint(TIMBER);
  for (const x of [-h, h]) {
    d.rod([x, -0.1, 0.95], [x, front, 0.95], 0.05, 4);
    d.rod([x, -0.1, -0.85], [x, back, -0.85], 0.05, 4);
  }
  // Its counter under a cloth, the cloth's stripes its awning's.
  const n = Math.round(w / 0.42);
  for (let i = 0; i < n; i++) {
    const x0 = -h + (w * i) / n, x1 = x0 + w / n;
    d.paint(i % 2 ? a : b).panel(x0, x1, 0.02, 0.9, 0.9);
    d.paint(i % 2 ? a : b, 0.12);
    d.quad([x0, front - 0.08, 1.22], [x1, front - 0.08, 1.22], [x1, back, -1.0], [x0, back, -1.0]);
    d.paint(tone(i % 2 ? a : b, 0.94), 0.12);
    d.quad([x0, front - 0.32, 1.24], [x1, front - 0.32, 1.24], [x1, front - 0.08, 1.24], [x0, front - 0.08, 1.24]);
  }
  d.paint(tone(blend(a, b, 0.5), 0.55), 0.55);
  d.quad([h, front - 0.1, 1.22], [-h, front - 0.1, 1.22], [-h, back - 0.02, -1.0], [h, back - 0.02, -1.0]);
  d.paint(tone(TIMBER, 1.15));
  d.box(-h, h, 0.02, 0.9, -0.5, 0.88, FACE.front | FACE.bottom | FACE.top);
  // The goods lie on a slope towards you.
  const top = (z: number): number => 1.02 - 0.12 * z;
  d.quad([-h, 0.9, 0.9], [h, 0.9, 0.9], [h, top(-0.5), -0.5], [-h, top(-0.5), -0.5]);
  // A bulb for the evening.
  d.paint(DARK).rod([0, back - 0.4, 0.1], [0, back - 0.75, 0.1], 0.012, 3);
  d.paint(0xffdca0, 1, KIND.bulb).bulb(0, back - 0.82, 0.1, 0.1);
  d.small();
  const spots = (per: number, rows: number, put: (x: number, y: number, z: number, i: number, j: number) => void) => {
    for (let j = 0; j < rows; j++) for (let i = 0; i < per; i++) {
      const z = -0.3 + (j * 1.0) / Math.max(1, rows - 1);
      put(-h + 0.22 + ((w - 0.44) * i) / (per - 1), top(z), z, i, j);
    }
  };
  switch (trade) {
    case 'fruit': {
      const c = [0xd6423c, 0xe79a4a, 0x8fb84a, 0xf0d060, 0x8a4a86, 0xe8806a];
      const t = rng.int(0, 5);
      spots(10, 4, (x, y, z, i, j) => d.paint(c[(t + Math.floor(i / 2.5) + (j >> 1) * 2) % 6]).ball(x + (j % 2) * 0.08, y + 0.07, z, 0.12, 0.11, 0.12, 6, 3));
      break;
    }
    case 'flowers':
      spots(7, 3, (x, y, z, i, j) => {
        d.paint([0x7fa9b8, 0xe9dcc0, 0xb0604a][(i + j) % 3]).drum(x, z, y - 0.02, y + 0.22, 0.09, 0.12, 6, false);
        d.leaves(LEAVES[1], 0.2, 0.85, (i * 3 + j) % PETALS.length).ball(x, y + 0.36, z, 0.19, 0.2, 0.19, 6, 3);
      });
      break;
    case 'cheese':
      spots(5, 2, (x, y, z, i, j) => {
        d.paint([0xf0cf70, 0xf3e4b4, 0xd9563f][(i + j) % 3]).drum(x, z, y, y + 0.2, 0.24, 0.24, 11);
        d.paint(0xf8eecb).drum(x, z, y + 0.2, y + 0.34, 0.18, 0.18, 9);
      });
      break;
    case 'hats':
      spots(5, 2, (x, y, z, i, j) => {
        const c = [0x5d2f5b, 0x2f4d86, 0xc2453f, 0x3a4a3f, 0xd8b98a][(i * 2 + j) % 5];
        d.paint(c).drum(x, z, y + 0.02, y + 0.06, 0.25, 0.25, 11);
        d.drum(x, z, y + 0.06, y + (i % 2 ? 0.4 : 0.22), 0.14, 0.16, 9);
        d.paint(CREAM).drum(x, z, y + 0.07, y + 0.12, 0.155, 0.155, 9, false);
      });
      break;
    case 'fish':
      d.paint(0xe6f0f2).quad([-h + 0.1, 0.94, 0.82], [h - 0.1, 0.94, 0.82], [h - 0.1, 1.1, -0.42], [-h + 0.1, 1.1, -0.42]);
      spots(7, 2, (x, y, z, i) => {
        d.paint([0x8fb4c4, 0xe79a8a, 0x6f8fa8][i % 3]).ball(x, y + 0.07, z, 0.09, 0.07, 0.27, 6, 3);
        d.sheet([x - 0.1, y + 0.05, z - 0.4], [x + 0.1, y + 0.05, z - 0.4], [x, y + 0.08, z - 0.24], [x, y + 0.08, z - 0.24]);
      });
      break;
    default:
      spots(6, 3, (x, y, z, i, j) => {
        const c = [0xb0604a, TEAL, 0xe9dcc0, 0x4a6fa8][(i + j * 2) % 4], t = (i * 7 + j * 3) % 5;
        d.paint(c).drum(x, z, y, y + 0.14 + t * 0.02, 0.07, 0.14, 8, false);
        d.drum(x, z, y + 0.14 + t * 0.02, y + 0.28 + t * 0.03, 0.14, 0.08, 8);
      });
  }
  // Crates behind, for later.
  d.picture(PATTERN.crate, 0xf0dcc0);
  d.box(-h + 0.1, -h + 0.75, 0, 0.42, -1.45, -0.95, FACE.bottom);
  if (rng.chance(0.6)) d.box(h - 0.85, h - 0.2, 0, 0.42, -1.5, -1.0, FACE.bottom);
}

/** A wish costs whatever you have. */
function well(k: Kit): void {
  const { near: d, far, rng } = k, n = 12, r = 1.05;
  far.picture(PATTERN.stone, 0xe6d6bc).drum(0, 0, -0.08, 0.82, r, r, n, false, false);
  far.paint(STONE).drum(0, 0, 0.82, 0.95, r + 0.1, r + 0.1, n, false);
  far.rim(0, 0.95, 0, r - 0.26, r + 0.1, n);
  d.paint(0x2c4a55, 0.3, KIND.water).disc(0, 0.7, 0, r - 0.2, n);
  far.paint(TIMBER);
  for (const s of [-1, 1]) far.box(s * 1.0 - 0.09, s * 1.0 + 0.09, 0.8, 2.6, -0.09, 0.09, FACE.bottom);
  d.rod([-1.05, 1.85, 0], [1.3, 1.85, 0], 0.07, 7, 0.07, true);
  d.rod([1.3, 1.85, 0], [1.3, 1.5, 0.12], 0.035, 5);
  d.rod([1.3, 1.5, 0.12], [1.55, 1.5, 0.12], 0.035, 5, 0.035, true);
  d.paint(0xd9c39a).rod([0.1, 1.8, 0], [0.1, 1.38, 0], 0.02, 4);
  d.drum(-0.05, 0, 1.76, 1.94, 0.13, 0.13, 8, false);
  d.paint(tone(TIMBER, 0.85)).drum(0.1, 0, 1.08, 1.38, 0.15, 0.19, 9, false);
  // Its roof, too good for it.
  far.picture(PATTERN.shingle, blend(0xb5523f, k.accent, 0.3));
  for (const s of [-1, 1]) for (const [a, b] of [[-1.5, 0], [0, 1.5]]) far.quad([s * a, 2.35, s * 1.05], [s * b, 2.35, s * 1.05], [s * b, 3.2, 0], [s * a, 3.2, 0]);
  far.paint(tone(TIMBER, 0.7));
  far.quad([1.5, 2.33, -1.05], [-1.5, 2.33, -1.05], [-1.5, 3.17, 0], [1.5, 3.17, 0]);
  for (const s of [-1, 1]) {
    far.paint(tone(TIMBER, 0.6)).quad([s * 1.5, 2.3, s * 1.05], [s * -1.5, 2.3, s * 1.05], [s * -1.5, 3.14, 0], [s * 1.5, 3.14, 0]);
    far.paint(CREAM).sheet([s * 1.42, 2.35, s * 1.0], [s * 1.42, 2.35, s * -1.0], [s * 1.42, 3.16, 0], [s * 1.42, 3.16, 0]);
  }
  for (const t of [0.7, 2.1, 3.9, 5.4]) pot(d, Math.cos(t) * 1.55, Math.sin(t) * 1.55, fall(1.5, 0), rng.next());
  solidDrum(k, 0, 0, -0.2, 0.94, r + 0.1, r + 0.1, 8);
  k.solid(-1.4, 1.4, 2.4, 3.1, -0.7, 0.7);
}

/** Eight posts, a hat, and the Quiet Band's instruments. The band is at lunch. */
function bandstand(k: Kit): void {
  const { far: d, near } = k, n = 8, R = 3.35;
  const [a, b] = [[CORAL, WHITE], [TEAL, WHITE], [0x4a6fa8, WHITE]][k.which % 3];
  const p = (i: number, r: number, y: number): V3 => [Math.cos(((i + 0.5) / n) * Math.PI * 2) * r, y, Math.sin(((i + 0.5) / n) * Math.PI * 2) * r];
  d.picture(PATTERN.stone, 0xe9dcc6);
  for (let i = 0; i < n; i++) d.quad(p(i + 1, 3.7, -0.12), p(i, 3.7, -0.12), p(i, 3.7, 0.55), p(i + 1, 3.7, 0.55), 0.86, 1);
  d.paint(tone(TIMBER, 1.25));
  for (let i = 0; i < n; i++) d.quad(p(i + 1, 3.75, 0.56), p(i, 3.75, 0.56), [0, 0.56, 0], [0, 0.56, 0]);
  // Steps up to it.
  d.paint(STONE);
  for (let i = 0; i < 3; i++) d.box(-1.1, 1.1, -0.1, 0.42 - i * 0.16, 3.4, 3.85 + i * 0.34, FACE.back | FACE.bottom);
  for (let i = 0; i < n; i++) {
    const q = p(i, R, 0.56), t = p(i, R, 3.3), e = p(i + 1, R, 0.56);
    d.paint(WHITE).rod(q, t, 0.075, 7);
    d.drum(q[0], q[2], 0.56, 0.8, 0.13, 0.12, 7);
    // Railings, but for the way in (the side that looks at z).
    if (i === 1) continue;
    near.paint(WHITE).rod([q[0], 1.42, q[2]], [e[0], 1.42, e[2]], 0.045, 5);
    near.picture(PATTERN.lattice, 0xffffff);
    near.sheet([e[0], 0.7, e[2]], [q[0], 0.7, q[2]], [q[0], 1.4, q[2]], [e[0], 1.4, e[2]]);
  }
  d.paint(CREAM).drum(0, 0, 3.2, 3.5, 3.62, 3.62, 16, false);
  d.paint(tone(CREAM, 0.6)).drum(0, 0, 3.5, 3.2, 3.5, 3.5, 16, false);
  hatOf(d, 0, 0, 3.46, 5.35, 3.85, a, b, 16);
  d.paint(CREAM).drum(0, 0, 5.05, 5.5, 0.5, 0.42, 10, false);
  d.paint(a).drum(0, 0, 5.5, 6.05, 0.62, 0.04, 10);
  d.paint(0xc79a55).ball(0, 6.16, 0, 0.15, 0.18, 0.15, 8, 4);
  for (let i = 0; i < n; i++) lights(near, p(i, 3.72, 3.36), p(i + 1, 3.72, 3.36), 0.24, i);
  near.shift(0, 0.56, 0);
  band({ ...k, solid: () => undefined });
  near.shift(0, 0, 0);
  solidDrum(k, 0, 0, -0.3, 0.55, 3.72, 3.72, 8);
  k.solid(-1.1, 1.1, -0.2, 0.3, 3.4, 4.3);
  solidDrum(k, 0, 0, 3.3, 5.4, 3.7, 0.4, 8);
}

// ------------------------------------------------------------------------------------------------ to play

/** Two hoops, three rows to watch from, and a ball nobody can get down. */
function court(k: Kit): void {
  const { far, near } = k, w = 7.6, z = 4.1, y0 = 0.045;
  carpet(far, -w, w, -z, z, 0.03, [0xc4574a, 0x3f6f8f][k.which % 2]);
  carpet(far, -w + 0.7, w - 0.7, -z + 0.6, z - 0.6, 0.036, [0x2f7f85, 0xc98a6c][k.which % 2]);
  far.paint(0xf6efe0);
  const a = w - 0.7, b = z - 0.6;
  for (const s of [-1, 1]) {
    stripe(far, -a, s * b, a, s * b, 0.09, y0);
    stripe(far, s * a, -b, s * a, b, 0.09, y0);
    stripe(far, s * (a - 3.0), -1.5, s * (a - 3.0), 1.5, 0.09, y0);
    for (const q of [-1.5, 1.5]) stripe(far, s * a, q, s * (a - 3.0), q, 0.09, y0);
    arcOf(far, s * (a - 3.0), 0, 1.1, s > 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI, 7, y0);
  }
  stripe(far, 0, -b, 0, b, 0.09, y0);
  arcOf(far, 0, 0, 1.2, 0, Math.PI * 2, 16, y0);
  for (const s of [-1, 1]) {
    const x = s * (w + 0.1), y = fall(x, 0) - 0.1, b = s * (w - 1.05);
    near.paint(NAVY).rod([x, y, 0], [x, 2.7, 0], 0.11, 6);
    near.rod([x, 2.6, 0], [b, 3.0, 0], 0.08, 5);
    near.paint(WHITE);
    near.sheet([b, 2.55, s * 0.9], [b, 2.55, s * -0.9], [b, 3.6, s * -0.9], [b, 3.6, s * 0.9]);
    near.paint(CORAL).sheet([b - s * 0.012, 2.85, s * 0.3], [b - s * 0.012, 2.85, s * -0.3], [b - s * 0.012, 3.25, s * -0.3], [b - s * 0.012, 3.25, s * 0.3]);
    torus(near, b - s * 0.42, 2.8, 0, 0.28, 0.025, 12, 4, 0, true);
    near.small().paint(0xf2ede0);
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2, u = t + 0.39;
      near.rod([b - s * 0.42 + Math.cos(t) * 0.27, 2.79, Math.sin(t) * 0.27], [b - s * 0.42 + Math.cos(u) * 0.17, 2.42, Math.sin(u) * 0.17], 0.01, 3);
    }
    near.small(false);
    k.solid(x - 0.13, x + 0.13, 0, 2.7, -0.13, 0.13);
  }
  near.paint(0xcf7040).ball(w - 1.2, 3.02, 0.1, 0.13, 0.13, 0.13, 8, 5);
  // Rows of planks.
  near.paint(TIMBER);
  for (let i = 0; i < 3; i++) {
    const y = 0.42 + i * 0.38, b = -z - 0.35 - i * 0.62;
    near.box(-4, 4, y - 0.08, y, b - 0.25, b + 0.17, 0);
    for (const x of [-3.6, -1.2, 1.2, 3.6]) near.paint(DARK).box(x - 0.05, x + 0.05, -0.2, y - 0.08, b - 0.2, b + 0.12, FACE.top | FACE.bottom);
    near.paint(TIMBER);
  }
  // Somebody's coat, and somebody's lunch.
  near.small().paint(TEAL).ball(-2.4, 0.44, -z - 0.35, 0.3, 0.12, 0.17, 7, 3, true);
  near.paint(0xe9dcc0).box(1.1, 1.35, 0.8, 1.0, -z - 1.05, -z - 0.9, 0);
  k.solid(-4, 4, 0, 0.42, -z - 0.6, -z - 0.18);
  k.solid(-4, 4, 0, 0.8, -z - 1.22, -z - 0.6);
  k.solid(-4, 4, 0, 1.18, -z - 1.84, -z - 1.22);
}

/** Lines on the grass, two goals, four flags. */
function pitch(k: Kit): void {
  const { near: d, far } = k, w = 9.8, z = 6.2, y = 0.03;
  far.paint(0xf4f1e6);
  for (const s of [-1, 1]) {
    stripe(far, -w, s * z, w, s * z, 0.14, y);
    stripe(far, s * w, -z, s * w, z, 0.14, y);
    stripe(far, s * (w - 2.6), -2.8, s * (w - 2.6), 2.8, 0.12, y);
    for (const q of [-2.8, 2.8]) stripe(far, s * w, q, s * (w - 2.6), q, 0.12, y);
  }
  stripe(far, 0, -z, 0, z, 0.12, y);
  arcOf(far, 0, 0, 1.8, 0, Math.PI * 2, 18, y, 0.12);
  for (const s of [-1, 1]) {
    const g = 1.9, h = 1.9, x = s * w, b = s * (w + 1.0), f = fall(w, 0) - 0.05;
    d.paint(WHITE);
    for (const q of [-g, g]) {
      d.rod([x, f, q], [x, h, q], 0.06, 6);
      d.rod([x, h, q], [b, h * 0.75, q], 0.03, 4);
      d.rod([b, h * 0.75, q], [b, f, q], 0.03, 4);
    }
    d.rod([x, h, -g - 0.06], [x, h, g + 0.06], 0.06, 6);
    d.small().paint(0xe9e6da);
    // The net: strings, near enough.
    for (let i = 1; i < 8; i++) {
      const q = -g + (2 * g * i) / 8;
      d.rod([x, h, q], [b, h * 0.75, q], 0.011, 3);
      d.rod([b, h * 0.75, q], [b, f, q], 0.011, 3);
    }
    for (const t of [0.25, 0.5, 0.75]) d.rod([b, h * 0.75 * t, -g], [b, h * 0.75 * t, g], 0.011, 3);
    for (const q of [-g, g]) for (const t of [0.33, 0.66]) d.rod([x, h * t, q], [b, h * 0.75 * t, q], 0.011, 3);
    d.small(false);
    for (const q of [-z, z]) {
      d.paint(CREAM).rod([x, f, q], [x, 1.3, q], 0.03, 4);
      hang(d, x, x + 0.42, 1.28, 0.98, q, CORAL, 0.8);
    }
  }
  d.paint(WHITE).ball(1.1, 0.14, 0.7, 0.13, 0.13, 0.13, 8, 5);
}

/** Swings, a slide, a see-saw, a sandpit with a castle, and a small car on a spring. */
function playground(k: Kit): void {
  const { near: d, far, rng } = k;
  far.paint(0xd98f7e);
  patch(far, -3.6, -1.6, 3.0, 0.02);
  far.paint(0x7fb0a8);
  patch(far, 1.6, 0.2, 3.5, 0.035, 22);
  far.paint(0xe9c9a0);
  patch(far, 4.4, -2.4, 1.6, 0.05, 14);
  // Swings.
  d.paint(TEAL);
  for (const x of [-5.6, -2.0]) for (const s of [-1, 1]) d.rod([x, -0.05, -1.6 + s * 1.0], [x, 2.5, -1.6], 0.06, 5);
  d.rod([-5.75, 2.5, -1.6], [-1.85, 2.5, -1.6], 0.065, 6, 0.065, true);
  for (const [i, x] of [-4.7, -2.9].entries()) {
    const lean = i ? 0.35 : -0.1;
    d.paint(STEEL);
    for (const s of [-0.22, 0.22]) d.rod([x + s, 2.48, -1.6], [x + s, 0.55, -1.6 + lean], 0.015, 3);
    d.paint(i ? CORAL : 0x3f6aa0).box(x - 0.28, x + 0.28, 0.5, 0.56, -1.74 + lean, -1.46 + lean, 0);
  }
  // The slide, down from a tower with a hat.
  d.paint(0x4a6fa8);
  for (const [x, z] of [[0.3, -2.2], [1.7, -2.2], [0.3, -0.8], [1.7, -0.8]]) d.rod([x, -0.05, z], [x, 2.9, z], 0.07, 5);
  d.paint(TIMBER).box(0.2, 1.8, 1.42, 1.52, -2.3, -0.7, 0);
  d.picture(PATTERN.planks, CORAL);
  for (const [x0, x1] of [[0.24, 0.3], [1.7, 1.76]]) d.box(x0, x1, 1.55, 2.1, -2.2, -0.8, FACE.top | FACE.bottom);
  hatOf(d, 1.0, -1.5, 2.85, 3.75, 1.25, CORAL, CREAM, 8);
  const chute: [number, number][] = [[-0.72, 1.52], [0.4, 1.2], [1.5, 0.62], [2.4, 0.28], [3.0, 0.24]];
  for (let i = 0; i + 1 < chute.length; i++) {
    const [z0, y0] = chute[i], [z1, y1] = chute[i + 1];
    d.paint(0xf0d078).sheet([0.62, y1, z1], [1.38, y1, z1], [1.38, y0, z0], [0.62, y0, z0]);
    d.paint(CORAL);
    for (const x of [0.6, 1.4]) d.sheet([x, y1 - 0.04, z1], [x, y0 - 0.04, z0], [x, y0 + 0.17, z0], [x, y1 + 0.17, z1]);
  }
  d.rod([1.0, -0.05, 2.7], [1.0, 0.25, 2.7], 0.06, 5);
  d.paint(TIMBER);
  for (let i = 0; i < 5; i++) d.rod([0.35, 0.28 + i * 0.27, -2.35], [1.65, 0.28 + i * 0.27, -2.35], 0.03, 4);
  // The see-saw, one end down as always.
  d.paint(NAVY).drum(3.6, 1.7, 0, 0.42, 0.22, 0.1, 8);
  d.shift(3.6, 0.46, 1.7, 0.5).tip(0.16);
  d.paint(CORAL).box(-0.16, 0.16, 0, 0.07, -1.7, 1.7, 0);
  d.paint(NAVY);
  for (const s of [-1, 1]) {
    d.rod([0, 0.06, s * 1.25], [0, 0.4, s * 1.25], 0.025, 4);
    d.rod([-0.15, 0.4, s * 1.25], [0.15, 0.4, s * 1.25], 0.025, 4);
  }
  d.shift(0, 0, 0);
  // The sandpit and its castle.
  d.paint(TIMBER);
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * Math.PI * 2, u = ((i + 1) / 6) * Math.PI * 2;
    d.rod([4.4 + Math.cos(t) * 1.6, 0.08, -2.4 + Math.sin(t) * 1.6], [4.4 + Math.cos(u) * 1.6, 0.08, -2.4 + Math.sin(u) * 1.6], 0.12, 6);
  }
  d.small().paint(0xe2bf90);
  for (const [x, z, h] of [[4.3, -2.6, 0.45], [4.7, -2.3, 0.32], [4.0, -2.2, 0.32], [4.5, -2.95, 0.3]]) {
    d.drum(x, z, 0.03, h, 0.17, 0.13, 7);
    d.drum(x, z, h, h + 0.15, 0.17, 0.01, 7, false);
  }
  d.paint(CORAL).drum(5.1, -1.6, 0.05, 0.27, 0.09, 0.13, 7, false);
  // A car of one's own.
  d.small(false).paint(0x2a2f3a);
  for (let i = 0; i < 4; i++) d.drum(-1.2, 2.4, i * 0.09, i * 0.09 + 0.045, 0.13, 0.13, 8);
  d.shift(-1.2, 0, 2.4, rng.range(-0.6, 0.6)).paint(TEAL);
  carShape(d, 0.22, 0.42);
  carParts(d, 0.22, 0.42, () => d.paint(DARK), () => d.paint(WHITE));
  d.shift(0, 0, 0);
  d.picture(PATTERN.hopscotch, 0xffffff);
  for (let i = 0; i < 2; i++) d.quad([-4.2 + i * 1.05, 0.035 + fall(3.5, 2.6), 3.6], [-3.2 + i * 1.05, 0.035 + fall(3.5, 2.6), 3.6], [-3.2 + i * 1.05, 0.035 + fall(3.5, 1.6), 1.7], [-4.2 + i * 1.05, 0.035 + fall(3.5, 1.6), 1.7]);
  k.solid(0.2, 1.8, 1.4, 1.55, -2.3, -0.7);
  k.solid(0.3, 1.7, 2.85, 3.4, -2.2, -0.8);
}

/** Two tables, nets up, somebody winning. */
function pingpong(k: Kit): void {
  const { near: d } = k;
  for (const [i, x] of [-1.9, 1.9].entries()) {
    d.shift(x, fall(x, 0), 0, i ? 0.08 : -0.05);
    d.paint(DARK);
    for (const [a, b] of [[-0.6, -1.1], [0.6, -1.1], [-0.6, 1.1], [0.6, 1.1]]) d.rod([a, -0.05, b], [a, 0.74, b], 0.035, 4);
    d.paint([0x2f6f8f, 0x3f7f55][i]).box(-0.78, 0.78, 0.72, 0.77, -1.4, 1.4, 0);
    d.paint(WHITE);
    for (const a of [-0.76, 0, 0.76]) d.quad([a - 0.02, 0.774, 1.38], [a + 0.02, 0.774, 1.38], [a + 0.02, 0.774, -1.38], [a - 0.02, 0.774, -1.38]);
    for (const b of [-1.38, 1.34]) d.quad([-0.78, 0.774, b + 0.04], [0.78, 0.774, b + 0.04], [0.78, 0.774, b], [-0.78, 0.774, b]);
    d.picture(PATTERN.lattice, 0xffffff).sheet([-0.88, 0.77, 0], [0.88, 0.77, 0], [0.88, 0.94, 0], [-0.88, 0.94, 0]);
    d.small().paint(CORAL).drum(0.35, 0.8 - i * 1.7, 0.78, 0.8, 0.085, 0.085, 9);
    d.paint(WHITE).bead(-0.2, 0.8, 0.5, 0.025);
    d.small(false);
    k.solid(x - 0.8, x + 0.8, 0, 0.78, -1.42, 1.42);
  }
  d.shift(0, 0, 0);
}

// ------------------------------------------------------------------------------------------------ gardens

/** A hedge clipped into a car. The hedge was here first. */
function hedgeCar(k: Kit): void {
  const { far: d, near, rng } = k, y = 0.34, s = 1.3;
  d.paint(tone(STONE, 0.92)).drum(0, 0, -0.1, 0.36, 3.2, 3.15, 22, false);
  d.paint(STONE).rim(0, 0.36, 0, 2.95, 3.15, 22);
  d.paint(0x6b4a35).disc(0, 0.31, 0, 2.97, 22);
  // A ring of flowers.
  const petal = rng.int(0, PETALS.length - 1);
  for (let i = 0; i < 18; i++) {
    const t = (i / 18) * Math.PI * 2;
    near.leaves(LEAVES[1], 0.1, 0.72, i % 2 ? petal : (petal + 2) % PETALS.length).ball(Math.cos(t) * 2.66, y - 0.04, Math.sin(t) * 2.66, 0.44, 0.34, 0.44, 6, 2, true);
  }
  // Side on, so it is seen for what it is.
  d.shift(0, 0, 0, -Math.PI / 2 + 0.3).leaves(LEAVES[0], 0.05);
  carShape(d, y - 0.1, s);
  carParts(d, y - 0.1, s, () => d.leaves(tone(LEAVES[2], 0.72), 0.05), () => d.leaves(LEAVES[1], 0.05, 1, 2));
  d.leaves(LEAVES[0], 0.08);
  for (const q of [-1, 1]) {
    const p: V3[] = [[q * 1.0, 1.35, 0.2], [q * 1.75, 1.95, 0.25], [q * 1.95, 3.2, 0.3]];
    hose(d, p, 0.2, 7);
    d.leaves(LEAVES[1], 0.1);
    hand(d, p[2], unit([q * 0.12, 1, 0]), [-q, q * 0.12 * -q, 0], 1.15);
    d.leaves(LEAVES[0], 0.08);
  }
  d.shift(0, 0, 0);
  // The gardener's ladder. The gardener is pleased with it.
  near.paint(TIMBER);
  for (const x of [-0.24, 0.24]) {
    near.rod([-2.4 + x, -0.05, 3.25], [-2.25 + x * 0.7, 1.9, 2.75], 0.035, 4);
    near.rod([-2.4 + x, -0.05, 2.3], [-2.25 + x * 0.7, 1.9, 2.75], 0.03, 4);
  }
  for (let i = 1; i < 6; i++) near.rod([-2.62 + i * 0.035, i * 0.32, 3.25 - i * 0.084], [-2.18 + i * 0.012, i * 0.32, 3.25 - i * 0.084], 0.028, 4);
  flood(near, 0.34, [[0.4, 1.95], [-1.9, 1.5], [2.0, -1.4], [-0.4, -2.0]]);
  solidDrum(k, 0, 0, -0.2, 0.34, 3.12, 3.12, 12);
  const c = Math.cos(-Math.PI / 2 + 0.3), e = Math.sin(-Math.PI / 2 + 0.3);
  // Its body and its cabin as boxes along it.
  for (const [hw, z0, z1, y0, y1] of [[1.1, -2.0, 2.0, 0.4, 1.7], [0.95, -1.5, 0.7, 1.7, 2.4]]) {
    const pos: number[] = [];
    for (const [a, h, b] of [[-hw, y0, z0], [hw, y0, z0], [hw, y0, z1], [-hw, y0, z1], [-hw, y1, z0], [hw, y1, z0], [hw, y1, z1], [-hw, y1, z1]]) pos.push(a * c - b * e, h, a * e + b * c);
    k.solidMesh(pos, [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 5, 1, 0, 4, 5, 1, 6, 2, 1, 5, 6, 2, 7, 3, 2, 6, 7, 3, 4, 0, 3, 7, 4]);
  }
}

/** Deep enough for ducks. */
function pond(k: Kit): void {
  const { near: d, far, rng } = k, n = 26;
  const wobble = [rng.range(0, 6), rng.range(0, 6)];
  const at = (i: number, s: number): [number, number] => {
    const t = (i / n) * Math.PI * 2, r = 1 + 0.1 * Math.sin(t * 2 + wobble[0]) + 0.06 * Math.sin(t * 3 + wobble[1]);
    return [Math.cos(t) * 4.7 * r * s, Math.sin(t) * 3.3 * r * s];
  };
  /** A sheet over the pond's outline. */
  const sheet = (dresser: Dresser, s: number, y: number): void => {
    const c = dresser.vertex(0, y, 0, 0, 1, 0, 0.5, 0.5);
    for (let i = 0; i < n; i++) {
      const [x, z] = at(i, s);
      dresser.vertex(x, y + fall(x, z), z, 0, 1, 0, 0.5 + x / 14, 0.5 + z / 14);
    }
    for (let i = 0; i < n; i++) dresser.triangle(c, c + 1 + ((i + 1) % n), c + 1 + i);
  };
  sheet(far.paint(0x8f7a58), 1.08, 0.02);
  sheet(far.paint(0x4d9fa6, 0.35, KIND.water), 1, 0.045);
  // Stones round it, where somebody had stones.
  for (let i = 0; i < n * 2; i++) {
    if (rng.chance(0.28)) continue;
    const [x, z] = at(i / 2, 1.05), r = rng.range(0.16, 0.32);
    d.paint(blend(0xb9b0a0, 0x8f8a80, rng.next())).ball(x, fall(x, z), z, r * 1.25, r * 0.8, r, 6, 2, true);
  }
  for (let c = 0; c < 6; c++) {
    const i = rng.int(0, n - 1), [x, z] = at(i, 0.97);
    if (z > 1.8) continue;
    for (let j = 0; j < 8; j++) {
      const a = x + rng.range(-0.45, 0.45), b = z + rng.range(-0.35, 0.35), h = rng.range(0.8, 1.55), l = rng.range(-0.18, 0.18);
      d.leaves(LEAVES[j % 3], 0.3).rod([a, 0, b], [a + l, h, b + l * 0.6], 0.032, 3, 0.012);
      if (j % 3 === 0) d.small().paint(0x6b4632).rod([a + l * 0.8, h * 0.82, b + l * 0.5], [a + l, h + 0.02, b + l * 0.6], 0.05, 5, 0.045, true);
      d.small(false);
    }
  }
  d.small();
  for (let i = 0; i < 11; i++) {
    const t = rng.range(0, 6.28), r = rng.range(0.35, 0.85), x = Math.cos(t) * 4.2 * r, z = Math.sin(t) * 2.8 * r;
    d.paint(LEAVES[i % 3]).disc(x, 0.06 + fall(x, z), z, rng.range(0.2, 0.36), 8);
    if (i % 3 === 0) d.paint(0xf3b7c4).ball(x, 0.07, z, 0.13, 0.13, 0.13, 6, 2, true);
  }
  // A family, in order.
  const t0 = rng.range(0, 6);
  for (let i = 0; i < 5; i++) {
    const t = t0 + i * 0.26;
    d.shift(Math.cos(t) * 2.4, 0.05, Math.sin(t) * 1.6, t + Math.PI / 2);
    if (i) {
      d.paint(0xf3cf55).ball(0, 0.05, 0, 0.11, 0.08, 0.08, 6, 2);
      d.bead(0.09, 0.15, 0, 0.055);
    } else duck(d, 0, 0, 0);
  }
  d.small(false).shift(0, 0, 0);
  // A jetty, for sitting on the end of.
  d.picture(PATTERN.deck, 0xffffff);
  d.quad([-0.6, 0.42, 4.1], [0.6, 0.42, 4.1], [0.6, 0.42, 2.5], [-0.6, 0.42, 2.5]);
  d.quad([-0.6, 0.42, 2.5], [0.6, 0.42, 2.5], [0.6, 0.42, 0.9], [-0.6, 0.42, 0.9]);
  d.paint(tone(TIMBER, 0.7)).box(-0.6, 0.6, 0.32, 0.41, 0.9, 4.1, FACE.top);
  for (const [x, z] of [[-0.52, 1.0], [0.52, 1.0], [-0.52, 2.6], [0.52, 2.6], [-0.52, 4.0], [0.52, 4.0]]) d.rod([x, -0.1, z], [x, z < 1.5 ? 0.85 : 0.4, z], 0.07, 6, 0.07, true);
  d.shift(2.1, 0.02, 2.1, 0.7);
  hull(d, 2.6, 0.95, 0.42, 0xc2453f, WHITE, 0x8a5a3c, 0);
  d.shift(0, 0, 0);
}

/** Beds, a greenhouse, a scarecrow dressed for the office, and a shed with opinions. */
function plot(k: Kit): void {
  const { near: d, rng } = k;
  allotment({ ...k, wide: 7.8, deep: 4.8 });
  // A fence to keep the rabbits in.
  d.picture(PATTERN.picket, rng.pick([WHITE, 0xbfd4c8, 0xf0dcc4]));
  for (let i = 0; i < 6; i++) if (i !== 1) d.sheet([-4.1 + i * 1.37, fall(4, 2.9) - 0.02, 2.95], [-4.1 + (i + 1) * 1.37, fall(4, 2.9) - 0.02, 2.95], [-4.1 + (i + 1) * 1.37, 0.72, 2.95], [-4.1 + i * 1.37, 0.72, 2.95]);
}

// ------------------------------------------------------------------------------------------------ by the water

/** A boat's shell, its bow to x, its keel at y 0; `deck` is how far under the rail its floor is. */
function hull(d: Dresser, l: number, beam: number, h: number, low: number, high: number, floor: number, deck: number): void {
  // Half sections from keel to rail; full amidships, sharp at the bow, square at the stern.
  const stations = [-0.5, -0.42, -0.2, 0.05, 0.25, 0.4, 0.5];
  const width = [0.72, 0.84, 1, 0.98, 0.74, 0.4, 0.03], sheer = [1.08, 1.03, 1, 1.02, 1.12, 1.26, 1.4], keel = [0.18, 0.08, 0, 0, 0.05, 0.2, 0.55];
  const half = (i: number): [number, number][] => {
    const b = (beam / 2) * width[i], y0 = h * keel[i], y1 = h * sheer[i], m = y0 + (y1 - y0) * 0.45;
    return [[0.03 * beam * width[i], y0], [b * 0.62, y0 + (m - y0) * 0.45], [b * 0.92, m], [b, y1]];
  };
  const at = (i: number, j: number, s: number): V3 => [stations[i] * l, half(i)[j][1], half(i)[j][0] * s];
  for (let i = 0; i + 1 < stations.length; i++) {
    for (const s of [1, -1]) {
      for (let j = 0; j < 3; j++) {
        d.paint(j < 2 ? low : high);
        // Seen from its side the bow is on the right for s = 1.
        const q = [at(i, j, s), at(i + 1, j, s), at(i + 1, j + 1, s), at(i, j + 1, s)];
        if (s > 0) d.quad(q[0], q[1], q[2], q[3]);
        else d.quad(q[1], q[0], q[3], q[2]);
      }
      // Its inside, down to the floor.
      d.paint(tone(high, 0.72));
      const a = at(i, 3, s), b = at(i + 1, 3, s), y = h * deck;
      const e: V3 = [a[0], Math.min(a[1], y), a[2] * 0.93], f: V3 = [b[0], Math.min(b[1], y), b[2] * 0.93];
      if (s > 0) d.quad(f, e, a, b);
      else d.quad(e, f, b, a);
      d.paint(floor);
      if (s > 0) d.quad(e, f, [f[0], f[1], 0], [e[0], e[1], 0]);
      else d.quad(f, e, [e[0], e[1], 0], [f[0], f[1], 0]);
      // The rail.
      d.paint(tone(low, 0.85)).rod(a, b, 0.045, 5);
    }
  }
  d.paint(low);
  for (let j = 0; j < 3; j++) d.quad(at(0, j, -1), at(0, j, 1), at(0, j + 1, 1), at(0, j + 1, -1));
}

/** Hauled out for painting, some time ago. */
function boat(k: Kit): void {
  const { far: d, near, rng } = k, sail = k.which % 2 === 1;
  const [low, high] = rng.pick([[0xb5473c, WHITE], [0x2f6f77, 0xf4e8d2], [0x2f4d86, WHITE], [0x3f7f55, 0xf4e8d2], [0xc98a5a, 0xdfe9ee]] as const);
  const y = 0.62, l = 7.4, beam = 2.5, h = 1.35;
  // Its cradle.
  near.paint(TIMBER);
  for (const x of [-2.1, 0.2, 2.2]) {
    near.box(x - 0.12, x + 0.12, -0.15, 0.56, -0.9, 0.9, FACE.bottom);
    for (const s of [-1, 1]) near.rod([x, -0.1, s * 1.5], [x, 1.25, s * 0.98], 0.07, 4);
  }
  d.shift(0, y, 0);
  hull(d, l, beam, h, low, high, 0xb98a5e, 0.72);
  if (sail) {
    d.paint(0xe9dcc4).rod([0.5, 0.9, 0], [0.5, 8.4, 0], 0.075, 6, 0.045);
    d.rod([0.45, 2.1, 0], [-2.9, 1.95, 0], 0.055, 5);
    // Its sail, rolled up on the boom.
    d.paint(CREAM).rod([0.3, 2.28, 0], [-2.7, 2.12, 0], 0.16, 7, 0.1, true);
    near.paint(DARK);
    for (const p of [[3.5, 1.75, 0], [-3.6, 1.45, 0], [0.4, 1.35, 1.2], [0.4, 1.35, -1.2]] as V3[]) near.rod(p, [0.5, 8.1, 0], 0.014, 3);
    d.paint(high).box(-1.2, 1.4, 0.9, 1.75, -0.7, 0.7, 0);
    near.paint(0x9fd0e0, 0.5);
    for (const s of [-1, 1]) for (const x of [-0.6, 0.1, 0.8]) near.quad([x - s * 0.2, 1.3, s * 0.71], [x + s * 0.2, 1.3, s * 0.71], [x + s * 0.2, 1.55, s * 0.71], [x - s * 0.2, 1.55, s * 0.71]);
    // A flag, in case.
    hang(near, 0.5, 1.1, 8.35, 7.95, 0, low, 1);
  } else {
    // The wheelhouse.
    d.paint(high).box(-1.9, -0.1, 0.9, 2.75, -0.78, 0.78, 0);
    d.paint(low).box(-2.1, 0.15, 2.75, 2.9, -0.95, 0.95, 0);
    near.picture(PATTERN.skylight, 0xffffff, 0.8);
    near.quad([-0.09, 1.85, 0.62], [-0.09, 1.85, -0.62], [-0.09, 2.5, -0.62], [-0.09, 2.5, 0.62]);
    for (const s of [-1, 1]) near.quad([-1.0 - s * 0.6, 1.85, s * 0.79], [-1.0 + s * 0.6, 1.85, s * 0.79], [-1.0 + s * 0.6, 2.5, s * 0.79], [-1.0 - s * 0.6, 2.5, s * 0.79]);
    d.paint(NAVY).rod([-1.6, 2.9, 0], [-1.6, 4.6, 0], 0.05, 5);
    near.paint(0xff6a4a, 1, KIND.bulb).bead(-1.6, 4.68, 0, 0.09);
    d.paint(DARK).drum(-0.6, 0, 2.9, 3.35, 0.12, 0.14, 7);
    // Nets, floats, and a ring for whoever falls in.
    near.paint(TEAL).ball(1.5, 1.0, 0, 0.75, 0.32, 0.6, 8, 3, true);
    for (let i = 0; i < 5; i++) near.paint(i % 2 ? CORAL : WHITE).ball(1.0 + i * 0.27, 1.27 + (i % 2) * 0.06, (i % 3) * 0.25 - 0.25, 0.13, 0.13, 0.13, 6, 3);
    near.paint(CORAL);
    torus(near, -1.0, 1.35, 0.83, 0.26, 0.07, 12, 5);
  }
  d.shift(0, 0, 0);
  near.shift(0, 0, 0);
  // The ladder up to it, and the paint that will be used tomorrow.
  near.paint(TIMBER);
  for (const x of [-2.75, -2.3]) near.rod([x, -0.05, 1.95], [x, 2.15, 1.2], 0.035, 4);
  for (let i = 1; i < 7; i++) near.rod([-2.75, i * 0.31, 1.95 - i * 0.106], [-2.3, i * 0.31, 1.95 - i * 0.106], 0.025, 4);
  near.small();
  for (let i = 0; i < 3; i++) near.paint(i === 1 ? low : STEEL).drum(1.2 + i * 0.4, 1.9 + (i % 2) * 0.15, 0, 0.24, 0.13, 0.13, 8);
  k.solid(-3.5, 2.3, 0.5, 2.0, -1.15, 1.15);
  k.solid(2.3, 3.5, 1.0, 2.3, -0.5, 0.5);
  if (!sail) k.solid(-2.0, 0.1, 2.0, 3.5, -0.85, 0.85);
}

const PAINTS = [0xb5473c, 0x2f7f7c, 0x7fa9c4, 0xe9dcc0, 0x7f9f76, 0x33466e, 0xd58f7c, 0x8a4f5a] as const;

/** One container, its doors at x1. */
function container(d: Dresser, x0: number, y0: number, z0: number, colour: number, along = true, open = false): void {
  const L = 6.06, H = 2.5, B = 2.44, n = 3;
  const p = (a: number, y: number, b: number): V3 => (along ? [x0 + a, y0 + y, z0 + b] : [x0 + B - b, y0 + y, z0 + a]);
  // Corrugated sides, a picture to every two metres.
  d.picture(PATTERN.container, colour);
  for (let i = 0; i < n; i++) {
    const a = (L * i) / n, b = (L * (i + 1)) / n;
    d.quad(p(a, 0.12, B), p(b, 0.12, B), p(b, H - 0.1, B), p(a, H - 0.1, B), 0.86, 1);
    d.quad(p(b, 0.12, 0), p(a, 0.12, 0), p(a, H - 0.1, 0), p(b, H - 0.1, 0), 0.86, 1);
    d.quad(p(a, H, B), p(b, H, B), p(b, H, 0), p(a, H, 0));
  }
  d.quad(p(0, 0.12, 0), p(0, 0.12, B), p(0, H - 0.1, B), p(0, H - 0.1, 0), 0.86, 1);
  // Its frame, a shade darker; and the doors, with their bars.
  const e = tone(colour, 0.78);
  d.paint(e);
  for (const [y, h] of [[0, 0.13], [H - 0.11, 0.11]]) {
    d.quad(p(0, y, B + 0.012), p(L, y, B + 0.012), p(L, y + h, B + 0.012), p(0, y + h, B + 0.012));
    d.quad(p(L, y, -0.012), p(0, y, -0.012), p(0, y + h, -0.012), p(L, y + h, -0.012));
    d.quad(p(L + 0.012, y, B), p(L + 0.012, y, 0), p(L + 0.012, y + h, 0), p(L + 0.012, y + h, B));
    d.quad(p(-0.012, y, 0), p(-0.012, y, B), p(-0.012, y + h, B), p(-0.012, y + h, 0));
  }
  if (!open) {
    d.paint(tone(colour, 0.95)).quad(p(L, 0.12, B), p(L, 0.12, 0), p(L, H - 0.1, 0), p(L, H - 0.1, B), 0.86, 1);
    d.paint(0xd8d4c8);
    for (const b of [0.35, 0.95, 1.49, 2.09]) d.quad(p(L + 0.03, 0.2, b + 0.035), p(L + 0.03, 0.2, b - 0.035), p(L + 0.03, H - 0.2, b - 0.035), p(L + 0.03, H - 0.2, b + 0.035));
    d.paint(e).quad(p(L + 0.02, 0.12, B / 2 + 0.02), p(L + 0.02, 0.12, B / 2 - 0.02), p(L + 0.02, H - 0.1, B / 2 - 0.02), p(L + 0.02, H - 0.1, B / 2 + 0.02));
    return;
  }
  // Somebody's front room: a warm wall, a window where there was none, a lamp.
  d.paint(0x7a5a40, 0.7).quad(p(L - 1.6, 0.12, B), p(L - 1.6, 0.12, 0), p(L - 1.6, H - 0.1, 0), p(L - 1.6, H - 0.1, B));
  d.paint(0xc99a6c, 0.6);
  d.quad(p(L, 0.13, B), p(L, 0.13, 0), p(L - 1.6, 0.13, 0), p(L - 1.6, 0.13, B));
  d.quad(p(L - 1.6, 0.12, B - 0.05), p(L, 0.12, B - 0.05), p(L, H - 0.1, B - 0.05), p(L - 1.6, H - 0.1, B - 0.05));
  d.quad(p(L, 0.12, 0.05), p(L - 1.6, 0.12, 0.05), p(L - 1.6, H - 0.1, 0.05), p(L, H - 0.1, 0.05));
  d.paint(tone(0xc99a6c, 0.6), 0.6).quad(p(L - 1.6, H - 0.12, B), p(L - 1.6, H - 0.12, 0), p(L, H - 0.12, 0), p(L, H - 0.12, B));
}

/** Things that have come a long way to stand here. */
function containers(k: Kit): void {
  const { far: d, near, rng } = k;
  const colour = (() => {
    const from = rng.int(0, 7);
    let i = 0;
    return () => PAINTS[(from + i++ * 3) % PAINTS.length];
  })();
  const plans = [
    [[-3, 0, -4], [-3, 0, -1.3], [-3.2, 1, -4], [-2.8, 0, 1.45], [-3, 1, -1.35], [-3.1, 2, -3.9]],
    [[-3, 0, -3.9], [-2.7, 0, -1.2], [-3.05, 1, -2.6], [-3, 0, 1.5]],
    [[-3, 0, -4], [-3.1, 1, -4], [-3, 0, 1.4], [-2.9, 1, 1.45], [-3.0, 2, 1.4]],
    [[-3, 0, -4], [-3, 0, -1.4], [-3, 0, 1.2], [-2.95, 1, -4], [-3.05, 1, -1.35]],
  ][k.which % 4];
  // One in three is somebody's.
  const home = k.which % 3 === 1 && !plans[1][1];
  plans.forEach(([x, storey, z], i) => {
    const y = storey ? storey * 2.5 : fall(3, 2) - 0.02;
    container(d, x, y, z, colour(), true, home && i === 1);
    k.solid(x, x + 6.06, storey * 2.5 - (storey ? 0 : 0.2), storey * 2.5 + 2.5, z, z + 2.44);
  });
  if (home) {
    // A chair out of the door, and a line of washing.
    const [x, , z] = plans[1];
    near.shift(x + 6.06 - 0.8, 0.14, z + 1.0);
    near.paint(CORAL).box(-0.9, -0.3, 0, 0.42, -0.6, 0.6, 0);
    near.box(-0.95, -0.72, 0.42, 0.85, -0.6, 0.6, 0);
    near.paint(0xffd9a0, 1, KIND.bulb).bulb(-0.1, 1.9, 0.6, 0.12);
    near.light(0.4, 1.9, 0.9, 0xffd9a0, 0.45);
    near.shift(0, 0, 0);
    deckchair(near, x + 7.0, z + 0.4, 1.5, TEAL, CREAM);
    pot(near, x + 6.7, z + 2.0, 0, rng.next());
  }
}

/** How high the lighthouse's lamp is over the quay, m: where its beams come from (beam.ts). */
export const LAMP_ROOM = 12.1;

/** A light for ships, and for anybody who has missed the last bus. */
function lighthouse(k: Kit): void {
  const { far: d, near, rng } = k, H = LAMP_ROOM - 1.5, r0 = 2.05, r1 = 1.32, bands = 5;
  // Rocks at its foot, since it had some left over.
  for (let i = 0; i < 11; i++) {
    const t = (i / 11) * Math.PI * 2 + rng.range(-0.15, 0.15);
    if (Math.abs(t - Math.PI / 2) < 0.45) continue;
    const s = rng.range(0.5, 0.95), x = Math.cos(t) * 2.75, z = Math.sin(t) * 2.75;
    d.paint(blend(0x9a958c, 0x7a7f84, rng.next())).ball(x, -0.05, z, s, s * 0.75, s * 0.85, 6, 2, true);
  }
  d.paint(tone(STONE, 0.9)).drum(0, 0, -0.1, 0.5, 2.5, 2.4, 18, false);
  d.paint(STONE).disc(0, 0.5, 0, 2.4, 18);
  for (let i = 0; i < bands; i++) {
    const a = r0 + ((r1 - r0) * i) / bands, b = r0 + ((r1 - r0) * (i + 1)) / bands;
    d.paint(i % 2 ? CORAL : WHITE).drum(0, 0, 0.5 + (H * i) / bands, 0.5 + (H * (i + 1)) / bands, a, b, 18, false);
  }
  const top = H + 0.5;
  d.paint(NAVY).drum(0, 0, top - 0.3, top, r1, 1.95, 18, false);
  d.disc(0, top, 0, 1.95, 18);
  d.rim(0, top + 0.001, 0, 0.5, 1.95, 18);
  for (let i = 0; i < 12; i++) {
    const p = (j: number, y: number): V3 => [Math.cos((j / 12) * Math.PI * 2) * 1.85, y, Math.sin((j / 12) * Math.PI * 2) * 1.85];
    near.paint(NAVY).rod(p(i, top), p(i, top + 0.85), 0.03, 4);
    d.paint(NAVY).rod(p(i, top + 0.85), p(i + 1, top + 0.85), 0.035, 4);
  }
  // The lamp room: all lamp, as far as anybody out there can tell.
  d.paint(0xffe6b0, 1, KIND.bulb).drum(0, 0, top + 0.25, top + 1.75, 0.86, 0.86, 12, false);
  d.paint(WHITE).drum(0, 0, top, top + 0.25, 1.0, 1.0, 12, false);
  d.paint(NAVY);
  for (let i = 0; i < 6; i++) d.rod([Math.cos(i * 1.047) * 0.93, top + 0.2, Math.sin(i * 1.047) * 0.93], [Math.cos(i * 1.047) * 0.93, top + 1.8, Math.sin(i * 1.047) * 0.93], 0.045, 4);
  d.paint(CORAL).drum(0, 0, top + 1.75, top + 2.0, 1.2, 1.1, 14, false);
  d.ball(0, top + 1.95, 0, 1.12, 0.85, 1.12, 14, 4, true);
  d.paint(0xc79a55).ball(0, top + 2.92, 0, 0.15, 0.2, 0.15, 7, 4);
  // A door, three windows up the stairs, and the keeper's flowers.
  d.shift(0, 0.5, 0);
  d.paint(CREAM).box(-0.62, 0.62, 0, 2.15, r0 - 0.35, r0 + 0.02);
  d.picture(PATTERN.door, TEAL).panel(-0.45, 0.45, 0.02, 1.95, r0 + 0.035);
  for (const [i, t] of [[0, 0.35], [1, -0.3], [2, 0.25]]) {
    const y = 3.4 + i * 2.35, r = r0 + ((r1 - r0) * y) / H;
    d.shift(Math.sin(t) * (r - 0.12), 0.5, Math.cos(t) * (r - 0.12), -t);
    d.paint(CREAM).box(-0.32, 0.32, y - 0.45, y + 0.45, 0, 0.2);
    d.picture(PATTERN.skylight, 0xffffff, 0.9).panel(-0.21, 0.21, y - 0.34, y + 0.34, 0.215);
  }
  d.shift(0, 0, 0);
  for (const x of [-1.05, 1.05]) pot(near, x, 2.05, 0.5, rng.next());
  solidDrum(k, 0, 0, -0.3, 0.5, 2.45, 2.4, 12);
  solidDrum(k, 0, 0, 0.4, top, r0, r1, 10);
  solidDrum(k, 0, 0, top - 0.3, top, r1, 1.9, 10);
  solidDrum(k, 0, 0, top, top + 2.7, 1.0, 0.5, 8);
}

/** It has been here longer than the harbour. */
function anchor(k: Kit): void {
  const { far: d, near } = k;
  d.paint(tone(STONE, 0.88)).box(-1.5, 1.5, -0.15, 0.7, -1.0, 1.0, FACE.bottom);
  d.paint(STONE).box(-1.6, 1.6, 0.6, 0.78, -1.1, 1.1, 0);
  const c = 0x34465e, y = 3.0, R = 2.0;
  d.shift(0, 0, 0).tip(-0.1);
  d.paint(c).rod([0, 0.75, 0], [0, 5.3, 0], 0.22, 9, 0.17);
  const arc = Array.from({ length: 11 }, (_, i): V3 => {
    const t = Math.PI * (1.08 + (0.84 * i) / 10);
    return [Math.cos(t) * R, y + Math.sin(t) * R * 1.05, 0];
  });
  hose(d, arc, 0.2, 8);
  // The flukes: broad, and pointing home.
  for (const s of [-1, 1]) {
    const p = arc[s < 0 ? 0 : 10], q: V3 = [p[0] + s * 0.32, p[1] + 0.75, 0], a: V3 = [p[0] - s * 0.72, p[1] - 0.05, 0], b: V3 = [p[0] + s * 0.42, p[1] - 0.6, 0];
    for (const z of [-0.12, 0.12]) {
      const f = (v: V3): V3 => [v[0], v[1], v === q ? 0 : z];
      if (z * s > 0) d.quad(f(a), f(b), f(q), f(q));
      else d.quad(f(b), f(a), f(q), f(q));
    }
    d.sheet([a[0], a[1], 0.12], [a[0], a[1], -0.12], q, q);
    d.sheet([b[0], b[1], -0.12], [b[0], b[1], 0.12], q, q);
  }
  d.rod([-1.35, 4.55, 0], [1.35, 4.55, 0], 0.13, 7, 0.13, true);
  for (const s of [-1, 1]) d.ball(s * 1.4, 4.55, 0, 0.2, 0.2, 0.2, 8, 4);
  torus(d, 0, 5.75, 0, 0.42, 0.09, 16, 7);
  d.shift(0, 0, 0);
  // Its rope, which goes nowhere now.
  near.paint(0xd9c39a);
  hose(near, [[0.1, 5.4, 0.58], [0.5, 4.5, 0.85], [0.95, 3.3, 1.05], [1.35, 2.1, 1.2], [1.7, 1.0, 1.32], [2.0, 0.3, 1.4], [2.2, 0.08, 1.5]], 0.075, 7);
  for (let i = 0; i < 3; i++) torus(near, 2.05, 0.05 + i * 0.13, 1.95, 0.46 - i * 0.05, 0.075, 14, 5, 0, true);
  lectern(d, -0.6, 1.75, 5);
  flood(near, 0.78, [[-1.3, 0.8], [1.25, -0.8]]);
  k.solid(-1.6, 1.6, -0.2, 0.78, -1.1, 1.1);
  k.solid(-2.0, 2.0, 0.78, 3.2, -0.35, 0.35);
  k.solid(-0.35, 0.35, 3.2, 6.1, -0.5, 0.35);
}

/** Pallets, pots, pipes and barrels: what a harbour thinks with. */
function stores(k: Kit): void {
  const { near: d, rng } = k;
  const crate = (x: number, y: number, z: number, s: number, c: number) => {
    d.picture(PATTERN.crate, c);
    d.box(x - s, x + s, y, y + s * 2, z - s, z + s, FACE.bottom);
  };
  crate(-1.9, 0, -1.3, 0.6, 0xffffff);
  crate(-0.62, 0, -1.35, 0.6, 0xe6d2b6);
  crate(-1.35, 1.2, -1.3, 0.55, 0xf6e6cc);
  // Pipes, in a pile that has held so far.
  const c = rng.pick([TEAL, 0xb9836a, 0x7f98a8]);
  for (const [i, [z, y]] of [[-0.9, 0.3], [-0.3, 0.3], [0.3, 0.3], [-0.6, 0.82], [0, 0.82], [-0.3, 1.34]].entries()) {
    d.paint(tone(c, 0.9 + (i % 3) * 0.07)).rod([0.35, y, z + 0.9], [2.6, y, z + 0.9], 0.29, 10);
    d.paint(0x2a2f36);
    for (const s of [-1, 1]) {
      const x = s > 0 ? 2.6 : 0.35;
      d.rod([x - s * 0.02, y, z + 0.9], [x, y, z + 0.9], 0.22, 10, 0.22, true);
      d.paint(tone(c, 1.1)).rod([x - s * 0.12, y, z + 0.9], [x + s * 0.03, y, z + 0.9], 0.31, 10);
      d.paint(0x2a2f36);
    }
  }
  // Barrels, one with a mind of its own.
  for (const [i, [x, z]] of [[-2.2, 0.5], [-1.5, 0.35], [-1.95, 1.15]].entries()) {
    const b = [CORAL, 0x3f6aa0, 0xe0c67a][i];
    d.paint(b).drum(x, z, -0.05, 0.86, 0.31, 0.31, 11);
    d.paint(tone(b, 0.75));
    for (const y of [0.26, 0.56]) d.drum(x, z, y, y + 0.05, 0.33, 0.33, 11, false);
  }
  d.paint(tone(CORAL, 0.9)).rod([-0.9, 0.31, 1.75], [-0.1, 0.31, 1.95], 0.31, 11, 0.31, true);
  // Lobster pots, empty: they got the hang of it.
  d.small();
  for (const [x, y, z] of [[1.0, 0, -1.4], [1.85, 0, -1.35], [1.4, 0.45, -1.4]]) {
    d.picture(PATTERN.lattice, 0xc9a77c).box(x - 0.4, x + 0.4, y, y + 0.42, z - 0.28, z + 0.28, FACE.bottom);
  }
  // Rope, coiled by somebody who cares.
  d.paint(0xd9c39a);
  for (let i = 0; i < 3; i++) torus(d, 0.2, 0.06 + i * 0.1, -0.35, 0.36 - i * 0.03, 0.06, 12, 4, 0, true);
  k.solid(-2.5, 0, 0, 1.2, -1.95, -0.7);
  k.solid(-1.9, -0.8, 1.2, 2.3, -1.85, -0.75);
  k.solid(0.35, 2.6, 0, 1.1, -0.2, 1.4);
  k.solid(-2.5, -1.2, 0, 0.86, 0.05, 1.45);
}

/** Drinks, mostly. The view is free. */
function bar(k: Kit): void {
  const { near: d, far, rng } = k, w = 2.1, z0 = -2.9, z1 = -0.6, h = 2.5;
  const c = rng.pick([TEAL, CORAL, 0x4a6fa8]);
  far.picture(PATTERN.planks, tone(c, 1.05));
  for (const [a, b] of [[-w, 0], [0, w]]) {
    far.quad([b, -0.1, z0], [a, -0.1, z0], [a, h, z0], [b, h, z0], 0.86, 1);
    far.quad([a, -0.1, z1], [b, -0.1, z1], [b, 1.05, z1], [a, 1.05, z1], 0.86, 1);
  }
  for (const s of [-1, 1]) far.quad([s * w, -0.1, s > 0 ? z1 : z0], [s * w, -0.1, s > 0 ? z0 : z1], [s * w, h, s > 0 ? z0 : z1], [s * w, h, s > 0 ? z1 : z0], 0.86, 1);
  // Inside: shelves, and every bottle the light comes through.
  d.paint(0x6b4632, 0.7).quad([-w, 1.05, z0 + 0.7], [w, 1.05, z0 + 0.7], [w, h, z0 + 0.7], [-w, h, z0 + 0.7]);
  d.small();
  for (let j = 0; j < 2; j++) for (let i = 0; i < 9; i++) {
    const x = -w + 0.35 + i * 0.44, y = 1.35 + j * 0.52;
    d.paint([0x7fd0b8, 0xe88a70, 0xf0d080, 0x9fb8e8, 0xd98fc0][(i * 2 + j) % 5], 0.9).drum(x, z0 + 0.82, y, y + 0.24, 0.06, 0.055, 6, false);
    d.drum(x, z0 + 0.82, y + 0.24, y + 0.36, 0.05, 0.02, 6);
  }
  d.small(false).paint(TIMBER);
  for (const y of [1.3, 1.82]) d.box(-w, w, y, y + 0.05, z0 + 0.7, z0 + 0.98, FACE.back);
  far.paint(TIMBER).box(-w - 0.15, w + 0.15, 1.05, 1.15, z1 - 0.35, z1 + 0.35, 0);
  // A thatched roof. It was cheaper than a sign.
  const y0 = h - 0.12, y1 = h + 1.25, e = 0.75;
  far.leaves(0xd9bd80, 0.04);
  far.quad([-w - e, y0, z1 + e], [w + e, y0, z1 + e], [w * 0.5, y1, (z0 + z1) / 2], [-w * 0.5, y1, (z0 + z1) / 2], 0.8, 1);
  far.quad([w + e, y0, z0 - e], [-w - e, y0, z0 - e], [-w * 0.5, y1, (z0 + z1) / 2], [w * 0.5, y1, (z0 + z1) / 2], 0.8, 1);
  far.quad([w + e, y0, z1 + e], [w + e, y0, z0 - e], [w * 0.5, y1, (z0 + z1) / 2], [w * 0.5, y1, (z0 + z1) / 2], 0.8, 1);
  far.quad([-w - e, y0, z0 - e], [-w - e, y0, z1 + e], [-w * 0.5, y1, (z0 + z1) / 2], [-w * 0.5, y1, (z0 + z1) / 2], 0.8, 1);
  far.paint(0x7a5f3c, 0.4).quad([w + e, y0, z1 + e], [-w - e, y0, z1 + e], [-w - e, y0, z0 - e], [w + e, y0, z0 - e]);
  // Stools at the counter, tables on the sand.
  far.paint(0xeedcb8);
  patch(far, 0, 1.0, 4.3, 0.025, 22);
  for (let i = 0; i < 4; i++) {
    const x = -1.5 + i * 1.0;
    d.paint(DARK).rod([x, 0, z1 + 0.85], [x, 0.72, z1 + 0.85], 0.045, 5);
    d.paint(i % 2 ? CREAM : c).drum(x, z1 + 0.85, 0.7, 0.8, 0.2, 0.2, 9);
  }
  for (const [i, [x, z]] of [[-2.6, 2.1], [2.5, 1.9]].entries()) {
    parasol(d, x, z, 1.5, i ? CORAL : TEAL, CREAM);
    table(d.small(), x, z, 0.5, TIMBER);
    for (const t of [0.6, 2.7, 4.6]) chair(d, x + Math.cos(t) * 1.0, z + Math.sin(t) * 1.0, t + Math.PI / 2, i ? CORAL : TEAL);
    d.small(false);
  }
  deckchair(d, 0.2, 2.6, 0.2, c, CREAM);
  // Two boards, for a sea without waves.
  for (const [i, x] of [w + 0.35, w + 0.75].entries()) {
    d.shift(x, 0, z0 + 0.5 + i * 0.4, -1.4).tip(-0.22);
    d.paint(i ? CORAL : 0xf0d078).skin([[0.02, 0.1], [0.5, 0.24], [1.3, 0.28], [2.0, 0.18], [2.3, 0.04]].map(([y, a]) => oval('zx', 0, 0, 0.04, a, y, 8, 0.8)), 2);
  }
  d.shift(0, 0, 0);
  // The sign: it is, more or less.
  const s0 = -w - 1.72, z = z1 + 0.4;
  far.paint(NAVY).rod([s0 - 0.08, -0.1, z], [s0 - 0.08, 4.95, z], 0.07, 6);
  far.paint(NAVY).box(s0, s0 + 0.6, 2.45, 4.85, z - 0.07, z + 0.07, 0);
  far.picture(rectOf(SIGN_ATLAS.neon[19]), 0xffffff, 1, KIND.neon);
  far.panel(s0 + 0.05, s0 + 0.55, 2.5, 4.8, z + 0.085);
  far.quad([s0 + 0.55, 2.5, z - 0.085], [s0 + 0.05, 2.5, z - 0.085], [s0 + 0.05, 4.8, z - 0.085], [s0 + 0.55, 4.8, z - 0.085]);
  overheadLights(k, 4.3, 3.2, 3.0);
  k.solid(-w - 0.1, w + 0.1, 0, h, z0, z1 + 0.3);
  k.solid(-w * 0.7, w * 0.7, h, y1 - 0.1, z0 + 0.6, z1 - 0.4);
}

/** Every kind of set piece, by the plan's names (yards.ts). */
export const SQUARES: Record<YardKind, (k: Kit) => void> = {
  statue, lighthouse, fountain, ring, balls, floorChess, topiary: hedgeCar, anchor, bandstand, court, pitch, pond, well, playground, market, bar, containers, boat, cafe, pingpong,
  allotment: plot, stores,
};

// ------------------------------------------------------------------------------------------------ putting them there

/** A box's corners as `Kit.solid` lists them, wound outwards. */
const BOX = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 5, 1, 0, 4, 5, 1, 6, 2, 1, 5, 6, 2, 7, 3, 2, 6, 7, 3, 4, 0, 3, 7, 4];

/** Stand a dresser on a piece's spot: x to the right of its front, z out of it. */
export function standOn(d: Dresser, s: YardSpot): Dresser {
  return d.place(placementMatrix(s.x, s.z, 0)).frame([0, YARD_Y, 0], [s.dz, -s.dx], [s.dx, s.dz]);
}

/** Build a planned piece into two dressers; `solid` is told of what can be run into, in planet-local metres. */
export function buildSquare(s: YardSpot, near: Dresser, far: Dresser, solid: ((pos: number[], idx: readonly number[]) => void) | null = null): void {
  standOn(near, s).fold('floor');
  standOn(far, s).fold('none');
  const rng = new Rng(s.seed), m = placementMatrix(s.x, s.z, 0);
  const place = (x: number, y: number, z: number): V3 => apply(m, [s.dz * x + s.dx * z, YARD_Y + y, -s.dx * x + s.dz * z]) as V3;
  const accent = rng.pick([0xb5523f, TEAL, 0x4a6fa8, 0x7f9f76]);
  SQUARES[s.kind]({
    near,
    far,
    rng,
    wall: CREAM,
    trim: WHITE,
    accent,
    which: s.which,
    wide: s.w,
    deep: s.d,
    fame: 2,
    photo: 1,
    panel: () => undefined,
    solid(x0, x1, y0, y1, z0, z1) {
      solid?.([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]].flatMap(([x, y, z]) => place(x, y, z)), BOX);
    },
    solidMesh(pos, idx) {
      if (!solid) return;
      const out: number[] = [];
      for (let i = 0; i < pos.length; i += 3) out.push(...place(pos[i], pos[i + 1], pos[i + 2]));
      solid(out, idx);
    },
  });
}

/** What the squares' pieces add to the world's colliders: planet-local metres, a triangle's piece by its vertices' `objectId`. */
export interface SquareSolids {
  position: Float32Array;
  index: Uint32Array;
  objectId: Float32Array;
}

/** The solids of every planned piece: the same code as builds their looks, going through the motions. */
export function squareSolids(spots: readonly YardSpot[]): SquareSolids {
  const mute = new Dresser([0, 0, 0]);
  mute.mute = true;
  const position: number[] = [], index: number[] = [], objectId: number[] = [];
  spots.forEach((s, i) =>
    buildSquare(s, mute, mute, (pos, idx) => {
      const base = position.length / 3;
      for (const v of pos) position.push(v);
      for (const v of idx) index.push(base + v);
      for (let k = 0; k < pos.length / 3; k++) objectId.push(OBJECT_IDS.FURNITURE + i);
    }),
  );
  return { position: new Float32Array(position), index: new Uint32Array(index), objectId: new Float32Array(objectId) };
}
