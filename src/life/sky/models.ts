/**
 * What flies over Handover: the blimp, the hot-air balloons, the pigeons and the gulls. Built in the
 * toy workshop like everything with wheels, in metres, x to the left, y up, z forward.
 *
 * The blimp is 54 m of polite whale with a lawn on its back. It is drawn at `BLIMP.scale` times its
 * model, because parts that turn keep their pivots within 16 units. A gnome on the lawn dangles a
 * carrot in front of it, which is how blimps are steered.
 */
import type { BufferGeometry } from 'three';
import { ART, GLOW, MOVE, Toy, rounded, stuff, type Rect, type Stuff } from '../kit/toy';
import { flamingo, gnome } from '../props/models';
import { S, eyes, wheel } from '../traffic/models/parts';
import { SKY_PICTURE } from './art';

const TAU = Math.PI * 2;

const M = {
  hull: stuff(0xf5ecd6, { gloss: 0.34, glow: GLOW.skin }),
  back: stuff(0x3aa39a, { gloss: 0.4, glow: GLOW.skin }),
  letters: stuff(0xf5ecd6, { gloss: 0.34, glow: GLOW.skin, art: ART.atlas }),
  fin: stuff(0xe0705c, { gloss: 0.45, glow: GLOW.skin }),
  finLetters: stuff(0xe0705c, { gloss: 0.45, glow: GLOW.skin, art: ART.atlas }),
  coral: stuff(0xe0705c, { gloss: 0.5 }),
  teal: stuff(0x2b8780, { gloss: 0.5 }),
  tealDark: stuff(0x1f5f5e, { gloss: 0.45 }),
  ink: stuff(0x1d2140, { gloss: 0.5 }),
  cream: stuff(0xf5ecd6, { gloss: 0.45 }),
  cheek: stuff(0xf2a7a4, { gloss: 0.3, glow: GLOW.skin }),
  glass: stuff(0x2a5660, { gloss: 0.78, glow: GLOW.window }),
  wood: stuff(0xb98254, { gloss: 0.25 }),
  woodPale: stuff(0xd9ab78, { gloss: 0.25 }),
  woodDark: stuff(0x8a5a3b, { gloss: 0.2 }),
  grass: stuff(0x7fae5a, { gloss: 0.06, art: ART.atlas }),
  grassPale: stuff(0x9cc46f, { gloss: 0.06, art: ART.atlas }),
  steel: stuff(0xaeb6ba, { gloss: 0.75 }),
  chrome: stuff(0xd7dadc, { gloss: 1 }),
  red: stuff(0xc8443f, { gloss: 0.5 }),
  carrot: stuff(0xe5763f, { gloss: 0.35 }),
  leaf: stuff(0x5f9f4e, { gloss: 0.2 }),
  picture: stuff(0xffffff, { gloss: 0.35, art: ART.atlas }),
  lampRed: stuff(0xc4212e, { gloss: 0.66, glow: GLOW.tail }),
  dark: stuff(0x34323b, { gloss: 0.3 }),
  // Birds.
  plume: stuff(0xffffff, { paint: 1, gloss: 0.18 }),
  plumeDark: stuff(0x9a9aa2, { paint: 1, gloss: 0.18 }),
  plumeLight: stuff(0xffffff, { paint: 0.45, gloss: 0.18 }),
  bar: stuff(0x37363f, { gloss: 0.2 }),
  collarTeal: stuff(0x3f9c86, { gloss: 0.72 }),
  collarPlum: stuff(0x84609c, { gloss: 0.72 }),
  foot: stuff(0xdd6f62, { gloss: 0.4 }),
  beak: stuff(0x4a4650, { gloss: 0.5 }),
  cere: stuff(0xf7f2ea, { gloss: 0.3 }),
  white: stuff(0xfbf8f1, { gloss: 0.3 }),
  black: stuff(0x1d1b22, { gloss: 0.6 }),
  wingGrey: stuff(0xa9b7c2, { gloss: 0.25 }),
} as const;

// ---------------------------------------------------------------------------------------------
// The blimp

/** Half its length forward and back of the middle, its girth, and its fixtures (m). */
export const BLIMP = {
  scale: 4,
  nose: 24,
  tail: 30,
  girth: 8.2,
  /** The lawn: half its width and length, and how high it lies. */
  deck: { half: 3.2, length: 14, top: 8.5 },
  /** The ring at the end of the cord, under the middle. */
  ring: -9.45,
  gondola: { z: 7.6, half: 1.75, length: 4.9, top: -7, floor: -11.2 },
  /** The text display on each flank: from and to along the blimp, how far round from the top, columns and rows of bulbs. */
  sign: { from: -15.3, to: 16, top: 1.5, rise: 6.12, columns: 46, rows: 9 },
} as const;

/** The hull's radius `z` metres ahead of its middle. */
export function girth(z: number): number {
  const u = z >= 0 ? z / BLIMP.nose : -z / BLIMP.tail;
  if (u >= 1) return 0;
  return BLIMP.girth * (z >= 0 ? (1 - u ** 2.5) ** 0.46 : (1 - u ** 1.9) ** 0.86);
}

const slope = (z: number): number => {
  const e = Math.min(0.05, (z >= 0 ? BLIMP.nose - z : BLIMP.tail + z) * 0.4);
  return (girth(z + e) - girth(z - e)) / (2 * e);
};

/** A point `off` metres over the hull: `z` along it, `a` round it from the top, positive to the left. */
export function skin(z: number, a: number, off: number, out: { [i: number]: number }): void {
  const d = slope(z);
  const k = off / Math.hypot(1, d);
  const r = girth(z) + k;
  out[0] = Math.sin(a) * r;
  out[1] = Math.cos(a) * r;
  out[2] = z - k * d;
}

