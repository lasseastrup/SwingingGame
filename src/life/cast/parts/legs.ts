/**
 * Car With Legs. Full stop. A low blue coupé that has had its wheels covered up and stands, two
 * metres higher than it needs to, on a pair of legs it is very pleased with. It is always in a pose,
 * and always just about to be in another one. Sunglasses; behind them, when it forgets itself, a
 * pair of perfectly friendly headlights.
 *
 * Not a person, so not a `Human`: the body is one stiff shell (node chest, its origin in the middle
 * of the belly), a leg is a hose bent over a knee, brows and lip are hoses as well. The pose is kept
 * in the person's channels all the same, so that moods and springs are everybody's: a hand's
 * (out, up, ahead, turn, pitch, knee) are a foot's here.
 */
import type { ActorOptions } from '../../../contracts/story';
import type { Part, Player } from '../player';
import type { Model, ModelSource, Troupe } from '../troupe';
import { drift, ease, mood, relax, snap, type Cue } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { MODE, PuppetGeometryBuilder } from '../puppet/geometry';
import { INK, LIMB, NODE, PRINT } from '../puppet/layout';
import { baseLook, writeLook } from '../puppet/look';
import { LEGS_PLATE, signCell } from '../../crowd/signs';
import { P, POSE_SIZE, bodyPoint, hangNode, nodePoint, setNode, stretchNode, writeFace, writeHose, writeMisc, writeNode, writeStance, type Point } from '../puppet/rig';
import { Shape, curve, type V3 } from '../puppet/shape';
import { attach } from './kit';

const { sin, cos, max, min, abs, hypot, sqrt, PI, floor } = Math;

/** The belly over the ground, standing; each half of a leg; the ankle over the sole. */
const BELLY = 2.02;
const BONE = 0.965;
const ANKLE = 0.13;
/** Where the legs begin, from the middle of the belly. */
const HIP: V3 = [0.235, 0.03, -0.04];
/** The front of it: where the glasses rest, the middle of the eyes, the mouth. */
const NOSE: V3 = [0, 0.395, 1.415];
const EYE: V3 = [0.3, 0.375, 1.33];
const LIP: V3 = [0, 0.165, 1.5];
const ROOF = 0.885;
/** The sole that is held up to be met. */
const SOLE: V3 = [0, 0, 0.12];

// ---------------------------------------------------------------------------------------------
// The coachwork

