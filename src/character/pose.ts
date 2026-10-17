/**
 * The pose solver (DESIGN §10): simulation state in, a transform per joint out.
 *
 * Each frame:
 * 1. the mode picks a layer (layers.ts); layer weights cross-fade on critically damped springs, so a
 *    mode switch is a blend, never a cut;
 * 2. the active layers' targets are blended, then every part of the target follows through its own
 *    critically damped spring (8–15 Hz for the joints, slower for the body's lag on a line);
 * 3. moves are layered on top: flips on release, the landing roll, the landing crouch;
 * 4. the spine is posed forward, the head turns toward the travel direction and then the next
 *    anchor, and each limb is solved with two-bone IK toward its sprung goal, pulled to a world
 *    contact (a planted foot, a hand on the line) where there is one.
 *
 * World contacts are never sprung: a planted foot stays exactly where it was planted and a line
 * hand stays exactly on its line; the springs only smooth the free pose and the blend weights.
 *
 * Joint transforms are in the frame of the character's root: planet-local metres, the same frame as
 * the snapshots. The solver imports nothing from rendering and runs in Node tests.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { GameEvent, Hand } from '../contracts/game';
import { FrameState, smoothstep } from './frame';
import { solveTwoBone } from './ik';
import { LAYERS, LAYER_NAMES, type LayerContext, type LayerName, tuckLimbs } from './layers';
import { cadence } from './gait';
import { ARM_L, ARM_R, DIM, J, JOINT_COUNT, LIMBS, REST_OFFSET } from './rig';
import { QuatSpring, Spring, VecSpring, hz } from './spring';
import { type PoseTarget, PoseBlender, frameQ, newPoseTarget, rotXYZ } from './target';

/** Default height of the snapshot position (the centre of mass) above the ground when standing. */
export const DEFAULT_STAND_HEIGHT = DIM.pelvisHeight + DIM.comY;

export interface PoseOptions {
  /**
   * Height of `PlayerSnapshot.position` above the contact surface when the hero stands on it.
   * Defaults to the model's own centre of mass (1.0 m); a simulation that keeps its collision
   * sphere's centre at its radius would pass 0.45.
   */
  standHeight?: number;
}

type MoveKind = 'flip' | 'corkscrew' | 'roll';

interface Move {
  kind: MoveKind;
  /** Progress 0 … 1. */
  p: number;
  duration: number;
  /** Rotation direction (±1). */
  dir: number;
  /** When set, the move was interrupted and unwinds to upright over this many seconds. */
  hurry: number;
  /** Progress when interrupted, and how far the unwind has got (0 … 1). */
  unwindFrom: number;
  unwindT: number;
  /** Angle the rotation starts from (rad): a roll picks up the body's pitch. */
  start: number;
}

/** Per-layer cross-fade speed (Hz of the weight spring) when that layer becomes active. */
const FADE_HZ: Record<LayerName, number> = {
  run: 3.5,
  water: 3,
  wall: 4,
  stumble: 5,
  air: 2.2,
  dive: 2.2,
  swing: 3,
  sling: 3,
  zip: 4.5,
  perch: 2.5,
  roll: 7,
};

/** How tightly the body's orientation follows its target, per layer (Hz). */
const BODY_HZ: Record<LayerName, number> = {
  run: 9,
  water: 8,
  wall: 6,
  stumble: 7,
  air: 5,
  dive: 5,
  swing: 4.5,
  sling: 5,
  zip: 6,
  perch: 5,
  roll: 7,
};

const LIMB_HZ = 12;
const POLE_HZ = 10;
const SPINE_HZ = 11;
const LOOK_HZ = 8;
/** A hand throwing a line reaches for it in about a tenth of a second (DESIGN §10, anticipation). */
const ROPE_HZ = 7;

interface LimbSprings {
  goal: VecSpring;
  pole: VecSpring;
  end: QuatSpring;
  contactW: Spring;
  contactRotW: Spring;
}

const tv = new Vector3();
const tv2 = new Vector3();
const tq = new Quaternion();
const tq2 = new Quaternion();
const mat = new Matrix4();
const ax = new Vector3();
const ay = new Vector3();
const az = new Vector3();
const goalW = new Vector3();
const poleW = new Vector3();
const rootP = new Vector3();
const midP = new Vector3();
const endP = new Vector3();
const ropeGoal = new Vector3();
const hinge = new Vector3();
const lookDir = new Vector3();
const toAnchor = new Vector3();
const IDENTITY = new Quaternion();
/** Soft IK: legs ease into full extension a little earlier than arms (a hand reaching a line). */
const SOFT_LEG = { soft: 0.975 };
const SOFT_ARM = { soft: 0.992 };
const ZERO = new Vector3();
const mq = new Quaternion();

export class PoseSolver {
  /** Joint positions and rotations in the root's frame, written by `update`. */
  readonly wp: Vector3[] = [];
  readonly wq: Quaternion[] = [];
  /** The last frame posed. */
  readonly frame = new FrameState();
  standHeight: number;
  /** Current blend weight per layer (diagnostics). */
  readonly weights: Record<LayerName, number>;
  /** The layer the mode asks for. */
  activeLayer: LayerName = 'air';
  /** Rope grip weights (0 free … 1 on the line), left and right. */
  readonly ropeW = [0, 0];

