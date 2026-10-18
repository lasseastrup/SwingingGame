/**
 * Synthetic player snapshots (PLAN §5: "E starts with synthetic snapshots"): a small, physically
 * plausible movement simulation with a scripted pilot, so every pose and transition can be
 * exercised before the real simulation (workstream D) exists. It is not the game's movement: just
 * close enough to it that poses driven by it look right, and driven by the same contract
 * (`PlayerSnapshot` at 120 Hz plus `GameEvent`s), so the real snapshots drop in.
 *
 * Physics: a point mass under gravity toward the planet's centre (20 m/s²) with quadratic drag
 * (terminal speed 55 m/s), ropes as position constraints with a pump at the bottom of the swing,
 * elastic slingshot lines, running on whatever surface is under the hero (roof or street, found by
 * raycasting the world), wall-runs along walls hit at a shallow angle, bounces off walls hit head
 * on, landings that roll above 18 m/s. Anchors are chosen like the aim assist (DESIGN §5): a fan of
 * rays round an ideal direction plus nearby anchor features, scored by direction and distance.
 *
 * Scenarios (`SCENARIOS`) are lists of pilot steps; most loop by starting over at a fixed place.
 * The `tour` runs through every state in one continuous take.
 */
import { Vector3 } from 'three';
import type { DriftLevel, FlowLevel, GameEvent, Hand, PlayerMode, PlayerSnapshot, RopeSnapshot, TargetSnapshot } from '../contracts/game';
import { newPlayerSnapshot } from '../contracts/game';
import type { AnchorFeature, RayHit, SphereContact, SurfaceKind, Vec3, WorldQuery } from '../contracts/world';
import { newAnchorFeature, newRayHit, newSphereContact } from '../contracts/world';
import { chartToLocal, localToChart } from '../world/chart';
import { cadence } from './gait';
import { DEFAULT_STAND_HEIGHT } from './pose';

export const SIM_DT = 1 / 120;
const G = 20;
const DRAG = G / (55 * 55);
const DIVE_DRAG = G / (75 * 75);
const RADIUS = 0.45;

export const SCENARIO_NAMES = [
  'tour',
  'idle',
  'running',
  'swinging',
  'double',
  'slingshot',
  'zipping',
  'perched',
  'airborne',
  'diving',
  'wallrun',
  'landing',
  'rolling',
  'stumbling',
  'waterRun',
  'drifting',
] as const;
export type ScenarioName = (typeof SCENARIO_NAMES)[number];

interface Rope {
  active: boolean;
  phase: 'flying' | 'attached';
  anchor: Vector3;
  tip: Vector3;
  length: number;
  /** Length the line is reeling in to. */
  goal: number;
  tension: number;
  elastic: boolean;
  /** Rest length of an elastic line. */
  rest: number;
  attachedAt: number;
  normal: Vector3;
  /** Released by a tap (zip) once attached. */
  zip: boolean;
}

interface Target {
  valid: boolean;
  point: Vector3;
  normal: Vector3;
  objectId: number;
  score: number;
}

function newRope(): Rope {
  return {
    active: false,
    phase: 'flying',
    anchor: new Vector3(),
    tip: new Vector3(),
    length: 0,
    goal: 0,
    tension: 0,
    elastic: false,
    rest: 0,
    attachedAt: 0,
    normal: new Vector3(),
    zip: false,
  };
}

function newTarget(): Target {
  return { valid: false, point: new Vector3(), normal: new Vector3(), objectId: -1, score: -Infinity };
}

/** A pilot step: `enter` once, then `tick` every step until it returns true. */
interface Step {
  name: string;
  enter?(s: SyntheticSim): void;
  tick(s: SyntheticSim): boolean;
}

const tmp = new Vector3();
const tmp2 = new Vector3();
const tmp3 = new Vector3();
const hit = newRayHit();
const contacts: SphereContact[] = [newSphereContact(), newSphereContact(), newSphereContact(), newSphereContact()];
const features: AnchorFeature[] = Array.from({ length: 64 }, () => newAnchorFeature());
const aimUp = new Vector3();
const aimFwd = new Vector3();
const aimSide = new Vector3();
const aimIdeal = new Vector3();
const aimDir = new Vector3();
const aimTmp = new Vector3();
const aimBestP = new Vector3();
const aimBestN = new Vector3();

export interface SyntheticOptions {
  standHeight?: number;
  /**
   * How far the centre of mass stays off a wall during a wall-run: the real simulation keeps its
   * collision sphere against it (0.45 m, what the car's tests use); the biped's default is its
   * standing height.
   */
  wallDistance?: number;
  /** Force the flow level (for effects scenes). */
  flowLevel?: FlowLevel;
}

export class SyntheticSim {
  readonly snapshot: PlayerSnapshot = newPlayerSnapshot();
  /** Events emitted by the last `step`. */
  readonly events: GameEvent[] = [];
  readonly standHeight: number;
  readonly wallDistance: number;
  time = 0;
  mode: PlayerMode = 'airborne';
  modeTime = 0;
  readonly p = new Vector3();
  readonly v = new Vector3();
  readonly heading = new Vector3(1, 0, 0);
  readonly contactNormal = new Vector3();
  surface: SurfaceKind = 'ground';
  readonly ropes: Record<Hand, Rope> = { left: newRope(), right: newRope() };
  readonly targets: Record<Hand, Target> = { left: newTarget(), right: newTarget() };
  swingAngle = 0;
  flow = 0;
  flowLevel: FlowLevel = 0;
  forcedFlow: FlowLevel | null;
  slingshotCooldown = 0;

  // Pilot inputs.
  /** Wanted ground speed when running. */
  runSpeed = 0;
  /** Turn rate while running or in the air (rad/s, positive left). */
  turn = 0;
  /**
   * Autopilot lane (chart z of an avenue's centreline): in the air the pilot nudges the hero back
   * toward it, the way a player's alternating lines keep them in the middle of the street. Null for
   * no lane.
   */
  laneZ: number | null = null;
  /** Where a zip should deliver the hero, if not to its anchor (a perch on a roof edge). */
  zipTarget: Vector3 | null = null;
  /**
   * Driving (DESIGN §3.10), a plausible stand-in for the real simulation's: a drift's side (+1 left,
   * −1 right, 0 none), how long it has charged, its mini-turbo level, the slide (rad, + nose left of
   * the travel) and the boost left (s).
   */
  driftSide = 0;
  driftTime = 0;
  driftLevel: DriftLevel = 0;
  slide = 0;
  boost = 0;
  private readonly travel = new Vector3();
  /** Gravity scale during a wall-run. */
  private wallTime = 0;
  private readonly wallNormal = new Vector3();
  private streak = 0;
  private stepPhase = 0;
  private lastFootstep = 0;
  private sincePerfect = 10;
  private swingStart = 0;
  private aimTimer = 0;
  private steps: Step[] = [];
  private stepIndex = 0;
  private stepEntered = false;
  readonly scenario: ScenarioName;
  /** Elapsed time in the current pilot step. */
  stepTime = 0;
  /** Free-form memory for pilot steps. */
  memo: Record<string, number> = {};
  readonly memoV = new Vector3();
  readonly memoN = new Vector3();
  private readonly snapUp = new Vector3();
  private readonly swingDown = new Vector3();