function body(b: PuppetGeometryBuilder, near: boolean): void {
  const s = new Shape(1).on(NODE.chest).ink(INK.top, 0.95);
  // Low and long; the bonnet falls away in front, the tail behind.
  s.hull(near
    ? [[-1.45, 0.335, 0.3, 0.06, 2.4], [-1.43, 0.332, 0.42, 0.105, 2.5], [-1.37, 0.325, 0.54, 0.155, 2.7], [-1.24, 0.312, 0.625, 0.195, 2.9], [-1.0, 0.295, 0.675, 0.228, 3.1], [-0.6, 0.278, 0.7, 0.25, 3.3], [-0.2, 0.27, 0.695, 0.256, 3.4], [0.2, 0.268, 0.69, 0.253, 3.4], [0.6, 0.27, 0.69, 0.242, 3.3], [0.92, 0.276, 0.675, 0.226, 3.2], [1.16, 0.283, 0.635, 0.204, 3], [1.32, 0.288, 0.56, 0.175, 2.8], [1.41, 0.29, 0.455, 0.135, 2.6], [1.45, 0.29, 0.32, 0.085, 2.4]]
    : [[-1.45, 0.335, 0.3, 0.06, 2.4], [-1.35, 0.32, 0.56, 0.16, 2.8], [-0.9, 0.29, 0.685, 0.236, 3.2], [0, 0.27, 0.692, 0.255, 3.4], [0.9, 0.276, 0.675, 0.226, 3.2], [1.34, 0.288, 0.54, 0.17, 2.8], [1.45, 0.29, 0.32, 0.08, 2.4]]);
  // The cabin: a drop of water that knows where it is going.
  s.hull(near
    ? [[-1.24, 0.47, 0.24, 0.035, 2.2], [-1.12, 0.48, 0.38, 0.1, 2.3], [-0.94, 0.49, 0.47, 0.185, 2.4], [-0.72, 0.5, 0.52, 0.268, 2.5], [-0.46, 0.5, 0.545, 0.34, 2.6], [-0.2, 0.5, 0.55, 0.38, 2.6], [0.0, 0.5, 0.545, 0.38, 2.6], [0.16, 0.5, 0.53, 0.345, 2.5], [0.32, 0.5, 0.51, 0.265, 2.5], [0.46, 0.49, 0.48, 0.17, 2.4], [0.58, 0.48, 0.43, 0.07, 2.3]]
    : [[-1.24, 0.47, 0.24, 0.04, 2.2], [-0.94, 0.49, 0.47, 0.185, 2.4], [-0.46, 0.5, 0.545, 0.34, 2.6], [0.0, 0.5, 0.545, 0.38, 2.6], [0.32, 0.5, 0.51, 0.265, 2.5], [0.58, 0.48, 0.43, 0.07, 2.3]]);
  // Wings, closed over where the wheels were.
  for (const x of [-1, 1]) {
    s.hull(near
      ? [[0.18, 0.3, 0.02, 0.05, 2.2], [0.3, 0.3, 0.075, 0.13, 2.3], [0.5, 0.295, 0.13, 0.205, 2.4], [0.72, 0.285, 0.16, 0.25, 2.5], [0.95, 0.28, 0.168, 0.258, 2.5], [1.15, 0.285, 0.155, 0.23, 2.5], [1.3, 0.295, 0.12, 0.175, 2.4], [1.38, 0.3, 0.07, 0.1, 2.2]]
      : [[0.2, 0.3, 0.02, 0.05, 2.2], [0.5, 0.295, 0.13, 0.205, 2.4], [0.95, 0.28, 0.168, 0.258, 2.5], [1.38, 0.3, 0.07, 0.1, 2.2]], { at: [x * 0.575, 0, 0] });
    s.hull(near
      ? [[-1.42, 0.33, 0.05, 0.07, 2.2], [-1.33, 0.322, 0.11, 0.15, 2.3], [-1.17, 0.31, 0.16, 0.22, 2.4], [-0.95, 0.295, 0.185, 0.265, 2.5], [-0.72, 0.29, 0.18, 0.262, 2.5], [-0.5, 0.29, 0.145, 0.22, 2.4], [-0.3, 0.295, 0.085, 0.14, 2.3], [-0.16, 0.3, 0.025, 0.05, 2.2]]
      : [[-1.42, 0.33, 0.05, 0.07, 2.2], [-1.17, 0.31, 0.16, 0.22, 2.4], [-0.78, 0.292, 0.184, 0.264, 2.5], [-0.16, 0.3, 0.025, 0.05, 2.2]], { at: [x * 0.57, 0, 0] });
  }
  b.shape(s, near ? 34 : 12, MODE.top);

  const t = new Shape(1).on(NODE.chest);
  // Discs, so that nobody need ask where the wheels are. There are none.
  for (const x of [-1, 1]) {
    for (const [z, out] of [[0.93, 0.742], [-0.86, 0.754]] as const) {
      t.ink(INK.light, 0.95).lathe(near ? [[0.142, -0.02], [0.142, 0.004], [0.126, 0.016], [0.112, 0.012], [0.1, 0.012]] : [[0.142, -0.02], [0.12, 0.014]], { at: [x * out, 0.17, z], rot: [0, 0, -x * PI / 2] });
      if (near) {
        t.ink(INK.top, 0.95).lathe([[0.098, 0.006], [0.092, 0.017], [0.05, 0.026], [0.044, 0.024]], { at: [x * out, 0.17, z], rot: [0, 0, -x * PI / 2] });
        t.ink(INK.light, 0.95).blob({ at: [x * (out + 0.02), 0.17, z], r: [0.022, 0.044, 0.044], rings: 6 });
      }
    }
    // Where a leg leaves the house.
    t.ink(INK.light, 0.95).torus([x * HIP[0], 0.022, HIP[2]], 0.142, 0.026, { steps: near ? 22 : 8 });
    if (near) {
      t.ink(INK.top, 0.95).blob({ at: [x * 0.665, 0.62, 0.36], r: [0.075, 0.05, 0.042], rings: 7, e: 2.4 });
      t.capsule([x * 0.55, 0.55, 0.38], [x * 0.64, 0.61, 0.365], 0.014, 0.012);
      t.ink(INK.prop2, 0.9).blob({ at: [x * 0.668, 0.621, 0.326], r: [0.062, 0.038, 0.012], rings: 5, e: 2.4 });
      t.ink(INK.light, 0.95).tube(curve([[x * 0.695, 0.418, -0.4], [x * 0.722, 0.426, -0.33], [x * 0.72, 0.424, -0.26], [x * 0.69, 0.414, -0.2]], 2), 0.012, { cap: 2 });
      t.lathe([[0.03, -0.12], [0.034, -0.02], [0.034, 0], [0.026, 0.002]], { at: [x * 0.24, 0.115, -1.43], rot: [-PI / 2, 0, 0] });
      t.ink(INK.line, 0.2).lathe([[0.024, 0], [0.024, 0.004]], { at: [x * 0.24, 0.115, -1.433], rot: [-PI / 2, 0, 0] });
    }
    // Tail lamps: narrowed.
    t.ink(INK.prop, 0.8).blob({ at: [x * 0.4, 0.375, -1.385], r: [0.17, 0.032, 0.05], rot: [0, x * -0.42, x * 0.06], rings: near ? 7 : 4, e: 2.6 });
  }
  // The bumper is the jaw: it wraps round the corners, being a wide smile's, and its overriders are the dimples.
  const bar: V3[] = [[-0.665, 0.172, 1.04], [-0.632, 0.165, 1.26], [-0.505, 0.158, 1.39], [-0.27, 0.154, 1.443], [0, 0.153, 1.455], [0.27, 0.154, 1.443], [0.505, 0.158, 1.39], [0.632, 0.165, 1.26], [0.665, 0.172, 1.04]];
  t.ink(INK.sole, 0.8).tube(near ? curve(bar, 2) : bar, near ? [0.04, 0.054, 0.063, 0.069, 0.073, 0.076, 0.078, 0.079, 0.079, 0.079, 0.078, 0.076, 0.073, 0.069, 0.063, 0.054, 0.04] : [0.045, 0.065, 0.074, 0.079, 0.08, 0.079, 0.074, 0.065, 0.045], { cap: near ? 3 : 1, e: 2.5, flat: 0.7, ref: [0, 1, 0] });
  for (const x of [-1, 1]) {
    t.ink(INK.light, 0.95).blob({ at: [x * 0.375, 0.158, 1.455], r: [0.036, 0.108, 0.05], rot: [0, x * 0.2, 0], rings: near ? 9 : 4, e: 2.4 });
  }
  if (near) {
    // The mascot on the bonnet: one leg, kicking.
    t.ink(INK.light, 0.95).tube(curve([[0, 0.505, 1.02], [0, 0.575, 1.045], [0, 0.605, 1.1], [0, 0.6, 1.17], [0, 0.625, 1.235]], 2), [0.03, 0.026, 0.023, 0.021, 0.019, 0.016, 0.014, 0.012, 0.011], { cap: 2 });
    t.blob({ at: [0, 0.645, 1.247], r: [0.014, 0.034, 0.015], rot: [-0.25, 0, 0], rings: 6 });
  }
  t.ink(INK.light, 0.95).tube([[-0.5, 0.2, -1.36], [0, 0.2, -1.44], [0.5, 0.2, -1.36]], 0.04, { cap: near ? 2 : 1 });
  b.shape(t, near ? 18 : 7);

  // Headlights: seldom seen, and then with their guard down.
  const e = new Shape(1).on(NODE.chest);
  for (const x of [-1, 1]) {
    if (near) e.ink(INK.sole, 0.9).torus([x * EYE[0], EYE[1], EYE[2] + 0.03], 0.142, 0.019, { axis: [x * 0.16, 0.06, 1], steps: 20 });
    e.ink(INK.hat, 0.95).blob({ at: [x * EYE[0], EYE[1], EYE[2]], r: [0.138, 0.13, 0.115], rot: [-0.05, x * 0.16, 0], rings: near ? 13 : 5 });
    e.on(NODE.c).ink(INK.top, 0.95).blob({ at: [x * EYE[0], 0, 0], r: [0.146, 0.139, 0.124], rings: near ? 7 : 4, from: 0.02 });
    e.on(NODE.b).ink(INK.line, 0.95).blob({ at: [x * EYE[0], 0, 0.095], r: [0.062, 0.071, 0.034], rings: near ? 8 : 4 });
    if (near) e.ink(INK.hat, 0.95).blob({ at: [x * EYE[0] + 0.024, 0.03, 0.124], r: [0.019, 0.022, 0.01], rings: 5 });
    e.on(NODE.chest);
  }
  b.shape(e, near ? 18 : 7);
}

/** One size, very dark, and one glint each. */
function glasses(b: PuppetGeometryBuilder, near: boolean): void {
  const s = new Shape(1).on(NODE.a).ink(INK.hat2, 0.95);
  for (const x of [-1, 1]) {
    const at: V3 = [x * 0.315, -0.012, 0.028];
    const rot: V3 = [-0.06, x * 0.27, x * -0.045];
    s.ink(INK.hat2, 0.95).hull(near
      ? [[-0.02, 0, 0.262, 0.112, 3.2], [-0.004, 0, 0.276, 0.124, 3.2], [0.012, 0, 0.27, 0.119, 3.2], [0.03, 0, 0.246, 0.102, 3], [0.044, 0, 0.19, 0.072, 2.7], [0.05, 0, 0.1, 0.034, 2.4]]
      : [[-0.02, 0, 0.27, 0.12, 3.2], [0.03, 0, 0.25, 0.104, 3]], { at, rot });
    // The arms of them go back along the wings. (Those are the only arms here.)
    s.tube([[x * 0.565, 0.035, -0.045], [x * 0.7, 0.045, -0.2], [x * 0.765, 0.04, -0.46], [x * 0.765, 0.0, -0.62]], near ? [0.034, 0.03, 0.026, 0.02] : [0.036, 0.026], { cap: 1, flat: 0.6, ref: [0, 1, 0] });
    if (near) {
      // What there is to be seen in them: a window, twice.
      s.ink(INK.prop2, 0.9);
      for (const [u, w] of [[-0.115, 0.036], [-0.04, 0.0125]] as const) s.hull([[0, 0, w, 0.066, 6], [0.004, 0, w * 0.92, 0.063, 6]], { at: [at[0] + u * cos(rot[1]), at[1] + 0.014, at[2] + 0.0475 - u * sin(rot[1])], rot: [-0.09, rot[1], -0.42] });
    }
  }
  s.ink(INK.hat2, 0.95).tube([[-0.09, 0.045, 0.055], [0, 0.058, 0.066], [0.09, 0.045, 0.055]], near ? 0.027 : 0.03, { cap: 1 });
  b.shape(s, near ? 24 : 8);
  if (!near) return;
  // Ting.
  const star = new Shape(1).on(NODE.f).ink(INK.hat, 0);
  for (const [x, y] of [[0.02, 0.17], [0.17, 0.02], [0.042, 0.042]] as const) star.blob({ at: [0, 0, 0], r: [x, y, 0.012], rings: 6, e: 1.4 });
  b.shape(star, 10, MODE.glow);
}