  private readonly weightSprings: Record<LayerName, Spring>;
  private readonly layerTarget = newPoseTarget();
  private readonly blender = new PoseBlender();
  private readonly ctx: LayerContext;
  private readonly bodySpring = new QuatSpring(hz(6), 1);
  private readonly pivotOffset = new VecSpring(hz(10), 1);
  private readonly pivotBody = new VecSpring(hz(10), 1);
  private readonly pelvisSpring = new QuatSpring(hz(SPINE_HZ), 1);
  private readonly spine1Spring = new QuatSpring(hz(SPINE_HZ), 1);
  private readonly spine2Spring = new QuatSpring(hz(SPINE_HZ), 1);
  private readonly neckSpring = new QuatSpring(hz(LOOK_HZ), 1);
  private readonly headSpring = new QuatSpring(hz(LOOK_HZ), 1);
  private readonly headPitch = new Spring(0, hz(LOOK_HZ), 1);
  private readonly lookW = new Spring(1, hz(LOOK_HZ), 1);
  private readonly limbs: LimbSprings[];
  private readonly ropeSprings = [new Spring(0, hz(ROPE_HZ), 1), new Spring(0, hz(ROPE_HZ), 1)];
  private readonly crouch = new Spring(0, hz(2.2), 1);
  private readonly accel = new VecSpring(hz(3), 1);
  private readonly prevVel = new Vector3();
  private readonly prevPos = new Vector3();
  private turnRate = 0;
  private readonly prevForward = new Vector3();
  private time = 0;
  private gaitPhase = 0;
  private phaseCorrection = 0;
  private needsSnap = true;
  private prevMode = '';
  private move: Move | null = null;
  private readonly overlay = new Quaternion();
  private readonly unwindQ = new Quaternion();
  private rollTakeover = false;
  private pendingRelease: { hand: Hand; perfect: boolean } | null = null;
  private sinceLineEvent = 10;
  private lastFlipEnd = -10;
  private readonly sticky = [
    { dir: new Vector3(0, 1, 0), tip: new Vector3(), hasTip: false, age: 10 },
    { dir: new Vector3(0, 1, 0), tip: new Vector3(), hasTip: false, age: 10 },
  ];
  private readonly wallNormal = new Vector3(0, 1, 0);
  private readonly wallTravel = new Vector3();
  private wallAge = 10;
  /** Each limb's last world contact point and planted end rotation (in its parent's frame), held while their weights fade. */
  private readonly contacts = LIMBS.map(() => ({
    point: new Vector3(),
    rot: new Quaternion(),
    /** The target last frame, and an offset easing out a jump in it. */
    target: new Vector3(),
    valid: false,
    offset: new VecSpring(hz(9), 1),
    /** The same for the planted rotation. */
    rotTarget: new Quaternion(),
    rotValid: false,
    rotOffset: new QuatSpring(hz(9), 1),
  }));
  /** Each limb's bend direction last frame (world, across its reach), for swivel continuity. */
  private readonly lastBend = LIMBS.map(() => new Vector3());

  constructor(options: PoseOptions = {}) {
    this.standHeight = options.standHeight ?? DEFAULT_STAND_HEIGHT;
    for (let j = 0; j < JOINT_COUNT; j++) {
      this.wp.push(new Vector3());
      this.wq.push(new Quaternion());
    }
    this.weights = {} as Record<LayerName, number>;
    this.weightSprings = {} as Record<LayerName, Spring>;
    for (const n of LAYER_NAMES) {
      this.weights[n] = 0;
      this.weightSprings[n] = new Spring(0, hz(3), 1);
    }
    this.limbs = LIMBS.map(() => ({
      goal: new VecSpring(hz(LIMB_HZ), 1),
      pole: new VecSpring(hz(POLE_HZ), 1),
      end: new QuatSpring(hz(LIMB_HZ), 1),
      contactW: new Spring(0, hz(10), 1),
      contactRotW: new Spring(0, hz(10), 1),
    }));
    this.ctx = {
      f: this.frame,
      time: 0,
      standHeight: this.standHeight,
      ground: new Vector3(),
      fwdAcc: 0,
      latAcc: 0,
      gaitPhase: 0,
      crouch: 0,
      ropeDir: [new Vector3(), new Vector3()],
      ropeOn: [false, false],
      wallNormal: new Vector3(0, 1, 0),
      wallTravel: new Vector3(1, 0, 0),
      rollProgress: 1,
    };
  }

