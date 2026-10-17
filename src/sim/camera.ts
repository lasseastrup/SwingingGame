/**
 * The camera rig (DESIGN §8): there is no camera input, so the camera has to be right on its own.
 * Engine-free: it reads interpolated `PlayerSnapshot`s and the world's raycast, and writes a
 * `CameraPose` in planet-local metres that the app copies onto its `PerspectiveCamera`.
 *
 * It runs once per render frame (after the simulation's `update`), with that frame's duration:
 * everything is smoothed with frame-rate independent exponentials. Deterministic for a given
 * sequence of frames (the shake is a sum of sines of the rig's own clock, not random).
 */
import type { GameEvent, PlayerSnapshot, Settings } from '../contracts/game';
import type { RayHit, Vec3, WorldQuery } from '../contracts/world';
import { newRayHit } from '../contracts/world';
import { DEG, add, addScaled, clamp, copy, cross, dot, lerp, lerpV, normalize, projectOnPlane, rotateAround, set, signedAngle, smoothstep, sub, v3 } from './vec';

export interface CameraPose {
  position: Vec3;
  /** The point looked at. */
  target: Vec3;
  /** Camera up: the planet's up at the camera, rolled by the bank. */
  up: Vec3;
  /** Vertical field of view (degrees). */
  fov: number;
}

export function newCameraPose(): CameraPose {
  return { position: v3(), target: v3(), up: v3(0, 1, 0), fov: CAMERA.fovRest };
}

/** The rig's numbers (DESIGN §8 gives the starting values). */
export const CAMERA = {
  /** Behind the hero at rest and at top speed (m). */
  distanceRest: 6.5,
  distanceFast: 9,
  /** Above the hero at rest and at top speed (m). */
  heightRest: 1.5,
  heightFast: 2.5,
  /** "Top speed" for the camera's speed-dependent values (m/s). */
  topSpeed: 45,
  fovRest: 62,
  fovFast: 80,
  /** Look-ahead: seconds of travel ahead of the hero, capped (m). */
  lookAheadTime: 0.3,
  lookAheadMax: 12,
  /** The look target sits this far above the centre of mass (m). */
  lookUp: 0.6,
  /** How fast the chase direction follows the travel direction (1/s). */
  followRate: 3,
  /** Offset smoothing in the hero's frame (1/s): direction changes ease in, the hero never lags. */
  offsetRate: 10,
  /** Bank: up to this roll (deg) into a turn of `bankTurnRate` (rad/s) or more. */
  bankMax: 8,
  bankTurnRate: 1.6,
  bankRate: 4,
  /** FOV kicks (deg) on perfect releases and slingshots, decaying at `kickDecay` (1/s). */
  kickPerfect: 4,
  kickSlingshot: 7,
  kickDecay: 3,
  fovRate: 3,
  /**
   * Framing: the look target leans this share of the way toward the active line's anchor while
   * swinging, and toward the two offered anchors otherwise, so the line and the markers stay in
   * frame (DESIGN §1: every anchor visible before you commit). Capped at `framingMax` (m).
   */
  framingLine: 0.2,
  framingMarkers: 0.1,
  framingMax: 7,
  framingRate: 3,
  /** Collision: stay this far off surfaces; pull in at once, ease back out at this speed (m/s). */
  collisionMargin: 0.4,
  minDistance: 1.2,
  recoverSpeed: 4,
  /** Shake: trauma per event, decay (1/s), and the largest offset (m) and roll (deg). */
  shakeDecay: 1.6,
  shakeOffset: 0.35,
  shakeRoll: 2.5,
  /** Reduce motion: what share of the roll and shake remain. */
  reducedRoll: 0.4,
  reducedShake: 0.5,
} as const;

export class CameraRig {
  readonly pose: CameraPose = newCameraPose();
  shakeEnabled = true;
  reduceMotion = false;

  private readonly pos = v3();
  private readonly vel = v3();
  private readonly up = v3(0, 1, 0);
  private readonly fwd = v3(1, 0, 0);
  private readonly offset = v3();
  private readonly framing = v3();
  private allowedDistance: number = CAMERA.distanceFast;
  private roll = 0;
  private kick = 0;
  private fov: number = CAMERA.fovRest;
  private trauma = 0;
  private clock = 0;
  private initialised = false;

  private diveFrom: CameraPose | null = null;
  private diveTime = 0;
  private diveDuration = 0;

  private readonly hit: RayHit = newRayHit();
  private readonly a = v3();
  private readonly b = v3();
  private readonly c = v3();
  private readonly prevFwd = v3();

  constructor(private readonly world: WorldQuery) {}

  applySettings(s: Settings): void {
    this.shakeEnabled = s.cameraShake;
    this.reduceMotion = s.reduceMotion;
  }

  /** Snap behind the hero with nothing left to ease (spawn, teleport). */
  reset(s: PlayerSnapshot): void {
    this.initialised = false;
    this.trauma = 0;
    this.kick = 0;
    this.roll = 0;
    this.update(0, s, s, 1, []);
  }