/** Good shoes: two colours, one owner. */
function shoes(b: PuppetGeometryBuilder, near: boolean): void {
  const s = new Shape(1);
  for (const node of [NODE.footL, NODE.footR]) {
    s.on(node);
    s.ink(INK.shoe, 0.75).hull(near
      ? [[-0.185, 0.115, 0.035, 0.03, 2.2], [-0.17, 0.118, 0.066, 0.062, 2.2], [-0.12, 0.122, 0.088, 0.084, 2.3], [-0.05, 0.12, 0.093, 0.087, 2.3], [0.03, 0.108, 0.095, 0.076, 2.3], [0.12, 0.092, 0.102, 0.06, 2.4], [0.22, 0.081, 0.107, 0.05, 2.4], [0.31, 0.075, 0.1, 0.044, 2.3], [0.38, 0.068, 0.076, 0.034, 2.2], [0.412, 0.062, 0.04, 0.02, 2]]
      : [[-0.18, 0.115, 0.05, 0.05, 2.2], [-0.05, 0.118, 0.093, 0.087, 2.3], [0.2, 0.08, 0.107, 0.05, 2.4], [0.41, 0.062, 0.045, 0.022, 2]]);
    s.ink(INK.sole, 0.3).lathe([[0.97, 0.016], [1.035, 0.02], [1.035, 0.038], [0.98, 0.044]], { at: [0, 0, 0.115], sx: 0.104, sz: 0.3, e: 2.35 });
    s.ink(INK.bottom, 0.4).box([0, 0.013, -0.1], [0.155, 0.026, 0.15], { round: 0.5, e: 3 });
    if (!near) continue;
    // Toe cap, heel, and a tongue under the laces.
    s.ink(INK.bottom, 0.85).hull([[0.235, 0.0815, 0.1085, 0.0515, 2.4], [0.26, 0.0795, 0.1085, 0.0505, 2.4], [0.315, 0.0757, 0.102, 0.0455, 2.3], [0.383, 0.0685, 0.0775, 0.0355, 2.2], [0.415, 0.0625, 0.0415, 0.0215, 2]]);
    s.hull([[-0.189, 0.115, 0.036, 0.031, 2.2], [-0.173, 0.1185, 0.0675, 0.0632, 2.2], [-0.122, 0.1225, 0.0895, 0.0855, 2.3], [-0.1, 0.1225, 0.091, 0.0865, 2.3]]);
    for (const z of [0.045, 0.09, 0.135]) s.ink(INK.bottom, 0.4).tube([[-0.044, 0.171 - (z - 0.045) * 0.24, z], [0, 0.189 - (z - 0.045) * 0.27, z + 0.006], [0.044, 0.171 - (z - 0.045) * 0.24, z]], 0.0075, { cap: 1 });
  }
  b.shape(s, near ? 18 : 7);
}

function build(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  body(b, near);
  glasses(b, near);
  shoes(b, near);
  // The legs, the subject of two films: a crease down the front, a turn-up, and a little sock.
  for (const limb of [LIMB.legL, LIMB.legR]) {
    b.free(limb, near ? 18 : 6, near
      ? [[0, 0.112], [0.05, 0.121], [0.12, 0.124], [0.2, 0.121], [0.28, 0.114], [0.36, 0.105], [0.43, 0.097], [0.48, 0.095], [0.52, 0.0945], [0.57, 0.0905], [0.63, 0.0895], [0.7, 0.087], [0.77, 0.081], [0.84, 0.073], [0.885, 0.069], [0.89, 0.083], [0.9, 0.0855], [0.932, 0.087], [0.94, 0.084], [0.942, 0.06]]
      : [[0, 0.115], [0.2, 0.12], [0.48, 0.095], [0.7, 0.087], [0.89, 0.074], [0.94, 0.086]], INK.bottom, MODE.plain, 0.35);
    b.free(limb, near ? 14 : 5, near ? [[0.93, 0.055], [0.95, 0.0535], [0.985, 0.054], [1, 0.055]] : [[0.93, 0.055], [1, 0.055]], INK.hair, MODE.plain, 0.15);
  }
  // Brows, the lip, and an aerial that hears everything.
  for (const limb of [LIMB.a, LIMB.b]) b.free(limb, near ? 9 : 4, near ? [[0, 0], [0.006, 0.5], [0.025, 0.8], [0.07, 0.98], [0.2, 1.08], [0.4, 1.06], [0.6, 0.94], [0.78, 0.74], [0.92, 0.5], [0.985, 0.28], [1, 0]] : [[0, 0.8], [0.4, 1], [1, 0.4]], INK.bottom, MODE.plain, 0.5);
  b.free(LIMB.armL, near ? 8 : 4, near ? [[0, 0], [0.008, 0.6], [0.03, 0.92], [0.12, 1], [0.35, 1], [0.6, 1], [0.85, 1], [0.97, 0.92], [0.992, 0.6], [1, 0]] : [[0, 1], [0.5, 1], [1, 1]], INK.line, MODE.plain, 0.3);
  b.free(LIMB.armR, near ? 6 : 3, near ? [[0, 0.013], [0.3, 0.0095], [0.7, 0.007], [0.955, 0.006], [0.96, 0.016], [0.975, 0.023], [0.99, 0.018], [1, 0]] : [[0, 0.012], [0.95, 0.008], [0.975, 0.024], [1, 0]], INK.light, MODE.plain, 0.8);
  // The mouth, when it is open: teeth, as one expects, and all of them.
  const m = new Shape(1).on(NODE.d);
  m.ink(INK.mouth, 0.2).blob({ at: [0, -0.5, 0], r: [1, 0.62, 0.35], rings: near ? 9 : 4, e: 2.3 });
  if (near) {
    m.ink(INK.palm, 0.3).blob({ at: [0, -0.78, 0.13], r: [0.62, 0.3, 0.27], rings: 6 });
    m.ink(INK.hat, 0.9).blob({ at: [0, -0.2, 0.12], r: [0.86, 0.24, 0.27], rings: 6, e: 2.8 });
  }
  b.shape(m, near ? 16 : 6);
  if (near) {
    // It says what everybody is thinking.
    const plate = new Shape(1).on(NODE.e).ink(INK.hat, 0.4).slab([0, 0, 0], [0.62, 0.42, 0.03]);
    b.shape(plate, 4, MODE.sign);
  }
  return b.build(instances);
}

export const LEGS: ModelSource = { key: 'legs', build };

