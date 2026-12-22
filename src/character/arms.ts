/**
 * The car's arms (CAR WITH ARMS?): rubber-hose cartoon arms, smooth bendy tubes with no elbow, in
 * white cartoon gloves, coming out of the side windows (the left arm is the `left` hand's line, the
 * right arm the `right` one's).
 *
 * Who moves a hand, strongest first:
 *
 * 1. `HeroActing.left/right` (slaps, high fives, a held-out arm, the story): at weight 1 the middle of
 *    the palm is exactly on the target, facing the way it was asked to, with no smoothing; below 1 it
 *    is that far from the hand's own pose.
 * 2. The simulation's line: when one fires the arm shoots out after its tip, thinning as it stretches,
 *    and the glove slaps on to the anchor when it lands; it pulls taut while the car swings, bows when
 *    slack, and on release snaps back into the window with a springy overshoot. On its wheels with a
 *    line on something (a tow), the hand hooks over it instead.
 * 3. What the actor wishes (wish.ts): gestures, carrying, the ways it holds its arms when driving,
 *    flying and waiting; a spring takes the hand there.
 *
 * Nothing here touches a vertex: an arm is a chain of rings and a hand a set of joints, all of them
 * bones of the hero's rig (hero/rig.ts), in the car's frame. A stretched arm 40 m long is thinner than
 * a pixel at that distance, so the vertex shader keeps rings and gloves a few pixels wide.
 */
import * as THREE from 'three';
import type { GameEvent, Hand } from '../contracts/game';
import type { HandActing, HeroActing } from '../contracts/story';
import { CAR, CAR_COLORS } from './carModel';
import type { CarPose } from './carPose';
import { type FrameState, type RopeFrame, smoothstep } from './frame';
import { type HandShape, JOINTS, PALM, SHAPES, hideHand, writeHand } from './hero/hands';
import { ARM_RINGS, type CarRig, armBone } from './hero/rig';
import type { HeroUniforms } from './hero/shader';
import { type SpringCoefficients, Spring, VecSpring, hz, springCoefficients } from './spring';
import type { HandWish, Wishes } from './wish';

/** Arm colours that were tried: the car's maroon, and cartoon black (which reads against everything). */
export const ARM_COLORS = { maroon: CAR_COLORS.maroon, black: 0x24232a } as const;

const SEG = ARM_RINGS - 1;
/** Segments along an arm (rings: one more). */
export const ARM_SEGMENTS = SEG;
const RINGS = ARM_RINGS;
/** Tube radius at rest (m), and the arm length up to which it keeps it. */
const R0 = CAR.armRadius;
const L0 = 1.05;
/** From the wrist to the middle of the palm (m): how far the wrist stays off what it holds. */
export const FIST_REACH = PALM.length();
/** How much a glove grows while it is asked to hit something: a cartoon hand arrives big. */
const GROW = 0.24;

export type ArmPhase = 'rest' | 'reach' | 'hold' | 'retract' | 'poke';

interface Arm {
  hand: Hand;
  /** +1 for the left (the car's +x), −1 for the right. */
  side: number;
  phase: ArmPhase;
  /** The wrist and the palm's frame (car frame), as drawn. */
  readonly wrist: THREE.Vector3;
  readonly q: THREE.Quaternion;
  /** The hand's own pose: sprung, in the body's frame, so it lags and overshoots. */
  readonly rest: VecSpring;
  readonly point: VecSpring;
  readonly palm: VecSpring;
  /** Where a retract started (root frame), the hand's turn then (car frame), its clock and length. */
  readonly from: THREE.Vector3;
  readonly fromQ: THREE.Quaternion;
  t: number;
  dur: number;
  /** The anchor's surface normal (root frame): from the event or the aim target when the line fired. */
  readonly normal: THREE.Vector3;
  wantNormal: boolean;
  /** How far the hand has closed on what it holds. */
  grab: number;
  /** A wobble across the arm (amplitude m, phase). */
  amp: number;
  wob: number;
  lastTension: number;
  /** This frame: how taut the arm is, how far it sags (m), its length, its arrival at the wrist. */
  taut: number;
  slack: number;
  length: number;
  shape: HandShape;
  weight: number;
  /** The joints, sprung together. */
  readonly joints: Float32Array;
  readonly jointsV: Float32Array;
  readonly mix: Float32Array;
  /** Out of the window: 0 tucked away … 1 out (it overshoots: the pop). */
  readonly out: Spring;
  /** The glove squashed against what it hit. */
  readonly hit: Spring;
  gone: boolean;
  /** Rings as last written (car frame): centres and radii. */
  readonly centres: Float32Array;
  readonly radii: Float32Array;
}