/** Runs `fn` with z out of the hull at a place on it, and y towards its top. */
function onSkin(t: Toy, z: number, a: number, off: number, fn: () => void): void {
  const p = [0, 0, 0];
  skin(z, a, off, p);
  const d = slope(z), l = Math.hypot(1, d);
  const nx = Math.sin(a) / l, ny = Math.cos(a) / l, nz = -d / l;
  t.put(p[0], p[1], p[2], fn, { yaw: Math.atan2(nx, nz), pitch: -Math.asin(ny) });
}

/** A piece of cloth on the hull from z0 to z1 and from angle a0 to a1; `uv` says where its picture runs. */
function patch(t: Toy, z0: number, z1: number, a0: number, a1: number, nz: number, na: number, off: number, s: Stuff, uv?: (z: number, a: number, out: Float64Array) => void): void {
  t.grid(nz + 1, na + 1, (i, j, out) => {
    const fz = i / nz, fa = j / na;
    skin(z0 + (z1 - z0) * fz, a0 + (a1 - a0) * fa, off, out);
    uv?.(fz, fa, out);
  }, s, { out: [Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2), 0] });
}

/** Corners rounded off, `r` along each edge. */
function soft(points: readonly (readonly [number, number])[], r: number, n: number): [number, number][] {
  if (n < 1) return points.map(([x, y]) => [x, y]);
  const out: [number, number][] = [];
  const k = points.length;
  points.forEach(([x, y], i) => {
    const [ax, ay] = points[(i + k - 1) % k], [bx, by] = points[(i + 1) % k];
    const la = Math.hypot(ax - x, ay - y), lb = Math.hypot(bx - x, by - y);
    const ra = Math.min(r, la * 0.45) / la, rb = Math.min(r, lb * 0.45) / lb;
    for (let j = 0; j <= n; j++) {
      const f = j / n, g = 1 - f;
      out.push([
        x + (ax - x) * ra * g * g + (bx - x) * rb * f * f,
        y + (ay - y) * ra * g * g + (by - y) * rb * f * f,
      ]);
    }
  });
  return out;
}

const FIN: readonly (readonly [number, number])[] = [[16.6, 4.2], [20.4, 10.6], [23, 12.9], [28.9, 12.9], [27.8, 4.6], [26.8, 1.6], [21.5, 2.6]];

function blimpHull(t: Toy): void {
  const fine = t.detail === 0 ? 1 : t.detail === 1 ? 0.7 : 0.5;
  const upper = Math.round(16 * fine), lower = Math.round(34 * fine), rows = Math.round(44 * fine);
  // How far round its back the teal comes: a cap over most of it, a line down to the nose, all of the tail.
  const cap = (z: number): number => {
    const ahead = Math.min(1, Math.max(0, (z - 1) / 18.5)), behind = Math.min(1, Math.max(0, (-15 - z) / 8));
    const e = (f: number): number => f * f * (3 - 2 * f);
    return 1.12 + (0.06 - 1.12) * e(ahead) + (3.0 - 1.12) * e(behind);
  };
  t.grid(
    upper + lower,
    rows + 1,
    (i, j, out) => {
      const z = -BLIMP.tail + ((BLIMP.nose + BLIMP.tail) * (1 - Math.cos((Math.PI * j) / rows))) / 2;
      const c = cap(z);
      const a = i <= upper ? -c + (2 * c * i) / upper : c + ((TAU - 2 * c) * (i - upper)) / lower;
      const r = girth(z);
      out[0] = Math.sin(a) * r;
      out[1] = Math.cos(a) * r;
      out[2] = z;
    },
    (i) => (i < upper ? M.back : M.hull),
    { ring: true },
  );
}

function strapsAndWords(t: Toy): void {
  const near = t.detail === 0;
  // The straps the cabin hangs in.
  for (const z of [4.4, 10.8]) patch(t, z - 0.3, z + 0.3, 0.62, TAU - 0.62, 1, near ? 40 : 20, 0.06, M.fin);
  // What it says underneath, for those who only ever see it from there. Letters stand on their right-hand side of the hull.
  const words = (from: number, to: number, half: number, picture: Rect): void =>
    patch(t, from, to, Math.PI - half, Math.PI + half, near ? 12 : 6, near ? 8 : 4, 0.05, M.letters, (fz, fa, out) => {
      out[3] = picture[0] + (picture[2] - picture[0]) * fz;
      out[4] = picture[1] + (picture[3] - picture[1]) * fa;
    });
  words(-3.6, -15.2, 0.2, SKY_PICTURE.bottom);
  words(18.6, 12.9, 0.185, SKY_PICTURE.front);
}

function face(t: Toy): void {
  const near = t.detail === 0, some = t.detail < 2;
  // The face: eyes that have seen the whole town, twenty times an hour.
  const at = [0, 0, 0];
  skin(18.9, 1.3, -0.1, at);
  t.both(() => t.ball(at[0] - 0.75, at[1] - 0.12, at[2] - 0.62, 2.35, 2.3, 2.35, M.hull, { segments: near ? 18 : 14, rings: near ? 11 : 7 }));
  // They are on the carrot.
  eyes(t, { x: at[0] + 0.62, y: at[1] - 0.02, z: at[2] + 0.72, r: 1.62, out: 0.86, tilt: 0.1, rim: M.back, lid: M.back, big: { pupil: 0.56, out: -0.52, down: 0.06 } });
  t.both(() => onSkin(t, 15.6, 1.86, 0.02, () => t.turn([[1.1, 0], [1.03, 0.07], [0, 0.12]], t.seg(18, 10), M.cheek, { axis: 'z' })));
  const smile: [number, number, number][] = [];
  const bends = near ? 22 : some ? 14 : 8;
  for (let i = 0; i <= bends; i++) {
    const f = (i / bends) * 2 - 1;
    skin(20.7 - 2.9 * f * f, Math.PI + f * 1.22, 0.05, at);
    smile.push([at[0], at[1], at[2]]);
  }
  t.tube(smile, 0.2, near ? 6 : 4, M.ink, { round: true });
  // It turns up at the ends, a little.
  t.both(() => onSkin(t, 17.7, Math.PI - 1.24, 0.03, () => t.turn([[0.34, 0], [0.3, 0.12], [0, 0.18]], t.seg(10, 6), M.ink, { axis: 'z' })));
  t.ball(0, 0, 24.05, 0.95, 0.95, 0.85, M.fin, { segments: 14, rings: 8 });
}

