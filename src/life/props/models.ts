/**
 * The loose things as models: every kind of `PropKind`, and the bits that come out of them. Chunky,
 * varnished, a face where there is room for one. All stand with their middle on the origin.
 */
import type { BufferGeometry } from 'three';
import type { PropKind } from '../../contracts/life';
import { ART, GLOW, MOVE, Toy, stuff, type Rect } from '../kit/toy';
import { PICTURE } from './art';

const CELL: Rect = [0.008, 0.015, 0.992, 0.985];
const TAU = Math.PI * 2;

const M = {
  paint: stuff(0xffffff, { paint: 1, gloss: 0.5 }),
  paintDark: stuff(0xb4b4b4, { paint: 1, gloss: 0.45 }),
  paintLight: stuff(0xffffff, { paint: 0.55, gloss: 0.5 }),
  cream: stuff(0xf3ead2, { gloss: 0.45 }),
  white: stuff(0xf6f3ec, { gloss: 0.5 }),
  dark: stuff(0x34323b, { gloss: 0.3 }),
  black: stuff(0x211f26, { gloss: 0.2 }),
  steel: stuff(0xaeb6ba, { gloss: 0.75 }),
  chrome: stuff(0xd7dadc, { gloss: 1 }),
  wood: stuff(0xb98254, { gloss: 0.3 }),
  woodDark: stuff(0x8f5f3e, { gloss: 0.25 }),
  woodPale: stuff(0xd9ab78, { gloss: 0.25 }),
  card: stuff(0xc79a6b, { gloss: 0.08 }),
  cardPale: stuff(0xe2bd8e, { gloss: 0.12 }),
  cardDark: stuff(0x9b7148, { gloss: 0.05 }),
  terracotta: stuff(0xc26f4e, { gloss: 0.2 }),
  soil: stuff(0x57392b, { gloss: 0.05 }),
  leaf: stuff(0x4f8a4a, { gloss: 0.25 }),
  leafPale: stuff(0x77ac58, { gloss: 0.25 }),
  red: stuff(0xc8443f, { gloss: 0.5 }),
  coral: stuff(0xe07561, { gloss: 0.5 }),
  pink: stuff(0xef8fa6, { gloss: 0.5 }),
  pinkDark: stuff(0xd96c8b, { gloss: 0.5 }),
  skin: stuff(0xf0c3a0, { gloss: 0.35 }),
  beak: stuff(0xe0705c, { gloss: 0.55 }),
  bear: stuff(0xb07b4f, { gloss: 0.06 }),
  bearPale: stuff(0xe3c090, { gloss: 0.06 }),
  bag: stuff(0x3d3950, { gloss: 0.7 }),
  glove: stuff(0xfaf7ef, { gloss: 0.28 }),
  picture: stuff(0xffffff, { gloss: 0.4, art: ART.atlas }),
  livery: stuff(0xffffff, { gloss: 0.45, art: ART.livery }),
  labelWood: stuff(0xb98254, { gloss: 0.3, art: ART.plate }),
  labelCard: stuff(0xc79a6b, { gloss: 0.08, art: ART.plate }),
  label: stuff(0xf3ead2, { gloss: 0.45, art: ART.plate }),
  labelPaint: stuff(0xffffff, { paint: 1, gloss: 0.5, art: ART.plate }),
  glow: stuff(0xffe9c4, { gloss: 0.3, glow: GLOW.window }),
  beacon: stuff(0xe8933a, { gloss: 0.7, glow: GLOW.beacon }),
  water: stuff(0xc4e8f4, { gloss: 0.8 }),
  waterPale: stuff(0xf6fcfd, { gloss: 0.5 }),
  waterDeep: stuff(0x7cc4e4, { gloss: 0.85 }),
};

/** A slot or a round thing's face: two eyes that have seen this street before. */
function face(t: Toy, y: number, z: number, x: number, r: number): void {
  if (t.detail > 0) return;
  t.both(() => t.ball(x, y, z, r, r, r * 0.5, M.black, { segments: 7, rings: 4 }));
}

function bin(t: Toy, open: boolean): void {
  const n = t.seg(18, 7);
  t.turn([[0.25, 0], [0.27, 0.05], [0.285, 0.7]], n, (_l, i) => (t.detail < 2 && i % 2 ? M.paintDark : M.paint));
  t.turn([[0.285, 0.7], [0.315, 0.71], [0.315, 0.76], [0.28, 0.765]], n, M.steel);
  if (open) {
    t.turn([[0.28, 0.765], [0.25, 0.7], [0, 0.66]], n, M.black);
    return;
  }
  // The lid: a dome with a mouth that has always been open.
  t.turn(t.detail === 2 ? [[0.3, 0.765], [0.2, 0.93], [0, 0.98]] : [[0.3, 0.765], [0.295, 0.83], [0.24, 0.915], [0.13, 0.965], [0, 0.98]], n, M.paint);
  if (t.detail === 2) return;
  t.put(0, 0.845, 0.255, () => t.box(0, 0, 0, 0.13, 0.045, 0.06, 0.035, M.black, { n: 1 }), { pitch: -0.32 });
  if (t.detail === 0) {
    face(t, 0.925, 0.2, 0.075, 0.02);
    curved(t, 0.29, 0.47, 0.5, M.label);
  }
}

/** A label bent round something of radius r: `half` radians to either side. */
function curved(t: Toy, r: number, y: number, half: number, s: typeof M.label): void {
  const h = (half * r) / 4;
  const n = 5;
  t.grid(n, 2, (i, j, o) => {
    // Whoever reads it stands at +z and has x on their right.
    const a = (i / (n - 1) - 0.5) * 2 * half;
    o[0] = Math.sin(a) * r;
    o[1] = y + (j === 0 ? -h : h);
    o[2] = Math.cos(a) * r;
    o[3] = CELL[0] + (i / (n - 1)) * (CELL[2] - CELL[0]);
    o[4] = j === 0 ? CELL[3] : CELL[1];
  }, s, { out: [0, 0, 1] });
}

function cone(t: Toy): void {
  const n = t.seg(16, 6);
  const band = (l: number): typeof M.red => (l === 2 || l === 4 ? M.white : M.red);
  t.box(0, 0.02, 0, 0.21, 0.02, 0.21, 0.02, M.red, { n: t.detail === 0 ? 2 : 0 });
  t.turn([[0.155, 0.035], [0.14, 0.06], [0.112, 0.21], [0.092, 0.32], [0.068, 0.45], [0.052, 0.54], [0.034, 0.635], [0.02, 0.655], [0, 0.655]], n, band);
}

function hydrant(t: Toy): void {
  const n = t.seg(16, 7);
  t.turn([[0.2, 0], [0.2, 0.045], [0.15, 0.06], [0.142, 0.5], [0.178, 0.515], [0.178, 0.56], [0.15, 0.575], [0.135, 0.68], [0.075, 0.755], [0.05, 0.765]], n, (l) => (l === 3 || l === 4 ? M.cream : l < 2 ? M.paintDark : M.paint));
  t.turn([[0.05, 0.765], [0.05, 0.82], [0.03, 0.84], [0, 0.84]], t.seg(6, 5), M.cream);
  if (t.detail === 2) return;
  const cap = (yaw: number, r: number, reach: number): void => t.put(0, 0.4, 0, () => t.turn([[r * 0.8, 0.1], [r * 0.8, reach], [r * 1.2, reach + 0.004], [r * 1.2, reach + 0.045], [r * 0.4, reach + 0.05], [r * 0.4, reach + 0.075], [0, reach + 0.075]], t.seg(10, 5), (l) => (l > 1 ? M.cream : M.paint), { axis: 'z' }), { yaw });
  cap(0, 0.075, 0.165);
  cap(Math.PI / 2, 0.058, 0.15);
  cap(-Math.PI / 2, 0.058, 0.15);
  // Its bolts look at you.
  face(t, 0.615, 0.143, 0.05, 0.021);
}