  /** Forget all motion: the next update snaps straight to its pose (teleports, respawns). */
  reset(): void {
    this.needsSnap = true;
    this.move = null;
    this.pendingRelease = null;
    this.crouch.snap(0);
  }

  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'lineReleased':
        this.pendingRelease = { hand: e.hand, perfect: e.perfect };
        this.sinceLineEvent = 0;
        break;
      case 'lineFired':
      case 'lineAttached':
        this.sinceLineEvent = 0;
        // A new line mid-flip: finish the flip quickly so the swing starts upright.
        if (e.type === 'lineAttached' && this.move && this.move.kind !== 'roll') this.hurry(0.3);
        break;
      case 'landed':
        // The crouch absorbs the impact (DESIGN §10): deeper for harder landings.
        this.crouch.v += Math.min(30, 2.1 * Math.max(0, e.impact));
        if (this.move && this.move.kind !== 'roll') this.hurry(0.25);
        break;
      case 'footstep': {
        // Lock the gait to the simulation's footsteps, softly: the left foot plants at phase 0, the
        // right at 0.5. The error is worked off over a few frames.
        const want = e.foot === 'left' ? 0 : 0.5;
        let err = want - (this.gaitPhase - Math.floor(this.gaitPhase));
        err -= Math.round(err);
        this.phaseCorrection = err * 0.6;
        break;
      }
      default:
        break;
    }
  }

  /** Pose the hero for the frame state `f` (copied), `dt` seconds after the previous update. */
  update(f: FrameState, dt: number): void {
    const fr = this.frame;
    copyFrame(f, fr);
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);

    // Teleports (respawn, a sandbox reset) snap rather than spring across the world.
    if (!this.needsSnap && this.prevPos.lengthSq() > 0) {
      const limit = 3 * fr.speed * Math.max(dt, 1 / 30) + 2;
      if (fr.position.distanceToSquared(this.prevPos) > limit * limit) this.needsSnap = true;
    }
    const snap = this.needsSnap;
    if (snap) {
      this.prevVel.copy(fr.velocity);
      this.prevForward.copy(fr.forward);
      this.accel.snap(tv.set(0, 0, 0));
      this.turnRate = 0;
    }
    this.time += dt;

    // Derived motion: smoothed acceleration and turn rate.
    if (dt > 0 && !snap) {
      tv.copy(fr.velocity).sub(this.prevVel).divideScalar(dt);
      if (tv.lengthSq() > 400 * 400) tv.setLength(400);
      this.accel.step(tv, dt);
      const cross = tv2.crossVectors(this.prevForward, fr.forward).dot(fr.up);
      const ang = Math.atan2(cross, this.prevForward.dot(fr.forward));
      this.turnRate += (ang / dt - this.turnRate) * Math.min(1, dt * 8);
    }
    this.prevVel.copy(fr.velocity);
    this.prevForward.copy(fr.forward);
    this.prevPos.copy(fr.position);

    // Gait phase: strides per second from the ground speed, nudged toward the sim's footsteps.
    const groundSpeed = fr.mode === 'wallrun' ? fr.speed : fr.horizontalSpeed;
    let dPhase = (dt * cadence(groundSpeed)) / 2;
    if (this.phaseCorrection !== 0) {
      const k = Math.min(1, dt * 6);
      const c = this.phaseCorrection * k;
      // Never run the gait backward or at more than double speed.
      const clamped = Math.max(-dPhase * 0.5, Math.min(dPhase, c));
      dPhase += clamped;
      this.phaseCorrection -= c;
      if (Math.abs(this.phaseCorrection) < 1e-4) this.phaseCorrection = 0;
    }
    this.gaitPhase = (this.gaitPhase + dPhase) % 1000;

    this.updateMoves(dt, snap);

    // Context for the layers.
    const c = this.ctx;
    c.time = this.time;
    c.standHeight = this.standHeight;
    c.ground.copy(fr.position).addScaledVector(fr.normal, -this.standHeight);
    c.fwdAcc = this.accel.x.dot(fr.forward);
    c.latAcc = this.accel.x.dot(fr.leftDir);
    c.gaitPhase = this.gaitPhase;
    c.crouch = Math.min(1, Math.max(0, this.crouch.step(0, dt)));
    c.rollProgress = this.move?.kind === 'roll' ? this.move.p : 1;
    if (snap) c.crouch = 0;
    // Lines and walls, kept for a moment after they go so fading layers keep their bearings.
    for (let h = 0; h < 2; h++) {
      const rope = h === 0 ? fr.left : fr.right;
      const st = this.sticky[h];
      if (snap) st.age = 10;
      if (rope.active) {
        st.tip.copy(rope.tip);
        st.hasTip = true;
      }
      if (rope.active && rope.phase === 'attached') {
        st.dir.copy(rope.tip).sub(fr.position);
        if (st.dir.lengthSq() < 1e-8) st.dir.copy(fr.up);
        st.dir.normalize();
        st.age = 0;
      } else st.age += dt;
      c.ropeOn[h] = st.age === 0;
      c.ropeDir[h].copy(st.age < 10 ? st.dir : fr.up);
    }
    // With no line attached, a line that let go a moment ago still counts, so a swing layer
    // fading out keeps posing against it. Never while another line is actually on.
    if (!c.ropeOn[0] && !c.ropeOn[1]) {
      c.ropeOn[0] = this.sticky[0].age < 0.6;
      c.ropeOn[1] = this.sticky[1].age < 0.6;
      if (c.ropeOn[0] && c.ropeOn[1]) c.ropeOn[this.sticky[0].age <= this.sticky[1].age ? 1 : 0] = false;
    }
    if (snap) this.wallAge = 10;
    if (fr.mode === 'wallrun' && fr.inContact) {
      this.wallNormal.copy(fr.contactNormal);
      this.wallAge = 0;
      // Travel along the wall, while there is enough of it to have a direction.
      tv.copy(fr.velocity).addScaledVector(fr.contactNormal, -fr.velocity.dot(fr.contactNormal));
      if (tv.lengthSq() > 4) this.wallTravel.copy(tv).normalize();
      else if (this.wallTravel.lengthSq() < 0.5) this.wallTravel.copy(fr.heading);
    } else this.wallAge += dt;
    c.wallNormal.copy(this.wallAge < 1 ? this.wallNormal : fr.normal);
    c.wallTravel.copy(this.wallAge < 1 ? this.wallTravel : fr.forward);

    // Layer weights.
    const active = this.layerFor(fr);
    this.activeLayer = active;
    const fade = hz(FADE_HZ[active]);
    const takeover = this.rollTakeover;
    let total = 0;
    for (const n of LAYER_NAMES) {
      const s = this.weightSprings[n];
      const want = n === active ? 1 : 0;
      if (snap || takeover) s.snap(want);
      else {
        s.omega = fade;
        s.step(want, dt);
      }
      s.x = Math.min(1, Math.max(0, s.x));
      total += s.x;
    }
    if (total < 1e-6) {
      this.weightSprings[active].snap(1);
      total = 1;
    }
    this.blender.begin();
    for (const n of LAYER_NAMES) {
      const w = this.weightSprings[n].x / total;
      this.weights[n] = w;
      if (w < 1e-3) continue;
      LAYERS[n](c, this.layerTarget);
      this.blender.add(this.layerTarget, w);
    }
    const target = this.blender.end();

    // Flips tuck the body in mid-air.
    const tuck = this.tuckWeight();
    if (tuck > 0) tuckLimbs(target, tuck);

    this.spring(target, dt, snap, active);
    if (takeover) {
      // The roll's overlay now carries the body's pitch: the body itself starts from upright.
      this.bodySpring.snap(target.body);
      this.rollTakeover = false;
    }
    this.solve(target, dt, snap);
    this.needsSnap = false;
    this.prevMode = fr.mode;
    this.sinceLineEvent += dt;
  }

  /** The point on the hand where the line leaves it (root frame). */
  gripPoint(hand: Hand, out: Vector3): Vector3 {
    const j = hand === 'left' ? J.wristL : J.wristR;
    return out.set(0, -DIM.grip, 0).applyQuaternion(this.wq[j]).add(this.wp[j]);
  }

  /** The current flip, corkscrew or roll, for diagnostics. */
  get currentMove(): string {
    return this.move ? `${this.move.kind} ${(this.move.p * 100).toFixed(0)}%` : '';
  }

  // -------------------------------------------------------------------------------------------

  private layerFor(f: FrameState): LayerName {
    if (this.move?.kind === 'roll') return 'roll';
    switch (f.mode) {
      case 'running':
        return 'run';
      case 'waterRun':
        return 'water';
      case 'wallrun':
        return 'wall';
      case 'stumbling':
        return 'stumble';
      case 'airborne':
        return 'air';
      case 'diving':
        return 'dive';
      case 'swinging':
        return 'swing';
      case 'slingshot':
        return 'sling';
      case 'zipping':
        return 'zip';
      case 'perched':
        return 'perch';
      case 'rolling':
        return 'roll';
      default:
        return 'air';
    }
  }

  private updateMoves(dt: number, snap: boolean): void {
    const f = this.frame;
    if (snap) this.move = null;
    // Entering a roll starts a tuck rotation that finishes even if the roll mode ends first. It
    // carries on from however far forward the body is already pitched (a dive lands head first),
    // so the roll takes over the body's orientation without a turn.
    if (f.mode === 'rolling' && this.prevMode !== 'rolling' && !snap) {
      tq.copy(this.bodySpring.q).multiply(this.overlay);
      tv.set(0, 1, 0).applyQuaternion(tq);
      let start = Math.atan2(tv.dot(f.forward), tv.dot(f.up));
      if (start < -0.5) start += 2 * Math.PI; // pitched back past upright: roll the long way, forward
      start = Math.max(-0.5, Math.min(start, 1.6 * Math.PI));
      // Only take over when the body really is the upright frame pitched forward; otherwise (a
      // twisted landing) cross-fade as usual and roll from upright.
      tq2.setFromAxisAngle(tv.set(1, 0, 0), start);
      frameQ(f.up, f.forward, mq).multiply(tq2);
      const fits = mq.angleTo(tq) < 0.6;
      this.move = { kind: 'roll', p: 0, duration: 0.55, dir: 1, hurry: 0, unwindFrom: 0, unwindT: 0, start: fits ? start : 0 };
      this.rollTakeover = fits;
    }
    // A release at speed throws in a flip: forward when rising steeply, a corkscrew out of a hard turn.
    if (this.pendingRelease) {
      const other = this.pendingRelease.hand === 'left' ? f.right : f.left;
      const rising = f.velDir.dot(f.up);
      const air = f.mode === 'airborne' || f.mode === 'diving' || f.mode === 'swinging' || f.mode === 'zipping';
      const ok = !snap && air && !other.active && f.speed > 17 && this.time - this.lastFlipEnd > 0.4 && (!this.move || this.move.kind === 'roll');
      if (ok && this.move?.kind !== 'roll') {
        if (rising > 0.45 || (this.pendingRelease.perfect && rising > 0.15)) {
          this.move = { kind: 'flip', p: 0, duration: 0.75, dir: 1, hurry: 0, unwindFrom: 0, unwindT: 0, start: 0 };
        } else if (Math.abs(this.turnRate) > 0.9) {
          this.move = { kind: 'corkscrew', p: 0, duration: 0.62, dir: Math.sign(this.turnRate), hurry: 0, unwindFrom: 0, unwindT: 0, start: 0 };
        }
      }
      this.pendingRelease = null;
    }
    // Landing mid-flip: unwind to upright.
    if (this.move && this.move.kind !== 'roll' && (f.mode === 'running' || f.mode === 'wallrun' || f.mode === 'perched' || f.mode === 'waterRun')) {
      this.hurry(0.25);
    }
    const m = this.move;
    if (m && m.hurry > 0) {
      // Unwinding an interrupted flip toward upright.
      m.unwindT += dt / m.hurry;
      if (m.unwindT >= 1) {
        this.move = null;
        this.lastFlipEnd = this.time;
        this.overlay.identity();
        return;
      }
      this.overlay.copy(this.unwindQ).slerp(IDENTITY, smootherstep(m.unwindT));
      return;
    }
    if (m) {
      m.p += dt / m.duration;
      if (m.p >= 1) {
        this.move = null;
        this.lastFlipEnd = this.time;
      }
    }
    const mv = this.move;
    if (!mv) {
      this.overlay.identity();
      return;
    }
    const e = mv.start + smootherstep(mv.p) * (2 * Math.PI - mv.start) * mv.dir;
    if (mv.kind === 'corkscrew') this.overlay.setFromAxisAngle(tv.set(0, 1, 0), e);
    else this.overlay.setFromAxisAngle(tv.set(1, 0, 0), e);
  }

  /**
   * Interrupt a flip (a line caught, a landing): rather than spinning the rest of the way round at
   * once, the overlay eases back to upright along the shortest arc, forward if the flip is past
   * halfway and back if not, over `seconds`.
   */
  private hurry(seconds: number): void {
    const m = this.move;
    if (!m || m.kind === 'roll' || m.hurry > 0) return;
    m.hurry = seconds;
    m.unwindFrom = m.p;
    m.unwindT = 0;
    this.unwindQ.copy(this.overlay);
  }

  private tuckWeight(): number {
    const m = this.move;
    if (!m || m.kind === 'roll') return 0;
    const unwind = m.hurry > 0 ? 1 - smootherstep(m.unwindT) : 1;
    const s = Math.sin(Math.PI * Math.min(1, m.p)) * unwind;
    return m.kind === 'flip' ? 0.9 * Math.pow(s, 0.6) : 0.35 * s;
  }

  private spring(t: PoseTarget, dt: number, snap: boolean, active: LayerName): void {
    if (snap) {
      this.bodySpring.snap(t.body);
      this.pivotOffset.snap(t.pivotOffset);
      this.pivotBody.snap(t.pivotBody);
      this.pelvisSpring.snap(t.pelvis);
      this.spine1Spring.snap(t.spine1);
      this.spine2Spring.snap(t.spine2);
      this.headPitch.snap(t.headPitch);
      this.lookW.snap(t.lookW);
      for (let i = 0; i < 4; i++) {
        const l = this.limbs[i];
        const g = t.limbs[i];
        l.goal.snap(g.goal);
        l.pole.snap(g.pole);
        l.end.snap(g.end);
        l.contactW.snap(g.contactW);
        l.contactRotW.snap(g.contactRotW);
      }
      return;
    }
    this.bodySpring.omega = hz(BODY_HZ[active]);
    this.bodySpring.step(t.body, dt);
    this.pivotOffset.step(t.pivotOffset, dt);
    this.pivotBody.step(t.pivotBody, dt);
    this.pelvisSpring.step(t.pelvis, dt);
    this.spine1Spring.step(t.spine1, dt);
    this.spine2Spring.step(t.spine2, dt);
    this.headPitch.step(t.headPitch, dt);
    this.lookW.step(t.lookW, dt);
    for (let i = 0; i < 4; i++) {
      const l = this.limbs[i];
      const g = t.limbs[i];
      l.goal.step(g.goal, dt);
      l.pole.step(g.pole, dt);
      l.end.step(g.end, dt);
      l.contactW.step(g.contactW, dt);
      l.contactRotW.step(g.contactRotW, dt);
    }
  }

  private solve(t: PoseTarget, dt: number, snap: boolean): void {
    const f = this.frame;
    const wp = this.wp;
    const wq = this.wq;

    // Body, pelvis and spine, forward.
    tq.copy(this.bodySpring.q).multiply(this.overlay); // the body frame with any flip on top
    const pelvisPos = wp[J.pelvis];
    pelvisPos.copy(f.position).add(this.pivotOffset.x).sub(tv.copy(this.pivotBody.x).applyQuaternion(tq));
    wq[J.pelvis].copy(tq).multiply(this.pelvisSpring.q);
    this.chain(J.spine1, this.spine1Spring.q);
    this.chain(J.spine2, this.spine2Spring.q);

    // Head: look along the travel direction, then toward the next anchor.
    this.look(dt, snap);
    this.chain(J.neck, this.neckSpring.q);
    this.chain(J.head, this.headSpring.q);

    // Rope hands: a hand with a line out (flying or attached) reaches along it.
    for (let h = 0; h < 2; h++) {
      const rope = h === 0 ? f.left : f.right;
      const s = this.ropeSprings[h];
      if (snap) s.snap(rope.active ? 1 : 0);
      else s.step(rope.active ? 1 : 0, dt);
      this.ropeW[h] = Math.min(1, Math.max(0, s.x));
    }

    for (let i = 0; i < 4; i++) {
      const L = LIMBS[i];
      const springs = this.limbs[i];
      const baseQ = wq[L.base];
      rootP.copy(REST_OFFSET[L.root]).applyQuaternion(baseQ).add(wp[L.base]);
      goalW.copy(springs.goal.x).applyQuaternion(baseQ).add(rootP);
      poleW.copy(springs.pole.x).applyQuaternion(baseQ);
      // A contact fading out is blended toward where it last was: the target's own contact is
      // meaningless (zero) once no layer has one.
      const tl = t.limbs[i];
      const cs = this.contacts[i];
      if (tl.contactW > 1e-3) {
        // Inertialize jumps: a contact target that moved further in a frame than a foot or hand
        // can travel (a bounce reversing the gait, a push-off) keeps the contact where it was and
        // eases it over, instead of teleporting the limb.
        if (cs.valid && !snap) {
          tv.subVectors(tl.contact, cs.target);
          const allowed = 2.5 * f.speed * dt + 0.08;
          if (tv.lengthSq() > allowed * allowed) cs.offset.x.sub(tv);
        }
        cs.target.copy(tl.contact);
        cs.valid = true;
        cs.offset.step(ZERO, dt);
        if (snap) cs.offset.snap(ZERO);
        cs.point.copy(tl.contact).add(cs.offset.x);
      } else cs.valid = false;
      const cw = Math.min(1, Math.max(0, springs.contactW.x));
      if (cw > 1e-3) blendAround(rootP, goalW, cs.point, cw, poleW, goalW);
      let ropeW = 0;
      if (i === ARM_L || i === ARM_R) {
        const h = i === ARM_L ? 0 : 1;
        const rope = h === 0 ? f.left : f.right;
        ropeW = this.ropeW[h];
        if (ropeW > 1e-4 && (rope.active || this.sticky[h].hasTip)) {
          // The wrist sits just short of full reach along the line from the shoulder to the tip, so
          // the grip (and the line leaving it) lies on that line. After a release the arm lets go
          // from where the line was, not from wherever the snapshot's stale tip now is.
          ropeGoal.copy(rope.active ? rope.tip : this.sticky[h].tip).sub(rootP);
          if (ropeGoal.lengthSq() < 1e-8) ropeGoal.copy(f.up);
          ropeGoal.normalize().multiplyScalar(0.97 * (L.l1 + L.l2)).add(rootP);
          blendAround(rootP, goalW, ropeGoal, ropeW, poleW, goalW);
          // Elbow out to the side and back while reaching along a line: a pole across the reach,
          // never along it (an arm reaching up with its elbow 'down' has no defined bend).
          tv.set(L.side, 0, -0.6).applyQuaternion(baseQ);
          poleW.lerp(tv, ropeW);
        }
      }
      // Swivel: the side of the reach line the elbow or knee bends to. It turns toward where the
      // pole says, round the reach line, at a bounded rate, so it can never flip from one side of
      // the limb to the other in a frame however the pole moves.
      swivel(this.lastBend[i], rootP, goalW, poleW, snap ? Math.PI : SWIVEL_RATE * dt, poleW);
      solveTwoBone(rootP, goalW, poleW, L.l1, L.l2, midP, endP, i >= 2 ? SOFT_LEG : SOFT_ARM);
      // The hinge axis comes from the solved chain itself (upper × lower bone), so both bones share
      // it and it turns smoothly with the bend plane; the pole only decides it for a straight limb.
      // Knees bend about the bone's +X, elbows about −X (rig.ts rest frames).
      const sign = i >= 2 ? 1 : -1;
      hingeAxis(rootP, midP, endP, poleW, sign, hinge);
      boneFrame(rootP, midP, hinge, wq[L.root]);
      boneFrame(midP, endP, hinge, wq[L.mid]);
      wp[L.root].copy(rootP);
      wp[L.mid].copy(midP);
      wp[L.end].copy(endP);
      // End bone: relative to its parent, turned toward its contact's rotation while in contact.
      // The blend happens in the parent's frame, against the last planted angle, so a foot never
      // swings the long way round between a stale world rotation and its free pose.
      const endQ = wq[L.end];
      if (tl.contactRotW > 1e-3) {
        // Like contact points, a planted rotation that turns faster than a foot can (the heading
        // swung round in one step) keeps its old rotation and eases over.
        if (cs.rotValid && !snap && cs.rotTarget.angleTo(tl.contactRot) > 0.45) {
          tq2.copy(cs.rotOffset.q).multiply(cs.rotTarget);
          cs.rotOffset.q.copy(tq2).multiply(tq.copy(tl.contactRot).invert());
        }
        cs.rotTarget.copy(tl.contactRot);
        cs.rotValid = true;
        if (snap) cs.rotOffset.snap(IDENTITY);
        else cs.rotOffset.step(IDENTITY, dt);
        tq.copy(cs.rotOffset.q).multiply(tl.contactRot);
        cs.rot.copy(wq[L.mid]).invert().multiply(tq);
      } else cs.rotValid = false;
      const rw = Math.min(1, Math.max(0, springs.contactRotW.x));
      tq2.copy(springs.end.q);
      if (rw > 1e-3) tq2.slerp(cs.rot, rw);
      endQ.copy(wq[L.mid]).multiply(tq2);
      if (ropeW > 1e-4) endQ.slerp(wq[L.mid], ropeW); // a fist along the forearm, gripping the line
    }
  }

  /** Pose joint `j` from its parent with a local rotation. */
  private chain(j: number, local: Quaternion): void {
    const p = j === J.spine1 ? J.pelvis : j === J.spine2 ? J.spine1 : j === J.neck ? J.spine2 : J.neck;
    this.wq[j].copy(this.wq[p]).multiply(local);
    this.wp[j].copy(REST_OFFSET[j]).applyQuaternion(this.wq[p]).add(this.wp[p]);
  }

  private look(dt: number, snap: boolean): void {
    const f = this.frame;
    // Travel direction: horizontal on the ground, the full velocity in the air.
    const grounded = f.mode === 'running' || f.mode === 'waterRun' || f.mode === 'perched' || f.mode === 'stumbling' || f.mode === 'rolling';
    lookDir.copy(grounded ? f.forward : f.velDir);
    if (f.mode === 'wallrun') lookDir.copy(f.velDir);
    // The next anchor: the free hand's marker when one line is on, else the one most ahead.
    let target: Vector3 | null = null;
    const l = f.targetLeft;
    const r = f.targetRight;
    if (f.left.active && !f.right.active && r.valid) target = r.point;
    else if (f.right.active && !f.left.active && l.valid) target = l.point;
    else if (!f.left.active && !f.right.active) {
      const dl = l.valid ? toAnchor.copy(l.point).sub(f.position).normalize().dot(f.velDir) : -2;
      const dr = r.valid ? toAnchor.copy(r.point).sub(f.position).normalize().dot(f.velDir) : -2;
      if (dl > -2 || dr > -2) target = dl >= dr ? l.point : r.point;
    }
    if (target && !grounded) {
      // Look along the travel first, then turn to the anchor.
      const w = 0.6 * smoothstep(0.15, 0.6, this.sinceLineEvent);
      toAnchor.copy(target).sub(f.position);
      if (toAnchor.lengthSq() > 1e-6) lookDir.multiplyScalar(1 - w).addScaledVector(toAnchor.normalize(), w);
    }
    if (lookDir.lengthSq() < 1e-8) lookDir.copy(f.forward);
    lookDir.normalize();
    // Into the chest's frame: yaw and pitch, limited to what a neck can do.
    tq2.copy(this.wq[J.spine2]).invert();
    tv.copy(lookDir).applyQuaternion(tq2);
    let yaw = Math.atan2(tv.x, tv.z);
    let pitch = Math.atan2(tv.y, Math.hypot(tv.x, tv.z));
    // Never wrench the head round to look backward: past 100° fade back to straight ahead.
    const back = 1 - smoothstep(1.6, 2.4, Math.abs(yaw));
    yaw = Math.max(-1.15, Math.min(1.15, yaw)) * back;
    pitch = Math.max(-0.8, Math.min(0.75, pitch)) * back;
    const w = Math.min(1, Math.max(0, this.lookW.x));
    yaw *= w;
    pitch *= w;
    const nod = this.headPitch.x;
    rotXYZ(-0.35 * pitch + 0.3 * nod, 0.4 * yaw, 0, tq2);
    if (snap) this.neckSpring.snap(tq2);
    else this.neckSpring.step(tq2, dt);
    rotXYZ(-0.65 * pitch + 0.7 * nod, 0.6 * yaw, 0, tq2);
    if (snap) this.headSpring.snap(tq2);
    else this.headSpring.step(tq2, dt);
  }
}

