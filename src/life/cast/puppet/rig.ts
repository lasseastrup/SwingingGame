/**
 * The puppet's skeleton: a pose is eighty numbers, and this turns them into the puppet's row of the
 * pose texture (layout.ts): node matrices, the hoses' control points, the face.
 *
 * Everything here is plain arithmetic on typed arrays, about a microsecond a puppet, and it is the
 * only place that knows where a hand is: `palm` is read off the same numbers the shader draws.
 *
 * Angles: + yaw turns to the puppet's left, + pitch leans forward (a head looks down), + roll
 * leans to its right. A hand's x is how far *out* from the middle of the body it is, and its yaw,
 * roll and twist are mirrored for the left, so the same numbers on both sides make a symmetrical
 * pose. A hand at rest hangs with pitch π; at pitch 0 its fingers point up and its palm forward.
 */
import { LIMB, NODE, NODE_COUNT, POSE_TEXELS, REST, T_FACE, T_HANDS, T_LIMBS, T_MISC, T_NODES, T_ROOT, T_SKIRT } from './layout';
import { hypot } from './hypot';

/** Channels of a pose. */
export const P = {
  /** The whole puppet: offset (m, body space), turn, and squash (1 = none, more is taller). */
  x: 0, y: 1, z: 2, yaw: 3, pitch: 4, roll: 5, squash: 6,
  /** Hips (offset and angles), chest against the hips, head against the chest. */
  hipX: 7, hipY: 8, hipZ: 9, hipYaw: 10, hipPitch: 11, hipRoll: 12,
  cheYaw: 13, chePitch: 14, cheRoll: 15,
  headYaw: 16, headPitch: 17, headRoll: 18, neck: 19,
  /** Left hand (chest space): out, up, forward; yaw, pitch, roll, twist; fingers; size; elbow. */
  lx: 20, ly: 21, lz: 22, lYaw: 23, lPitch: 24, lRoll: 25, lTwist: 26,
  lSpread: 27, lIndex: 28, lCurl: 29, lThumb: 30, lSize: 31, lBow: 32, lDrop: 33,
  /** Right hand: the same, 14 further on. */
  rx: 34, ry: 35, rz: 36, rYaw: 37, rPitch: 38, rRoll: 39, rTwist: 40,
  rSpread: 41, rIndex: 42, rCurl: 43, rThumb: 44, rSize: 45, rBow: 46, rDrop: 47,
  /** Feet (body space): out, up, forward, pitch (+ toes down), turn out. */
  flx: 48, fly: 49, flz: 50, flPitch: 51, flYaw: 52,
  frx: 53, fry: 54, frz: 55, frPitch: 56, frYaw: 57,
  /** The face: see face.glsl.ts. */
  lookX: 58, lookY: 59, lidU: 60, lidL: 61,
  browH: 62, browA: 63, browL: 64, pop: 65,
  open: 66, curve: 67, wide: 68, round: 69,
  blush: 70, teeth: 71, tongue: 72, dizzy: 73,
  /** Skirt sway and flare. */
  swayX: 74, swayZ: 75, flare: 76, skirtUp: 77,
  /** Two free channels (hat lift, prop angle …). */
  extraA: 78, extraB: 79,
} as const;

export const POSE_SIZE = 80;
/** The left hand's channels plus this are the right hand's. */
export const HAND_STRIDE = P.rx - P.lx;
export const FOOT_STRIDE = P.frx - P.flx;

/** What the CPU needs to know about a puppet's build. */
export interface Build {
  /** Metres per body-space metre (a child is about 0.68). */
  scale: number;
  /** Extra leg length and trunk length (m), and arm length factor. */
  legs: number;
  trunk: number;
  arms: number;
  chest: number;
  hips: number;
  headW: number;
  headH: number;
  headD: number;
  armR: number;
  legR: number;
  /** How much wider cloth is than what is in it, and how far down the hose it goes (0–1). */
  sleeve: number;
  sleeveCut: number;
  trouser: number;
  trouserCut: number;
  handSize: number;
  shoeSize: number;
}

