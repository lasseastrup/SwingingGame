/**
 * Pose layers (DESIGN §10 table): one function per movement state, each turning the interpolated
 * simulation state into a full-body target pose. The solver (pose.ts) blends the active layers by
 * weight, springs the result and solves the limbs.
 *
 * Limb coordinates below are written for the left limb (+X outward) and mirrored for the right.
 * Arm goals are wrist positions relative to the shoulder in the chest frame; leg goals are ankle
 * positions relative to the hip in the pelvis frame (DIM in rig.ts gives the bone lengths: an arm
 * reaches 0.535 m to the wrist, a leg 0.84 m to the ankle).
 */
import { Quaternion, Vector3 } from 'three';
import type { FrameState } from './frame';
import { orthonormalTo, smoothstep } from './frame';
import { type FootSample, type GaitParams, footWorld, pelvisBob, runPelvisHeight, sampleFoot } from './gait';
import { ARM_L, ARM_R, DIM, LEG_L, LEG_R } from './rig';
import { type LimbTarget, type PoseTarget, clearPoseTarget, frameQ, mixLimb, rotXYZ, setLimb } from './target';

export interface LayerContext {
  f: FrameState;
  /** Animation clock (s): drives idle breathing, flailing and other free oscillations. */
  time: number;
  /** Height of the snapshot's position (the centre of mass) above the contact surface when standing. */
  standHeight: number;
  /** The contact plane's point under the centre of mass: position − normal × standHeight. */
  readonly ground: Vector3;
  /** Smoothed acceleration along the direction of travel and toward the hero's left (m/s²). */
  fwdAcc: number;
  latAcc: number;
  /** Stride phase of the left leg (the right runs half a stride behind). */
  gaitPhase: number;
  /** Landing crouch, 0 … 1. */
  crouch: number;
  /**
   * Unit directions from the centre of mass to each rope's tip (left, right), and whether each is
   * on. Both are sticky for a moment after a line lets go, so a swing layer that is fading out
   * keeps posing against the line it had rather than snapping to something else.
   */
  readonly ropeDir: [Vector3, Vector3];
  ropeOn: [boolean, boolean];
  /** The wall's normal during a wall-run, kept for a moment after leaving the wall (same reason). */
  readonly wallNormal: Vector3;
  /** The direction of travel along the wall, kept likewise. */
  readonly wallTravel: Vector3;
  /** How far through the landing roll's rotation the hero is (0 … 1; 1 when not rolling). */
  rollProgress: number;
}

export type LayerFn = (c: LayerContext, o: PoseTarget) => void;

/** Limb index lists, made once: loops over them allocate nothing per frame. */
const LEGS: readonly number[] = [LEG_L, LEG_R];
const ARMS: readonly number[] = [ARM_L, ARM_R];

const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const yAxis = new Vector3();
const zAxis = new Vector3();
const q1 = new Quaternion();
const foot: FootSample = { along: 0, height: 0, pitch: 0, planted: 0, swing: 0 };
const gaitParams: GaitParams = { speed: 0, lift: 0 };

// ---------------------------------------------------------------------------------------------
// Shared pieces

/** In the air the body hangs on its centre of mass. */
function airPivot(o: PoseTarget): void {
  o.pivotOffset.set(0, 0, 0);
  o.pivotBody.set(0, DIM.comY, 0);
}

/** On a surface (normal `normal`) the pelvis stands `pelvisH` above it along `upAxis`. */
function groundPivot(c: LayerContext, o: PoseTarget, normal: Vector3, upAxis: Vector3, pelvisH: number): void {
  o.pivotOffset.copy(normal).multiplyScalar(-c.standHeight).addScaledVector(upAxis, pelvisH);
  o.pivotBody.set(0, 0, 0);
}

/** A world point as a limb's free goal, using the target body frame and pivot (good enough for blends). */
function worldToGoal(c: LayerContext, o: PoseTarget, limb: number, world: Vector3, out: Vector3): Vector3 {
  // Pelvis = position + pivotOffset − body·pivotBody; hip = pelvis + body·hipOffset.
  q1.copy(o.body);
  v3.copy(o.pivotBody).applyQuaternion(q1);
  out.copy(world).sub(c.f.position).sub(o.pivotOffset).add(v3);
  const side = limb === LEG_L || limb === ARM_L ? 1 : -1;
  if (limb >= LEG_L) v3.set(DIM.hipX * side, DIM.hipY, 0);
  else v3.set(DIM.shoulderX * side, 0.1 + 0.19 + DIM.shoulderY, -0.02);
  v3.applyQuaternion(q1);
  out.sub(v3);
  q1.invert();
  return out.applyQuaternion(q1);
}

