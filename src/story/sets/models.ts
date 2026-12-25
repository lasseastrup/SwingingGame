/**
 * The stage furniture, modelled with the toy workshop (`life/kit/toy.ts`): one function a piece, or a
 * moving part of one. The frame is the game's: x to the piece's left, y up, z forward, metres, the
 * origin at its foot (what is worn or thrown has it in the middle).
 */
import type { Stuff, Toy } from '../../life/kit/toy';
import { GROUND_RADIUS } from '../../world/chart';
import { ART_AT } from './art';
import { eye, M, post } from './stuffs';
import { strokes, written } from './strokes';
import { QUESTION } from '../../ui/lettering/glyphs';

type P3 = [number, number, number];

/** How far the ground has fallen away this far off (m). */
export const drop = (x: number, z: number): number => -(x * x + z * z) / (2 * GROUND_RADIUS);

// ---------------------------------------------------------------------------------------------
// Letters

/** Height of a letter's centreline (m); the pen is a third of that wide, as on the title cards. */
export const LETTER = 1.85;
const PEN = 0.165;

function inflate(t: Toy, lines: ReturnType<typeof strokes>, h: number, middle: number, lift: number): void {
  const k = h / 100;
  const r = h * PEN;
  for (const s of lines) {
    const path = s.points.map(([x, y]): P3 => [(x - middle) * k, (100 - y) * k + r + lift, 0]);
    // A dot is a line a hair long: a ball.
    const first = path[0];
    const last = path[path.length - 1];
    if (path.length < 3 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.05) t.ball(first[0], first[1], 0, r, r, r, M.own, { segments: 16, rings: 10 });
    else t.tube(path, r, t.seg(16, 6), M.own, { closed: s.closed });
  }
}

export function letter(t: Toy, ch: string): void {
  const g = written(ch);
  if (!g) return;
  t.shadeLow = 0.8;
  inflate(t, g.strokes, LETTER, g.w / 2, 0);
}

/** The one at the end of the title, 2 m tall. */
export const MARK = 1.5;
export function questionMark(t: Toy): void {
  t.shadeLow = 0.86;
  inflate(t, [...strokes(QUESTION.hook), ...strokes(QUESTION.dot)], MARK, QUESTION.dotX, 0);
}

// ---------------------------------------------------------------------------------------------
// Hands

/** A white glove on the end of a hose along +y: the palm looks along +z. The wrist is at the origin. */
export function glove(t: Toy, grip = false, c: Stuff = M.cotton): void {
  t.shadeLow = 1;
  // The cuff, rolled.
  t.turn([[0.06, -0.05], [0.095, -0.05], [0.115, -0.02], [0.112, 0.02], [0.09, 0.045], [0.07, 0.045]], t.seg(14, 7), c);
  t.put(0, 0.17, 0, () => t.box(0, 0, 0, 0.115, 0.13, 0.062, 0.06, c, { n: 3, bend: (p) => void (p[0] *= 1 + 0.55 * p[1]) }));
  const n = t.seg(10, 5);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.082;
    const lean = (i - 1) * 0.16;
    const k = i === 1 ? 1.12 : 1;
    const path: P3[] = [];
    let y = 0.26;
    let z = 0;
    let px = x;
    for (let j = 0; j <= 5; j++) {
      path.push([px, y, z]);
      const a = grip ? 0.42 * j + 0.2 : 0.05 * j;
      y += Math.cos(a) * 0.047 * k;
      z += Math.sin(a) * 0.047 * k;
      px += lean * 0.047;
    }
    t.tube(path, [0.043, 0.044, 0.045, 0.046, 0.047, 0.045], n, c);
  }
  const thumb: P3[] = grip ? [[0.1, 0.13, 0.01], [0.13, 0.19, 0.06], [0.1, 0.24, 0.11], [0.05, 0.27, 0.13]] : [[0.09, 0.1, 0.01], [0.15, 0.15, 0.02], [0.195, 0.21, 0.03], [0.215, 0.27, 0.03]];
  t.tube(thumb, [0.046, 0.046, 0.046, 0.045], n, c);
  if (t.detail === 0) {
    // The three seams on the back that make it a cartoon's.
    for (let i = 0; i < 3; i++) t.tube([[(i - 1) * 0.055, 0.12, -0.062], [(i - 1) * 0.064, 0.2, -0.066]], 0.008, 5, M.dark);
  }
}

/** Somebody's left glove, with a label from the lost property office. It would like a word. */
export function lostGlove(t: Toy): void {
  t.put(0, 0.1, 0, () => glove(t, false, M.ownCloth), { scale: 1.9 });
  t.put(0, 0.1, 0, () => {
    // Two rings of cream knitting round the hem, and the label on a string.
    for (const y of [0.0, 0.085]) t.turn([[0.2, y - 0.03], [0.225, y], [0.2, y + 0.03]], t.seg(18, 8), M.wool.cream);
    if (t.detail > 1) return;
    t.tube([[0.2, 0.02, 0.08], [0.3, -0.02, 0.12], [0.34, 0.02, 0.14]], 0.009, 4, M.woodDark);
    t.put(0.41, -0.02, 0.15, () => t.slab([[-0.08, 0.045], [-0.05, 0.075], [0.11, 0.075], [0.11, -0.075], [-0.05, -0.075], [-0.08, -0.045]], 0.012, 0, M.beige), { roll: -0.5, yaw: 0.3 });
  });
}

/** Size of a billboard's paper (m): the city's (`world/signs/stand.ts`). */
const BOARD: readonly [number, number] = [6, 2.95];

/** What is left of an advert. */
export function tornBoard(t: Toy): void {
  t.shadeLow = 1;
  // The car from the front, both arms up, a good deal larger than life; mirrored for its other half.
  const half: [number, number][] = [
    [0, -1.55], [0.95, -1.5], [1.05, -1.85], [1.55, -1.85], [1.62, -1.2], [1.68, -0.35], [2.3, -0.55], [2.95, 0.05], [3.1, 0.8],
    [3.35, 1.0], [3.7, 0.85], [3.95, 1.2], [3.6, 1.55], [3.75, 2.05], [3.4, 2.25], [3.15, 1.8], [2.95, 2.4], [2.6, 2.35], [2.6, 1.8], [2.2, 1.95], [2.05, 1.55], [2.5, 1.2], [2.45, 0.75],
    [2.3, 0.3], [2.0, 0.15], [1.62, 0.35], [1.35, 0.6], [1.0, 1.35], [0.55, 1.55],
  ];
  const outline = [...half, [0, 1.6] as [number, number], ...half.slice(1).reverse().map(([x, y]): [number, number] => [-x, y])];
  // Torn, not cut.
  const hole: [number, number][] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    hole.push(a);
    const n = t.detail === 0 ? Math.floor(l / 0.34) : 0;
    for (let k = 1; k <= n; k++) {
      const f = k / (n + 1);
      const j = 0.1 * Math.sin(i * 7.3 + k * 4.1);
      hole.push([a[0] + (b[0] - a[0]) * f + ((b[1] - a[1]) / l) * j, a[1] + (b[1] - a[1]) * f - ((b[0] - a[0]) / l) * j]);
    }
  });
  const [w, h] = BOARD;
  const edge: [number, number][] = [[-w, -h], [0, -h], [w, -h], [w, 0], [w, h], [0, h], [-w, h], [-w, 0]];
  t.sheet(edge, [hole], M.ownCloth);
  if (t.detail > 1) return;
  // Strips of paper hanging out of the hole, white on the side that had glue on it.
  for (let i = 0; i < hole.length; i += t.detail === 0 ? 3 : 2) {
    const a = hole[i], b = hole[(i + 1) % hole.length];
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    const reach = 0.28 + 0.2 * Math.abs(Math.sin(i * 3.3));
    t.put(mx, my, 0, () => t.slab([[-l * 0.5, 0], [l * 0.5, 0], [l * 0.18, reach], [-l * 0.12, reach * 1.25]], 0.012, 0, M.whitewash), { roll: Math.atan2(nx, -ny) + Math.PI, pitch: (i % 2 ? 1 : -1) * (0.7 + 0.5 * Math.sin(i)) });
  }
}