// ---------------------------------------------------------------------------------------------
// How it stands about

const target = new Float32Array(POSE_SIZE);
const hose = new Float64Array(12);
const a: Point = { x: 0, y: 0, z: 0 };
const c0: Point = { x: 0, y: 0, z: 0 };

/** A foot: out from the middle, up, ahead; toes down (+) or up; turned out; how far the knee goes out with it. */
function foot(p: Float32Array, left: boolean, out: number, up: number, ahead: number, pitch = 0, turn = 0.12, knee = 0.15): void {
  const h = left ? P.lx : P.rx;
  p[h] = out;
  p[h + 1] = up;
  p[h + 2] = ahead;
  p[h + 3] = turn;
  p[h + 4] = pitch;
  p[h + 12] = knee;
}

/** Standing on the toes of a foot whose heel is this far up. */
const tiptoe = (up: number): [number, number] => [up, Math.asin(min(0.9, up / 0.36))];

type Stance = (p: Float32Array, t: number) => void;

/** Hips to one side, the other knee loose: every fashion plate there has ever been. `s` 1: weight on its left. */
function contrapposto(p: Float32Array, s: number, t: number): void {
  const l = s > 0;
  p[P.hipX] = 0.13 * s;
  p[P.hipY] = -0.035;
  p[P.hipRoll] = -0.085 * s;
  p[P.hipYaw] = 0.3 * s;
  p[P.hipPitch] = -0.05;
  foot(p, l, 0.13, 0, -0.05, 0, 0.14, 0.05);
  const [u, q] = tiptoe(0.1 + 0.02 * max(0, sin(t * 2.4)));
  foot(p, !l, 0.3, u, 0.2, q, 0.42, 0.55);
}

const POSES: readonly Stance[] = [
  (p, t) => contrapposto(p, 1, t),
  (p, t) => {
    // Ankles crossed. Nothing is holding it up; it does not need holding up.
    p[P.hipX] = -0.07;
    p[P.hipRoll] = 0.06;
    p[P.hipYaw] = -0.36;
    p[P.hipPitch] = -0.1;
    foot(p, false, 0.12, 0, -0.04, 0, 0.1, 0.05);
    const [u, q] = tiptoe(0.13);
    foot(p, true, -0.26, u, 0.2, q, 0.5, 0.3);
    p[P.headRoll] = 0.02 * sin(t);
  },
  (p, t) => contrapposto(p, -1, t),
  (p) => {
    // Over the shoulder.
    p[P.hipX] = 0.06;
    p[P.hipYaw] = 0.72;
    p[P.hipRoll] = -0.05;
    p[P.hipPitch] = -0.09;
    foot(p, true, 0.12, 0, 0.16, 0, 0.3, 0.1);
    const [u, q] = tiptoe(0.15);
    foot(p, false, 0.2, u, -0.28, q, 0.1, 0.15);
    p[P.browL] += 0.5;
  },
];

/** From pose to pose; each is held as long as it takes to be seen. */
function lounge(p: Float32Array, c: Cue, every = 4.4): void {
  const u = c.clock / every + c.seed * 4;
  const n = floor(u);
  const k = u - n;
  POSES[n % POSES.length](p, c.clock);
  // On arriving there: the nose goes up a little, and the glasses settle.
  const land = k < 0.16 ? sin((k / 0.16) * PI) : 0;
  p[P.hipY] -= 0.07 * land;
  p[P.hipPitch] += 0.05 * land;
  p[P.extraB] = k > 0.12 && k < 0.24 ? 1.3 : 0;
  p[P.browH] += 0.35 * (k > 0.3 && k < 0.42 ? sin(((k - 0.3) / 0.12) * PI) : 0);
}

type Act = (p: Float32Array, c: Cue, me: Strider, pl: Player) => void;

/** The legs hang from it and tread the air, in time, like the ladies in the bathing caps. */
const swim: Act = (p, c) => {
  const w = c.clock * 1.7 + c.seed * 9;
  p[P.pitch] = 0.1 * sin(w * 0.37);
  p[P.roll] = 0.14 * sin(w * 0.29 + 1);
  p[P.hipPitch] = -0.06 + 0.07 * sin(w * 0.8);
  foot(p, true, 0.22 + 0.06 * sin(w), 0.36 + 0.24 * sin(w), 0.42 * cos(w), 0.75 + 0.3 * sin(w + 1), 0.15, 0.3);
  foot(p, false, 0.22 - 0.06 * sin(w), 0.36 - 0.24 * sin(w), -0.42 * cos(w), 0.75 - 0.3 * sin(w + 1), 0.15, 0.3);
};