export const DEFAULT_BUILD: Build = {
  scale: 1, legs: 0, trunk: 0, arms: 1, chest: 1, hips: 1, headW: 1, headH: 1, headD: 1,
  armR: 0.037, legR: 0.05, sleeve: 1.3, sleeveCut: 0.36, trouser: 1.34, trouserCut: 0.86, handSize: 1.15, shoeSize: 1.24,
};

/** Where a puppet stands: feet and an orthonormal frame, in the mesh's space. */
export interface Stand {
  x: number;
  y: number;
  z: number;
  /** left */
  lx: number;
  ly: number;
  lz: number;
  /** up */
  ux: number;
  uy: number;
  uz: number;
  /** forward */
  fx: number;
  fy: number;
  fz: number;
}

export function newStand(): Stand {
  return { x: 0, y: 0, z: 0, lx: 1, ly: 0, lz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: 1 };
}

/** Node matrices of the puppet being written (row-major 3 × 4, node space to body space). */
export const nodes = new Float64Array(NODE_COUNT * 12);
/** The root matrix of the puppet being written (body space to mesh space). */
export const root = new Float64Array(12);

const ROW = POSE_TEXELS * 4;

/** R = Ry(yaw) Rx(pitch) Rz(roll), written at `o` of `m` (3 × 4, translation left alone). */
function euler(m: Float64Array, o: number, yaw: number, pitch: number, roll: number): void {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  m[o] = cy * cr + sy * sp * sr;
  m[o + 1] = sy * sp * cr - cy * sr;
  m[o + 2] = sy * cp;
  m[o + 4] = cp * sr;
  m[o + 5] = cp * cr;
  m[o + 6] = -sp;
  m[o + 8] = cy * sp * sr - sy * cr;
  m[o + 9] = sy * sr + cy * sp * cr;
  m[o + 10] = cy * cp;
}

/** m[o] = a[p] · m[o], affine, in place. */
function under(m: Float64Array, o: number, a: Float64Array, p: number): void {
  for (let c = 0; c < 4; c++) {
    const x = m[o + c], y = m[o + 4 + c], z = m[o + 8 + c];
    const w = c === 3 ? 1 : 0;
    m[o + c] = a[p] * x + a[p + 1] * y + a[p + 2] * z + a[p + 3] * w;
    m[o + 4 + c] = a[p + 4] * x + a[p + 5] * y + a[p + 6] * z + a[p + 7] * w;
    m[o + 8 + c] = a[p + 8] * x + a[p + 9] * y + a[p + 10] * z + a[p + 11] * w;
  }
}

/** Translate so that the node turns about a pivot: m = T(at) · R · T(−pivot). */
function pivot(m: Float64Array, o: number, px: number, py: number, pz: number, ax: number, ay: number, az: number): void {
  m[o + 3] = ax - (m[o] * px + m[o + 1] * py + m[o + 2] * pz);
  m[o + 7] = ay - (m[o + 4] * px + m[o + 5] * py + m[o + 6] * pz);
  m[o + 11] = az - (m[o + 8] * px + m[o + 9] * py + m[o + 10] * pz);
}

const HIPS = NODE.hips * 12;
const CHEST = NODE.chest * 12;
const HEAD = NODE.head * 12;
const HAND_L = NODE.handL * 12;
const HAND_R = NODE.handR * 12;
const FOOT_L = NODE.footL * 12;
const FOOT_R = NODE.footR * 12;

/** Rest length of an arm, shoulder to wrist (m). */
export const ARM_LENGTH = 0.47;
/** Palm centre in hand space, before the hand's size. */
export const PALM = { y: 0.068, z: 0.036 } as const;

