/**
 * The Needle (DESIGN §9.4), dressed to be found from anywhere: its ledges drawn in lamps, strings of them down from its
 * spire, a light where the mast begins and a red one on the tip. And at the top, for whoever has climbed a hundred and
 * fifty metres, a few words, and something to look through for a coin.
 */
import { floorBase, fpAt, roofY } from '../../vendor/storey/storey.js';
import type { SpireSpec } from '../buildings/lot';
import { NEEDLE_WORDS } from '../signs/jokes';
import { lettersWidth, standLetters } from '../signs/letters';
import { FACE, KIND, tone, type Dresser, type V3 } from './builder';
import { PATTERN } from './facades';
import type { Site } from './site';

/** Lamplight, and by day a pale gold. */
const LAMP = 0xffdfa6;
const RED = 0xff4a33;
const GOLD = 0xb98f47;
const IRON = 0x33414a;
/** How far apart the lamps hang on a string, m, and how large they are: they are looked at from streets away. */
const SPACING = 1.7;
const GLOBE = 0.14;

/** The building's own metres. */
const own = (d: Dresser): Dresser => d.frame([0, 0, 0], [1, 0], [0, 1]).fold('none');

export function dressNeedle(s: Site, spec: SpireSpec): void {
  const { near, far, b } = s, N = b.floors.length;
  const { x, z, base, top, radius } = spec;
  // The plinth, the spire on it, and the mast on that (../buildings/landmarks.ts).
  const foot = base + 1.2, mast = top - 14;

  own(far).paint(LAMP, 0.62, KIND.bulb);
  for (let k = 1; k <= N; k++) {
    const p = fpAt(b, k - 1);
    if (k < N && Math.abs(across(p) - across(fpAt(b, k))) < 0.5) continue;
    // Along the outer edge of the parapet, where it draws the tower's steps against the sky.
    const y = (k < N ? floorBase(b, k) : roofY(b)) + 1.14, c = middle(p);
    const edge = p.map((q): V3 => {
      const l = Math.hypot(q.x - c[0], q.z - c[1]);
      return [q.x + ((q.x - c[0]) / l) * 0.36, y, q.z + ((q.z - c[1]) / l) * 0.36];
    });
    edge.forEach((q, i) => far.rod(q, edge[(i + 1) % edge.length], 0.085, 4));
  }

  // The spire: plates like scales close by, and a line of light up each of its edges.
  const corner = (i: number, y: number, proud = 0.05): V3 => {
    const r = radius + ((0.45 - radius) * (y - foot)) / (mast - foot) + proud, a = Math.PI / 4 + (i * Math.PI) / 2;
    return [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
  };
  for (let i = 0; i < 4; i++) far.rod(corner(i, foot, 0.08), corner(i, mast, 0.08), 0.06, 4);
  own(near).picture(PATTERN.shingle, 0xf0e3c8);
  const rows = 9;
  for (let j = 0; j < rows; j++) {
    const y0 = foot + ((mast - foot) * j) / rows, y1 = foot + ((mast - foot) * (j + 1)) / rows;
    for (let i = 0; i < 4; i++) near.quad(corner(i + 1, y0), corner(i, y0), corner(i, y1), corner(i + 1, y1));
  }
  far.paint(GOLD).drum(x, z, mast - 0.5, mast - 0.1, 0.5, 0.85, 12);
  far.paint(LAMP, 0.9, KIND.bulb).ball(x, mast + 0.55, z, 0.7, 0.7, 0.7, 10, 5);
  far.paint(RED, 1, KIND.bulb).ball(x, top - 0.1, z, 0.34, 0.34, 0.34, 8, 4);

  // Strings of lamps from half way up it to the roof's corners and the middles of its sides.
  const roof = fpAt(b, N - 1), hook = foot + (mast - foot) * 0.66, tie = roofY(b) + 1.2;
  for (let i = 0; i < roof.length; i++) {
    const p = roof[i], q = roof[(i + 1) % roof.length];
    for (const t of [0, 0.5]) string(near, far, [x, hook, z], [p.x + (q.x - p.x) * t, tie, p.z + (q.z - p.z) * t]);
  }

  for (let i = 0; i < 4; i++) far.light(x + [3.4, 0, -3.4, 0][i], roofY(b) + 2.6, z + [0, 3.4, 0, -3.4][i], LAMP, 0.55, 2.6);

  // What there is to say up here, a side of the plinth each.
  const side = (radius + 0.8) * Math.SQRT1_2;
  NEEDLE_WORDS.forEach((text, i) => {
    const out: [number, number] = [[0, 1], [1, 0], [0, -1], [-1, 0]][i % 4] as [number, number];
    near.frame([x, foot, z], [out[1], -out[0]], out).small();
    const size = Math.min(0.62, (2 * side - 0.5) / lettersWidth(text, 1)), half = (lettersWidth(text, 1) * size) / 2;
    near.paint(IRON).box(-half - 0.1, half + 0.1, 0, 0.07, side - 0.34, side - 0.1);
    standLetters(near, text, 0.09, side - 0.12, size, 0.16, 0xd2574c, 1);
  });

  // Two pairs of eyes on posts, looking out over opposite edges.
  for (const i of [0, 2]) {
    const p = roof[i % roof.length], q = roof[(i + 1) % roof.length], c = middle(roof);
    const l = Math.hypot(q.x - p.x, q.z - p.z), mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
    let out: [number, number] = [-(q.z - p.z) / l, (q.x - p.x) / l];
    if (out[0] * (mx - c[0]) + out[1] * (mz - c[1]) < 0) out = [-out[0], -out[1]];
    viewer(near.frame([mx - out[0] * 1.35, roofY(b), mz - out[1] * 1.35], [out[1], -out[0]], out).fold('floor').small());
  }
}

/** A line of lamps from p down to q, sagging: the wire is for near by, the lamps for the whole city. */
function string(near: Dresser, far: Dresser, p: Readonly<V3>, q: Readonly<V3>): void {
  const n = Math.max(3, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / SPACING)), sag = 1.1;
  const at = (i: number): V3 => {
    const t = i / n;
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - sag * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t];
  };
  own(near).small().paint(IRON);
  for (let i = 0; i < n; i++) near.rod(at(i), at(i + 1), 0.014, 3);
  own(far).paint(LAMP, 0.95, KIND.bulb);
  for (let i = 1; i < n; i++) {
    const [bx, by, bz] = at(i);
    far.bulb(bx, by - GLOBE, bz, GLOBE);
  }
}