function mailbox(t: Toy): void {
  const w = 0.27, d = 0.245;
  for (const [x, z] of [[0.2, 0.17], [-0.2, 0.17], [0.2, -0.17], [-0.2, -0.17]]) t.box(x, 0.09, z, 0.035, 0.09, 0.035, 0.01, M.dark, { n: 0, skip: '-y+y' });
  t.box(0, 0.5, 0, w, 0.34, d, 0.05, M.paint, { n: t.detail === 0 ? 2 : 1 });
  // The round top, along x.
  const n = t.detail === 0 ? 10 : t.detail === 1 ? 6 : 4;
  t.grid(n + 1, 4, (i, j, o) => {
    const a = (i / n) * Math.PI;
    const r = j === 0 || j === 3 ? d - 0.03 : d;
    o[0] = (j < 2 ? -1 : 1) * (j === 0 || j === 3 ? w : w - 0.03);
    o[1] = 0.8 + Math.sin(a) * r;
    o[2] = Math.cos(a) * r;
  }, M.paint);
  t.both(() => t.put(w, 0.8, 0, () => t.turn([[d - 0.03, 0], [0, 0.004]], n * 2, M.paint, { axis: 'x' })));
  if (t.detail === 2) return;
  t.put(0, 0.9, d * 0.92, () => {
    t.box(0, 0, 0, 0.17, 0.045, 0.025, 0.02, M.black, { n: 1 });
    t.box(0, 0.052, 0.018, 0.19, 0.016, 0.045, 0.012, M.paintDark, { n: 1 });
  }, { pitch: -0.42 });
  t.put(0, 0.66, d + 0.003, () => t.panel(0.19, 0.0475, CELL, M.label));
  face(t, 0.99, 0.175, 0.08, 0.024);
  if (t.detail === 0) t.box(0, 0.42, d, 0.15, 0.1, 0.012, 0.01, M.paintDark, { n: 1 });
}

function newsbox(t: Toy, pageNo: number): void {
  const w = 0.25, d = 0.21;
  t.box(0, 0.08, 0, 0.07, 0.08, 0.07, 0, M.dark, { n: 0, skip: '-y+y' });
  t.box(0, 0.015, 0, 0.2, 0.015, 0.18, 0, M.dark, { n: 0, skip: '-y' });
  t.box(0, 0.55, 0, w, 0.41, d, 0.045, M.paint, { n: t.detail === 0 ? 2 : 1 });
  t.box(0, 1.02, -0.03, 0.17, 0.08, 0.13, 0.04, M.paintDark, { n: t.detail === 0 ? 2 : 1 });
  if (t.detail === 2) return;
  // The front page behind its little window.
  t.put(0, 0.66, d + 0.004, () => t.panel(0.17, 0.17, PICTURE.pages[pageNo], M.picture));
  if (t.detail === 0) {
    const bar = (x: number, y: number, hx: number, hy: number): void => t.box(x, y, d + 0.006, hx, hy, 0.014, 0.008, M.cream, { n: 1, skip: '-z' });
    bar(0, 0.845, 0.2, 0.014);
    bar(0, 0.475, 0.2, 0.014);
    bar(0.186, 0.66, 0.014, 0.17);
    bar(-0.186, 0.66, 0.014, 0.17);
    t.box(0, 0.44, d + 0.03, 0.09, 0.016, 0.022, 0.012, M.chrome, { n: 1 });
    t.box(0.09, 1.03, 0.102, 0.022, 0.03, 0.006, 0, M.black, { n: 0 });
  }
  t.put(0, 0.31, d + 0.004, () => t.panel(0.2, 0.05, CELL, M.label));
}

function bench(t: Toy): void {
  const slat = (y: number, z: number, pitch: number, s = M.wood): void => t.put(0, y, z, () => t.box(0, 0, 0, 0.84, 0.021, 0.05, 0.014, s, { n: t.detail === 0 ? 1 : 0 }), { pitch });
  for (const z of [-0.12, 0.005, 0.13, 0.25]) slat(0.44, z, 0);
  const back = t.detail === 2 ? [0.7] : [0.6, 0.72, 0.84];
  for (const y of back) t.put(0, y, -0.225 - (y - 0.5) * 0.2, () => t.box(0, 0, 0, 0.84, t.detail === 2 ? 0.13 : 0.048, 0.02, 0.012, M.wood, { n: t.detail === 0 ? 1 : 0 }), { pitch: -0.2 });
  t.both(() => {
    t.put(0.66, 0, 0, () => {
      if (t.detail === 2) {
        t.box(0, 0.21, 0, 0.03, 0.21, 0.24, 0, M.paint, { n: 0, skip: '-y+y' });
        return;
      }
      t.tube([[0, 0, 0.27], [0, 0.2, 0.2], [0, 0.4, 0.25]], 0.026, 5, M.paint);
      t.tube([[0, 0, -0.24], [0, 0.22, -0.16], [0, 0.44, -0.19], [0, 0.9, -0.31]], 0.026, 5, M.paint);
      t.tube([[0, 0.41, 0.26], [0, 0.42, -0.18]], 0.022, 5, M.paint);
      t.tube([[0, 0.42, 0.24], [0, 0.6, 0.25], [0, 0.65, 0.12], [0, 0.65, -0.24]], 0.022, 5, M.paint, { round: true });
    });
  });
  if (t.detail === 0) t.put(0, 0.72, -0.246, () => t.panel(0.14, 0.035, CELL, M.label), { pitch: -0.2 });
}

function chair(t: Toy): void {
  const seg = t.detail === 0 ? 6 : 4;
  t.put(0, 0.45, 0, () => t.turn([[0, -0.015], [0.19, -0.015], [0.205, 0.004], [0.19, 0.022], [0, 0.026]], t.seg(16, 7), M.paint));
  if (t.detail === 2) {
    t.box(0, 0.22, 0, 0.13, 0.22, 0.13, 0, M.dark, { n: 0, skip: '-y+y' });
    t.box(0, 0.7, -0.18, 0.17, 0.15, 0.015, 0, M.paint, { n: 0 });
    return;
  }
  t.both(() => {
    t.tube([[0.12, 0.44, 0.11], [0.18, 0, 0.19]], 0.014, seg, M.dark);
    t.tube([[0.12, 0.44, -0.11], [0.18, 0, -0.2]], 0.014, seg, M.dark);
  });
  // The back: a hoop, and a smaller one inside it.
  const hoop = (w: number, h: number): void => {
    const p: [number, number, number][] = [];
    const n = t.detail === 0 ? 12 : 7;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI;
      p.push([Math.cos(a) * w, 0.46 + Math.sin(a) ** 0.6 * h, -0.16 - Math.sin(a) * 0.06 * (h / 0.42)]);
    }
    t.tube(p, 0.015, seg, M.dark);
  };
  hoop(0.18, 0.41);
  if (t.detail === 0) hoop(0.1, 0.26);
}