/** How fast a limb's swivel can turn round its reach line (rad/s). */
const SWIVEL_RATE = 12;

const sw = new Vector3();
const sd = new Vector3();
const sr = new Vector3();
const sq = new Quaternion();

/**
 * Turn `bend` (a unit direction across the reach line from `root` to `goal`) toward the pole's
 * direction across that line by at most `maxStep` radians, and write it to `out` as the pole to
 * solve with. `bend` is the limb's state and is updated in place.
 */
function swivel(bend: Vector3, root: Vector3, goal: Vector3, pole: Vector3, maxStep: number, out: Vector3): Vector3 {
  sr.subVectors(goal, root);
  if (sr.lengthSq() < 1e-12) return out.copy(bend.lengthSq() > 0.5 ? bend : pole);
  sr.normalize();
  // Where the pole wants the bend, across the reach.
  sd.copy(pole).addScaledVector(sr, -pole.dot(sr));
  // Where it was, re-projected across this frame's reach.
  sw.copy(bend).addScaledVector(sr, -bend.dot(sr));
  if (sw.lengthSq() < 1e-8) sw.copy(sd);
  if (sd.lengthSq() < 1e-8) sd.copy(sw);
  if (sw.lengthSq() < 1e-8) {
    // Both degenerate: any perpendicular will do.
    sw.set(1, 0, 0).addScaledVector(sr, -sr.x);
    if (sw.lengthSq() < 1e-8) sw.set(0, 0, 1).addScaledVector(sr, -sr.z);
    sd.copy(sw);
  }
  sw.normalize();
  sd.normalize();
  const angle = Math.atan2(sb.crossVectors(sw, sd).dot(sr), sw.dot(sd));
  const step = Math.max(-maxStep, Math.min(maxStep, angle));
  sq.setFromAxisAngle(sr, step);
  bend.copy(sw).applyQuaternion(sq);
  return out.copy(bend);
}

