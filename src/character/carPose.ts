/**
 * The car's pose (CAR WITH ARMS?): simulation state in, the car's transform, its body's springy
 * lean, squash and stretch, its wheels and its face out. No animation clips: like the hero before
 * it, the pose is computed every frame from the snapshot, so whatever the physics does, the car
 * follows.
 *
 * - **Where the car is.** On a surface its tyres sit on the contact plane, `standHeight` below the
 *   centre of mass along the contact normal (`bodyRadius` on a wall-run, where the simulation keeps
 *   its sphere against the wall). Off it, the car hangs a little below the centre of mass, or below
 *   its window on a line. The offset between the centre of mass and the car's middle is sprung, so
 *   a change of contact is a glide, and in the air the car turns about its own middle.
 * - **Which way it faces** (one rotation spring, stiff on the ground, loose and cartoonish in the
 *   air): driving, its up is the contact normal and its nose the heading (a drift leads the travel);
 *   on a wall its wheels are on the wall; in the air the nose pitches toward the velocity (nose
 *   down in a dive); swinging, the nose follows the velocity and the car hangs from the arm's window,
 *   that side up; on two lines its roof turns toward them; zipping, the nose
 *   points at the anchor; a hard landing is a barrel roll.
 * - **The body on its springs** (in the car's frame): it rolls out of turns and more in a drift,
 *   squats on the throttle and dives under braking, bobs on its suspension, squashes on landings and
 *   bounces back, stretches along a zip, crumples on a head-on crash. The wheels stay on the ground,
 *   droop in the air, spin by distance and steer.
 * - **Tricks**: the simulation's flips, rolls and spins turn the car about its own axes by exactly
 *   the angle it says; when one ends the car swings a little past upright and back. One landed on
 *   half way round (a bail) is caught by the springs from wherever it was, and wobbles.
 * - **Acting** (wish.ts) leans, twists, squashes and hops the body on top of all that, through the
 *   same springs, so a bow has weight and a sneeze rocks the car. The face is face.ts's.
 *
 * Imports nothing from rendering: it runs in Node tests.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { GameEvent, Hand, TrickId } from '../contracts/game';
import { CAR } from './carModel';
import { type FrameState, orthonormalTo, smoothstep } from './frame';
import { QuatSpring, Spring, VecSpring, hz } from './spring';
import type { Wishes } from './wish';

export interface CarPoseOptions {
  /** Height of the centre of mass above the contact plane on a surface (default 1.0 m). */
  standHeight?: number;
  /** The collision sphere's radius: its distance from a wall during a wall-run (default 0.45 m). */
  bodyRadius?: number;
}

export const DEFAULT_CAR_STAND_HEIGHT = 1.0;
export const DEFAULT_BODY_RADIUS = 0.45;

/** How far the car hangs below its centre of mass on a line (its window near the line's end). */
const HANG = 0.5;
/**
 * Hanging from one arm: how far from the middle of the roof toward the arm's window the pull comes in (rad).
 * All the way to the window (a right angle) the car lay on its side and showed its belly at every swing.
 */
const SHOULDER = 40 * (Math.PI / 180);
/** A barrel roll after a hard landing lasts this long (the simulation's roll time). */
const ROLL_TIME = 0.55;
/** A flourish after a perfect release takes this long (s), and half as long again for the second turn. */
const TRICK_TIME = 0.65;
/**
 * The flourishes, one after the other for perfect releases in a row: about which of the car's axes, which
 * way (0: away from the arm that let go), how many turns.
 */
const FLOURISHES: readonly (readonly [axis: number, way: number, turns: number])[] = [
  [2, 0, 1], // a corkscrew
  [0, -1, 1], // a backflip
  [1, 0, 1], // a flat spin
  [2, 0, 2], // two corkscrews
  [0, 1, 1], // a front flip
  [1, 0, 2],
];
const MAX_STEER = 0.45;
/** Which of the car's axes a trick turns about (0 left, 1 up, 2 forward), and which way. */
const TRICK_AXIS: Record<TrickId, number> = { frontflip: 0, backflip: 0, rollLeft: 2, rollRight: 2, spinLeft: 1, spinRight: 1, jazz: 1 };
const TRICK_SIGN: Record<TrickId, number> = { frontflip: 1, backflip: -1, rollLeft: -1, rollRight: 1, spinLeft: 1, spinRight: -1, jazz: 0 };