/**
 * World rotation of a foot planted on a plane, toes along `toward` turned by `yaw` (positive to the
 * hero's left), pitched toe-down by `pitch`.
 */
function plantedFoot(normal: Vector3, toward: Vector3, pitch: number, out: Quaternion, yaw = 0): Quaternion {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  zAxis.copy(toward).addScaledVector(normal, -toward.dot(normal));
  if (zAxis.lengthSq() < 1e-8) orthonormalTo(zAxis, normal);
  zAxis.normalize();
  if (yaw !== 0) zAxis.applyAxisAngle(normal, yaw);
  yAxis.copy(normal).multiplyScalar(c).addScaledVector(zAxis, s);
  zAxis.multiplyScalar(c).addScaledVector(normal, -s);
  return frameQ(yAxis, zAxis, out);
}

function limb(o: PoseTarget, i: number): LimbTarget {
  return o.limbs[i];
}

function sideOf(i: number): number {
  return i === ARM_L || i === LEG_L ? 1 : -1;
}

// ---------------------------------------------------------------------------------------------
// Running, wall-running, water: one gait in a plane.

interface GaitFrame {
  /** The point on the feet's plane under the centre of mass. */
  ground: Vector3;
  /** Body up before leaning: the planet's up on the ground, the wall's normal on a wall. */
  up: Vector3;
  /** The plane the feet are on. */
  normal: Vector3;
  /** Unit direction of travel in the plane. */
  travel: Vector3;
  /** Unit direction the body faces (the travel direction except when stumbling backward). */
  facing: Vector3;
  /** Signed speed along `travel`. */
  speed: number;
  /** Extra knee lift (water). */
  lift: number;
  /** Arm swing amplitude scale. */
  arms: number;
  /** Extra lean back (rad), for stumbles. */
  leanBack: number;
}

const gf: GaitFrame = {
  ground: new Vector3(),
  up: new Vector3(),
  normal: new Vector3(),
  travel: new Vector3(),
  facing: new Vector3(),
  speed: 0,
  lift: 0,
  arms: 1,
  leanBack: 0,
};
const side = new Vector3();
const footW = new Vector3();
const underHip = new Vector3();

