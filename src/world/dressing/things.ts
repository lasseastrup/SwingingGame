/**
 * Things people have put on roofs, in terraces and in yards. Each is built in the frame of its spot (x right, y up,
 * z towards the street), and says what of it is solid: whatever is over knee height and thicker than a pole.
 *
 * `near` is drawn close by and folds into the floor, what is `small()` in it at half that distance; `far` is drawn
 * always: only what makes a skyline belongs there.
 */
import type { Rng } from '../../core/rng';
import { SIGN_ATLAS, rectOf } from '../signs/atlas';
import { FACE, KIND, LEAVES, PETALS, blend, tone, type Dresser, type V3 } from './builder';
import { PATTERN, pot, topiary } from './facades';

export interface Kit {
  near: Dresser;
  far: Dresser;
  rng: Rng;
  /** The house's colours. */
  wall: number;
  trim: number;
  accent: number;
  /** Which of its kind this is (an advert, a name, a giant), and how much of the spot's length it may take, m. */
  which: number;
  wide: number;
  deep: number;
  /** For what carries an advert: how famous the car must be before it changes, and whether it shows photographs (0…1; stand.ts). */
  fame: number;
  photo: number;
  /** A picture of its own: the middle of its face, its size, and the vertices it is made of in `far`. */
  panel(x: number, y: number, z: number, w: number, h: number, from: number, to: number): void;
  /** Something the car runs into: a box in the spot's frame. */
  solid(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void;
  /** Something of another shape, closed and wound anticlockwise from outside. */
  solidMesh(pos: number[], idx: number[]): void;
}

export const STEEL = 0xb9bdb8;
export const DARK = 0x3a4247;
export const TIMBER = 0x9a6d49;
export const CREAM = 0xf4e8d2;
export const CLOTHS = [0xd2574c, 0x2f8a85, 0xe9a9b0, 0x4a6fa8, 0xf4e4c6, 0x8fb08a, 0xc98a5a] as const;
const RED = 0xff3b2a;
const BIG = Object.fromEntries(Object.entries(SIGN_ATLAS.big).map(([k, c]) => [k, rectOf(c)])) as Record<keyof typeof SIGN_ATLAS.big, ReturnType<typeof rectOf>>;

/** Two folds of cloth hung by its upper edge: only the lower one moves. */
export function hang(d: Dresser, x0: number, x1: number, top: number, foot: number, z: number, colour: number, sway = 0.9): void {
  for (const s of [1, -1]) {
    const a = s > 0 ? x0 : x1, b = s > 0 ? x1 : x0;
    d.paint(tone(colour, 0.9), sway, KIND.cloth);
    const i = d.vertex(a, foot, z, 0, 0.1, s, 0, 0);
    d.vertex(b, foot, z, 0, 0.1, s, 0, 0);
    d.paint(colour, 0, KIND.cloth);
    d.vertex(b, top, z, 0, 0.1, s, 0, 0);
    d.vertex(a, top, z, 0, 0.1, s, 0, 0);
    d.triangle(i, i + 1, i + 2);
    d.triangle(i, i + 2, i + 3);
  }
}

/** A line of bulbs from p to q, sagging, and the light of all of them together. */
export function lights(d: Dresser, p: Readonly<V3>, q: Readonly<V3>, sag: number, seed: number): void {
  const l = Math.hypot(q[0] - p[0], q[2] - p[2]), n = Math.max(3, Math.round(l / 1.2));
  d.light((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - sag, (p[2] + q[2]) / 2, 0xffd09a, l * 0.035);
  let at: V3 = [p[0], p[1], p[2]];
  for (let i = 1; i <= n; i++) {
    const t = i / n, b: V3 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - sag * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t];
    d.small().paint(DARK);
    d.rod(at, b, 0.012, 3);
    if (i < n) {
      d.small(false).paint([0xffd9a0, 0xffd9a0, 0xff9f8a, 0xa8e6dd, 0xffe9c8][(i * 3 + seed) % 5], 0.9, KIND.bulb);
      d.bulb(b[0], b[1] - 0.08, b[2], 0.085);
    }
    at = b;
  }
}

// ------------------------------------------------------------------------------------------------ furniture

export function chair(d: Dresser, x: number, z: number, turn: number, colour: number): void {
  // Turned about its own middle: a seat, a back, and a dark gap under it.
  const c = Math.cos(turn), s = Math.sin(turn);
  const p = (a: number, y: number, b: number): V3 => [x + a * c - b * s, y, z + a * s + b * c];
  d.paint(colour);
  d.quad(p(-0.23, 0.46, 0.23), p(0.23, 0.46, 0.23), p(0.23, 0.46, -0.23), p(-0.23, 0.46, -0.23));
  d.sheet(p(-0.23, 0.46, -0.23), p(0.23, 0.46, -0.23), p(0.21, 0.92, -0.29), p(-0.21, 0.92, -0.29));
  d.paint(tone(colour, 0.6));
  for (const k of [-0.2, 0.2]) d.sheet(p(k, 0, 0.2), p(k, 0, -0.2), p(k, 0.46, -0.2), p(k, 0.46, 0.2));
}

export function table(d: Dresser, x: number, z: number, r: number, colour: number): void {
  d.paint(tone(colour, 0.6));
  d.drum(x, z, 0, 0.72, 0.16, 0.05, 5, false);
  d.paint(colour);
  d.drum(x, z, 0.7, 0.76, r, r, 9);
}

export function parasol(d: Dresser, x: number, z: number, r: number, a: number, b: number): void {
  d.paint(CREAM);
  d.rod([x, 0, z], [x, 2.55, z], 0.035, 4);
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2, u = ((i + 1) / 8) * Math.PI * 2;
    const p: V3 = [x + Math.cos(t) * r, 2.12, z + Math.sin(t) * r], q: V3 = [x + Math.cos(u) * r, 2.12, z + Math.sin(u) * r];
    d.paint(i % 2 ? a : b);
    d.quad(q, p, [x, 2.62, z], [x, 2.62, z]);
    d.paint(tone(i % 2 ? a : b, 0.55));
    d.quad(p, q, [x, 2.56, z], [x, 2.56, z]);
  }
}

export function deckchair(d: Dresser, x: number, z: number, turn: number, a: number, b: number): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  const p = (u: number, y: number, v: number): V3 => [x + u * c - v * s, y, z + u * s + v * c];
  for (let i = 0; i < 3; i++) {
    const l = -0.28 + i * 0.187, r = l + 0.187;
    d.paint(i % 2 ? b : a);
    d.sheet(p(l, 0.34, 0.45), p(r, 0.34, 0.45), p(r, 0.24, -0.1), p(l, 0.24, -0.1));
    d.sheet(p(l, 0.24, -0.1), p(r, 0.24, -0.1), p(r, 0.98, -0.6), p(l, 0.98, -0.6));
  }
  d.paint(TIMBER);
  for (const k of [-0.31, 0.31]) {
    d.rod(p(k, 0, 0.5), p(k, 1.0, -0.62), 0.025, 3);
    d.rod(p(k, 0, -0.55), p(k, 0.42, 0.42), 0.025, 3);
  }
}

