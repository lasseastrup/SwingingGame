/**
 * The hands' skeleton and their shapes.
 *
 * A cartoon glove has three fingers and a thumb, two joints each. Every bone of a hand shares one rest
 * frame, the palm's: the wrist at the origin, fingers along +z, the back of the hand +y, a right
 * hand's thumb on +x (a left hand is its mirror image). A shape is 15 numbers: for each finger its two
 * curls and its spread, and for the thumb the directions of its two links; shapes blend by blending
 * the numbers, so a hand can be anywhere between a fist and an open palm.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { GloveShape } from '../../contracts/story';
import { type CarRig, HAND, handBone } from './rig';

export interface FingerForm {
  /** The knuckle, in the palm's frame of a right hand. */
  base: Vector3;
  /** How far it points away from +z towards +x at rest (rad). */
  yaw: number;
  /** Lengths of its two links (m) and its radius. */
  l1: number;
  l2: number;
  r: number;
}

/** Index, middle, little. */
export const FINGERS: readonly FingerForm[] = [
  { base: new Vector3(0.069, 0, 0.146), yaw: 0.2, l1: 0.08, l2: 0.07, r: 0.0385 },
  { base: new Vector3(0, 0.005, 0.158), yaw: 0, l1: 0.088, l2: 0.078, r: 0.0405 },
  { base: new Vector3(-0.068, -0.002, 0.142), yaw: -0.22, l1: 0.072, l2: 0.064, r: 0.037 },
];

export const THUMB = {
  base: new Vector3(0.06, -0.016, 0.046),
  dir: new Vector3(0.76, -0.05, 0.65).normalize(),
  l1: 0.072,
  l2: 0.062,
  r: 0.0385,
};

/** The middle of the palm's skin: what lands on a target. */
export const PALM = new Vector3(0, -0.05, 0.1);

export const JOINTS = 15;

export type HandShape = GloveShape | 'relaxed' | 'spread' | 'cling' | 'heart' | 'hold' | 'tray' | 'pinch' | 'claw' | 'hook';

type V3 = readonly [number, number, number];

/** [curl, curl, spread] of the index, middle and little finger; the thumb's two links' directions. */
function shape(i: V3, m: V3, l: V3, t1: V3, t2: V3): Float32Array {
  const a = new Vector3(...t1).normalize();
  const b = new Vector3(...t2).normalize();
  return new Float32Array([...i, ...m, ...l, a.x, a.y, a.z, b.x, b.y, b.z]);
}

export const SHAPES: Readonly<Record<HandShape, Float32Array>> = {
  // An open hand held up for a five: fingers a little apart, a little bent back.
  open: shape([0.02, 0.1, 0.02], [-0.02, 0.08, 0], [0.04, 0.12, -0.02], [0.86, -0.04, 0.5], [0.78, 0.02, 0.62]),
  flat: shape([-0.02, 0.02, -0.17], [-0.03, 0.02, 0], [-0.02, 0.03, 0.19], [0.6, -0.08, 0.8], [0.45, -0.04, 0.9]),
  fist: shape([1.5, 1.75, -0.18], [1.55, 1.8, 0], [1.6, 1.8, 0.2], [0.35, -0.75, 0.55], [-0.8, -0.35, 0.45]),
  grip: shape([1.0, 1.25, -0.12], [1.05, 1.25, 0], [1.1, 1.3, 0.14], [0.55, -0.72, 0.42], [-0.05, -0.75, 0.66]),
  point: shape([-0.04, 0.04, -0.18], [1.55, 1.8, 0], [1.6, 1.8, 0.2], [0.35, -0.75, 0.6], [-0.85, -0.3, 0.45]),
  thumb: shape([1.5, 1.75, -0.18], [1.55, 1.8, 0], [1.6, 1.8, 0.2], [0.98, 0.12, 0.04], [0.96, 0.22, -0.12]),
  peace: shape([-0.05, 0.03, 0.12], [-0.06, 0.03, -0.22], [1.6, 1.8, 0.2], [0.3, -0.8, 0.5], [-0.9, -0.25, 0.35]),
  // At ease: each finger a little more curled than the last.
  relaxed: shape([0.28, 0.42, -0.06], [0.42, 0.55, 0], [0.58, 0.7, 0.08], [0.68, -0.38, 0.64], [0.45, -0.42, 0.8]),
  // As wide as it goes, fingers bent back: jazz.
  spread: shape([-0.16, 0.02, 0.24], [-0.2, 0.02, 0], [-0.16, 0.02, -0.26], [0.98, 0.08, 0.16], [0.96, 0.16, 0.2]),
  // Flat on a wall with the fingertips dug in.
  cling: shape([0.12, 0.42, 0.14], [0.1, 0.4, 0], [0.14, 0.45, -0.16], [0.9, -0.2, 0.36], [0.8, -0.42, 0.42]),
  // Half a heart: the other hand is the other half.
  heart: shape([0.5, 1.0, -0.16], [0.52, 1.0, 0], [0.55, 1.02, 0.18], [0.5, -0.84, 0.18], [0.3, -0.92, 0.26]),
  // Round a stick or a cone.
  hold: shape([0.95, 1.15, -0.1], [0.98, 1.2, 0], [1.02, 1.25, 0.12], [0.2, -0.9, 0.38], [-0.55, -0.62, 0.55]),
  // Under a tray: palm flat, fingers bent back a little.
  tray: shape([-0.16, 0.12, 0.1], [-0.18, 0.12, 0], [-0.15, 0.14, -0.12], [0.92, -0.06, 0.38], [0.85, -0.12, 0.5]),
  // Finger and thumb meet, the rest fan out.
  pinch: shape([0.85, 0.75, -0.08], [0.3, 0.3, 0], [0.12, 0.2, -0.06], [0.52, -0.62, 0.6], [0.25, -0.5, 0.83]),
  claw: shape([0.45, 0.95, 0.06], [0.45, 0.95, 0], [0.48, 1.0, -0.06], [0.7, -0.6, 0.4], [0.35, -0.75, 0.56]),
  // Over a bumper: hooked fingers, the thumb left out of it.
  hook: shape([1.0, 1.35, -0.14], [1.0, 1.35, 0], [1.02, 1.4, 0.16], [0.85, -0.3, 0.42], [0.62, -0.42, 0.66]),
};

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const q = new Quaternion();
const qb = new Quaternion();
const p = new Vector3();
const j = new Vector3();
const a = new Vector3();
const one = new Vector3(1, 1, 1);
const local = new Matrix4();
const link = new Matrix4();
const QYAW = FINGERS.map((f) => new Quaternion().setFromAxisAngle(Y, -f.yaw));