function gaitLayer(c: LayerContext, o: PoseTarget, g: GaitFrame): void {
  clearPoseTarget(o);
  const v = Math.abs(g.speed);
  const moving = smoothstep(0.15, 1.6, v); // 0 standing … 1 running
  const run = smoothstep(2.5, 9, v);
  side.crossVectors(g.normal, g.travel).normalize(); // the travel direction's left

  // Lean into acceleration and into turns, more at speed; settle upright when standing.
  const lean = Math.min(0.55, Math.max(-0.3, (0.03 + 0.011 * Math.min(v, 14)) * moving + 0.032 * c.fwdAcc)) - g.leanBack;
  const bank = Math.min(0.42, Math.max(-0.42, 0.028 * c.latAcc));
  yAxis.copy(g.up).addScaledVector(g.travel, Math.tan(lean)).addScaledVector(side, Math.tan(bank));
  frameQ(yAxis, g.facing, o.body);

  // Pelvis: lower and bobbing at speed, dipping into the landing crouch.
  const bob = pelvisBob(c.gaitPhase, v) * moving;
  const pelvisH = (DIM.pelvisHeight - 0.02) * (1 - moving) + runPelvisHeight(v) * moving - bob - 0.3 * c.crouch;
  groundPivot(c, o, g.normal, g.up, pelvisH);

  // Legs: feet on the plane, planted while in stance.
  let swingL = 0;
  for (const i of LEGS) {
    const s = sideOf(i);
    gaitParams.speed = v;
    gaitParams.lift = g.lift;
    sampleFoot(c.gaitPhase + (i === LEG_R ? 0.5 : 0), gaitParams, foot);
    // At a standstill the feet settle side by side.
    foot.along *= moving;
    foot.height *= moving;
    foot.pitch *= moving;
    if (i === LEG_L) swingL = foot.swing * moving;
    // A confident stance when still (feet apart, the left a little forward), narrowing at a run.
    const width = 0.13 * (1 - moving) + (0.1 - 0.03 * run) * moving;
    underHip.copy(g.ground).addScaledVector(side, width * s).addScaledVector(g.travel, 0.05 * (1 - moving) * s);
    footWorld(underHip, g.travel, g.normal, foot, footW);
    const l = limb(o, i);
    l.contact.copy(footW);
    l.contactW = 1;
    // Toes turn out a little when standing.
    plantedFoot(g.normal, g.facing, foot.pitch, l.contactRot, 0.14 * s * (1 - moving));
    l.contactRotW = 1;
    worldToGoal(c, o, i, footW, l.goal);
    l.pole.set((0.12 + 0.15 * (1 - moving)) * s, 0, 1);
  }

  // Hips twist with the legs, the chest against them.
  const twist = 0.16 * swingL * run;
  rotXYZ(0, -twist, 0.04 * swingL * run, o.pelvis);
  rotXYZ(0.05 + 0.1 * run + 0.25 * c.crouch, 0.7 * twist, 0, o.spine1);
  rotXYZ(0.03 + 0.05 * run + 0.2 * c.crouch, 0.9 * twist, 0, o.spine2);

  // Arms counter-swing the legs; elbows bent at a run, hanging when standing.
  const amp = g.arms * (0.35 + 0.65 * run);
  for (const i of ARMS) {
    const s = sideOf(i);
    const fwd = (i === ARM_L ? -swingL : swingL) * amp; // −1 back … 1 forward
    const t = smoothstep(-1, 1, fwd);
    const l = limb(o, i);
    // Back: hand behind the hip, elbow high. Forward: hand in front of the chest.
    setLimb(l, s, 0.09 - 0.14 * t, -0.42 + 0.2 * t, -0.25 + 0.55 * t, 0.35, 0.25 - 0.55 * t, -1);
    // Standing: arms relaxed at the sides, hands a little forward in a crouch.
    mixLimb(l, s, 1 - moving, 0.1, -0.49 + 0.12 * c.crouch, 0.05 + 0.25 * c.crouch, 0.45, 0, -1);
    l.end.identity();
  }
  o.lookW = 1;
}

export const layerRun: LayerFn = (c, o) => {
  const f = c.f;
  gf.ground.copy(c.ground);
  gf.up.copy(f.up);
  gf.normal.copy(f.normal);
  gf.travel.copy(f.forward);
  orthonormalTo(gf.travel, gf.normal);
  // The body faces the heading: a bounce that sends the hero backward must not spin them round.
  gf.facing.copy(f.heading);
  orthonormalTo(gf.facing, gf.normal);
  gf.speed = f.horizontalSpeed;
  gf.lift = 0;
  gf.arms = 1;
  gf.leanBack = 0;
  gaitLayer(c, o, gf);
  // Breathing when idle.
  const idle = 1 - smoothstep(0.15, 1.6, f.horizontalSpeed);
  if (idle > 0) {
    rotXYZ(0.03 + 0.012 * Math.sin(c.time * 2.1) * idle + 0.25 * c.crouch, 0, 0, q1);
    o.spine2.slerp(q1, idle);
  }
};

export const layerWater: LayerFn = (c, o) => {
  const f = c.f;
  gf.ground.copy(c.ground);
  gf.up.copy(f.up);
  gf.normal.copy(f.normal);
  gf.travel.copy(f.forward);
  orthonormalTo(gf.travel, gf.normal);
  gf.facing.copy(f.heading);
  orthonormalTo(gf.facing, gf.normal);
  gf.speed = f.horizontalSpeed;
  gf.lift = 1;
  gf.arms = 1.25;
  gf.leanBack = 0.08;
  gaitLayer(c, o, gf);
  // Arms held wider for balance on the slippery run.
  for (const i of ARMS) o.limbs[i].goal.x += 0.12 * sideOf(i);
};

export const layerWall: LayerFn = (c, o) => {
  const f = c.f;
  // Feet on the wall, body perpendicular to it, running along it.
  gf.normal.copy(c.wallNormal);
  gf.up.copy(gf.normal);
  gf.ground.copy(f.position).addScaledVector(gf.normal, -c.standHeight);
  gf.travel.copy(c.wallTravel);
  orthonormalTo(gf.travel, gf.normal);
  gf.facing.copy(gf.travel);
  v1.copy(f.velocity).addScaledVector(gf.normal, -f.velocity.dot(gf.normal));
  gf.speed = v1.length();
  gf.lift = 0.3;
  gf.arms = 1.3;
  gf.leanBack = 0;
  gaitLayer(c, o, gf);
};