// Scratch.
const S = new THREE.Vector3();
const O = new THREE.Vector3();
const U = new THREE.Vector3();
const P1 = new THREE.Vector3();
const P2 = new THREE.Vector3();
const D = new THREE.Vector3();
const T0 = new THREE.Vector3();
const T3 = new THREE.Vector3();
const G = new THREE.Vector3();
const sag = new THREE.Vector3();
const lat = new THREE.Vector3();
const palmAt = new THREE.Vector3();
const restP = new THREE.Vector3();
const goalP = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const nrm = new THREE.Vector3();
const bin = new THREE.Vector3();
const tan = new THREE.Vector3();
const zAx = new THREE.Vector3();
const yAx = new THREE.Vector3();
const xAx = new THREE.Vector3();
const scale = new THREE.Vector3();
const restQ = new THREE.Quaternion();
const goalQ = new THREE.Quaternion();
const qInv = new THREE.Quaternion();
const palmM = new THREE.Matrix4();
const basis = new THREE.Matrix4();
const tangents = new Float32Array(RINGS * 3);
const co: SpringCoefficients = { a: 1, b: 0, c: 0, d: 1 };

/**
 * A palm frame from where the fingers point and which way the palm faces: exact in `lead` (the one
 * that matters more here), as near as it can be in the other.
 */
function palmFrame(point: THREE.Vector3, palm: THREE.Vector3, palmLeads: boolean, out: THREE.Quaternion): THREE.Quaternion {
  zAx.copy(point);
  yAx.copy(palm).negate();
  if (!(zAx.lengthSq() > 1e-8)) zAx.set(0, -1, 0);
  if (!(yAx.lengthSq() > 1e-8)) yAx.set(0, 0, -1);
  zAx.normalize();
  yAx.normalize();
  if (palmLeads) {
    zAx.addScaledVector(yAx, -zAx.dot(yAx));
    if (zAx.lengthSq() < 1e-4) zAx.set(yAx.y, yAx.z, yAx.x).addScaledVector(yAx, -(yAx.x * yAx.y + yAx.y * yAx.z + yAx.z * yAx.x));
    zAx.normalize();
  } else {
    yAx.addScaledVector(zAx, -yAx.dot(zAx));
    if (yAx.lengthSq() < 1e-4) yAx.set(zAx.y, zAx.z, zAx.x).addScaledVector(zAx, -(zAx.x * zAx.y + zAx.y * zAx.z + zAx.z * zAx.x));
    yAx.normalize();
  }
  xAx.crossVectors(yAx, zAx).normalize();
  return out.setFromRotationMatrix(basis.makeBasis(xAx, yAx, zAx));
}

export interface ArmOptions {
  /** The arms' colour (sRGB) when no gloves say otherwise. */
  color?: number;
}

export class CarArms {
  readonly arms: Record<Hand, Arm>;
  private time = 0;
  /** The shapes last asked for by `HeroActing` (left, right). */
  private readonly askedShape: [HandShape, HandShape] = ['flat', 'flat'];
  /** Fingers read as a jaw (a sock puppet): how open the mouth is instead of a shape. */
  puppet = false;