const acts: Record<string, Act> = {
  idle(p, c) {
    lounge(p, c);
  },
  handsOnHips(p, c) {
    // The hands are implied.
    const s = sin(c.clock * 0.8);
    p[P.hipX] = 0.05 * s;
    p[P.hipY] = -0.07;
    p[P.hipPitch] = -0.17;
    p[P.hipYaw] = 0.1 * s;
    p[P.hipRoll] = -0.04 * s;
    foot(p, true, 0.47, 0, 0.02, 0, 0.42, 0.45);
    foot(p, false, 0.47, 0, 0.02, 0, 0.42, 0.45);
    p[P.browL] = 0.5;
    p[P.curve] = 1;
  },
  talk(p, c) {
    lounge(p, c, 5.6);
    const s = drift(c.clock * 1.3, c.seed);
    p[P.hipYaw] += 0.13 * s;
    p[P.hipPitch] += 0.045 * sin(c.clock * 2.7) - 0.03;
    p[P.hipRoll] += 0.04 * s;
    p[P.browL] += 0.4 * s;
    p[P.open] = 0.12 + 0.34 * abs(sin(c.clock * 5.1) * sin(c.clock * 2.3));
  },
  shrug(p, c) {
    contrapposto(p, 1, 0);
    const k = ease(c.t / 0.25) * (1 - ease((c.t - 1.5) / 0.4));
    p[P.hipX] *= 1 - k;
    p[P.hipYaw] *= 1 - k;
    p[P.hipY] -= 0.2 * k;
    p[P.hipRoll] = -0.085 * (1 - k) + 0.13 * k;
    p[P.hipPitch] -= 0.1 * k;
    foot(p, true, 0.13 + 0.22 * k, 0.08 * k, 0, 0.23 * k, 0.14 + 0.5 * k, 0.05 + 1.1 * k);
    foot(p, false, 0.3 + 0.05 * k, 0.08 * k, 0.2 * (1 - k), 0.23 * k, 0.42 + 0.2 * k, 0.55 + 0.6 * k);
    p[P.browH] = 1.1 * k;
    p[P.browA] = 0.5 * k;
    p[P.curve] = 0.8 - 1.3 * k;
  },
  point(p, c) {
    // It has only the one way of pointing, but there is a lot of it.
    const k = ease(c.t / 0.45);
    const s = sin(c.clock * 1.6);
    p[P.hipX] = 0.16 * k;
    p[P.hipPitch] = -0.12 * k;
    p[P.hipRoll] = -0.06 * k;
    p[P.hipYaw] = 0.16 * k;
    foot(p, true, 0.1, 0, -0.02, 0, 0.2, 0.05);
    foot(p, false, 0.24, (1.42 + 0.05 * s) * k, 1.55 * k, 0.32 * k - 0.1 * s, 0.05, 0.1);
    p[P.browL] = 0.5;
  },
  wave(p, c) {
    const k = ease(c.t / 0.4);
    const w = sin(c.clock * 7);
    p[P.hipX] = 0.16 * k;
    p[P.hipRoll] = -0.12 * k;
    foot(p, true, 0.1, 0, 0, 0, 0.2, 0.05);
    foot(p, false, 1.05 * k, (1.2 + 0.05 * w) * k, 0.5 * k, -0.6 * k, 0.6 * k + 0.4 * w, 0.6);
    p[P.curve] = 1.2;
  },
  highFive(p, c) {
    // High… whatever this is.
    const k = ease(c.t / 0.5);
    p[P.hipX] = 0.15 * k;
    p[P.hipY] = -0.03 * k;
    p[P.hipPitch] = -0.2 * k;
    p[P.hipRoll] = -0.07 * k;
    foot(p, true, 0.1, 0, -0.04, 0, 0.16, 0.05);
    foot(p, false, 0.3, 1.5 * k, 1.16 * k, -1.5 * k, 0.02, 0.4);
    mood(p, 0, 'eager', 0.6);
    p[P.browL] = 0.5;
    p[P.extraA] = 0.35;
  },
  cheer(p, c) {
    // Both heels, in the air, together.
    const u = (c.clock * 0.85) % 1;
    const up = u < 0.62 ? sin((u / 0.62) * PI) : 0;
    const low = u > 0.62 ? sin(((u - 0.62) / 0.38) * PI) : 0;
    const side = floor(c.clock * 0.85) % 2 ? 1 : -1;
    p[P.y] = 0.62 * up;
    p[P.x] = 0.12 * side * up;
    p[P.roll] = 0.1 * side * up;
    p[P.hipY] = -0.3 * low;
    p[P.hipPitch] = -0.2 * up + 0.08 * low;
    const click = up ** 1.5;
    for (const l of [true, false]) {
      const s = l ? 1 : -1;
      foot(p, l, 0.26 - 0.2 * click + 0.75 * click * side * s, 0.75 * click, -0.1 * click, 0.5 * click, 0.3 + 0.4 * low, 0.35 + 0.9 * click + 0.5 * low);
    }
    mood(p, 0, 'joy');
    p[P.lidL] = 0;
    p[P.extraA] = 0.25 * up;
  },
  dance(p, c) {
    // Kick, step, kick, step, and the look that goes with it.
    const b = c.clock * 1.55;
    const n = floor(b);
    const u = b - n;
    const l = n % 2 === 0;
    const kick = u < 0.55 ? sin((u / 0.55) * PI) : 0;
    const s = l ? 1 : -1;
    p[P.hipX] = -0.15 * s;
    p[P.hipRoll] = 0.11 * s * kick;
    p[P.hipY] = -0.1 * abs(sin(b * PI)) + 0.05 * kick;
    p[P.hipPitch] = -0.2 * kick;
    p[P.hipYaw] = 0.3 * s * (0.5 + 0.5 * cos(b * PI));
    foot(p, l, 0.2 + 0.1 * kick, 1.7 * kick, 1.2 * kick, -0.25 * kick, 0.1, 0.2);
    const [h, q] = tiptoe(0.1 * kick);
    foot(p, !l, 0.1, h, 0, q, 0.25, 0.1);
    mood(p, 0, 'smug');
    p[P.open] = 0.35;
    p[P.browL] = 0.5 * s;
  },
  think(p, c) {
    // The glasses come down for this.
    contrapposto(p, -1, 0);
    const k = ease((c.t - 0.5) / 0.4);
    p[P.hipPitch] = 0.1 * k;
    p[P.hipYaw] = -0.1;
    const w = c.clock * 1.9;
    const [u, q] = tiptoe(0.12);
    foot(p, true, 0.34 + 0.07 * sin(w), u, 0.24 + 0.07 * cos(w), q, 0.4, 0.55);
    mood(p, 0, 'neutral');
    p[P.lidU] = 0.05;
    p[P.browH] = 0.75 * k;
    p[P.browL] = 0.2;
    p[P.browA] = 0.4 * k;
    p[P.curve] = 0.1;
    p[P.wide] = 0.7;
    p[P.extraA] = k;
  },
  sit(p, c) {
    // Down on the sill, the legs put somewhere where they can be seen.
    const t = c.clock;
    p[P.hipY] = 0.03 - BELLY;
    p[P.hipZ] = -0.2;
    p[P.hipPitch] = -0.2 + 0.012 * sin(t * 1.1);
    foot(p, true, 0.16, 0.0, 1.66, -1.02 + 0.09 * max(0, sin(t * 2.6)), 0.3, 0.25);
    foot(p, false, -0.02, 0.17, 1.72, -0.98 + 0.14 * sin(t * 1.3), 0.1, 0.12);
    p[P.lidU] = 0.4;
  },
  lookUp(p, c) {
    contrapposto(p, 1, 0);
    const k = ease(c.t / 0.5);
    p[P.hipPitch] = -0.52 * k;
    p[P.hipZ] = 0.1 * k;
    p[P.hipYaw] = 0.12;
    p[P.browH] = 0.7 * k;
    p[P.lidU] = 0;
    p[P.extraA] = 0.6 * k;
    p[P.open] = 0.14 * k;
  },
  bow(p, c) {
    // One behind, one bent, and the nose nearly on the floor.
    const k = ease(c.t / 0.55) * (1 - ease((c.t - 1.9) / 0.55));
    p[P.hipY] = -0.62 * k;
    p[P.hipPitch] = 0.42 * k;
    p[P.hipZ] = -0.1 * k;
    foot(p, true, 0.2, 0, 0.3 * k, 0, 0.3, 0.3);
    const [u, q] = tiptoe(0.2 * k);
    foot(p, false, 0.2 - 0.26 * k, u, -0.72 * k, q, 0.3, 0.3);
    p[P.lidU] = 0.5 + 0.5 * k;
    p[P.curve] = 1;
  },
  facepalm(p, c) {
    // Same as anybody else's, except for what it is done with.
    const k = ease(c.t / 0.4);
    p[P.hipX] = 0.16 * k;
    p[P.hipPitch] = 0.2 * k;
    foot(p, true, 0.1, 0, -0.05, 0, 0.16, 0.05);
    foot(p, false, 0.12, 2.12 * k, 1.62 * k, -1.7 * k, -0.1, 0.9);
    p[P.lidU] = k;
    p[P.browA] = 0.9 * k;
    p[P.curve] = -0.7 * k;
  },
  panic(p, c) {
    const b = c.clock * 4.2;
    const u = b * PI;
    p[P.hipY] = -0.18 + 0.05 * abs(sin(u));
    p[P.hipYaw] = 0.42 * sin(c.clock * 2.6);
    p[P.hipPitch] = -0.12;
    p[P.x] = 0.2 * sin(c.clock * 1.3);
    foot(p, true, 0.22, 0.85 * max(0, sin(u)), 0.12, 0.6 * max(0, sin(u)), 0.2, 0.4);
    foot(p, false, 0.22, 0.85 * max(0, -sin(u)), 0.12, 0.6 * max(0, -sin(u)), 0.2, 0.4);
    mood(p, 0, 'scared');
    p[P.extraA] = 1;
  },
  clap(p, c) {
    // Sole to sole.
    const u = abs(sin(c.clock * 4));
    p[P.hipY] = 0.12 - BELLY;
    p[P.hipZ] = -0.2;
    p[P.hipPitch] = -0.25;
    for (const l of [true, false]) foot(p, l, 0.05 + 0.26 * u, 0.9, 1.2, -1.5, -0.9, 1.2);
    p[P.curve] = 1.1;
  },
  jump(p, c) {
    const u = (c.t % 1.3) / 1.3;
    const fly = u > 0.3 && u < 0.85 ? sin(((u - 0.3) / 0.55) * PI) : 0;
    const low = u <= 0.3 ? sin((u / 0.3) * PI) : u >= 0.85 ? sin(((u - 0.85) / 0.15) * PI) : 0;
    p[P.y] = 1.1 * fly;
    p[P.hipY] = -0.5 * low;
    p[P.hipPitch] = -0.12 * fly;
    foot(p, true, 0.22, 0.75 * fly, 0.95 * fly, -0.2 * fly, 0.1, 0.2 + 0.6 * low);
    foot(p, false, 0.22, 0.85 * fly, -0.95 * fly, 1.1 * fly, 0.1, 0.2 + 0.6 * low);
    p[P.curve] = 1.2;
  },
  faint(p, c) {
    // Slowly, sideways, with an eye to how it will look.
    const k = ease(c.t / 0.9);
    p[P.roll] = -1.46 * k;
    p[P.y] = 0.55 * k;
    foot(p, true, 0.14, 0, -0.05, 0.6 * k, 0.1, 0.05);
    foot(p, false, 0.14, 0.12 * k, 0.4 * k, 0.6 * k, 0.1, 0.3);
    mood(p, 0, 'asleep', k);
    p[P.curve] = 0.2;
    p[P.extraA] = 0.8 * k;
  },
  hug(p, c) {
    // A leg round you is a hug.
    const k = ease(c.t / 0.6);
    p[P.hipX] = 0.1 * k;
    p[P.hipY] = -0.35 * k;
    p[P.hipPitch] = 0.2 * k;
    p[P.hipZ] = 0.2 * k;
    foot(p, true, 0.12, 0, -0.1, 0, 0.2, 0.2);
    foot(p, false, -0.1, 0.95 * k, 1.35 * k, -0.2 * k, 1.2 * k, 1.4);
    mood(p, 0, 'love');
    p[P.extraA] = 0.5 * k;
  },
  float: swim,
  hang: swim,
};
acts.write = acts.phone = acts.holdSign = acts.knit = acts.idle;