  constructor(
    readonly world: WorldQuery,
    scenario: ScenarioName,
    options: SyntheticOptions = {},
  ) {
    this.standHeight = options.standHeight ?? DEFAULT_STAND_HEIGHT;
    this.wallDistance = options.wallDistance ?? this.standHeight;
    this.forcedFlow = options.flowLevel ?? null;
    this.scenario = scenario;
    this.steps = buildScenario(scenario);
    this.write();
  }

  get stepName(): string {
    return this.steps[this.stepIndex]?.name ?? '';
  }

  /** Advance one simulation step (SIM_DT). Events land in `events`. */
  step(): void {
    this.events.length = 0;
    const h = SIM_DT;
    // Pilot.
    for (let guard = 0; guard < 4; guard++) {
      const st = this.steps[this.stepIndex];
      if (!st) break;
      if (!this.stepEntered) {
        this.stepEntered = true;
        this.stepTime = 0;
        st.enter?.(this);
      }
      if (!st.tick(this)) break;
      this.stepIndex = (this.stepIndex + 1) % this.steps.length;
      this.stepEntered = false;
    }
    this.stepTime += h;
    this.physics(h);
    this.aim(h);
    this.updateFlow(h);
    this.time += h;
    this.modeTime += h;
    this.write();
  }

  // -------------------------------------------------------------------------------------------
  // Pilot actions

  /** Put the hero somewhere (a scenario's start): chart coordinates, height above the ground. */
  place(chartX: number, height: number, chartZ: number, mode: PlayerMode, velEast = 0, velUp = 0, velSouth = 0): void {
    chartToLocal(chartX, 0, chartZ, this.p);
    const up = tmp.copy(this.p).normalize();
    // East at longitude λ is (−sin λ, 0, −cos λ) = Y × up, and south = east × up (chart.ts frameAt).
    const east = tmp2.set(0, 1, 0).cross(up).normalize();
    const south = tmp3.crossVectors(east, up).normalize();
    this.p.addScaledVector(up, height);
    this.v.set(0, 0, 0).addScaledVector(east, velEast).addScaledVector(up, velUp).addScaledVector(south, velSouth);
    this.heading.copy(velEast !== 0 || velSouth !== 0 ? tmp2.copy(east).multiplyScalar(velEast).addScaledVector(south, velSouth) : east).normalize();
    for (const h of ['left', 'right'] as const) {
      this.ropes[h].active = false;
      this.targets[h].valid = false;
    }
    this.driftSide = 0;
    this.driftTime = 0;
    this.driftLevel = 0;
    this.slide = 0;
    this.boost = 0;
    this.setMode(mode);
    this.contactNormal.set(0, 0, 0);
    if (mode === 'running' || mode === 'perched' || mode === 'waterRun') {
      this.snapToGround(true);
    }
    this.refreshAim();
  }

  /** Recompute both hands' targets now. */
  refreshAim(): void {
    this.aimTimer = 0;
    this.aim(0);
  }

  /** Heading as a chart direction (east, south). */
  face(east: number, south: number): void {
    const up = tmp.copy(this.p).normalize();
    const e = tmp2.set(0, 1, 0).cross(up).normalize();
    const s = tmp3.crossVectors(e, up).normalize();
    this.heading.copy(e).multiplyScalar(east).addScaledVector(s, south).normalize();
  }

  emit(e: GameEvent): void {
    this.events.push(e);
  }

  setMode(m: PlayerMode): void {
    if (m === this.mode) return;
    if (this.mode === 'diving') this.emit({ type: 'diveEnd' });
    if (this.mode === 'waterRun' && m !== 'waterRun') this.emit({ type: 'waterExit' });
    if (this.mode === 'wallrun' && m !== 'wallrun') this.emit({ type: 'wallrunEnd' });
    this.mode = m;
    this.modeTime = 0;
    if (m === 'diving') this.emit({ type: 'diveStart' });
    if (m === 'waterRun') {
      this.emit({ type: 'waterEnter' });
      this.surface = 'water';
    }
  }

  /** Fire a line from `hand` at its current target. Returns false (fizzle) when there is none. */
  fire(hand: Hand, opts: { elastic?: boolean; zip?: boolean } = {}): boolean {
    const t = this.targets[hand];
    if (!t.valid) {
      this.emit({ type: 'lineFizzled', hand });
      return false;
    }
    const r = this.ropes[hand];
    r.active = true;
    r.phase = 'flying';
    r.anchor.copy(t.point);
    r.normal.copy(t.normal);
    r.elastic = opts.elastic ?? false;
    r.zip = opts.zip ?? false;
    this.handPoint(hand, r.tip);
    r.tension = 0;
    r.length = r.anchor.distanceTo(this.p);
    this.emit({ type: 'lineFired', hand, target: { x: t.point.x, y: t.point.y, z: t.point.z } });
    return true;
  }

  /** Let go of a line, with the release boost when it was on the upswing in the sweet spot. */
  release(hand: Hand): void {
    const r = this.ropes[hand];
    if (!r.active) return;
    const wasSwinging = r.phase === 'attached' && !r.elastic && !r.zip;
    r.active = false;
    let quality = 0;
    let boost = 0;
    let perfect = false;
    if (wasSwinging && this.time - this.swingStart > 0.35 && this.swingAngle > 0) {
      const deg = (this.swingAngle * 180) / Math.PI;
      if (deg >= 25 && deg <= 55) {
        quality = 1 - Math.abs(deg - 40) / 15;
        boost = 6 * quality;
        perfect = deg >= 34 && deg <= 46;
        this.v.addScaledVector(tmp.copy(this.v).normalize(), boost);
      }
    }
    this.streak = perfect ? this.streak + 1 : 0;
    if (perfect) this.sincePerfect = 0;
    this.emit({ type: 'lineReleased', hand, quality, perfect, boost, streak: this.streak });
    if (wasSwinging) this.addFlow(perfect ? 15 + 8 : 8);
    const other = this.ropes[hand === 'left' ? 'right' : 'left'];
    if (!other.active && (this.mode === 'swinging' || this.mode === 'slingshot' || this.mode === 'zipping')) this.setMode('airborne');
  }

  /** Jump: an impulse along up and the heading, leaving the ground. */
  jump(up: number, forward: number): void {
    const n = tmp.copy(this.p).normalize();
    this.v.addScaledVector(n, up).addScaledVector(this.heading, forward);
    this.contactNormal.set(0, 0, 0);
    this.setMode('airborne');
  }

  /** Start a drift turning to `side` (+1 left, −1 right). */
  startDrift(side: number): void {
    this.driftSide = side > 0 ? 1 : -1;
    this.driftTime = 0;
    this.driftLevel = 0;
    this.emit({ type: 'driftStart', side: side > 0 ? 'left' : 'right' });
  }

  /** End the drift: a mini-turbo for what it charged (the real simulation's 0.5, 0.9, 1.4 s). */
  endDrift(): void {
    if (this.driftSide === 0) return;
    const level = this.driftLevel;
    this.driftSide = 0;
    this.driftTime = 0;
    this.driftLevel = 0;
    this.emit({ type: 'driftEnd', level });
    if (level > 0) {
      const duration = [0.5, 0.9, 1.4][level - 1];
      this.boost = Math.max(this.boost, duration);
      this.emit({ type: 'boost', level, duration });
    }
  }

  // -------------------------------------------------------------------------------------------
  // Physics