/** The root of a pose: where it stands, its own turn and lean about its feet, squash and size. */
export function writeStance(out: Float32Array, row: number, p: Float32Array, at: number, scale: number, s: Stand): void {
  // The root: where it stands, its own turn and lean about its feet, squash and size.
  euler(root, 0, p[at + P.yaw], p[at + P.pitch], p[at + P.roll]);
  const sq = Math.max(0.05, p[at + P.squash]);
  const wide = scale / Math.sqrt(sq);
  const tall = scale * sq;
  const tx = p[at + P.x] * scale, ty = p[at + P.y] * scale, tz = p[at + P.z] * scale;
  // Turn and lean about a point a little up the body when off the ground, so tumbles look like tumbles.
  const pv = Math.min(0.6, Math.max(0, p[at + P.y]) * 1.5) * scale;
  for (let c = 0; c < 3; c++) {
    const k = c === 1 ? tall : wide;
    const x = root[c] * k, y = root[4 + c] * k, z = root[8 + c] * k;
    root[c] = s.lx * x + s.ux * y + s.fx * z;
    root[4 + c] = s.ly * x + s.uy * y + s.fy * z;
    root[8 + c] = s.lz * x + s.uz * y + s.fz * z;
  }
  const pk = pv / tall;
  const ry = ty + pv;
  root[3] = s.x + s.lx * tx + s.ux * ry + s.fx * tz - root[1] * pk;
  root[7] = s.y + s.ly * tx + s.uy * ry + s.fy * tz - root[5] * pk;
  root[11] = s.z + s.lz * tx + s.uz * ry + s.fz * tz - root[9] * pk;
  const o = (row * POSE_TEXELS + T_ROOT) * 4;
  for (let i = 0; i < 12; i++) out[o + i] = root[i];
}

/**
 * Pose a puppet: compute its nodes and hoses and write its row of the pose texture. The caller can
 * fill the free nodes afterwards with `writeNode`.
 */
export function writePuppet(out: Float32Array, row: number, p: Float32Array, at: number, b: Build, s: Stand): void {
  const o = row * ROW;
  writeStance(out, row, p, at, b.scale, s);

  // Hips, chest and head, each about its own joint.
  euler(nodes, HIPS, p[at + P.hipYaw], p[at + P.hipPitch], p[at + P.hipRoll]);
  pivot(nodes, HIPS, 0, REST.hipY, 0, p[at + P.hipX], REST.hipY + b.legs + p[at + P.hipY], p[at + P.hipZ]);
  euler(nodes, CHEST, p[at + P.cheYaw], p[at + P.chePitch], p[at + P.cheRoll]);
  // A longer trunk is the chest set higher: the torso between the two stretches.
  pivot(nodes, CHEST, 0, REST.chestY, 0, 0, REST.chestY + b.trunk, 0);
  under(nodes, CHEST, nodes, HIPS);
  euler(nodes, HEAD, p[at + P.headYaw], p[at + P.headPitch], p[at + P.headRoll]);
  nodes[HEAD + 3] = 0;
  nodes[HEAD + 7] = REST.neckY + p[at + P.neck];
  nodes[HEAD + 11] = 0.012;
  under(nodes, HEAD, nodes, CHEST);

  hand(p, at + P.lx, b, 1, HAND_L);
  hand(p, at + P.rx, b, -1, HAND_R);
  foot(p, at + P.flx, b, 1, FOOT_L);
  foot(p, at + P.frx, b, -1, FOOT_R);
  const n = o + T_NODES * 4;
  for (let i = 0; i < 7 * 12; i++) out[n + i] = nodes[i];

  arm(out, o + (T_LIMBS + LIMB.armL * 4) * 4, p, at + P.lx, b, 1, HAND_L);
  arm(out, o + (T_LIMBS + LIMB.armR * 4) * 4, p, at + P.rx, b, -1, HAND_R);
  leg(out, o + (T_LIMBS + LIMB.legL * 4) * 4, b, 1, FOOT_L);
  leg(out, o + (T_LIMBS + LIMB.legR * 4) * 4, b, -1, FOOT_R);

  const f = o + T_FACE * 4;
  for (let i = 0; i < 16; i++) out[f + i] = p[at + P.lookX + i];
  const h = o + T_HANDS * 4;
  for (let i = 0; i < 4; i++) {
    out[h + i] = p[at + P.lSpread + i];
    out[h + 4 + i] = p[at + P.rSpread + i];
  }
  const k = o + T_SKIRT * 4;
  for (let i = 0; i < 4; i++) out[k + i] = p[at + P.swayX + i];
}