const sb = new Vector3();
const ba = new Vector3();
const bb = new Vector3();
const bAxis = new Vector3();
const bq = new Quaternion();

/**
 * Blend two limb goals by swinging round the limb's root rather than along a straight line: the
 * direction turns (slerp) and the reach changes linearly. A straight-line blend between a hand
 * overhead and a hand at the hip passes through the shoulder, folding the arm and flipping the
 * elbow; this never does. `hint` picks the turning plane when the two are exactly opposite.
 */
function blendAround(root: Vector3, a: Vector3, b: Vector3, w: number, hint: Vector3, out: Vector3): Vector3 {
  if (w <= 0) return out.copy(a);
  if (w >= 1) return out.copy(b);
  ba.subVectors(a, root);
  bb.subVectors(b, root);
  const la = ba.length();
  const lb = bb.length();
  if (la < 1e-6 || lb < 1e-6) return out.lerpVectors(a, b, w);
  ba.divideScalar(la);
  bb.divideScalar(lb);
  const cos = Math.min(1, Math.max(-1, ba.dot(bb)));
  if (cos > 0.9999) return out.lerpVectors(a, b, w);
  bAxis.crossVectors(ba, bb);
  if (bAxis.lengthSq() < 1e-10) {
    bAxis.crossVectors(ba, hint);
    if (bAxis.lengthSq() < 1e-10) bAxis.set(ba.y, -ba.x, 0).lengthSq() > 1e-10 ? bAxis.set(ba.y, -ba.x, 0) : bAxis.set(0, ba.z, -ba.y);
  }
  bAxis.normalize();
  bq.setFromAxisAngle(bAxis, Math.acos(cos) * w);
  return out
    .copy(ba)
    .applyQuaternion(bq)
    .multiplyScalar(la + (lb - la) * w)
    .add(root);
}