export const layerStumble: LayerFn = (c, o) => {
  const f = c.f;
  const t = f.modeTime;
  const recoil = Math.exp(-3.5 * t) * (1 - Math.exp(-25 * t));
  gf.ground.copy(c.ground);
  gf.up.copy(f.up);
  gf.normal.copy(f.normal);
  // Feet step the way the body is moving (back from the wall); the body keeps facing the wall.
  gf.travel.copy(f.velocity);
  orthonormalTo(gf.travel, gf.normal);
  if (f.horizontalSpeed < 0.3) gf.travel.copy(f.forward);
  gf.facing.copy(f.heading);
  orthonormalTo(gf.facing, gf.normal);
  gf.speed = f.horizontalSpeed;
  gf.lift = 0.2;
  gf.arms = 0.4;
  gf.leanBack = 0.45 * recoil;
  gaitLayer(c, o, gf);
  // Arms thrown up and out, windmilling as the hero catches their balance.
  for (const i of ARMS) {
    const s = sideOf(i);
    const ph = c.time * 9 + (s > 0 ? 0 : 2);
    mixLimb(o.limbs[i], s, Math.min(1, 1.6 * recoil + 0.2), 0.42, 0.12 + 0.12 * Math.sin(ph), 0.08 + 0.12 * Math.cos(ph), 0.1, -1, -0.4);
  }
  rotXYZ(-0.25 * recoil, 0, 0, q1);
  o.spine2.multiply(q1);
  o.headPitch = -0.2 * recoil;
};

// ---------------------------------------------------------------------------------------------
// Air

export const layerAir: LayerFn = (c, o) => {
  clearPoseTarget(o);
  airPivot(o);
  const f = c.f;
  const spd = f.speed;
  const fall = smoothstep(-7, -20, f.verticalSpeed);
  const flight = smoothstep(11, 22, spd) * (1 - fall);
  const flail = Math.max(0, 1 - fall - flight);

  // Body: upright when slow; leaning into the velocity in flight; belly-down when falling fast.
  yAxis.copy(f.up).addScaledVector(f.velDir, 0.12 * flail + 0.85 * flight).addScaledVector(f.forward, 1.6 * fall);
  yAxis.addScaledVector(f.up, 0.6 * fall);
  zAxis.copy(f.forward).multiplyScalar(1 - fall).addScaledVector(f.up, -1.2 * fall);
  frameQ(yAxis, zAxis, o.body);

  const t = c.time;
  for (const i of ARMS) {
    const s = sideOf(i);
    const ph = t * 2 * Math.PI * 1.6 + (s > 0 ? 0 : 2.2);
    const l = limb(o, i);
    // Flailing: arms out, windmilling.
    l.goal.set(0.42 * s, 0.04 + 0.2 * Math.sin(ph), 0.12 * Math.cos(ph)).multiplyScalar(flail);
    l.pole.set(0.1 * s, -1, -0.3).multiplyScalar(flail);
    // Flight: swept back and out like a leap.
    l.goal.addScaledVector(v1.set(0.3 * s, -0.33, -0.28), flight);
    l.pole.addScaledVector(v1.set(0.4 * s, 0.4, -1), flight);
    // Falling fast: out and up, a skydiver's spread.
    l.goal.addScaledVector(v1.set(0.46 * s, 0.14, 0.1), fall);
    l.pole.addScaledVector(v1.set(0.1 * s, -1, -0.5), fall);
  }
  for (const i of LEGS) {
    const s = sideOf(i);
    const ps = t * 2 * Math.PI * 1.3 + (s > 0 ? 0 : Math.PI);
    const l = limb(o, i);
    // Bicycling.
    l.goal.set(0.05 * s, -0.6 + 0.13 * Math.cos(ps), 0.1 + 0.17 * Math.sin(ps)).multiplyScalar(flail);
    l.pole.set(0.1 * s, 0.1, 1).multiplyScalar(flail);
    // A leaping stride: the left knee forward, the right leg trailing.
    if (s > 0) l.goal.addScaledVector(v1.set(0.05, -0.5, 0.27), flight);
    else l.goal.addScaledVector(v1.set(-0.03, -0.72, -0.32), flight);
    l.pole.addScaledVector(v1.set(0.1 * s, 0, 1), flight);
    // Skydive: knees bent back and apart.
    l.goal.addScaledVector(v1.set(0.15 * s, -0.6, -0.27), fall);
    l.pole.addScaledVector(v1.set(0.25 * s, 0, 1), fall);
    rotXYZ(0.5 * flight + 0.3 * fall, 0, 0, l.end);
  }
  rotXYZ(0.05 * flail - 0.08 * flight - 0.15 * fall, 0, 0, o.spine1);
  rotXYZ(0.05 * flail - 0.06 * flight - 0.15 * fall, 0, 0, o.spine2);
  o.lookW = 1;
};

