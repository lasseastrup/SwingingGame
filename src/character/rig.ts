/**
 * The hero's skeleton (DESIGN §10): plain transforms for the pelvis, two spine joints, neck, head,
 * shoulders, elbows, wrists, hips, knees and ankles.
 *
 * **Model space** is the hero standing on the ground at the origin: +Y up the body, +Z the way the
 * hero faces, +X the hero's *left* (Y × Z). Every joint's rest rotation is the identity, so a bone's
 * local frame starts out aligned with model space; limb bones point down their −Y axis, the foot
 * forward along +Z. A pose is a rotation and position per joint in the frame of the character's
 * root (planet-local metres), solved by `pose.ts`.
 */
import { Vector3 } from 'three';

export const JOINT_NAMES = [
  'pelvis',
  'spine1',
  'spine2',
  'neck',
  'head',
  'shoulderL',
  'elbowL',
  'wristL',
  'shoulderR',
  'elbowR',
  'wristR',
  'hipL',
  'kneeL',
  'ankleL',
  'hipR',
  'kneeR',
  'ankleR',
] as const;

export type JointName = (typeof JOINT_NAMES)[number];

/** Joint indices. */
export const J = {
  pelvis: 0,
  spine1: 1,
  spine2: 2,
  neck: 3,
  head: 4,
  shoulderL: 5,
  elbowL: 6,
  wristL: 7,
  shoulderR: 8,
  elbowR: 9,
  wristR: 10,
  hipL: 11,
  kneeL: 12,
  ankleL: 13,
  hipR: 14,
  kneeR: 15,
  ankleR: 16,
} as const satisfies Record<JointName, number>;

export const JOINT_COUNT = JOINT_NAMES.length;

/** Parent of each joint (−1 for the pelvis, the root). */
export const PARENT: readonly number[] = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15];

/** Body measurements in metres (a 1.8 m hero with a slightly big, toy-like head). */
export const DIM = {
  /** Height of the pelvis joint above the soles when standing straight. */
  pelvisHeight: 0.975,
  /** Hip joints relative to the pelvis joint. */
  hipX: 0.095,
  hipY: -0.05,
  thigh: 0.42,
  shin: 0.42,
  /** Ankle joint above the sole. */
  ankleHeight: 0.085,
  /** Shoulder joints relative to the chest (spine2) joint. */
  shoulderX: 0.185,
  shoulderY: 0.165,
  upperArm: 0.28,
  forearm: 0.255,
  /** Wrist to the middle of the grip. */
  grip: 0.07,
  /** Wrist to fingertips. */
  hand: 0.1,
  /** Centre of mass relative to the pelvis joint (model axes). The snapshot's `position` is this point. */
  comY: 0.025,
  height: 1.8,
} as const;

/** Each joint's offset from its parent in the rest pose (model axes). */
export const REST_OFFSET: readonly Vector3[] = [
  new Vector3(0, DIM.pelvisHeight, 0), // pelvis: from the ground point
  new Vector3(0, 0.1, -0.01), // spine1
  new Vector3(0, 0.19, -0.01), // spine2 (chest)
  new Vector3(0, 0.205, 0), // neck
  new Vector3(0, 0.085, 0.02), // head
  new Vector3(DIM.shoulderX, DIM.shoulderY, 0), // shoulderL
  new Vector3(0, -DIM.upperArm, 0), // elbowL
  new Vector3(0, -DIM.forearm, 0), // wristL
  new Vector3(-DIM.shoulderX, DIM.shoulderY, 0), // shoulderR
  new Vector3(0, -DIM.upperArm, 0), // elbowR
  new Vector3(0, -DIM.forearm, 0), // wristR
  new Vector3(DIM.hipX, DIM.hipY, 0), // hipL
  new Vector3(0, -DIM.thigh, 0), // kneeL
  new Vector3(0, -DIM.shin, 0), // ankleL
  new Vector3(-DIM.hipX, DIM.hipY, 0), // hipR
  new Vector3(0, -DIM.thigh, 0), // kneeR
  new Vector3(0, -DIM.shin, 0), // ankleR
];

/** Rest positions of the joints in model space (feet on the ground at the origin). */
export function restPositions(): Vector3[] {
  const out: Vector3[] = [];
  for (let j = 0; j < JOINT_COUNT; j++) {
    const p = REST_OFFSET[j].clone();
    if (PARENT[j] >= 0) p.add(out[PARENT[j]]);
    out.push(p);
  }
  return out;
}

/** The limbs, each a two-bone chain: root joint, middle joint, end joint, and its side (+1 left, −1 right). */
export const LIMBS = [
  { name: 'armL', root: J.shoulderL, mid: J.elbowL, end: J.wristL, side: 1, base: J.spine2, l1: DIM.upperArm, l2: DIM.forearm },
  { name: 'armR', root: J.shoulderR, mid: J.elbowR, end: J.wristR, side: -1, base: J.spine2, l1: DIM.upperArm, l2: DIM.forearm },
  { name: 'legL', root: J.hipL, mid: J.kneeL, end: J.ankleL, side: 1, base: J.pelvis, l1: DIM.thigh, l2: DIM.shin },
  { name: 'legR', root: J.hipR, mid: J.kneeR, end: J.ankleR, side: -1, base: J.pelvis, l1: DIM.thigh, l2: DIM.shin },
] as const;

export const ARM_L = 0;
export const ARM_R = 1;
export const LEG_L = 2;
export const LEG_R = 3;

/** Number of scarf links (verlet points after the knot). */
export const SCARF_LINKS = 10;
/** Length of each scarf link (m): the tail is about 1.2 m long. */
export const SCARF_LINK_LENGTH = 0.12;
