/**
 * The simulation's state at the render frame's instant: two snapshots interpolated by `alpha`
 * (DESIGN §15.5: the simulation steps at 120 Hz and rendering interpolates), plus the quantities the
 * pose layers and effects derive from it. Shared by the character and the effects views.
 *
 * Inputs are sanitised as they are read: a zero heading, a heading along `up`, or a zero `up` all
 * fall back to something sensible, so no pose ever sees a degenerate frame.
 */
import { Vector3 } from 'three';
import type { DriftLevel, FlowLevel, Hand, PlayerMode, PlayerSnapshot, RopeSnapshot, TargetSnapshot, TrickId } from '../contracts/game';
import type { AnchorKind, SurfaceKind, Vec3 } from '../contracts/world';

export interface RopeFrame {
  active: boolean;
  phase: 'flying' | 'attached';
  anchor: Vector3;
  tip: Vector3;
  length: number;
  tension: number;
  elastic: boolean;
}

export interface TargetFrame {
  valid: boolean;
  point: Vector3;
  normal: Vector3;
  kind: AnchorKind | 'surface';
  objectId: number;
}

function newRope(): RopeFrame {
  return { active: false, phase: 'flying', anchor: new Vector3(), tip: new Vector3(), length: 0, tension: 0, elastic: false };
}

function newTarget(): TargetFrame {
  return { valid: false, point: new Vector3(), normal: new Vector3(), kind: 'surface', objectId: -1 };
}

const tmp = new Vector3();

export class FrameState {
  time = 0;
  mode: PlayerMode = 'airborne';
  modeTime = 0;
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  /** Unit, away from the planet's centre. */
  readonly up = new Vector3(0, 1, 0);
  /** Unit, perpendicular to `up`. */
  readonly heading = new Vector3(1, 0, 0);
  /** Unit normal of the surface in contact, or zero. */
  readonly contactNormal = new Vector3();
  surface: SurfaceKind = 'ground';
  readonly left = newRope();
  readonly right = newRope();
  readonly targetLeft = newTarget();
  readonly targetRight = newTarget();
  /** The hand the next press throws, when one button does for both. */
  nextHand: Hand | null = null;
  /** An arm is hauling the car up a house, and the way out from its wall (unit). */
  hauling = false;
  readonly wallOut = new Vector3();
  swingAngle = 0;
  speed = 0;
  flow = 0;
  flowLevel: FlowLevel = 0;
  slingshotCooldown = 0;
  /** Metres above the ground or sea below. */
  altitude = 0;
  /** What lies straight below: street, countryside or sea. */
  over: SurfaceKind = 'ground';
  supported = false;
  climbing = false;
  /** Driving (DESIGN §3.10): throttle 0…1, the front wheels' steer −1…1 (+ left), the slide −1…1. */
  throttle = 0;
  steer = 0;
  drift = 0;
  driftLevel: DriftLevel = 0;
  /** Boost left (s). */
  boost = 0;
  /** The trick in progress, how far it has turned the car (rad) and its whole turns. */
  trick: TrickId | null = null;
  trickAngle = 0;
  trickTurns = 0;
  /** 1 the planet's own gravity … less when the Moon leans in. */
  gravityScale = 1;
  /** Gait cycle in [0, 1): stands still while the wheels do not roll by themselves. */
  gaitPhase = 0;

  // Derived each `set`:
  /** Contact normal, or `up` when there is no contact. */
  readonly normal = new Vector3(0, 1, 0);
  /** Unit horizontal direction of travel (the heading when slow). */
  readonly forward = new Vector3(1, 0, 0);
  /** up × forward: the hero's left. */
  readonly leftDir = new Vector3(0, 0, -1);
  /** Unit velocity, or `forward` when nearly still. */
  readonly velDir = new Vector3(1, 0, 0);
  /** Speed along the planet's surface (velocity without its vertical part). */
  horizontalSpeed = 0;
  /** Velocity along `up` (m/s, positive rising). */
  verticalSpeed = 0;
  /** True when there is a contact normal. */
  inContact = false;