/** link = turn by `r` about the point `at` (both given for a right hand; mirrored for a left one). */
function hinge(r: Quaternion, at: Vector3, left: boolean): Matrix4 {
  if (left) {
    r.y = -r.y;
    r.z = -r.z;
    p.set(-at.x, at.y, at.z);
  } else p.copy(at);
  j.copy(p).applyQuaternion(r);
  return local.compose(p.sub(j), r, one);
}

/**
 * Write a hand's ten bones. `palm` is the palm's frame (to the car's), its scale included; `joints`
 * the shape. `cuff` turns the cuff on the wrist (null: straight on).
 */
export function writeHand(rig: CarRig, left: boolean, palm: Matrix4, joints: ArrayLike<number>, cuff: Quaternion | null = null): void {
  const b = handBone(left);
  rig.set(b + HAND.palm, palm);
  rig.set(b + HAND.cuff, cuff === null ? palm : link.multiplyMatrices(palm, local.makeRotationFromQuaternion(cuff)));
  for (let k = 0; k < 3; k++) {
    const f = FINGERS[k];
    const o = k * 3;
    // About the knuckle: out by the spread, then down towards the palm.
    q.setFromAxisAngle(Y, f.yaw + joints[o + 2]).multiply(qb.setFromAxisAngle(X, joints[o])).multiply(QYAW[k]);
    link.multiplyMatrices(palm, hinge(q, f.base, left));
    rig.set(b + HAND.finger0 + 2 * k, link);
    // About the middle joint, where it is at rest.
    a.set(f.base.x + Math.sin(f.yaw) * f.l1, f.base.y, f.base.z + Math.cos(f.yaw) * f.l1);
    q.copy(QYAW[k]).invert().multiply(qb.setFromAxisAngle(X, joints[o + 1])).multiply(QYAW[k]);
    link.multiply(hinge(q, a, left));
    rig.set(b + HAND.finger0b + 2 * k, link);
  }
  const T = THUMB;
  a.set(joints[9], joints[10], joints[11]);
  if (a.lengthSq() < 1e-6) a.copy(T.dir);
  q.setFromUnitVectors(T.dir, a.normalize());
  qb.copy(q).invert();
  link.multiplyMatrices(palm, hinge(q, T.base, left));
  rig.set(b + HAND.thumb, link);
  a.set(joints[12], joints[13], joints[14]);
  if (a.lengthSq() < 1e-6) a.copy(T.dir);
  a.normalize().applyQuaternion(qb);
  q.setFromUnitVectors(T.dir, a);
  a.copy(T.base).addScaledVector(T.dir, T.l1);
  link.multiply(hinge(q, a, left));
  rig.set(b + HAND.thumbB, link);
}

/** Fold a hand away: nothing of it is drawn. */
export function hideHand(rig: CarRig, left: boolean): void {
  const b = handBone(left);
  for (let i = 0; i < HAND.count; i++) rig.hide(b + i);
}

/** Blend `from` towards a shape: out = out·(1−t) + shape·t. */
export function blendShape(out: Float32Array, to: ArrayLike<number>, t: number): Float32Array {
  for (let i = 0; i < JOINTS; i++) out[i] += (to[i] - out[i]) * t;
  return out;
}