  private physics(h: number): void {
    const up = tmp3.copy(this.p).normalize();
    this.slingshotCooldown = Math.max(0, this.slingshotCooldown - h);
    this.boost = Math.max(0, this.boost - h);
    if (this.driftSide !== 0) {
      if (this.mode !== 'running') this.endDrift();
      else {
        this.driftTime += h;
        while (this.driftLevel < 3 && this.driftTime >= [0.55, 1.2, 2][this.driftLevel]) {
          this.driftLevel = (this.driftLevel + 1) as DriftLevel;
          this.emit({ type: 'driftLevel', level: this.driftLevel });
        }
      }
    }
    this.sincePerfect += h;
    this.updateRopesFlying(h);
    switch (this.mode) {
      case 'running':
      case 'waterRun':
      case 'stumbling':
      case 'rolling':
        this.groundStep(h, up);
        break;
      case 'perched':
        this.v.set(0, 0, 0);
        this.snapToGround(false);
        break;
      case 'wallrun':
        this.wallStep(h, up);
        break;
      default:
        this.airStep(h, up);
    }
  }

  private updateRopesFlying(h: number): void {
    for (const hand of ['left', 'right'] as const) {
      const r = this.ropes[hand];
      if (!r.active || r.phase !== 'flying') continue;
      const d = tmp.subVectors(r.anchor, r.tip);
      const dist = d.length();
      const speed = Math.max(120, dist / 0.06);
      if (dist <= speed * h) {
        r.tip.copy(r.anchor);
        r.phase = 'attached';
        r.attachedAt = this.time;
        this.emit({ type: 'lineAttached', hand, point: { x: r.anchor.x, y: r.anchor.y, z: r.anchor.z }, surface: 'wall' });
        const dist0 = r.anchor.distanceTo(this.p);
        // Clearance: the bottom of the arc stays 2.5 m above the ground (DESIGN §3.3).
        const anchorHeight = r.anchor.length() - this.groundRadiusBelow(r.anchor);
        // A little reel-in so the swing bites at once rather than after a slack fall.
        r.goal = Math.max(4, Math.min(dist0 * 0.92, anchorHeight - 2.5));
        r.length = dist0;
        r.rest = dist0 * 0.35;
        if (r.zip) {
          this.emit({ type: 'zip', hand });
          this.setMode('zipping');
          this.addFlow(5);
        } else if (r.elastic) {
          if (this.mode !== 'slingshot') {
            this.setMode('slingshot');
          }
        } else {
          if (this.mode === 'diving') this.emit({ type: 'diveEnd' });
          this.mode = 'airborne'; // so setMode registers the change
          this.setMode('swinging');
          this.swingStart = this.time;
        }
      } else {
        r.tip.addScaledVector(d, (speed * h) / dist);
      }
    }
  }

  private airStep(h: number, up: Vector3): void {
    const diving = this.mode === 'diving';
    // Gravity and drag.
    this.v.addScaledVector(up, -G * h);
    const sp = this.v.length();
    this.v.multiplyScalar(Math.max(0, 1 - (diving ? DIVE_DRAG : DRAG) * sp * h));
    // A gentle air turn: the heading and the horizontal velocity both lean round.
    if (this.turn !== 0) {
      this.rotateAboutUp(this.heading, this.turn * h, up);
      if (this.mode === 'airborne' || this.mode === 'diving') this.rotateAboutUp(this.v, this.turn * h, up);
    }
    if (this.mode === 'zipping') this.zipPull(h);
    if (this.mode === 'slingshot') this.slingPull(h);
    if (this.mode === 'swinging') this.pump(h, up);
    if (this.laneZ !== null && (this.mode === 'swinging' || this.mode === 'airborne')) this.keepLane(h, up);
    this.p.addScaledVector(this.v, h);
    if (this.mode === 'swinging' || this.mode === 'slingshot') this.ropeConstraints();
    // Heading follows the horizontal velocity in flight.
    tmp.copy(this.v).addScaledVector(up, -this.v.dot(up));
    if (tmp.length() > 2) this.heading.lerp(tmp.normalize(), Math.min(1, 6 * h)).normalize();
    // Diving: falling fast and nose down with no line.
    const down = -this.v.dot(up);
    if (this.mode === 'airborne' && this.modeTime > 0.5 && !this.ropes.left.active && !this.ropes.right.active && down > 15 && down / Math.max(1, this.v.length()) > 0.6) {
      this.setMode('diving');
    }
    this.swingAngle = this.mode === 'swinging' ? this.computeSwingAngle(up) : 0;
    this.collideAir(up);
  }

  private pump(h: number, up: Vector3): void {
    const r = this.mainRope();
    if (!r || r.phase !== 'attached') return;
    // Reel in toward the clearance length.
    if (r.length > r.goal) r.length = Math.max(r.goal, r.length - 25 * h);
    const d = tmp.subVectors(this.p, r.anchor).normalize();
    const below = -d.dot(up); // cos of the angle from straight down
    if (below > 0 && this.v.length() < 45) {
      tmp2.copy(this.v).normalize();
      this.v.addScaledVector(tmp2, 9 * below * h);
    }
  }

  /** How far off the lane the hero is and moving further (m, ≤ 0 when not drifting away). */
  laneDrift(): number {
    if (this.laneZ === null) return 0;
    const up = tmp3.copy(this.p).normalize();
    const c = localToChart(this.p.x, this.p.y, this.p.z, tmp2);
    const off = c.z - this.laneZ;
    const south = tmp.set(0, 1, 0).cross(up).normalize().cross(up).normalize();
    const vLat = this.v.dot(south);
    return off * vLat > 0 ? Math.abs(off) : 0;
  }

  private keepLane(h: number, up: Vector3): void {
    const c = localToChart(this.p.x, this.p.y, this.p.z, tmp2);
    const south = tmp.set(0, 1, 0).cross(up).normalize().cross(up).normalize(); // east × up
    const off = c.z - (this.laneZ ?? 0);
    const vLat = this.v.dot(south);
    const a = Math.max(-16, Math.min(16, -3.2 * vLat - 1.6 * off));
    this.v.addScaledVector(south, a * h);
  }

  private mainRope(): Rope | null {
    const l = this.ropes.left;
    const r = this.ropes.right;
    if (l.active && l.phase === 'attached' && !(r.active && r.phase === 'attached' && r.attachedAt > l.attachedAt)) return l;
    if (r.active && r.phase === 'attached') return r;
    return null;
  }

  private ropeConstraints(): void {
    for (let it = 0; it < 2; it++) {
      for (const hand of ['left', 'right'] as const) {
        const r = this.ropes[hand];
        if (!r.active || r.phase !== 'attached' || r.elastic) continue;
        const d = tmp.subVectors(this.p, r.anchor);
        const dist = d.length();
        r.tension = Math.min(1, Math.max(0, (dist - (r.length - 0.4)) / 0.4));
        if (dist > r.length) {
          d.divideScalar(dist);
          this.p.copy(r.anchor).addScaledVector(d, r.length);
          const out = this.v.dot(d);
          if (out > 0) this.v.addScaledVector(d, -out);
        }
      }
    }
  }