/** A box of earth with a hedge or a bed of flowers in it. */
export function planter(d: Dresser, x0: number, x1: number, z0: number, z1: number, h: number, colour: number, r: number): void {
  d.paint(colour);
  d.box(x0, x1, 0, h, z0, z1, FACE.bottom | FACE.top);
  d.leaves(LEAVES[Math.floor(r * 19) % LEAVES.length], 0.12, r > 0.4 ? 0.2 + 0.5 * r : 0, Math.floor(r * 53) % PETALS.length);
  const l = x1 - x0, n = Math.max(1, Math.round(l / 1.7));
  for (let i = 0; i < n; i++) d.ball(x0 + ((i + 0.5) / n) * l, h - 0.06, (z0 + z1) / 2, (l / n) * 0.55, 0.32 + 0.16 * ((i * 7 + r * 10) % 1), (z1 - z0) * 0.52, 6, 2, true);
}

/** Boards underfoot, a hand high. */
function boards(d: Dresser, w: number, h: number): void {
  const nx = Math.max(1, Math.round(w / 2.4)), nz = Math.max(1, Math.round(h / 2.4));
  d.picture(PATTERN.deck, 0xffffff);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = -w / 2 + (w * i) / nx, x1 = x0 + w / nx, z1 = h / 2 - (h * j) / nz, z0 = z1 - h / nz;
      d.quad([x0, 0.13, z1], [x1, 0.13, z1], [x1, 0.13, z0], [x0, 0.13, z0]);
    }
  }
  d.paint(tone(TIMBER, 0.7));
  d.box(-w / 2, w / 2, 0, 0.13, -h / 2, h / 2, FACE.top | FACE.bottom);
}

// ------------------------------------------------------------------------------------------------ works

/** The head of the stairs: a small house with a door in it, of bricks or of boards. */
export function hut(k: Kit): void {
  const { far, near, rng } = k, brick = rng.chance(0.5);
  const c = brick ? blend(k.wall, '#a87058', 0.45) : tone(k.wall, 0.95);
  // Its walls, a picture to every two metres of them.
  far.picture(brick ? PATTERN.brick : PATTERN.planks, c);
  for (const s of [-1, 1]) {
    far.quad([s * -1.6, 0.3, s * 2], [0, 0.3, s * 2], [0, 2.6, s * 2], [s * -1.6, 2.6, s * 2], 0.86, 1);
    far.quad([0, 0.3, s * 2], [s * 1.6, 0.3, s * 2], [s * 1.6, 2.6, s * 2], [0, 2.6, s * 2], 0.86, 1);
    far.quad([s * 1.6, 0.3, s * 2], [s * 1.6, 0.3, 0], [s * 1.6, 2.6, 0], [s * 1.6, 2.6, s * 2], 0.86, 1);
    far.quad([s * 1.6, 0.3, 0], [s * 1.6, 0.3, s * -2], [s * 1.6, 2.6, s * -2], [s * 1.6, 2.6, 0], 0.86, 1);
  }
  far.paint(tone(k.trim, 0.8));
  far.box(-1.68, 1.68, 0, 0.32, -2.08, 2.08, FACE.bottom);
  // Its roof, tipped to let the rain off.
  far.paint(k.trim);
  far.quad([-1.85, 2.68, 2.25], [1.85, 2.68, 2.25], [1.85, 3.0, -2.25], [-1.85, 3.0, -2.25]);
  far.paint(tone(k.trim, 0.82));
  far.quad([-1.85, 2.5, 2.25], [1.85, 2.5, 2.25], [1.85, 2.68, 2.25], [-1.85, 2.68, 2.25]);
  far.quad([1.85, 2.5, -2.25], [-1.85, 2.5, -2.25], [-1.85, 3.0, -2.25], [1.85, 3.0, -2.25]);
  for (const s of [-1, 1]) far.quad([s * 1.85, 2.5, s * 2.25], [s * 1.85, 2.5, s * -2.25], [s * 1.85, s > 0 ? 3.0 : 2.68, s * -2.25], [s * 1.85, s > 0 ? 2.68 : 3.0, s * 2.25]);
  far.paint(tone(k.trim, 0.5));
  far.quad([-1.85, 2.5, -2.25], [1.85, 2.5, -2.25], [1.85, 2.5, 2.25], [-1.85, 2.5, 2.25]);
  far.picture(PATTERN.doorShed, tone(k.accent, 1));
  far.quad([-0.95, 0.05, 2.09], [0.1, 0.05, 2.09], [0.1, 2.15, 2.09], [-0.95, 2.15, 2.09]);
  near.small();
  near.paint(tone(k.trim, 0.96));
  near.box(-1.06, 0.21, 2.15, 2.28, 2, 2.16, FACE.back);
  for (const x of [-1.06, 0.1]) near.box(x, x + 0.11, 0.05, 2.15, 2, 2.14, FACE.back | FACE.top | FACE.bottom);
  // A window with the stair light in it, and a lamp by the door.
  near.box(0.52, 1.28, 1.05, 1.95, 2, 2.1, FACE.back);
  near.paint(0xffe2ae, 0.8);
  near.panel(0.6, 1.2, 1.13, 1.87, 2.11);
  near.paint(0xffdca0, 1, KIND.bulb);
  near.box(0.3, 0.46, 1.95, 2.2, 2, 2.18, FACE.back);
  near.light(0.4, 2.0, 3.0, 0xffcf8c, 0.75);
  // What the caretaker keeps by the door.
  const what = rng.next();
  if (what < 0.4) pot(near, 1.25, 2.5, 0, rng.next());
  else if (what < 0.7) {
    near.paint(rng.pick(CLOTHS));
    near.drum(1.2, 2.45, 0, 0.34, 0.14, 0.18, 7, false);
    near.paint(TIMBER);
    near.rod([1.2, 0.1, 2.45], [1.5, 1.5, 2.12], 0.025, 3);
  }
  k.solid(-1.75, 1.75, 0, 2.95, -2.15, 2.15);
}

/** A timber water tank on its legs, with a hat. */
export function tank(k: Kit): void {
  const d = k.far, r = 1.55, foot = 2.3, h = 3.1;
  d.paint(DARK);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d.rod([x * 1.15, 0, z * 1.15], [x * 0.95, foot, z * 0.95], 0.09, 4);
  for (const s of [-1, 1]) {
    d.rod([-1.1, 0.4, s * 1.1], [1, foot - 0.2, s], 0.04, 3);
    d.rod([s * 1.1, 0.4, 1.1], [s, foot - 0.2, -1], 0.04, 3);
  }
  d.box(-1.25, 1.25, foot, foot + 0.16, -1.25, 1.25, 0);
  d.picture(PATTERN.deck, k.rng.chance(0.5) ? 0xffffff : 0xd9c8b8);
  d.drum(0, 0, foot + 0.16, foot + h, r, r * 0.95, 11, false, false);
  d.paint(tone(DARK, 1.1));
  for (const y of [0.55, 1.5, 2.4]) d.drum(0, 0, foot + y, foot + y + 0.09, r + 0.035 - y * 0.026, r + 0.035 - y * 0.026, 11, false);
  d.paint(k.rng.chance(0.5) ? 0x8b8f8a : tone(k.accent, 0.9));
  d.drum(0, 0, foot + h - 0.05, foot + h + 1.0, r * 1.08, 0.02, 11, false);
  d.paint(DARK);
  d.rod([0, 0, 0], [0, foot, 0], 0.13, 5);
  k.solid(-1.45, 1.45, foot, foot + h + 0.5, -1.45, 1.45);
  k.solid(-0.16, 0.16, 0, foot, -0.16, 0.16);
}