function finsAndEngines(t: Toy): void {
  const near = t.detail === 0, some = t.detail < 2;
  // Fins, the upper one with a promise on it.
  const round = near ? 4 : some ? 2 : 0;
  for (let k = 0; k < 4; k++) {
    const size = k === 0 ? 1 : k === 2 ? 0.86 : 0.96;
    t.put(0, 0, 0, () => {
      t.put(0, 0, 0, () => {
        t.slab(soft(FIN.map(([x, y]) => [x, y * size]), 1.7, round), 1, 0.36, M.fin);
        if (k !== 0) return;
        for (const s of [0, 1]) t.put(24.55, 9.1, s ? -0.52 : 0.52, () => t.panel(2.95, 2.85, SKY_PICTURE.back, M.finLetters), { yaw: s * Math.PI });
      }, { yaw: Math.PI / 2 });
      if (some) t.ball(0, 12.9 * size + 0.12, -26, 0.3, 0.26, 0.45, M.lampRed, { segments: 8, rings: 5 });
    }, { roll: (k * Math.PI) / 2 });
  }

  // Two small engines doing their best.
  t.both(() => {
    const a = 2.24, z = -17;
    const d = girth(z) + 1.75;
    const x = Math.sin(a) * d, y = Math.cos(a) * d;
    t.tube([[x * 0.55, y * 0.55, z + 0.3], [x, y, z]], 0.34, near ? 8 : 5, M.tealDark, { round: false });
    t.put(x, y, z, () => {
      t.turn([[0, 2.0], [0.5, 1.92], [0.86, 1.5], [0.98, 0.7], [0.94, -0.8], [0.66, -1.9], [0.5, -2.05], [0, -2.05]], t.seg(16, 8), (l) => (l < 2 ? M.coral : l === 3 ? M.cream : M.teal), { axis: 'z' });
      t.moving(MOVE.spin, 0, 0, -2.3, () => {
        t.ball(0, 0, -2.3, 0.4, 0.4, 0.55, M.coral, { segments: 10, rings: 6 });
        for (let b = 0; b < 3; b++) {
          t.put(0, 0, -2.3, () => {
            t.put(0, 1.2, 0, () => t.box(0, 0, 0, 0.42, 1.05, 0.08, 0.06, M.cream, { n: near ? 1 : 0 }), { yaw: 0.5 });
          }, { roll: (b * TAU) / 3 });
        }
      });
    });
  });
}

function gondola(t: Toy): void {
  const near = t.detail === 0, some = t.detail < 2;
  const g = BLIMP.gondola;
  const w = g.half;
  t.loft(
    'z',
    rounded([{ at: g.z - g.length, a: w, b0: g.floor, b1: g.top, r: 0.75, r0: 0.7, bowB: 0 }, { at: g.z + g.length, a: w, b0: g.floor, b1: g.top, r: 0.75, r0: 0.7 }], 1.3, near ? 5 : some ? 3 : 1),
    { round: near ? 4 : 2, right: [0.5], left: [0.5] },
    // Cream above, teal below: the seam runs round at half height.
    (side, pane) => (side === 0 ? (pane === 0 || pane === 1 ? M.cream : M.teal) : side === 1 ? M.cream : side === 3 ? M.tealDark : (side === 2) === (pane === 0) ? M.cream : M.teal),
  );
  if (!some) return;
  t.both(() => {
    for (let i = 0; i < 4; i++) {
      if (i === 1) continue;
      const z = g.z + 3.0 - i * 2.05;
      t.put(w, g.floor + 2.45, z, () => {
        t.turn([[0.74, -0.05], [0.74, 0.05], [0.6, 0.09], [0.56, 0.06]], t.seg(16, 8), M.coral, { axis: 'z' });
        t.turn([[0.57, 0.05], [0, 0.07]], t.seg(16, 8), M.glass, { axis: 'z' });
      }, { yaw: Math.PI / 2 });
    }
    // The door, which opens on to rather a lot of air, and a step in case.
    const z = g.z + 0.95;
    t.box(w, g.floor + 1.75, z, 0.07, 1.25, 0.66, 0.06, M.coral, { n: 1 });
    t.box(w + 0.03, g.floor + 2.3, z, 0.07, 0.42, 0.4, 0.05, M.glass, { n: 1 });
    if (near) t.ball(w + 0.12, g.floor + 1.55, z - 0.44, 0.08, 0.08, 0.08, M.chrome, { segments: 7, rings: 4 });
    t.box(w + 0.34, g.floor + 0.42, z, 0.36, 0.06, 0.62, 0.03, M.cream, { n: 0 });
    // Wheels. Nobody remembers whose idea they were.
    t.put(0, g.floor - 0.72, 0, () => wheel(t, w - 0.42, g.z + 3.1, 0.62, 0.4, false, S.hub));
  });
  // The windscreen looks at the carrot.
  t.put(0, g.floor + 2.5, g.z + g.length - 0.06, () => {
    t.box(0, 0, 0, 1.28, 0.7, 0.1, 0.08, M.coral, { n: near ? 1 : 0 });
    t.both(() => t.box(0.61, 0, 0.05, 0.56, 0.56, 0.1, 0.06, M.glass, { n: near ? 1 : 0 }));
  });
  // The cord, its ring, and the notice.
  t.moving(MOVE.dangle, 0, -8.1, 0, () => {
    t.tube([[0, -8.1, 0], [0, -8.95, 0]], 0.07, 5, M.cream);
    const n = near ? 16 : 8;
    for (let k = 0; k < 4; k++) {
      const arc: [number, number, number][] = [];
      for (let i = 0; i <= n / 4; i++) {
        const a = ((k + i / (n / 4)) * TAU) / 4 + Math.PI / 4;
        arc.push([Math.cos(a) * 0.52, BLIMP.ring + Math.sin(a) * 0.52, 0]);
      }
      t.tube(arc, 0.15, near ? 8 : 5, k % 2 ? M.red : M.cream, { round: false });
    }
  });
  if (!near) return;
  t.put(0, -9.25, -2.0, () => {
    t.box(0, 0, 0, 1.36, 0.56, 0.05, 0.04, M.cream, { n: 1 });
    for (const s of [0, 1]) t.put(0, 0, s ? -0.056 : 0.056, () => t.panel(1.32, 0.53, SKY_PICTURE.cord, M.picture), { yaw: s * Math.PI });
    t.both(() => t.tube([[1.0, 0.5, 0], [1.0, 1.2, 0]], 0.035, 4, M.steel));
  }, { yaw: Math.PI / 2 });
}