  constructor(
    private readonly rig: CarRig,
    private readonly uniforms: HeroUniforms,
  ) {
    this.arms = { left: newArm('left', 1), right: newArm('right', -1) };
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'lineFired':
        this.arms[e.hand].wantNormal = true;
        break;
      case 'lineAttached': {
        const a = this.arms[e.hand];
        a.amp = 0.3;
        a.wob = 0;
        a.hit.v += 7;
        if (e.normal && Number.isFinite(e.normal.x + e.normal.y + e.normal.z) && e.normal.x * e.normal.x + e.normal.y * e.normal.y + e.normal.z * e.normal.z > 0.25) {
          a.normal.set(e.normal.x, e.normal.y, e.normal.z).normalize();
          a.wantNormal = false;
        }
        break;
      }
      case 'lineFizzled': {
        const a = this.arms[e.hand];
        if (a.phase === 'rest' || a.phase === 'retract') {
          a.phase = 'poke';
          a.t = 0;
          a.dur = 0.32;
        }
        break;
      }
      case 'highFive': {
        const a = this.arms[e.hand];
        a.hit.v += 9 + 6 * (Number.isFinite(e.quality) ? Math.min(1, Math.max(0, e.quality)) : 0);
        a.amp = Math.max(a.amp, 0.16);
        a.wob = 0;
        break;
      }
      case 'slap':
        if (e.hit !== 'air') {
          this.arms[e.hand].hit.v += 11;
          this.arms[e.hand].amp = Math.max(this.arms[e.hand].amp, 0.18);
        }
        break;
      case 'landed': {
        // The hands carry on down.
        const k = Math.min(1, Math.max(0, (Number.isFinite(e.impact) ? e.impact : 0) / 20));
        this.arms.left.rest.v.y -= 5 * k;
        this.arms.right.rest.v.y -= 5 * k;
        break;
      }
      default:
        break;
    }
  }

  /** Forget lines in flight and put both arms at rest (teleports). */
  reset(): void {
    for (const h of ['left', 'right'] as const) {
      const a = this.arms[h];
      a.phase = 'rest';
      a.amp = 0;
      a.t = 0;
      a.grab = 0;
      a.rest.x.set(NaN, 0, 0);
      a.hit.snap(0);
      a.joints.fill(NaN);
    }
  }

  /** Throw the resting hands about (body frame, m/s): a pop, a sneeze. */
  fling(x: number, y: number, z: number): void {
    this.arms.left.rest.v.add(tmp.set(x, y, z));
    this.arms.right.rest.v.add(tmp.set(-x, y, z));
  }

  /** The middle of the palm of `hand` (car frame): on the anchor while it holds, on the target of a slap. */
  palmOf(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    const a = this.arms[hand];
    return out.copy(PALM).applyQuaternion(a.q).add(a.wrist);
  }

  /** The centre of ring `i` (0 at the shoulder … ARM_SEGMENTS at the wrist), car frame, as last posed. */
  ring(hand: Hand, i: number, out: THREE.Vector3): THREE.Vector3 {
    return out.fromArray(this.arms[hand].centres, Math.min(SEG, Math.max(0, i)) * 3);
  }

  /** The radius of ring `i` of `hand`'s arm, before the shader's minimum size. */
  ringRadius(hand: Hand, i: number): number {
    return this.arms[hand].radii[Math.min(SEG, Math.max(0, i))];
  }

  /** What the arm of `hand` is doing. */
  phase(hand: Hand): ArmPhase {
    return this.arms[hand].phase;
  }

  /** The arm's length from its shoulder to its wrist, as last posed (m). */
  length(hand: Hand): number {
    return this.arms[hand].length;
  }

  update(f: FrameState, pose: CarPose, wishes: Wishes, acting: HeroActing | null, dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.time += dt;
    qInv.copy(pose.carQ).invert();
    U.set(0, 1, 0).applyQuaternion(pose.bodyQ);
    const L = this.arms.left;
    const R = this.arms.right;
    L.gone = acting?.leftGone === true && !(wishes.pull > 0);
    R.gone = acting?.rightGone === true && !(wishes.pull < 0);
    const out = acting ? (Number.isFinite(acting.arms) ? Math.min(1, Math.max(0, acting.arms)) : 1) : 1;
    // (An arm held open at the side has its fingers as far apart as they go.)
    this.askedShape[0] = acting ? (acting.left.shape === 'open' ? 'spread' : acting.left.shape) : 'flat';
    this.askedShape[1] = acting ? (acting.right.shape === 'open' ? 'spread' : acting.right.shape) : 'flat';
    // An arm being taken off hangs from the hand (or the mouth) that pulls: that one is posed first.
    const first = wishes.pull > 0 ? R : L;
    const second = first === L ? R : L;
    this.arm(first, f, pose, wishes, acting, out, dt);
    this.arm(second, f, pose, wishes, acting, out, dt);
  }

  // -------------------------------------------------------------------------------------------

  /** One arm: where its hand is, the curve to it from the window, the bones along it, the hand's joints. */
  private arm(a: Arm, f: FrameState, pose: CarPose, wishes: Wishes, acting: HeroActing | null, out: number, dt: number): void {
    const slot = a.side > 0 ? 0 : 1;
    const wish = a.side > 0 ? wishes.left : wishes.right;
    const rope = a.side > 0 ? f.left : f.right;
    out = Math.min(out, wish.out);
    a.out.step(out, dt);
    if (!Number.isFinite(a.out.x + a.out.v)) a.out.snap(out);
    const shown = out <= 0 && a.out.x < 0.05 ? 0 : Math.min(1.3, Math.max(0, a.out.x));
    // The window opens as soon as anything wants out of it.
    const pane = smoothstep(0.02, 0.3, shown);
    const cabin = this.uniforms.uCabin.value;
    if (slot === 0) cabin.x = a.gone ? 0 : pane;
    else cabin.y = a.gone ? 0 : pane;
    if (a.gone || shown < 0.02) {
      for (let i = 0; i < RINGS; i++) this.rig.hide(armBone(a.side > 0) + i);
      hideHand(this.rig, a.side > 0);
      a.length = 0;
      a.phase = 'rest';
      a.wrist.set(a.side * CAR.shoulder.x, CAR.shoulder.y, CAR.shoulder.z).applyMatrix4(pose.bodyLocal);
      this.uniforms.uHandAt.value[slot].copy(a.wrist);
      a.rest.x.set(NaN, 0, 0);
      return;
    }
    S.set(a.side * CAR.shoulder.x, CAR.shoulder.y, CAR.shoulder.z).applyMatrix4(pose.bodyLocal);
    O.set(a.side, 0, 0).applyQuaternion(pose.bodyQ);
    this.own(a, wish, rope, f, pose, dt);
    const hand = acting ? (a.side > 0 ? acting.left : acting.right) : null;
    this.asked(a, hand, f, pose);
    this.tuck(a, shown, pose);
    this.place(a, dt);
    this.curve(a, wish, wishes, rope, f, pose);
    this.write(a, slot);
    this.finish(a, wish, f, slot, dt);
  }

  /** The hand's own pose: on its line, or where the actor's wish and the springs have it. Into palmAt, a.q. */
  private own(a: Arm, wish: HandWish, rope: RopeFrame, f: FrameState, pose: CarPose, dt: number): void {
    // The resting hand is always kept up, so there is somewhere to come back to.
    a.rest.omega = hz(wish.hz);
    a.rest.zeta = wish.zeta;
    a.point.omega = a.palm.omega = hz(wish.hz * 1.25);
    a.point.zeta = a.palm.zeta = Math.min(1, wish.zeta + 0.1);
    if (Number.isFinite(a.rest.x.x)) {
      a.rest.step(wish.wrist, dt);
      a.point.step(wish.point, dt);
      a.palm.step(wish.palm, dt);
    }
    if (!Number.isFinite(a.rest.x.x + a.rest.x.y + a.rest.x.z + a.rest.v.x + a.rest.v.y + a.rest.v.z + a.point.x.x + a.point.x.y + a.point.x.z + a.palm.x.x + a.palm.x.y + a.palm.x.z)) {
      a.rest.snap(wish.wrist);
      a.point.snap(wish.point);
      a.palm.snap(wish.palm);
    }
    palmFrame(a.point.x, a.palm.x, false, restQ).premultiply(pose.bodyQ);
    restP.copy(PALM).applyQuaternion(restQ).add(tmp.copy(a.rest.x).applyMatrix4(pose.bodyLocal));

    // The anchor's normal, once the line is out.
    if (a.wantNormal && rope.active) {
      const target = a.hand === 'left' ? f.targetLeft : f.targetRight;
      if (target.valid && target.normal.lengthSq() > 0.25) a.normal.copy(target.normal).normalize();
      else a.normal.subVectors(f.position, rope.anchor).normalize();
      a.wantNormal = false;
    }
    if (!(a.normal.lengthSq() > 0.5)) a.normal.copy(f.up);

    if (rope.active) {
      if (a.phase !== 'hold' && rope.phase === 'attached') a.grab = 0;
      a.phase = rope.phase === 'attached' ? 'hold' : 'reach';
    } else if (a.phase === 'reach' || a.phase === 'hold') {
      a.phase = 'retract';
      this.palmOf(a.hand, tmp).applyMatrix4(pose.carMatrix);
      a.from.copy(tmp);
      a.fromQ.copy(a.q);
      a.t = 0;
      a.dur = Math.min(0.32, 0.1 + a.length / 220);
    }
    a.shape = wish.shape;
    a.taut = 0;
    a.slack = 0;
    switch (a.phase) {
      case 'reach': {
        // The wrist is on the line's tip, the open hand ahead of it.
        toCar(rope.tip, pose, tmp);
        D.subVectors(tmp, S);
        if (!(D.lengthSq() > 1e-8)) D.copy(O);
        palmFrame(D, tmp2.copy(U).negate(), false, a.q);
        palmAt.copy(PALM).applyQuaternion(a.q).add(tmp);
        a.shape = 'spread';
        break;
      }
      case 'hold': {
        toCar(rope.anchor, pose, palmAt);
        D.subVectors(palmAt, S).normalize();
        a.grab = Math.min(1, a.grab + dt / 0.07);
        if (pose.towed) {
          // Holding on to a bumper: fingers hooked over it, knuckles up.
          palmFrame(D, tmp2.copy(U).negate(), false, a.q);
          a.shape = 'hook';
          a.taut = 1;
        } else {
          // Slapped flat on the wall, fingers on past where the arm comes from.
          palmFrame(D, tmp2.copy(U).negate(), false, goalQ);
          tmp2.copy(a.normal).negate().applyQuaternion(qInv);
          palmFrame(tmp.copy(D).addScaledVector(U, 0.15), tmp2, true, a.q);
          if (a.grab < 1) a.q.copy(goalQ.slerp(a.q, a.grab));
          a.shape = 'cling';
          // A zip reels the car in along a taut arm, whatever the line's rest length says.
          a.taut = f.mode === 'zipping' ? 1 : Math.min(1, rope.tension * 3);
        }
        const slack = Math.max(0, rope.length - rope.anchor.distanceTo(f.position));
        const span = palmAt.distanceTo(S);
        a.slack = Math.min(0.3 * span, Math.sqrt((3 / 8) * span * slack)) * (1 - a.taut);
        // Going slack kicks a lazy wobble.
        if (a.lastTension > 0.3 && rope.tension < 0.05) a.amp = Math.max(a.amp, 0.2);
        a.lastTension = rope.tension;
        break;
      }
      case 'retract': {
        a.t += dt;
        const u = Math.min(1, a.t / Math.max(a.dur, 1e-3));
        // Accelerating, like a tape measure, all the way into the window.
        toCar(a.from, pose, tmp);
        palmAt.copy(tmp).lerp(restP, u * u);
        a.q.slerpQuaternions(a.fromQ, restQ, u);
        a.shape = u < 0.8 ? 'relaxed' : wish.shape;
        if (u >= 1) {
          a.phase = 'rest';
          // Arrive with the speed it came in at: the resting hand overshoots and wobbles.
          tmp.subVectors(restP, tmp);
          const l = tmp.length();
          if (l > 1e-6) a.rest.v.addScaledVector(tmp.applyQuaternion(tmpQ.copy(pose.bodyQ).invert()).divideScalar(l), Math.min(7, 2 + l * 0.3));
          a.amp = Math.max(a.amp, 0.14);
        }
        break;
      }
      case 'poke': {
        // A press that found nothing: a quick grab at the air and back.
        a.t += dt;
        const u = Math.min(1, a.t / a.dur);
        const k = Math.sin(Math.PI * u);
        tmp.set(0.6 * a.side, 0.62, 0.55).normalize().applyQuaternion(pose.bodyQ);
        palmFrame(tmp, tmp2.copy(U).negate(), false, goalQ);
        a.q.slerpQuaternions(restQ, goalQ, Math.min(1, 2 * k));
        palmAt.copy(restP).addScaledVector(tmp, 2.4 * k);
        a.shape = u < 0.45 ? 'spread' : 'fist';
        if (u >= 1) a.phase = 'rest';
        break;
      }
      default:
        palmAt.copy(restP);
        a.q.copy(restQ);
    }
    if (!Number.isFinite(palmAt.x + palmAt.y + palmAt.z)) palmAt.copy(restP);
    if (!Number.isFinite(palmAt.x + palmAt.y + palmAt.z)) palmAt.copy(S);
    if (!Number.isFinite(a.q.x + a.q.y + a.q.z + a.q.w)) a.q.identity();

    // The wobble: kicked by a landing line or a snap back, damped hard once taut.
    a.amp *= Math.exp(-(3 + 9 * a.taut) * dt);
    a.wob += dt * 2 * Math.PI * 5.5;
    if (a.wob > 1e4) a.wob -= 1e4;
  }

  /** On top of that, what the play layer or the story asks of this very hand. */
  private asked(a: Arm, ask: HandActing | null, f: FrameState, pose: CarPose): void {
    const w = ask && ask.weight > 0 ? Math.min(1, ask.weight) : 0;
    a.weight = Number.isFinite(w) ? w : 0;
    scale.setScalar(1);
    if (!ask || a.weight <= 0) return;
    toCar(ask.target, pose, goalP);
    if (!Number.isFinite(goalP.x + goalP.y + goalP.z)) {
      a.weight = 0;
      return;
    }
    D.subVectors(goalP, S);
    if (D.lengthSq() < 1e-8) D.copy(O);
    D.normalize();
    tmp2.set(ask.palm.x, ask.palm.y, ask.palm.z);
    const faces = tmp2.lengthSq() > 0.25;
    const pushes = ask.shape === 'flat' || ask.shape === 'open';
    if (faces) {
      tmp2.normalize().applyQuaternion(qInv);
      // Fingers up for a five; along the arm for a grip.
      if (ask.shape === 'open') tmp.copy(D).multiplyScalar(0.8).addScaledVector(U, 0.62);
      else if (pushes) tmp.copy(U).addScaledVector(D, 0.45);
      else tmp.copy(D);
      palmFrame(tmp, tmp2, true, goalQ);
    } else if (pushes) palmFrame(tmp.copy(U).addScaledVector(D, 0.3), D, true, goalQ);
    else palmFrame(D, tmp2.copy(U).negate(), false, goalQ);
    const own = tmp.copy(palmAt);
    if (a.weight >= 1) {
      palmAt.copy(goalP);
      a.q.copy(goalQ);
    } else {
      palmAt.lerpVectors(own, goalP, a.weight);
      a.q.slerp(goalQ, a.weight);
    }
    if (pushes) scale.setScalar(1 + GROW * a.weight);
    // Rubber: an arm held out bounces in the wind (the palm stays where it was asked to be).
    const wind = smoothstep(4, 26, f.speed) * a.weight;
    a.amp = Math.max(a.amp, 0.075 * wind);
    if (a.phase !== 'hold' && a.phase !== 'reach') a.taut = Math.max(a.taut, 0.35 * a.weight);
  }

  /** On its way out of the window (or back in): inside, fingertips over the sill, out. */
  private tuck(a: Arm, shown: number, pose: CarPose): void {
    if (Math.abs(shown - 1) < 1e-4) return;
    if (shown < 1) {
      const out = smoothstep(0.42, 1, shown);
      tmp.set(a.side * 0.3, 0.86, 0.04).lerp(tmp2.set(a.side * 0.585, 0.985, 0.06), smoothstep(0.08, 0.4, shown)).applyMatrix4(pose.bodyLocal);
      palmFrame(tmp2.set(a.side * 0.75, 0.1, 0.1).applyQuaternion(pose.bodyQ), P1.copy(U).negate(), false, goalQ);
      palmAt.lerpVectors(tmp, palmAt, out);
      a.q.copy(goalQ.slerp(a.q, out));
      scale.multiplyScalar(0.5 + 0.5 * smoothstep(0.1, 0.75, shown));
      if (out < 0.5) a.shape = 'claw';
    } else {
      // Past 1 the spring overshoots: the arm is thrown out further than it is long.
      palmAt.addScaledVector(O, (shown - 1) * 1.6);
      scale.multiplyScalar(1 + (shown - 1) * 0.6);
    }
  }

  /** The glove squashes on what it hits; the wrist follows from the palm. */
  private place(a: Arm, dt: number): void {
    a.hit.step(0, dt);
    if (!Number.isFinite(a.hit.x + a.hit.v)) a.hit.snap(0);
    const h = Math.min(0.9, Math.max(-0.5, a.hit.x));
    scale.x *= 1 + 0.28 * h;
    scale.z *= 1 + 0.2 * h;
    scale.y *= 1 - 0.5 * h;
    a.wrist.copy(PALM).multiply(scale).applyQuaternion(a.q).negate().add(palmAt);
    palmM.compose(a.wrist, a.q, scale);
  }

  /** The arm's centre line: a cubic Bézier out of the window and round to the hand, sagging and wobbling. */
  private curve(a: Arm, wish: HandWish, wishes: Wishes, rope: RopeFrame, f: FrameState, pose: CarPose): void {
    const pulled = wishes.pull * a.side > 0;
    let from = 0;
    if (pulled) {
      // Where the other hand (or the mouth) has hold of it.
      if (wishes.bite) G.copy(CAR.mouth).applyMatrix4(pose.bodyLocal);
      else this.palmOf(a.side > 0 ? 'right' : 'left', G);
      if (!wishes.loose) {
        // Stretched thin from the socket to the grip, then on to its own limp end.
        from = Math.round(SEG * 0.4);
        D.subVectors(G, S);
        const l = D.length() || 1;
        for (let i = 0; i < from; i++) {
          const k = i * 3;
          const u = i / from;
          a.centres[k] = S.x + D.x * u;
          a.centres[k + 1] = S.y + D.y * u + 0.03 * Math.sin(Math.PI * u) * Math.sin(this.time * 70);
          a.centres[k + 2] = S.z + D.z * u;
          tangents[k] = D.x / l;
          tangents[k + 1] = D.y / l;
          tangents[k + 2] = D.z / l;
          a.radii[i] = R0 * Math.max(0.42, 1 - 1.1 * wishes.strain * Math.sin(Math.PI * Math.min(1, u * 1.15)));
        }
      }
      S.copy(G);
      O.set(0, -1, 0);
    }
    D.subVectors(a.wrist, S);
    let L = D.length();
    if (L < 1e-4) {
      D.copy(O);
      L = 1e-4;
    } else D.divideScalar(L);
    a.length = L;
    const long = smoothstep(1.2, 4, L);
    if (!pulled && wish.root.lengthSq() > 0.01 && a.phase === 'rest' && a.weight < 0.5) T0.copy(wish.root).applyQuaternion(pose.bodyQ).normalize();
    else T0.copy(O).addScaledVector(U, pulled ? 0 : 0.25 * (1 - long)).addScaledVector(D, 0.4 + 1.6 * long).normalize();
    // Into the wrist: along the hand when the arm is loose, straight at it when it is stretched.
    zAx.set(0, 0, 1).applyQuaternion(a.q);
    T3.copy(zAx).multiplyScalar(0.85 - 0.75 * long).addScaledVector(D, 0.45 + 0.6 * long);
    if (!(T3.lengthSq() > 1e-3)) T3.copy(D);
    T3.normalize();
    // A loose arm is longer than the way to its hand: the rest of it goes into the elbow.
    const spare = Math.max(0, L0 + wish.slack - L);
    P1.copy(S).addScaledVector(T0, Math.min(0.42, 0.42 * L) + 0.5 * spare);
    P2.copy(a.wrist).addScaledVector(T3, -(Math.min(0.42, 0.4 * L) + 0.46 * spare));
    // Sag down the planet's up, a wobble across.
    sag.copy(f.up).negate().applyQuaternion(qInv);
    sag.addScaledVector(D, -sag.dot(D));
    if (sag.lengthSq() < 1e-8) sag.set(0, -1, 0).addScaledVector(D, D.y);
    if (sag.lengthSq() < 1e-8) sag.set(1, 0, 0).addScaledVector(D, -D.x);
    sag.normalize();
    lat.crossVectors(D, sag).normalize();
    const flying = a.phase === 'reach' ? 0.05 * Math.min(1, L / 4) : 0;
    const lateral = Math.min(1, L / 1.5);
    const depth = a.slack;
    // Thinner as it stretches (a rubber hose keeps its volume), most in the middle.
    let r = R0 * Math.max(0.45, Math.sqrt(L0 / Math.max(L, L0)));
    if (rope.active && rope.elastic) r *= 1 - 0.3 * Math.min(1, rope.tension);
    const pinch = 0.25 * smoothstep(1.5, 12, L);
    const w1 = Math.sin(a.wob);
    const w2 = Math.sin(1.7 * a.wob + 1);
    const c = a.centres;
    const n = SEG - from;
    for (let i = from; i < RINGS; i++) {
      const u = (i - from) / n;
      const v = 1 - u;
      const env = Math.sin(Math.PI * u);
      const off = depth * 4 * u * v;
      const wob = (a.amp * (env * w1 + 0.45 * Math.sin(2 * Math.PI * u) * w2) + flying * env * Math.sin(u * 16 - this.time * 50)) * lateral;
      const b0 = v * v * v;
      const b1 = 3 * v * v * u;
      const b2 = 3 * v * u * u;
      const b3 = u * u * u;
      const k = i * 3;
      c[k] = S.x * b0 + P1.x * b1 + P2.x * b2 + a.wrist.x * b3 + sag.x * off + lat.x * wob;
      c[k + 1] = S.y * b0 + P1.y * b1 + P2.y * b2 + a.wrist.y * b3 + sag.y * off + lat.y * wob;
      c[k + 2] = S.z * b0 + P1.z * b1 + P2.z * b2 + a.wrist.z * b3 + sag.z * off + lat.z * wob;
      // Its derivative.
      const d0 = 3 * v * v;
      const d1 = 6 * v * u;
      const d2 = 3 * u * u;
      const ds = depth * 4 * (1 - 2 * u);
      tan.set(
        (P1.x - S.x) * d0 + (P2.x - P1.x) * d1 + (a.wrist.x - P2.x) * d2 + sag.x * ds,
        (P1.y - S.y) * d0 + (P2.y - P1.y) * d1 + (a.wrist.y - P2.y) * d2 + sag.y * ds,
        (P1.z - S.z) * d0 + (P2.z - P1.z) * d1 + (a.wrist.z - P2.z) * d2 + sag.z * ds,
      );
      if (tan.lengthSq() < 1e-10) tan.copy(D);
      tan.normalize();
      tangents[k] = tan.x;
      tangents[k + 1] = tan.y;
      tangents[k + 2] = tan.z;
      const muscle = (u - 0.6) / 0.13;
      a.radii[i] = r * (1 - pinch * env) * (i === SEG ? 0.9 : 1) * (1 + 1.9 * wish.bulge * Math.exp(-muscle * muscle));
    }
    // An arm that has come off ends in a rounded stub, not an open pipe.
    if (pulled && wishes.loose) {
      a.radii[0] = 0.0001;
      a.radii[1] *= 0.86;
    }
    // The first ring's frame, for parallel transport: up across the arm.
    nrm.copy(U);
    tan.fromArray(tangents, 0);
    nrm.addScaledVector(tan, -nrm.dot(tan));
    if (nrm.lengthSq() < 1e-8) nrm.set(0, 0, 1).addScaledVector(tan, -tan.z);
    if (nrm.lengthSq() < 1e-8) nrm.copy(sag);
    nrm.normalize();
  }

  /** The rings' bones, framed by parallel transport. */
  private write(a: Arm, slot: number): void {
    const first = armBone(a.side > 0);
    const c = a.centres;
    for (let i = 0; i < RINGS; i++) {
      const k = i * 3;
      tan.set(tangents[k], tangents[k + 1], tangents[k + 2]);
      nrm.addScaledVector(tan, -nrm.dot(tan));
      if (nrm.lengthSq() < 1e-10) nrm.copy(sag);
      nrm.normalize();
      bin.crossVectors(tan, nrm);
      const s = a.radii[i] / R0;
      this.rig.axes(first + i, nrm.x * s, nrm.y * s, nrm.z * s, bin.x * s, bin.y * s, bin.z * s, tan.x, tan.y, tan.z, c[k], c[k + 1], c[k + 2]);
    }
    this.uniforms.uHose.value[slot].x = 1 - smoothstep(1.3, 3, a.length);
  }

  /** The hand's joints: its shape, fluttering in the wind, trailing behind the hand's own movement. */
  private finish(a: Arm, wish: HandWish, f: FrameState, slot: number, dt: number): void {
    const own = SHAPES[a.shape] ?? SHAPES.relaxed;
    const m = a.mix;
    m.set(own);
    const acted = a.weight;
    if (a.phase === 'rest') {
      for (let k = 0; k < 3; k++) {
        m[k * 3] += wish.curl[k];
        m[k * 3 + 1] += wish.curl[k] * 0.8;
      }
      // Fingers lag behind the palm: moving palm first bends them back.
      tmp.copy(a.palm.x);
      const lag = Math.min(0.5, Math.max(-0.5, 0.055 * tmp.dot(a.rest.v)));
      for (let k = 0; k < 3; k++) m[k * 3] -= lag;
    }
    this.joints(a, m, acted, f, slot, dt);
  }

  private joints(a: Arm, m: Float32Array, acted: number, f: FrameState, slot: number, dt: number): void {
    if (acted > 0) {
      const ask = this.askedShape[slot];
      const to = SHAPES[ask] ?? SHAPES.flat;
      for (let i = 0; i < JOINTS; i++) m[i] += (to[i] - m[i]) * Math.min(1, acted * 1.6);
    }
    const wind = smoothstep(8, 40, f.speed) * (a.phase === 'hold' ? 0 : 1);
    if (wind > 0) for (let k = 0; k < 3; k++) m[k * 3] += 0.1 * wind * Math.sin(this.time * 34 + k * 1.9 + slot * 2.6);
    const x = a.joints;
    const v = a.jointsV;
    if (!Number.isFinite(x[0])) {
      x.set(m);
      v.fill(0);
    }
    springCoefficients(hz(acted > 0.5 ? 16 : 8.5), 0.62, dt, co);
    for (let i = 0; i < JOINTS; i++) {
      const d = x[i] - m[i];
      x[i] = m[i] + co.a * d + co.b * v[i];
      v[i] = co.c * d + co.d * v[i];
      if (!Number.isFinite(x[i] + v[i])) {
        x[i] = m[i];
        v[i] = 0;
      }
    }
    // The cuff turns part of the way towards the arm that comes into it.
    tan.fromArray(tangents, SEG * 3).applyQuaternion(tmpQ.copy(a.q).invert());
    const cuff = Math.min(0.75, Math.max(-0.75, 0.65 * Math.atan2(-tan.y, Math.max(tan.z, 0.2))));
    writeHand(this.rig, a.side > 0, palmM, this.puppet ? jaw(x, m) : x, Number.isFinite(cuff) ? cuff : 0);
    this.uniforms.uHandAt.value[slot].copy(a.wrist);
  }

}