/** Radius of the hose arms are made of (m). */
export const HOSE = 0.072;

/** An arm on its own: the shoulder it popped out of at the origin, the hand up. */
export function arm(t: Toy): void {
  t.shadeLow = 1;
  t.turn([[0, -0.06], [0.1, -0.05], [0.13, 0], [0.12, 0.05], [HOSE, 0.07]], t.seg(14, 7), M.hose);
  const path: P3[] = [];
  const n = t.detail === 0 ? 16 : t.detail === 1 ? 9 : 5;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    path.push([0.16 * Math.sin(f * Math.PI * 2) * (1 - f * 0.3), 0.05 + f * 1.35, 0]);
  }
  t.tube(path, HOSE, t.seg(12, 6), M.hose, { round: false });
  t.put(0, 1.42, 0, () => glove(t), { roll: 0.24, scale: 1.55 });
}

// ---------------------------------------------------------------------------------------------
// Hats

/** The tall one: rather taller than the office. The origin is where a head goes in. */
export function hat(t: Toy, small = false): void {
  t.shadeLow = 1;
  const n = t.seg(28, 10);
  const c = small ? M.night : M.ink;
  const h = small ? 0.46 : 0.94;
  const r = small ? 0.25 : 0.36;
  const brim = small ? 0.4 : 0.58;
  // The brim curls up at the sides.
  t.grid(
    n,
    5,
    (i, j, o) => {
      const a = (i / n) * Math.PI * 2;
      const q = [r * 0.9, brim * 0.86, brim, brim * 0.985, r * 0.9][j];
      const curl = Math.cos(a) ** 2 * (q / brim) ** 3 * 0.13;
      o[0] = Math.cos(a) * q;
      o[1] = [0.045, 0.045, 0.025, 0.0, 0.0][j] + curl;
      o[2] = Math.sin(a) * q * 1.08;
    },
    c,
    { ring: true },
  );
  t.turn([[r * 0.97, 0.03], [r * 0.93, h * 0.35], [r * 0.95, h * 0.7], [r * 1.1, h * 0.965], [r * 1.09, h], [r * 1.0, h + 0.012], [0, h + 0.02]], n, c);
  t.turn([[r * 1.0, 0.045], [r * 1.0, h * 0.24], [r * 0.9, h * 0.245]], n, small ? M.coral : M.mustard);
  if (t.detail === 0) {
    t.box(r * 0.99, h * 0.14, 0, 0.018, h * 0.13, h * 0.12, 0.012, M.brass);
    t.put(0, h * 0.145, r * 1.0, () => t.turn([[0.09, 0], [0.09, 0.02], [0.07, 0.03], [0, 0.035]], 14, M.brass, { axis: 'z' }), { scale: small ? 0.7 : 1 });
  }
}

// ---------------------------------------------------------------------------------------------
// The Department's property

/** A wheel clamp, on the right-hand side of what it holds (−x is outside). It takes itself seriously. */
export function clamp(t: Toy): void {
  t.shadeLow = 1;
  const n = t.seg(30, 10);
  t.turn([[0, -0.235], [0.26, -0.235], [0.325, -0.2], [0.345, -0.15], [0.325, -0.1], [0, -0.09]], n, M.yellow, { axis: 'x' });
  t.turn([[0.27, -0.243], [0.285, -0.25], [0.3, -0.24]], n, M.ink, { axis: 'x' });
  // Three jaws round the tyre.
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
    const p = (r: number, x: number): P3 => [x, Math.sin(a) * r, Math.cos(a) * r];
    t.tube([p(0.24, -0.15), p(0.38, -0.155), p(0.47, -0.1), p(0.495, 0.02), p(0.47, 0.13), p(0.4, 0.175)], [0.075, 0.072, 0.066, 0.062, 0.06, 0.058], t.seg(9, 5), M.yellow);
    const tip = p(0.385, 0.18);
    t.ball(tip[0], tip[1], tip[2], 0.075, 0.075, 0.075, M.rubber, { segments: 9, rings: 6 });
    if (t.detail === 0) {
      const b = p(0.215, -0.24);
      t.put(b[0], b[1], b[2], () => t.turn([[0.036, 0.004], [0.036, -0.016], [0.02, -0.026], [0, -0.028]], 6, M.steel, { axis: 'x' }));
    }
  }
  if (t.detail < 2) {
    // Two eyes and a brow: it has a job to do, and here you are.
    t.put(-0.232, 0.055, 0, () => {
      for (const s of [1, -1]) {
        t.put(s * 0.092, 0, 0, () => eye(t, 0.077, { look: [-s * 0.12, -0.05] }));
        t.put(s * 0.095, 0.075, 0.03, () => t.box(0, 0, 0, 0.088, 0.022, 0.05, 0.018, M.ink), { roll: s * 0.42 });
      }
    }, { yaw: -Math.PI / 2 });
    // The padlock hangs where a mouth would be.
    t.put(-0.26, -0.13, 0, () => {
      t.box(0, -0.045, 0, 0.034, 0.055, 0.07, 0.022, M.brass);
      t.tube([[0, 0, 0.042], [0, 0.045, 0.04], [0, 0.066, 0], [0, 0.045, -0.04], [0, 0, -0.042]], 0.012, 6, M.steel);
    });
  }
}

