/**
 * Nana's: a hedge, a gate, a path, and a cottage at the end of it with the lights on. She knits. By now
 * the gateposts have hats, the letterbox has a jumper and the chimney has a cosy; on the line hang
 * sleeves nobody she knows has the arms for. The origin is the gate, the road in front of it.
 */
import { type Stuff, type Toy } from '../../life/kit/toy';
import { ART_AT } from './art';
import { drop } from './models';
import { M, post, WOOLS } from './stuffs';

type P3 = [number, number, number];

/** The front wall, and the hinge of the door in it: it opens inwards. */
export const FRONT = -7.4;
export const HINGE: P3 = [0.56, 0.16, FRONT + 0.02];

/** A sleeve of knitting round something: stripes, a roll at either end. `r` may change along it. */
function knitted(t: Toy, r0: number, r1: number, y0: number, y1: number, wools: readonly Stuff[], n: number): void {
  const rows = wools.length;
  const p: [number, number][] = [[r0 * 0.9, y0 - 0.01], [r0 * 1.1, y0]];
  for (let i = 0; i < rows; i++) {
    const at = (f: number): [number, number] => [r0 + (r1 - r0) * f, y0 + (y1 - y0) * f];
    const a = at((i + 0.08) / rows), m = at((i + 0.5) / rows), b = at((i + 0.92) / rows);
    p.push(a, [m[0] * 1.035, m[1]], b);
  }
  p.push([r1 * 1.1, y1], [r1 * 0.9, y1 + 0.01]);
  t.turn(p, n, (j) => wools[Math.max(0, Math.min(rows - 1, Math.floor((j - 1) / 3)))]);
}

function pompom(t: Toy, x: number, y: number, z: number, r: number, s: Stuff): void {
  const n = t.detail === 0 ? 12 : 7;
  const m = t.detail === 0 ? 8 : 5;
  t.grid(
    n,
    m + 1,
    (i, j, o) => {
      const a = (i / n) * Math.PI * 2, b = (j / m - 0.5) * Math.PI;
      const q = r * (1 + 0.13 * Math.sin(i * 2.4 + j * 5.1));
      o[0] = x + Math.cos(a) * Math.cos(b) * q;
      o[1] = y + Math.sin(b) * q;
      o[2] = z + Math.sin(a) * Math.cos(b) * q;
    },
    s,
    { ring: true },
  );
}

/** A run of hedge from (x0, z0) to (x1, z1), clipped by somebody who had other things to do. */
function hedge(t: Toy, x0: number, z0: number, x1: number, z1: number, h: number, w: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const along = t.detail === 0 ? Math.max(6, Math.round(len / 0.34)) : Math.max(4, Math.round(len / 0.9));
  const round = t.detail === 0 ? 11 : 7;
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
  t.grid(
    round,
    along + 1,
    (i, j, o) => {
      const f = j / along;
      // Rounded off over the last third of a metre at either end.
      const q = Math.min(1, (Math.min(f, 1 - f) * len) / 0.36);
      const end = Math.sqrt(q * (2 - q));
      const a = (i / (round - 1)) * Math.PI;
      const s = f * len;
      const lump = 1 + 0.075 * Math.sin(s * 5.3 + i * 2.1) + 0.06 * Math.sin(s * 2.1 - i * 1.3);
      const c = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.55 * w * lump * end;
      const y = Math.abs(Math.sin(a)) ** 0.5 * h * (0.93 + 0.07 * lump) * end;
      const x = x0 + ux * s - uz * c, z = z0 + uz * s + ux * c;
      o[0] = x;
      o[1] = y - 0.05 + drop(x, z);
      o[2] = z;
    },
    (i, j) => ((i * 7 + j * 3) % 5 < 2 ? M.hedge : M.leaf),
    { out: [0, 1, 0] },
  );
}

