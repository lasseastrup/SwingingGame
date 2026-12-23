/**
 * The crowd's wardrobe: hair, hats, and things to hold or wear, baked into one texture.
 *
 * Every person's geometry has three empty grids (slots). A row of the wardrobe texture fills a grid
 * with one style, so any person can wear any hair with any hat and it is all still one draw. The far
 * level of detail has smaller grids and its own, simpler bake of the same styles; the third one, for
 * figures in the distance and for shadows, is that with half of its rings taken away.
 */
import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';
import { MODE } from './geometry';
import { INK, NODE, REST } from './layout';
import { Shape } from './shape';

const PI = Math.PI;
/** Centre of the head, node space. */
const HY = REST.headUp;

type Maker = (s: Shape, near: boolean) => void;

/** Levels of detail: somebody near, somebody far, and a figure in the distance. */
const LODS = [0, 1, 2] as const;
export type Lod = (typeof LODS)[number];

/** Grid sizes: segments, rings; for each level of detail. */
export const SLOT_GRID = {
  hair: [[12, 28], [8, 14], [8, 10]],
  hat: [[12, 20], [8, 14], [8, 7]],
  prop: [[8, 32], [6, 16], [6, 8]],
  /** Things as big as people, and dogs: drawn by a mesh of their own (`aPick` says which). */
  extra: [[8, 84], [8, 84], [8, 84]],
} as const;

export type SlotName = keyof typeof SLOT_GRID;
export const SLOT_INDEX: Record<SlotName, number> = { hair: 0, hat: 1, prop: 2, extra: 3 };

const hairInk = (s: Shape, gloss = 0.35) => s.on(NODE.head).ink(INK.hair, gloss);
/** A cap of hair: the back and top of the head, tilted so that the face stays clear. */
export const cap = (s: Shape, o: { fat?: number; tilt?: number; from?: number; rings?: number; y?: number; z?: number; wide?: number; hem?: (angle: number) => number } = {}) => {
  const fat = o.fat ?? 0.026;
  return s.blob({
    at: [0, HY + (o.y ?? 0.012), o.z ?? -0.014],
    // As deep as it is high: tilting it must not sink it into the skull.
    r: [REST.headW * 1.012 + fat * (o.wide ?? 1), REST.headH * 1.012 + fat, REST.headH * 1.0 + fat],
    rot: [o.tilt ?? -0.62, 0, 0],
    from: o.from ?? -0.08,
    rings: o.rings ?? 7,
    e: 2.12,
    ev: 2.12,
    hem: o.hem,
  });
};
/** 1 at the front of a hem, fading to the sides. */
export const front = (a: number, width = 1) => Math.exp(-((a / width) ** 2));