/** The Mayor's stage: a platform 1.15 m high to stand on. */
export function podium(t: Toy): void {
  const top = 1.15;
  t.box(0, top / 2 - 0.25, 0, 1.32, top / 2 + 0.25, 1.08, 0.05, M.night);
  t.box(0, top - 0.03, 0, 1.4, 0.05, 1.16, 0.045, M.mustard);
  t.box(0, top + 0.015, 0, 1.24, 0.025, 1.0, 0.02, M.carpet);
  // Steps at the back.
  for (let i = 0; i < 3; i++) t.box(0, 0.14 + i * 0.145 - 0.25, -1.62 + i * 0.22, 0.62, 0.15 + i * 0.145, 0.3, 0.03, M.cream);
  // Bunting along the front, on a string that sags between its nails.
  const flags = [M.coral, M.cream, M.teal, M.mustard, M.pink];
  if (t.detail < 2) {
    for (const side of [0, 1, -1]) {
      t.put(side * 1.33, 0, side ? 0 : 1.1, () => {
        const half = side ? 1.02 : 1.26;
        for (let i = 0; i < 9; i++) {
          const x = ((i + 0.5) / 9 - 0.5) * 2 * half;
          const sag = 0.94 - 0.09 * Math.abs(Math.sin((x / half) * Math.PI));
          t.put(x, sag, 0.012, () => t.slab([[-0.115, 0.02], [0.115, 0.02], [0, -0.23]], 0.016, 0.006, flags[i % 5]));
        }
      }, { yaw: side * (Math.PI / 2) });
    }
  }
  t.put(0, 0.42, 1.09, () => t.panel(0.92, 0.345, ART_AT.benches, M.picture));
}

/** The Mayor's lectern: his hand on the front, and too many microphones on top. */
export function lectern(t: Toy): void {
  t.box(0, 0.44, 0, 0.3, 0.46, 0.19, 0.06, M.wood);
  t.box(0, 0.04, 0, 0.38, 0.05, 0.27, 0.03, M.woodDark);
  t.put(0, 0.93, -0.02, () => {
    t.box(0, 0, 0, 0.42, 0.035, 0.29, 0.03, M.woodDark);
    if (t.detail === 0) t.box(0.05, 0.042, -0.03, 0.2, 0.008, 0.14, 0, M.white, { n: 0 });
  }, { pitch: -0.28 });
  t.put(0, 0.52, 0.195, () => t.turn([[0.2, 0], [0.2, 0.015], [0.18, 0.024], [0, 0.026]], t.seg(22, 8), M.mustard, { axis: 'z' }));
  const n = t.seg(28, 10);
  t.put(0, 0.52, 0.224, () => t.slab(Array.from({ length: n }, (_, i): [number, number] => [0.185 * Math.cos((i / n) * Math.PI * 2), 0.185 * Math.sin((i / n) * Math.PI * 2)]), 0.006, 0, M.mustard, { front: { rect: ART_AT.crest, stuff: M.picture } }));
  // Too many microphones. One of them is a hairbrush.
  const mics: [number, number, number, number, typeof M.coral][] = [[-0.33, 0.44, 0.02, 0.3, M.coral], [-0.22, 0.53, 0.07, 0.1, M.ink], [-0.11, 0.46, 0.0, -0.1, M.mustard], [-0.01, 0.58, 0.08, 0, M.teal], [0.1, 0.48, 0.02, 0.15, M.pink], [0.2, 0.55, 0.05, -0.2, M.sky], [0.33, 0.42, 0.03, -0.35, M.white]];
  const some = t.detail === 0 ? mics : t.detail === 1 ? mics.filter((_m, i) => i % 2 === 0) : [];
  for (const [x, h, back, lean, foam] of some) {
    const tip: P3 = [x * 0.62 + lean * 0.1, 0.94 + h, 0.02 - back];
    t.tube([[x, 0.92, 0.12], [x * 1.05, 0.92 + h * 0.5, 0.17], [x * 0.85, 0.92 + h * 0.85, 0.12], tip], 0.012, 5, M.dark, { round: false });
    t.put(tip[0], tip[1], tip[2], () => {
      t.turn([[0.022, -0.06], [0.03, 0.0], [0.03, 0.02]], 8, M.dark, { axis: 'z' });
      t.ball(0, 0.0, -0.05, 0.05, 0.05, 0.062, foam, { segments: 10, rings: 7 });
    }, { pitch: 0.35, yaw: lean });
  }
  if (t.detail === 0) {
    t.put(0.42, 1.3, 0.02, () => {
      t.box(0, 0, 0, 0.016, 0.16, 0.022, 0.012, M.pink);
      t.box(0, 0.2, 0, 0.02, 0.09, 0.05, 0.018, M.pink);
      t.box(0, 0.2, -0.04, 0.012, 0.07, 0.03, 0.006, M.white, { n: 0 });
    }, { roll: 0.3, pitch: 0.2 });
  }
}

/** Paint, a small carpet and a rope: where a normal car is delivered. */
export function deliveryBay(t: Toy): void {
  t.shadeLow = 1;
  // The paint follows the ground, a finger above it, to be read by whoever comes up to it from behind.
  const hx = 2.5;
  const hz = 1.56;
  t.grid(
    9,
    6,
    (i, j, o) => {
      const x = ((i / 8) * 2 - 1) * hx;
      const z = ((j / 5) * 2 - 1) * hz;
      o[0] = x;
      o[1] = 0.03 + drop(x, z);
      o[2] = z;
      const a = ART_AT.bay;
      o[3] = a[0] + ((a[2] - a[0]) * (hx - x)) / (2 * hx);
      o[4] = a[3] + ((a[1] - a[3]) * (z + hz)) / (2 * hz);
    },
    M.picture,
    { out: [0, 1, 0] },
  );
  t.shadeLow = 0.75;
  t.box(3.55, 0.015, 0.2, 0.5, 0.02, 1.15, 0.015, M.carpet, { skip: '-y' });
  if (t.detail === 0) for (const z of [-0.98, 1.38]) for (let i = 0; i < 9; i++) t.box(3.55 + (i - 4) * 0.115, 0.014, z, 0.016, 0.01, 0.07, 0, M.mustard, { n: 0, skip: '-y' });
  // Four brass posts, and a velvet rope that has never had to stop anybody.
  for (const s of [1, -1]) {
    const x = s * 2.86;
    for (const z of [1.5, -1.5]) {
      t.put(x, 0, z, () => {
        t.turn([[0, 0], [0.19, 0], [0.19, 0.03], [0.06, 0.07], [0.028, 0.1], [0.028, 0.92], [0.05, 0.93], [0.05, 0.97], [0.03, 0.98]], t.seg(16, 7), M.brass);
        t.ball(0, 1.03, 0, 0.062, 0.062, 0.062, M.brass, { segments: 12, rings: 8 });
      });
    }
    const rope: P3[] = [];
    for (let i = 0; i <= 12; i++) {
      const f = i / 12;
      rope.push([x, 0.92 - 0.34 * 4 * f * (1 - f), -1.5 + 3 * f]);
    }
    t.tube(rope, 0.034, t.seg(9, 5), M.carpet);
  }
}

// ---------------------------------------------------------------------------------------------
// Things of the street