function hand(p: Float32Array, h: number, b: Build, side: number, o: number): void {
  euler(nodes, o, p[h + 3] * -side, p[h + 4], p[h + 5] * -side);
  // Twist about the fingers: post-multiply by Ry.
  const t = p[h + 6] * -side;
  const c = Math.cos(t), s = Math.sin(t);
  const k = b.handSize * p[h + 11];
  for (let r = 0; r < 12; r += 4) {
    const x = nodes[o + r], z = nodes[o + r + 2];
    nodes[o + r] = (x * c - z * s) * k;
    nodes[o + r + 1] *= k;
    nodes[o + r + 2] = (x * s + z * c) * k;
  }
  // Gestures are written for a grown-up's head; a raised hand has to clear a bigger one.
  const y = p[h + 1];
  const up = Math.min(1, Math.max(0, (y - 0.98) / 0.28));
  nodes[o + 3] = side * (p[h] + up * 0.3 * (b.headW - 1) * Math.min(1, Math.max(0, p[h] / 0.2)));
  nodes[o + 7] = y + up * 0.55 * (b.headH - 1);
  nodes[o + 11] = p[h + 2] + (y > 0.95 && p[h] < 0.2 && p[h + 2] > 0.2 ? 0.27 * (b.headD - 1) : 0);
  under(nodes, o, nodes, CHEST);
}

function foot(p: Float32Array, h: number, b: Build, side: number, o: number): void {
  euler(nodes, o, p[h + 4] * side, p[h + 3], 0);
  for (let r = 0; r < 12; r += 4) {
    nodes[o + r] *= b.shoeSize;
    nodes[o + r + 1] *= b.shoeSize;
    nodes[o + r + 2] *= b.shoeSize;
  }
  nodes[o + 3] = side * p[h];
  nodes[o + 7] = p[h + 1];
  nodes[o + 11] = p[h + 2];
}

/** The arm's Bézier: out of the shoulder, bowed by its slack, into the wrist along the hand. */
function arm(out: Float32Array, l: number, p: Float32Array, h: number, b: Build, side: number, H: number): void {
  const sx = side * REST.shoulderX * b.chest;
  const sy = REST.shoulderY;
  const ax = nodes[CHEST] * sx + nodes[CHEST + 1] * sy + nodes[CHEST + 3];
  const ay = nodes[CHEST + 4] * sx + nodes[CHEST + 5] * sy + nodes[CHEST + 7];
  const az = nodes[CHEST + 8] * sx + nodes[CHEST + 9] * sy + nodes[CHEST + 11];
  const k = 1 / (b.handSize * p[h + 11]);
  // The hand's own axes, unit length: y along the fingers.
  const hx = nodes[H + 1] * k, hy = nodes[H + 5] * k, hz = nodes[H + 9] * k;
  const wx = nodes[H + 3], wy = nodes[H + 7], wz = nodes[H + 11];
  const dx = wx - ax, dy = wy - ay, dz = wz - az;
  const len = hypot(dx, dy, dz);
  const slack = Math.max(0, ARM_LENGTH * b.arms - len);
  // The elbow goes out to the side, and drops as asked.
  const drop = p[h + 13];
  const cd = Math.cos(drop), sd = Math.sin(drop);
  const ox = nodes[CHEST] * side * cd - nodes[CHEST + 1] * sd;
  const oy = nodes[CHEST + 4] * side * cd - nodes[CHEST + 5] * sd;
  const oz = nodes[CHEST + 8] * side * cd - nodes[CHEST + 9] * sd;
  const bow = 0.05 + slack * 0.95 + p[h + 12];
  const reach = 0.09 + len * 0.16;
  out[l] = ax;
  out[l + 1] = ay;
  out[l + 2] = az;
  // Stretched, a hose gets thinner.
  const thin = Math.min(1, Math.max(0.62, Math.sqrt((ARM_LENGTH * b.arms * 1.12) / Math.max(0.05, len))));
  out[l + 3] = b.armR * thin * 1.12;
  out[l + 4] = ax + dx * 0.3 + ox * bow;
  out[l + 5] = ay + dy * 0.3 + oy * bow;
  out[l + 6] = az + dz * 0.3 + oz * bow;
  out[l + 7] = b.armR * thin * 0.92;
  out[l + 8] = wx - hx * reach + ox * bow * 0.45;
  out[l + 9] = wy - hy * reach + oy * bow * 0.45;
  out[l + 10] = wz - hz * reach + oz * bow * 0.45;
  out[l + 11] = b.sleeve;
  out[l + 12] = wx;
  out[l + 13] = wy;
  out[l + 14] = wz;
  out[l + 15] = b.sleeveCut;
}