export const HAIR: Record<string, Maker> = {
  buzz: (s) => {
    cap(hairInk(s, 0.05), { fat: 0.007, tilt: -0.5, from: 0.0, rings: 8, hem: (a) => 0.02 * front(a, 0.35) - 0.03 * front(Math.abs(a) - 0.75, 0.3) });
  },
  short: (s, near) => {
    cap(hairInk(s), { fat: 0.03, tilt: -0.55, from: -0.02, hem: (a) => 0.055 * front(a + 0.35, 0.5) - 0.05 * front(a - 0.45, 0.45) - 0.04 * front(Math.abs(a) - 1.4, 0.4) });
    s.blob({ at: [0.075, HY + 0.262, 0.135], r: [0.17, 0.062, 0.12], rot: [0.45, 0, -0.16], rings: 5 });
    if (near) s.blob({ at: [-0.115, HY + 0.262, 0.115], r: [0.1, 0.052, 0.1], rot: [0.45, 0, 0.3], rings: 5 });
  },
  quiff: (s, near) => {
    cap(hairInk(s), { fat: 0.024, tilt: -0.6, from: 0.02 });
    s.tube([[-0.13, HY + 0.215, 0.17], [-0.02, HY + 0.3, 0.2], [0.13, HY + 0.33, 0.13]], [0.06, 0.092, 0.05], { flat: 0.9, cap: near ? 2 : 1 });
  },
  bob: (s, near) => {
    // A fringe to the brows, swept a little, and the sides down past the ears.
    cap(hairInk(s, 0.45), {
      fat: 0.05, tilt: -0.6, from: -0.2, rings: near ? 11 : 7, z: -0.02,
      hem: (a) => 0.07 * front(Math.abs(a) - 0.62, 0.22) + 0.02 * Math.sin(a * 2) * front(a, 0.5) - 0.17 * front(Math.abs(a) - 1.45, 0.5) + 0.03 * front(Math.PI - Math.abs(a), 0.8),
    });
    if (near) for (const x of [-1, 1]) s.blob({ at: [x * 0.285, HY - 0.11, 0.03], r: [0.058, 0.13, 0.1], rot: [0.1, 0, x * 0.1], rings: 6 });
  },
  long: (s, near) => {
    // Parted in the middle.
    cap(hairInk(s, 0.45), { fat: 0.036, tilt: -0.62, from: -0.1, rings: near ? 8 : 5, hem: (a) => 0.075 * front(a, 0.3) - 0.05 * front(Math.abs(a) - 0.9, 0.4) });
    s.blob({ at: [0, HY - 0.2, -0.155], r: [0.268, 0.31, 0.14], rings: near ? 7 : 5, e: 2.4 });
    if (near) for (const x of [-1, 1]) s.tube([[x * 0.24, HY + 0.12, 0.13], [x * 0.298, HY - 0.06, 0.055], [x * 0.268, HY - 0.27, 0.0]], [0.045, 0.066, 0.036], { cap: 1 });
  },
  bun: (s, near) => {
    cap(hairInk(s, 0.45), { fat: 0.024, tilt: -0.55, from: -0.02, rings: near ? 7 : 6, hem: (a) => 0.045 * front(a, 0.4) - 0.045 * front(Math.abs(a) - 1.0, 0.4) });
    s.blob({ at: [0, HY + 0.37, -0.06], r: [0.125, 0.11, 0.125], rings: near ? 6 : 5 });
    if (near) s.on(NODE.head).ink(INK.hat, 0.4).torus([0, HY + 0.292, -0.05], 0.075, 0.022, { axis: [0, 1, -0.15], steps: 8 });
  },
  puffs: (s, near) => {
    cap(hairInk(s, 0.15), { fat: 0.018, tilt: -0.5, from: -0.02, rings: near ? 8 : 5, hem: (a) => 0.05 * front(a, 0.28) - 0.035 * front(Math.abs(a) - 0.8, 0.35) });
    for (const x of [-1, 1]) s.blob({ at: [x * 0.225, HY + 0.265, -0.03], r: [0.135, 0.13, 0.13], rings: near ? 6 : 4 });
  },
  pigtails: (s, near) => {
    cap(hairInk(s, 0.4), { fat: 0.026, tilt: -0.55, from: -0.1, rings: near ? 8 : 5, hem: (a) => 0.05 * front(Math.abs(a) - 0.7, 0.28) - 0.02 * front(a, 0.4) });
    for (const x of [-1, 1]) {
      if (near) s.tube([[x * 0.275, HY + 0.06, -0.05], [x * 0.38, HY + 0.03, -0.06], [x * 0.4, HY - 0.13, -0.04]], [0.045, 0.078, 0.034], { cap: 2 });
      else s.capsule([x * 0.34, HY + 0.03, -0.055], [x * 0.4, HY - 0.13, -0.04], 0.075, 0.034, { cap: 1 });
    }
  },
  ponytail: (s, near) => {
    cap(hairInk(s, 0.45), { fat: 0.024, tilt: -0.55, from: -0.02, rings: near ? 9 : 6, hem: (a) => 0.05 * front(a - 0.3, 0.45) - 0.05 * front(a + 0.7, 0.45) });
    s.tube([[0, HY + 0.17, -0.27], [0, HY + 0.17, -0.38], [0, HY - 0.02, -0.43], [0, HY - 0.2, -0.36]], [0.05, 0.085, 0.082, 0.03], { cap: near ? 2 : 1 });
  },
  afro: (s, near) => {
    hairInk(s, 0.05).blob({ at: [0, HY + 0.135, -0.085], r: [0.392, 0.352, 0.342], rings: near ? 12 : 9, e: 2.15 });
  },
  curls: (s, near) => {
    hairInk(s, 0.15);
    if (!near) {
      s.blob({ at: [0, HY + 0.12, -0.05], r: [0.352, 0.318, 0.32], rings: 9 });
      return;
    }
    s.blob({ at: [0, HY + 0.085, -0.06], r: [0.32, 0.29, 0.29], rings: 7 });
    s.blob({ at: [0.13, HY + 0.27, 0.115], r: [0.12, 0.105, 0.11], rings: 5 });
    s.blob({ at: [-0.12, HY + 0.285, 0.1], r: [0.13, 0.11, 0.115], rings: 5 });
    s.blob({ at: [0.265, HY + 0.14, 0.03], r: [0.105, 0.12, 0.115], rings: 5 });
    s.blob({ at: [-0.265, HY + 0.13, 0.03], r: [0.105, 0.12, 0.115], rings: 5 });
  },
  mohawk: (s, near) => {
    cap(hairInk(s, 0.05), { fat: 0.007, tilt: -0.5, from: 0.03, rings: near ? 7 : 5 });
    hairInk(s, 0.35).tube([[0, HY + 0.24, 0.19], [0, HY + 0.37, 0.09], [0, HY + 0.38, -0.09], [0, HY + 0.24, -0.27], [0, HY + 0.02, -0.32]], [0.05, 0.1, 0.11, 0.09, 0.04], { flat: 0.42, ref: [0, 1, 0], cap: near ? 2 : 1 });
  },
  monk: (s, near) => {
    // Thinning on top: a soft band from ear to ear round the back.
    hairInk(s, 0.05).tube(
      [[0.262, HY + 0.05, 0.075], [0.29, HY + 0.02, -0.05], [0.2, HY - 0.0, -0.215], [0, HY - 0.01, -0.285], [-0.2, HY - 0.0, -0.215], [-0.29, HY + 0.02, -0.05], [-0.262, HY + 0.05, 0.075]],
      [0.035, 0.068, 0.078, 0.08, 0.078, 0.068, 0.035], { ref: [0, 1, 0], flat: 0.72, cap: near ? 2 : 1 });
  },
  spikes: (s, near) => {
    cap(hairInk(s, 0.35), { fat: 0.024, tilt: -0.55, from: -0.02, rings: near ? 8 : 5, hem: (a) => (near ? 0.035 * Math.cos(a * 6) : 0) * front(a, 1.1) });
    const tuft = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => s.tube([[x, HY + y, z], [x + dx, HY + y + dy, z + dz]], [0.122, 0.014], { cap: 1 });
    tuft(0.03, 0.2, 0.12, 0.04, 0.165, 0.08);
    tuft(0.13, 0.17, 0.0, 0.13, 0.14, 0.02);
    if (near) {
      tuft(-0.1, 0.18, 0.05, -0.1, 0.15, 0.05);
      tuft(0, 0.2, -0.08, -0.01, 0.16, -0.06);
    }
  },
  sides: (s, near) => {
    // What shows under a hat.
    hairInk(s).tube(
      [[0.268, HY + 0.05, 0.07], [0.292, HY + 0.0, -0.04], [0.2, HY - 0.02, -0.215], [0, HY - 0.03, -0.288], [-0.2, HY - 0.02, -0.215], [-0.292, HY + 0.0, -0.04], [-0.268, HY + 0.05, 0.07]],
      [0.018, 0.058, 0.086, 0.095, 0.086, 0.058, 0.018], { ref: [0, 1, 0], flat: 0.5, cap: near ? 2 : 1 });
  },
  longSides: (s, near) => {
    hairInk(s, 0.45).blob({ at: [0, HY - 0.14, -0.135], r: [0.272, 0.33, 0.165], rings: near ? 8 : 6, e: 2.4 });
    if (near) for (const x of [-1, 1]) s.tube([[x * 0.255, HY + 0.08, 0.1], [x * 0.292, HY - 0.08, 0.05], [x * 0.262, HY - 0.27, 0.0]], [0.04, 0.062, 0.034], { cap: 1 });
  },
  hijab: (s, near) => {
    s.on(NODE.head).ink(INK.hat, 0.1);
    s.blob({ at: [0, HY + 0.005, -0.016], r: [0.312, 0.312, 0.33], rot: [PI / 2, 0, 0], to: 0.5, rings: near ? 9 : 6 });
    s.blob({ at: [0, -0.005, 0.02], r: [0.225, 0.085, 0.2], rings: near ? 6 : 4 });
    if (near) s.tube([[0.12, 0.02, 0.17], [0.03, -0.05, 0.215], [-0.08, -0.14, 0.2]], [0.045, 0.055, 0.03], { flat: 0.5, cap: 1 });
  },
  hood: (s, near) => {
    s.on(NODE.head).ink(INK.top, 0.05);
    s.blob({ at: [0, HY + 0.012, -0.03], r: [0.33, 0.34, 0.35], rot: [PI / 2 - 0.12, 0, 0], to: 0.52, rings: near ? 9 : 6 });
    s.blob({ at: [0, 0.0, 0.0], r: [0.2, 0.07, 0.19], rings: 4 });
  },
};