/** A coach-built pram, navy and chrome, with somebody's melons in it. */
export function pram(t: Toy, melon: (t: Toy, x: number, y: number, z: number, r: number) => void): void {
  const n = t.seg(24, 9);
  // The bath: deeper in the middle, as a boat is.
  t.grid(
    n,
    6,
    (i, j, o) => {
      const a = (i / n) * Math.PI * 2;
      const f = [0, 0.32, 0.66, 0.9, 1, 0.94][j];
      const y = [0.5, 0.52, 0.66, 0.84, 0.98, 0.98][j];
      const end = Math.abs(Math.sin(a)) ** 0.7 * Math.sign(Math.sin(a));
      const side = Math.abs(Math.cos(a)) ** 0.7 * Math.sign(Math.cos(a));
      o[0] = side * 0.36 * f;
      o[1] = y + 0.1 * end * end * (j / 5);
      o[2] = end * 0.68 * f;
    },
    (_i, j) => (j < 4 ? M.night : M.cream),
    { ring: true },
  );
  t.ball(0, 0.9, 0, 0.29, 0.03, 0.54, M.cream, { segments: 16, rings: 4 });
  // The hood: ribs of a quarter ball at the back.
  // One skin for the outside, one for the lining, and a frill along the edge.
  const ribs = t.detail === 0 ? 16 : 8;
  const over = t.detail === 0 ? 12 : 6;
  const hood = (i: number, j: number, k: number, o: Float64Array | number[]): void => {
    const b = (j / over) * Math.PI;
    const a = (i / ribs) * 1.95 - 0.1;
    const rib = 1 - 0.045 * Math.abs(Math.sin((i / ribs) * Math.PI * 4));
    const q = Math.sin(b) * 0.55 * rib * k;
    o[0] = Math.cos(b) * 0.385 * k;
    o[1] = 1.0 + Math.sin(a) * q * 1.08;
    o[2] = -0.13 - Math.cos(a) * q;
  };
  t.grid(ribs + 1, over + 1, (i, j, o) => hood(i, j, 1, o as Float64Array), (i) => (Math.floor((i * 4) / ribs) % 2 ? M.night : M.ownDark), { out: [0, 0.5, -1] });
  t.grid(ribs + 1, over + 1, (i, j, o) => hood(i, j, 0.955, o as Float64Array), M.cream, { out: [0, -0.5, 1] });
  const frill: P3[] = [];
  for (let j = 0; j <= over; j++) {
    const o = [0, 0, 0];
    hood(ribs, j, 0.98, o);
    frill.push([o[0], o[1], o[2]]);
  }
  t.tube(frill, 0.028, t.seg(8, 5), M.white);
  for (const [x, y, z, r] of [[-0.14, 1.03, 0.36, 0.17], [0.15, 1.02, 0.3, 0.18], [0.0, 1.05, 0.05, 0.19], [-0.05, 1.26, 0.24, 0.17], [0.13, 1.08, -0.18, 0.17]] as const) melon(t, x, y, z, r);
  // Springs, handle, wheels.
  for (const s of [1, -1]) {
    t.tube([[s * 0.27, 0.36, 0.5], [s * 0.29, 0.5, 0.36], [s * 0.29, 0.54, 0], [s * 0.29, 0.5, -0.36], [s * 0.27, 0.36, -0.5]], 0.018, t.seg(7, 4), M.chrome);
    t.tube([[s * 0.3, 0.72, -0.5], [s * 0.31, 0.98, -0.86], [s * 0.28, 1.12, -1.02]], 0.017, t.seg(7, 4), M.chrome);
    for (const z of [0.5, -0.5]) {
      const r = 0.3;
      t.moving(2, s * 0.4, r, z, () => {
        t.put(s * 0.4, r, z, () => {
          t.turn([[r - 0.05, -0.02], [r - 0.012, -0.026], [r, 0], [r - 0.012, 0.026], [r - 0.05, 0.02]], t.seg(22, 9), (j) => (j === 0 || j === 3 ? M.chrome : M.rubber), { axis: 'x' });
          t.turn([[0, -0.05], [0.045, -0.04], [0.045, 0.04], [0, 0.05]], t.seg(9, 5), M.chrome, { axis: 'x' });
          if (t.detail < 2) for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI;
            t.tube([[0, Math.cos(a) * (r - 0.04), Math.sin(a) * (r - 0.04)], [0, -Math.cos(a) * (r - 0.04), -Math.sin(a) * (r - 0.04)]], 0.007, 4, M.chrome, { round: false });
          }
        });
      });
    }
  }
  t.tube([[-0.3, 1.12, -1.02], [0.3, 1.12, -1.02]], 0.03, t.seg(9, 5), M.coral);
}

/** Two poles who hold up a finishing line. It is not their finishing line. */
export function finish(t: Toy): void {
  const half = 5.2;
  const high = 4.9;
  for (const s of [1, -1]) {
    t.put(s * half, 0, 0, () => {
      const rows = t.detail === 0 ? 16 : 9;
      const p: [number, number][] = [];
      for (let i = 0; i <= rows; i++) p.push([0.23, -0.6 + ((high + 0.6) * i) / rows]);
      p.push([0.2, high + 0.12], [0, high + 0.2]);
      t.turn(p, t.seg(16, 7), (j) => (j % 2 ? M.coral : M.white));
      t.turn([[0, 0.0], [0.62, 0.0], [0.62, 0.09], [0.5, 0.16], [0.24, 0.2]], t.seg(20, 8), M.dark);
      // They look at the runners. They are not impressed.
      t.put(0, 2.35, -0.17, () => {
        for (const e of [1, -1]) t.put(e * 0.13, 0.12, 0.02, () => eye(t, 0.115, { heavy: 0.95, lid: M.coral, look: [s * e * 0.1, -0.12] }));
        if (t.detail < 2) t.tube([[-0.1, -0.16, 0.05], [0, -0.165, 0.085], [0.1, -0.15, 0.05]], 0.018, 6, M.ink);
      }, { yaw: Math.PI, pitch: 0.06 });
    });
  }
  // The banner, sagging, with the same to read from either side.
  for (const face of [1, -1]) {
    const nx = 17;
    t.put(0, 0, 0, () =>
      t.grid(
        nx,
        3,
        (i, j, o) => {
          const f = i / (nx - 1);
          o[0] = (f * 2 - 1) * (half - 0.18);
          o[1] = high - 0.22 - 1.16 * (1 - j / 2) - 0.32 * 4 * f * (1 - f);
          o[2] = 0.012 + 0.07 * Math.sin(f * 14) * (1 - j / 2) * face;
          const a = ART_AT.finish;
          o[3] = a[0] + (a[2] - a[0]) * f;
          o[4] = a[3] + ((a[1] - a[3]) * j) / 2;
        },
        M.picture,
        { out: [0, 0, 1] },
      ), { yaw: face > 0 ? 0 : Math.PI });
  }
}