function leg(out: Float32Array, l: number, b: Build, side: number, F: number): void {
  const hx = side * REST.legX * b.hips;
  const hy = REST.hipY + 0.01;
  const ax = nodes[HIPS] * hx + nodes[HIPS + 1] * hy + nodes[HIPS + 3];
  const ay = nodes[HIPS + 4] * hx + nodes[HIPS + 5] * hy + nodes[HIPS + 7];
  const az = nodes[HIPS + 8] * hx + nodes[HIPS + 9] * hy + nodes[HIPS + 11];
  // The ankle: a little above and behind the middle of the shoe.
  const wx = nodes[F + 1] * 0.062 + nodes[F + 2] * -0.022 + nodes[F + 3];
  const wy = nodes[F + 5] * 0.062 + nodes[F + 6] * -0.022 + nodes[F + 7];
  const wz = nodes[F + 9] * 0.062 + nodes[F + 10] * -0.022 + nodes[F + 11];
  const dx = wx - ax, dy = wy - ay, dz = wz - az;
  const len = hypot(dx, dy, dz);
  const slack = Math.max(0, REST.hipY + b.legs - 0.045 - len);
  const bow = 0.012 + slack * 1.15;
  const thin = Math.min(1, Math.max(0.6, Math.sqrt((REST.hipY + b.legs) / Math.max(0.05, len))));
  out[l] = ax;
  out[l + 1] = ay;
  out[l + 2] = az;
  out[l + 3] = b.legR * thin * 1.1;
  out[l + 4] = ax + dx * 0.3 + side * bow * 0.25;
  out[l + 5] = ay + dy * 0.3;
  out[l + 6] = az + dz * 0.3 + bow;
  out[l + 7] = b.legR * thin * 0.94;
  out[l + 8] = wx + nodes[F + 1] * (0.05 + len * 0.2) + side * bow * 0.2;
  out[l + 9] = wy + nodes[F + 5] * (0.05 + len * 0.2);
  out[l + 10] = wz + nodes[F + 9] * (0.05 + len * 0.2) + bow * 0.8;
  out[l + 11] = b.trouser;
  out[l + 12] = wx;
  out[l + 13] = wy;
  out[l + 14] = wz;
  out[l + 15] = b.trouserCut;
}

/** Copy one of the free nodes (or all of them) of the puppet being written into its row. */
export function writeNode(out: Float32Array, row: number, node: number): void {
  const o = row * ROW + (T_NODES + node * 3) * 4;
  const n = node * 12;
  for (let i = 0; i < 12; i++) out[o + i] = nodes[n + i];
}

/** Set a node of the puppet being written: turned (yaw, pitch, roll), sized `k`, and put at a point. */
export function setNode(node: number, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, k = 1): void {
  const o = node * 12;
  euler(nodes, o, yaw, pitch, roll);
  if (k !== 1) for (let r = 0; r < 12; r += 4) for (let i = 0; i < 3; i++) nodes[o + r + i] *= k;
  nodes[o + 3] = x;
  nodes[o + 7] = y;
  nodes[o + 11] = z;
}