function flower(t: Toy, x: number, z: number, h: number, s: Stuff): void {
  const y = drop(x, z);
  if (t.detail === 0) t.tube([[x, y, z], [x + 0.02, y + h * 0.6, z], [x, y + h, z]], 0.014, 4, M.leaf, { round: false });
  t.put(x, y + h, z, () => t.turn([[0, -0.03], [0.055, 0.01], [0.06, 0.06], [0.035, 0.1], [0, 0.075]], t.detail === 0 ? 7 : 4, s));
}

function window(t: Toy, x: number, y: number, z: number, hx: number, hy: number): void {
  t.put(x, y, z, () => {
    t.box(0, 0, -0.03, hx + 0.11, hy + 0.11, 0.07, 0.03, M.whitewash);
    t.put(0, 0, 0.045, () => t.panel(hx, hy, ART_AT.window, M.lit));
    t.box(0, 0, 0.05, 0.028, hy, 0.024, 0.01, M.whitewash);
    t.box(0, hy * 0.18, 0.05, hx, 0.028, 0.024, 0.01, M.whitewash);
    // Shutters, and a box of flowers.
    if (t.detail < 2) for (const s of [1, -1]) {
      t.put(s * (hx + 0.38), 0, 0.0, () => {
        t.box(0, 0, 0, 0.23, hy + 0.06, 0.035, 0.02, M.teal);
        if (t.detail === 0) for (let i = 0; i < 6; i++) t.put(0, (i - 2.5) * hy * 0.3, 0.036, () => t.box(0, 0, 0, 0.17, 0.05, 0.012, 0, M.teal, { n: 0 }), { pitch: 0.5 });
      });
    }
    t.box(0, -hy - 0.24, 0.16, hx + 0.08, 0.13, 0.16, 0.04, M.coral);
    if (t.detail < 2) for (let i = 0; i < 6; i++) {
      const fx = ((i + 0.5) / 6 - 0.5) * 2 * hx;
      t.ball(fx, -hy - 0.06, 0.17, 0.13, 0.1, 0.13, M.leafLight, { segments: 8, rings: 4 });
      t.ball(fx + 0.04, -hy + 0.05, 0.2, 0.06, 0.055, 0.06, [M.pink, M.mustard, M.cream][i % 3], { segments: 7, rings: 5 });
    }
  });
}

