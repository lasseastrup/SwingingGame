/**
 * The car's measurements: where its wheels, shoulders, eyes, mouth and exhaust are. The clay, the rig,
 * the pose, the arms and the effects all measure from these, so the car keeps its proportions in one
 * place. Its looks are in hero/ (body.ts models it, glsl.ts paints it).
 *
 * The car's own frame: x to its left, y up, z forward (so x = y × z, the frame `FrameState` uses:
 * left = up × forward), origin on the ground under the middle of the car. About 2.6 m long, 1.45 m
 * wide, 1.4 m to the roof, on wheels of 0.33 m.
 */
import * as THREE from 'three';

/** Colours (sRGB) that others than the paint shop want: the effects, and the arms' first maroon. */
export const CAR_COLORS = {
  orange: 0xff9500,
  cream: 0xfff0d0,
  cherry: 0xc01c30,
  maroon: 0x8e3a4c,
  /** What the eyes glow at night (headlights). */
  glow: 0xfff3c0,
} as const;

/** Measurements of the car (m, car frame). */
export const CAR = {
  length: 2.62,
  width: 1.48,
  height: 1.40,
  wheelRadius: 0.33,
  wheelWidth: 0.26,
  /** Wheel centres: ±x, and ±z for the front and rear axles. */
  wheelX: 0.6,
  wheelZ: 0.775,
  /** The body's middle, where it turns in the air and squashes about. */
  centreY: 0.72,
  /** Where the body squashes from: the axles' height. */
  pivotY: 0.33,
  /** Inside the side windows, where the arms come from (±x). */
  shoulder: new THREE.Vector3(0.5, 1.02, 0.02),
  /** An arm's thickness (radius) at rest. */
  armRadius: 0.062,
  /** The eyes' centres (±x): the headlights' lenses, their radius, and how far they bulge out. */
  eye: new THREE.Vector3(0.452, 0.668, 1.194),
  eyeRadius: 0.178,
  eyeDepth: 0.075,
  /** The mouth's centre, and the badge over it. */
  mouth: { x: 0, y: 0.468, z: 1.24 },
  badge: { y: 0.652, r: 0.056 },
  /** The tail lamps' centres (±x). */
  tail: { x: 0.485, y: 0.668, z: -1.214, r: 0.122 },
  /** The number plate: where its top edge hangs, and its half-size. */
  plate: { y: 0.585, z: -1.2, half: { x: 0.18, y: 0.078 } },
  /** The exhaust's mouth (x is the car's left). */
  exhaust: new THREE.Vector3(-0.38, 0.17, -1.37),
} as const;