/** Stretch a node along its own axes (before it is hung on another). */
export function stretchNode(node: number, x: number, y: number, z: number): void {
  const o = node * 12;
  for (let r = 0; r < 12; r += 4) {
    nodes[o + r] *= x;
    nodes[o + r + 1] *= y;
    nodes[o + r + 2] *= z;
  }
}

/** Hang a node on another (both already set). */
export function hangNode(node: number, parent: number): void {
  under(nodes, node * 12, nodes, parent * 12);
}

/** Set a node so that a point of its own (x, y, z) comes to lie at a point of the body, turned about it. */
export function jointNode(node: number, px: number, py: number, pz: number, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, k = 1): void {
  setNode(node, 0, 0, 0, yaw, pitch, roll, k);
  pivot(nodes, node * 12, px, py, pz, x, y, z);
}

/** Turn a node about a point of another it hangs on, both in that other's space (hats, jaws, ears, bells). */
export function pivotNode(node: number, parent: number, px: number, py: number, pz: number, yaw = 0, pitch = 0, roll = 0, k = 1): void {
  const o = node * 12;
  euler(nodes, o, yaw, pitch, roll);
  if (k !== 1) for (let r = 0; r < 12; r += 4) for (let i = 0; i < 3; i++) nodes[o + r + i] *= k;
  pivot(nodes, o, px, py, pz, px, py, pz);
  under(nodes, o, nodes, parent * 12);
}

/** A free hose's four control points (body space), and its radius at either end. */
export function writeHose(out: Float32Array, row: number, limb: number, p: ArrayLike<number>, r0: number, r1: number): void {
  const l = (row * POSE_TEXELS + T_LIMBS + limb * 4) * 4;
  for (let i = 0; i < 4; i++) {
    out[l + i * 4] = p[i * 3];
    out[l + i * 4 + 1] = p[i * 3 + 1];
    out[l + i * 4 + 2] = p[i * 3 + 2];
  }
  out[l + 3] = r0;
  out[l + 7] = r1;
  out[l + 11] = 1;
  out[l + 15] = 0;
}

/** The face alone (for heads that are not on a person's shoulders). */
export function writeFace(out: Float32Array, row: number, p: Float32Array, at: number): void {
  const f = (row * POSE_TEXELS + T_FACE) * 4;
  for (let i = 0; i < 16; i++) out[f + i] = p[at + P.lookX + i];
}

/** The root alone, for things that are not people (dogs, prams left standing): stand, lean and size. */
export function writeRoot(out: Float32Array, row: number, s: Stand, scale: number, yaw = 0, pitch = 0, roll = 0, lift = 0): void {
  euler(root, 0, yaw, pitch, roll);
  for (let c = 0; c < 3; c++) {
    const x = root[c] * scale, y = root[4 + c] * scale, z = root[8 + c] * scale;
    root[c] = s.lx * x + s.ux * y + s.fx * z;
    root[4 + c] = s.ly * x + s.uy * y + s.fy * z;
    root[8 + c] = s.lz * x + s.uz * y + s.fz * z;
  }
  root[3] = s.x + s.ux * lift;
  root[7] = s.y + s.uy * lift;
  root[11] = s.z + s.uz * lift;
  const o = row * ROW + T_ROOT * 4;
  for (let i = 0; i < 12; i++) out[o + i] = root[i];
}

/** A point in the mesh's space, in the body space of the puppet last written. */
export function toBody<T extends Point>(x: number, y: number, z: number, out: T): T {
  const k = 1 / (root[0] * root[0] + root[4] * root[4] + root[8] * root[8]);
  const dx = (x - root[3]) * k, dy = (y - root[7]) * k, dz = (z - root[11]) * k;
  out.x = root[0] * dx + root[4] * dy + root[8] * dz;
  out.y = root[1] * dx + root[5] * dy + root[9] * dz;
  out.z = root[2] * dx + root[6] * dy + root[10] * dz;
  return out;
}