  /** Interpolate between two snapshots (`alpha` in [0, 1]). */
  set(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number): this {
    const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
    const b = 1 - a;
    this.time = prev.time * b + next.time * a;
    this.mode = next.mode;
    this.modeTime = prev.mode === next.mode ? prev.modeTime * b + next.modeTime * a : next.modeTime;
    lerp3(prev.position, next.position, a, this.position);
    lerp3(prev.velocity, next.velocity, a, this.velocity);
    lerp3(prev.up, next.up, a, this.up);
    if (!(this.up.lengthSq() > 1e-8)) this.up.copy(this.position);
    if (!(this.up.lengthSq() > 1e-8)) this.up.set(0, 1, 0);
    this.up.normalize();
    lerp3(prev.heading, next.heading, a, this.heading);
    orthonormalTo(this.heading, this.up);
    const pn = lenSq(prev.contactNormal) > 0.25;
    const nn = lenSq(next.contactNormal) > 0.25;
    if (pn && nn) lerp3(prev.contactNormal, next.contactNormal, a, this.contactNormal).normalize();
    else if (nn) this.contactNormal.set(next.contactNormal.x, next.contactNormal.y, next.contactNormal.z).normalize();
    else this.contactNormal.set(0, 0, 0);
    this.surface = next.surface;
    lerpRope(prev.left, next.left, a, this.left);
    lerpRope(prev.right, next.right, a, this.right);
    lerpTarget(prev.targetLeft, next.targetLeft, a, this.targetLeft);
    lerpTarget(prev.targetRight, next.targetRight, a, this.targetRight);
    this.nextHand = next.nextHand ?? null;
    this.hauling = next.haul?.on === true && lenSq(next.haul.normal) > 0.25;
    if (this.hauling) this.wallOut.set(next.haul.normal.x, next.haul.normal.y, next.haul.normal.z).normalize();
    this.swingAngle = finite(prev.swingAngle * b + next.swingAngle * a);
    this.speed = this.velocity.length();
    this.flow = finite(prev.flow * b + next.flow * a);
    this.flowLevel = next.flowLevel;
    this.slingshotCooldown = finite(next.slingshotCooldown);
    this.altitude = finite(prev.altitude * b + next.altitude * a);
    this.over = next.over ?? 'ground';
    this.supported = next.supported === true;
    this.climbing = next.climbing === true;
    this.throttle = clamp(finite(prev.throttle * b + next.throttle * a), 0, 1);
    this.steer = clamp(finite(prev.steer * b + next.steer * a), -1, 1);
    this.drift = clamp(finite(prev.drift * b + next.drift * a), -1, 1);
    this.driftLevel = next.driftLevel >= 1 && next.driftLevel <= 3 ? next.driftLevel : 0;
    this.boost = Math.max(0, finite(prev.boost * b + next.boost * a));
    const pt = prev.trick;
    const nt = next.trick;
    this.trick = nt?.id ?? null;
    this.trickTurns = finite(nt?.turns ?? 0);
    this.trickAngle = this.trick ? finite(pt && pt.id === nt.id && nt.angle >= pt.angle ? pt.angle * b + nt.angle * a : nt.angle) : 0;
    this.gravityScale = clamp(Number.isFinite(next.gravityScale) ? next.gravityScale : 1, 0, 2);
    this.gaitPhase = finite(next.gaitPhase);
    this.derive();
    return this;
  }

  /** Copy one snapshot (no interpolation). */
  setFrom(s: PlayerSnapshot): this {
    return this.set(s, s, 1);
  }

