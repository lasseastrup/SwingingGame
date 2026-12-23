/**
 * The camera rig (DESIGN §8): on a phone there is no camera input, so it has to be right on its own.
 * (A gamepad's right stick or a mouse may look round for a moment, `setLook`; it comes back by itself.)
 * Engine-free: it reads interpolated `PlayerSnapshot`s and the world's raycast, and writes a
 * `CameraPose` in planet-local metres that the app copies onto its `PerspectiveCamera`.
 *
 * It runs once per render frame (after the simulation's `update`), with that frame's duration.
 * Deterministic for a given sequence of frames (the shake is a sum of sines of the rig's own clock,
 * not random).
 *
 * A calm follow camera that frames the hero, not the anchors. Three critically damped springs carry
 * everything that turns or zooms the view: the chase direction (yaw), the look-down (pitch) and the
 * speed that sets distance, height, look-ahead and field of view. The hero's velocity jumps (a line
 * catching, a wall, a zip, a landing); through a second-order spring the view's angular velocity
 * stays continuous anyway, and the pendulum of a swing is too quick for the pitch spring to follow.
 * The rig turns rigidly about the hero, so the hero keeps its place on screen (a little below the
 * middle, lower at speed). Two more springs get it out of the way of walls, both seen coming by
 * rays a fraction of a second ahead: it climbs over the hero where there is no room behind, and
 * slides in toward the hero along the line of sight, which keeps the hero's place and the view's
 * direction. Trees and street furniture it passes through.
 */
import type { GameEvent, PlayerSnapshot, Settings } from '../contracts/game';
import type { RayHit, SphereContact, SurfaceKind, Vec3, WorldQuery } from '../contracts/world';
import { OBJECT_IDS, newRayHit, newSphereContact } from '../contracts/world';
import { GROUND_RADIUS } from '../world/chart';
import { DEG, addScaled, clamp, copy, cross, dot, lerp, lerpV, normalize, projectOnPlane, rotateAround, set, signedAngle, smoothstep, sub, v3 } from './vec';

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
  /** Behind the hero at rest and at top speed (m), with the view level. */
  distanceRest: 6.5,
  distanceFast: 9,
  /** Above the hero's centre of mass at rest and at top speed (m), with the view level. */
  heightRest: 1.5,
  heightFast: 2.5,
  /** "Top speed" for the camera's speed-dependent values (m/s). */
  topSpeed: 45,
  fovRest: 62,
  fovFast: 80,
  /** Look-ahead along the chase direction: seconds of travel at the smoothed speed, capped (m). */
  lookAheadTime: 0.3,
  lookAheadMax: 10,
  /** The look target sits this far above the centre of mass (m). */
  lookUp: 0.6,
  /** Speed spring (rad/s, critically damped): distance, height, look-ahead and FOV follow it. */
  speedRate: 2,
  /**
   * Chase direction: the horizontal velocity plus the hero's heading at this speed (m/s). Slow, at
   * the top of a swing or dropping straight down, the hero keeps facing where it was going.
   */
  headingWeight: 4,
  /** Yaw spring (rad/s, critically damped): how fast the chase direction follows the travel. */
  followRate: 4,
  /** Look down this much per m/s of falling (deg per m/s), up to `pitchDownMax`; up at most `pitchUpMax`. */
  pitchPerSpeed: 0.8,
  pitchDownMax: 35,
  pitchUpMax: 8,
  /**
   * Pitch spring (rad/s): well below a swing's pendulum (about 3 rad/s), so arcs barely pitch the
   * view; quicker in a dive (the simulation's `diving`: no line, nose down, falling fast).
   */
  pitchRate: 1.6,
  pitchRateDive: 3,
  /** Bank: up to this roll (deg) into a turn of `bankTurnRate` (rad/s) or more. */
  bankMax: 6,
  bankTurnRate: 1.6,
  bankRate: 3,
  /** FOV kicks (deg) on perfect releases and slingshots, decaying at `kickDecay` (1/s). */
  kickPerfect: 4,
  kickSlingshot: 7,
  kickDecay: 3,
  fovRate: 4,
  /**
   * Collision (never inside a wall). Rays from the hero's centre of mass, which the simulation keeps
   * out of every solid, toward the camera: where it is now, where the hero's climb or fall will
   * have taken it in `probeFall` s, and where the yaw is turning it in `probeTurn` s (at most
   * `probeTurnMax` rad), so a roof edge or a corner coming between is seen before it is there. The
   * camera eases in toward what they allow on a spring (`pullInRate`, rad/s) and back out more
   * slowly (`recoverRate`); only a wall already between makes it jump. Below `tooClose` of its
   * distance there is nothing but the hero's roof to be seen, and it does not stay (`escapeRate`).
   * The look-ahead rays alone never bring it closer than `minDistance` (m). It keeps
   * `collisionMargin` (m) off surfaces, or more high up, where the renderer's near plane grows.
   * Trees and street furniture are not walls: it passes through them.
   */
  collisionMargin: 0.35,
  minDistance: 1.5,
  probeFall: 0.4,
  probeTurn: 0.12,
  probeTurnMax: 0.25,
  pullInRate: 14,
  recoverRate: 2.5,
  escapeRate: 9,
  tooClose: 0.6,
  /**
   * Rise: where less than `riseRoom` of the distance is free behind the hero now or after its fall
   * (a facade it is dropping along, a roof edge it has dropped past), the camera climbs over it by
   * `riseStep`, twice or three times that (deg), to at most `pitchMax` (deg) of look-down, on a
   * spring of `riseRate` (rad/s), or `hopRate` when it is too close already, and stays up at least
   * `riseHold` (s).
   */
  riseRoom: 0.75,
  riseStep: 25,
  pitchMax: 70,
  riseRate: 10,
  hopRate: 16,
  riseHold: 0.4,
  /** Looking round (`setLook`) and the rig's size (`zoom`) are eased to at these rates (1/s). */
  lookRate: 7,
  zoomRate: 2.5,
  /** Shake: trauma per event, decay (1/s), and the largest offset (m) and roll (deg). */
  shakeDecay: 1.6,
  shakeOffset: 0.35,
  shakeRoll: 2.5,
  /** Reduce motion: what share of the roll and shake remain. */
  reducedRoll: 0.4,
  reducedShake: 0.5,
} as const;