const tmp = new Vector3();
const tmp2 = new Vector3();
const fwdT = new Vector3();
const upT = new Vector3();
const leftT = new Vector3();
const anchorDir = new Vector3();
const basis = new Matrix4();
const qT = new Quaternion();
const qa = new Quaternion();
const mA = new Matrix4();
const ONE = new Vector3(1, 1, 1);

export class CarPose {
  readonly standHeight: number;
  readonly bodyRadius: number;

  // --- Outputs, in the root's frame -------------------------------------------------------------
  /** The car frame's origin: on the ground under the middle of the car. */
  readonly carPos = new Vector3();
  readonly carQ = new Quaternion();
  /** The car's axes (from carQ): its left, up and forward. */
  readonly left = new Vector3(0, 0, -1);
  readonly up = new Vector3(0, 1, 0);
  readonly forward = new Vector3(1, 0, 0);
  /** The car's middle (where it turns in the air). */
  readonly centre = new Vector3();
  /** The car frame, and the body's frame (both to the root's frame); the body's in the car's. */
  readonly carMatrix = new Matrix4();
  readonly bodyMatrix = new Matrix4();
  readonly bodyLocal = new Matrix4();
  /** The car's acceleration (m/s², car frame), smoothed: what loose things lag behind. */
  readonly accel = new Vector3();
  /** Rate of turn about the car's up (rad/s, + left). */
  yawRate = 0;

  // --- The body in the car's frame --------------------------------------------------------------
  readonly bodyQ = new Quaternion();
  /** How far the body rides up on its suspension (m). */
  bodyLift = 0;
  readonly bodyScale = new Vector3(1, 1, 1);

  // --- Wheels -----------------------------------------------------------------------------------
  /** Spin angles (rad) of the front and rear wheels, the front wheels' steer (rad, + left). */
  spinFront = 0;
  spinRear = 0;
  /** How fast the wheels go round (rad/s, whichever way). */
  turning = 0;
  steerAngle = 0;
  /** How far the wheels hang below the body's rest in the air (m). */
  droop = 0;
  /** What it stands on: the wheels' radius, how far out they are, how much higher they carry the body (m). */
  wheelRadius: number = CAR.wheelRadius;
  track: number = CAR.wheelX;
  private ride = 0;

  /** Seconds of dizziness left (a crash, a trick landed on its side). */
  dizzy = 0;

  /** True while the tyres are on a surface (the contact pose). */
  grounded = false;
  /** On its wheels with a line on something ahead: being pulled along, not swinging. */
  towed = false;
  /** On its wheels on something that moves by itself (a bus): the wheels stand still. */
  riding = false;

  // --- Springs ----------------------------------------------------------------------------------
  private readonly orient = new QuatSpring(hz(8), 0.9);
  private readonly offset = new VecSpring(hz(6), 0.85);
  private readonly roll = new Spring(0, hz(2.2), 0.45);
  private readonly pitch = new Spring(0, hz(2.4), 0.45);
  private readonly bob = new Spring(0, hz(3.2), 0.35);
  private readonly squash = new Spring(0, hz(3), 0.3);
  private readonly stretch = new Spring(0, hz(4), 0.5);
  private readonly crumple = new Spring(0, hz(2.5), 0.35);
  private readonly droopS = new Spring(0, hz(5), 0.6);
  private readonly steerS = new Spring(0, hz(7), 1);
  private readonly yawS = new Spring(0, hz(4.5), 0.42);
  private readonly hopS = new Spring(0, hz(5), 0.6);
  /** Which way its nose points while it hangs, when the story has a wish (`HeroActing.facing`). */
  facing: Readonly<{ x: number; y: number; z: number }> | null = null;
  /** How far past the end of a trick the car swings (rad), about the trick's axis. */
  private readonly settle = new Spring(0, hz(1.9), 0.42);
  private settleAxis = 2;
  private lastTrick: TrickId | null = null;
  private lastTrickAngle = 0;
  /** Seconds of looser springs left after a bail. */
  private floppy = 0;