const hat = (s: Shape, ink: number = INK.hat, gloss = 0.2) => s.on(NODE.head).ink(ink, gloss);
/** Height above the middle of the head where a hat's band sits. */
const BAND = HY + 0.115;

export const HATS: Record<string, Maker> = {
  beanie: (s, near) => {
    hat(s).blob({ at: [0, BAND - 0.01, -0.02], r: [0.312, 0.262, 0.296], from: 0.0, rings: near ? 7 : 5, rot: [-0.14, 0, 0] });
    // The turned-up brim.
    hat(s, INK.hat2).lathe([[0.3, -0.03], [0.332, -0.02], [0.342, 0.012], [0.33, 0.045], [0.3, 0.052]], { at: [0, BAND - 0.002, -0.02], rot: [-0.14, 0, 0], sz: 0.95 });
  },
  pompom: (s, near) => {
    hat(s).lathe([[0.315, 0], [0.322, 0.03], [0.322, 0.07], [0.305, 0.08], [0.295, 0.15], [0.21, 0.245], [0.08, 0.29], [0, 0.3]], { at: [0, BAND - 0.045, -0.02], rot: [-0.14, 0, 0], sz: 0.95 });
    if (near) hat(s, INK.hat2, 0).blob({ at: [0, BAND + 0.275, -0.055], r: [0.085, 0.08, 0.085], rings: 5 });
  },
  cap: (s, near) => {
    hat(s).blob({ at: [0, BAND - 0.02, -0.02], r: [0.306, 0.235, 0.292], from: 0.02, rings: near ? 7 : 5, rot: [-0.08, 0, 0] });
    hat(s, INK.hat2).blob({ at: [0, BAND + 0.012, 0.31], r: [0.2, 0.02, 0.165], rot: [0.16, 0, 0], rings: near ? 5 : 4, e: 2.6 });
    if (near) hat(s, INK.hat2).blob({ at: [0, BAND + 0.212, -0.04], r: [0.03, 0.018, 0.03], rings: 4 });
  },
  capBack: (s, near) => {
    hat(s).blob({ at: [0, BAND - 0.02, -0.02], r: [0.306, 0.235, 0.292], from: 0.02, rings: near ? 7 : 5, rot: [-0.08, 0, 0] });
    hat(s, INK.hat2).blob({ at: [0, BAND - 0.02, -0.33], r: [0.19, 0.02, 0.15], rot: [0.22, 0, 0], rings: near ? 5 : 4, e: 2.6 });
  },
  sunhat: (s, near) => {
    const y = BAND + 0.01;
    hat(s, INK.hat, 0.05).lathe([[0.3, -0.012], [0.53, -0.03], [0.545, -0.018], [0.53, -0.006], [0.3, 0.02], [0.285, 0.03]], { at: [0, y, -0.02], rot: [-0.13, 0, 0] });
    s.lathe([[0.29, 0.0], [0.285, 0.1], [0.235, 0.185], [0.12, 0.215]], { at: [0, y, -0.02], rot: [-0.13, 0, 0] });
    if (near) hat(s, INK.hat2, 0.3).lathe([[0.294, 0.02], [0.3, 0.028], [0.297, 0.072], [0.288, 0.08]], { at: [0, y, -0.02], rot: [-0.13, 0, 0] });
  },
  beret: (s, near) => {
    hat(s, INK.hat, 0).blob({ at: [0.045, BAND + 0.115, -0.03], r: [0.335, 0.105, 0.315], rot: [-0.2, 0, -0.2], rings: near ? 8 : 6 });
    if (near) hat(s, INK.hat, 0).capsule([0.07, BAND + 0.2, -0.04], [0.085, BAND + 0.255, -0.045], 0.014);
  },
  bowler: (s, near) => {
    const o = { at: [0, BAND + 0.0, -0.02] as [number, number, number], rot: [-0.12, 0, 0] as [number, number, number] };
    hat(s, INK.hat, 0.35).lathe([[0.28, -0.014], [0.385, -0.004], [0.4, 0.014], [0.385, 0.024], [0.29, 0.012]], o);
    s.lathe([[0.288, 0.0], [0.292, 0.09], [0.27, 0.17], [0.19, 0.235], [0.08, 0.262], [0, 0.265]], o);
    if (near) hat(s, INK.hat2, 0.4).lathe([[0.292, 0.012], [0.3, 0.018], [0.3, 0.06], [0.292, 0.066]], o);
  },
  hardhat: (s, near) => {
    hat(s, INK.hat, 0.6).blob({ at: [0, BAND - 0.012, -0.02], r: [0.33, 0.25, 0.32], from: 0.0, rings: near ? 7 : 5, rot: [-0.05, 0, 0] });
    s.blob({ at: [0, BAND - 0.0, 0.05], r: [0.335, 0.022, 0.345], rings: 4 });
    if (near) hat(s, INK.hat2, 0.6).tube([[0, BAND + 0.12, 0.262], [0, BAND + 0.235, 0.09], [0, BAND + 0.24, -0.1], [0, BAND + 0.13, -0.29]], 0.026, { flat: 1.5, cap: 1 });
  },
  flatcap: (s, near) => {
    hat(s, INK.hat, 0).blob({ at: [0, BAND + 0.062, 0.0], r: [0.318, 0.12, 0.33], rot: [0.12, 0, 0], rings: near ? 8 : 6, e: 2.3 });
    s.blob({ at: [0, BAND + 0.005, 0.275], r: [0.205, 0.026, 0.105], rot: [0.32, 0, 0], rings: near ? 5 : 4 });
  },
  turban: (s, near) => {
    hat(s, INK.hat, 0.1).blob({ at: [0, BAND + 0.075, -0.04], r: [0.345, 0.185, 0.335], rot: [-0.16, 0, 0.1], rings: near ? 7 : 5 });
    s.blob({ at: [0, BAND + 0.12, -0.03], r: [0.322, 0.18, 0.315], rot: [-0.14, 0, -0.32], rings: near ? 7 : 5 });
    if (near) s.tube([[-0.05, BAND + 0.06, 0.275], [0.0, BAND + 0.19, 0.24]], [0.05, 0.028], { cap: 1 });
  },
  bow: (s, near) => {
    hat(s, INK.hat, 0.4);
    for (const x of [-1, 1]) s.blob({ at: [0.1 + x * 0.085, HY + 0.31, 0.06], r: [0.088, 0.062, 0.035], rot: [0, 0, x * 0.35 - 0.2], rings: near ? 6 : 4 });
    s.blob({ at: [0.1, HY + 0.31, 0.068], r: [0.032, 0.036, 0.036], rings: 4 });
  },
  party: (s, near) => {
    hat(s, INK.hat, 0.4).lathe([[0.125, 0], [0.13, 0.01], [0.13, 0.01], [0.012, 0.29]], { at: [0.05, HY + 0.265, 0.0], rot: [0, 0, -0.18] });
    if (near) hat(s, INK.hat2, 0.2).blob({ at: [0.105, HY + 0.57, 0], r: [0.04, 0.04, 0.04], rings: 5 });
  },
  bucket: (s) => {
    hat(s, INK.hat, 0).lathe([[0.3, 0.01], [0.375, -0.075], [0.385, -0.07], [0.31, 0.035], [0.275, 0.17], [0.262, 0.185], [0.262, 0.185]], { at: [0, BAND + 0.01, -0.02], rot: [-0.1, 0, 0] });
  },
  toque: (s, near) => {
    const o = { at: [0, BAND + 0.0, -0.02] as [number, number, number], rot: [-0.12, 0, 0.05] as [number, number, number] };
    hat(s, INK.light, 0).lathe([[0.285, 0], [0.292, 0.01], [0.285, 0.12], [0.3, 0.13]], o);
    s.blob({ at: [0, BAND + 0.22, -0.05], r: [0.33, 0.13, 0.32], rings: near ? 7 : 5 });
  },
  headphones: (s, near) => {
    hat(s, INK.hat2, 0.5).tube([[0.325, HY + 0.02, -0.02], [0.3, HY + 0.215, -0.02], [0.17, HY + 0.335, -0.02], [0, HY + 0.372, -0.02], [-0.17, HY + 0.335, -0.02], [-0.3, HY + 0.215, -0.02], [-0.325, HY + 0.02, -0.02]], 0.028, { ref: [0, 0, 1], flat: 1, cap: 1 });
    hat(s, INK.hat, 0.4);
    if (near) for (const x of [-1, 1]) s.blob({ at: [x * 0.33, HY - 0.005, -0.012], r: [0.058, 0.108, 0.096], rings: 5 });
  },
  helmet: (s, near) => {
    hat(s, INK.hat, 0.5).blob({ at: [0, BAND + 0.0, -0.03], r: [0.332, 0.255, 0.345], from: 0.0, rings: near ? 8 : 6, rot: [-0.06, 0, 0], e: 2.4 });
    hat(s, INK.hat2, 0.3).tube([[0, BAND + 0.13, 0.27], [0, BAND + 0.262, 0.06], [0, BAND + 0.25, -0.16], [0, BAND + 0.1, -0.35]], [0.02, 0.03, 0.03, 0.02], { flat: 2.2, cap: 1 });
  },
  boater: (s, near) => {
    const o = { at: [0, BAND + 0.012, -0.02] as [number, number, number], rot: [-0.12, 0, 0.06] as [number, number, number] };
    hat(s, INK.hat, 0.1).lathe([[0.28, -0.012], [0.42, -0.012], [0.428, 0], [0.42, 0.012], [0.42, 0.012], [0.28, 0.012]], o);
    s.lathe([[0.262, 0], [0.262, 0.14], [0.255, 0.15], [0.255, 0.15]], o);
    if (near) hat(s, INK.hat2, 0.3).lathe([[0.264, 0.02], [0.27, 0.026], [0.27, 0.078], [0.264, 0.084]], o);
  },
  flowers: (s, near) => {
    const n = near ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const a = -0.9 + (1.8 * i) / (n - 1);
      hat(s, i % 2 ? INK.hat2 : INK.hat, 0.1).blob({ at: [Math.sin(a) * 0.27, HY + 0.2 + 0.05 * Math.cos(a), Math.cos(a) * 0.2], r: [0.065, 0.052, 0.055], rings: near ? 4 : 3 });
    }
  },
};