export const layerDive: LayerFn = (c, o) => {
  clearPoseTarget(o);
  airPivot(o);
  const f = c.f;
  // Head first along the velocity, belly down: a forward pitch of the upright body, so at a
  // vertical dive the belly faces back the way the hero came, and a roll out of the dive carries
  // straight on round.
  zAxis.copy(f.up).multiplyScalar(-1).addScaledVector(f.forward, -0.3);
  frameQ(f.velDir, zAxis, o.body);
  // A little shiver at speed: the air is pushing back.
  const shiver = 0.025 * smoothstep(20, 50, f.speed);
  rotXYZ(0, shiver * Math.sin(c.time * 31), shiver * Math.sin(c.time * 23), q1);
  o.body.multiply(q1);
  for (const i of ARMS) {
    const s = sideOf(i);
    setLimb(limb(o, i), s, 0.11, -0.5, -0.07, 0.3, 0.3, -1);
  }
  for (const i of LEGS) {
    const s = sideOf(i);
    const l = limb(o, i);
    setLimb(l, s, -0.025, -0.83, -0.035, 0.05, 0, 1);
    rotXYZ(1.05, 0, 0, l.end); // toes pointed
  }
  rotXYZ(-0.06, 0, 0, o.spine1);
  rotXYZ(-0.1, 0, 0, o.spine2);
  o.lookW = 1;
};

// ---------------------------------------------------------------------------------------------
// Lines

export const layerSwing: LayerFn = (c, o) => {
  const [onL, onR] = c.ropeOn;
  if (!onL && !onR) {
    // No line for a while (a swing mode with nothing attached): pose as if in the air.
    layerAir(c, o);
    return;
  }
  clearPoseTarget(o);
  airPivot(o);
  const f = c.f;
  const both = onL && onR;
  // The body's long axis lies along the line (between the lines for a double swing), lagging the
  // swing slightly: the feet trail the motion.
  if (both) v1.copy(c.ropeDir[0]).add(c.ropeDir[1]);
  else v1.copy(onL ? c.ropeDir[0] : c.ropeDir[1]);
  if (v1.lengthSq() < 1e-8) v1.copy(f.up);
  v1.normalize();
  const lag = 0.1 + 0.2 * smoothstep(6, 30, f.speed);
  yAxis.copy(v1).addScaledVector(f.velDir, lag);
  // Face the way we are going; slow swings fall back on the heading.
  zAxis.copy(f.velDir).multiplyScalar(smoothstep(1, 4, f.speed)).addScaledVector(f.forward, 0.05);
  frameQ(yAxis, zAxis, o.body);
  if (!both) {
    // Roll a little toward the line hand so the line passes over the head.
    rotXYZ(0, 0, onL ? 0.14 : -0.14, q1);
    o.body.multiply(q1);
  }

  const theta = f.swingAngle;
  const tuck = smoothstep(0.02, 0.32, theta) * (1 - smoothstep(0.55, 0.85, theta));
  const ext = smoothstep(0.55, 0.85, theta);
  const trail = Math.max(0, 1 - tuck - ext);

  if (both) {
    for (const i of LEGS) {
      const s = sideOf(i);
      setLimb(limb(o, i), s, -0.01, -0.52, -0.15, 0.06, 0, 1);
      rotXYZ(0.6, 0, 0, limb(o, i).end);
    }
    // Both hands are on lines; their free pose (seen only as a line lets go) is up and out.
    for (const i of ARMS) setLimb(limb(o, i), sideOf(i), 0.3, 0.3, 0.05, 0.4, -0.3, -1);
    rotXYZ(0.08, 0, 0, o.spine1);
    rotXYZ(0.04, 0, 0, o.spine2);
  } else {
    for (const i of LEGS) {
      const s = sideOf(i);
      const l = limb(o, i);
      const a = i === LEG_L ? 1 : 0;
      l.goal.set(0.02 * s, -0.77 - 0.03 * (1 - a), -0.24 + 0.06 * (1 - a)).multiplyScalar(trail);
      l.goal.addScaledVector(v2.set(0.05 * s, -0.3 - 0.06 * (1 - a), 0.2 - 0.06 * (1 - a)), tuck);
      l.goal.addScaledVector(v2.set(0.02 * s, -0.72 - 0.06 * (1 - a), 0.34 - 0.12 * (1 - a)), ext);
      l.pole.set(0.12 * s, 0.2 * tuck, 1);
      rotXYZ(0.55 + 0.3 * trail, 0, 0, l.end);
    }
    // The free arm out for balance, swaying with the swing.
    const free = onL ? ARM_R : ARM_L;
    const s = sideOf(free);
    setLimb(limb(o, free), s, 0.47, -0.12 + 0.1 * tuck, -0.1 - 0.12 * Math.sin(theta), 0.2, -1, -0.4);
    rotXYZ(-0.12 * trail + 0.22 * tuck, 0, 0, o.spine1);
    rotXYZ(-0.1 * trail + 0.18 * tuck, 0, 0, o.spine2);
  }
  o.lookW = 1;
};