  private derive(): void {
    this.inContact = this.contactNormal.lengthSq() > 0.25;
    if (this.inContact) this.normal.copy(this.contactNormal);
    else this.normal.copy(this.up);
    this.verticalSpeed = this.velocity.dot(this.up);
    tmp.copy(this.velocity).addScaledVector(this.up, -this.verticalSpeed);
    this.horizontalSpeed = tmp.length();
    // Forward: the horizontal velocity when moving, blending into the heading as the hero slows,
    // so the facing never snaps when the speed passes through zero.
    const w = smoothstep(0.5, 2.5, this.horizontalSpeed);
    if (this.horizontalSpeed > 1e-6) tmp.multiplyScalar(w / this.horizontalSpeed);
    else tmp.set(0, 0, 0);
    tmp.addScaledVector(this.heading, 1 - w + 1e-3);
    this.forward.copy(tmp);
    orthonormalTo(this.forward, this.up);
    this.leftDir.crossVectors(this.up, this.forward).normalize();
    if (this.speed > 1.5) this.velDir.copy(this.velocity).divideScalar(this.speed);
    else {
      const k = this.speed / 1.5;
      this.velDir.copy(this.forward).multiplyScalar(1 - k);
      if (this.speed > 1e-9) this.velDir.addScaledVector(this.velocity, k / this.speed);
      if (this.velDir.lengthSq() < 1e-8) this.velDir.copy(this.forward);
      this.velDir.normalize();
    }
  }
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function finite(x: number): number {
  return Number.isFinite(x) ? x : 0;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * A jump the velocity cannot explain (a respawn, a restart): snap instead of springing across it.
 * Generous enough that a long frame at top speed never trips it.
 */
export function isTeleport(now: Vector3, before: Vector3, speed: number, dt: number): boolean {
  const limit = 3 * speed * Math.max(dt, 1 / 30) + 2;
  return now.distanceToSquared(before) > limit * limit;
}

function lenSq(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

function lerp3(p: Vec3, n: Vec3, a: number, out: Vector3): Vector3 {
  out.set(p.x + (n.x - p.x) * a, p.y + (n.y - p.y) * a, p.z + (n.z - p.z) * a);
  if (!Number.isFinite(out.x + out.y + out.z)) out.set(n.x, n.y, n.z);
  if (!Number.isFinite(out.x + out.y + out.z)) out.set(0, 0, 0);
  return out;
}

/** Make `v` a unit vector perpendicular to the unit vector `n`, falling back to any perpendicular. */
export function orthonormalTo(v: Vector3, n: Vector3): Vector3 {
  if (!Number.isFinite(v.x + v.y + v.z)) v.set(0, 0, 0);
  v.addScaledVector(n, -v.dot(n));
  if (v.lengthSq() < 1e-10) {
    // Any perpendicular: the axis least aligned with n, made perpendicular.
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    if (ax <= ay && ax <= az) v.set(1, 0, 0);
    else if (ay <= az) v.set(0, 1, 0);
    else v.set(0, 0, 1);
    v.addScaledVector(n, -v.dot(n));
  }
  return v.normalize();
}

function lerpRope(p: RopeSnapshot, n: RopeSnapshot, a: number, out: RopeFrame): void {
  out.active = n.active;
  out.phase = n.phase;
  out.elastic = n.elastic;
  out.anchor.set(n.anchor.x, n.anchor.y, n.anchor.z);
  if (!Number.isFinite(out.anchor.x + out.anchor.y + out.anchor.z)) out.anchor.set(0, 0, 0);
  if (p.active && n.active) {
    lerp3(p.tip, n.tip, a, out.tip);
    out.length = finite(p.length + (n.length - p.length) * a);
    out.tension = finite(p.tension + (n.tension - p.tension) * a);
  } else {
    out.tip.set(n.tip.x, n.tip.y, n.tip.z);
    out.length = finite(n.length);
    out.tension = finite(n.tension);
  }
  if (!Number.isFinite(out.tip.x + out.tip.y + out.tip.z)) out.tip.copy(out.anchor);
}

function lerpTarget(p: TargetSnapshot, n: TargetSnapshot, a: number, out: TargetFrame): void {
  out.valid = n.valid;
  out.kind = n.kind;
  out.objectId = n.objectId;
  if (p.valid && n.valid && p.objectId === n.objectId) {
    lerp3(p.point, n.point, a, out.point);
    lerp3(p.normal, n.normal, a, out.normal);
  } else {
    out.point.set(n.point.x, n.point.y, n.point.z);
    out.normal.set(n.normal.x, n.normal.y, n.normal.z);
  }
  if (!Number.isFinite(out.point.x + out.point.y + out.point.z)) {
    out.point.set(0, 0, 0);
    out.valid = false;
  }
  if (!Number.isFinite(out.normal.x + out.normal.y + out.normal.z)) out.normal.set(0, 0, 0);
}