/** The lawn on its back, those who live there, and the steering. */
function lawn(t: Toy): void {
  const near = t.detail === 0, some = t.detail < 2;
  const { half, length, top } = BLIMP.deck;
  t.box(0, top - 1.28, 0, half + 0.22, 1.24, length + 0.22, 0.2, M.wood, { n: near ? 2 : 1 });
  if (near) {
    // A window box, only larger: battens round it.
    for (let i = -5; i <= 5; i++) t.both(() => t.box(half + 0.24, top - 0.85, i * 2.62, 0.05, 0.72, 0.16, 0.03, M.woodPale, { n: 0 }));
    for (const s of [1, -1]) for (let i = -1; i <= 1; i++) t.box(i * 2, top - 0.85, s * (length + 0.24), 0.16, 0.72, 0.05, 0.03, M.woodPale, { n: 0 });
  }
  const stripes = 8;
  const pic = SKY_PICTURE.lawn;
  t.grid(
    stripes + 3,
    11,
    (i, j, out) => {
      const rim = i === 0 || i === stripes + 2 || j === 0 || j === 10;
      const x = Math.max(-1, Math.min(1, ((i - 1) / stripes) * 2 - 1)), z = Math.max(-1, Math.min(1, ((j - 1) / 8) * 2 - 1));
      out[0] = x * (half + (i === 0 || i === stripes + 2 ? 0.06 : 0));
      out[1] = top - (rim ? 0.14 : 0);
      out[2] = z * (length + (j === 0 || j === 10 ? 0.06 : 0));
      // Seen from above with the nose up the page, its left is on the left.
      out[3] = pic[0] + ((pic[2] - pic[0]) * (1 - x)) / 2;
      out[4] = pic[1] + ((pic[3] - pic[1]) * (1 - z)) / 2;
    },
    (i) => ((Math.min(stripes, Math.max(1, i)) - 1) % 2 ? M.grassPale : M.grass),
    { out: [0, 1, 0] },
  );
  // Whoever is in charge.
  t.put(0, top, length - 0.95, () => gnome(t, false), { scale: 3.5 });
  const rod: [number, number, number][] = [[0, 9.05, 12.9], [0, 9.5, 14.0], [0, 11.2, 18], [0, 12.5, 22.5], [0, 13.1, 27], [0, 12.95, 30]];
  t.tube(rod, [0.17, 0.16, 0.14, 0.12, 0.09, 0.06], near ? 7 : 4, M.woodPale);
  t.moving(MOVE.dangle, 0, 12.95, 30, () => {
    t.tube([[0, 12.95, 30], [0, 3.1, 30]], 0.05, 4, M.cream);
    t.put(0, 0, 30, () => t.turn([[0, 2.95], [0.42, 2.85], [0.66, 2.35], [0.62, 1.7], [0.44, 0.7], [0.2, -0.35], [0, -0.75]], t.seg(14, 7), M.carrot));
    t.put(0, 2.9, 30, () => {
      for (let k = 0; k < (near ? 5 : 3); k++) t.put(0, 0, 0, () => t.tube([[0, 0, 0], [0.18, 0.55, 0], [0.5, 1.0, 0]], [0.13, 0.17, 0.03], near ? 6 : 4, M.leaf), { yaw: k * 1.257 + 0.3 });
    });
  });
  if (!some) return;
  // Two flamingos and a flag, along the edges, out of everybody's way.
  t.put(half - 0.42, top, -length + 1.1, () => flamingo(t), { scale: 2.1, yaw: 0.7 });
  t.put(-half + 0.45, top, -length + 2.3, () => flamingo(t), { scale: 2.1, yaw: -1.0 });
  t.put(-half + 0.3, top, -length + 0.4, () => {
    t.tube([[0, 0, 0], [0, 4.6, 0]], 0.07, near ? 7 : 4, M.cream, { round: true });
    t.ball(0, 4.68, 0, 0.14, 0.14, 0.14, M.coral, { segments: 8, rings: 5 });
    t.grid(near ? 7 : 4, 2, (i, j, out) => {
      const f = i / (near ? 6 : 3);
      out[0] = Math.sin(f * 5) * 0.14 * f;
      out[1] = 4.5 - j * (1.25 - f * 0.9) - f * 0.45;
      out[2] = -f * 2.2;
    }, M.coral, { out: [1, 0, 0] });
    t.grid(near ? 7 : 4, 2, (i, j, out) => {
      const f = i / (near ? 6 : 3);
      out[0] = Math.sin(f * 5) * 0.14 * f - 0.02;
      out[1] = 4.5 - j * (1.25 - f * 0.9) - f * 0.45;
      out[2] = -f * 2.2;
    }, M.coral, { out: [-1, 0, 0] });
  });
  t.put(0, top + 0.035, length - 3.1, () => t.panel(1.15, 0.57, SKY_PICTURE.mat, M.picture), { pitch: -Math.PI / 2, yaw: Math.PI });
}