export const layerSling: LayerFn = (c, o) => {
  const [onL, onR] = c.ropeOn;
  clearPoseTarget(o);
  airPivot(o);
  const f = c.f;
  if (onL && onR) v1.copy(c.ropeDir[0]).add(c.ropeDir[1]);
  else if (onL || onR) v1.copy(onL ? c.ropeDir[0] : c.ropeDir[1]);
  else v1.copy(f.velDir);
  if (v1.lengthSq() < 1e-8) v1.copy(f.up);
  v1.normalize();
  // Loading: hanging back between the lines. Launch: stretched head first along the velocity.
  const launch = smoothstep(12, 26, f.speed) * smoothstep(-0.2, 0.4, f.velDir.dot(v1));
  yAxis.copy(v1).multiplyScalar(1 - launch).addScaledVector(f.velDir, launch + 0.1);
  zAxis.copy(f.velDir).multiplyScalar(1 - launch).addScaledVector(f.up, -launch).addScaledVector(f.forward, 0.05);
  frameQ(yAxis, zAxis, o.body);
  for (const i of LEGS) {
    const s = sideOf(i);
    const l = limb(o, i);
    l.goal.set(-0.01 * s, -0.48, -0.16).multiplyScalar(1 - launch).addScaledVector(v2.set(-0.03 * s, -0.83, -0.03), launch);
    l.pole.set(0.06 * s, 0, 1);
    rotXYZ(0.4 + 0.6 * launch, 0, 0, l.end);
  }
  // Arms with no line sweep back in the launch.
  for (const i of ARMS) setLimb(limb(o, i), sideOf(i), 0.2, -0.42, -0.2, 0.4, 0.3, -1);
  rotXYZ(0.15 * (1 - launch) - 0.08 * launch, 0, 0, o.spine1);
  rotXYZ(0.1 * (1 - launch) - 0.05 * launch, 0, 0, o.spine2);
  o.lookW = 1;
};

export const layerZip: LayerFn = (c, o) => {
  const [onL, onR] = c.ropeOn;
  clearPoseTarget(o);
  airPivot(o);
  const f = c.f;
  // Stretched toward the anchor: the line arm forward, the other back, legs trailing.
  if (onL || onR) v1.copy(onL ? c.ropeDir[0] : c.ropeDir[1]);
  else v1.copy(f.velDir);
  yAxis.copy(v1).addScaledVector(f.velDir, 0.35);
  zAxis.copy(f.up).multiplyScalar(-1).addScaledVector(f.forward, 0.4);
  frameQ(yAxis, zAxis, o.body);
  for (const i of ARMS) setLimb(limb(o, i), sideOf(i), 0.12, -0.5, -0.12, 0.3, 0.2, -1);
  setLimb(limb(o, LEG_L), 1, 0.02, -0.82, -0.06, 0.1, 0, 1);
  setLimb(limb(o, LEG_R), -1, 0.0, -0.66, -0.25, 0.1, 0, 1);
  for (const i of LEGS) rotXYZ(0.9, 0, 0, limb(o, i).end);
  rotXYZ(-0.06, 0, 0, o.spine1);
  rotXYZ(-0.08, 0, 0, o.spine2);
  o.lookW = 1;
};