/** What an air dancer stands on: a fan in a box that has been told to keep blowing. */
export function blower(t: Toy): void {
  t.box(0, 0.42, 0, 0.5, 0.42, 0.5, 0.1, M.red);
  t.turn([[0.34, 0.82], [0.38, 0.84], [0.38, 0.95], [0.33, 0.97]], t.seg(18, 8), M.dark);
  t.put(0, 0.42, 0.5, () => {
    t.turn([[0, 0.004], [0.32, 0.004], [0.35, 0.02], [0.35, 0.03], [0.32, 0.04]], t.seg(20, 8), (j) => (j < 1 ? M.black : M.steel), { axis: 'z' });
    if (t.detail === 0) for (let i = 0; i < 5; i++) t.box(0, (i - 2) * 0.12, 0.03, Math.sqrt(0.1 - ((i - 2) * 0.12) ** 2), 0.012, 0.012, 0, M.steel, { n: 0 });
  });
}

/** The face of an air dancer: it is having the time of its life. In the middle of its head, looking along +z. */
export function dancerFace(t: Toy): void {
  t.shadeLow = 1;
  for (const s of [1, -1]) t.put(s * 0.14, 0.08, 0.27, () => eye(t, 0.12, { look: [s * 0.1, 0.1] }), { yaw: s * 0.35 });
  t.put(0, -0.14, 0.33, () => t.ball(0, 0, 0, 0.16, 0.11, 0.05, M.ink, { segments: 14, rings: 6 }));
  t.put(0, -0.2, 0.355, () => t.ball(0, 0, 0, 0.09, 0.05, 0.03, M.coral, { segments: 10, rings: 5 }));
  // A tuft of streamers.
  if (t.detail < 2) for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    t.tube([[Math.cos(a) * 0.12, 0.3, Math.sin(a) * 0.12], [Math.cos(a) * 0.24, 0.56, Math.sin(a) * 0.24], [Math.cos(a) * 0.4, 0.55, Math.sin(a) * 0.4]], 0.035, 5, [M.mustard, M.coral, M.teal][i % 3]);
  }
}

/** An ice cream, face down. It had been so close. */
export function iceCream(t: Toy): void {
  const n = t.seg(20, 8);
  t.turn([[0, 0.012], [0.52, 0.012], [0.56, 0.03], [0.44, 0.05], [0.3, 0.075]], n, M.pink);
  t.put(0.4, 0, 0.3, () => t.ball(0, 0.015, 0, 0.16, 0.025, 0.12, M.pink, { segments: 10, rings: 4 }));
  t.put(-0.42, 0, 0.16, () => t.ball(0, 0.012, 0, 0.1, 0.022, 0.13, M.cream, { segments: 10, rings: 4 }));
  t.ball(0.04, 0.17, 0, 0.32, 0.2, 0.32, M.pink, { segments: 18, rings: 9 });
  t.ball(-0.06, 0.36, 0.02, 0.27, 0.19, 0.27, M.cream, { segments: 18, rings: 9 });
  t.put(-0.06, 0.44, 0.02, () => {
    t.turn([[0.265, 0], [0.28, 0.03], [0.25, 0.07], [0.02, 0.74], [0, 0.75]], n, (j, i) => (j < 2 ? M.wicker : (i + j) % 2 ? M.wicker : M.wickerDark));
    if (t.detail === 0) for (let k = 0; k < 5; k++) {
      const y = 0.16 + k * 0.11;
      const r = 0.25 - (0.23 * (y - 0.07)) / 0.67 + 0.004;
      t.turn([[r, y - 0.008], [r + 0.008, y], [r, y + 0.008]], n, M.wickerDark);
    }
  }, { roll: 0.16, pitch: -0.1 });
}

/** A gate, some fence and a trough: where cows are supposed to be. The way in is at the front. */
export function pen(t: Toy): void {
  const w = 4.9;
  const front = 2.9;
  const back = -5.9;
  const rail = (a: P3, b: P3): void => {
    for (const y of [0.52, 0.98]) t.tube([[a[0], a[1] + y, a[2]], [b[0], b[1] + y, b[2]]], 0.055, t.seg(6, 4), M.whitewash, { round: false });
  };
  // Posts stand at their own angles; rails go from one to the next whatever they think of that.
  let k = 0;
  const run = (a: P3, b: P3, n: number): void => {
    let before: P3 | null = null;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const wob = 0.09 * Math.sin(k++ * 2.7);
      const p: P3 = [a[0] + (b[0] - a[0]) * f + wob, 0.06 * Math.sin(k * 1.9), a[2] + (b[2] - a[2]) * f];
      post(t, p[0], p[2], -1.4, 1.24 + p[1], 0.085, M.whitewash);
      if (before) rail(before, p);
      before = p;
    }
  };
  run([w, 0, front], [w, 0, back], 5);
  run([w, 0, back], [-w, 0, back], 5);
  run([-w, 0, back], [-w, 0, front], 5);
  run([w, 0, front], [2.1, 0, front], 2);
  run([-2.1, 0, front], [-w, 0, front], 2);
  // Tall gateposts with the name across them, and the gate stood open.
  for (const s of [1, -1]) post(t, s * 2.1, front, -1.4, 3.05, 0.12, M.wood);
  t.tube([[2.5, 2.92, front], [0, 3.0, front], [-2.5, 2.92, front]], 0.09, t.seg(8, 5), M.wood);
  t.put(0, 2.42, front, () => {
    t.box(0, 0, 0, 1.24, 0.36, 0.045, 0.03, M.wood);
    for (const s of [1, -1]) t.put(0, 0, s * 0.05, () => t.panel(1.2, 0.34, ART_AT.cows, M.picture), { yaw: s > 0 ? 0 : Math.PI });
    for (const s of [1, -1]) t.tube([[s * 0.95, 0.34, 0], [s * 0.95, 0.56, 0]], 0.018, 5, M.dark, { round: false });
  });
  t.put(2.0, 0, front + 0.05, () => {
    for (const y of [0.35, 0.68, 1.0]) t.tube([[0, y, 0], [-3.0, y, 0]], 0.05, t.seg(6, 4), M.whitewash);
    for (const x of [-0.05, -2.95]) t.tube([[x, 0.2, 0], [x, 1.12, 0]], 0.055, t.seg(6, 4), M.whitewash);
    t.tube([[-0.1, 1.0, 0], [-2.9, 0.35, 0]], 0.04, t.seg(6, 4), M.whitewash);
  }, { yaw: -1.95 });
  // A trough, and two bales somebody has started on.
  t.put(-2.9, 0, -4.6, () => {
    t.box(0, 0.3, 0, 1.15, 0.3, 0.42, 0.06, M.woodDark);
    t.box(0, 0.585, 0, 1.03, 0.02, 0.31, 0, stuffWater, { n: 0, skip: '-y' });
    for (const s of [1, -1]) t.box(s * 0.9, 0.05, 0, 0.08, 0.3, 0.5, 0.03, M.wood);
  }, { yaw: 0.1 });
  for (const [x, z, yaw, y] of [[3.3, -4.8, 0.3, 0], [2.4, -5.0, -0.2, 0], [2.9, -4.9, 0.1, 0.62]] as const) {
    t.put(x, y, z, () => {
      t.box(0, 0.31, 0, 0.62, 0.31, 0.4, 0.07, M.hay);
      if (t.detail < 2) for (const s of [0.3, -0.3]) t.box(s, 0.31, 0, 0.022, 0.318, 0.408, 0.02, M.woodDark);
    }, { yaw });
  }
}
const stuffWater = { ...M.lens, r: 90, g: 150, b: 190 };