/** Coin-operated, and it has seen you first. In the dresser's frame, looking along z. */
function viewer(d: Dresser): void {
  d.paint(IRON).drum(0, 0, 0, 0.09, 0.24, 0.2, 10);
  d.drum(0, 0, 0.09, 1.02, 0.08, 0.06, 8, false);
  const c = 0x4f8f8a;
  d.paint(c).ball(0, 1.24, -0.02, 0.27, 0.22, 0.2, 10, 5);
  d.paint(tone(c, 0.7)).box(-0.06, 0.06, 1.0, 1.1, 0.12, 0.2, FACE.back);
  for (const s of [-1, 1]) {
    d.paint(c).rod([s * 0.125, 1.28, 0.05], [s * 0.125, 1.28, 0.3], 0.105, 10, 0.12);
    d.paint(0xf4ecd8).rod([s * 0.125, 1.28, 0.28], [s * 0.125, 1.28, 0.305], 0.118, 10, 0.118, true);
    d.paint(0x1c2a3a).rod([s * 0.125, 1.28, 0.3], [s * 0.125, 1.28, 0.312], 0.07, 8, 0.07, true);
  }
}

type Corner = { x: number; z: number };
const middle = (p: readonly Corner[]): [number, number] => [p.reduce((a, q) => a + q.x, 0) / p.length, p.reduce((a, q) => a + q.z, 0) / p.length];
/** How far it is round an outline: what changes where a tower steps in. */
const across = (p: readonly Corner[]): number => p.reduce((a, q, i) => a + Math.hypot(p[(i + 1) % p.length].x - q.x, p[(i + 1) % p.length].z - q.z), 0);