/** One spring step's result: the offset from the target and its rate. */
interface SpringState {
  x: number;
  v: number;
}

/**
 * A critically damped spring toward 0 (`x'' = −ω²x − 2ωx'`), stepped exactly over `dt`, so it is
 * the same at any frame rate and never overshoots. Writes `out`.
 */
function damp(x: number, v: number, omega: number, dt: number, out: SpringState): SpringState {
  const e = Math.exp(-omega * dt);
  const k = (v + omega * x) * dt;
  out.x = (x + k) * e;
  out.v = (v - omega * k) * e;
  return out;
}

/**
 * The renderer's near plane (PlanetWorld.placeCamera): 0.1 m at street level, 0.2% of the altitude
 * higher up. Its corners lie this many times its distance from the eye, at the widest field of view
 * (80° plus a kick) on a phone held sideways (aspect 2.17).
 */
const NEAR_PER_ALTITUDE = 0.002;
const NEAR_CORNER = 2.5;

/** A wall right behind the hero brings the camera this close to its centre of mass (m), not into the wall. */
const CLOSEST = 0.3;

/** Trees, street lamps and countryside props: the camera passes through them rather than pop in. */
function isProp(objectId: number, surface: SurfaceKind): boolean {
  return objectId >= OBJECT_IDS.TREES || surface === 'tree' || surface === 'prop';
}

export class CameraRig {
  readonly pose: CameraPose = newCameraPose();
  shakeEnabled = true;
  reduceMotion = false;