export function writeMisc(out: Float32Array, row: number, a: number, b: number, c: number, d: number): void {
  const o = (row * POSE_TEXELS + T_MISC) * 4;
  out[o] = a;
  out[o + 1] = b;
  out[o + 2] = c;
  out[o + 3] = d;
}

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** A point given in a node's space, in body space, for the puppet being written. */
export function bodyPoint<T extends Point>(node: number, x: number, y: number, z: number, out: T): T {
  const o = node * 12;
  out.x = nodes[o] * x + nodes[o + 1] * y + nodes[o + 2] * z + nodes[o + 3];
  out.y = nodes[o + 4] * x + nodes[o + 5] * y + nodes[o + 6] * z + nodes[o + 7];
  out.z = nodes[o + 8] * x + nodes[o + 9] * y + nodes[o + 10] * z + nodes[o + 11];
  return out;
}

/** A point given in a node's space, in the mesh's space, for the puppet last written. */
export function nodePoint<T extends Point>(node: number, x: number, y: number, z: number, out: T): T {
  const o = node * 12;
  const bx = nodes[o] * x + nodes[o + 1] * y + nodes[o + 2] * z + nodes[o + 3];
  const by = nodes[o + 4] * x + nodes[o + 5] * y + nodes[o + 6] * z + nodes[o + 7];
  const bz = nodes[o + 8] * x + nodes[o + 9] * y + nodes[o + 10] * z + nodes[o + 11];
  out.x = root[0] * bx + root[1] * by + root[2] * bz + root[3];
  out.y = root[4] * bx + root[5] * by + root[6] * bz + root[7];
  out.z = root[8] * bx + root[9] * by + root[10] * bz + root[11];
  return out;
}

/** The middle of a palm, in the mesh's space, for the puppet last written. */
export function palmPoint<T extends Point>(right: boolean, out: T): T {
  return nodePoint(right ? NODE.handR : NODE.handL, 0, PALM.y, PALM.z, out);
}

/** Read a node back from a row written earlier (mesh space). */
export function rowPoint<T extends Point>(data: Float32Array, row: number, node: number, x: number, y: number, z: number, out: T): T {
  const o = row * ROW;
  const n = o + (T_NODES + node * 3) * 4;
  const bx = data[n] * x + data[n + 1] * y + data[n + 2] * z + data[n + 3];
  const by = data[n + 4] * x + data[n + 5] * y + data[n + 6] * z + data[n + 7];
  const bz = data[n + 8] * x + data[n + 9] * y + data[n + 10] * z + data[n + 11];
  out.x = data[o] * bx + data[o + 1] * by + data[o + 2] * bz + data[o + 3];
  out.y = data[o + 4] * bx + data[o + 5] * by + data[o + 6] * bz + data[o + 7];
  out.z = data[o + 8] * bx + data[o + 9] * by + data[o + 10] * bz + data[o + 11];
  return out;
}

/** The rest pose: standing, arms hanging in a soft curve, a neutral friendly face. */
export function restPose(p: Float32Array, at: number, b: Build): void {
  p.fill(0, at, at + POSE_SIZE);
  p[at + P.squash] = 1;
  for (const h of [P.lx, P.rx]) {
    p[at + h] = 0.205 * Math.max(b.hips, b.chest) + 0.062;
    p[at + h + 1] = 0.425;
    p[at + h + 2] = 0.03;
    p[at + h + 4] = Math.PI - 0.1;
    p[at + h + 5] = -0.05;
    p[at + h + 6] = 1.15;
    p[at + h + 7] = 0.1;
    p[at + h + 8] = 0.42;
    p[at + h + 9] = 0.5;
    p[at + h + 10] = 0.35;
    p[at + h + 11] = 1;
    p[at + h + 12] = -0.02;
    p[at + h + 13] = 0.35;
  }
  for (const h of [P.flx, P.frx]) {
    p[at + h] = REST.legX * b.hips + 0.012;
    p[at + h + 4] = 0.24;
  }
  p[at + P.wide] = 1;
  p[at + P.curve] = 0.5;
  p[at + P.browA] = 0.22;
  p[at + P.browH] = 0.1;
  p[at + P.blush] = 0.35;
  p[at + P.teeth] = 0.8;
  p[at + P.tongue] = 1;
}