/** How much of the looking a gesture leaves it. */
const FREE: Record<string, number> = { sit: 0.7, lookUp: 0.25, bow: 0, faint: 0, facepalm: 0, dance: 0.4, cheer: 0.5, panic: 0.3, point: 0.6 };

export class Strider implements Part {
  readonly tall: number;
  readonly reach: number;
  readonly shade: number;
  readonly push = 13;
  readonly size: number;
  readonly row: number;
  readonly pose = new Float32Array(POSE_SIZE);
  private readonly vel = new Float32Array(POSE_SIZE);
  private readonly model: Model;
  private readonly specs = new Bob(19, 0.32);
  private readonly aerial = new Dangle(7.5, 0.07, 0.25, 0.75);
  private readonly heel = [new Bob(26, 0.8), new Bob(26, 0.8)];

  constructor(o: ActorOptions, private readonly troupe: Troupe) {
    this.size = o.scale ?? 1;
    this.tall = (BELLY + ROOF) * this.size;
    this.reach = 1.6 * this.size;
    this.shade = 0.95 * this.size;
    this.row = troupe.row();
    const look = baseLook();
    look.ink = {
      top: 0x3f8fe0, top2: 0x20305f, bottom: 0x26315f, sole: 0xe9efff, shoe: 0xfbf3e4, hair: 0xff7f66, hat: 0xffffff, hat2: 0x10142c, prop: 0xe0334a, prop2: 0x7f92dc, light: 0xdfe7f5,
      line: 0x10142c, mouth: 0x4a1a2c, palm: 0xe8707c,
    };
    look.prints = [PRINT.coupe, 1, 0, 1];
    look.sign = [...signCell(LEGS_PLATE), 0, 1];
    writeLook(troupe.looks, this.row, look);
    troupe.dressed();
    this.model = troupe.model(LEGS);
  }

  strideOf(v: number): number {
    const u = v / this.size;
    return (1.75 + 0.32 * u) * this.size;
  }

  act(pl: Player, dt: number, cut: boolean): void {
    const { pose } = this;
    const p = target;
    const c = pl.cue;
    p.fill(0);
    p[P.squash] = 1;
    p[P.wide] = 1;
    mood(p, 0, 'smug');
    foot(p, true, 0.2, 0, 0);
    foot(p, false, 0.2, 0, 0);
    const v = pl.v / this.size;
    const g = pl.gesture;
    const afloat = g === 'float' || g === 'hang';
    const going = pl.leap ? 1 : ease((v - 0.05) / 0.4);
    if (going < 1 || afloat) (acts[g] ?? acts.idle)(p, c, this, pl);
    if (going > 0 && !afloat) this.stride(p, pl, v, going);
    else if (pl.shuffle > 0.05 && p[P.hipY] > -0.4) {
      // Turning on the spot, on its toes.
      const w = pl.phase * PI * 2;
      for (const l of [true, false]) {
        const h = l ? P.lx : P.rx;
        p[h + 1] += 0.16 * pl.shuffle * max(0, l ? sin(w) : -sin(w));
      }
    }
    if (pl.heed > 0.01 && !afloat) {
      const k = pl.heed * (FREE[g] ?? 1) * (1 - 0.75 * going);
      p[P.headYaw] = max(-0.6, min(0.6, pl.yaw - 0.5 * p[P.hipYaw])) * k;
      p[P.headPitch] = max(-0.4, min(0.3, pl.pitch * 0.62)) * k;
      p[P.lookX] = max(-1, min(1, (pl.yaw - p[P.headYaw]) * 1.5)) * k;
      p[P.lookY] = max(-1, min(1, -pl.pitch * 0.9)) * k;
    }
    if (pl.speaking) {
      p[P.open] = 0.04 + 0.75 * pl.level;
      p[P.browH] += 0.3 * pl.level;
      p[P.hipPitch] -= 0.05 * pl.level;
    }
    if (pl.landed < 0.4 && dt > 0) p[P.hipY] -= 0.24 * sin(min(1, (pl.landed / 0.4) * 1.3) * PI);

    if (cut) snap(pose, this.vel, p, 0, 0);
    else if (dt > 0) relax(pose, this.vel, p, 0, 0, dt);
    if (going > 0.6) for (const h of [P.lx, P.rx]) for (let i = 0; i < 5; i++) pose[h + i] = p[h + i];
    this.write(pl, dt, cut);
  }