  private readonly pos = v3();
  private readonly vel = v3();
  private readonly up = v3(0, 1, 0);
  /** The chase direction: a unit tangent at the hero, where the camera looks along. */
  private readonly fwd = v3(1, 0, 0);
  /** The chase direction with the player's look round it (`setLook`): what is drawn. */
  private readonly view = v3(1, 0, 0);
  private lookYaw = 0;
  private lookYawWant = 0;
  private lookPitch = 0;
  private lookPitchWant = 0;
  /**
   * The rig's size as a share of its own: further back for a tower of pizza, closer for a chat. Eased
   * to; 1 is the game's own.
   */
  zoom = 1;
  private zoomNow = 1;
  private yawVel = 0;
  /** Look-down (rad, positive down) and its rate. */
  private pitch = 0;
  private pitchVel = 0;
  /** Smoothed speed and its rate. */
  private speed = 0;
  private speedVel = 0;
  /** The share of the wanted distance the camera is at (collision pull-in), 0–1, and its rate. */
  private reach = 1;
  private reachVel = 0;
  /** How far the camera keeps off surfaces this frame (m). */
  private margin: number = CAMERA.collisionMargin;
  /** The extra look-down (rad) that lifts the camera over the hero where there is no room behind; its target and rate. */
  private rise = 0;
  private riseWant = 0;
  private riseVel = 0;
  /** When the rise was last chosen at its present height or higher (rig clock, s). */
  private riseHeld = 0;
  /** The probes' answers at the travel's own pitch this frame. */
  private baseDirect = 1;
  private baseFall = 1;
  /** Where the fall probes start: the hero after `probeFall` s of its climb or fall, if it moves enough to matter. */
  private readonly fallFrom = v3();
  private falling = false;
  private roll = 0;
  private kick = 0;
  private fov: number = CAMERA.fovRest;
  private trauma = 0;
  private clock = 0;
  private initialised = false;

  private diveFrom: CameraPose | null = null;
  private diveTime = 0;
  private diveDuration = 0;