/** Air conditioners in a row, their fans turning, with a duct. */
export function coolers(k: Kit): void {
  const d = k.near, n = Math.max(1, Math.floor(k.wide / 1.75));
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 1.75;
    d.picture(PATTERN.grille, 0xd9d8d0);
    d.box(x - 0.66, x + 0.66, 0.1, 1.08, -0.66, 0.66, FACE.bottom | FACE.top);
    d.paint(0xcfcfc6, 0, KIND.fan);
    d.quad([x - 0.66, 1.08, 0.66], [x + 0.66, 1.08, 0.66], [x + 0.66, 1.08, -0.66], [x - 0.66, 1.08, -0.66]);
  }
  d.paint(STEEL);
  d.box(-k.wide / 2 + 0.2, k.wide / 2 - 0.1, 0.12, 0.5, -1.25, -0.72, FACE.bottom);
  k.solid((-n * 1.75) / 2 + 0.2, (n * 1.75) / 2 - 0.2, 0, 1.08, -0.66, 0.66);
}

/** A cooling tower: a big box of louvres with a fan a car could sit on. */
export function plant(k: Kit): void {
  const d = k.far, w = k.wide / 2 - 0.2, h = 2.4, z = k.deep / 2 - 0.2;
  const n = Math.max(1, Math.round((w * 2) / 2.8));
  for (let i = 0; i < n; i++) {
    const x0 = -w + (i * 2 * w) / n, x1 = x0 + (2 * w) / n, c = (x0 + x1) / 2, r = Math.min((x1 - x0) / 2, z) * 0.82;
    d.picture(PATTERN.grille, 0xc4c8c2);
    d.panel(x0, x1, 0.2, h, z);
    d.quad([x1, 0.2, -z], [x0, 0.2, -z], [x0, h, -z], [x1, h, -z]);
    d.paint(STEEL);
    d.drum(c, 0, h, h + 0.45, r * 1.06, r, 10, false);
    d.paint(0xc6c8c0, 0, KIND.fan);
    d.disc(c, h + 0.42, 0, r, 10);
  }
  d.picture(PATTERN.grille, 0xb4b8b2);
  d.box(-w, w, 0.2, h, -z, z, FACE.front | FACE.back | FACE.top | FACE.bottom);
  d.paint(STEEL);
  d.box(-w, w, h - 0.02, h, -z, z, FACE.front | FACE.back | FACE.left | FACE.right | FACE.bottom);
  d.paint(DARK);
  d.box(-w + 0.1, w - 0.1, 0, 0.2, -z + 0.1, z - 0.1, FACE.top | FACE.bottom);
  k.solid(-w, w, 0, h + 0.4, -z, z);
}

/** Two or three pipes with caps on: nothing to run into. */
export function vents(k: Kit): void {
  const d = k.near.small();
  for (let i = 0, n = k.rng.int(2, 3); i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.9, h = k.rng.range(0.4, 0.62), z = k.rng.range(-0.3, 0.3);
    d.paint(STEEL);
    d.drum(x, z, 0, h, 0.13, 0.11, 5, false);
    d.drum(x, z, h, h + 0.15, 0.27, 0.07, 6);
  }
}

export function dish(k: Kit): void {
  const d = k.near, n = Math.max(1, Math.floor(k.wide / 2.1));
  const turn = k.rng.range(-0.8, 0.8);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 2.1, r = k.rng.range(0.6, 0.98);
    d.paint(DARK);
    d.rod([x, 0, 0], [x, 0.9, 0], 0.06, 5);
    d.box(x - 0.35, x + 0.35, 0, 0.08, -0.35, 0.35, FACE.bottom);
    // The bowl, looking up at the south-western sky as they all do.
    const c = Math.cos(turn), s = Math.sin(turn), up = 0.62;
    const p = (a: number, b: number, f: number): V3 => {
      const y = b * Math.cos(up) + f * Math.sin(up), z = f * Math.cos(up) - b * Math.sin(up);
      return [x + a * c - z * s, 1.05 + y, a * s + z * c];
    };
    const m = 9;
    for (let j = 0; j < m; j++) {
      const t = (j / m) * Math.PI * 2, u = ((j + 1) / m) * Math.PI * 2;
      const a = p(Math.cos(t) * r, Math.sin(t) * r, 0.18), b = p(Math.cos(u) * r, Math.sin(u) * r, 0.18), o = p(0, 0, -0.12);
      d.paint(0xeae6da);
      d.quad(b, a, o, o);
      d.paint(0xb9b5a8);
      d.quad(a, b, o, o);
    }
    d.paint(DARK);
    d.rod(p(0, -r * 0.9, 0.16), p(0, 0, r * 0.85), 0.02, 3);
    d.paint(k.accent);
    d.bead(...p(0, 0, r * 0.85), 0.08);
    k.solid(x - r * 0.7, x + r * 0.7, 0, 1.05 + r * 0.8, -r * 0.55, r * 0.55);
  }
}

/** An aerial with a red light on it: what a skyline ends in. */
export function mast(k: Kit): void {
  const d = k.far, h = k.rng.range(6, 11);
  d.paint(0xd8d2c6);
  d.rod([0, 0, 0], [0, h, 0], 0.16, 5, 0.05);
  d.paint(tone(RED, 0.8));
  d.rod([0, h * 0.45, 0], [0, h * 0.62, 0], 0.125, 5, 0.105);
  d.paint(DARK);
  for (let i = 0; i < 4; i++) {
    const y = h * (0.66 + 0.08 * i), l = 0.75 - 0.12 * i;
    d.rod([-l, y, 0], [l, y, 0], 0.025, 3);
  }
  for (let i = 0; i < 3; i++) {
    const t = (i / 3) * Math.PI * 2 + 0.4;
    d.rod([Math.cos(t) * 1.9, 0, Math.sin(t) * 1.9], [0, h * 0.72, 0], 0.018, 3);
  }
  d.paint(RED, 1, KIND.bulb);
  d.bead(0, h + 0.12, 0, 0.14, 0.2);
  k.solid(-0.18, 0.18, 0, h, -0.18, 0.18);
}

export function chimney(d: Dresser, x: number, z: number, y0: number, y1: number, half: number, brick: number, pots: number): void {
  d.picture(PATTERN.brick, brick);
  for (let y = y1; y > y0 + 0.1; y -= 1.2) d.box(x - half, x + half, Math.max(y0, y - 1.2), y, z - half * 0.8, z + half * 0.8, FACE.bottom | FACE.top);
  d.paint(tone(brick, 1.25));
  d.box(x - half - 0.08, x + half + 0.08, y1 - 0.02, y1 + 0.16, z - half * 0.8 - 0.08, z + half * 0.8 + 0.08, 0);
  for (let i = 0; i < pots; i++) {
    d.paint(0xb0604a);
    d.drum(x + (pots > 1 ? (i - (pots - 1) / 2) * 0.44 : 0), z, y1 + 0.16, y1 + 0.62, 0.15, 0.12, 6);
  }
}