  /** Fly in from `from` (e.g. the menu's orbit) to the chase pose over `duration` seconds. */
  startDiveIn(from: CameraPose, duration = 2.5): void {
    this.diveFrom = { position: v3(), target: v3(), up: v3(), fov: from.fov };
    copy(this.diveFrom.position, from.position);
    copy(this.diveFrom.target, from.target);
    copy(this.diveFrom.up, from.up);
    this.diveTime = 0;
    this.diveDuration = Math.max(0.1, duration);
  }

  get divingIn(): boolean {
    return this.diveFrom !== null;
  }

  /**
   * One render frame: `dt` seconds since the last, the hero between two simulation steps (`alpha`),
   * and this frame's events (for kicks and shakes). Returns the pose (also in `pose`).
   */
  update(dt: number, prev: PlayerSnapshot, cur: PlayerSnapshot, alpha: number, events: readonly GameEvent[]): CameraPose {
    this.clock += dt;
    lerpV(this.pos, prev.position, cur.position, alpha);
    lerpV(this.vel, prev.velocity, cur.velocity, alpha);
    normalize(this.up, this.pos, this.up);
    const up = this.up;
    for (const e of events) this.onEvent(e);

    // Chase direction: the travel direction, smoothed, in the tangent plane.
    const speed = Math.sqrt(dot(this.vel, this.vel));
    const want = this.a;
    projectOnPlane(want, this.vel, up);
    if (normalize(want, want) < 3) projectOnPlane(want, cur.heading, up);
    normalize(want, want, this.fwd);
    copy(this.prevFwd, this.fwd);
    if (!this.initialised) copy(this.fwd, want);
    else {
      const k = 1 - Math.exp(-CAMERA.followRate * dt);
      lerpV(this.fwd, this.fwd, want, k);
    }
    projectOnPlane(this.fwd, this.fwd, up);
    normalize(this.fwd, this.fwd, want);
    const fwd = this.fwd;
    cross(this.b, up, fwd); // left
    const left = this.b;

    const s = clamp(speed / CAMERA.topSpeed, 0, 1);
    const distance = lerp(CAMERA.distanceRest, CAMERA.distanceFast, s);
    const height = lerp(CAMERA.heightRest, CAMERA.heightFast, s);

    // Swing framing: toward the side of the active line(s), so the anchor and line stay in view.
    const fr = this.c;
    set(fr, 0, 0, 0);
    let n = this.frameToward(cur.left.active, cur.left.anchor, CAMERA.framingLine, fr) + this.frameToward(cur.right.active, cur.right.anchor, CAMERA.framingLine, fr);
    if (n === 0) {
      n = this.frameToward(cur.targetLeft.valid, cur.targetLeft.point, CAMERA.framingMarkers, fr) + this.frameToward(cur.targetRight.valid, cur.targetRight.point, CAMERA.framingMarkers, fr);
    }
    if (n > 1) {
      fr.x /= n;
      fr.y /= n;
      fr.z /= n;
    }
    const fl = Math.sqrt(dot(fr, fr));
    if (fl > CAMERA.framingMax) {
      fr.x *= CAMERA.framingMax / fl;
      fr.y *= CAMERA.framingMax / fl;
      fr.z *= CAMERA.framingMax / fl;
    }
    const kf = this.initialised ? 1 - Math.exp(-CAMERA.framingRate * dt) : 1;
    lerpV(this.framing, this.framing, fr, kf);

    // The wanted offset from the hero, smoothed in the hero's frame so the hero never lags.
    set(this.a, -fwd.x * distance + up.x * height, -fwd.y * distance + up.y * height, -fwd.z * distance + up.z * height);
    addScaled(this.a, this.a, this.framing, -0.25);
    const ko = this.initialised ? 1 - Math.exp(-CAMERA.offsetRate * dt) : 1;
    lerpV(this.offset, this.offset, this.a, ko);

    // Never inside a wall: look from the hero's head toward the wanted position, pull in at once,
    // ease back out more slowly so the camera does not pump.
    const head = this.c;
    addScaled(head, this.pos, up, CAMERA.lookUp);
    const dir = this.a;
    add(dir, this.pos, this.offset);
    sub(dir, dir, head);
    const full = normalize(dir, dir);
    let reach = full;
    if (full > 1e-3 && this.world.raycast(head, dir, full + CAMERA.collisionMargin, this.hit)) {
      reach = Math.max(CAMERA.minDistance, this.hit.distance - CAMERA.collisionMargin);
    }
    if (!this.initialised || reach < this.allowedDistance) this.allowedDistance = reach;
    else this.allowedDistance = Math.min(reach, this.allowedDistance + CAMERA.recoverSpeed * dt);
    const p = this.pose.position;
    addScaled(p, head, dir, Math.min(full, this.allowedDistance));

    // Look ahead of the hero in proportion to speed (§8), plus the framing bias.
    const t = this.pose.target;
    const ahead = Math.min(CAMERA.lookAheadMax, speed * CAMERA.lookAheadTime);
    copy(t, this.pos);
    addScaled(t, t, up, CAMERA.lookUp);
    if (speed > 0.5) addScaled(t, t, this.vel, ahead / speed);
    addScaled(t, t, this.framing, 1);

    // Bank into turns: roll by the chase direction's turn rate.
    const turnRate = this.initialised && dt > 0 ? signedAngle(this.prevFwd, this.fwd, up) / dt : 0;
    const maxRoll = CAMERA.bankMax * (this.reduceMotion ? CAMERA.reducedRoll : 1);
    const wantRoll = -clamp(turnRate / CAMERA.bankTurnRate, -1, 1) * maxRoll;
    this.roll = this.initialised ? lerp(this.roll, wantRoll, 1 - Math.exp(-CAMERA.bankRate * dt)) : wantRoll;

    // FOV by speed, plus kicks.
    this.kick *= Math.exp(-CAMERA.kickDecay * dt);
    const wantFov = lerp(CAMERA.fovRest, CAMERA.fovFast, smoothstep(0, 1, s)) + (this.reduceMotion ? 0 : this.kick);
    this.fov = this.initialised ? lerp(this.fov, wantFov, 1 - Math.exp(-CAMERA.fovRate * dt)) : wantFov;

    // Shake: trauma squared drives a smooth pseudo-noise offset and roll.
    this.trauma = Math.max(0, this.trauma - CAMERA.shakeDecay * dt);
    let shakeRoll = 0;
    if (this.shakeEnabled && this.trauma > 0) {
      const amount = this.trauma * this.trauma * (this.reduceMotion ? CAMERA.reducedShake : 1);
      const tc = this.clock;
      const nx = Math.sin(tc * 37.1) * 0.6 + Math.sin(tc * 23.7 + 1.3) * 0.4;
      const ny = Math.sin(tc * 31.3 + 2.1) * 0.6 + Math.sin(tc * 19.9 + 0.7) * 0.4;
      addScaled(p, p, left, nx * amount * CAMERA.shakeOffset);
      addScaled(p, p, up, ny * amount * CAMERA.shakeOffset);
      shakeRoll = Math.sin(tc * 29.3 + 0.4) * amount * CAMERA.shakeRoll;
    }

    // Up: the planet's up at the camera, rolled about the view direction.
    const u = this.pose.up;
    normalize(u, p, up);
    sub(this.a, t, p);
    if (normalize(this.a, this.a) > 1e-6) rotateAround(u, u, this.a, (this.roll + shakeRoll) * DEG);
    this.pose.fov = this.fov;
    this.initialised = true;

    if (this.diveFrom) this.blendDiveIn(dt);
    return this.pose;
  }