/**
 * The hinge axis of a solved two-bone chain, as the bones' +X axis: the normal of the bend plane,
 * (mid − root) × (end − mid), signed for knees (+1) or elbows (−1). A nearly straight limb has no
 * bend plane, so a small pole-based term takes over there; it agrees in sign with the geometric
 * term whenever the limb bends toward its pole, so the blend between them is seamless.
 */
function hingeAxis(root: Vector3, mid: Vector3, end: Vector3, pole: Vector3, sign: number, out: Vector3): Vector3 {
  ax.subVectors(mid, root);
  ay.subVectors(end, mid);
  out.crossVectors(ax, ay).multiplyScalar(sign);
  // Pole term: (root − mid) × pole, signed the same way, weighted to matter only when straight.
  ay.subVectors(root, mid).normalize();
  az.copy(pole).multiplyScalar(sign);
  ax.crossVectors(ay, az);
  out.addScaledVector(ax, 0.01);
  if (out.lengthSq() < 1e-14) out.set(1, 0, 0);
  return out.normalize();
}

/**
 * The world rotation of a limb bone from its two joint positions and the chain's hinge axis: −Y
 * along the bone (from `a` to `b`), +X along the hinge, +Z completing the frame.
 */
function boneFrame(a: Vector3, b: Vector3, hingeX: Vector3, out: Quaternion): Quaternion {
  ay.subVectors(a, b);
  if (ay.lengthSq() < 1e-12) ay.set(0, 1, 0);
  ay.normalize();
  ax.copy(hingeX).addScaledVector(ay, -hingeX.dot(ay));
  if (ax.lengthSq() < 1e-10) return frameQ(ay, tv2.set(0, 0, 1), out);
  ax.normalize();
  az.crossVectors(ax, ay);
  mat.makeBasis(ax, ay, az);
  return out.setFromRotationMatrix(mat);
}

function smootherstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function copyRope(x: FrameState['left'], y: FrameState['left']): void {
  y.active = x.active;
  y.phase = x.phase;
  y.anchor.copy(x.anchor);
  y.tip.copy(x.tip);
  y.length = x.length;
  y.tension = x.tension;
  y.elastic = x.elastic;
}

function copyTarget(x: FrameState['targetLeft'], y: FrameState['targetLeft']): void {
  y.valid = x.valid;
  y.point.copy(x.point);
  y.normal.copy(x.normal);
  y.kind = x.kind;
  y.objectId = x.objectId;
}

function copyFrame(a: FrameState, b: FrameState): void {
  if (a === b) return;
  b.time = a.time;
  b.mode = a.mode;
  b.modeTime = a.modeTime;
  b.position.copy(a.position);
  b.velocity.copy(a.velocity);
  b.up.copy(a.up);
  b.heading.copy(a.heading);
  b.contactNormal.copy(a.contactNormal);
  b.surface = a.surface;
  copyRope(a.left, b.left);
  copyRope(a.right, b.right);
  copyTarget(a.targetLeft, b.targetLeft);
  copyTarget(a.targetRight, b.targetRight);
  b.swingAngle = a.swingAngle;
  b.speed = a.speed;
  b.flow = a.flow;
  b.flowLevel = a.flowLevel;
  b.slingshotCooldown = a.slingshotCooldown;
  b.normal.copy(a.normal);
  b.forward.copy(a.forward);
  b.leftDir.copy(a.leftDir);
  b.velDir.copy(a.velDir);
  b.horizontalSpeed = a.horizontalSpeed;
  b.verticalSpeed = a.verticalSpeed;
  b.inContact = a.inContact;
}