export function nanasHouse(t: Toy): void {
  // Grass, mown in stripes, following the ground; a bed for the house; the path.
  const gx = 8.7;
  const gz = 14.6;
  t.shadeLow = 1;
  t.grid(
    19,
    16,
    (i, j, o) => {
      const x = ((i / 18) * 2 - 1) * gx;
      const z = -0.25 - (j / 15) * gz;
      o[0] = x;
      o[1] = 0.035 + drop(x, z);
      o[2] = z;
    },
    (i) => (i % 2 ? M.grass : M.grassDark),
    { out: [0, 1, 0] },
  );
  t.shadeLow = 0.7;
  t.shadeTop = 0.5;
  const steps: [number, number, number][] = [[0.05, -0.75, 0.4], [-0.18, -1.5, 0.36], [-0.3, -2.25, 0.4], [-0.2, -3.0, 0.37], [0.05, -3.7, 0.4], [0.25, -4.45, 0.38], [0.22, -5.2, 0.4], [0.05, -5.95, 0.42]];
  for (const [i, [x, z, r]] of steps.entries()) {
    t.put(x, drop(x, z), z, () => t.turn([[r, 0], [r, 0.05], [r * 0.9, 0.075], [0, 0.08]], t.seg(13, 6), i % 2 ? M.stone : M.stoneDark), { yaw: i * 0.8, scale: [1.12, 1, 0.9] });
  }
  // The hedge, with room for a car's worth of gate; topiary to either side.
  t.shadeTop = 0.9;
  t.shadeLow = 0.6;
  hedge(t, 0.95, -0.42, 8.7, -0.42, 1.06, 0.3);
  hedge(t, -0.95, -0.42, -8.7, -0.42, 1.06, 0.3);
  hedge(t, 8.6, -0.3, 8.6, -14.2, 1.3, 0.32);
  hedge(t, -8.6, -0.3, -8.6, -14.2, 1.3, 0.32);
  hedge(t, -8.6, -14.4, 8.6, -14.4, 1.5, 0.34);
  // One bush is a hand. It is giving the thumbs up. It took eleven years.
  t.put(-7.6, 0.9, -0.42, () => {
    t.ball(0, 0.3, 0, 0.42, 0.42, 0.3, M.leaf, { segments: 14, rings: 9 });
    for (let i = 0; i < 4; i++) t.ball(0.28, 0.08 + i * 0.17, 0.12, 0.24, 0.1, 0.17, i % 2 ? M.leafLight : M.leaf, { segments: 10, rings: 6 });
    t.tube([[-0.02, 0.52, 0], [-0.06, 0.82, 0.02], [-0.14, 1.12, 0.02]], [0.16, 0.145, 0.13], t.seg(10, 6), M.leafLight);
  });
  t.put(7.6, 1.0, -0.42, () => t.ball(0, 0.32, 0, 0.45, 0.45, 0.4, M.leafLight, { segments: 14, rings: 9 }));

  // Gateposts in bobble hats; the gate stands open; a letterbox in a jumper.
  t.shadeLow = 0.72;
  for (const s of [1, -1]) {
    t.box(s * 0.82, 0.5, -0.42, 0.105, 0.72, 0.105, 0.03, M.whitewash);
    t.put(s * 0.82, 1.2, -0.42, () => {
      const w = s > 0 ? WOOLS : [...WOOLS].reverse();
      knitted(t, 0.17, 0.12, 0, 0.17, [w[0], w[1], w[0]], t.seg(14, 7));
      t.turn([[0.125, 0.17], [0.1, 0.27], [0.04, 0.33], [0, 0.34]], t.seg(14, 7), w[2]);
      pompom(t, 0, 0.4, 0, 0.085, w[1]);
    });
  }
  t.put(0.72, 0.1, -0.44, () => {
    for (let i = 0; i < 6; i++) t.box(-0.12 - i * 0.23, 0.42 + 0.1 * Math.sin((i / 5) * Math.PI), 0, 0.07, 0.42 + 0.08 * Math.sin((i / 5) * Math.PI), 0.022, 0.02, M.whitewash);
    for (const y of [0.24, 0.66]) t.box(-0.7, y, -0.035, 0.7, 0.045, 0.02, 0.01, M.whitewash);
    t.put(-0.7, 0.5, 0.03, () => t.panel(0.26, 0.098, ART_AT.nana, M.picture));
    t.put(-0.7, 0.5, -0.03, () => t.panel(0.26, 0.098, ART_AT.nana, M.picture), { yaw: Math.PI });
  }, { yaw: -1.35 });
  t.put(-1.55, 0, 0.12, () => {
    post(t, 0, 0, -0.2, 1.0, 0.05, M.woodDark);
    knitted(t, 0.075, 0.075, 0.28, 0.82, [WOOLS[0], WOOLS[1], WOOLS[3], WOOLS[1], WOOLS[2]], t.seg(10, 6));
    t.box(0, 1.12, 0, 0.15, 0.13, 0.23, 0.1, M.red, { n: 2 });
    t.box(-0.158, 1.2, -0.08, 0.012, 0.09, 0.02, 0.005, M.mustard);
    t.box(0, 1.15, 0.226, 0.09, 0.014, 0.012, 0, M.ink, { n: 0 });
  }, { yaw: 0.1 });
  t.put(1.75, 0, 0.1, () => {
    post(t, 0, 0, -0.2, 0.78, 0.035, M.whitewash);
    t.put(0, 0.9, 0.05, () => {
      t.box(0, 0, -0.02, 0.36, 0.19, 0.018, 0.015, M.whitewash);
      t.panel(0.34, 0.17, ART_AT.toot, M.picture);
    });
  }, { yaw: -0.12 });

  // Flowers along the path, tulips mostly, in the colours she had wool in.
  if (t.detail < 2) {
    for (let i = 0; i < 30; i++) {
      const f = i / 29;
      const z = -0.95 - f * 5.6;
      const side = i % 2 ? 1 : -1;
      flower(t, side * (0.86 + 0.16 * Math.sin(i * 3.7)) + 0.24 * Math.sin(f * 5.4) * -1, z, 0.28 + 0.1 * Math.sin(i * 2.3), WOOLS[(i * 5) % 6]);
    }
  }

  // ---- The house ----
  t.shadeTop = 1.3;
  t.shadeLow = 0.74;
  const wall = 2.75;
  const w = 4.5;
  const mid = FRONT - 2.6;
  const deep = 2.6;
  t.box(0, 0.05, mid, w + 0.1, 0.34, deep + 0.1, 0.08, M.stoneDark);
  t.box(0, wall / 2, mid, w, wall / 2, deep, 0.12, M.wall, { n: 2 });
  const ridge = 5.45;
  // Gables.
  for (const s of [1, -1]) {
    t.put(s * (w - 0.02), 0, mid, () => t.slab([[-deep, wall - 0.12], [deep, wall - 0.12], [0, ridge - 0.12]], 0.16, 0.02, M.wall), { yaw: Math.PI / 2 });
    if (t.detail < 2) t.put(s * (w + 0.09), wall + 0.95, mid, () => {
      t.turn([[0, 0.0], [0.3, 0.0]], t.seg(18, 8), M.lamp, { axis: 'x' });
      t.turn([[0.3, -0.03], [0.4, -0.02], [0.4, 0.04], [0.3, 0.05]], t.seg(18, 8), M.whitewash, { axis: 'x' });
    });
  }
  // The roof, tile over tile, sagging a little in the middle as good roofs do.
  t.shadeLow = 1;
  const nx = t.detail === 0 ? 37 : t.detail === 1 ? 19 : 7;
  const rows = t.detail === 0 ? 9 : t.detail === 1 ? 6 : 3;
  const out = deep + 0.55;
  for (const s of [1, -1]) {
    t.grid(
      nx,
      rows * 2 + 1,
      (i, j, o) => {
        const row = Math.floor(j / 2);
        const f = (row + (j % 2)) / rows;
        const x = ((i / (nx - 1)) * 2 - 1) * (w + 0.42);
        const sag = 0.16 * (1 - (x / w) ** 2);
        // Each row starts a tile's thickness above where the last one ended; its lower edge is scalloped.
        const lift = j % 2 ? 0.02 : 0.115;
        const edge = j % 2 === 0 ? 0.06 * Math.abs(Math.sin((i + (row % 2)) * (Math.PI / 2))) : 0;
        const d = out * (1 - f) + edge;
        o[0] = x;
        o[1] = wall - 0.42 + ((ridge - wall + 0.42) * (out - d)) / out + lift - sag * (0.4 + 0.6 * f);
        o[2] = mid + s * d;
      },
      (i, j) => (((i >> 1) * 5 + (j >> 1) * 3) % 4 === 0 ? M.tileDark : M.tile),
      { out: [0, 1, s * 0.6] },
    );
    t.box(0, wall - 0.36, mid + s * (out - 0.02), w + 0.42, 0.09, 0.05, 0.03, M.whitewash);
    // Bargeboards.
    for (const e of [1, -1]) t.tube([[e * (w + 0.4), wall - 0.34, mid + s * out], [e * (w + 0.4), ridge + 0.02, mid]], 0.075, t.seg(6, 4), M.whitewash);
  }
  const top: P3[] = [];
  for (let i = 0; i <= 8; i++) {
    const x = ((i / 8) * 2 - 1) * (w + 0.45);
    top.push([x, ridge + 0.09 - 0.16 * (1 - (x / w) ** 2), mid]);
  }
  t.tube(top, 0.14, t.seg(9, 5), M.tileDark);
  // The chimney. It gets cold up there.
  t.put(2.6, 0, mid - 0.55, () => {
    t.box(0, 5.4, 0, 0.42, 1.0, 0.36, 0.05, M.brick);
    t.put(0, 5.72, 0, () => knitted(t, 0.6, 0.62, 0, 0.62, [WOOLS[4], WOOLS[1], WOOLS[2], WOOLS[1], WOOLS[3]], t.seg(18, 8)), { scale: [1, 1, 0.92] });
    t.box(0, 6.42, 0, 0.5, 0.07, 0.44, 0.04, M.stone);
    for (const s of [1, -1]) t.put(s * 0.21, 0, 0, () => t.turn([[0.12, 6.45], [0.14, 6.8], [0.17, 6.84], [0.11, 6.86], [0.1, 6.6]], t.seg(10, 6), M.tile));
  }, { roll: -0.045 });
  // A dormer with its own small roof.
  t.shadeLow = 0.85;
  t.put(-2.1, 3.75, FRONT - 0.55, () => {
    t.box(0, 0, -0.5, 0.72, 0.62, 0.9, 0.05, M.wall);
    window(t, 0, 0.02, 0.41, 0.42, 0.36);
    for (const s of [1, -1]) t.put(s * 0.44, 0.8, -0.35, () => t.box(0, 0, 0, 0.62, 0.06, 1.0, 0.04, M.tileDark), { roll: -s * 0.62 });
    t.put(0, 0.6, 0.38, () => t.slab([[-0.72, 0], [0.72, 0], [0, 0.52]], 0.06, 0.02, M.wall));
  });
  // The door's surround, with the hall behind it, a step and a mat.
  t.put(0, 0, FRONT, () => {
    const arch: P3[] = [[0.68, 0.1, 0.02]];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI;
      arch.push([Math.cos(a) * 0.68, 1.72 + Math.sin(a) * 0.6, 0.02]);
    }
    arch.push([-0.68, 0.1, 0.02]);
    t.tube(arch, 0.1, t.seg(8, 5), M.whitewash);
    const hall: [number, number][] = [[-0.6, 0.14], [0.6, 0.14]];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI;
      hall.push([Math.cos(a) * 0.6, 1.72 + Math.sin(a) * 0.54]);
    }
    t.put(0, 0, 0.004, () => t.slab(hall, 0.012, 0, M.lit, { front: { rect: ART_AT.hall, stuff: M.lit } }));
    t.box(0, 0.05, 0.42, 0.95, 0.12, 0.44, 0.05, M.stone);
    t.put(0, 0.175, 0.44, () => t.panel(0.52, 0.27, ART_AT.mat, M.picture), { pitch: -Math.PI / 2 });
    // A lamp either side, and one large knitted 7. It is not number 7.
    for (const s of [1, -1]) {
      t.box(s * 0.98, 1.95, 0.05, 0.03, 0.05, 0.08, 0.02, M.ink);
      t.put(s * 0.98, 1.72, 0.14, () => {
        t.turn([[0.05, 0.0], [0.085, 0.02], [0.1, 0.19], [0.06, 0.2]], t.seg(10, 6), M.lamp);
        t.turn([[0.13, 0.19], [0.02, 0.29], [0, 0.3]], t.seg(10, 6), M.ink);
      });
    }
  });
  window(t, 2.75, 1.58, FRONT + 0.02, 0.62, 0.56);
  window(t, -2.75, 1.58, FRONT + 0.02, 0.62, 0.56);

  // The washing line: sleeves, for arms of about four metres. On its other end, one sock.
  t.shadeLow = 0.8;
  const from: P3 = [-3.6, 2.35, -3.1];
  const to: P3 = [-8.0, 2.3, -4.4];
  for (const p of [from, to]) {
    post(t, p[0], p[2], -0.2, p[1] + 0.1, 0.055, M.wood);
    t.box(p[0], p[1], p[2], 0.05, 0.035, 0.34, 0.02, M.wood);
  }
  const line = (f: number): P3 => [from[0] + (to[0] - from[0]) * f, 2.32 - 0.5 * f * (1 - f), from[2] + (to[2] - from[2]) * f];
  t.tube([0, 0.17, 0.33, 0.5, 0.67, 0.83, 1].map(line), 0.012, 4, M.whitewash, { round: false });
  if (t.detail < 2) for (let i = 0; i < 5; i++) {
    const [x, y, z] = line(0.13 + i * 0.185);
    const stripes = 9;
    const long = [1.95, 1.75, 2.0, 1.6, 0.5][i];
    t.put(x, y, z, () => {
      const r = i === 4 ? 0.09 : 0.125;
      const p: [number, number][] = [];
      const n = i === 4 ? 3 : stripes;
      for (let k = 0; k <= n; k++) p.push([r * (1.05 + 0.12 * (k % 2)), -(long * k) / n]);
      p.push([r * 0.6, -long - 0.04], [0, -long - 0.05]);
      t.put(0, 0, 0, () => t.turn(p, t.seg(10, 6), (j) => WOOLS[(j + i * 2) % 6]), { scale: [1, 1, 0.42] });
      for (const s of [1, -1]) t.box(s * 0.09, 0.02, 0, 0.012, 0.06, 0.02, 0, M.wood, { n: 0 });
    }, { yaw: Math.atan2(to[0] - from[0], to[2] - from[2]) + Math.PI / 2, pitch: 0.06 * Math.sin(i * 2.1) });
  }
  // A bench by the wall: two cushions, one of them dented by the same person every evening.
  t.put(4.0 - 0.55, 0, FRONT + 1.0, () => {
    for (const x of [0.62, -0.62]) t.box(x, 0.24, 0, 0.05, 0.26, 0.24, 0.03, M.woodDark);
    t.box(0, 0.5, 0, 0.8, 0.045, 0.27, 0.03, M.wood);
    for (const y of [0.74, 0.94]) t.box(0, y, -0.25, 0.8, 0.07, 0.03, 0.02, M.wood);
    t.box(0.34, 0.59, 0, 0.27, 0.07, 0.24, 0.07, WOOLS[2], { n: 2 });
    t.box(-0.34, 0.575, 0, 0.27, 0.055, 0.24, 0.05, WOOLS[4], { n: 2 });
  });
}