/** The whole of it, a part at a time: there is a lot of blimp. */
export function* buildBlimp(detail: number): Generator<void, BufferGeometry> {
  const t = new Toy(detail);
  t.shadeLow = 1;
  t.shadeUnder = 0;
  t.move = MOVE.still;
  // By night there is a light on inside, over the cabin: the belly glows, nose and tail do so less.
  const k = BLIMP.scale;
  t.lamp = (_x, y, z) => Math.min(0.86, 0.75 * ((z * k - 5) / 27) ** 2 + 0.42 * Math.max(0, (y * k + 7) / 15));
  for (const part of [blimpHull, strapsAndWords, face, finsAndEngines, gondola, signBoard, lawn]) {
    t.put(0, 0, 0, () => part(t), { scale: 1 / BLIMP.scale });
    yield;
  }
  return t.finish();
}

export function blimpGeometry(detail: number): BufferGeometry {
  const steps = buildBlimp(detail);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** One sheet of the text display and its frame's inside edge, both flanks: metres, uv across and down the bulbs. */
export function signSurface(): { position: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint16Array } {
  const g = BLIMP.sign;
  const nz = 24, na = 6;
  const count = (nz + 1) * (na + 1) * 2;
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const index: number[] = [];
  const p = [0, 0, 0];
  let k = 0;
  for (const side of [1, -1]) {
    const base = k;
    for (let j = 0; j <= na; j++) {
      for (let i = 0; i <= nz; i++) {
        // Read from outside, the left flank runs from the front to the back, the right one the other way.
        const z = side > 0 ? g.to + ((g.from - g.to) * i) / nz : g.from + ((g.to - g.from) * i) / nz;
        const a = signAngle(z, j / na) * side;
        skin(z, a, 0.3, p);
        position.set(p, k * 3);
        const d = slope(z), l = Math.hypot(1, d);
        normal.set([Math.sin(a) / l, Math.cos(a) / l, -d / l], k * 3);
        uv.set([i / nz, j / na], k * 2);
        k++;
      }
    }
    for (let j = 0; j < na; j++) {
      for (let i = 0; i < nz; i++) {
        const q = base + j * (nz + 1) + i;
        index.push(q, q + nz + 1, q + 1, q + 1, q + nz + 1, q + nz + 2);
      }
    }
  }
  return { position, normal, uv, index: new Uint16Array(index) };
}

/** How far round the hull the display's row `f` (0 its top edge, 1 its bottom one) lies at `z`: as tall at its ends as in its middle. */
function signAngle(z: number, f: number): number {
  const g = BLIMP.sign;
  return g.top + (g.rise * f) / Math.max(4, girth(z));
}

/** The dark board the bulbs sit in, with a cream frame, as part of the blimp. */
function signBoard(t: Toy): void {
  const g = BLIMP.sign;
  const nz = t.detail === 0 ? 24 : 14;
  t.both(() => {
    t.grid(
      nz + 3,
      10,
      (i, j, out) => {
        const fi = Math.max(0, Math.min(1, (i - 1) / nz)), fj = [0, 0, 0.0, 0.25, 0.5, 0.75, 1, 1, 1, 1][j];
        const wide = i === 0 || i === nz + 2 ? 0.36 : 0;
        const z = g.to + (g.from - g.to) * fi + (i === 0 ? wide : -wide);
        const edge = j === 0 || j === 9 ? 0.36 : j === 1 || j === 8 ? 0.34 : 0;
        const a = signAngle(z, fj) + ((j < 5 ? -1 : 1) * edge) / Math.max(4, girth(z));
        skin(z, a, j === 0 || j === 9 || i === 0 || i === nz + 2 ? 0 : 0.24, out);
      },
      (i, j) => (j < 2 || j > 6 || i === 0 || i === nz + 1 ? M.coral : M.ink),
      { out: [1, -0.2, 0] },
    );
  });
}

// ---------------------------------------------------------------------------------------------
// The balloons

/** Where a balloon's parts are, over the ring under its basket (m). */
export const BALLOON = { height: 13.15, crown: 1.5, belly: 3.7, from: 5.9, to: 12.55, kinds: 4 } as const;

const OUTLINE: readonly (readonly [r: number, y: number])[] = [[1.0, 3.0], [1.62, 4.0], [2.55, 5.3], [3.5, 6.7], [4.2, 8.1], [4.55, 9.4], [4.5, 10.6], [4.0, 11.7], [3.05, 12.55], [1.9, 12.98], [0.9, 13.08], [0, 13.1]];

/** The envelope's radius at a height. */
function belly(y: number): number {
  for (let i = 1; i < OUTLINE.length; i++) {
    const [r1, y1] = OUTLINE[i], [r0, y0] = OUTLINE[i - 1];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

const silk = (hex: number, knit = false): Stuff => stuff(hex, { gloss: 0.3, glow: GLOW.skin, art: knit ? ART.atlas : ART.none });
const SILK: readonly { a: Stuff; b: Stuff; c: Stuff; band: Stuff }[] = [
  { a: silk(0xe0705c), b: silk(0xf5ecd6), c: silk(0x2f9c95), band: stuff(0xffffff, { gloss: 0.3, glow: GLOW.skin, art: ART.atlas }) },
  { a: silk(0x2f9c95), b: silk(0x86c5cf), c: silk(0xf5ecd6), band: stuff(0xffffff, { gloss: 0.3, glow: GLOW.skin, art: ART.atlas }) },
  { a: silk(0x7a5a92, true), b: silk(0xe793a6, true), c: silk(0xf5ecd6, true), band: stuff(0xffffff, { gloss: 0.1, glow: GLOW.skin, art: ART.atlas }) },
  { a: silk(0x7fa6cf), b: silk(0xf5ecd6), c: silk(0x35577d), band: stuff(0xffffff, { gloss: 0.3, glow: GLOW.skin, art: ART.atlas }) },
];

function balloon(t: Toy, kind: number): void {
  const near = t.detail === 0, some = t.detail < 2;
  const s = SILK[kind];
  const gores = 16;
  const per = near ? 3 : some ? 2 : 1;
  const levels = near ? OUTLINE : some ? [0, 1, 2, 3, 5, 7, 8, 9, 11].map((i) => OUTLINE[i]) : [0, 2, 4, 6, 8, 11].map((i) => OUTLINE[i]);
  const n = gores * per;
  const wool = kind === 2;
  const tile = SKY_PICTURE.knit;
  const last = levels.length - 1;
  t.grid(
    n,
    levels.length,
    (i, j, out) => {
      const a = (i / n) * TAU;
      const [r, y] = levels[j];
      // Cloth swells between its seams.
      const swell = per > 1 && !wool ? 0.965 + 0.05 * Math.abs(Math.sin((a * gores) / 2)) : 1;
      out[0] = Math.cos(a) * r * swell;
      out[1] = y;
      out[2] = Math.sin(a) * r * swell;
      // Knitting repeats by turning back on itself: nobody has ever caught a stitch at it.
      out[3] = i % 2 ? tile[2] : tile[0];
      out[4] = j % 2 ? tile[1] : tile[3];
    },
    (i, j) => {
      const gore = Math.floor(i / per);
      if (kind === 0) return gore % 2 ? s.b : s.a;
      if (kind === 1) return (gore + (j < last / 2 ? j : last - j)) % 4 < 2 ? s.a : s.b;
      if (kind === 2) return j % 3 === 0 ? s.c : j % 3 === 1 ? s.a : s.b;
      return Math.floor(gore / 2) % 2 ? s.b : s.a;
    },
    { ring: true, phase: (j) => (levels[j][1] - 3) / 10.1 },
  );
  // The lid on top, flat enough to stand on, and what is written round the middle.
  t.phase = 1;
  t.turn([[2.05, 12.86], [2.0, 13.08], [1.85, 13.14], [0, 13.15]], n > 16 ? 24 : 12, s.c);
  const band = SKY_PICTURE.bands[kind];
  const cells = near ? 32 : some ? 24 : 16;
  const [low, high] = [8.05, 10.75];
  t.grid(cells + 1, near ? 5 : 3, (i, j, out) => {
    const a = (i / cells) * TAU;
    const f = j / (near ? 4 : 2);
    const y = low + (high - low) * f;
    const r = belly(y) * 1.02 + 0.03;
    out[0] = Math.cos(a) * r;
    out[1] = y;
    out[2] = Math.sin(a) * r;
    out[3] = band[2] + (band[0] - band[2]) * (i / cells);
    out[4] = band[3] + (band[1] - band[3]) * f;
  }, s.band, { phase: () => 0.6 });
  if (kind === 1 && some) {
    // It has had one accident. It does not like to talk about it.
    for (const roll of [0.6, -0.75]) {
      t.grid(5, 3, (i, j, out) => {
        const u = (i / 4) * 2 - 1, v = j - 1;
        const a = 0.75 + (u * 1.5 * Math.cos(roll) - v * 0.55 * Math.sin(roll)) / 4;
        const y = 6.55 + u * 1.5 * Math.sin(roll) + v * 0.55 * Math.cos(roll);
        const r = belly(y) * 1.025 + (roll > 0 ? 0.03 : 0.07);
        const q = SKY_PICTURE.plaster;
        out[0] = Math.cos(a) * r;
        out[1] = y;
        out[2] = Math.sin(a) * r;
        out[3] = q[0] + ((q[2] - q[0]) * (1 - u)) / 2;
        out[4] = q[1] + ((q[3] - q[1]) * (1 - v)) / 2;
      }, s.band, { phase: () => 0.35 });
    }
  }
  if (wool) {
    // A bobble hat: a turned-up brim, and the bobble, which has flopped to one side.
    t.phase = 0.1;
    t.turn([[1.5, 3.55], [2.0, 3.35], [2.62, 4.45], [2.75, 5.35], [2.4, 5.5]], n, (_l, i) => (i % 2 ? s.c : s.b));
    t.phase = 1;
    for (let k = 0; k < (near ? 16 : some ? 9 : 1); k++) {
      const a = k * 2.4, h = 1 - (2 * (k + 0.5)) / (near ? 16 : some ? 9 : 1);
      const c = Math.sqrt(Math.max(0, 1 - h * h));
      const q = some ? 0.62 : 1.2;
      t.ball(-2.5 + (some ? Math.cos(a) * c * 0.72 : 0), 12.75 + (some ? h * 0.72 : 0), 0.4 + (some ? Math.sin(a) * c * 0.72 : 0), q, q, q, k % 3 ? s.c : s.b, { segments: near ? 8 : 6, rings: near ? 5 : 4 });
    }
  }
  t.phase = 0;
  basket(t, kind);
}

function basket(t: Toy, kind: number): void {
  const near = t.detail === 0, some = t.detail < 2;
  const b = 0.92;
  if (!some) {
    t.box(0, 0.68, 0, b, 0.66, b, 0, M.wood);
    t.tube([[0, 1.3, 0], [0, 3.05, 0]], 0.5, 4, M.woodDark, { round: false });
    return;
  }
  // Wicker, over and under. The ring goes round a square with its corners off.
  const cells = near ? 28 : 16, courses = near ? 7 : 4;
  t.box(0, 0.05, 0, b * 0.86, 0.05, b * 0.86, 0.03, M.woodDark, { n: 0 });
  t.grid(cells, courses + 1, (i, j, out) => {
    const a = ((i + 0.5) / cells) * TAU;
    const c = Math.cos(a), d = Math.sin(a);
    const f = j / courses;
    const w = (b * (0.87 + 0.13 * f + 0.06 * Math.sin(f * Math.PI))) / (Math.abs(c) ** 7 + Math.abs(d) ** 7) ** (1 / 7);
    out[0] = c * w;
    out[1] = 0.04 + 1.26 * f;
    out[2] = d * w;
  }, (i, j) => ((i + j) % 2 ? M.woodPale : M.wood), { ring: true });
  t.box(0, 1.335, 0, b + 0.05, 0.075, b + 0.05, 0.07, M.woodDark, { n: near ? 2 : 1 });
  // Ropes from its corners to the mouth, a frame, a burner.
  for (const x of [1, -1]) for (const z of [1, -1]) t.tube([[x * 0.84, 1.36, z * 0.84], [x * 0.7, 3.1, z * 0.7]], 0.035, near ? 5 : 3, M.cream, { round: false });
  t.box(0, 2.22, 0, 0.86, 0.05, 0.07, 0.02, M.steel, { n: 0 });
  t.turn([[0, 1.95], [0.2, 1.97], [0.22, 2.3], [0.3, 2.36], [0.27, 2.44], [0, 2.44]], t.seg(12, 6), (l) => (l < 2 ? M.coral : M.chrome));
  if (!near) return;
  // Sand, for getting rid of.
  for (const [x, z] of [[1, 0.35], [-1, -0.3], [0.3, 1], [-0.35, -1]]) {
    const wide = Math.abs(x) === 1;
    t.ball(x * (b + (wide ? 0.13 : 0)), 0.72, z * (b + (wide ? 0 : 0.13)), 0.17, 0.25, 0.17, M.cream, { segments: 8, rings: 6 });
    t.ball(x * (b + (wide ? 0.13 : 0)), 0.98, z * (b + (wide ? 0 : 0.13)), 0.07, 0.07, 0.07, M.red, { segments: 6, rings: 4 });
  }
  // Passengers' things.
  if (kind === 0) {
    // Lunch.
    t.put(0.35, 1.3, 0.3, () => t.tube([[0, 0, 0], [0.1, 0.55, 0.04], [0.22, 1.0, 0.1]], [0.12, 0.13, 0.07], 7, stuff(0xd49a5c, { gloss: 0.2 }), { round: true }));
    t.put(-0.3, 1.42, 0.2, () => t.ball(0, 0, 0, 0.3, 0.17, 0.24, M.red, { segments: 9, rings: 6 }));
  } else if (kind === 1) {
    t.put(0.1, 1.05, 0.2, () => gnome(t, true), { scale: 1.7, yaw: 0.6 });
  } else if (kind === 2) {
    // What she had left over.
    t.ball(0.3, 1.5, 0.35, 0.3, 0.3, 0.3, SILK[2].a, { segments: 10, rings: 7 });
    t.ball(-0.32, 1.44, 0.2, 0.25, 0.25, 0.25, SILK[2].b, { segments: 10, rings: 7 });
    t.ball(0.0, 1.42, -0.35, 0.27, 0.27, 0.27, M.teal, { segments: 10, rings: 7 });
    t.both(() => t.tube([[0.05, 1.4, 0.3], [0.5, 2.05, 0.05]], 0.028, 5, M.woodPale, { round: true }));
  }
}

export function balloonGeometry(detail: number, kind: number): BufferGeometry {
  const t = new Toy(detail);
  t.shadeLow = 1;
  t.shadeUnder = 0.08;
  t.move = MOVE.still;
  if (kind === 3) t.put(0, BALLOON.height, 0, () => balloon(t, kind), { roll: Math.PI });
  else balloon(t, kind);
  return t.finish();
}

/** The flame, over the ring under the basket. */
export function flameGeometry(detail: number): BufferGeometry {
  const t = new Toy(detail);
  t.shadeLow = 1;
  t.shadeUnder = 0;
  t.move = MOVE.still;
  t.turn([[0.12, 2.44], [0.26, 2.7], [0.22, 3.1], [0.1, 3.7], [0, 4.1]], t.seg(9, 5), S.lens);
  return t.finish();
}

// ---------------------------------------------------------------------------------------------
// Birds

/** Two white circles with a dot in each. A pigeon has never blinked at anything. */
function stare(t: Toy, x: number, y: number, z: number, r: number): void {
  if (t.detail > 1) return;
  t.both(() => t.put(x, y, z, () => {
    t.ball(0, 0, 0, r, r, r * 0.7, M.white, { segments: t.detail === 0 ? 8 : 5, rings: t.detail === 0 ? 5 : 3 });
    if (t.detail === 0) t.ball(0, 0, r * 0.45, r * 0.5, r * 0.5, r * 0.42, M.black, { segments: 6, rings: 4 });
  }, { yaw: 1.05 }));
}

/** A wing held out to the left: `span` long, `chord` deep at the shoulder; the colours from the shoulder out. */
function wing(t: Toy, x: number, y: number, z: number, span: number, chord: number, colours: readonly Stuff[]): void {
  t.both(() => t.moving(MOVE.wing, x, y, z, () => {
    const n = colours.length;
    t.grid(
      4,
      n + 1,
      (i, j, out) => {
        const f = j / n;
        // Narrower and swept back towards the tip.
        const c = chord * (1 - 0.72 * f * f);
        const zc = z - 0.35 * span * f * f;
        const thick = 0.022 * (1 - 0.8 * f) + 0.004;
        out[0] = x + f * span;
        out[1] = y + (i === 1 ? thick : i === 3 ? -thick : 0) + 0.06 * Math.sin(f * 2.6) * span;
        out[2] = zc + (i === 0 ? c * 0.42 : i === 1 ? c * 0.05 : i === 2 ? -c * 0.58 : c * 0.05);
      },
      (_i, j) => colours[j],
      { ring: true, phase: (j) => j / n },
    );
    t.phase = 0;
  }));
}

/** A tail fanned out behind, from inside the body at z0 to z1; its end in another colour. */
function tail(t: Toy, y: number, z0: number, z1: number, half: number, s: Stuff, end: Stuff): void {
  t.grid(4, 4, (i, j, out) => {
    const f = [0, 0.4, 0.85, 1][j];
    const w = half * (0.55 + 0.45 * f);
    out[0] = i === 0 ? w : i === 2 ? -w : 0;
    out[1] = y + (i === 1 ? 0.02 : i === 3 ? -0.012 : 0) * (1.1 - f);
    out[2] = z0 + (z1 - z0) * f;
  }, (_i, j) => (j === 2 ? end : s), { ring: true });
}

function pigeon(t: Toy, flying: boolean): void {
  const near = t.detail === 0, some = t.detail < 2;
  const seg = near ? 10 : some ? 7 : 4;
  const tilt = flying ? -0.06 : -0.36;
  t.put(0, flying ? 0.2 : 0.185, 0, () => {
    t.ball(0, 0, 0, 0.105, 0.108, 0.175, (l) => (near && l < 2 ? M.plumeLight : M.plume), { segments: seg, rings: near ? 7 : some ? 5 : 3 });
    // Its tail, squared off.
    tail(t, 0.02, -0.1, -0.29, flying ? 0.085 : 0.05, M.plumeDark, M.bar);
    if (!flying) {
      t.both(() => t.put(0.082, 0.02, -0.03, () => {
        // Two dark bars across it, as on every pigeon anybody ever drew.
        const fold: [number, number][] = near
          ? [[0, 0.165], [0.045, 0.135], [0.074, 0.07], [0.078, 0], [0.074, -0.034], [0.07, -0.056], [0.066, -0.078], [0.06, -0.1], [0.05, -0.13], [0, -0.215]]
          : [[0, 0.16], [0.07, 0.07], [0.072, -0.04], [0.05, -0.12], [0, -0.21]];
        t.turn(fold, some ? 8 : 4, (l) => (near && (l === 4 || l === 6) ? M.bar : l >= (near ? 8 : 3) ? M.bar : M.plumeDark), { axis: 'z' });
      }, { scale: [0.46, 1, 1], roll: 0.06, yaw: 0.05 }));
    }
  }, { pitch: tilt });
  if (flying) wing(t, 0.07, 0.235, 0.04, 0.36, 0.2, some ? [M.plume, M.plumeDark, M.bar] : [M.plume, M.plumeDark]);
  // The neck and head turn about the shoulders: pecking.
  t.moving(MOVE.lid, 0, 0.24, 0.09, () => {
    const lift = flying ? -0.075 : 0;
    const out = flying ? 0.05 : 0;
    if (some) {
      t.tube([[0, 0.225, 0.085], [0, 0.29 + lift * 0.4, 0.13 + out * 0.5]], [0.082, 0.066], near ? 8 : 6, M.collarPlum, { round: false });
      t.tube([[0, 0.285 + lift * 0.4, 0.125 + out * 0.5], [0, 0.34 + lift, 0.14 + out]], [0.066, 0.056], near ? 8 : 6, M.collarTeal, { round: false });
    }
    t.ball(0, 0.375 + lift, 0.152 + out, 0.06, 0.06, 0.066, M.plumeDark, { segments: near ? 9 : some ? 6 : 4, rings: near ? 6 : some ? 4 : 3 });
    if (some) {
      t.put(0, 0.366 + lift, 0.215 + out, () => t.turn([[0.022, -0.012], [0.017, 0.02], [0, 0.062]], near ? 6 : 4, M.beak, { axis: 'z' }), { pitch: 0.22 });
      if (near) t.ball(0, 0.382 + lift, 0.222 + out, 0.017, 0.013, 0.015, M.cere, { segments: 6, rings: 4 });
      stare(t, 0.045, 0.39 + lift, 0.178 + out, 0.021);
    }
  });
  if (flying || !some) return;
  t.both(() => {
    t.tube([[0.042, 0.1, 0.02], [0.045, 0.02, 0.02]], 0.011, near ? 5 : 3, M.foot, { round: false });
    if (near) for (const a of [-0.5, 0, 0.5]) t.put(0.045, 0.008, 0.02, () => t.box(0, 0, 0.034, 0.008, 0.008, 0.034, 0, M.foot, { n: 0 }), { yaw: a });
  });
}

function gull(t: Toy): void {
  const near = t.detail === 0, some = t.detail < 2;
  t.put(0, 0, 0, () => {
    t.ball(0, 0, 0, 0.12, 0.115, 0.27, M.white, { segments: near ? 10 : some ? 7 : 4, rings: near ? 7 : some ? 5 : 3 });
    tail(t, 0.02, -0.16, -0.37, 0.1, M.white, M.white);
    t.ball(0, 0.055, 0.25, 0.082, 0.08, 0.09, M.white, { segments: near ? 9 : some ? 6 : 4, rings: near ? 6 : some ? 4 : 3 });
    if (some) t.put(0, 0.045, 0.335, () => t.turn([[0.03, -0.01], [0.024, 0.06], [0, 0.12]], near ? 6 : 4, M.carrot, { axis: 'z' }), { pitch: 0.18 });
    stare(t, 0.058, 0.082, 0.286, 0.022);
  });
  wing(t, 0.08, 0.04, 0.06, 0.78, 0.27, some ? [M.white, M.wingGrey, M.wingGrey, M.black] : [M.wingGrey, M.black]);
}

function feather(t: Toy): void {
  t.grid(3, t.detail === 0 ? 5 : 3, (i, j, out) => {
    const f = j / (t.detail === 0 ? 4 : 2);
    const w = 0.028 * Math.sin(0.25 + f * 2.7);
    out[0] = (i - 1) * w;
    out[1] = (i === 1 ? 0.004 : 0) + 0.03 * f * f;
    out[2] = (f - 0.5) * 0.2;
  }, M.plumeLight, { out: [0, 1, 0] });
}

export type BirdShape = 'pigeon' | 'pigeonFlying' | 'gull' | 'feather';

export function birdGeometry(shape: BirdShape, detail: number): BufferGeometry {
  const t = new Toy(detail);
  t.shadeTop = 0.24;
  t.shadeLow = shape === 'pigeon' ? 0.72 : 1;
  t.shadeUnder = shape === 'pigeon' ? 0.3 : 0.1;
  t.move = MOVE.still;
  if (shape === 'gull') gull(t);
  else if (shape === 'feather') feather(t);
  else pigeon(t, shape === 'pigeonFlying');
  return t.finish();
}