function table(t: Toy): void {
  t.turn([[0, 0.7], [0.35, 0.7], [0.37, 0.715], [0.37, 0.73], [0.35, 0.742], [0, 0.744]], t.seg(22, 8), (l) => (l > 2 ? M.paint : M.steel));
  t.turn([[0.24, 0], [0.235, 0.025], [0.06, 0.06], [0.034, 0.1], [0.034, 0.7]], t.seg(14, 6), M.dark);
  if (t.detail > 0) return;
  // Somebody's coffee, and what is left of a cake.
  t.put(0.13, 0.744, 0.1, () => {
    t.turn([[0.075, 0.004], [0.08, 0.012], [0.03, 0.01]], 12, M.white);
    t.turn([[0.03, 0.01], [0.046, 0.065], [0.04, 0.065], [0.036, 0.05], [0, 0.05]], 10, (l) => (l > 2 ? M.soil : M.white));
  });
  t.put(-0.12, 0.744, -0.05, () => {
    t.turn([[0.09, 0.004], [0.095, 0.014], [0, 0.01]], 12, M.white);
    t.box(0.01, 0.045, 0, 0.032, 0.032, 0.045, 0.012, M.pink, { n: 1 });
  });
}

function parasol(t: Toy): void {
  const n = 8;
  // The canopy: eight gores, sagging between their ribs.
  const steps = t.detail === 0 ? 5 : t.detail === 1 ? 3 : 1;
  const sub = t.detail === 0 ? 2 : 1;
  t.turn([[0.24, 0], [0.24, 0.07], [0.05, 0.1]], t.seg(12, 6), M.dark);
  t.tube([[0, 0.08, 0], [0, 2.42, 0]], 0.022, t.detail === 0 ? 7 : 4, M.woodPale);
  t.grid(n * sub, steps + 2, (i, j, o) => {
    const a = (i / (n * sub)) * TAU;
    const hang = sub === 2 && i % 2 ? 0.965 : 1;
    if (j <= steps) {
      const f = j / steps;
      const r = 0.92 * f * (1 - (1 - hang) * f);
      o[0] = Math.cos(a) * r;
      o[1] = 2.44 - 0.42 * f ** 1.7 - (1 - hang) * f * 0.4;
      o[2] = Math.sin(a) * r;
    } else {
      // The fringe.
      o[0] = Math.cos(a) * 0.93 * hang;
      o[1] = 2.44 - 0.42 - (1 - hang) * 0.4 - 0.12;
      o[2] = Math.sin(a) * 0.93 * hang;
    }
  }, (i, j) => (Math.floor(i / sub) % 2 ? M.cream : j > steps - 1 ? M.paintDark : M.paint), { ring: true, out: [0, 1, 0] });
  // Seen from below, where most people are.
  t.grid(n * sub, 2, (i, j, o) => {
    const a = (i / (n * sub)) * TAU;
    const r = j === 0 ? 0.02 : 0.915 * (sub === 2 && i % 2 ? 0.965 : 1);
    o[0] = Math.cos(a) * r;
    o[1] = j === 0 ? 2.4 : 1.99;
    o[2] = Math.sin(a) * r;
  }, (i) => (Math.floor(i / sub) % 2 ? M.cream : M.paintDark), { ring: true, out: [0, -1, 0] });
  if (t.detail < 2) t.ball(0, 2.46, 0, 0.035, 0.045, 0.035, M.woodPale, { segments: 7, rings: 4 });
}

function planter(t: Toy): void {
  const n = t.seg(16, 7);
  t.turn([[0.22, 0], [0.24, 0.02], [0.3, 0.33], [0.345, 0.34], [0.345, 0.41], [0.31, 0.415], [0.29, 0.37], [0, 0.38]], n, (l) => (l < 5 ? M.terracotta : M.soil));
  const seg = t.detail === 0 ? 8 : 6, rings = t.detail === 0 ? 5 : 3;
  const bush = (x: number, y: number, z: number, r: number, s = M.leaf): void => t.ball(x, y, z, r, r * 0.86, r, s, { segments: seg, rings });
  bush(0, 0.5, 0, 0.24);
  if (t.detail === 2) {
    bush(0.05, 0.6, 0.06, 0.15, stuff(0xffffff, { paint: 1, gloss: 0.3 }));
    return;
  }
  bush(0.15, 0.46, 0.1, 0.15, M.leafPale);
  bush(-0.15, 0.47, -0.08, 0.16, M.leafPale);
  const bloom = stuff(0xffffff, { paint: 1, gloss: 0.35 });
  const spots = [[0.02, 0.68, 0.1], [-0.15, 0.62, 0.08], [0.17, 0.6, -0.05], [0.05, 0.66, -0.13], [-0.06, 0.6, 0.2], [0.2, 0.55, 0.14], [-0.21, 0.54, -0.12]];
  for (const [x, y, z] of t.detail === 0 ? spots : spots.slice(0, 4)) {
    t.ball(x, y, z, 0.062, 0.05, 0.062, bloom, { segments: t.detail === 0 ? 7 : 5, rings: 3 });
    if (t.detail === 0) t.ball(x, y + 0.036, z, 0.024, 0.022, 0.024, M.cream, { segments: 5, rings: 3 });
  }
}

const rind = stuff(0x3f7a45, { gloss: 0.55 });
const rindPale = stuff(0x9cc77a, { gloss: 0.55 });
const flesh = stuff(0xdd5a56, { gloss: 0.45 });
const pith = stuff(0xe6efc8, { gloss: 0.3 });

function melon(t: Toy, half: boolean): void {
  const r = 0.21;
  const n = t.detail === 0 ? 16 : t.detail === 1 ? 10 : 6;
  const skin = (_l: number, i: number): typeof rind => (t.detail === 2 || i % 2 === 0 ? rind : rindPale);
  t.put(0, half ? r * 0.98 : r, 0, () => {
    if (!half) {
      t.turn([[0, -r], [r * 0.55, -r * 0.84], [r * 0.92, -r * 0.4], [r, 0], [r * 0.92, r * 0.4], [r * 0.55, r * 0.84], [0, r]], n, skin);
      if (t.detail === 0) t.tube([[0, r * 0.97, 0], [0.01, r + 0.03, 0.01], [0.035, r + 0.045, 0.02]], 0.009, 4, M.leaf);
      return;
    }
    // Open side up.
    t.turn([[0, -r], [r * 0.55, -r * 0.84], [r * 0.92, -r * 0.4], [r, 0]], n, skin);
    t.turn([[r, 0], [r * 0.9, 0.004]], n, pith);
    t.turn([[r * 0.9, 0.004], [r * 0.55, 0.012], [0, 0.014]], n, flesh);
    if (t.detail === 0) {
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, q = r * (0.3 + 0.06 * (i % 6));
        t.ball(Math.cos(a) * q, 0.016, Math.sin(a) * q, 0.012, 0.007, 0.018, M.black, { segments: 5, rings: 3 });
      }
    }
  });
}