/** Glass over a stairwell: it glows when the lights are on under it. */
export function skylight(k: Kit): void {
  const d = k.near, w = k.wide / 2 - 0.1, z = k.deep / 2 - 0.1;
  d.paint(k.trim);
  d.box(-w, w, 0, 0.3, -z, z, FACE.bottom | FACE.top);
  const n = Math.max(1, Math.round((2 * w) / 1.6));
  d.picture(PATTERN.skylight, 0xffffff, 0.95);
  for (let i = 0; i < n; i++) {
    const x0 = -w + (2 * w * i) / n, x1 = x0 + (2 * w) / n;
    d.quad([x0, 0.3, z], [x1, 0.3, z], [x1, 0.74, 0], [x0, 0.74, 0]);
    d.quad([x1, 0.3, -z], [x0, 0.3, -z], [x0, 0.74, 0], [x1, 0.74, 0]);
  }
  d.light(0, 1.6, 0, 0xffe9c0, 0.3);
  d.paint(k.trim);
  d.quad([w, 0.3, z], [w, 0.3, -z], [w, 0.74, 0], [w, 0.74, 0]);
  d.quad([-w, 0.3, -z], [-w, 0.3, z], [-w, 0.74, 0], [-w, 0.74, 0]);
}

export function solar(k: Kit): void {
  const d = k.near, nx = Math.max(1, Math.floor(k.wide / 1.5)), nz = Math.max(1, Math.floor(k.deep / 1.9));
  for (let j = 0; j < nz; j++) {
    const z = (j - (nz - 1) / 2) * 1.9, w = (nx * 1.5) / 2;
    d.picture(PATTERN.solar, 0xffffff);
    for (let i = 0; i < nx; i++) {
      const x0 = -w + i * 1.5, x1 = x0 + 1.46;
      d.quad([x0, 0.25, z + 0.55], [x1, 0.25, z + 0.55], [x1, 0.9, z - 0.45], [x0, 0.9, z - 0.45]);
    }
    d.paint(DARK);
    d.quad([w, 0.05, z - 0.45], [-w, 0.05, z - 0.45], [-w, 0.9, z - 0.45], [w, 0.9, z - 0.45]);
    d.quad([w, 0.0, z + 0.55], [w, 0.0, z - 0.45], [w, 0.9, z - 0.45], [w, 0.25, z + 0.55]);
    d.quad([-w, 0.0, z - 0.45], [-w, 0.0, z + 0.55], [-w, 0.25, z + 0.55], [-w, 0.9, z - 0.45]);
    k.solid(-w, w, 0, 0.62, z - 0.45, z + 0.3);
  }
}

// ------------------------------------------------------------------------------------------------ people's own

/** A deck with a table under a parasol, planters round it, and lights strung over it. */
export function garden(k: Kit): void {
  const { near: d, rng } = k, w = k.wide - 0.4, h = k.deep - 0.4;
  boards(d, w, h);
  d.shift(0, 0.13, 0);
  const [a, b] = [rng.pick(CLOTHS), CREAM];
  const tx = w * 0.16, tz = 0;
  parasol(d, tx, tz, 1.45, a, b);
  d.small();
  table(d, tx, tz, 0.62, rng.pick([CREAM, 0x8fb5a8, 0xd98f7e]));
  const seat = rng.pick([0x2f8a85, 0xd2574c, 0x4a6fa8, 0x7a5a44]);
  for (let i = 0, n = rng.int(2, 4); i < n; i++) {
    const t = (i / n) * Math.PI * 2 + rng.range(0, 0.7);
    chair(d, tx + Math.cos(t) * 1.15, tz + Math.sin(t) * 1.15, t + Math.PI / 2, seat);
  }
  deckchair(d, -w * 0.3, h * 0.12, rng.range(-0.5, 0.5), a, b);
  d.small(false);
  planter(d, -w / 2 + 0.1, -w / 2 + 2.9, -h / 2 + 0.1, -h / 2 + 0.65, 0.46, tone(TIMBER, 0.85), rng.next());
  planter(d, w / 2 - 2.6, w / 2 - 0.1, -h / 2 + 0.1, -h / 2 + 0.65, 0.46, tone(TIMBER, 0.85), rng.next());
  pot(d.small(), w / 2 - 0.4, h / 2 - 0.4, 0, rng.next());
  d.small(false);
  const y = 2.75, c: V3[] = [[-w / 2 + 0.1, y, -h / 2 + 0.1], [w / 2 - 0.1, y, -h / 2 + 0.1], [w / 2 - 0.1, y, h / 2 - 0.1], [-w / 2 + 0.1, y, h / 2 - 0.1]];
  d.paint(TIMBER);
  for (const p of c) d.rod([p[0], 0, p[2]], p, 0.05, 4);
  for (let i = 0; i < 4; i++) lights(d, c[i], c[(i + 1) % 4], 0.42, i);
  lights(d, c[0], c[2], 0.5, 2);
  d.shift(0, 0, 0);
  k.solid(tx - 0.5, tx + 0.5, 0, 0.88, tz - 0.5, tz + 0.5);
}

/** Afloat, and in charge. */
export function duck(d: Dresser, x: number, y: number, z: number): void {
  d.paint(0xf3cf55);
  d.ball(x, y + 0.08, z, 0.2, 0.13, 0.15, 6, 2);
  d.bead(x + 0.13, y + 0.26, z, 0.1, 0.11);
  d.paint(0xe8763f);
  d.bead(x + 0.24, y + 0.24, z, 0.045, 0.03);
}

/** A paddling pool, two deckchairs, and a duck with the pool to itself. */
export function pool(k: Kit): void {
  const { near: d, rng } = k, r = 1.45;
  const [a, b] = rng.pick([[0xe2705f, CREAM], [0x2f8a85, CREAM], [0xd97fa0, 0xf7f0e2], [0x4a7fb8, CREAM]] as const);
  const px = -k.wide / 2 + r + 0.3;
  d.paint(a);
  d.drum(px, 0, 0, 0.2, r, r + 0.06, 12, false);
  d.paint(b);
  d.drum(px, 0, 0.2, 0.42, r + 0.06, r - 0.02, 12, false);
  d.paint(0x63c3d6, 0.5, KIND.water);
  d.disc(px, 0.34, 0, r - 0.02, 12);
  d.light(px, 1.8, 0, 0x5fdcf0, 0.4);
  duck(d.small(), px + rng.range(-0.6, 0.6), 0.34, rng.range(-0.6, 0.6));
  const [c, e] = [rng.pick(CLOTHS), CREAM];
  deckchair(d, px + r + 0.75, -0.55, 0.25, c, e);
  deckchair(d, px + r + 0.75, 0.75, -0.2, c, e);
  if (k.wide > 5.6) {
    // Somebody's towel.
    d.paint(rng.pick(CLOTHS));
    d.quad([px + r + 1.9, 0.02, 1.7], [px + r + 2.5, 0.02, 1.7], [px + r + 2.5, 0.02, 0.6], [px + r + 1.9, 0.02, 0.6]);
    parasol(d.small(false), px + r + 1.7, 0.1, 1.25, a, b);
  }
}