/** The front door by itself, about its hinge (the left side, seen from inside), shut. */
export function frontDoor(t: Toy): void {
  t.shadeLow = 1;
  const pts: [number, number][] = [[-1.12, 0], [0, 0]];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    pts.push([-0.56 + Math.cos(a) * 0.56, 1.57 + Math.sin(a) * 0.5]);
  }
  t.slab(pts, 0.07, 0.015, M.coral);
  t.put(-0.56, 1.52, 0.03, () => {
    t.turn([[0, 0.012], [0.17, 0.012]], t.seg(18, 8), M.lamp, { axis: 'z' });
    t.turn([[0.17, 0.0], [0.17, 0.03], [0.22, 0.03], [0.22, 0.0]], t.seg(18, 8), M.whitewash, { axis: 'z' });
    if (t.detail === 0) {
      t.box(0, 0, 0.02, 0.012, 0.17, 0.008, 0, M.whitewash, { n: 0 });
      t.box(0, 0, 0.02, 0.17, 0.012, 0.008, 0, M.whitewash, { n: 0 });
    }
  });
  t.ball(-0.98, 0.95, 0.08, 0.05, 0.05, 0.05, M.brass, { segments: 10, rings: 7 });
  t.box(-0.56, 0.86, 0.04, 0.16, 0.035, 0.012, 0.01, M.brass);
  // A wreath. She knitted it.
  t.put(-0.56, 1.13, 0.06, () => {
    const n = t.detail === 0 ? 12 : 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      t.ball(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0, 0.055, 0.055, 0.04, WOOLS[i % 6], { segments: 7, rings: 5 });
    }
  });
}