function crate(t: Toy): void {
  const h = 0.29;
  if (t.detail === 2) {
    t.box(0, h, 0, 0.3, h, 0.3, 0, M.wood, { n: 0 });
    return;
  }
  t.box(0, h, 0, 0.272, h - 0.025, 0.272, 0, M.woodDark, { n: 0 });
  const b = t.detail === 0 ? 1 : 0;
  // Slats, three to a side, in a frame.
  for (let side = 0; side < 4; side++) {
    t.put(0, 0, 0, () => {
      for (let k = 0; k < 3; k++) t.box(0, 0.1 + k * 0.19, 0.284, 0.255, 0.078, 0.013, 0, k === 1 ? M.wood : M.woodPale, { n: 0, skip: '-z-x+x' });
      for (const x of [-0.268, 0.268]) t.box(x, h, 0.292, 0.034, h, 0.02, 0.008, M.wood, { n: b, skip: '-z' });
      if (side % 2 === 0) t.put(0, h, 0.2985, () => t.panel(0.226, 0.0565, CELL, M.labelWood));
    }, { yaw: (side * Math.PI) / 2 });
  }
  for (const y of [0.012, h * 2 - 0.012]) for (const x of [-0.2, 0, 0.2]) t.box(x, y, 0, 0.09, 0.013, 0.305, 0, M.woodPale, { n: 0 });
}

function cardboard(t: Toy): void {
  t.box(0, 0.2, 0, 0.26, 0.2, 0.21, 0.008, M.card, { n: t.detail === 0 ? 1 : 0 });
  if (t.detail === 2) return;
  t.box(0, 0.402, 0, 0.262, 0.004, 0.035, 0, M.cardPale, { n: 0, skip: '-y' });
  t.box(0, 0.34, 0.2115, 0.035, 0.062, 0.002, 0, M.cardPale, { n: 0, skip: '-z' });
  t.put(0, 0.19, 0.2125, () => t.panel(0.2, 0.05, CELL, M.labelCard));
  t.put(0, 0.19, -0.2125, () => t.panel(0.2, 0.05, CELL, M.labelCard), { yaw: Math.PI });
  if (t.detail > 0) return;
  // One flap that would not stay down.
  t.put(0.14, 0.402, 0.06, () => t.box(0.05, 0.004, 0, 0.07, 0.004, 0.13, 0, M.cardDark, { n: 0 }), { roll: 0.42 });
}

function barrier(t: Toy): void {
  const seg = t.detail === 0 ? 6 : 4;
  t.both(() => {
    t.tube([[0.62, 0, 0.2], [0.62, 0.92, 0.015]], 0.026, seg, M.steel);
    t.tube([[0.62, 0, -0.2], [0.62, 0.92, -0.015]], 0.026, seg, M.steel);
  });
  // Stripes leaning the way one should go.
  const board = (y: number, h: number, deep: number): void => {
    const n = 8;
    t.grid(n + 1, 2, (i, j, o) => {
      const lean = i === 0 || i === n ? 0 : (j - 0.5) * 0.12;
      o[0] = -0.78 + (i / n) * 1.56 + lean;
      o[1] = y + (j - 0.5) * h * 2;
      o[2] = deep;
    }, (i) => (i % 2 ? M.white : M.red), { out: [0, 0, 1] });
  };
  for (const [y, h] of [[0.78, 0.1], [0.42, 0.075]]) {
    t.box(0, y, 0, 0.78, h, 0.022, 0.01, M.white, { n: t.detail === 0 ? 1 : 0, skip: '+z' });
    board(y, h, 0.0225);
    t.put(0, 0, 0, () => board(y, h, 0.0225), { yaw: Math.PI });
  }
  if (t.detail === 2) return;
  t.put(0, 0.6, 0.012, () => t.panel(0.3, 0.075, CELL, M.label));
  // The lamp that says so at night.
  t.put(0.55, 0.88, 0, () => {
    t.box(0, 0.03, 0, 0.05, 0.03, 0.04, 0.012, M.dark, { n: 1 });
    t.turn([[0.07, -0.035], [0.075, 0], [0.07, 0.035], [0, 0.05]], t.seg(10, 6), M.beacon, { axis: 'z' });
    t.put(0, 0, 0, () => t.turn([[0.07, 0], [0, 0.05]], t.seg(10, 6), M.beacon, { axis: 'z' }), { yaw: Math.PI });
  });
}

function post(t: Toy): void {
  t.turn([[0.12, 0], [0.12, 0.02], [0.04, 0.05], [0.032, 0.09], [0.032, 2.28], [0, 2.3]], t.seg(8, 5), M.steel);
  // The board turns about its post when it is asked to.
  t.moving(MOVE.beacon, 0, 1.9, 0, () => {
    t.box(0, 1.93, 0.045, 0.47, 0.235, 0.014, 0.012, M.steel, { n: t.detail === 0 ? 1 : 0 });
    t.put(0, 1.93, 0.0605, () => t.panel(0.455, 0.2275, CELL, M.livery));
    if (t.detail < 2) {
      t.box(0, 1.99, 0.018, 0.05, 0.02, 0.02, 0, M.dark, { n: 0 });
      t.box(0, 1.86, 0.018, 0.05, 0.02, 0.02, 0, M.dark, { n: 0 });
      // The back says the same, for whoever is leaving.
      t.put(0, 1.93, 0.0295, () => t.panel(0.455, 0.2275, CELL, M.livery), { yaw: Math.PI });
    }
  });
}

function slate(t: Toy): void {
  const side = (yaw: number): void => t.put(0, 0, 0, () => t.put(0, 0.42, 0.13, () => {
    t.box(0, 0, 0, 0.42, 0.42, 0.014, 0.01, M.woodDark, { n: t.detail === 0 ? 1 : 0 });
    t.box(0, 0.08, 0.004, 0.375, 0.2, 0.014, 0, M.black, { n: 0, skip: '-z' });
    t.put(0, 0.08, 0.0195, () => t.panel(0.375, 0.1875, CELL, M.livery));
  }, { pitch: -0.26 }), { yaw });
  side(0);
  side(Math.PI);
}

function parkingMeter(t: Toy): void {
  t.turn([[0.13, 0], [0.12, 0.025], [0.045, 0.05], [0.036, 0.1], [0.036, 0.95]], t.seg(9, 5), M.steel);
  t.box(0, 1.04, 0, 0.115, 0.11, 0.075, 0.04, M.paint, { n: t.detail === 0 ? 2 : 1 });
  // The head: a round face on both sides.
  const n = t.seg(16, 8);
  t.put(0, 1.23, 0, () => {
    t.turn([[0.14, -0.05], [0.148, -0.03], [0.148, 0.03], [0.14, 0.05], [0.118, 0.052]], n, M.paint, { axis: 'z' });
    for (const yaw of [0, Math.PI]) t.put(0, 0, 0, () => (t.detail < 2 ? disc(t, 0.12, 0.053, PICTURE.meter, M.picture) : t.turn([[0.14, 0.05], [0, 0.05]], n, M.cream, { axis: 'z' })), { yaw });
  });
  if (t.detail === 0) {
    t.box(0.04, 1.06, 0.077, 0.014, 0.034, 0.006, 0, M.black, { n: 0 });
    t.ball(-0.045, 1.055, 0.078, 0.026, 0.026, 0.02, M.chrome, { segments: 8, rings: 4 });
  }
}

/** A round picture facing +z. */
function disc(t: Toy, r: number, z: number, picture: Rect, s: typeof M.picture): void {
  const n = t.seg(16, 8);
  t.grid(n, 2, (i, j, o) => {
    const a = (i / n) * TAU;
    const q = j === 0 ? 0 : r;
    o[0] = Math.cos(a) * q;
    o[1] = Math.sin(a) * q;
    o[2] = z;
    // Seen from in front, x runs to the right.
    const u = 0.5 + (Math.cos(a) * q) / (2 * r) * 0.98, v = 0.5 - (Math.sin(a) * q) / (2 * r) * 0.98;
    o[3] = picture[0] + u * (picture[2] - picture[0]);
    o[4] = picture[1] + v * (picture[3] - picture[1]);
  }, s, { ring: true, out: [0, 0, 1] });
}