/** A game nobody has finished. */
export function chess(k: Kit): void {
  const { near: d, rng } = k;
  d.small().paint(0x7a5a44);
  d.drum(0, 0, 0, 0.7, 0.28, 0.12, 6, false);
  d.box(-0.5, 0.5, 0.68, 0.76, -0.5, 0.5, FACE.bottom);
  d.picture(PATTERN.chess);
  d.quad([-0.44, 0.765, 0.44], [0.44, 0.765, 0.44], [0.44, 0.765, -0.44], [-0.44, 0.765, -0.44]);
  for (let i = 0; i < 9; i++) {
    const x = (rng.int(0, 7) - 3.5) * 0.11, z = (rng.int(0, 7) - 3.5) * 0.11, h = rng.range(0.07, 0.16);
    d.paint(i % 2 ? 0x2a211d : 0xf6ecd8);
    d.drum(x, z, 0.765, 0.765 + h, 0.036, 0.018, 4);
  }
  d.paint(0xb5523f);
  for (const z of [-0.95, 0.95]) d.drum(rng.range(-0.1, 0.1), z, 0, 0.48, 0.2, 0.24, 7);
  // A lantern, for the long games.
  d.paint(0xffcf8a, 1, KIND.bulb).bulb(0.62, 0.84, -0.42, 0.09);
  d.light(0.5, 1.8, -0.2, 0xffc27a, 0.55);
  // One of them has gone to get a hat.
  pot(d, -1.3, -0.9, 0, rng.next());
  parasol(d.small(false), 0.95, -0.75, 1.3, rng.pick(CLOTHS), CREAM);
  k.solid(-0.55, 0.55, 0, 0.8, -0.55, 0.55);
}

export function pigeon(d: Dresser, x: number, y: number, z: number, turn: number): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  d.paint(0x8b93a0);
  d.ball(x, y + 0.1, z, 0.13, 0.09, 0.09, 5, 2);
  d.paint(0x4f6f78);
  d.bead(x + c * 0.12, y + 0.22, z + s * 0.12, 0.055, 0.07);
}