  private readonly prevFwd = new Vector3();
  private readonly prevVel = new Vector3();
  private coast = 0;
  private rollSpeed = 0;
  private longAccel = 0;
  private prevAlong = 0;
  private time = 0;
  private rollDir = 1;
  private latSign = 1;
  /** A trick in progress: seconds into it (−1: none), about which axis and which way. */
  private trickT = -1;
  private trickAxis = 2;
  private trickDir = 1;
  private trickTime = TRICK_TIME;
  private first = true;

  constructor(o: CarPoseOptions = {}) {
    this.standHeight = o.standHeight ?? DEFAULT_CAR_STAND_HEIGHT;
    this.bodyRadius = o.bodyRadius ?? DEFAULT_BODY_RADIUS;
  }

  /** Snap everything to the next frame's pose (teleports, respawns). */
  reset(): void {
    this.first = true;
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'landed': {
        const k = Math.min(1, Math.max(0, (Number.isFinite(e.impact) ? e.impact : 0) / 20));
        this.squash.v += 2.4 * k + 0.4;
        this.bob.v -= 1.4 * k;
        break;
      }
      case 'stumble':
        this.crumple.v -= 3.2;
        this.pitch.v -= 4;
        this.dizzy = 1.4;
        break;
      case 'trickBail':
        // Down on its side: it crumples, bounces and sits up seeing stars.
        this.crumple.v -= 3.6;
        this.squash.v += 3;
        this.bob.v += 2.6;
        this.roll.v += this.latSign * 4;
        this.dizzy = 2.1;
        this.floppy = 0.9;
        break;
      case 'vehicleHit':
        if (e.how === 'bump' || e.how === 'glance') {
          const k = Math.min(1, Math.max(0, (Number.isFinite(e.speed) ? e.speed : 0) / 18));
          this.crumple.v -= (e.how === 'bump' ? 2.4 : 1.2) * k;
          this.bob.v += 1.2 * k;
        } else if (e.how === 'crash') {
          // Nose down into it and out again, on its way all the time.
          const k = Math.min(1, Math.max(0, (Number.isFinite(e.speed) ? e.speed : 0) / 20));
          this.crumple.v -= 1.7 * k;
          this.squash.v += 1.1 * k;
          this.bob.v += 1.5 * k;
        }
        break;
      case 'highFive':
        this.roll.v += (e.hand === 'left' ? 1 : -1) * 0.9;
        this.bob.v += 0.5;
        break;
      case 'slap':
        if (e.hit !== 'air') this.roll.v += (e.hand === 'left' ? 1 : -1) * 1.1;
        break;
      case 'driftStart':
        // A little hop into the drift.
        this.bob.v += 1.1;
        this.squash.v -= 0.6;
        break;
      case 'boost':
        this.pitch.v -= 1.5 + 0.5 * e.level;
        this.stretch.v += 1.2;
        break;
      case 'leap':
      case 'slingshotLaunched':
        this.stretch.v += 1.5;
        break;
      case 'wallrunStart':
        this.squash.v += 0.8;
        break;
      case 'lineAttached':
        this.squash.v -= 0.5;
        break;
      case 'lineReleased':
        // A perfect release throws in a flourish, another one for each in a row.
        if (e.perfect && !this.grounded && this.trickT < 0 && !this.lastTrick) {
          const [axis, way, turns] = FLOURISHES[(Math.max(1, e.streak) - 1) % FLOURISHES.length];
          this.trickT = 0;
          this.trickAxis = axis;
          this.trickDir = (way || (e.hand === 'left' ? -1 : 1)) * turns;
          this.trickTime = TRICK_TIME * (0.5 + 0.5 * turns);
        }
        break;
      default:
        break;
    }
  }

  /** Put on wheels of another size: their radius, how much further out they stand, how far they lift the body (m). */
  wheels(radius: number, out: number, lift: number): void {
    this.wheelRadius = radius;
    this.track = CAR.wheelX + out;
    this.ride = lift;
  }

  /** Knock the body about directly (an arm popping out, a sneeze): speeds for its springs. */
  kick(squash: number, bob: number, pitch: number, roll: number): void {
    this.squash.v += squash;
    this.bob.v += bob;
    this.pitch.v += pitch;
    this.roll.v += roll;
  }

  update(f: FrameState, wishes: Wishes, dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.time += dt;
    this.dizzy = Math.max(0, this.dizzy - dt);
    this.floppy = Math.max(0, this.floppy - dt);
    const snap = this.first;
    this.first = false;
    const mode = f.mode;
    const grounded = f.inContact;
    const wall = grounded && mode === 'wallrun';
    this.grounded = grounded;
    const L = f.left.active && f.left.phase === 'attached';
    const R = f.right.active && f.right.phase === 'attached';
    const lines = (L ? 1 : 0) + (R ? 1 : 0);
    this.towed = grounded && !wall && lines > 0 && mode !== 'slingshot';

    // 1. Which way the car should face.
    let hang = 0;
    if (grounded) {
      upT.copy(f.normal);
      if (wall) fwdT.copy(f.velDir);
      else fwdT.copy(f.heading);
      if (wall && Math.abs(fwdT.dot(upT)) > 0.95) fwdT.copy(f.heading);
      orthonormalTo(fwdT, upT);
    } else if (mode === 'zipping' && (L || R || f.left.active || f.right.active)) {
      // Being pulled: the nose is drawn off its way toward the hand that pulls, and no further, or it
      // whips round and back at every tap.
      const rope = f.left.active ? f.left : f.right;
      tmp.subVectors(rope.anchor, f.position);
      fwdT.copy(f.velDir);
      if (tmp.lengthSq() > 1e-6) fwdT.addScaledVector(tmp.normalize(), 0.6);
      if (!(fwdT.lengthSq() > 1e-6)) fwdT.copy(f.velDir);
      fwdT.normalize();
      upT.copy(f.up);
      if (f.hauling) {
        // Up a house it goes as if it drove there: wheels to the wall, whichever way it came. (Straight
        // up, the planet's own up says nothing about which way round a car is.)
        const rising = clampN(fwdT.dot(f.up), -1, 1);
        upT.multiplyScalar(Math.sqrt(1 - rising * rising)).addScaledVector(f.wallOut, rising);
      }
      orthonormalTo(upT, fwdT);
      if (lines > 0) hang = 0.6;
    } else if (lines > 0) {
      // Swinging: nose along the velocity, and the car hangs from the arm's window (one line), or
      // from the roof (two).
      if (this.facing) fwdT.set(this.facing.x, this.facing.y, this.facing.z);
      else {
        // (Not on its tail: a car hauled straight up off the road, or slow at the top, keeps its nose lower.)
        const a = clampN(Math.atan2(f.verticalSpeed, Math.max(f.horizontalSpeed, 4)), -1.05, 0.87);
        fwdT.copy(f.forward).multiplyScalar(Math.cos(a)).addScaledVector(f.up, Math.sin(a));
      }
      upT.copy(f.up);
      if (Math.abs(upT.dot(fwdT)) > 0.97) upT.copy(f.heading);
      orthonormalTo(upT, fwdT);
      anchorDir.set(0, 0, 0);
      if (L) anchorDir.add(tmp.subVectors(f.left.anchor, f.position).normalize());
      if (R) anchorDir.add(tmp.subVectors(f.right.anchor, f.position).normalize());
      anchorDir.addScaledVector(fwdT, -anchorDir.dot(fwdT));
      // An anchor straight ahead, or under the nose of a car hauled up steeply, is no side to hang from.
      const over = smoothstep(-0.25, 0.35, anchorDir.dot(upT));
      if (anchorDir.lengthSq() > 1e-6) {
        anchorDir.normalize();
        leftT.crossVectors(upT, fwdT);
        // How far round the nose the pull is from the roof: + to the car's right.
        const angle = Math.atan2(tmp.crossVectors(upT, anchorDir).dot(fwdT), upT.dot(anchorDir));
        let amount = 0.6 * angle;
        if (lines === 1) {
          // From one arm it hangs by the edge of the roof over that arm's window, which the arm comes
          // round. Held from the other side, the arm lies over the roof, and the car hangs from that.
          const side = L ? -1 : 1;
          amount = 0.8 * (angle - side * SHOULDER * smoothstep(-1.1, 0.1, angle * side));
        }
        upT.applyAxisAngle(fwdT, over * clampN(amount, -1.25, 1.25));
      }
      hang = HANG;
    } else {
      // Free flight: the nose goes with the way the car flies, up, over the top and down again; all the
      // way down in a dive.
      const dive = mode === 'diving';
      const a = clampN(Math.atan2(f.verticalSpeed, Math.max(f.horizontalSpeed, dive ? 2 : 6)) * (dive ? 0.95 : 0.6), -1.35, 0.5);
      fwdT.copy(f.heading).multiplyScalar(Math.cos(a)).addScaledVector(f.up, Math.sin(a));
      upT.copy(f.up).multiplyScalar(Math.cos(a)).addScaledVector(f.heading, -Math.sin(a));
    }
    if (mode === 'rolling' && grounded) {
      // A hard landing: a barrel roll about the nose, the way the car was sliding.
      if (f.modeTime < 0.05) this.rollDir = this.latSign;
      const t = Math.min(1, f.modeTime / ROLL_TIME);
      upT.applyAxisAngle(fwdT, this.rollDir * Math.PI * 2 * t * t * (3 - 2 * t));
    }
    leftT.crossVectors(upT, fwdT).normalize();
    upT.crossVectors(fwdT, leftT).normalize();
    basis.makeBasis(leftT, upT, fwdT);
    qT.setFromRotationMatrix(basis);
    if (!Number.isFinite(qT.x + qT.y + qT.z + qT.w)) qT.identity();

    // Stiff on the ground (the car steers with its wheels), loose and overshooting in the air. A
    // wall-run firms up over its first moments, so a glancing touch of a wall is a nod toward it,
    // not a flip onto it and back.
    const firm = grounded ? (wall ? smoothstep(0, 0.25, f.modeTime) : 1) : 0;
    // A car that landed on its side is slow to find its feet, and rocks on them.
    const flop = smoothstep(0, 0.5, this.floppy);
    this.orient.omega = hz((4 + 5 * firm) * (1 - 0.55 * flop));
    this.orient.zeta = (0.62 + 0.28 * firm) * (1 - 0.45 * flop);
    if (snap) this.orient.snap(qT);
    else this.orient.step(qT, dt);
    if (!Number.isFinite(this.orient.q.x + this.orient.q.y + this.orient.q.z + this.orient.q.w)) this.orient.snap(qT);
    this.carQ.copy(this.orient.q);
    this.turnTricks(f, dt, snap, grounded);
    this.left.set(1, 0, 0).applyQuaternion(this.carQ);
    this.up.set(0, 1, 0).applyQuaternion(this.carQ);
    this.forward.set(0, 0, 1).applyQuaternion(this.carQ);

    // 2. Where the car's middle sits relative to the centre of mass.
    if (grounded) tmp.copy(f.normal).multiplyScalar(CAR.centreY - (wall ? this.bodyRadius : this.standHeight));
    else if (hang > 0) {
      tmp.set(0, 0, 0);
      if (L) tmp.add(tmp2.subVectors(f.left.anchor, f.position).normalize());
      if (R) tmp.add(tmp2.subVectors(f.right.anchor, f.position).normalize());
      if (tmp.lengthSq() > 1e-6) tmp.normalize().multiplyScalar(-hang);
    } else tmp.copy(f.up).multiplyScalar(CAR.centreY - this.standHeight);
    if (mode === 'rolling' && grounded) {
      // Bounce up while rolling, so the corners clear the ground.
      const t = Math.min(1, f.modeTime / ROLL_TIME);
      tmp.addScaledVector(f.normal, 0.55 * Math.sin(Math.PI * t));
    }
    if (snap) this.hopS.snap(0);
    else this.hopS.step(wishes.hop, dt);
    finiteSpring(this.hopS, 0);
    this.offset.omega = hz(5 + 5 * firm);
    if (snap) this.offset.snap(tmp);
    else this.offset.step(tmp, dt);
    if (!Number.isFinite(this.offset.x.x + this.offset.x.y + this.offset.x.z)) this.offset.snap(tmp);
    this.centre.copy(f.position).add(this.offset.x).addScaledVector(this.up, Math.max(0, this.hopS.x));
    if (wishes.shake > 0) this.centre.addScaledVector(this.left, wishes.shake * Math.sin(this.time * 88)).addScaledVector(this.up, 0.5 * wishes.shake * Math.sin(this.time * 71 + 1));
    this.carPos.copy(this.centre).addScaledVector(this.up, -CAR.centreY);
    this.carMatrix.compose(this.carPos, this.carQ, ONE);

    // 3. How the car is being driven: turn rate and acceleration along its nose.
    const along = f.velocity.dot(this.forward);
    if (snap || dt <= 0) {
      this.yawRate = 0;
      this.longAccel = 0;
      this.accel.set(0, 0, 0);
    } else {
      tmp.subVectors(f.velocity, this.prevVel).divideScalar(dt);
      if (!(tmp.lengthSq() < 3600)) tmp.setLength(Number.isFinite(tmp.lengthSq()) ? 60 : 0);
      tmp.applyQuaternion(qa.copy(this.carQ).invert());
      if (Number.isFinite(tmp.x + tmp.y + tmp.z)) this.accel.lerp(tmp, 1 - Math.exp(-dt * 12));
      const turn = Math.atan2(tmp.crossVectors(this.prevFwd, fwdT).dot(upT), this.prevFwd.dot(fwdT)) / dt;
      const k = 1 - Math.exp(-dt * 10);
      this.yawRate += (clampN(turn, -6, 6) - this.yawRate) * k;
      this.longAccel += (clampN((along - this.prevAlong) / dt, -40, 40) - this.longAccel) * k;
    }
    this.prevFwd.copy(fwdT);
    this.prevVel.copy(f.velocity);
    this.prevAlong = along;
    const lat = f.horizontalSpeed * this.yawRate;
    if (Math.abs(f.steer) > 0.1) this.latSign = f.steer > 0 ? 1 : -1;
    else if (Math.abs(lat) > 2) this.latSign = lat > 0 ? 1 : -1;

    // 4. The body on its springs.
    let rollT = 0;
    let pitchT = 0;
    let bobT = 0;
    let stretchT = 0;
    if (grounded) {
      rollT = clampN(0.011 * lat, -0.13, 0.13) + 0.12 * f.drift;
      pitchT = clampN(-0.01 * this.longAccel, -0.09, 0.09) - (f.boost > 0 ? 0.05 : 0);
      if (mode === 'perched') pitchT += 0.1;
      if (mode === 'waterRun') {
        pitchT -= 0.07;
        rollT += 0.035 * Math.sin(this.time * 5.3);
        bobT += 0.03 * Math.sin(this.time * 7.1);
      }
      // The road under the tyres at speed, and the engine idling at a standstill.
      const sp = f.horizontalSpeed;
      bobT += 0.006 * smoothstep(2, 15, sp) * (Math.sin(this.time * 23) + 0.6 * Math.sin(this.time * 37 + 1));
      bobT += 0.004 * (1 - smoothstep(0.3, 2, sp)) * Math.sin(this.time * 52);
    } else {
      bobT = 0.04;
      // In the air the body still reacts to a sharp pull (a line biting, a launch).
      stretchT = mode === 'diving' ? 0.1 : mode === 'zipping' ? 0.22 : clampN((f.speed - 20) / 120, 0, 0.12);
    }
    if (mode === 'slingshot') stretchT = 0.15;
    if (this.towed) {
      // Leaning back on the arm that pulls it along.
      pitchT -= 0.05;
      rollT += (L ? 1 : -1) * (lines === 1 ? 0.05 : 0);
    }
    rollT += wishes.roll;
    pitchT += wishes.pitch;
    bobT += wishes.lift;
    if (snap) {
      this.roll.snap(rollT);
      this.pitch.snap(pitchT);
      this.bob.snap(bobT);
      this.squash.snap(0);
      this.stretch.snap(stretchT);
      this.crumple.snap(0);
      this.yawS.snap(wishes.yaw);
    } else {
      this.yawS.step(wishes.yaw, dt);
      this.roll.step(rollT, dt);
      this.pitch.step(pitchT, dt);
      this.bob.step(bobT, dt);
      this.squash.step(wishes.squash, dt);
      this.stretch.step(stretchT, dt);
      this.crumple.step(0, dt);
    }
    finiteSpring(this.yawS, 0);
    finiteSpring(this.roll, rollT);
    finiteSpring(this.pitch, pitchT);
    finiteSpring(this.bob, bobT);
    finiteSpring(this.squash, 0);
    finiteSpring(this.stretch, stretchT);
    finiteSpring(this.crumple, 0);
    const s = clampN(this.squash.x, -0.3, 0.42);
    const st = clampN(this.stretch.x, -0.2, 0.4);
    const cr = clampN(this.crumple.x, -0.35, 0.2);
    this.bodyScale.set((1 + 0.5 * s) * (1 - 0.45 * st) * (1 - 0.5 * cr), (1 - s) * (1 - 0.45 * st) * (1 - 0.5 * cr), (1 + 0.5 * s) * (1 + st) * (1 + cr));
    this.bodyLift = clampN(this.bob.x, -0.12, 0.2);
    qa.setFromAxisAngle(tmp.set(0, 0, 1), clampN(this.roll.x, -0.5, 0.5));
    this.bodyQ.setFromAxisAngle(tmp.set(1, 0, 0), clampN(this.pitch.x, -0.6, 0.6)).multiply(qa);
    qa.setFromAxisAngle(tmp.set(0, 1, 0), clampN(this.yawS.x, -0.6, 0.6));
    this.bodyQ.premultiply(qa);
    if (this.trickT < 0) this.bodyLift += this.clearance();
    // body = car · T(pivot + lift) · R · S · T(−pivot): it leans and squashes about the axles.
    this.bodyLocal.compose(tmp.set(0, CAR.pivotY + this.ride + this.bodyLift, 0), this.bodyQ, this.bodyScale);
    this.bodyLocal.multiply(mA.makeTranslation(0, -CAR.pivotY, 0));
    this.bodyMatrix.multiplyMatrices(this.carMatrix, this.bodyLocal);

    // 5. Wheels: spin by distance on the ground, run down in the air; steer; droop off the ground.
    const R0 = this.wheelRadius;
    if (grounded) {
      const rate = this.rolling(f, along, dt, snap) / R0;
      this.spinFront = wrap(this.spinFront + rate * dt);
      this.spinRear = wrap(this.spinRear + rate * (1 + 0.8 * Math.abs(f.drift) + (f.boost > 0 ? 0.5 : 0)) * dt);
      this.turning = Math.abs(rate);
    } else {
      this.spinFront = wrap(this.spinFront + (along / R0) * 0.6 * dt);
      this.spinRear = wrap(this.spinRear + (along / R0) * 0.6 * dt);
      this.turning = Math.abs(along / R0) * 0.6;
    }
    let steer = f.steer;
    if (Math.abs(steer) < 0.02 && grounded && f.horizontalSpeed > 1) steer = clampN((this.yawRate * 1.6) / Math.max(f.horizontalSpeed, 3), -1, 1);
    if (!grounded) steer *= 0.5;
    if (snap) {
      this.steerS.snap(steer);
      this.droopS.snap(grounded ? 0 : 0.08);
    } else {
      this.steerS.step(steer, dt);
      this.droopS.step(grounded ? 0 : 0.08, dt);
    }
    finiteSpring(this.steerS, 0);
    finiteSpring(this.droopS, 0);
    this.steerAngle = clampN(this.steerS.x, -1, 1) * MAX_STEER;
    this.droop = clampN(this.droopS.x, -0.02, 0.12);
  }

  /** How far the springs have to lift a leaning body so that no corner of a bumper goes under the road (m). */
  private clearance(): number {
    let need = 0;
    for (let i = 0; i < 4; i++) {
      tmp.set(i % 2 === 0 ? 0.56 : -0.56, 0.2 - CAR.pivotY, i < 2 ? 1.33 : -1.33).multiply(this.bodyScale).applyQuaternion(this.bodyQ);
      need = Math.max(need, 0.035 - (CAR.pivotY + this.ride + this.bodyLift + tmp.y));
    }
    return Number.isFinite(need) ? Math.min(need, 0.6) : 0;
  }

  /**
   * How fast the road goes by under the wheels. The snapshot's velocity is the world's, so on the roof
   * of a bus it is the bus's: a car nobody drives, going steadily where the road cannot be the reason,
   * is being carried, and its wheels run down.
   */
  private rolling(f: FrameState, along: number, dt: number, snap: boolean): number {
    const driven = f.throttle > 0.02 || f.boost > 0 || Math.abs(f.drift) > 0.05 || f.mode === 'wallrun' || f.mode === 'waterRun' || this.towed;
    if (driven || Math.abs(along) < 0.6 || Math.abs(this.longAccel) > 1.2) this.coast = 0;
    else this.coast += dt;
    this.riding = this.coast > 0.18;
    const want = this.riding ? 0 : along;
    if (snap || !this.riding) this.rollSpeed += (want - this.rollSpeed) * (snap ? 1 : 1 - Math.exp(-dt * 30));
    else this.rollSpeed *= Math.exp(-dt * 9);
    if (!Number.isFinite(this.rollSpeed)) this.rollSpeed = 0;
    return this.rollSpeed;
  }

  /** The turns of a trick (the simulation's, or the flourish after a perfect release) on top of `carQ`. */
  private turnTricks(f: FrameState, dt: number, snap: boolean, grounded: boolean): void {
    const id = f.trick;
    if (id && id !== 'jazz') {
      if (this.trickT >= 0) {
        // The flourish gives way: the spring carries on from where it had got to.
        this.flourish(this.trickT);
        this.orient.q.copy(this.carQ);
        this.trickT = -1;
      }
      this.settleAxis = TRICK_AXIS[id];
      this.settle.snap(0);
      this.spinAbout(this.settleAxis, TRICK_SIGN[id] * f.trickAngle);
      this.lastTrickAngle = f.trickAngle;
      this.lastTrick = id;
      return;
    }
    if (this.lastTrick) {
      // It ended. On a whole turn the car swings on a little and back; short of one, the springs take
      // it the rest of the way from where it is.
      const was = this.lastTrick;
      const over = this.lastTrickAngle / (Math.PI * 2);
      const rest = (over - Math.round(over)) * Math.PI * 2;
      this.lastTrick = null;
      if (!snap) {
        if (Math.abs(rest) > 0.45) {
          this.spinAbout(TRICK_AXIS[was], TRICK_SIGN[was] * this.lastTrickAngle);
          this.orient.q.copy(this.carQ);
        } else {
          this.settle.x = TRICK_SIGN[was] * rest;
          this.settle.v = grounded ? 0 : TRICK_SIGN[was] * 4.2;
        }
      }
    }
    if (snap) this.settle.snap(0);
    else this.settle.step(0, dt);
    finiteSpring(this.settle, 0);
    if (Math.abs(this.settle.x) > 1e-4) this.spinAbout(this.settleAxis, this.settle.x);
    if (this.trickT >= 0) {
      this.trickT += dt;
      this.flourish(this.trickT);
      if (this.trickT >= this.trickTime || snap) this.trickT = -1;
      else if (grounded) {
        // Landed mid-trick: the spring takes the car the rest of the way upright from where it is.
        this.orient.q.copy(this.carQ);
        this.trickT = -1;
      }
    }
  }

  /** Our own trick after a perfect release, `t` seconds into it. */
  private flourish(t: number): void {
    const u = Math.min(1, t / this.trickTime);
    this.spinAbout(this.trickAxis, this.trickDir * Math.PI * 2 * u * u * (3 - 2 * u));
  }

  /** Turn `carQ` about one of its own axes (0 left, 1 up, 2 forward). */
  private spinAbout(axis: number, angle: number): void {
    this.carQ.multiply(qa.setFromAxisAngle(tmp.set(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0), Number.isFinite(angle) ? angle : 0));
  }

  /** The point of a wheel's contact patch (root frame). */
  wheelContact(side: Hand, rear: boolean, out: Vector3): Vector3 {
    return out.set(side === 'left' ? this.track : -this.track, -this.droop, rear ? -CAR.wheelZ : CAR.wheelZ).applyMatrix4(this.carMatrix);
  }
}

function clampN(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : Number.isFinite(x) ? x : 0;
}

function wrap(a: number): number {
  if (!Number.isFinite(a)) return 0;
  const t = Math.PI * 2;
  return a - Math.floor(a / t) * t;
}

/** A spring knocked to NaN by degenerate input starts again at rest on its target. */
function finiteSpring(s: Spring, target: number): void {
  if (!Number.isFinite(s.x) || !Number.isFinite(s.v)) s.snap(Number.isFinite(target) ? target : 0);
}