// ---------------------------------------------------------------------------------------------
// Things of the air

/** A hot-air balloon; the origin is under its basket. Table two has a cloth, a candle and a view. */
export function balloon(t: Toy): void {
  t.shadeLow = 1;
  const gores = 16;
  const per = t.detail === 0 ? 3 : t.detail === 1 ? 2 : 1;
  const profile: [number, number][] = [[0.62, 4.75], [0.8, 5.0], [1.35, 5.75], [2.05, 6.75], [2.8, 7.95], [3.32, 9.1], [3.5, 10.2], [3.33, 11.3], [2.8, 12.25], [1.95, 12.95], [0.95, 13.35], [0, 13.45]];
  const n = gores * per;
  t.grid(
    n,
    profile.length,
    (i, j, o) => {
      const a = (i / n) * Math.PI * 2;
      const [r, y] = profile[j];
      // Each gore bellies out between its seams.
      const belly = 1 + 0.045 * Math.abs(Math.sin((a * gores) / 2)) * Math.min(1, r / 2);
      o[0] = Math.cos(a) * r * belly;
      o[1] = y;
      o[2] = Math.sin(a) * r * belly;
    },
    (i, j) => (j === 0 ? M.dark : j === 6 || j === 5 ? (Math.floor(i / per) % 2 ? M.cream : M.own) : Math.floor(i / per) % 2 ? M.own : M.cream),
    { ring: true },
  );
  // The basket, open at the top.
  const h = 0.95;
  const walls: [number, number, number, number][] = [[h, 0, 0.07, h], [-h, 0, 0.07, h], [0, h, h, 0.07], [0, -h, h, 0.07]];
  for (const [x, z, hx, hz] of walls) {
    t.box(x, 0.55, z, hx, 0.55, hz, 0.05, M.wicker);
    if (t.detail === 0) for (let i = 0; i < 4; i++) t.box(x * 1.03, 0.14 + i * 0.25, z * 1.03, hx + 0.012, 0.045, hz + 0.012, 0.03, M.wickerDark);
  }
  t.box(0, 0.06, 0, h, 0.06, h, 0.02, M.wickerDark);
  const rim: P3[] = [];
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    const q = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    rim.push([Math.cos(a) * h * Math.min(q, 1.32), 1.12, Math.sin(a) * h * Math.min(q, 1.32)]);
  }
  t.tube(rim, 0.085, t.seg(8, 5), M.leather, { closed: true });
  for (const x of [1, -1]) for (const z of [1, -1]) {
    t.tube([[x * 0.88, 1.1, z * 0.88], [x * 0.7, 2.5, z * 0.7], [x * 0.52, 4.85, z * 0.52]], 0.024, t.seg(6, 4), M.woodDark, { round: false });
    if (t.detail < 2) t.ball(x * 0.45, 0.72, z * 1.08, 0.13, 0.2, 0.11, M.beigeDark, { segments: 9, rings: 6 });
  }
  // The burner, and the flame it is all about.
  t.box(0, 2.62, 0, 0.62, 0.03, 0.05, 0.02, M.steel);
  t.box(0, 2.62, 0, 0.05, 0.03, 0.62, 0.02, M.steel);
  t.turn([[0.05, 2.45], [0.13, 2.5], [0.16, 2.72], [0.13, 2.8]], t.seg(12, 6), M.chrome);
  t.turn([[0, 2.78], [0.12, 2.86], [0.15, 3.05], [0.07, 3.45], [0, 3.7]], t.seg(10, 5), M.flame);
  // Table two: a board over the rim, a checked cloth, a candle.
  t.put(0, 1.21, h + 0.1, () => {
    t.box(0, 0, 0, 0.6, 0.025, 0.32, 0.02, M.wood);
    t.put(0, 0.027, 0, () => t.panel(0.62, 0.34, ART_AT.gingham, M.picture), { pitch: -Math.PI / 2 });
    t.put(0, -0.2, 0.345, () => t.panel(0.62, 0.225, ART_AT.gingham, M.picture));
    t.turn([[0.03, 0.03], [0.03, 0.15], [0, 0.155]], 7, M.white);
    t.turn([[0, 0.155], [0.016, 0.18], [0, 0.23]], 5, M.flame);
  });
  t.put(0, 0.5, h + 0.09, () => t.panel(0.33, 0.33, ART_AT.two, M.picture));
}

/** Half as wide as the slab under table three, and the hook over the middle of it (m). */
export const SLAB = 3.6;
export const HOOK = 4.9;

/**
 * Table three: a floor on its way to a house that has not been built yet, set down by nobody and laid for one. The origin
 * is on top of it, in the middle, where whoever has booked it stands; what is on it keeps to the corners, so that there is
 * room for a car on all four sides. Seen from the street, which is where most people see it from, it has its number on it.
 */