  /** Walking as if somebody were watching, running as if nobody could look away. */
  private stride(p: Float32Array, pl: Player, v: number, k: number): void {
    const run = pl.leap ? 1 : ease((v - 2.6) / 3.4);
    const fast = ease((v - 8) / 16);
    const w = pl.phase * PI * 2;
    if (pl.leap) {
      // Between two roofs: the splits.
      const s = min(1, pl.leap.t / pl.leap.for);
      const open = sin(min(1, s * 1.15) * PI) ** 0.6 || 0;
      const lead = floor(pl.phase * 2) % 2 === 0;
      const end = ease((s - 0.72) / 0.28);
      foot(p, lead, 0.16, 0.95 * open * (1 - end), 0.35 + 1.25 * open * (1 - 0.6 * end), -0.15 * open, 0.05, 0.1);
      foot(p, !lead, 0.16, 1.05 * open + 0.25 * end, -0.35 - 1.3 * open * (1 - 0.7 * end), 1.25 * open + 0.3, 0.05, 0.1);
      p[P.hipPitch] = -0.16 + 0.24 * s;
      p[P.hipYaw] = p[P.hipRoll] = p[P.hipX] = 0;
      p[P.hipY] = -0.12 * open;
      p[P.browH] = 0.6;
      p[P.extraA] = 0.35 * open;
      return;
    }
    const duty = 0.62 - 0.3 * run - 0.08 * fast;
    const reach = (this.strideOf(pl.v) / this.size) * duty;
    for (let i = 0; i < 2; i++) {
      const left = i === 0;
      const u = frac(pl.phase + (left ? 0 : 0.5));
      let z: number, y = 0, pitch = 0;
      if (u < duty) {
        const s = u / duty;
        z = reach * (0.5 - s);
        // Heel first, toe last.
        pitch = s < 0.18 ? -0.3 * (1 - s / 0.18) * (1 - run) : s > 0.62 ? 0.75 * ease((s - 0.62) / 0.38) : 0;
        y = pitch > 0 ? 0.36 * sin(pitch) * 0.9 : 0;
      } else {
        const s = (u - duty) / (1 - duty);
        const back = sin(min(1, s / 0.55) * PI);
        const through = ease((s - 0.12) / 0.78);
        z = reach * (through - 0.5) - 0.34 * run * back + (0.25 + 0.4 * fast) * run * sin(max(0, (s - 0.45) / 0.55) * PI);
        y = 0.24 * (1 - s) ** 2 + (0.15 + 0.62 * run + 0.18 * fast) * sin(s * PI) ** 0.85 + 0.16 * run * back;
        pitch = (0.75 + 0.75 * run) * (1 - ease(s / 0.75)) - 0.36 * ease((s - 0.55) / 0.3);
      }
      const h = left ? P.lx : P.rx;
      // On a line, one in front of the other.
      const out = 0.05 + 0.06 * run;
      p[h] += (out - p[h]) * k;
      p[h + 1] += (y - p[h + 1]) * k;
      p[h + 2] += (z - p[h + 2]) * k;
      p[h + 3] += (0.05 - p[h + 3]) * k;
      p[h + 4] += (pitch - p[h + 4]) * k;
      p[h + 12] += (0.1 - p[h + 12]) * k;
    }
    const step = cos(w * 2 - duty * PI * 2);
    p[P.y] += k * run * (0.1 + 0.05 * fast) * (0.5 - 0.5 * step);
    p[P.hipX] += (0.12 * sin(w) * (1 - run) - p[P.hipX]) * k;
    p[P.hipY] += (-0.06 - 0.09 * run + 0.03 * step * (1 - run) - p[P.hipY]) * k;
    p[P.hipRoll] += (-0.12 * sin(w) * (1 - run) - 0.03 * run * sin(w) - p[P.hipRoll]) * k;
    p[P.hipYaw] += (0.15 * cos(w) * (1 - 0.55 * run) - p[P.hipYaw]) * k;
    p[P.hipPitch] += (-0.06 + 0.17 * run + 0.05 * fast + 0.045 * run * step - p[P.hipPitch]) * k;
    p[P.hipZ] += (0.12 * run - p[P.hipZ]) * k;
    if (pl.gesture === 'panic') {
      mood(p, 0, 'scared', k);
      p[P.extraA] = k;
    } else {
      // No effort. None.
      p[P.browL] = 0.5;
      p[P.open] = 0;
    }
  }

  private write(pl: Player, dt: number, cut: boolean): void {
    const { pose: p, row, size } = this;
    const out = this.troupe.poses;
    const s = pl.stand;
    const k = 1 / size;
    writeStance(out, row, p, 0, size, s);
    setNode(NODE.chest, p[P.hipX], BELLY + p[P.hipY], p[P.hipZ], p[P.hipYaw] + p[P.headYaw], p[P.hipPitch] + p[P.headPitch], p[P.hipRoll] + p[P.headRoll]);
    writeNode(out, row, NODE.chest);
    this.leg(LIMB.legL, NODE.footL, P.lx, 1, this.heel[0], dt, cut);
    this.leg(LIMB.legR, NODE.footR, P.rx, -1, this.heel[1], dt, cut);

    // The glasses: down its nose when it forgets itself, and a hop whenever it lands.
    const down = max(-0.08, p[P.extraA]);
    if (cut) this.specs.set(down);
    const spec = this.specs.step(down, dt);
    const jolt = max(-0.05, min(0.05, -this.vel[P.hipY] * 0.02));
    attach(NODE.a, NODE.chest, NOSE[0], NOSE[1] - 0.165 * spec + max(0, jolt), NOSE[2] + 0.035 + 0.05 * spec, 0, 0.12 * spec, 0.012 * sin(pl.cue.clock * 0.7));
    writeNode(out, row, NODE.a);
    const ting = max(0, p[P.extraB]);
    attach(NODE.f, NODE.a, 0.47, 0.085, 0.075, 0, 0, ting * 0.8, max(0.001, ting));
    writeNode(out, row, NODE.f);
    const lid = min(1, max(0, p[P.lidU] * 0.8 - 0.5 * p[P.pop]));
    const shut = blinkOf(pl.cue.clock, pl.cue.seed);
    attach(NODE.b, NODE.chest, 0.045 * p[P.lookX], EYE[1] + 0.035 * p[P.lookY], EYE[2]);
    attach(NODE.c, NODE.chest, 0, EYE[1], EYE[2], 0, -0.95 + 2.1 * max(lid, shut), 0);
    writeNode(out, row, NODE.b);
    writeNode(out, row, NODE.c);
    for (const x of [1, -1]) this.brow(x);
    this.mouth(p);
    attach(NODE.e, NODE.chest, 0, 0.345, -1.462, PI, 0.1, 0, 0.62);
    writeNode(out, row, NODE.e);

    // The aerial, which feels every step.
    bodyPoint(NODE.chest, 0.4, 0.5, -1.0, c0);
    nodePoint(NODE.chest, 0.43, 1.32, -1.3, a);
    this.aerial.step(a.x, a.y, a.z, s, dt, cut);
    bodyPoint(NODE.chest, 0.43, 1.32, -1.3, a);
    const { l, u, f } = this.aerial;
    const tx = a.x + l * k, ty = a.y + min(0.1, u * k * 0.4) - 0.3 * min(0.6, hypot(l, f) * k) ** 2, tz = a.z + f * k;
    bodyPoint(NODE.chest, 0.405, 0.78, -1.08, a);
    setHose(c0.x, c0.y, c0.z, a.x, a.y, a.z, (a.x + tx) / 2 + (a.x - c0.x) * 0.15, (a.y + ty) / 2 + (a.y - c0.y) * 0.2, (a.z + tz) / 2 + (a.z - c0.z) * 0.15, tx, ty, tz);
    writeHose(out, row, LIMB.armR, hose, 1, 1);
    writeFace(out, row, p, 0);
    writeMisc(out, row, 0.1, 0, 0, 0);

    if (pl.gesture === 'hang') {
      nodePoint(NODE.footL, 0, 0, 0.1, pl.palmAt);
      nodePoint(NODE.footR, 0, 0, 0.1, a);
      pl.palmAt.x = (pl.palmAt.x + a.x) / 2;
      pl.palmAt.y = (pl.palmAt.y + a.y) / 2;
      pl.palmAt.z = (pl.palmAt.z + a.z) / 2;
    } else nodePoint(NODE.footR, SOLE[0], SOLE[1], SOLE[2], pl.palmAt);
    nodePoint(NODE.chest, 0, ROOF, 0, pl.headAt);
  }