/** Things held or worn. Hand space: the wrist at the origin, fingers +y, the palm facing +z. */
export const PROPS: Record<string, Maker> = {
  phone: (s, near) => {
    s.on(NODE.handR).ink(INK.prop2, 0.6).box([0.0, 0.085, 0.062], [0.078, 0.155, 0.018], { round: 0.5 });
    if (near) s.ink(INK.light, 0.6).on(NODE.handR), glowBox(s, [0.0, 0.085, 0.0725], [0.064, 0.135, 0.003]);
  },
  coffee: (s, near) => {
    // Upright when the forearm points forward with the thumb up.
    s.on(NODE.a).ink(INK.prop, 0.15).lathe([[0.034, -0.075], [0.036, -0.074], [0.047, 0.06], [0.047, 0.06]]);
    s.ink(INK.prop2, 0.4).lathe([[0.05, 0.058], [0.051, 0.072], [0.044, 0.08], [0.044, 0.08]]);
    if (near) s.ink(INK.prop2, 0.1).lathe([[0.0395, -0.035], [0.043, -0.034], [0.0475, 0.02], [0.044, 0.021]]);
  },
  icecream: (s, near) => {
    s.on(NODE.a).ink(INK.prop2, 0.05).lathe([[0.004, -0.13], [0.043, 0.02]]);
    s.ink(INK.prop, 0.3).blob({ at: [0, 0.05, 0], r: [0.055, 0.052, 0.055], rings: near ? 6 : 4 });
    if (near) s.ink(INK.mouth, 0.5).blob({ at: [0.01, 0.108, 0], r: [0.02, 0.02, 0.02], rings: 4 });
  },
  bag: (s, near) => {
    // A shopping bag hanging from the left hand (its own node hangs plumb).
    s.on(NODE.b).ink(INK.prop, 0.15).box([0, -0.25, 0], [0.26, 0.28, 0.12], { round: 0.12, e: 8 });
    if (near) for (const z of [-1, 1]) s.ink(INK.prop2, 0.2).tube([[-0.06, -0.12, z * 0.045], [-0.035, -0.005, z * 0.01], [0.035, -0.005, z * 0.01], [0.06, -0.12, z * 0.045]], 0.008, { cap: 0 });
  },
  groceries: (s, near) => {
    s.on(NODE.b).ink(INK.prop2, 0).box([0, -0.02, 0], [0.24, 0.28, 0.16], { round: 0.1, e: 8 });
    s.ink(INK.hat2, 0).capsule([0.06, 0.05, 0.01], [0.1, 0.27, 0.0], 0.032);
    if (near) s.ink(INK.sole, 0.2).blob({ at: [-0.05, 0.15, 0.02], r: [0.05, 0.05, 0.05], rings: 5 });
  },
  balloon: (s, near) => {
    s.on(NODE.b).ink(INK.prop, 0.75).blob({ at: [0, 0.98, 0], r: [0.175, 0.21, 0.175], rings: near ? 9 : 6 });
    s.ink(INK.prop, 0.4).lathe([[0.002, 0.765], [0.022, 0.752]]);
    s.ink(INK.light, 0.1).tube([[0, 0, 0], [0.012, 0.38, 0], [0, 0.76, 0]], near ? 0.004 : 0.007, { cap: 0 });
  },
  umbrella: (s, near) => {
    s.on(NODE.b).ink(INK.prop, 0.15).lathe(near ? [[0.5, 0.62], [0.51, 0.625], [0.47, 0.72], [0.33, 0.83], [0.14, 0.89], [0, 0.9]] : [[0.5, 0.62], [0.36, 0.8], [0, 0.9]]);
    s.ink(INK.prop2, 0.3).capsule([0, 0, 0], [0, 0.95, 0], 0.012, 0.012, { cap: 1 });
  },
  cane: (s, near) => {
    s.on(NODE.b).ink(INK.prop2, 0.4).tube([[0, -0.62, 0.02], [0, -0.1, 0], [0, 0.02, 0.0], [0, 0.05, 0.05], [0, 0.02, 0.1]], 0.017, { cap: near ? 2 : 1, ref: [1, 0, 0] });
  },
  whiteCane: (s) => {
    s.on(NODE.b).ink(INK.light, 0.3).capsule([0, -0.4, 0.42], [0, 0.05, 0.0], 0.012, 0.014, { cap: 1 });
    s.ink(INK.hat, 0.3).capsule([0, -0.47, 0.485], [0, -0.4, 0.42], 0.02, 0.013, { cap: 1 });
  },
  backpack: (s, near) => {
    s.on(NODE.chest).ink(INK.prop, 0.1).box([0, 0.73, -0.235], [0.27, 0.32, 0.15], { round: 0.7, e: 4 });
    if (near) {
      s.ink(INK.prop2, 0.1).box([0, 0.67, -0.32], [0.18, 0.13, 0.05], { round: 0.8, e: 4 });
      for (const x of [-1, 1]) s.ink(INK.prop2, 0.1).tube([[x * 0.1, 0.885, -0.15], [x * 0.105, 0.93, -0.02], [x * 0.105, 0.86, 0.15], [x * 0.125, 0.7, 0.165]], 0.021, { flat: 0.5, cap: 0 });
    }
  },
  satchel: (s, near) => {
    s.on(NODE.hips).ink(INK.prop, 0.15).box([0.225, 0.5, 0.02], [0.08, 0.17, 0.23], { round: 0.5, e: 5 });
    if (near) s.on(NODE.chest).ink(INK.prop2, 0.1).tube([[0.2, 0.6, 0.09], [0.06, 0.77, 0.185], [-0.09, 0.9, 0.09], [-0.09, 0.9, -0.09], [0.06, 0.77, -0.185], [0.2, 0.6, -0.09]], 0.014, { flat: 2, cap: 0 });
  },
  bagel: (s, near) => {
    s.on(NODE.a).ink(INK.prop2, 0.25).torus([0, 0.02, 0], 0.045, 0.028, { axis: [0, 0, 1], steps: near ? 10 : 6 });
  },
  newspaper: (s) => {
    s.on(NODE.b).ink(INK.prop, 0).box([0, 0.05, 0], [0.36, 0.27, 0.012], { round: 0.2, e: 8 });
    s.ink(INK.prop2, 0).box([0, 0.14, 0.0075], [0.3, 0.035, 0.004], { round: 0.2, e: 8 });
  },
  camera: (s, near) => {
    s.on(NODE.b).ink(INK.prop2, 0.4).box([0, 0, 0], [0.15, 0.1, 0.07], { round: 0.4, e: 6 });
    if (near) s.ink(INK.hat2, 0.8).lathe([[0.04, 0], [0.04, 0.05], [0.034, 0.055], [0.034, 0.055]], { at: [0, 0, 0.03], rot: [PI / 2, 0, 0] });
  },
  sign: (s) => {
    // A hand-made sign: a card on a stick. Its face is painted from the sign atlas.
    s.on(NODE.b).ink(INK.prop2, 0.05).slab([0, 0.02, -0.018], [0.032, 0.62, 0.022]);
    s.ink(INK.prop, 0.02).slab([0, 0.47, 0], [0.62, 0.42, 0.016]);
    signFace(s, [0, 0.47, 0.0095], [0.6, 0.4]);
  },
  card: (s) => {
    // The same without the stick, held up in both hands.
    s.on(NODE.b).ink(INK.prop, 0.02).slab([0, 0.0, 0], [0.62, 0.42, 0.016]);
    signFace(s, [0, 0.0, 0.0095], [0.6, 0.4]);
  },
  carrier: (s, near) => {
    // A baby on the front, mostly a hat.
    s.on(NODE.chest).ink(INK.prop, 0.05).blob({ at: [0, 0.7, 0.2], r: [0.125, 0.14, 0.095], rings: near ? 6 : 4 });
    s.ink(INK.skin, 0.2).blob({ at: [0, 0.845, 0.225], r: [0.085, 0.08, 0.08], rings: near ? 6 : 4 });
    if (near) s.ink(INK.prop2, 0.05).blob({ at: [0, 0.87, 0.218], r: [0.092, 0.075, 0.088], from: 0.0, rings: 5 });
  },
  baguette: (s, near) => {
    s.on(NODE.b).ink(INK.prop2, 0.15).capsule([0, -0.18, 0], [0, 0.42, 0], 0.036, 0.032, { cap: near ? 2 : 1 });
  },
  bouquet: (s, near) => {
    s.on(NODE.a).ink(INK.prop2, 0.05).lathe([[0.014, -0.14], [0.085, 0.09]]);
    const n = near ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2;
      s.ink(i % 2 ? INK.prop : INK.mouth, 0.1).blob({ at: [Math.sin(a) * 0.048, 0.13, Math.cos(a) * 0.048], r: [0.046, 0.042, 0.046], rings: near ? 4 : 3 });
    }
  },
  foamHand: (s, near) => {
    // A giant foam hand, open for a five.
    s.on(NODE.handR).ink(INK.prop, 0.05).blob({ at: [0, 0.17, 0.0], r: [0.13, 0.15, 0.055], rings: near ? 6 : 4, e: 2.6 });
    for (const [x, a, l] of near ? ([[-0.085, 0.3, 0.16], [0, 0, 0.19], [0.085, -0.3, 0.16]] as const) : ([[-0.07, 0.25, 0.16], [0.07, -0.25, 0.16]] as const)) {
      s.capsule([x, 0.28, 0], [x - Math.sin(a) * l, 0.28 + Math.cos(a) * l, 0], 0.042, 0.04, { cap: near ? 2 : 1 });
    }
  },
};