  private slingPull(h: number): void {
    let n = 0;
    for (const hand of ['left', 'right'] as const) {
      const r = this.ropes[hand];
      if (!r.active || r.phase !== 'attached' || !r.elastic) continue;
      n++;
      const d = tmp.subVectors(r.anchor, this.p);
      const dist = d.length();
      const stretch = dist - r.rest;
      r.tension = Math.min(1, Math.max(0, stretch / Math.max(1, r.length - r.rest)));
      if (stretch > 0) this.v.addScaledVector(d.divideScalar(dist), 2.6 * stretch * h);
    }
    if (n === 0) return;
    // Let go on their own once through the gap between the anchors.
    const l = this.ropes.left;
    const r = this.ropes.right;
    if (l.active && r.active && l.phase === 'attached' && r.phase === 'attached') {
      const mid = tmp.addVectors(l.anchor, r.anchor).multiplyScalar(0.5);
      const toMid = tmp2.subVectors(mid, this.p);
      if (toMid.dot(this.v) < 0 || toMid.length() < 3) {
        l.active = false;
        r.active = false;
        this.emit({ type: 'slingshotLaunched', speed: this.v.length() });
        this.addFlow(12);
        this.slingshotCooldown = 3;
        this.setMode('airborne');
      }
    }
  }

  private zipPull(h: number): void {
    const r = this.ropes.left.active ? this.ropes.left : this.ropes.right.active ? this.ropes.right : null;
    if (!r || r.phase !== 'attached') return;
    // A sharp pull toward the anchor (or the perch it is for), then the line lets go.
    const d = tmp.subVectors(this.zipTarget ?? r.anchor, this.p);
    const dist = d.length();
    d.divideScalar(Math.max(dist, 1e-6));
    const along = this.v.dot(d);
    if (along < 16) this.v.addScaledVector(d, Math.min(16 - along, 70 * h));
    // Take out sideways drift so the pull goes where the line points.
    this.v.addScaledVector(tmp2.copy(this.v).addScaledVector(d, -this.v.dot(d)), -Math.min(1, 6 * h));
    this.v.addScaledVector(tmp2.copy(this.p).normalize(), G * 0.8 * h); // mostly cancels gravity
    if (this.time - r.attachedAt > 1.0 || dist < (this.zipTarget ? 0.6 : 2.0)) {
      r.active = false;
      this.emit({ type: 'lineReleased', hand: r === this.ropes.left ? 'left' : 'right', quality: 0, perfect: false, boost: 0, streak: 0 });
      this.setMode('airborne');
    }
  }

  /**
   * θ (DESIGN §3.4): the angle of the line from straight down measured in the swing plane (the plane
   * of the line and the velocity), positive once past the bottom. Measuring it in the plane keeps it
   * continuous through the bottom of a swing whose anchor is off to the side.
   */
  private computeSwingAngle(up: Vector3): number {
    const r = this.mainRope();
    if (!r) return 0;
    const e = tmp.subVectors(this.p, r.anchor);
    const dist = e.length();
    if (dist < 1e-6) return 0;
    e.divideScalar(dist);
    const n = tmp2.crossVectors(e, this.v);
    if (n.lengthSq() < 1e-10) return 0;
    n.normalize();
    // Straight down, projected into the swing plane.
    const down = this.swingDown.copy(up).negate();
    down.addScaledVector(n, -down.dot(n));
    if (down.lengthSq() < 1e-10) return 0;
    down.normalize();
    const angle = Math.atan2(n.crossVectors(down, e).length(), down.dot(e));
    // Past the bottom when the hero has moved from the bottom along the velocity.
    const past = this.v.dot(e.sub(down)) > 0;
    return past ? angle : -angle;
  }

  private collideAir(up: Vector3): void {
    // Walls.
    const n = this.world.collideSphere(this.p, RADIUS, contacts);
    for (let i = 0; i < n; i++) {
      const c = contacts[i];
      const vertical = Math.abs(c.normal.x * up.x + c.normal.y * up.y + c.normal.z * up.z);
      if (vertical > 0.7) continue; // roofs are handled as ground below
      tmp.set(c.normal.x, c.normal.y, c.normal.z);
      this.p.addScaledVector(tmp, c.depth);
      const into = -this.v.dot(tmp);
      if (into <= 0) continue;
      const speed = this.v.length();
      const angleFromWall = Math.asin(Math.min(1, into / Math.max(speed, 1e-6)));
      const anyRope = this.ropes.left.active || this.ropes.right.active;
      if (!anyRope && !this.zipTarget && speed > 8 && angleFromWall < (60 * Math.PI) / 180 && this.mode !== 'zipping') {
        this.v.addScaledVector(tmp, into);
        // Catch the fall on the wall: most of the vertical speed goes.
        const vy = this.v.dot(up);
        if (vy < 0) this.v.addScaledVector(up, -0.8 * vy);
        this.wallNormal.copy(tmp);
        this.wallTime = 0;
        this.contactNormal.copy(tmp);
        this.surface = 'wall';
        this.setMode('wallrun');
        this.emit({ type: 'wallrunStart', surface: 'wall' });
        return;
      }
      this.v.addScaledVector(tmp, into * 1.3);
    }
    // Ground and roofs.
    if (this.v.dot(up) <= 0.5) {
      const g = this.surfaceBelow(this.p, up, this.standHeight + 0.6);
      if (g && g.distance <= this.standHeight) {
        const impact = Math.max(0, -this.v.dot(tmp.set(g.normal.x, g.normal.y, g.normal.z)));
        const roll = impact > 18;
        this.emit({ type: 'landed', impact, surface: g.surface, roll });
        this.contactNormal.set(g.normal.x, g.normal.y, g.normal.z);
        this.surface = g.surface;
        for (const hnd of ['left', 'right'] as const) if (this.ropes[hnd].active) this.release(hnd);
        this.v.addScaledVector(this.contactNormal, -this.v.dot(this.contactNormal));
        if (roll) this.v.multiplyScalar(0.85);
        else this.v.multiplyScalar(0.7);
        this.runSpeed = Math.max(this.runSpeed, Math.min(12, this.v.length()));
        this.setMode(roll ? 'rolling' : 'running');
        this.snapToGround(false);
      }
    }
  }