/** A pigeon loft, with staff. */
export function pigeons(k: Kit): void {
  const { near: d, rng } = k, w = 1.3, z = 0.85;
  d.paint(TIMBER);
  for (const [x, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d.box(x * w - 0.06, x * w + 0.06, 0, 0.5, q * z - 0.06, q * z + 0.06, FACE.top | FACE.bottom);
  const c = rng.pick([0x8fb5a8, 0xd98f7e, 0xe9dcc0, 0x7d9fbe]);
  d.picture(PATTERN.planks, c);
  d.box(-w, w, 0.5, 2.0, -z, z, FACE.front | FACE.bottom | FACE.top);
  d.picture(PATTERN.lattice, 0xf2ead8);
  d.panel(-w, 0, 0.5, 2.0, z);
  d.panel(0, w, 0.5, 2.0, z);
  d.picture(PATTERN.shingle, tone(k.accent, 0.95));
  d.quad([-w - 0.2, 1.95, z + 0.25], [w + 0.2, 1.95, z + 0.25], [w + 0.2, 2.6, 0], [-w - 0.2, 2.6, 0]);
  d.quad([w + 0.2, 1.95, -z - 0.25], [-w - 0.2, 1.95, -z - 0.25], [-w - 0.2, 2.6, 0], [w + 0.2, 2.6, 0]);
  d.paint(c);
  d.quad([w, 2.0, z], [w, 2.0, -z], [w, 2.55, 0], [w, 2.55, 0]);
  d.quad([-w, 2.0, -z], [-w, 2.0, z], [-w, 2.55, 0], [-w, 2.55, 0]);
  d.small();
  for (let i = 0; i < 4; i++) pigeon(d, -w + 0.3 + i * 0.68 + rng.range(-0.1, 0.1), 2.55, 0, rng.range(0, 6.2));
  for (let i = 0; i < 2; i++) pigeon(d, rng.range(-1.6, 1.6), 0, z + rng.range(0.5, 1.1), rng.range(0, 6.2));
  k.solid(-w, w, 0, 2.3, -z, z);
}

/** Somebody lives up here for the view. */
export function tent(k: Kit): void {
  const { near: d, rng } = k, w = 1.25, l = 1.5, h = 1.55;
  const c = rng.pick([0xe0705c, 0x2f8a85, 0xe6b7a4, 0x5b7fb8]);
  d.paint(c, 0.42);
  d.quad([-w, 0, -l], [-w, 0, l], [0, h, l], [0, h, -l], 0.88, 1);
  d.quad([w, 0, l], [w, 0, -l], [0, h, -l], [0, h, l], 0.88, 1);
  d.paint(tone(c, 0.8), 0.35);
  d.quad([w, 0, -l], [-w, 0, -l], [0, h, -l], [0, h, -l]);
  // The door: one flap folded back.
  d.paint(0xffd9a0, 0.6);
  d.quad([-w * 0.82, 0.02, l - 0.05], [w * 0.82, 0.02, l - 0.05], [0, h * 0.86, l - 0.05], [0, h * 0.86, l - 0.05]);
  d.paint(tone(c, 0.9), 0.35);
  d.sheet([-w, 0, l], [-w * 0.2, 0, l + 0.18], [0, h, l], [0, h, l]);
  // A stool, a lantern, and what it is all for.
  d.small().paint(TIMBER);
  d.drum(1.5, l + 0.5, 0, 0.42, 0.18, 0.2, 6);
  d.paint(0xffcf8a, 1, KIND.bulb);
  d.bulb(-1.35, 0.2, l + 0.45, 0.14);
  d.light(-0.6, 1.8, l + 0.6, 0xffb870, 0.6);
  telescope(d, 0.35, l + 1.35, rng.range(-0.6, 0.6));
  k.solid(-w * 0.8, w * 0.8, 0, h * 0.75, -l, l);
}

export function telescope(d: Dresser, x: number, z: number, turn: number): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  d.paint(TIMBER);
  for (let i = 0; i < 3; i++) {
    const t = (i / 3) * Math.PI * 2;
    d.rod([x + Math.cos(t) * 0.42, 0, z + Math.sin(t) * 0.42], [x, 1.12, z], 0.025, 3);
  }
  d.paint(CREAM);
  d.rod([x - 0.42 * s, 0.98, z - 0.42 * c], [x + 0.62 * s, 1.72, z + 0.62 * c], 0.075, 7, 0.1, true);
  d.paint(0xb5523f);
  d.rod([x + 0.5 * s, 1.64, z + 0.5 * c], [x + 0.66 * s, 1.75, z + 0.66 * c], 0.125, 7, 0.125, true);
}

/** Beds of vegetables, a greenhouse, and somebody to keep the pigeons honest. */
export function allotment(k: Kit): void {
  const { near: d, rng } = k, w = k.wide / 2;
  for (let i = 0; i < 3; i++) {
    const z = -k.deep / 2 + 0.9 + i * 1.45, x0 = -w + 0.2, x1 = w - 2.7;
    d.paint(TIMBER);
    d.box(x0, x1, 0, 0.34, z - 0.45, z + 0.45, FACE.bottom | FACE.top);
    d.paint(0x4a3426);
    d.quad([x0, 0.31, z + 0.45], [x1, 0.31, z + 0.45], [x1, 0.31, z - 0.45], [x0, 0.31, z - 0.45]);
    const n = Math.max(2, Math.round((x1 - x0) / 0.8)), g = rng.pick(LEAVES), bloom = rng.chance(0.4) ? 0.4 : 0.06;
    d.small();
    for (let j = 0; j < n; j++) {
      d.leaves(g, 0.12, bloom, i === 1 ? 0 : 2);
      d.ball(x0 + ((j + 0.5) / n) * (x1 - x0), 0.3, z, 0.27, 0.22 + 0.1 * rng.next(), 0.3, 5, 2, true);
    }
    d.small(false);
  }
  const x = w - 1.25, gw = 0.95, gz = 1.4;
  d.picture(PATTERN.skylight, 0xffffff, 0.35);
  d.box(x - gw, x + gw, 0.05, 1.65, -gz, gz, FACE.top | FACE.bottom);
  d.quad([x + gw, 1.65, gz], [x + gw, 1.65, -gz], [x, 2.25, -gz], [x, 2.25, gz]);
  d.quad([x - gw, 1.65, -gz], [x - gw, 1.65, gz], [x, 2.25, gz], [x, 2.25, -gz]);
  d.paint(0xf2ead8);
  d.quad([x - gw, 1.65, gz], [x + gw, 1.65, gz], [x, 2.25, gz], [x, 2.25, gz]);
  d.quad([x + gw, 1.65, -gz], [x - gw, 1.65, -gz], [x, 2.25, -gz], [x, 2.25, -gz]);
  k.solid(x - gw, x + gw, 0, 2.0, -gz, gz);
  // The scarecrow, dressed for the office.
  const sx = -w + 0.6 + rng.range(0, 1.2), sz = -k.deep / 2 + 1.62;
  d.small().paint(TIMBER);
  d.rod([sx, 0, sz], [sx, 1.7, sz], 0.035, 4);
  d.rod([sx - 0.55, 1.32, sz], [sx + 0.55, 1.32, sz], 0.03, 3);
  hang(d, sx - 0.5, sx + 0.5, 1.42, 0.78, sz + 0.03, 0x4a5a78, 0.25);
  d.paint(0xe6cfa4);
  d.ball(sx, 1.72, sz, 0.15, 0.17, 0.15, 6, 3);
  d.paint(0x2a2f3a);
  d.drum(sx, sz, 1.84, 1.87, 0.25, 0.25, 7);
  d.drum(sx, sz, 1.87, 2.12, 0.15, 0.14, 7);
}

/** Two posts and the washing. */
export function washing(k: Kit): void {
  const { near: d, rng } = k, w = k.wide / 2 - 0.3;
  d.paint(CREAM);
  for (const x of [-w, w]) {
    d.rod([x, 0, 0], [x, 2.1, 0], 0.045, 4);
    d.rod([x, 2.05, -0.6], [x, 2.05, 0.6], 0.035, 3);
  }
  for (const z of [-0.5, 0.5]) line(d, [-w, 2.05, z], [w, 2.05, z], rng);
}

/** A clothes line from p to q (level enough), and what is on it. */
export function line(d: Dresser, p: Readonly<V3>, q: Readonly<V3>, rng: Rng, busy = 0.8): void {
  const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
  const at = (t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - 4 * t * (1 - t) * l * 0.035, p[2] + (q[2] - p[2]) * t];
  d.small().paint(0xe8e2d4);
  for (let i = 0; i < 4; i++) d.rod(at(i / 4), at((i + 1) / 4), 0.012, 3);
  d.small(false);
  let x = 0.35;
  while (x < l - 0.6) {
    const kind = rng.next(), wide = kind < 0.3 ? 1.15 : kind < 0.65 ? 0.52 : 0.26, tall = kind < 0.3 ? 0.95 : kind < 0.65 ? 0.62 : 0.36;
    if (x + wide > l - 0.25) break;
    if (rng.chance(busy)) {
      const a = at(x / l), b = at((x + wide) / l), c = rng.pick(CLOTHS);
      // Each piece hangs along the line, wherever that runs.
      for (const s of [1, -1]) {
        const e = s > 0 ? a : b, g = s > 0 ? b : a;
        const nx = (-(q[2] - p[2]) / l) * s, nz = ((q[0] - p[0]) / l) * s;
        d.paint(tone(c, 0.92), 1, KIND.cloth);
        const i = d.vertex(e[0], e[1] - tall, e[2], nx, 0.1, nz, 0, 0);
        d.vertex(g[0], g[1] - tall, g[2], nx, 0.1, nz, 0, 0);
        d.paint(c, 0, KIND.cloth);
        d.vertex(g[0], g[1], g[2], nx, 0.1, nz, 0, 0);
        d.vertex(e[0], e[1], e[2], nx, 0.1, nz, 0, 0);
        d.triangle(i, i + 1, i + 2);
        d.triangle(i, i + 2, i + 3);
      }
    }
    x += wide + rng.range(0.08, 0.3);
  }
}

/** A drum kit on a rug: QUIET DRUMS, rehearsing. */
export function band(k: Kit): void {
  const { near: d, rng } = k;
  d.picture(PATTERN.quilt);
  d.quad([-1.6, 0.03, 1.3], [1.6, 0.03, 1.3], [1.6, 0.03, -1.3], [-1.6, 0.03, -1.3]);
  d.small();
  const c = rng.pick([0xb5323c, 0x2f8a85, 0x5b7fb8]);
  d.paint(c);
  d.rod([0, 0.42, 0.55], [0, 0.42, 0.1], 0.4, 10, 0.4);
  d.paint(CREAM);
  d.rod([0, 0.42, 0.1], [0, 0.42, 0.56], 0.38, 10, 0.38, true);
  for (const [x, z, r, h] of [[-0.62, -0.1, 0.2, 0.62], [0.64, -0.2, 0.26, 0.5], [-0.24, 0.12, 0.16, 0.98], [0.24, 0.12, 0.16, 0.98]]) {
    d.paint(c);
    d.drum(x, z, h - 0.24, h, r, r, 8, false);
    d.paint(CREAM);
    d.disc(x, h, z, r, 8);
  }
  d.paint(0xc9a24c);
  for (const [x, z, h] of [[-0.85, 0.35, 1.16], [0.95, 0.25, 1.24]]) {
    d.rod([x, 0, z], [x, h, z], 0.018, 3);
    d.drum(x, z, h, h + 0.04, 0.26, 0.04, 9);
  }
  d.paint(0x2a2f3a);
  d.drum(0, -0.75, 0, 0.48, 0.16, 0.19, 7);
  // The rest of the band is a lamp.
  d.paint(DARK);
  d.rod([1.45, 0, -0.9], [1.45, 1.6, -0.9], 0.03, 4);
  d.paint(0xffdca0, 1, KIND.bulb);
  d.drum(1.45, -0.9, 1.55, 1.85, 0.26, 0.14, 8);
  d.light(1.1, 1.8, -0.5, 0xffcf8c, 0.6);
  k.solid(-0.5, 0.5, 0, 0.9, -0.2, 0.55);
}

// ------------------------------------------------------------------------------------------------ painted on the floor

/** A disc a helicopter could land on, if there were one. */
export function helipad(k: Kit): void {
  const { far, near } = k, r = k.wide / 2 - 0.3;
  far.picture(BIG.helipad);
  far.drum(0, 0, 0, 0.2, r, r, 16, false);
  far.picture(BIG.helipad);
  far.disc(0, 0.2, 0, r, 16);
  for (let i = 0; i < 8; i++) {
    const t = ((i + 0.5) / 8) * Math.PI * 2;
    near.paint(0x9dffc0, 1, KIND.bulb);
    near.bulb(Math.cos(t) * (r - 0.25), 0.27, Math.sin(t) * (r - 0.25), 0.12);
    if (i % 2) near.light(Math.cos(t) * (r - 0.8), 1.8, Math.sin(t) * (r - 0.8), 0x9dffc0, 0.28);
  }
  // The wind, such as it is.
  const x = r * 0.86, z = -r * 0.86;
  near.paint(CREAM);
  near.rod([x, 0, z], [x, 2.6, z], 0.05, 4);
  for (let i = 0; i < 4; i++) {
    near.paint(i % 2 ? CREAM : 0xe0604c, 0.2 + 0.2 * i, KIND.cloth);
    near.rod([x + 0.08 + i * 0.36, 2.5 - i * 0.05, z], [x + 0.08 + (i + 1) * 0.36, 2.45 - i * 0.05, z], 0.24 - i * 0.035, 6, 0.24 - (i + 1) * 0.035);
  }
}

/** A court with two hoops, on a roof, so every shot counts. */
export function court(k: Kit): void {
  const { far, near } = k, w = k.wide / 2 - 0.3, z = k.deep / 2 - 0.3;
  // The picture is a court on end: its long side runs along the wider of the two.
  far.picture(BIG.court);
  const y = 0.1;
  if (w > z) far.quad([w, y, z], [w, y, -z], [-w, y, -z], [-w, y, z]);
  else far.quad([-w, y, z], [w, y, z], [w, y, -z], [-w, y, -z]);
  far.paint(0x8c4a3c);
  far.box(-w, w, 0, y, -z, z, FACE.top | FACE.bottom);
  for (const s of [-1, 1]) {
    const at = (a: number, b: number): [number, number] => (w > z ? [s * (w - 0.35 - b), a] : [a, s * (z - 0.35 - b)]);
    const [px, pz] = at(0, 0), [bx, bz] = at(0, 0.75);
    near.paint(DARK);
    near.rod([px, 0, pz], [px, 2.6, pz], 0.09, 5);
    near.rod([px, 2.6, pz], [bx, 2.9, bz], 0.07, 4);
    const [l0, m0] = at(-0.75, 0.78), [l1, m1] = at(0.75, 0.78);
    near.paint(CREAM);
    near.sheet([l0, 2.5, m0], [l1, 2.5, m1], [l1, 3.45, m1], [l0, 3.45, m0]);
    const [hx, hz] = at(0, 1.12);
    near.paint(0xd9573f);
    near.drum(hx, hz, 2.72, 2.77, 0.27, 0.27, 8, false);
    near.drum(hx, hz, 2.77, 2.72, 0.27, 0.27, 8, false);
    // A lamp over each hoop: they play till midnight.
    near.box(px - 0.16, px + 0.16, 2.72, 2.86, pz - 0.16, pz + 0.16);
    near.paint(0xfff0d2, 1, KIND.bulb).ball(px, 2.98, pz, 0.15, 0.13, 0.15, 7, 3);
    near.light(bx, 2.9, bz, 0xffe9c8, 0.7);
    k.solid(px - 0.12, px + 0.12, 0, 2.7, pz - 0.12, pz + 0.12);
  }
}

// ------------------------------------------------------------------------------------------------ larger than life

export const GIANTS = ['bagel', 'hat', 'duck', 'cup', 'observatory', 'boot'] as const;

export function giant(k: Kit): void {
  // Two floodlights at its feet: somebody is proud of it.
  for (const x of [-2.3, 2.3]) {
    k.near.paint(DARK).box(x - 0.24, x + 0.24, 0, 0.2, 2.72, 3.02, FACE.bottom | FACE.top);
    k.near.paint(0xfff0d2, 1, KIND.bulb).quad([x - 0.24, 0.2, 3.02], [x + 0.24, 0.2, 3.02], [x + 0.24, 0.3, 2.72], [x - 0.24, 0.3, 2.72]);
    k.near.light(x, 2.4, 2.2, 0xffe2b8, 0.6);
  }
  switch (GIANTS[k.which % GIANTS.length]) {
    case 'bagel': return bagel(k);
    case 'hat': return hat(k);
    case 'duck': return greatDuck(k);
    case 'cup': return cup(k);
    case 'boot': return boot(k);
    default: return observatory(k);
  }
}

/** A stand for something that would roll away. */
function plinth(k: Kit, w: number, z: number, h: number): void {
  k.far.paint(tone(k.accent, 0.9));
  k.far.box(-w, w, 0, h, -z, z, FACE.bottom);
  k.solid(-w, w, 0, h, -z, z);
}

/** A bagel on edge, its hole just wide enough for what everybody is thinking. */
function bagel(k: Kit): void {
  const d = k.far, R = 3.1, r = 1.0, y = R + r + 0.5, n = 16, m = 7;
  plinth(k, 1.9, 1.1, 0.75);
  const point = (i: number, j: number, s = 1): { p: V3; n: V3; f: number } => {
    const a = (i / n) * Math.PI * 2, b = (j / m) * Math.PI * 2;
    const nx = Math.cos(a) * Math.cos(b), ny = Math.sin(a) * Math.cos(b), nz = Math.sin(b);
    return { p: [Math.cos(a) * R + nx * r * s, y + Math.sin(a) * R + ny * r * s, nz * r * s], n: [nx, ny, nz], f: nz };
  };
  for (let j = 0; j < m; j++) {
    // The baked side, and the shiny one.
    const f = point(0, j + 0.5).f;
    d.paint(f > 0.35 ? 0xd58a4c : f > -0.4 ? 0xc98148 : 0xe0b27c);
    for (let i = 0; i < n; i++) {
      const q = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
      const s = q.map(({ p, n: v }) => d.vertex(p[0], p[1], p[2], v[0], v[1], v[2], 0, 0));
      d.triangle(s[0], s[1], s[2]);
      d.triangle(s[0], s[2], s[3]);
    }
  }
  // Sesame.
  k.near.small().fold('none').paint(0xf6e7c4);
  for (let i = 0; i < 26; i++) {
    const a = k.rng.range(0, n), b = k.rng.range(0.6, 2.9), { p } = point(a, b, 1.02);
    k.near.bead(p[0], p[1], p[2], 0.1, 0.14);
  }
  k.near.small(false).fold('floor');
  const pos: number[] = [], idx: number[] = [], N = 12, M = 5;
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = (i / N) * Math.PI * 2, b = (j / M) * Math.PI * 2;
    pos.push(Math.cos(a) * (R + Math.cos(b) * r), y + Math.sin(a) * (R + Math.cos(b) * r), Math.sin(b) * r);
    const i1 = (i + 1) % N, j1 = (j + 1) % M;
    idx.push(i * M + j, i1 * M + j, i1 * M + j1, i * M + j, i1 * M + j1, i * M + j1);
  }
  k.solidMesh(pos, idx);
}