  private readonly spring: SpringState = { x: 0, v: 0 };
  private readonly hit: RayHit = newRayHit();
  private readonly contacts: SphereContact[] = [newSphereContact(), newSphereContact(), newSphereContact(), newSphereContact()];
  private readonly offset = v3();
  private readonly look = v3();
  private readonly fp = v3();
  private readonly upP = v3();
  private readonly probeDir = v3();
  private readonly turned = v3();
  private readonly probeOff = v3();
  private readonly probeFrom = v3();
  private readonly a = v3();
  private readonly b = v3();
  private readonly c = v3();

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
    this.riseWant = 0;
    this.update(0, s, s, 1, []);
  }

  /** Look round the hero: this much to the left and down (rad) of the chase, eased to; (0, 0) goes back. */
  setLook(yaw: number, pitch: number): void {
    this.lookYawWant = yaw;
    this.lookPitchWant = pitch;
  }

  /** A knock from outside the simulation (a perfect high five): widens the view (deg) and shakes it (0..1). */
  punch(fov: number, trauma: number): void {
    this.kick = Math.max(this.kick, fov);
    this.addTrauma(trauma);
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
    const C = CAMERA;
    const first = !this.initialised;
    this.clock += dt;
    lerpV(this.pos, prev.position, cur.position, alpha);
    lerpV(this.vel, prev.velocity, cur.velocity, alpha);
    normalize(this.up, this.pos, this.up);
    const up = this.up;
    for (const e of events) this.onEvent(e);
    const sp = this.spring;

    // Speed: one spring for everything that zooms, so a boost or a landing eases in.
    const speedNow = Math.sqrt(dot(this.vel, this.vel));
    if (first) {
      this.speed = speedNow;
      this.speedVel = 0;
    } else {
      damp(this.speed - speedNow, this.speedVel, C.speedRate, dt, sp);
      this.speed = Math.max(0, speedNow + sp.x);
      this.speedVel = sp.v;
    }

    // Yaw: the chase direction follows the travel direction on a spring, in the tangent plane.
    // Weighting the heading in keeps it steady when little horizontal speed is left.
    const want = this.a;
    projectOnPlane(want, this.vel, up);
    projectOnPlane(this.b, cur.heading, up);
    addScaled(want, want, this.b, C.headingWeight);
    projectOnPlane(this.fwd, this.fwd, up);
    normalize(this.fwd, this.fwd, this.b);
    normalize(want, want, this.fwd);
    if (first) {
      copy(this.fwd, want);
      this.yawVel = 0;
    } else {
      damp(signedAngle(want, this.fwd, up), this.yawVel, C.followRate, dt, sp);
      rotateAround(this.fwd, want, up, sp.x);
      this.yawVel = sp.v;
    }
    // Looking round turns the drawn view only: the chase goes on underneath and is there on the way back.
    const easeLook = first ? 1 : 1 - Math.exp(-C.lookRate * dt);
    this.lookYaw += (this.lookYawWant - this.lookYaw) * easeLook;
    this.lookPitch += (this.lookPitchWant - this.lookPitch) * easeLook;
    if (this.lookYawWant === 0 && Math.abs(this.lookYaw) < 1e-3) this.lookYaw = 0;
    if (this.lookPitchWant === 0 && Math.abs(this.lookPitch) < 1e-3) this.lookPitch = 0;
    const fwd = this.view;
    if (this.lookYaw !== 0) rotateAround(fwd, this.fwd, up, this.lookYaw);
    else copy(fwd, this.fwd);

    // Pitch: look down into a fall, up a little on a climb, on a spring slower than any swing.
    const wantPitch = clamp(-dot(this.vel, up) * C.pitchPerSpeed, -C.pitchUpMax, C.pitchDownMax) * DEG;
    if (first) {
      this.pitch = wantPitch;
      this.pitchVel = 0;
    } else {
      damp(this.pitch - wantPitch, this.pitchVel, cur.mode === 'diving' ? C.pitchRateDive : C.pitchRate, dt, sp);
      this.pitch = wantPitch + sp.x;
      this.pitchVel = sp.v;
    }

    // The rig's size by the smoothed speed.
    const s = clamp(this.speed / C.topSpeed, 0, 1);
    this.zoomNow = first ? this.zoom : this.zoomNow + (this.zoom - this.zoomNow) * (1 - Math.exp(-C.zoomRate * dt));
    const back = lerp(C.distanceRest, C.distanceFast, s) * this.zoomNow;
    const height = lerp(C.heightRest, C.heightFast, s) * this.zoomNow;
    const ahead = Math.min(C.lookAheadMax, this.speed * C.lookAheadTime);
    const altitude = Math.sqrt(dot(this.pos, this.pos)) - GROUND_RADIUS + height;
    this.margin = Math.max(C.collisionMargin, NEAR_CORNER * clamp(altitude * NEAR_PER_ALTITUDE, 0.1, 2));

    // Where the hero's climb or fall will have taken it, not from under the street (a ray from
    // inside the ground's sphere meets it at once).
    const climb = dot(this.vel, up) * C.probeFall;
    this.falling = !first && Math.abs(climb) > 0.5;
    if (this.falling) {
      const from = addScaled(this.fallFrom, this.pos, up, climb);
      const r = Math.sqrt(dot(from, from));
      // The ground is the city's, or a much smaller world's (world/roundWorld.ts).
      const ground = Math.min(GROUND_RADIUS, Math.sqrt(dot(this.pos, this.pos)) - cur.altitude) + 1;
      if (r < ground) addScaled(from, from, from, ground / r - 1);
    }

    // Rise: with no room behind the hero (a facade it is falling along, a roof edge it has dropped
    // past), the camera climbs over the hero and looks down rather than diving in at its back. It is
    // decided at the travel's own pitch, not the risen one, so it settles instead of hunting; once
    // risen, it comes down only when the travel's pitch is entirely clear again.
    const base = this.pitch + this.lookPitch;
    const room = this.room(base, back, height, true);
    let riseWant = 0;
    if (room < (this.riseWant > 0 ? 1 : C.riseRoom)) {
      for (let i = 1; i <= 3; i++) {
        const extra = Math.min(i * C.riseStep, C.pitchMax - base / DEG) * DEG;
        if (extra <= 0) break;
        if (this.room(base + extra, back, height, false) >= C.riseRoom) {
          riseWant = extra;
          break;
        }
      }
    }
    // A rise is held a moment before it is given up, so a line of sight grazing an edge does not
    // make the camera bob.
    if (riseWant >= this.riseWant) this.riseHeld = this.clock;
    else if (this.clock - this.riseHeld < C.riseHold) riseWant = this.riseWant;
    this.riseWant = riseWant;
    if (first) {
      this.rise = riseWant;
      this.riseVel = 0;
    } else {
      damp(this.rise - riseWant, this.riseVel, riseWant > this.rise && this.reach < C.tooClose ? C.hopRate : C.riseRate, dt, sp);
      this.rise = Math.max(0, riseWant + sp.x);
      this.riseVel = sp.v;
      if (riseWant === 0 && this.rise < 0.2 * DEG && Math.abs(this.riseVel) < 0.01) this.rise = this.riseVel = 0;
    }

    // The rig's frame at that pitch: the camera's offset from the hero and the look target's.
    const off = this.offset;
    let direct = this.baseDirect;
    let wanted = Math.min(direct, this.baseFall);
    if (this.rise !== 0) {
      this.frame(base + this.rise, back, height, off);
      direct = this.allowed(this.pos, off, CLOSEST);
      wanted = Math.min(direct, this.falling ? this.allowed(this.fallFrom, off, C.minDistance) : direct);
    } else this.frame(base, back, height, off);
    // Where the yaw is turning the camera: a corner coming round between is eased in for.
    const turn = clamp(this.yawVel * C.probeTurn, -C.probeTurnMax, C.probeTurnMax);
    if (!first && Math.abs(turn) > 0.05) wanted = Math.min(wanted, this.allowed(this.pos, rotateAround(this.turned, off, up, turn), C.minDistance));
    const fp = this.fp;
    const upP = this.upP;
    const look = this.look;
    set(look, fp.x * ahead + upP.x * C.lookUp, fp.y * ahead + upP.y * C.lookUp, fp.z * ahead + upP.z * C.lookUp);

    // Never behind a wall: the share of the offset the camera may use, eased in quickly and out
    // slowly toward what the probes allow, and never more than the direct line allows now.
    if (first) {
      this.reach = wanted;
      this.reachVel = 0;
    } else {
      // In fast, out slowly; while still moving in, the fast spring also does the braking, so the
      // camera does not sail on past where it needs to be.
      const rate =
        wanted < this.reach || this.reachVel < 0 ? C.pullInRate : lerp(C.escapeRate, C.recoverRate, smoothstep(C.tooClose / 2, C.tooClose, this.reach));
      damp(this.reach - wanted, this.reachVel, rate, dt, sp);
      this.reach = wanted + sp.x;
      this.reachVel = sp.v;
    }
    if (this.reach > direct) {
      this.reach = direct;
      this.reachVel = Math.min(0, this.reachVel);
    }
    const k = this.reach;
    const p = this.pose.position;
    const t = this.pose.target;
    addScaled(p, this.pos, off, k);
    addScaled(t, this.pos, look, k);

    // Bank into turns: roll by the yaw spring's own rate, which is smooth.
    const maxRoll = C.bankMax * (this.reduceMotion ? C.reducedRoll : 1);
    const wantRoll = -clamp(this.yawVel / C.bankTurnRate, -1, 1) * maxRoll;
    this.roll = first ? wantRoll : lerp(this.roll, wantRoll, 1 - Math.exp(-C.bankRate * dt));

    // FOV by the smoothed speed, plus kicks.
    this.kick *= Math.exp(-C.kickDecay * dt);
    const wantFov = lerp(C.fovRest, C.fovFast, smoothstep(0, 1, s)) + (this.reduceMotion ? 0 : this.kick);
    this.fov = first ? wantFov : lerp(this.fov, wantFov, 1 - Math.exp(-C.fovRate * dt));

    // Shake: trauma squared drives a smooth pseudo-noise offset and roll.
    this.trauma = Math.max(0, this.trauma - C.shakeDecay * dt);
    let shakeRoll = 0;
    if (this.shakeEnabled && this.trauma > 0) {
      const amount = this.trauma * this.trauma * (this.reduceMotion ? C.reducedShake : 1);
      const tc = this.clock;
      const nx = Math.sin(tc * 37.1) * 0.6 + Math.sin(tc * 23.7 + 1.3) * 0.4;
      const ny = Math.sin(tc * 31.3 + 2.1) * 0.6 + Math.sin(tc * 19.9 + 0.7) * 0.4;
      cross(this.b, up, fwd); // left
      addScaled(p, p, this.b, nx * amount * C.shakeOffset);
      addScaled(p, p, up, ny * amount * C.shakeOffset);
      shakeRoll = Math.sin(tc * 29.3 + 0.4) * amount * C.shakeRoll;
    }

    // Off surfaces the probes graze: push the camera (and its target, so the view does not turn)
    // out of anything within the margin, so the near plane never cuts into a wall.
    this.pushOut(p, t);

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

  /** The rig's frame pitched down by `pitch` (rad) about the hero (`fp`, `upP`), and the camera's offset. */
  private frame(pitch: number, back: number, height: number, out: Vec3): Vec3 {
    const fwd = this.view;
    const up = this.up;
    const cp = Math.cos(pitch);
    const sn = Math.sin(pitch);
    const fp = set(this.fp, fwd.x * cp - up.x * sn, fwd.y * cp - up.y * sn, fwd.z * cp - up.z * sn);
    const upP = set(this.upP, up.x * cp + fwd.x * sn, up.y * cp + fwd.y * sn, up.z * cp + fwd.z * sn);
    return set(out, -fp.x * back + upP.x * height, -fp.y * back + upP.y * height, -fp.z * back + upP.z * height);
  }

  /**
   * The share of the offset at `pitch` that the camera may use, now and after the hero's climb or
   * fall: the least the direct and fall probes allow. At the travel's own pitch (`base`) the two
   * answers are kept (`baseDirect`, `baseFall`) for when the camera is not risen.
   */
  private room(pitch: number, back: number, height: number, base: boolean): number {
    const off = this.frame(pitch, back, height, this.probeOff);
    const direct = this.allowed(this.pos, off, CLOSEST);
    const fall = this.falling ? this.allowed(this.fallFrom, off, CAMERA.minDistance) : direct;
    if (base) {
      this.baseDirect = direct;
      this.baseFall = fall;
    }
    return Math.min(direct, fall);
  }

  /**
   * The share of `probe` (from `origin`: the hero's centre of mass, which the simulation keeps out
   * of every solid, or where it will be) the camera may use, staying `margin` short of the first
   * wall along it but no closer to the hero than `nearest` (m).
   */
  private allowed(origin: Vec3, probe: Vec3, nearest: number): number {
    const dir = this.probeDir;
    const full = normalize(dir, probe);
    if (full < 1e-6) return 1;
    const free = this.freeDistance(origin, dir, full + this.margin);
    if (free >= full + this.margin) return 1;
    return clamp((free - this.margin) / full, Math.min(1, nearest / full), 1);
  }

  /** How far a ray goes before it meets a wall, roof or the ground (props are passed through). */
  private freeDistance(origin: Vec3, dir: Vec3, length: number): number {
    const from = this.probeFrom;
    copy(from, origin);
    let travelled = 0;
    for (let i = 0; i < 4; i++) {
      if (!this.world.raycast(from, dir, length - travelled, this.hit)) return length;
      if (!isProp(this.hit.objectId, this.hit.surface)) return travelled + this.hit.distance;
      // Through the prop: on from just beyond the face it was met at.
      const step = this.hit.distance + 0.05;
      travelled += step;
      addScaled(from, from, dir, step);
      if (travelled >= length) return length;
    }
    return travelled;
  }

  /** Push `p` (and `t` with it) out of walls within the collision margin. */
  private pushOut(p: Vec3, t: Vec3): void {
    const n = this.world.collideSphere(p, this.margin, this.contacts);
    const d = set(this.c, 0, 0, 0);
    for (let i = 0; i < n; i++) {
      const c = this.contacts[i];
      if (isProp(c.objectId, c.surface)) continue;
      // Contacts are per triangle: a wall's two triangles report the same overlap, so only what is
      // left of each after the pushes so far is applied.
      const left = c.depth - dot(d, c.normal);
      if (left > 0) addScaled(d, d, c.normal, left);
    }
    if (d.x === 0 && d.y === 0 && d.z === 0) return;
    addScaled(p, p, d, 1);
    addScaled(t, t, d, 1);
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
      case 'trickBail':
        this.addTrauma(0.55);
        break;
      case 'boost':
        this.kick = Math.max(this.kick, 2 * e.level);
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