  /** Lean the framing toward a point (an anchor); returns 1 if it counted. */
  private frameToward(on: boolean, point: Vec3, share: number, out: Vec3): number {
    if (!on) return 0;
    sub(this.a, point, this.pos);
    addScaled(out, out, this.a, share);
    return 1;
  }

  private onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'lineReleased':
        if (e.perfect) this.kick = Math.max(this.kick, CAMERA.kickPerfect);
        break;
      case 'slingshotLaunched':
        this.kick = Math.max(this.kick, CAMERA.kickSlingshot);
        this.addTrauma(0.35);
        break;
      case 'landed':
        if (e.impact > 10) this.addTrauma(clamp((e.impact - 10) / 25, 0, 0.7));
        break;
      case 'stumble':
        this.addTrauma(0.55);
        break;
      default:
        break;
    }
  }

  private addTrauma(x: number): void {
    this.trauma = Math.min(1, this.trauma + x);
  }

  /**
   * The dive-in set piece (§8): from the orbit pose down to the chase pose. The position moves on a
   * great circle with its radius easing down late, so the path curves over the planet rather than
   * through it; target, up and FOV ease across.
   */
  private blendDiveIn(dt: number): void {
    const from = this.diveFrom!;
    this.diveTime += dt;
    const u = clamp(this.diveTime / this.diveDuration, 0, 1);
    const e = u * u * u * (u * (u * 6 - 15) + 10); // smootherstep
    const eRadius = e * e; // stay high, then drop
    const p = this.pose.position;
    const rFrom = Math.sqrt(dot(from.position, from.position));
    const rTo = Math.sqrt(dot(p, p));
    const dFrom = this.a;
    const dTo = this.b;
    normalize(dFrom, from.position);
    normalize(dTo, p);
    // Spherical interpolation of the direction.
    const cosW = clamp(dot(dFrom, dTo), -1, 1);
    const w = Math.acos(cosW);
    if (w > 1e-4) {
      const s0 = Math.sin((1 - e) * w) / Math.sin(w);
      const s1 = Math.sin(e * w) / Math.sin(w);
      set(this.c, dFrom.x * s0 + dTo.x * s1, dFrom.y * s0 + dTo.y * s1, dFrom.z * s0 + dTo.z * s1);
    } else copy(this.c, dTo);
    const r = lerp(rFrom, rTo, eRadius);
    set(p, this.c.x * r, this.c.y * r, this.c.z * r);
    lerpV(this.pose.target, from.target, this.pose.target, e);
    lerpV(this.pose.up, from.up, this.pose.up, e);
    normalize(this.pose.up, this.pose.up);
    this.pose.fov = lerp(from.fov, this.pose.fov, e);
    if (u >= 1) this.diveFrom = null;
  }
}