  private groundStep(h: number, up: Vector3): void {
    const n = this.contactNormal.lengthSq() > 0.5 ? this.contactNormal : up;
    // Turn, then accelerate toward the wanted speed along the heading. Drifting, the travel turns at
    // the pilot's rate and the nose swings ahead of it by the slide, so the velocity never jumps.
    const slideTarget = this.driftSide * 0.5;
    if (this.driftSide !== 0 || this.slide !== 0) {
      this.travel.copy(this.heading).applyAxisAngle(up, -this.slide);
      this.travel.applyAxisAngle(up, this.turn * h);
      this.slide += (slideTarget - this.slide) * (1 - Math.exp(-(this.driftSide !== 0 ? 7 : 5) * h));
      if (this.driftSide === 0 && Math.abs(this.slide) < 0.004) this.slide = 0;
      this.heading.copy(this.travel).applyAxisAngle(up, this.slide);
    } else if (this.turn !== 0) this.rotateAboutUp(this.heading, this.turn * h, up);
    let want = this.runSpeed;
    if (this.boost > 0) want += 8;
    if (this.mode === 'rolling') want = this.v.length();
    if (this.mode === 'stumbling') want = 0;
    const hv = tmp.copy(this.v).addScaledVector(n, -this.v.dot(n));
    const speed = hv.length();
    const accel = this.mode === 'stumbling' ? 9 : this.boost > 0 ? 14 : 8;
    let next = speed + Math.max(-accel * 1.6 * h, Math.min(accel * h, want - speed));
    if (this.mode === 'waterRun') next = Math.max(6, speed - 2.2 * h);
    if (this.mode === 'stumbling') {
      // Keep moving back the way we bounced, slowing down.
      this.v.copy(hv).multiplyScalar(speed > 1e-6 ? Math.max(0, next) / speed : 0);
    } else if (this.mode === 'rolling') {
      this.v.copy(hv);
    } else {
      // Steer the velocity onto the heading (turned back by a drift's slide).
      tmp2.copy(this.heading);
      if (this.slide !== 0) tmp2.applyAxisAngle(up, -this.slide);
      tmp2.addScaledVector(n, -tmp2.dot(n)).normalize();
      this.v.copy(tmp2).multiplyScalar(next);
    }
    this.p.addScaledVector(this.v, h);
    // Footsteps at the gait's cadence.
    if (this.mode === 'running' || this.mode === 'waterRun' || this.mode === 'stumbling') {
      const sp = this.v.length();
      if (sp > 0.3) {
        this.stepPhase += h * cadence(sp);
        if (this.stepPhase >= 1) {
          this.stepPhase -= 1;
          this.lastFootstep ^= 1;
          this.emit({ type: 'footstep', foot: this.lastFootstep ? 'left' : 'right', surface: this.surface, speed: sp });
        }
      }
    }
    if (this.mode === 'rolling' && this.modeTime > 0.55) this.setMode('running');
    if (this.mode === 'stumbling' && this.modeTime > 0.7) this.setMode('running');
    // Walls: shallow hits slide, head-on hits stumble.
    const c = this.world.collideSphere(tmp2.copy(this.p).addScaledVector(up, 0.4), RADIUS, contacts);
    for (let i = 0; i < c; i++) {
      const k = contacts[i];
      tmp.set(k.normal.x, k.normal.y, k.normal.z);
      if (Math.abs(tmp.dot(up)) > 0.7) continue;
      this.p.addScaledVector(tmp, k.depth);
      const into = -this.v.dot(tmp);
      if (into <= 0) continue;
      const sp = this.v.length();
      if (into / Math.max(sp, 1e-6) > 0.85 && sp > 4 && this.mode === 'running') {
        this.v.addScaledVector(tmp, into * 1.35);
        this.emit({ type: 'stumble' });
        this.setMode('stumbling');
      } else this.v.addScaledVector(tmp, into);
    }
    if (!this.snapToGround(false)) {
      // Ran off an edge: a leap that keeps the speed.
      this.contactNormal.set(0, 0, 0);
      this.setMode('airborne');
    }
  }

  private wallStep(h: number, up: Vector3): void {
    this.wallTime += h;
    // Along the wall with reduced gravity, for up to 1.5 s.
    this.v.addScaledVector(up, -G * 0.25 * h);
    this.v.addScaledVector(this.wallNormal, -this.v.dot(this.wallNormal));
    this.p.addScaledVector(this.v, h);
    tmp.copy(this.v).addScaledVector(up, -this.v.dot(up));
    if (tmp.lengthSq() > 1) this.heading.copy(tmp.normalize());
    // Stay on the wall: find it again along −normal.
    const ok = this.world.raycast(this.p, tmp.copy(this.wallNormal).negate(), this.wallDistance + 1.0, hit);
    if (ok && hit.surface !== 'ground') {
      this.p.set(hit.point.x, hit.point.y, hit.point.z).addScaledVector(this.wallNormal, this.wallDistance);
      this.contactNormal.copy(this.wallNormal);
    }
    const g = this.surfaceBelow(this.p, up, this.standHeight + 0.2);
    if (!ok || this.wallTime > 1.5 || (g && g.distance < this.standHeight)) {
      this.contactNormal.set(0, 0, 0);
      this.v.addScaledVector(this.wallNormal, 3);
      this.setMode('airborne');
    }
  }

  /** Put the hero on the surface below, keeping them `standHeight` above it. False if none. */
  snapToGround(force: boolean): boolean {
    const up = this.snapUp.copy(this.p).normalize();
    const g = this.surfaceBelow(this.p, up, force ? 400 : this.standHeight + 1.2);
    if (!g) return false;
    this.contactNormal.set(g.normal.x, g.normal.y, g.normal.z);
    if (this.mode !== 'waterRun') this.surface = g.surface;
    // Along the ray (the radial up), not the surface normal: a box roof's normal leans a degree or
    // two from the radial on a curved planet, and re-snapping along it would slide the hero.
    this.p.set(g.point.x, g.point.y, g.point.z).addScaledVector(up, this.standHeight);
    return true;
  }

  private surfaceBelow(p: Vector3, up: Vector3, reach: number): RayHit | null {
    const from = tmp.copy(p).addScaledVector(up, 0.5);
    const down = tmp2.copy(up).negate();
    if (!this.world.raycast(from, down, reach + 0.5, hit)) return null;
    if (hit.surface === 'wall') return null;
    hit.distance -= 0.5;
    return hit;
  }

  private groundRadiusBelow(p: Vector3): number {
    const up = tmp2.copy(p).normalize();
    const from = tmp.copy(p).addScaledVector(up, -0.5);
    if (this.world.raycast(from, up.negate(), 400, hit)) return Math.hypot(hit.point.x, hit.point.y, hit.point.z);
    return 700;
  }

  private rotateAboutUp(v: Vector3, angle: number, up: Vector3): void {
    v.applyAxisAngle(up, angle);
  }

  /** Is a wall within `r` metres? */
  nearWall(r: number): boolean {
    const up = tmp3.copy(this.p).normalize();
    const n = this.world.collideSphere(this.p, r, contacts);
    for (let i = 0; i < n; i++) {
      const c = contacts[i];
      if (Math.abs(c.normal.x * up.x + c.normal.y * up.y + c.normal.z * up.z) < 0.7) return true;
    }
    return false;
  }

  /** Roughly where the hand is, for where a line starts. */
  handPoint(hand: Hand, out: Vector3): Vector3 {
    const up = tmp.copy(this.p).normalize();
    const left = tmp2.crossVectors(up, this.heading).normalize();
    return out.copy(this.p).addScaledVector(up, 0.5).addScaledVector(left, hand === 'left' ? 0.25 : -0.25);
  }

  // -------------------------------------------------------------------------------------------
  // Aim assist (a small version of DESIGN §5)

  private aim(h: number): void {
    this.aimTimer -= h;
    if (this.aimTimer > 0) return;
    this.aimTimer = 1 / 30;
    for (const hand of ['left', 'right'] as const) this.chooseTarget(hand);
  }