export function hungTable(t: Toy): void {
  t.shadeLow = 1;
  t.box(0, -0.2, 0, SLAB, 0.2, SLAB, 0.04, M.stone);
  for (let i = 0; i < 4; i++) t.put(0, 0, 0, () => t.put(0, -0.2, SLAB + 0.006, () => t.panel(SLAB - 0.04, 0.16, ART_AT.hazard, M.picture)), { yaw: (i * Math.PI) / 2 });
  t.put(0, -0.406, 0, () => t.panel(2.1, 2.1, ART_AT.three, M.picture), { pitch: Math.PI / 2 });
  // The ribs it was cast with, round the number.
  for (const s of [1, -1]) {
    t.box(s * 2.75, -0.48, 0, 0.16, 0.1, SLAB - 0.25, 0.03, M.stoneDark);
    t.box(0, -0.48, s * 2.75, SLAB - 0.25, 0.1, 0.16, 0.03, M.stoneDark);
  }
  // Four chains to a hook, and the block over that; from there on it is the crane's own rope.
  for (const x of [1, -1]) for (const z of [1, -1]) {
    t.box(x * 3.3, 0.06, z * 3.3, 0.14, 0.09, 0.14, 0.03, M.yellow);
    t.tube([[x * 3.3, 0.1, z * 3.3], [x * 1.62, HOOK * 0.5, z * 1.62], [x * 0.06, HOOK - 0.42, z * 0.06]], 0.035, t.seg(6, 3), M.steel, { round: false });
  }
  t.turn([[0, HOOK - 0.56], [0.1, HOOK - 0.52], [0.12, HOOK - 0.42], [0.05, HOOK - 0.34], [0.05, HOOK - 0.1], [0, HOOK - 0.08]], t.seg(10, 5), M.steel);
  t.box(0, HOOK + 0.2, 0, 0.34, 0.36, 0.2, 0.08, M.yellow);
  if (t.detail < 2) for (const s of [1, -1]) t.put(0, HOOK + 0.24, s * 0.21, () => t.turn([[0.24, -0.02], [0.24, 0.03], [0.07, 0.05], [0, 0.05]], t.seg(16, 8), M.dark, { axis: 'z' }), { yaw: s > 0 ? 0 : Math.PI });
  // Whoever has booked likes a bit of light with it: a chandelier, on the same hook.
  t.tube([[0, HOOK - 0.5, 0], [0, 3.45, 0]], 0.022, 5, M.brass, { round: false });
  t.turn([[0.03, 3.62], [0.14, 3.5], [0.1, 3.34], [0.03, 3.26], [0, 3.22]], t.seg(12, 6), M.brass);
  const arms = t.detail === 2 ? 3 : 6;
  for (let i = 0; i < arms; i++) t.put(0, 0, 0, () => {
    t.tube([[0.06, 3.42, 0], [0.36, 3.24, 0], [0.66, 3.32, 0], [0.7, 3.46, 0]], 0.022, t.seg(6, 4), M.brass);
    t.turn([[0.09, 0], [0.07, 0.02], [0.03, 0.03], [0.03, 0.2], [0, 0.21]].map(([r, y]): [number, number] => [r, y + 3.46]), t.seg(8, 5), M.white, {});
  }, { yaw: (i / arms) * Math.PI * 2 });
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2;
    t.put(Math.cos(a) * 0.7, 3.67, -Math.sin(a) * 0.7, () => t.turn([[0, 0], [0.045, 0.05], [0.03, 0.12], [0, 0.2]], t.seg(7, 4), M.flame));
  }
  // The best carpet, under the best guest.
  t.turn([[1.2, 0], [1.2, 0.018], [1.06, 0.02], [0, 0.022]], t.seg(32, 12), (j) => (j === 1 ? M.brass : M.carpet));
  // The table: a checked cloth that is a little too big for it, a candle, a glass, one plate.
  t.put(2.35, 0, -2.3, () => {
    t.box(0, 0.7, 0, 0.56, 0.03, 0.56, 0.02, M.wood);
    for (const x of [1, -1]) for (const z of [1, -1]) t.box(x * 0.46, 0.34, z * 0.46, 0.035, 0.34, 0.035, 0.01, M.woodDark);
    t.put(0, 0.737, 0, () => t.panel(0.6, 0.6, ART_AT.gingham, M.picture), { pitch: -Math.PI / 2 });
    for (let i = 0; i < 4; i++) t.put(0, 0, 0, () => t.put(0, 0.61, 0.6, () => t.panel(0.6, 0.13, ART_AT.gingham, M.picture)), { yaw: (i * Math.PI) / 2 });
    t.put(-0.12, 0.74, 0.08, () => t.turn([[0, 0], [0.13, 0.004], [0.2, 0.025], [0.2, 0.03], [0.12, 0.012], [0, 0.01]], t.seg(18, 8), M.white));
    if (t.detail < 2) t.put(0.3, 0.74, -0.12, () => t.turn([[0.06, 0], [0.012, 0.012], [0.012, 0.1], [0.055, 0.15], [0.05, 0.23], [0.045, 0.23], [0.04, 0.16], [0, 0.13]], t.seg(10, 6), M.sky));
    t.put(0.24, 0.74, 0.3, () => {
      t.turn([[0.05, 0], [0.05, 0.02], [0.022, 0.03], [0.022, 0.2], [0, 0.205]], t.seg(8, 5), M.white);
      t.turn([[0, 0.2], [0.02, 0.23], [0, 0.29]], 5, M.flame);
    });
  }, { yaw: 0.35 });
  t.put(1.5, 0, -2.75, () => {
    t.box(0, 0.46, 0, 0.23, 0.03, 0.23, 0.03, M.coral);
    t.box(0, 0.78, -0.22, 0.23, 0.2, 0.025, 0.03, M.coral);
    for (const x of [1, -1]) for (const z of [1, -1]) t.tube([[x * 0.2, 0.45, z * 0.2], [x * 0.23, 0, z * 0.23]], 0.02, 5, M.woodDark, { round: false });
  }, { yaw: 1.1 });
  // A plant, for the atmosphere, of which there is a good deal up here.
  t.put(-2.65, 0, -2.6, () => {
    t.turn([[0.2, 0], [0.29, 0.42], [0.32, 0.42], [0.32, 0.5], [0.27, 0.5], [0.25, 0.44], [0, 0.44]], t.seg(14, 7), M.tile);
    for (const [x, y, z, r] of [[0, 0.95, 0, 0.36], [0.2, 0.72, 0.12, 0.26], [-0.2, 0.74, -0.08, 0.27], [0.02, 1.3, 0.02, 0.25]] as const) t.ball(x, y, z, r, r * 0.92, r, y > 0.9 ? M.leafLight : M.leaf, { segments: 10, rings: 7 });
  });
  // And its number again, for whoever comes up on this side.
  for (const x of [1, -1]) t.put(x * 2.75, 0, 2.7, () => {
    for (const s of [1, -1]) t.put(0, 0.4, s * 0.06, () => t.panel(0.34, 0.34, ART_AT.three, M.picture), { yaw: s > 0 ? 0 : Math.PI, pitch: -0.14 });
    t.box(0, 0.4, 0, 0.36, 0.36, 0.02, 0.015, M.wood);
    for (const q of [1, -1]) t.box(q * 0.3, 0.2, 0, 0.025, 0.2, 0.06, 0.01, M.wood);
  }, { yaw: x * 0.6 });
}