function barrel(t: Toy): void {
  const n = t.seg(16, 7);
  t.turn([[0.235, 0], [0.26, 0.015], [0.262, 0.1], [0.28, 0.115], [0.285, 0.3], [0.292, 0.31], [0.292, 0.35], [0.285, 0.36], [0.285, 0.54], [0.292, 0.55], [0.292, 0.59], [0.285, 0.6], [0.28, 0.78], [0.262, 0.79], [0.26, 0.87], [0.235, 0.88], [0.225, 0.85], [0, 0.85]], n, (l) => (l === 4 || l === 5 || l === 6 || l === 8 || l === 9 || l === 10 ? M.paintDark : M.paint));
  if (t.detail === 0) {
    curved(t, 0.2935, 0.45, 0.62, M.label);
    t.ball(0.1, 0.852, 0.08, 0.035, 0.018, 0.035, M.dark, { segments: 8, rings: 3 });
  }
}

function binBag(t: Toy): void {
  const n = t.detail === 0 ? 14 : t.detail === 1 ? 9 : 6;
  const rows = t.detail === 0 ? 8 : t.detail === 1 ? 5 : 3;
  // Full of corners.
  t.grid(n, rows + 1, (i, j, o) => {
    const a = (i / n) * TAU, f = j / rows;
    const lump = 1 + 0.07 * Math.sin(a * 3 + f * 5) + 0.05 * Math.sin(a * 5 - f * 9 + 1);
    const r = (f < 0.12 ? 0.7 + f * 2.4 : f < 0.5 ? 1 : Math.sqrt(Math.max(0, 1 - ((f - 0.5) / 0.56) ** 2))) * 0.29 * lump;
    o[0] = Math.cos(a) * r;
    o[1] = f * 0.44;
    o[2] = Math.sin(a) * r;
  }, M.bag, { ring: true });
  t.turn([[0.1, 0.42], [0.035, 0.465], [0.05, 0.5], [0.085, 0.56], [0, 0.53]], t.seg(9, 5), M.bag);
  if (t.detail === 0) t.turn([[0.045, 0.45], [0.05, 0.465], [0.045, 0.48]], 8, M.red);
}

function gnome(t: Toy, arms: boolean): void {
  const n = t.seg(14, 6);
  t.turn([[0.15, 0], [0.16, 0.02], [0.155, 0.05], [0, 0.05]], n, M.leaf);
  // Boots, coat, belt.
  if (t.detail < 2) t.both(() => t.ball(0.06, 0.075, 0.03, 0.055, 0.04, 0.085, M.dark, { segments: 8, rings: 4 }));
  t.turn([[0.11, 0.08], [0.14, 0.12], [0.135, 0.2], [0.132, 0.225], [0.105, 0.33], [0, 0.35]], n, (l) => (l === 2 ? M.dark : M.paint));
  if (t.detail === 0) t.box(0, 0.212, 0.128, 0.022, 0.016, 0.01, 0.004, M.chrome, { n: 1 });
  // The face: a nose is most of it.
  t.ball(0, 0.392, 0, 0.098, 0.09, 0.09, M.skin, { segments: t.seg(12, 6), rings: t.detail === 0 ? 6 : 4 });
  t.ball(0, 0.386, 0.1, 0.034, 0.031, 0.034, M.coral, { segments: 7, rings: 4 });
  face(t, 0.422, 0.084, 0.04, 0.0135);
  // The beard, down to the buckle.
  const beard: [number, number, number][] = [[0, 0.338, 0.052], [0, 0.29, 0.094], [0, 0.235, 0.126], [0, 0.2, 0.132]];
  t.tube(beard, [0.078, 0.074, 0.045, 0.008], t.seg(9, 5), M.white);
  // The hat, pushed back from the forehead, with a bend in it.
  t.put(0, 0.45, -0.018, () => {
    t.tube([[0, 0, 0], [0, 0.055, -0.002], [0.004, 0.115, -0.012], [0.012, 0.165, -0.03], [0.022, 0.198, -0.052]], [0.106, 0.086, 0.052, 0.025, 0.008], t.seg(12, 6), M.red);
  }, { pitch: -0.2 });
  if (t.detail === 2) return;
  t.both(() => {
    const p: [number, number, number][] = arms ? [[0.11, 0.29, 0.01], [0.19, 0.36, 0.03], [0.2, 0.47, 0.05]] : [[0.115, 0.29, 0.01], [0.165, 0.22, 0.045], [0.11, 0.18, 0.115]];
    t.tube(p, 0.034, 6, M.paintDark, { round: true });
    const [x, y, z] = p[2];
    t.ball(x, y + (arms ? 0.03 : 0), z, 0.036, 0.036, 0.036, M.skin, { segments: 7, rings: 4 });
  });
}

function flamingo(t: Toy): void {
  const seg = t.detail === 0 ? 5 : 4;
  t.tube([[0.025, 0, 0.01], [0.025, 0.26, 0.0], [0.015, 0.52, -0.02]], 0.011, seg, M.steel);
  if (t.detail < 2) t.tube([[-0.025, 0.5, -0.02], [-0.03, 0.34, 0.075], [-0.03, 0.27, -0.03]], 0.01, seg, M.steel);
  // The body, a tail, a wing on each side.
  t.put(0, 0.6, -0.02, () => {
    t.ball(0, 0, 0, 0.105, 0.115, 0.17, M.pink, { segments: t.seg(12, 6), rings: t.detail === 0 ? 7 : 4 });
    t.put(0, 0.035, -0.15, () => t.ball(0, 0, 0, 0.055, 0.05, 0.1, M.pinkDark, { segments: t.seg(9, 5), rings: 4 }), { pitch: 0.5 });
    if (t.detail < 2) t.both(() => t.put(0.092, 0.02, -0.03, () => t.ball(0, 0, 0, 0.026, 0.07, 0.125, M.pinkDark, { segments: 7, rings: 4 }), { roll: -0.12, pitch: 0.15 }));
  });
  const neck: [number, number, number][] = [[0, 0.62, 0.1], [0, 0.7, 0.185], [0, 0.79, 0.165], [0, 0.86, 0.1], [0, 0.925, 0.1], [0, 0.945, 0.165]];
  t.tube(neck, [0.045, 0.034, 0.028, 0.027, 0.034, 0.042], t.seg(8, 5), M.pink, { round: true });
  t.ball(0, 0.94, 0.17, 0.045, 0.045, 0.055, M.pink, { segments: t.seg(9, 5), rings: 5 });
  t.tube([[0, 0.94, 0.2], [0, 0.925, 0.255], [0, 0.885, 0.275]], [0.026, 0.022, 0.006], t.seg(7, 4), M.black, { round: true });
  face(t, 0.955, 0.185, 0.04, 0.011);
}

function lamp(t: Toy): void {
  t.turn([[0.17, 0], [0.165, 0.025], [0.05, 0.05], [0.018, 0.07], [0.016, 1.3]], t.seg(14, 6), M.woodDark);
  const n = t.seg(18, 8);
  // The shade, lit from inside, with a fringe.
  t.turn([[0.255, 1.2], [0.25, 1.23], [0.165, 1.56], [0.155, 1.57]], n, (l) => (l === 1 ? M.glow : M.paint));
  t.turn([[0.245, 1.2], [0.155, 1.56], [0, 1.56]], n, M.glow);
  if (t.detail === 0) {
    t.turn([[0.255, 1.2], [0.262, 1.16], [0.25, 1.16]], n, (_l, i) => (i % 2 ? M.cream : M.paint));
    t.tube([[0.09, 1.21, 0.05], [0.092, 1.02, 0.052]], 0.004, 4, M.steel);
    t.ball(0.092, 1.01, 0.052, 0.015, 0.015, 0.015, M.chrome, { segments: 6, rings: 4 });
    t.ball(0, 1.59, 0, 0.022, 0.03, 0.022, M.chrome, { segments: 7, rings: 4 });
  }
}