/** A tube whose rings hang on nodes of their own: a leash from a hand to a collar. */
function leash(s: Shape, nodesOf: number[]): void {
  const from = s.mark;
  s.ink(INK.prop2, 0.2).tube(nodesOf.map((_, i) => [0, 0, i * 1e-3] as const), 0.009, { cap: 0 });
  // Rings: a flat end, one for each point (the ends twice, as creases), a flat end.
  const n = s.rings.length - from;
  for (let i = 0; i < n; i++) {
    const at = Math.round(((i - 1.5) / (n - 4)) * (nodesOf.length - 1));
    const r = s.rings[from + i];
    r.style = { ...r.style, node: nodesOf[Math.min(nodesOf.length - 1, Math.max(0, at))] };
  }
}

/** A dog: the body on the hips, the head on the head, legs on the hands and feet, the tail on `a`. */
function dog(s: Shape, o: { long: number; high: number; fat: number; head: number; snout: number; ears: 'flop' | 'up'; tail: number; fluff?: number }): void {
  const y = o.high;
  s.on(NODE.hips).ink(INK.skin, 0.2).blob({ at: [0, y, 0], r: [o.fat, o.fat * 0.96, o.long], rot: [0, 0, 0], rings: 7, e: 2.4 });
  s.ink(INK.prop, 0.3).lathe([[o.fat * 0.72, -0.016], [o.fat * 0.76, 0], [o.fat * 0.72, 0.016]], { at: [0, y + o.fat * 0.62, o.long * 0.86], rot: [0.75, 0, 0] });
  const legs = [NODE.handL, NODE.handR, NODE.footL, NODE.footR];
  for (let i = 0; i < 4; i++) s.on(legs[i]).ink(i < 2 ? INK.top : INK.skin, 0.15).capsule([0, 0, 0], [0, -y + o.fat * 0.55, 0.012], 0.032 + o.fat * 0.1, 0.038 + o.fat * 0.1, { cap: 1 });
  const h = o.head;
  s.on(NODE.head).ink(INK.skin, 0.2).blob({ at: [0, h * 0.7, h * 0.35], r: [h, h * 0.95, h * 0.95], rings: 6, e: 2.3 });
  s.ink(INK.top, 0.2).blob({ at: [0, h * 0.42, h * 0.35 + o.snout], r: [h * 0.52, h * 0.42, h * 0.6], rings: 4 });
  s.ink(INK.line, 0.9).blob({ at: [0, h * 0.66, h * 0.8 + o.snout * 1.1], r: [h * 0.2, h * 0.15, h * 0.14], rings: 3 });
  for (const x of [-1, 1]) {
    s.ink(INK.line, 0.9).blob({ at: [x * h * 0.42, h * 0.98, h * 1.17], r: [h * 0.13, h * 0.17, h * 0.08], rings: 3 });
    if (o.ears === 'flop') s.ink(INK.top, 0.1).blob({ at: [x * h * 1.02, h * 0.72, h * 0.2], r: [h * 0.18, h * 0.62, h * 0.4], rot: [0, 0, x * 0.16], rings: 4 });
    else s.ink(INK.top, 0.1).blob({ at: [x * h * 0.62, h * 1.62, h * 0.2], r: [h * 0.3, h * 0.46, h * 0.16], rot: [0, 0, x * -0.2], rings: 4 });
  }
  s.on(NODE.a).ink(INK.top, 0.15).capsule([0, 0, 0], [0, o.tail, -o.tail * 0.55], 0.026, 0.034 + (o.fluff ?? 0), { cap: 1 });
}