// ---------------------------------------------------------------------------------------------
// Perched, rolling, tuck

export const layerPerch: LayerFn = (c, o) => {
  clearPoseTarget(o);
  const f = c.f;
  const breathe = Math.sin(c.time * 2.0);
  // Crouched on the edge, leaning out over it, one hand down on the roof.
  yAxis.copy(f.up).addScaledVector(f.forward, 0.42);
  frameQ(yAxis, f.forward, o.body);
  groundPivot(c, o, f.normal, f.up, 0.5 + 0.006 * breathe);
  side.copy(f.leftDir);
  for (const i of LEGS) {
    const s = sideOf(i);
    const l = limb(o, i);
    footW.copy(c.ground).addScaledVector(side, 0.16 * s).addScaledVector(f.forward, s > 0 ? 0.08 : -0.06).addScaledVector(f.normal, DIM.ankleHeight);
    l.contact.copy(footW);
    l.contactW = 1;
    plantedFoot(f.normal, f.forward, 0, l.contactRot);
    l.contactRotW = 1;
    worldToGoal(c, o, i, footW, l.goal);
    l.pole.set(0.55 * s, 0.1, 1);
  }
  // Left hand down on the roof in front, between the feet.
  const hand = limb(o, ARM_L);
  footW.copy(c.ground).addScaledVector(f.forward, 0.38).addScaledVector(side, 0.1).addScaledVector(f.normal, 0.06);
  hand.contact.copy(footW);
  hand.contactW = 1;
  worldToGoal(c, o, ARM_L, footW, hand.goal);
  hand.pole.set(0.6, 0, -1);
  rotXYZ(-0.5, 0, 0, hand.end);
  // Right forearm resting across the knee.
  setLimb(limb(o, ARM_R), -1, -0.06, -0.36, 0.3, 0.3, -0.4, -1);
  rotXYZ(0.2, 0, 0, o.spine1);
  rotXYZ(0.16 + 0.02 * breathe, 0, 0, o.spine2);
  o.headPitch = -0.25;
  o.lookW = 1;
};

/** The tucked ball: knees to chest, arms round the shins, chin down. */
export function tuckLimbs(o: PoseTarget, w: number): void {
  if (w <= 0) return;
  for (const i of LEGS) {
    const s = sideOf(i);
    mixLimb(o.limbs[i], s, w, 0.07, -0.18, 0.12, 0.1, 0.9, 0.5);
    o.limbs[i].end.slerp(rotXYZ(0.7, 0, 0, q1), w);
    o.limbs[i].contactW *= 1 - w;
    o.limbs[i].contactRotW *= 1 - w;
  }
  for (const i of ARMS) {
    const s = sideOf(i);
    mixLimb(o.limbs[i], s, w, -0.04, -0.36, 0.33, 0.7, -0.2, -0.6);
    o.limbs[i].contactW *= 1 - w;
  }
  o.spine1.slerp(rotXYZ(0.45, 0, 0, q1), w);
  o.spine2.slerp(rotXYZ(0.4, 0, 0, q1), w);
  o.headPitch += 0.5 * w;
}

export const layerRoll: LayerFn = (c, o) => {
  clearPoseTarget(o);
  const f = c.f;
  frameQ(f.up, f.forward, o.body);
  // Roll round the ball's centre, a tuck's radius above the ground.
  o.pivotOffset.copy(f.normal).multiplyScalar(0.44 - c.standHeight);
  o.pivotBody.set(0, -0.06, 0.1);
  // Tuck in over the first moments of the roll rather than all at once.
  tuckLimbs(o, smoothstep(0, 0.22, c.rollProgress));
  o.lookW = 0.3;
};

export const LAYERS = {
  run: layerRun,
  water: layerWater,
  wall: layerWall,
  stumble: layerStumble,
  air: layerAir,
  dive: layerDive,
  swing: layerSwing,
  sling: layerSling,
  zip: layerZip,
  perch: layerPerch,
  roll: layerRoll,
} as const;

export type LayerName = keyof typeof LAYERS;
export const LAYER_NAMES = Object.keys(LAYERS) as LayerName[];