const tmpQ = new THREE.Quaternion();

/** A sock puppet's jaw from any shape: open hands are open mouths. */
function jaw(x: Float32Array, out: Float32Array): Float32Array {
  const shut = Math.min(1, Math.max(0, (x[0] + x[3] + x[6]) / 3 / 1.2));
  for (let k = 0; k < 3; k++) {
    out[k * 3] = 0.05 + 0.2 * shut - 0.12 * (1 - shut);
    out[k * 3 + 1] = 0.12 + 0.3 * shut;
    out[k * 3 + 2] = k === 0 ? -0.2 : k === 2 ? 0.22 : 0;
  }
  // The thumb is the lower jaw, under the palm.
  const drop = 0.95 * (1 - shut) + 0.12;
  out[9] = 0.02;
  out[10] = -Math.sin(drop + 0.25);
  out[11] = Math.cos(drop + 0.25);
  out[12] = 0;
  out[13] = -Math.sin(drop);
  out[14] = Math.cos(drop);
  return out;
}

/** A place in the root's frame (planet-local metres) in the car's. */
function toCar(p: { x: number; y: number; z: number }, pose: CarPose, out: THREE.Vector3): THREE.Vector3 {
  return out.set(p.x - pose.carPos.x, p.y - pose.carPos.y, p.z - pose.carPos.z).applyQuaternion(qInv);
}

function newArm(hand: Hand, side: number): Arm {
  const rest = new VecSpring(hz(4.5), 0.5);
  rest.x.set(NaN, 0, 0);
  return {
    hand,
    side,
    phase: 'rest',
    wrist: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    rest,
    point: new VecSpring(hz(6), 0.6),
    palm: new VecSpring(hz(6), 0.6),
    from: new THREE.Vector3(),
    fromQ: new THREE.Quaternion(),
    t: 0,
    dur: 0.2,
    normal: new THREE.Vector3(0, 1, 0),
    wantNormal: false,
    grab: 0,
    amp: 0,
    wob: 0,
    lastTension: 0,
    taut: 0,
    slack: 0,
    length: 0,
    shape: 'relaxed',
    weight: 0,
    joints: new Float32Array(JOINTS).fill(NaN),
    jointsV: new Float32Array(JOINTS),
    mix: new Float32Array(JOINTS),
    out: new Spring(1, hz(3.6), 0.42),
    hit: new Spring(0, hz(8), 0.3),
    gone: false,
    centres: new Float32Array(RINGS * 3),
    radii: new Float32Array(RINGS).fill(R0),
  };
}