/** The dogs' measurements (m): half length and height of the body's middle, its girth, the head, the tail. */
export const DOGS = {
  dogRound: { long: 0.21, high: 0.2, fat: 0.135, head: 0.115, tail: 0.1 },
  dogSausage: { long: 0.36, high: 0.155, fat: 0.095, head: 0.092, tail: 0.16 },
  dogBig: { long: 0.36, high: 0.42, fat: 0.17, head: 0.14, tail: 0.24 },
} as const;

/** Big things. Each has its feet at y = 0 of its node (`c`), except what is said otherwise. */
export const EXTRAS: Record<string, Maker> = {
  pram: (s) => {
    s.on(NODE.c).ink(INK.prop, 0.35).blob({ at: [0, 0.56, 0], r: [0.19, 0.2, 0.33], from: -1, to: 0.05, rings: 5, e: 2.8 });
    s.ink(INK.prop2, 0.25).blob({ at: [0, 0.57, 0.1], r: [0.2, 0.26, 0.25], rot: [0.5, 0, 0], from: 0.02, rings: 5, e: 2.6 });
    // Whoever is in there, mostly a bonnet.
    s.ink(INK.light, 0.1).blob({ at: [0, 0.6, -0.1], r: [0.105, 0.1, 0.1], rings: 5 });
    s.ink(INK.skin, 0.3).blob({ at: [0, 0.605, -0.135], r: [0.08, 0.078, 0.085], rings: 4 });
    for (const x of [-1, 1]) s.ink(INK.line, 0.5).capsule([x * 0.15, 0.5, -0.22], [x * 0.15, 0.78, -0.47], 0.013, 0.013, { cap: 0 });
    s.ink(INK.line, 0.4).capsule([-0.17, 0.78, -0.47], [0.17, 0.78, -0.47], 0.022, 0.022, { cap: 0 });
    // Springs and wheels.
    for (const x of [-1, 1]) {
      s.ink(INK.sole, 0.5).tube([[x * 0.15, 0.115, 0.2], [x * 0.13, 0.4, 0.0], [x * 0.15, 0.115, -0.2]], 0.014, { cap: 0, ref: [1, 0, 0] });
      for (const z of [-1, 1]) s.ink(INK.line, 0.4).capsule([x * 0.155, 0.118, z * 0.2], [x * 0.195, 0.118, z * 0.2], 0.12, 0.12, { cap: 0 });
    }
  },
  wheelchair: (s) => {
    s.on(NODE.c).ink(INK.prop, 0.3).box([0, 0.36, -0.02], [0.42, 0.07, 0.4], { round: 0.6, e: 6 });
    s.box([0, 0.6, -0.235], [0.4, 0.42, 0.05], { round: 0.5, e: 6 });
    s.ink(INK.prop2, 0.5).box([0, 0.1, 0.36], [0.3, 0.025, 0.14], { round: 0.5, e: 5 });
    for (const x of [-1, 1]) {
      s.on(NODE.d).ink(INK.line, 0.35).torus([x * 0.28, 0, 0], 0.272, 0.021, { axis: [1, 0, 0], steps: 16 });
      s.ink(INK.prop, 0.5).capsule([x * 0.268, 0, 0], [x * 0.292, 0, 0], 0.235, 0.235, { cap: 0 });
    }
    s.on(NODE.c).ink(INK.line, 0.4).capsule([-0.15, 0.07, 0.27], [0.15, 0.07, 0.27], 0.07, 0.07, { cap: 0 });
  },
  rollator: (s) => {
    s.on(NODE.c).ink(INK.prop, 0.4);
    for (const x of [-1, 1]) s.tube([[x * 0.2, 0.08, 0.22], [x * 0.19, 0.5, 0.06], [x * 0.17, 0.77, -0.02], [x * 0.17, 0.79, -0.14]], 0.017, { cap: 1, ref: [1, 0, 0] });
    s.ink(INK.prop2, 0.2).box([0, 0.46, 0.07], [0.34, 0.2, 0.16], { round: 0.35, e: 6 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) s.ink(INK.line, 0.4).capsule([x * 0.18, 0.08, 0.06 + z * 0.17], [x * 0.225, 0.08, 0.06 + z * 0.17], 0.08, 0.08, { cap: 0 });
  },
  crate: (s) => {
    // Half a metre of somebody else's vegetables, turned over.
    s.on(NODE.c).ink(INK.prop2, 0.05).box([0, 0.22, 0], [0.52, 0.44, 0.44], { round: 0.08, e: 12 });
    for (const y of [0.1, 0.25, 0.4]) s.ink(INK.prop, 0.05).box([0, y, 0], [0.55, 0.085, 0.47], { round: 0.15, e: 12 });
  },
  guitar: (s) => {
    s.on(NODE.chest).ink(INK.prop2, 0.6).blob({ at: [-0.09, 0.62, 0.235], r: [0.15, 0.13, 0.05], rot: [0, 0, 0.35], rings: 5, e: 2.2 });
    s.blob({ at: [0.05, 0.68, 0.235], r: [0.11, 0.1, 0.048], rot: [0, 0, 0.35], rings: 5, e: 2.2 });
    s.ink(INK.line, 0.3).blob({ at: [0.0, 0.655, 0.284], r: [0.036, 0.036, 0.004], rings: 4 });
    s.ink(INK.hair, 0.4).capsule([0.1, 0.7, 0.262], [0.43, 0.83, 0.25], 0.021, 0.018, { cap: 1 });
    s.ink(INK.prop, 0.4).box([0.46, 0.843, 0.25], [0.1, 0.055, 0.026], { rot: [0, 0, 0.37], round: 0.4, e: 6 });
    s.ink(INK.prop, 0.2).tube([[-0.2, 0.62, 0.18], [-0.16, 0.84, 0.13], [0.02, 0.93, 0.0], [0.13, 0.86, -0.13]], 0.014, { flat: 1.8, cap: 0 });
  },
  blanket: (s) => {
    s.on(NODE.c).ink(INK.prop, 0).box([0, 0.012, 0], [1.9, 0.02, 1.5], { round: 0.02, e: 14 });
    s.ink(INK.light, 0).box([0, 0.018, 0], [1.9, 0.02, 0.28], { round: 0.02, e: 14 });
    s.box([0.35, 0.016, 0], [0.28, 0.02, 1.5], { round: 0.02, e: 14 });
    s.ink(INK.prop2, 0.1).box([-0.45, 0.14, 0.3], [0.36, 0.22, 0.26], { round: 0.25, e: 7 });
    s.ink(INK.mouth, 0.5).blob({ at: [0.2, 0.09, -0.35], r: [0.13, 0.1, 0.13], rings: 5 });
  },
  dogRound: (s) => {
    dog(s, { ...DOGS.dogRound, snout: 0.07, ears: 'up', fluff: 0.012 });
    leash(s, [NODE.e, NODE.g, NODE.f]);
  },
  dogSausage: (s) => {
    dog(s, { ...DOGS.dogSausage, snout: 0.1, ears: 'flop' });
    leash(s, [NODE.e, NODE.g, NODE.f]);
  },
  dogBig: (s) => {
    dog(s, { ...DOGS.dogBig, snout: 0.11, ears: 'flop', fluff: 0.03 });
    leash(s, [NODE.e, NODE.g, NODE.f]);
  },
};

function glowBox(s: Shape, at: [number, number, number], size: [number, number, number]): void {
  const from = s.mark;
  s.box(at, size, { round: 0.1, e: 10 });
  for (let i = from; i < s.rings.length; i++) s.rings[i].style = { ...s.rings[i].style, mode: MODE.glow };
}

function signFace(s: Shape, at: [number, number, number], size: [number, number]): void {
  const from = s.mark;
  s.ink(INK.prop, 0.02).slab(at, [size[0], size[1], 0.002]);
  for (let i = from; i < s.rings.length; i++) s.rings[i].style = { ...s.rings[i].style, mode: MODE.sign };
}

const names = {
  hair: Object.keys(HAIR),
  hat: Object.keys(HATS),
  prop: Object.keys(PROPS),
  extra: Object.keys(EXTRAS),
};

/** The wardrobe number of a style (0 is none). */
export function styleId(slot: SlotName, name: string): number {
  const i = names[slot].indexOf(name);
  if (i < 0) throw new Error(`wardrobe: no ${slot} "${name}"`);
  return i + 1;
}

export interface Wardrobe {
  texture: DataTexture;
  /** Texel column where a slot's grid starts, for a level of detail. */
  column(slot: SlotName, lod: Lod): number;
}

/** Pack a list of makers into grids; `fill` writes one row. */
export function bakeRow(data: Float32Array, width: number, row: number, column: number, segments: number, rings: number, make: (s: Shape) => void, detail: number, label: string, swell = 1): void {
  const s = new Shape(detail);
  make(s);
  if (swell !== 1) for (const r of s.rings) if (r.e < 4) for (const k of ['ux', 'uy', 'uz', 'vx', 'vy', 'vz'] as const) r[k] *= swell;
  if (s.rings.length > rings) throw new Error(`wardrobe: ${label} has ${s.rings.length} rings, the grid has ${rings}`);
  const g = s.bake(segments);
  for (let r = 0; r < rings; r++) {
    const src = Math.min(r, g.rings - 1);
    const st = g.style[src];
    const code = (st.node & 15) + (st.ink & 15) * 16 + (st.mode ?? 0) * 256;
    // Gloss in tenths, plus the baked darkness in the fraction.
    const tone = Math.round(st.gloss * 10) + Math.min(0.98, st.ao * 0.98);
    for (let k = 0; k < segments; k++) {
      const o = (src * segments + k) * 3;
      const t = (row * width + column + (r * segments + k) * 2) * 4;
      // Rings to spare collapse onto the last point.
      const spare = r >= g.rings;
      const p = spare ? (g.rings - 1) * segments * 3 : o;
      data[t] = g.pos[p];
      data[t + 1] = g.pos[p + 1];
      data[t + 2] = g.pos[p + 2];
      data[t + 3] = code;
      data[t + 4] = g.nrm[o];
      data[t + 5] = g.nrm[o + 1];
      data[t + 6] = g.nrm[o + 2];
      data[t + 7] = tone;
    }
  }
}

let shared: Wardrobe | null = null;

/** The wardrobe texture, baked once (a few milliseconds). */
export function wardrobe(): Wardrobe {
  if (shared) return shared;
  const columns = new Map<string, number>();
  let width = 0;
  for (const slot of Object.keys(SLOT_GRID) as SlotName[]) {
    for (const lod of LODS) {
      // Big things have one level of detail.
      if (slot === 'extra' && lod > 0) {
        columns.set(`extra${lod}`, columns.get('extra0')!);
        continue;
      }
      columns.set(`${slot}${lod}`, width);
      width += SLOT_GRID[slot][lod][0] * SLOT_GRID[slot][lod][1] * 2;
    }
  }
  const rows = 1 + Math.max(...Object.values(names).map((n) => n.length));
  const data = new Float32Array(width * rows * 4);
  const makers: Record<SlotName, Record<string, Maker>> = { hair: HAIR, hat: HATS, prop: PROPS, extra: EXTRAS };
  for (const slot of Object.keys(SLOT_GRID) as SlotName[]) {
    names[slot].forEach((name, i) => {
      for (const lod of LODS) {
        if (slot === 'extra' && lod > 0) continue;
        const [segments, rings] = SLOT_GRID[slot][lod];
        // Hair and hats sit close to the skull: with few sides they are drawn round the outside of the circle, not inside it, or the head would show through.
        // With few rings as well, a little further out still.
        const swell = slot === 'hair' || slot === 'hat' ? (lod === 0 ? 1.012 : (lod === 1 ? 1 : 1.035) / Math.cos(PI / segments)) : 1;
        const make = (s: Shape): void => {
          makers[slot][name](s, lod === 0);
          if (lod === 2) s.thin(rings);
        };
        bakeRow(data, width, i + 1, columns.get(`${slot}${lod}`)!, segments, rings, make, lod === 0 ? 1 : 0.62, `${slot} "${name}" (lod ${lod})`, swell);
      }
    });
  }
  const texture = new DataTexture(data, width, rows, RGBAFormat, FloatType);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.needsUpdate = true;
  shared = { texture, column: (slot, lod) => columns.get(`${slot}${lod}`)! };
  return shared;
}

export const STYLES = names;