function pizzaBox(t: Toy): void {
  t.box(0, 0.035, 0, 0.225, 0.033, 0.225, 0.008, M.cream, { n: t.detail === 0 ? 1 : 0 });
  t.put(0, 0.0695, 0, () => t.panel(0.222, 0.222, PICTURE.pizza, M.picture), { pitch: -Math.PI / 2 });
  if (t.detail === 0) t.box(0, 0.052, 0.226, 0.07, 0.004, 0.012, 0, M.cardDark, { n: 0 });
}

function hat(t: Toy): void {
  const n = t.seg(20, 8);
  t.turn([[0, 0.012], [0.16, 0.008], [0.25, 0.018], [0.272, 0.04], [0.262, 0.046], [0.17, 0.03], [0.156, 0.04], [0.156, 0.085], [0.15, 0.16], [0.125, 0.225], [0.07, 0.262], [0, 0.27]], n, (l) => (l === 6 ? M.red : M.paint));
}

function mattress(t: Toy): void {
  const w = 0.5, l = 0.95, h = 0.12;
  const stripes = 7;
  t.box(0, h, 0, w, h, l, 0.055, M.cream, { n: t.detail === 0 ? 2 : 0 });
  if (t.detail === 2) return;
  for (const [y, s] of [[h * 2 + 0.002, 1], [-0.002, -1]] as const) {
    if (s < 0) continue;
    for (let i = 0; i < stripes; i++) t.box(((i + 0.5) / stripes - 0.5) * 2 * (w - 0.05), y, 0, 0.026, 0.004, l - 0.05, 0, M.paint, { n: 0, skip: '-y' });
  }
  t.put(0, h, l + 0.004, () => t.panel(0.26, 0.065, CELL, M.label));
  if (t.detail === 0) for (const x of [-0.25, 0, 0.25]) for (const z of [-0.6, -0.2, 0.2, 0.6]) t.ball(x, h * 2 + 0.004, z, 0.022, 0.012, 0.022, M.paintDark, { segments: 6, rings: 3 });
}

function football(t: Toy): void {
  const r = 0.19;
  const n = t.detail === 0 ? 15 : t.detail === 1 ? 10 : 6;
  const dark = stuff(0x2c3350, { gloss: 0.5 });
  if (t.detail === 2) {
    t.ball(0, r, 0, r, r, r, M.white, { segments: 6, rings: 4 });
    return;
  }
  t.ball(0, r, 0, r, r, r, M.white, { segments: n, rings: t.detail === 0 ? 9 : 6 });
  // The patches: little five-sided caps where an icosahedron has its corners.
  const up = 0.4636;
  const cap = (pitch: number, yaw: number): void => t.put(0, r, 0, () => t.put(0, 0, 0, () => t.turn([[r * 0.36, r * 0.945], [r * 0.2, r * 0.995], [0, r * 1.012]], 5, dark), { pitch }), { yaw });
  cap(0, 0);
  cap(Math.PI, 0);
  for (let i = 0; i < 5; i++) {
    cap(Math.PI / 2 - up, (i / 5) * TAU);
    cap(Math.PI / 2 + up, ((i + 0.5) / 5) * TAU);
  }
}

function duck(t: Toy): void {
  const body = stuff(0xf4dc74, { gloss: 0.62 });
  const seg = t.seg(14, 7), rings = t.detail === 0 ? 8 : t.detail === 1 ? 5 : 3;
  t.put(0, 0.135, 0, () => {
    t.ball(0, 0, 0, 0.165, 0.135, 0.205, body, { segments: seg, rings });
    t.put(0, 0.075, -0.17, () => t.ball(0, 0, 0, 0.06, 0.055, 0.09, body, { segments: t.seg(8, 5), rings: 4 }), { pitch: 0.75 });
    if (t.detail < 2) t.both(() => t.put(0.145, 0.03, -0.02, () => t.ball(0, 0, 0, 0.035, 0.06, 0.1, body, { segments: 7, rings: 4 }), { roll: -0.2, pitch: 0.2 }));
  });
  t.ball(0, 0.335, 0.07, 0.115, 0.11, 0.115, body, { segments: seg, rings });
  t.put(0, 0.32, 0.175, () => {
    t.ball(0, 0.008, 0.02, 0.058, 0.02, 0.05, M.beak, { segments: t.seg(9, 5), rings: 4 });
    if (t.detail === 0) t.ball(0, -0.014, 0.012, 0.045, 0.015, 0.036, M.beak, { segments: 8, rings: 3 });
  });
  if (t.detail < 2) t.both(() => t.ball(0.052, 0.365, 0.162, 0.019, 0.024, 0.014, M.black, { segments: 7, rings: 4 }));
}

function drum(t: Toy): void {
  const n = t.seg(18, 8);
  t.turn([[0, 0.012], [0.285, 0.01], [0.31, 0.012], [0.312, 0.05], [0.295, 0.055], [0.295, 0.305], [0.312, 0.31], [0.31, 0.348], [0.285, 0.35], [0, 0.346]], n, (l) => (l < 1 || l > 7 ? M.cream : l === 4 ? M.paint : M.red));
  if (t.detail > 0) return;
  // The ropes go up and down round it.
  const p: [number, number, number][] = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * TAU;
    p.push([Math.cos(a) * 0.302, i % 2 ? 0.065 : 0.295, Math.sin(a) * 0.302]);
  }
  t.tube(p, 0.008, 4, M.white);
}

function envelope(t: Toy): void {
  t.box(0, 0.012, 0, 0.165, 0.009, 0.11, 0, M.white, { n: 0 });
  t.put(0, 0.0215, 0, () => t.panel(0.164, 0.109, PICTURE.envelope, M.picture), { pitch: -Math.PI / 2 });
}

function clamp(t: Toy): void {
  // The Department's own beige, with the Department's own disc.
  const beige = stuff(0xcdbf9f, { gloss: 0.5 });
  const n = t.seg(18, 8);
  t.turn([[0, 0], [0.33, 0], [0.345, 0.02], [0.33, 0.05], [0.2, 0.09], [0.1, 0.1]], n, (l) => (l === 1 ? M.red : beige));
  if (t.detail < 2) t.put(0, 0.1, 0, () => t.put(0, 0, 0, () => disc(t, 0.1, 0.002, PICTURE.tick, M.picture), { pitch: -Math.PI / 2 }));
  // Three jaws, biting on nothing at present.
  for (let i = 0; i < 3; i++) t.put(0, 0, 0, () => {
    t.box(0.3, 0.12, 0, 0.045, 0.1, 0.06, 0.018, beige, { n: t.detail === 0 ? 1 : 0 });
    t.box(0.24, 0.225, 0, 0.09, 0.03, 0.05, 0.015, M.steel, { n: t.detail === 0 ? 1 : 0 });
  }, { yaw: (i / 3) * TAU + 0.5 });
}