/** BOB'S PRETTY GOOD HATS, seen from an aeroplane. */
function hat(k: Kit): void {
  const d = k.far;
  d.paint(0x5d2f5b);
  d.drum(0, 0, 0, 0.3, 3.1, 3.3, 16);
  d.drum(0, 0, 0.3, 3.9, 1.95, 2.15, 14);
  d.paint(0xe8736a);
  d.drum(0, 0, 0.45, 1.25, 2.0, 2.05, 14, false);
  d.paint(CREAM);
  d.box(1.6, 2.35, 0.55, 1.15, -0.45, 0.45, 0);
  k.solid(-1.9, 1.9, 0, 3.9, -1.9, 1.9);
}

/** A duck of a size to match the harbour. */
function greatDuck(k: Kit): void {
  const d = k.far, y = 0.1;
  d.paint(0xf0d478);
  d.ball(-0.4, y + 1.7, 0, 3.0, 1.75, 2.1, 12, 6);
  d.ball(1.55, y + 4.0, 0, 1.45, 1.4, 1.35, 10, 5);
  d.quad([-2.6, y + 2.3, 0.7], [-2.6, y + 2.3, -0.7], [-4.0, y + 3.5, 0], [-4.0, y + 3.5, 0]);
  d.quad([-2.6, y + 2.3, -0.7], [-2.4, y + 1.4, 0], [-4.0, y + 3.5, 0], [-4.0, y + 3.5, 0]);
  d.quad([-2.4, y + 1.4, 0], [-2.6, y + 2.3, 0.7], [-4.0, y + 3.5, 0], [-4.0, y + 3.5, 0]);
  d.paint(0xd9653f);
  d.ball(3.15, y + 3.75, 0, 0.85, 0.28, 0.62, 8, 3);
  d.paint(0x1c1c24);
  for (const s of [-1, 1]) d.ball(2.45, y + 4.45, s * 0.92, 0.17, 0.24, 0.17, 6, 3);
  k.solid(-2.9, 2.1, 0, 3.1, -1.7, 1.7);
  k.solid(0.5, 2.9, 3.1, 5.2, -1.1, 1.1);
}