  /** A leg from the hip to where the foot is, bent at a knee that knows which way knees go. */
  private leg(limb: number, node: number, h: number, side: number, heel: Bob, dt: number, cut: boolean): void {
    const { pose: p, vel, row } = this;
    const out = this.troupe.poses;
    // A foot that is being put somewhere else is lifted there.
    const moving = min(0.3, hypot(vel[h], vel[h + 2]) * 0.11);
    if (cut) heel.set(0);
    const up = p[h + 1] < 0.35 ? max(0, heel.step(moving, dt)) : 0;
    setNode(node, side * p[h], max(0, p[h + 1]) + up, p[h + 2], side * p[h + 3], p[h + 4] + up * 0.8, 0);
    writeNode(out, row, node);
    bodyPoint(NODE.chest, side * HIP[0], HIP[1], HIP[2], c0);
    bodyPoint(node, 0, ANKLE, -0.055, a);
    const dx = a.x - c0.x, dy = a.y - c0.y, dz = a.z - c0.z;
    const d = hypot(dx, dy, dz) || 1;
    // The way the knee points: ahead, a little out, up when the leg is straight out in front.
    let kx = side * p[h + 12], ky = 0.42, kz = 1;
    const e = (kx * dx + ky * dy + kz * dz) / (d * d);
    kx -= dx * e;
    ky -= dy * e;
    kz -= dz * e;
    const l = hypot(kx, ky, kz) || 1;
    const bend = sqrt(max(0.0009, BONE * BONE - (d * d) / 4)) / l;
    const mx = c0.x + dx / 2 + kx * bend, my = c0.y + dy / 2 + ky * bend, mz = c0.z + dz / 2 + kz * bend;
    const q = 4 / 3;
    setHose(
      c0.x, c0.y, c0.z,
      c0.x + (mx - c0.x) * q, c0.y + (my - c0.y) * q, c0.z + (mz - c0.z) * q,
      a.x + (mx - a.x) * q, a.y + (my - a.y) * q, a.z + (mz - a.z) * q,
      a.x, a.y, a.z,
    );
    // Stretched, it gets thinner.
    const thin = min(1, sqrt((2 * BONE) / max(0.1, d)));
    writeHose(out, row, limb, hose, thin, thin);
  }

  /** A brow over a lens: how high, how it slants, and one always a little more than the other. */
  private brow(x: number): void {
    const p = this.pose;
    const up = 0.052 * p[P.browH] + 0.05 * p[P.browL] * x + 0.05 * p[P.pop];
    const slant = p[P.browA] * 0.05 - 0.028;
    const lift = 0.16 * max(0, p[P.extraA]) * 0.1;
    // On the edge of the bonnet: inner end, two in between, outer end.
    const put = (i: number, bx: number, by: number, bz: number) => {
      bodyPoint(NODE.chest, x * bx, by, bz, a);
      hose[i * 3] = a.x;
      hose[i * 3 + 1] = a.y;
      hose[i * 3 + 2] = a.z;
    };
    const base = 0.548 + up + lift;
    put(0, 0.1, base + slant, 1.425);
    put(1, 0.23, base + 0.052, 1.415);
    put(2, 0.4, base + 0.05, 1.385);
    put(3, 0.54, base - slant - 0.012, 1.295);
    writeHose(this.troupe.poses, this.row, x > 0 ? LIMB.a : LIMB.b, hose, 0.033, 0.033);
  }

  /** The line of the lip on the bumper, higher on one side; under it the mouth, when there is something to say. */
  private mouth(p: Float32Array): void {
    const out = this.troupe.poses;
    const open = min(1.1, max(0, p[P.open]));
    const wide = 0.2 * (0.55 + 0.45 * p[P.wide]) * (1 - 0.4 * p[P.round]);
    const curve = p[P.curve];
    const smirk = curve > 0 ? 0.034 * min(1, curve) * (1 - 0.6 * open) : 0;
    const y = LIP[1] + 0.012 * open;
    const on = (i: number, mx: number, my: number, mz: number) => {
      bodyPoint(NODE.chest, mx, my, mz, a);
      hose[i * 3] = a.x;
      hose[i * 3 + 1] = a.y;
      hose[i * 3 + 2] = a.z;
    };
    const bow = (mx: number) => LIP[2] + 0.018 - 0.26 * mx * mx;
    const c = 0.03 * curve;
    on(0, -wide * 0.92, y + c * 0.6 - smirk * 0.3, bow(wide * 0.92));
    on(1, -wide * 0.36, y - c * 1.25 - smirk * 0.4, bow(wide * 0.36) + 0.006);
    on(2, wide * 0.4, y - c * 1.25, bow(wide * 0.4) + 0.006);
    on(3, wide * 1.06, y + c * 0.9 + smirk, bow(wide * 1.06));
    writeHose(out, this.row, LIMB.armL, hose, 0.0155, 0.0155);
    // Its own size: across, down, and barely proud of the bumper.
    setNode(NODE.d, 0.02, y - c * 0.62 - 0.004, LIP[2] - 0.012, 0, 0, smirk * 1.6);
    stretchNode(NODE.d, wide * 0.88, max(0.001, 0.135 * open), 0.07);
    hangNode(NODE.d, NODE.chest);
    writeNode(out, this.row, NODE.d);
  }

  show(pl: Player, t: Troupe, near: boolean, shadow: boolean, lit: boolean): void {
    t.draw(this.model, this.row, near, shadow, lit);
    if (!lit || !pl.upright || pl.gesture === 'float' || pl.gesture === 'hang') return;
    const up = min(1, (abs(this.pose[P.y]) * this.size) / 1.2 + pl.air);
    const s = pl.stand;
    const low = this.pose[P.hipY] < -1 ? 1.35 : 0.72;
    t.blobs.add(s.x + s.ux * 0.02, s.y + s.uy * 0.02, s.z + s.uz * 0.02, this.shade * low * (1 + 0.35 * up), 0.42 * (1 - 0.8 * up));
  }

  release(t: Troupe): void {
    t.release(this.row);
  }
}

function setHose(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): void {
  hose[0] = ax;
  hose[1] = ay;
  hose[2] = az;
  hose[3] = bx;
  hose[4] = by;
  hose[5] = bz;
  hose[6] = cx;
  hose[7] = cy;
  hose[8] = cz;
  hose[9] = dx;
  hose[10] = dy;
  hose[11] = dz;
}

const frac = (x: number) => x - floor(x);

/** Behind the glasses it blinks like anybody. */
function blinkOf(clock: number, seed: number): number {
  const u = frac(clock / 3.7 + seed * 5) * 3.7;
  return u < 0.16 ? sin((u / 0.16) * PI) : 0;
}