/** A piece of a café terrace, as it left: paving, a table, a parasol. There is room on it for a car. */
export function wreckage(t: Toy, seed: number): void {
  t.shadeLow = 1;
  // Broken off square by square: the edge goes in and out where slabs came along or stayed behind.
  const edge: [number, number][] = [];
  const n = 22;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const square = 1 / Math.max(Math.abs(c), Math.abs(s)) ** 0.78;
    const bite = 1 + 0.07 * Math.sin(i * 2.9 + seed * 1.7) + 0.05 * Math.sin(i * 5.3 + seed);
    edge.push([c * 2.36 * square * bite, s * 2.36 * square * bite]);
  }
  t.put(0, 0.36, 0, () => t.slab(edge, 0.28, 0.035, M.stone), { pitch: -Math.PI / 2 });
  // Under it hangs what the terrace stood on: gravel, then earth, in lumps.
  const deep: [number, number][] = [[0.965, 0.24], [0.9, 0.0], [0.8, -0.22], [0.6, -0.62], [0.36, -1.05], [0.16, -1.35], [0, -1.48]];
  t.grid(
    n,
    deep.length,
    (i, j, o) => {
      const [q, y] = deep[j];
      const lump = j === 0 ? 1 : 1 + 0.13 * Math.sin(i * 1.7 + j * 2.3 + seed) + 0.1 * Math.sin(i * 3.1 - j * 1.9);
      o[0] = edge[i][0] * q * lump;
      o[1] = y + (j ? 0.09 * Math.sin(i * 2.3 + j * 3.1) : 0);
      o[2] = -edge[i][1] * q * lump;
    },
    (i, j) => (j < 1 ? M.stoneDark : (i * 3 + j * 5) % 7 === 0 ? M.stoneDark : M.soil),
    { ring: true },
  );
  // Stones in the earth.
  if (t.detail < 2) for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + seed;
    const q = 1.15 + 0.5 * Math.sin(i * 1.9);
    t.put(Math.cos(a) * q, -0.5 + 0.28 * Math.sin(i * 2.7), Math.sin(a) * q, () => t.ball(0, 0, 0, 0.24, 0.17, 0.2, M.stoneDark, { segments: 7, rings: 5 }), { yaw: a, roll: i });
  }
  if (t.detail < 2) {
    // Joints between the slabs.
    for (let i = -1; i <= 1; i++) {
      t.box(i * 1.15, 0.503, 0, 0.022, 0.006, 2.1, 0, M.stoneDark, { n: 0, skip: '-y' });
      t.box(0, 0.503, i * 1.15, 2.1, 0.006, 0.022, 0, M.stoneDark, { n: 0, skip: '-y' });
    }
    // Roots, and a pipe that would like to know what is going on.
    t.tube([[0.7, -0.9, 0.5], [0.95, -1.5, 0.7], [0.8, -1.95, 1.0]], [0.07, 0.05, 0.02], 6, M.woodDark);
    t.tube([[-0.6, -0.7, -0.3], [-0.6, -1.5, -0.35], [-1.15, -1.62, -0.4]], 0.09, 8, M.steel);
  }
  const side = seed % 2 ? 1 : -1;
  // The parasol, open, in two colours.
  t.put(side * 1.75, 0.5, -1.7, () => {
    t.turn([[0.26, 0], [0.26, 0.07], [0.03, 0.1], [0.03, 2.5], [0, 2.52]], t.seg(9, 5), M.white);
    const m = 16;
    t.turn([[1.32, 2.0], [1.3, 2.04], [0.7, 2.34], [0, 2.5]], m, (_j, i) => (Math.floor(i / 2) % 2 ? M.white : M.own));
    if (t.detail < 2) t.turn([[1.31, 2.01], [1.33, 1.86], [1.29, 1.86]], m, (_j, i) => (Math.floor(i / 2) % 2 ? M.own : M.white));
  }, { roll: side * 0.14, pitch: -0.1 });
  // A table, a chair, and a cup nobody has spilt.
  t.put(side * 1.55, 0.5, 1.75, () => {
    t.turn([[0.24, 0], [0.24, 0.04], [0.035, 0.07], [0.035, 0.7], [0.44, 0.72], [0.45, 0.76], [0, 0.765]], t.seg(18, 7), (j) => (j < 3 ? M.dark : M.white));
    t.put(0.1, 0.765, 0.05, () => {
      t.turn([[0, 0], [0.085, 0.005], [0.09, 0.015], [0, 0.015]], 10, M.coral);
      t.turn([[0, 0.012], [0.035, 0.015], [0.052, 0.08], [0.045, 0.08], [0, 0.066]], 10, M.white);
    });
  });
  t.put(-side * 1.8, 0.5, 1.85, () => {
    t.box(0, 0.46, 0, 0.22, 0.03, 0.22, 0.03, M.teal);
    t.box(0, 0.76, -0.21, 0.22, 0.17, 0.025, 0.02, M.teal);
    for (const x of [1, -1]) for (const z of [1, -1]) t.tube([[x * 0.19, 0.45, z * 0.19], [x * 0.22, 0, z * 0.22]], 0.018, 5, M.dark, { round: false });
  }, { yaw: 2.5 * side });
  t.put(-side * 1.72, 0.5, -1.8, () => {
    for (const s of [1, -1]) t.put(0, 0.42, s * 0.05, () => t.panel(0.38, 0.19, ART_AT.cafe, M.picture), { yaw: s > 0 ? 0 : Math.PI, pitch: -0.14 });
    t.box(0, 0.42, 0, 0.4, 0.21, 0.02, 0.015, M.wood);
    for (const x of [1, -1]) t.box(x * 0.34, 0.22, 0, 0.025, 0.24, 0.05, 0.01, M.wood);
  }, { yaw: 0.5 * side });
}

/** Sunglasses for somebody very large. A metre wide here; whoever needs them scales them. */
export function sunglasses(t: Toy): void {
  t.shadeLow = 1;
  const lens = (s: number): [number, number][] => {
    const out: [number, number][] = [];
    // A rounded trapezium, wider at the top and towards the outside.
    const corners: [number, number, number][] = [[-0.185, 0.135, 0.05], [0.2, 0.15, 0.05], [0.165, -0.13, 0.11], [-0.135, -0.135, 0.11]];
    corners.forEach(([x, y, r], i) => {
      const before = corners[(i + 3) % 4], after = corners[(i + 1) % 4];
      const toward = (q: readonly number[]): [number, number] => {
        const l = Math.hypot(q[0] - x, q[1] - y);
        return [x + ((q[0] - x) / l) * r, y + ((q[1] - y) / l) * r];
      };
      const a = toward(before), b = toward(after);
      for (let k = 0; k <= 6; k++) {
        const f = k / 6;
        out.push([s * ((1 - f) ** 2 * a[0] + 2 * f * (1 - f) * x + f * f * b[0]), (1 - f) ** 2 * a[1] + 2 * f * (1 - f) * y + f * f * b[1]]);
      }
    });
    return out;
  };
  for (const s of [1, -1]) {
    t.put(s * 0.255, 0, 0, () => {
      t.slab(lens(s).map(([x, y]) => [x * 1.13, y * 1.16] as [number, number]), 0.05, 0.018, M.ink);
      t.put(0, 0, 0.022, () => t.slab(lens(s), 0.03, 0.01, M.lens));
      // Two glints, always from the upper left, whatever the sun has to say about that.
      for (const [x, w] of [[-0.05, 0.036], [0.035, 0.014]] as const) t.put(x, 0.012, 0.04, () => t.slab([[-0.06 - w, -0.085], [-0.06 + w, -0.085], [0.06 + w, 0.085], [0.06 - w, 0.085]], 0.004, 0, M.glint));
      // The arms go round the back of whoever wears them.
      t.tube([[s * 0.215, 0.1, 0], [s * 0.26, 0.1, -0.04], [s * 0.275, 0.1, -0.3], [s * 0.26, 0.05, -0.62]], 0.022, 8, M.ink);
    });
  }
  t.tube([[-0.09, 0.075, 0], [0, 0.1, 0.012], [0.09, 0.075, 0]], 0.03, 9, M.ink);
}