  private chooseTarget(hand: Hand): void {
    const t = this.targets[hand];
    const up = aimUp.copy(this.p).normalize();
    const fwd = aimFwd.copy(this.v).addScaledVector(up, -this.v.dot(up));
    if (fwd.length() < 3) fwd.copy(this.heading);
    fwd.normalize();
    // On a lane, aim down the lane (the way a player steers down an avenue), not along a velocity
    // that one swing may have bent toward a facade.
    if (this.laneZ !== null) {
      const east = aimTmp.set(0, 1, 0).cross(up).normalize();
      fwd.copy(east).multiplyScalar(Math.sign(fwd.dot(east)) || 1);
    }
    const side = aimSide.crossVectors(up, fwd).normalize();
    if (hand === 'right') side.negate();
    const speed = this.v.length();
    const slow = speed < 8 ? 1 : 0;
    const alpha = ((28 + 15 * slow) * Math.PI) / 180;
    const beta = ((52 + 10 * slow) * Math.PI) / 180;
    const dStar = Math.min(40, Math.max(18, 15 + speed * 0.5));
    aimIdeal
      .copy(fwd)
      .multiplyScalar(Math.cos(alpha) * Math.cos(beta))
      .addScaledVector(side, Math.sin(alpha) * Math.cos(beta))
      .addScaledVector(up, Math.sin(beta))
      .normalize();
    this.aimBest = -Infinity;
    this.aimBestId = -1;
    this.aimHand = t;
    // A fan of rays round the ideal line.
    for (let ia = -1; ia <= 1; ia++) {
      for (let ib = -1; ib <= 1; ib++) {
        const a = alpha + 0.25 * ia;
        const b = beta + (ib < 0 ? -0.2 : 0.15 * ib);
        aimDir.copy(fwd).multiplyScalar(Math.cos(a) * Math.cos(b)).addScaledVector(side, Math.sin(a) * Math.cos(b)).addScaledVector(up, Math.sin(b)).normalize();
        if (this.world.raycast(this.p, aimDir, 70, hit) && hit.surface !== 'ground') {
          this.considerAnchor(hit.point, hit.normal, hit.objectId, 0, side, up, dStar);
        }
      }
    }
    // Anchor features (roof corners).
    const n = this.world.anchorFeaturesNear(this.p, 60, features);
    for (let i = 0; i < n; i++) this.considerAnchor(features[i].position, features[i].normal, features[i].objectId, 0.15, side, up, dStar);
    t.valid = this.aimBest > -Infinity;
    if (t.valid) {
      t.point.copy(aimBestP);
      t.normal.copy(aimBestN);
      t.objectId = this.aimBestId;
      t.score = this.aimBest;
    }
  }

  private aimBest = -Infinity;
  private aimBestId = -1;
  private aimHand: Target | null = null;

  /** Score one anchor candidate for the hand being aimed (DESIGN §5's terms, roughly). */
  private considerAnchor(pt: Vec3, nrm: Vec3, id: number, bonus: number, side: Vector3, up: Vector3, dStar: number): void {
    const d = aimTmp.set(pt.x - this.p.x, pt.y - this.p.y, pt.z - this.p.z);
    const dist = d.length();
    if (dist < 6 || dist > 70) return;
    d.divideScalar(dist);
    if (d.dot(side) < 0.1) return;
    if (d.dot(up) * dist < 2) return;
    const angle = Math.acos(Math.min(1, d.dot(aimIdeal)));
    if (angle > 0.85) return;
    let score = -angle * 2.2 - Math.abs(dist - dStar) / dStar + bonus;
    const t = this.aimHand;
    if (t && t.valid && t.point.distanceToSquared(aimTmp.set(pt.x, pt.y, pt.z)) < 4) score += 0.25; // hysteresis
    if (score > this.aimBest) {
      this.aimBest = score;
      aimBestP.set(pt.x, pt.y, pt.z);
      aimBestN.set(nrm.x, nrm.y, nrm.z);
      this.aimBestId = id;
    }
  }

  /** Aim one hand at a specific point (scripted shots: zips to a roof edge). */
  aimAt(hand: Hand, point: Vector3, normal: Vector3): void {
    const t = this.targets[hand];
    t.valid = true;
    t.point.copy(point);
    t.normal.copy(normal);
    t.objectId = -2;
    this.aimTimer = 0.5; // hold it for a moment
  }

  // -------------------------------------------------------------------------------------------
  // Flow and output

  addFlow(x: number): void {
    this.flow = Math.min(100, this.flow + x);
  }

  private updateFlow(h: number): void {
    const grounded = this.mode === 'running' || this.mode === 'stumbling' || this.mode === 'rolling' || this.mode === 'perched';
    this.flow = Math.max(0, this.flow - (grounded ? 6 : 1.2) * h);
    const level = (this.forcedFlow ?? (this.flow >= 90 ? 3 : this.flow >= 60 ? 2 : this.flow >= 30 ? 1 : 0)) as FlowLevel;
    if (level !== this.flowLevel) {
      this.emit({ type: 'flowLevel', level, previous: this.flowLevel });
      this.flowLevel = level;
    }
  }

  private write(): void {
    const s = this.snapshot;
    const grounded = this.contactNormal.lengthSq() > 0.25 && this.mode !== 'wallrun';
    s.supported = grounded;
    if (grounded) s.altitude = 0;
    else {
      const g = this.surfaceBelow(this.p, tmp3.copy(this.p).normalize(), 400);
      s.altitude = g ? g.distance + this.standHeight : 0;
    }
    // Driving: the throttle follows the pilot's wanted speed, the steer its turn.
    const driving = grounded && (this.mode === 'running' || this.mode === 'waterRun');
    const hv = this.v.length();
    s.throttle = driving && this.runSpeed > 0.1 && (this.runSpeed >= hv - 0.5 || this.boost > 0) ? Math.min(1, 0.3 + this.runSpeed / 16) : 0;
    s.steer = driving ? Math.max(-1, Math.min(1, this.turn / (this.driftSide !== 0 ? 0.4 : 1.0))) : 0;
    s.drift = this.slide === 0 ? 0 : Math.max(-1, Math.min(1, this.slide / 0.5));
    if (this.driftSide !== 0 && Math.abs(s.drift) < 0.3) s.drift = 0.3 * this.driftSide;
    s.driftLevel = this.driftLevel;
    s.boost = this.boost;
    s.time = this.time;
    s.mode = this.mode;
    s.modeTime = this.modeTime;
    setV(s.position, this.p);
    setV(s.velocity, this.v);
    const up = tmp.copy(this.p).normalize();
    setV(s.up, up);
    tmp2.copy(this.heading).addScaledVector(up, -this.heading.dot(up)).normalize();
    setV(s.heading, tmp2);
    setV(s.contactNormal, this.contactNormal);
    s.surface = this.surface;
    writeRope(this.ropes.left, s.left);
    writeRope(this.ropes.right, s.right);
    writeTarget(this.targets.left, s.targetLeft);
    writeTarget(this.targets.right, s.targetRight);
    s.swingAngle = this.swingAngle;
    s.speed = this.v.length();
    s.flow = this.flow;
    s.flowLevel = this.flowLevel;
    s.slingshotCooldown = this.slingshotCooldown;
  }
}

function setV(a: { x: number; y: number; z: number }, b: Vector3): void {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
}

function writeRope(r: Rope, s: RopeSnapshot): void {
  s.active = r.active;
  s.phase = r.phase;
  setV(s.anchor, r.anchor);
  setV(s.tip, r.tip);
  s.length = r.length;
  s.tension = r.tension;
  s.elastic = r.elastic;
}

function writeTarget(t: Target, s: TargetSnapshot): void {
  s.valid = t.valid;
  setV(s.point, t.point);
  setV(s.normal, t.normal);
  s.kind = 'surface';
  s.objectId = t.objectId;
}

// ---------------------------------------------------------------------------------------------
// Pilot steps

const step = (name: string, tick: (s: SyntheticSim) => boolean, enter?: (s: SyntheticSim) => void): Step => ({ name, tick, enter });

/** Wait a while, doing nothing new. */
const wait = (seconds: number, name = 'wait') => step(name, (s) => s.stepTime >= seconds);