function glove(t: Toy): void {
  const seg = t.detail === 0 ? 8 : 5;
  t.turn([[0.095, 0], [0.115, 0.02], [0.115, 0.05], [0.09, 0.07], [0.08, 0.09]], t.seg(14, 7), M.glove);
  t.put(0, 0.2, 0, () => t.box(0, 0, 0, 0.13, 0.12, 0.062, 0.058, M.glove, { n: t.detail === 0 ? 3 : 1 }));
  const finger = (x: number, lean: number, long: number): void => t.put(x, 0.28, 0, () => t.tube([[0, 0, 0], [0, long * 0.6, 0.006], [0, long, 0.018]], [0.046, 0.046, 0.042], seg, M.glove, { round: true }), { roll: lean });
  finger(0.085, -0.16, 0.16);
  finger(0, 0, 0.19);
  finger(-0.085, 0.16, 0.16);
  t.put(0.12, 0.17, 0.01, () => t.tube([[0, 0, 0], [0.055, 0.045, 0.01], [0.08, 0.11, 0.015]], [0.046, 0.045, 0.04], seg, M.glove, { round: true }));
  if (t.detail === 0) for (const x of [-0.045, 0, 0.045]) t.tube([[x, 0.14, -0.062], [x * 0.9, 0.23, -0.066]], 0.007, 4, M.dark);
}

function balloon(t: Toy): void {
  const seg = t.seg(16, 8), rings = t.detail === 0 ? 10 : t.detail === 1 ? 6 : 4;
  // Pear-shaped, knot below, a string to where a hand was.
  t.put(0, 1.27, 0, () => t.grid(seg, rings + 1, (i, j, o) => {
    const a = (i / seg) * TAU, b = (j / rings) * Math.PI;
    const r = Math.sin(b) * 0.265 * (1 - 0.1 * (0.5 - 0.5 * Math.cos(b)) * 1.6);
    o[0] = Math.cos(a) * r;
    o[1] = Math.cos(b) * 0.31;
    o[2] = Math.sin(a) * r;
  }, stuff(0xffffff, { paint: 1, gloss: 0.72 }), { ring: true }));
  if (t.detail === 2) return;
  t.turn([[0.012, 0.965], [0.034, 0.93], [0, 0.94]], 7, M.paintDark);
  const p: [number, number, number][] = [];
  const n = t.detail === 0 ? 9 : 4;
  for (let i = 0; i <= n; i++) p.push([Math.sin(i * 0.9) * 0.03, 0.94 * (1 - i / n), Math.cos(i * 0.7) * 0.02]);
  t.tube(p, 0.006, 3, M.cream);
}

function teddy(t: Toy): void {
  const seg = t.seg(12, 6), rings = t.detail === 0 ? 7 : t.detail === 1 ? 5 : 3;
  t.ball(0, 0.185, 0, 0.155, 0.175, 0.13, M.bear, { segments: seg, rings });
  t.ball(0, 0.43, 0.01, 0.135, 0.122, 0.12, M.bear, { segments: seg, rings });
  if (t.detail < 2) {
    t.ball(0, 0.175, 0.062, 0.1, 0.12, 0.08, M.bearPale, { segments: seg, rings: 5 });
    t.ball(0, 0.4, 0.105, 0.058, 0.046, 0.045, M.bearPale, { segments: 8, rings: 5 });
    t.ball(0, 0.42, 0.148, 0.02, 0.014, 0.012, M.black, { segments: 7, rings: 4 });
    t.both(() => t.ball(0.1, 0.535, 0, 0.05, 0.05, 0.03, M.bear, { segments: 8, rings: 5 }));
  }
  face(t, 0.455, 0.12, 0.05, 0.014);
  t.both(() => {
    t.tube([[0.12, 0.28, 0.02], [0.2, 0.2, 0.07], [0.19, 0.12, 0.13]], [0.05, 0.05, 0.047], t.seg(7, 5), M.bear, { round: true });
    t.tube([[0.08, 0.06, 0.05], [0.13, 0.055, 0.2]], [0.062, 0.06], t.seg(7, 5), M.bear, { round: true });
    if (t.detail === 0) t.put(0.133, 0.056, 0.262, () => t.turn([[0.04, 0], [0, 0.008]], 8, M.bearPale, { axis: 'z' }));
  });
}

// ---------------------------------------------------------------------------------------------
// Bits: what comes out of things

export const BITS = ['lid', 'newspaper', 'letter', 'petal', 'coin', 'drop', 'peel', 'scrap', 'seed', 'clod', 'slat'] as const;
export type BitKind = (typeof BITS)[number];

function bit(t: Toy, kind: BitKind): void {
  if (kind === 'lid') {
    // The bin's: a dome by itself, turning like a plate.
    t.turn([[0.29, -0.05], [0.3, -0.035], [0.295, 0.03], [0.24, 0.115], [0.13, 0.165], [0, 0.18]], t.seg(16, 7), M.paint);
    t.turn([[0.29, -0.05], [0.2, 0.06], [0, 0.12]], t.seg(16, 7), M.black);
  } else if (kind === 'newspaper') {
    t.grid(4, 3, (i, j, o) => {
      o[0] = (i / 3 - 0.5) * 0.36;
      o[1] = 0.03 * Math.sin((i / 3) * 5);
      o[2] = (j / 2 - 0.5) * 0.44;
      const p = PICTURE.pages[0];
      o[3] = p[0] + (i / 3) * (p[2] - p[0]);
      o[4] = p[1] + (j / 2) * (p[3] - p[1]);
    }, M.picture, { out: [0, 1, 0] });
    t.grid(4, 2, (i, j, o) => {
      o[0] = (i / 3 - 0.5) * 0.36;
      o[1] = 0.03 * Math.sin((i / 3) * 5) - 0.004;
      o[2] = (j - 0.5) * 0.44;
    }, M.cream, { out: [0, -1, 0] });
  } else if (kind === 'letter') {
    t.box(0, 0, 0, 0.13, 0.006, 0.085, 0, M.white, { n: 0 });
    t.put(0, 0.0065, 0, () => t.panel(0.13, 0.085, PICTURE.envelope, M.picture), { pitch: -Math.PI / 2 });
  } else if (kind === 'petal') {
    // Whole blossoms: single petals only look like confetti that has gone wrong.
    const n = t.detail === 0 ? 20 : 10;
    const white = stuff(0xffffff, { paint: 1, gloss: 0.25 });
    const edge = (i: number, k: number): number => k * (0.047 + 0.017 * Math.cos((i / n) * 5 * TAU));
    for (const side of [1, -1]) {
      t.grid(n, 3, (i, j, o) => {
        const a = (i / n) * TAU, r = edge(i, j / 2);
        o[0] = Math.cos(a) * r;
        o[1] = side * 0.003 + (j / 2) ** 2 * 0.014;
        o[2] = Math.sin(a) * r;
      }, white, { ring: true, out: [0, side, 0] });
    }
    t.ball(0, 0.006, 0, 0.017, 0.012, 0.017, stuff(0xe3b04b, { gloss: 0.2 }), { segments: 6, rings: 3, from: 0 });
  } else if (kind === 'clod') {
    t.grid(6, 4, (i, j, o) => {
      const a = (i / 6) * TAU + j * 0.4, e = (j / 3 - 0.5) * Math.PI;
      const r = 1 + 0.22 * Math.sin(i * 2.4 + j * 1.7);
      o[0] = Math.cos(a) * Math.cos(e) * 0.06 * r;
      o[1] = Math.sin(e) * 0.045;
      o[2] = Math.sin(a) * Math.cos(e) * 0.055 * r;
    }, stuff(0xffffff, { paint: 1, gloss: 0.05 }), { ring: true });
  } else if (kind === 'slat') t.box(0, 0, 0, 0.17, 0.011, 0.036, 0.006, stuff(0xffffff, { paint: 1, gloss: 0.15 }), { n: 0 });
  else if (kind === 'coin') t.turn([[0, -0.009], [0.045, -0.009], [0.05, 0], [0.045, 0.009], [0, 0.009]], t.seg(10, 6), stuff(0xe6d9a8, { gloss: 1 }));
  else if (kind === 'drop') t.ball(0, 0, 0, 0.1, 0.1, 0.1, M.waterPale, { segments: t.seg(8, 5), rings: t.detail === 0 ? 5 : 3 });
  else if (kind === 'peel') {
    // A banana's. There has to be one.
    const skin = stuff(0xf0d978, { gloss: 0.4 });
    for (let i = 0; i < 4; i++) t.put(0, 0, 0, () => t.put(0, 0.03, 0, () => t.ball(0.09, 0, 0, 0.09, 0.01, 0.028, skin, { segments: 6, rings: 3 }), { roll: -0.3 }), { yaw: (i / 4) * TAU });
    t.turn([[0.02, 0.02], [0.016, 0.07], [0, 0.075]], 6, M.woodDark);
  } else if (kind === 'scrap') t.box(0, 0, 0, 0.07, 0.05, 0.055, 0.02, stuff(0xffffff, { paint: 1, gloss: 0.2 }), { n: t.detail === 0 ? 1 : 0 });
  else t.ball(0, 0, 0, 0.026, 0.018, 0.036, flesh, { segments: 6, rings: 3 });
}