/** A cup of tea, poured. */
function cup(k: Kit): void {
  const d = k.far, c = tone(k.accent, 1.1);
  d.paint(CREAM);
  d.drum(0, 0, 0.05, 0.35, 1.7, 3.2, 16, false);
  d.drum(0, 0, 0.34, 0.36, 3.2, 3.15, 16);
  d.paint(c);
  d.drum(0, 0, 0.36, 3.2, 1.35, 2.3, 16, false);
  d.paint(CREAM);
  d.drum(0, 0, 3.05, 3.24, 2.31, 2.36, 16, false);
  // The inside, and the tea.
  d.drum(0, 0, 3.24, 2.7, 2.28, 2.1, 16, false);
  d.paint(0x9a5a34, 0.15, KIND.water);
  d.disc(0, 2.72, 0, 2.12, 16);
  d.paint(c);
  let at: V3 = [1.95, 2.6, 0];
  for (const p of [[2.9, 2.75, 0], [3.35, 2.0, 0], [2.9, 1.2, 0], [1.75, 1.0, 0]] as V3[]) {
    d.rod(at, p, 0.2, 6);
    at = p;
  }
  k.solid(-1.9, 1.9, 0, 3.2, -1.9, 1.9);
}

/** One boot. The other is across town. */
function boot(k: Kit): void {
  const d = k.far, c = 0x7c2f38;
  d.paint(0x2e2622);
  d.box(-1.3, 3.1, 0, 0.45, -1.05, 1.05, FACE.bottom);
  d.box(-1.3, -0.2, 0, 0.9, -0.95, 0.95, FACE.bottom);
  d.paint(c);
  d.box(-1.2, 1.15, 0.45, 4.6, -0.95, 0.95, FACE.bottom);
  d.ball(1.5, 0.45, 0, 1.55, 1.45, 1.0, 10, 4, true);
  d.paint(tone(c, 0.75));
  d.box(-1.32, 1.27, 4.35, 4.85, -1.07, 1.07, FACE.bottom);
  d.paint(CREAM);
  for (let i = 0; i < 5; i++) d.rod([1.16, 1.9 + i * 0.5, -0.5], [1.16, 2.1 + i * 0.5, 0.5], 0.06, 4);
  k.solid(-1.3, 1.2, 0, 4.8, -1, 1);
  k.solid(1.2, 2.9, 0, 1.4, -0.9, 0.9);
}

/** Professor Perigee's, pointed at the Moon, who has noticed. */
function observatory(k: Kit): void {
  const d = k.far;
  d.paint(CREAM);
  d.drum(0, 0, 0, 2.3, 3.0, 3.0, 14, false);
  d.paint(k.trim);
  d.drum(0, 0, 2.25, 2.5, 3.15, 3.15, 14);
  d.paint(0x3f8f94);
  d.ball(0, 2.45, 0, 2.95, 2.7, 2.95, 14, 5, true);
  // The slit, and the telescope in it.
  d.paint(0x1a2140);
  for (let i = 0; i < 5; i++) {
    const a = 0.1 + (i / 5) * 1.35, b = 0.1 + ((i + 1) / 5) * 1.35, r = 3.0;
    d.quad([-0.5, 2.45 + Math.sin(a) * r * 0.92, Math.cos(a) * r], [0.5, 2.45 + Math.sin(a) * r * 0.92, Math.cos(a) * r], [0.5, 2.45 + Math.sin(b) * r * 0.92, Math.cos(b) * r], [-0.5, 2.45 + Math.sin(b) * r * 0.92, Math.cos(b) * r]);
  }
  d.paint(CREAM);
  d.rod([0, 3.3, 1.0], [0, 5.6, 3.6], 0.34, 9, 0.4, true);
  d.paint(0xc49a4c);
  d.rod([0, 5.35, 3.32], [0, 5.65, 3.66], 0.48, 9, 0.48, true);
  d.picture(PATTERN.door, tone(k.accent, 1));
  d.quad([2.2, 0, 2.12], [3.05, 0, 1.25], [3.05, 2.05, 1.25], [2.2, 2.05, 2.12]);
  k.solid(-2.7, 2.7, 0, 4.6, -2.7, 2.7);
}

/** Pots and beds along a terrace. */
export function terrace(d: Dresser, length: number, depth: number, rng: Rng, box: number): void {
  let x = 0.9;
  while (x < length - 2.6) {
    const r = rng.next();
    if (r < 0.5) {
      planter(d, x, x + 2.1, 0.18, 0.75, 0.42, box, rng.next());
      x += 2.7;
    } else if (r < 0.62 && depth > 2.2) {
      deckchair(d, x + 0.6, 1.1, rng.range(-0.4, 0.4), rng.pick(CLOTHS), CREAM);
      x += 1.8;
    } else if (r < 0.8) {
      topiary(d, x + 0.4, 0.55, rng.next());
      x += 1.6;
    } else x += 1.5;
  }
}