/** Teleport to a chart place: the start of a loop. */
const at = (x: number, h: number, z: number, mode: PlayerMode, ve = 0, vu = 0, vs = 0, faceE = 1, faceS = 0) =>
  step('start', () => true, (s) => {
    s.place(x, h, z, mode, ve, vu, vs);
    if (ve === 0 && vs === 0) s.face(faceE, faceS);
    s.runSpeed = Math.hypot(ve, vs);
    s.turn = 0;
    s.laneZ = null;
  });

/** Keep to the avenue's centreline in the air (or stop doing so). */
const lane = (z: number | null) =>
  step('lane', () => true, (s) => {
    s.laneZ = z;
  });

const setRun = (speed: number, turn = 0) =>
  step('run', () => true, (s) => {
    s.runSpeed = speed;
    s.turn = turn;
  });

/** Fire `hand` (alternating when 'auto'), swing, release on the upswing at `releaseDeg`. */
function swing(hand: Hand | 'auto', releaseDeg = 40, maxTime = 3.5): Step {
  return {
    name: 'swing',
    enter: (s) => {
      let h: Hand = hand === 'auto' ? (s.memo.lastHand === 0 ? 'right' : 'left') : hand;
      // Prefer the side with an anchor.
      if (!s.targets[h].valid) h = h === 'left' ? 'right' : 'left';
      s.memo.lastHand = h === 'left' ? 0 : 1;
      s.memo.swingHand = h === 'left' ? 0 : 1;
      s.memo.lastDeg = -90;
      s.memo.fired = s.fire(h) ? 1 : 0;
    },
    tick: (s) => {
      if (!s.memo.fired) return s.stepTime > 0.3;
      const h: Hand = s.memo.swingHand === 0 ? 'left' : 'right';
      const r = s.ropes[h];
      if (!r.active) return true;
      if (r.phase !== 'attached') return false;
      const deg = (s.swingAngle * 180) / Math.PI;
      // Release in the sweet spot, or at the top of the arc if it never gets there.
      const apex = deg > 12 && deg < (s.memo.lastDeg ?? -90) - 0.01;
      s.memo.lastDeg = deg;
      // Drifting off the lane past the bottom: let go so the next line can bring us back.
      const drift = s.laneDrift();
      const offLane = deg > 5 && drift > 4;
      if ((deg >= releaseDeg && s.stepTime > 0.5) || apex || offLane || s.stepTime > maxTime || (s.stepTime > 0.6 && s.nearWall(2.2))) {
        s.release(h);
        return true;
      }
      return false;
    },
  };
}

/** Coast in the air for a moment (or until landing). */
const coast = (seconds: number) => step('coast', (s) => s.stepTime >= seconds || s.mode === 'running' || s.mode === 'rolling');

/** Coast until falling (vertical speed below `vy`) or landed. */
const coastUntilFalling = (vy: number, maxT = 3) =>
  step('coast', (s) => {
    const up = new Vector3().copy(s.p).normalize();
    return s.v.dot(up) < vy || s.stepTime > maxT || s.mode === 'running' || s.mode === 'rolling';
  });

/** Hold both: left, then right 0.2 s later; release both on the upswing. */
function doubleSwing(releaseDeg = 35): Step {
  return {
    name: 'double',
    enter: (s) => {
      s.memo.dbl = s.fire('left') ? 1 : 0;
    },
    tick: (s) => {
      if (s.stepTime > 0.2 && s.stepTime - SIM_DT <= 0.2) s.fire('right');
      const l = s.ropes.left;
      const r = s.ropes.right;
      if (!l.active && !r.active && s.stepTime > 0.4) return true;
      const deg = (s.swingAngle * 180) / Math.PI;
      if ((deg > releaseDeg && s.stepTime > 0.9) || s.stepTime > 4) {
        s.release('left');
        s.release('right');
        return true;
      }
      return false;
    },
  };
}

/** Press both together: an elastic launch through the gap. */
const slingshot = (): Step => ({
  name: 'slingshot',
  enter: (s) => {
    s.emit({ type: 'slingshotFired' });
    s.fire('left', { elastic: true });
    s.fire('right', { elastic: true });
    if (s.mode === 'running') s.jump(4, 0);
  },
  tick: (s) => (!s.ropes.left.active && !s.ropes.right.active && s.stepTime > 0.2) || s.stepTime > 4,
});

/** Zip to the roof edge stored in `memoV` (normal in `memoN`) and perch on it. */
const zipToRoof = (): Step => ({
  name: 'zip',
  enter: (s) => {
    s.aimAt('right', s.memoV, s.memoN);
    s.fire('right', { zip: true });
    s.zipTarget = new Vector3().copy(s.memoV).addScaledVector(new Vector3().copy(s.memoV).normalize(), s.standHeight);
  },
  tick: (s) => {
    const up = new Vector3().copy(s.p).normalize();
    // Where the hero will stand: the edge, raised by the standing height.
    const perch = new Vector3().copy(s.memoV).addScaledVector(up, s.standHeight);
    const toPerch = new Vector3().subVectors(perch, s.p);
    if (s.mode !== 'zipping' && s.mode !== 'airborne') return true;
    const dist = toPerch.length();
    if (s.stepTime > 0.2 && dist < 0.8) {
      // Arrived over the edge: perch on it, facing out over the street.
      for (const h of ['left', 'right'] as const) if (s.ropes[h].active) s.release(h);
      s.v.set(0, 0, 0);
      s.zipTarget = null;
      s.setMode('perched');
      s.emit({ type: 'perched' });
      s.snapToGround(true);
      return true;
    }
    // The last metre: ease onto the edge rather than overshooting it.
    if (s.stepTime > 0.2 && dist < 3) {
      const want = toPerch.multiplyScalar(Math.min(14, dist * 9) / Math.max(dist, 1e-6));
      s.v.lerp(want, 0.25);
    }
    if (s.stepTime > 3) {
      s.zipTarget = null;
      return true;
    }
    return false;
  },
});

/** Turn while running/flying. */
const turn = (rate: number) =>
  step('turn', () => true, (s) => {
    s.turn = rate;
  });

/** Drift to `side` (+1 left) for `seconds`, the travel turning at `rate` (rad/s); a mini-turbo after. */
const drift = (side: number, seconds: number, rate: number): Step => ({
  name: 'drift',
  enter: (s) => {
    s.turn = rate;
    s.startDrift(side);
  },
  tick: (s) => {
    if (s.stepTime < seconds) return false;
    s.endDrift();
    s.turn = 0;
    return true;
  },
});

const water = (seconds: number) => ({
  name: 'water',
  enter: (s: SyntheticSim) => {
    s.setMode('waterRun');
  },
  tick: (s: SyntheticSim) => s.stepTime >= seconds,
});

/** The roof top point near a chart position: the first hit straight down from high above. */
function roofPoint(world: WorldQuery, x: number, z: number): { point: Vector3; normal: Vector3; height: number } {
  const top = chartToLocal(x, 400, z, new Vector3());
  const down = top.clone().normalize().negate();
  const h = newRayHit();
  world.raycast(top, down, 500, h);
  const point = new Vector3(h.point.x, h.point.y, h.point.z);
  return { point, normal: new Vector3(h.normal.x, h.normal.y, h.normal.z), height: point.length() - 700 };
}