/** Stirred-up white water, where a fountain comes out and comes down again. */
function foam(t: Toy): void {
  const n = t.seg(18, 8);
  // A sheet that runs off to all sides, in waves.
  t.grid(n, 4, (i, j, o) => {
    const a = (i / n) * TAU, k = j / 3;
    const r = 0.25 + k * (0.95 + 0.14 * Math.cos(5 * a) + 0.06 * Math.sin(3 * a));
    o[0] = Math.cos(a) * r;
    o[1] = 0.09 * (1 - k) + (j === 2 ? 0.035 : 0);
    o[2] = Math.sin(a) * r;
  }, (_, j) => (j === 1 ? M.water : M.waterPale), { ring: true, out: [0, 1, 0] });
  if (t.detail > 1) return;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.12 * Math.sin(i * 2.1);
    const r = 0.17 + 0.085 * (0.5 + 0.5 * Math.sin(i * 4.7)), d = 0.42 + 0.05 * Math.sin(i * 3.3);
    t.ball(Math.cos(a) * d, r * 0.55, Math.sin(a) * d, r, r * 0.95, r, i % 3 === 1 ? M.water : M.waterPale, { segments: 8, rings: 5, from: -0.6 });
  }
}

/** How high the jet is made (m); it is stretched and squeezed from there. */
export const JET = 7.6;

/**
 * A burst main: a rope of water that leans about on its way up and curls over at the top. Its stripes
 * wind round it, so that turning it makes the water climb.
 */
function jet(t: Toy): void {
  const n = t.detail === 0 ? 24 : t.detail === 1 ? 12 : 6;
  const all: [number, number][] = [
    [0.5, 0], [0.33, 0.3], [0.26, 0.8], [0.24, 1.5], [0.25, 2.2], [0.27, 2.9], [0.29, 3.6], [0.32, 4.3], [0.36, 5], [0.43, 5.7], [0.56, 6.3],
    [0.85, 6.72], [1.16, 6.72], [1.36, 6.42], [1.5, 6.32], [1.58, 6.6], [1.46, 6.98], [1.14, 7.3], [0.7, 7.5], [0.3, JET], [0, JET],
  ];
  const rows = t.detail === 0 ? all : all.filter((_, i) => (t.detail === 1 ? [0, 2, 4, 6, 8, 10, 12, 14, 15, 17, 20] : [0, 2, 8, 11, 14, 16, 20]).includes(i));
  t.grid(n, rows.length, (i, j, o) => {
    let [r, h] = rows[j];
    const rim = h > 6 ? Math.max(0, 1 - Math.abs(r - 1.5) / 0.38) : 0;
    const wave = Math.cos((i / n) * TAU * 6) * 0.7 + Math.cos((i / n) * TAU * 4 + 1) * 0.3;
    r *= 1 + 0.08 * rim * wave;
    // The falling edge comes down in tongues.
    if (j < rows.length - 3) h -= 0.55 * rim * Math.max(0, wave);
    const a = (i / n) * TAU + rows[j][1] * 0.62 + (r > 0.9 ? (r - 0.9) * 0.3 : 0);
    const lean = h < 6.3 ? 0.1 * Math.sin((h / 6.3) * Math.PI) : 0;
    o[0] = Math.cos(a) * r + lean * Math.cos(h * 1.9);
    o[1] = h;
    o[2] = Math.sin(a) * r + lean * Math.sin(h * 1.9);
  }, (i) => {
    const k = ((i + 0.5) / n) * 3 % 1;
    return k < 0.4 ? M.waterPale : k < 0.75 ? M.water : M.waterDeep;
  }, { ring: true });
}

// ---------------------------------------------------------------------------------------------

/** How many different ones there are of a kind. */
export function versionsOf(kind: PropKind): number {
  return kind === 'bin' || kind === 'newsbox' || kind === 'melon' || kind === 'sign' || kind === 'gnome' ? 2 : 1;
}

/**
 * The versions that differ: a bin without its lid, the two front pages, half a melon, a café's slate
 * (instead of a street sign), a gnome with its arms up.
 */
export function propGeometry(kind: PropKind, detail: number, version = 0): BufferGeometry {
  const t = new Toy(detail);
  t.shadeTop = 0.35;
  t.shadeLow = 0.7;
  const make: Record<PropKind, () => void> = {
    bin: () => bin(t, version === 1),
    cone: () => cone(t),
    hydrant: () => hydrant(t),
    mailbox: () => mailbox(t),
    newsbox: () => newsbox(t, version),
    bench: () => bench(t),
    cafeChair: () => chair(t),
    cafeTable: () => table(t),
    parasol: () => parasol(t),
    planter: () => planter(t),
    melon: () => melon(t, version === 1),
    crate: () => crate(t),
    cardboardBox: () => cardboard(t),
    barrier: () => barrier(t),
    sign: () => (version === 1 ? slate(t) : post(t)),
    parkingMeter: () => parkingMeter(t),
    barrel: () => barrel(t),
    binBag: () => binBag(t),
    gnome: () => gnome(t, version === 1),
    flamingo: () => flamingo(t),
    lamp: () => lamp(t),
    pizzaBox: () => pizzaBox(t),
    hat: () => hat(t),
    mattress: () => mattress(t),
    football: () => football(t),
    duck: () => duck(t),
    drum: () => drum(t),
    letter: () => envelope(t),
    clamp: () => clamp(t),
    glove: () => glove(t),
    balloon: () => balloon(t),
    teddy: () => teddy(t),
  };
  make[kind]();
  return t.finish();
}

export function bitGeometry(kind: BitKind | 'foam' | 'jet', detail: number): BufferGeometry {
  const t = new Toy(detail);
  t.shadeLow = 1;
  if (kind === 'foam') foam(t);
  else if (kind === 'jet') jet(t);
  else bit(t, kind);
  return t.finish();
}