/** The highest roof sampled on a grid over a chart rectangle: its chart position and height. */
function tallRoof(world: WorldQuery, x0: number, x1: number, z0: number, z1: number): { x: number; z: number; height: number; point: Vector3; normal: Vector3 } {
  let best = { x: x0, z: z0, height: -Infinity, point: new Vector3(), normal: new Vector3() };
  for (let x = x0; x <= x1; x += 10) {
    for (let z = z0; z <= z1; z += 8) {
      const r = roofPoint(world, x, z);
      if (r.height > best.height) best = { x, z, height: r.height, point: r.point, normal: r.normal };
    }
  }
  return best;
}

/**
 * Scenario scripts on the stand-in city (world/placeholder.ts, seed 1): its central avenue runs
 * east along chart z = 0, here from x ≈ −140 (downtown) to 540 (midtown), with facades 15 m either
 * side and cross streets every 100 m. East is chart +x, so the hero's left is north (−z).
 */
function buildScenario(name: ScenarioName): Step[] {
  switch (name) {
    case 'idle':
      return [at(-100, 0, -4, 'running'), setRun(0), wait(6)];
    case 'running':
      return [
        at(-120, 0, -3, 'running'),
        setRun(0),
        wait(0.8),
        setRun(9),
        wait(2),
        setRun(12),
        wait(1.2),
        turn(0.9),
        wait(0.6),
        turn(-0.9),
        wait(1.2),
        turn(0.9),
        wait(0.6),
        turn(0),
        wait(0.8),
        setRun(0),
        wait(2.2),
      ];
    case 'swinging':
      return [at(-130, 22, 0, 'airborne', 28, 1), lane(0), coast(0.2), swing('right'), coast(0.3), swing('left'), coast(0.3), swing('right', 42), coast(0.35), swing('left'), coast(0.3), swing('right'), coast(0.6)];
    case 'double':
      return [at(-130, 22, 0, 'airborne', 22, 0), lane(0), coast(0.15), doubleSwing(35), coast(0.6), doubleSwing(38), coast(0.8)];
    case 'slingshot':
      return [at(-120, 0, 0, 'running'), setRun(3), wait(1.2), slingshot(), lane(0), coastUntilFalling(-2, 3), swing('auto'), coast(0.8)];
    case 'zipping':
    case 'perched':
      return [...zipToRoofEdge(name === 'perched' ? 4 : 1.2), ...leapIntoSwing(), coast(0.8)];
    case 'airborne':
      return [at(-100, 0, -4, 'running'), setRun(3), wait(0.8), jumpStep(8.5, 1.5), coast(2), setRun(2), wait(1.0)];
    case 'diving':
      return [...roofRunOff(), coastUntilFalling(-26, 4), lane(0), swing('auto', 38), coast(0.4), swing('auto'), coast(1.5)];
    case 'wallrun':
      return [wallApproach(), coast(4), setRun(9), wait(1.2)];
    case 'landing':
      return [at(-100, 6, -3, 'airborne', 7, 2), coast(2), setRun(9), wait(1.5)];
    case 'rolling':
      return [at(-100, 24, -3, 'airborne', 10, 3), coast(3), setRun(10), wait(1.5)];
    case 'stumbling':
      return [at(-70, 0, -6, 'running', 0, 0, 0, 0.12, 1), setRun(10), wait(3.2), setRun(9), turn(1.6), wait(1.0), turn(0), wait(1)];
    case 'waterRun':
      return [at(-110, 0, -3, 'running', 12), setRun(12), wait(0.4), water(3.5), setRun(6), wait(1)];
    case 'drifting':
      // Down the avenue from its south side: a long drift left that charges all three colours (a
      // purple mini-turbo), straighten up, a short drift right (blue), on, and stop.
      return [
        at(-135, 0, 10, 'running'),
        setRun(15),
        wait(1.4),
        drift(1, 2.3, 0.32),
        turn(-0.8),
        wait(0.9),
        turn(0),
        wait(0.4),
        drift(-1, 1.0, -0.35),
        turn(0.3),
        wait(0.6),
        turn(0),
        wait(0.6),
        setRun(0),
        wait(1.8),
      ];
    case 'tour':
      return [
        // Zip up to a roof edge and perch, leap off into a swing chain down the avenue.
        ...zipToRoofEdge(1.6),
        ...leapIntoSwing(),
        coast(0.3),
        swing('auto', 44),
        coast(0.3),
        swing('auto'),
        coastUntilFalling(-8, 1.2),
        doubleSwing(36),
        // A long fall into a dive, caught low.
        coastUntilFalling(-24, 3),
        swing('auto', 40),
        coast(0.4),
        swing('auto'),
        lane(null),
        coast(4),
        // Down on the street: run, slingshot off it, land rolling, run on.
        setRun(11),
        wait(1.2),
        slingshot(),
        lane(0),
        coast(5),
        lane(null),
        setRun(12),
        wait(1),
        water(2.2),
        setRun(0),
        wait(1.5),
      ];
  }
}

function jumpStep(up: number, fwd: number): Step {
  return step('jump', () => true, (s) => s.jump(up, fwd));
}

/** Zip from below a roof edge on the north side of the avenue up onto the edge, then perch. */
function zipToRoofEdge(perchSeconds: number): Step[] {
  return [
    {
      name: 'climb',
      enter: (s) => {
        // A roof north of the avenue, just behind its southern edge (the facade is at z = −15).
        const r = tallRoof(s.world, -20, 30, -24, -18);
        const edge = roofPoint(s.world, r.x, -16.0);
        s.memoV.copy(edge.point);
        s.memoN.copy(edge.normal);
        // Start a few metres below and in front of the edge, drifting toward it.
        s.place(r.x, edge.height - 6, -6, 'airborne', 0.3, 5, -2);
        s.face(0, -1);
        s.laneZ = null;
      },
      tick: (s) => s.stepTime > 0.12,
    },
    zipToRoof(),
    wait(perchSeconds, 'perch'),
  ];
}

/** From a perch: turn to face down the avenue, leap off and catch a line. */
function leapIntoSwing(): Step[] {
  return [
    step('leap', () => true, (s) => {
      s.face(0.8, 0.6);
      s.jump(6, 10);
      s.laneZ = 0;
    }),
    coast(0.35),
    swing('auto'),
  ];
}

/** Stand on a tall roof south of the avenue, run north off its edge, fall and curve east. */
function roofRunOff(): Step[] {
  return [
    {
      name: 'roof',
      enter: (s) => {
        const r = tallRoof(s.world, -120, 520, 26, 40);
        s.place(r.x, r.height + 0.5, 21, 'running', 0, 0, 0);
        s.face(0.2, -1);
        s.runSpeed = 0;
        s.laneZ = null;
      },
      tick: (s) => s.stepTime > 0.6,
    },
    setRun(8),
    step('run-off', (s) => s.mode === 'airborne' || s.stepTime > 3),
    turn(-0.7),
    coast(1.2),
    turn(0),
  ];
}

/** Fly at a tall south facade at a shallow angle: a wall-run along it. */
function wallApproach(): Step {
  return {
    name: 'approach',
    enter: (s) => {
      const r = tallRoof(s.world, -80, 500, 20, 28);
      const h = Math.min(r.height - 12, 26);
      s.place(r.x - 22, h, 8, 'airborne', 15, 4, 8);
      s.laneZ = null;
    },
    tick: (s) => s.stepTime > 0.1,
  };
}
