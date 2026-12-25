/**
 * The movement simulation and its camera rig (workstream D) behind the shell's `SimRuntime`.
 *
 * **Game time.** The simulation runs on a game clock that advances by each played frame's `dt`,
 * not on the wall clock: pauses cost nothing, and a frame the shell clamps (a hitch, a slow
 * software renderer) slows the game down rather than skipping it. Input events carry wall-clock
 * stamps (when the finger touched or left the glass, DESIGN §2.2); each is placed in this frame's
 * slice of game time by how long before the frame it happened, kept in order, so a release is
 * still judged at the moment it happened whenever frames run at their natural pace.
 *
 * **Held hands follow the fingers.** The simulation learns of a release only from its event, and
 * the shell drops the input of paused frames (presses made while paused are not moves), including
 * the releases of a thumb lifted during the pause or of the hands the input layer lets go when the
 * app goes to the background. So each frame, a hand the simulation still holds whose finger was up
 * when the frame began is let go first: otherwise its line stays on after a resume, and the next
 * press on that side is ignored. The two round buttons are treated the same way. And the other way round:
 * a thumb that never left HAND while a scene had the car, or while the car was put back on the road, need
 * not come up and down again. With the stick pushed as well it means what it holds.
 *
 * **The stick turns with the camera** (DESIGN §2.4): up on the stick is where the camera looks,
 * along the ground at the hero, right is its right. The simulation gets that direction each frame.
 * On the road it is more of a steering wheel (`RoadSteer`, DESIGN §3.10).
 */
import * as THREE from 'three';
import type { ActionEvent, ControlScheme, GameEvent, Hand, HandState, InputEvent, InputFrame, PlayerSnapshot, Settings, StickState } from '../contracts/game';
import { newInputFrame } from '../contracts/game';
import type { Vec3, WorldQuery } from '../contracts/world';
import type { BodyTouch } from '../sim/index';
import { CameraRig, RoadSteer, Simulation } from '../sim/index';
import type { CameraPose, SimRuntime } from './runtime';

const NO_EVENTS: readonly GameEvent[] = [];
const HANDS: readonly Hand[] = ['left', 'right'];
/** A thumb within 40° of where it was has not moved (cosine). */
const STEADY = 0.77;
/** HAND held since before the player had the car counts after this long with the stick pushed (s): whoever skipped a scene that way lets go sooner. */
const STILL_HELD = 0.5;

export class SimAdapter implements SimRuntime {
  readonly sim: Simulation;
  readonly rig: CameraRig;
  private readonly road: RoadSteer;
  private clockMs = 0;
  private lastEventMs = 0;
  private lastSlapMs = 0;
  /** For how long HAND has been held with the stick pushed, and the simulation knows nothing of it (s). */
  private unheard = 0;
  private readonly mapped: InputFrame = newInputFrame();
  private readonly pool: InputEvent[] = [];
  private readonly actionPool: ActionEvent[] = [];
  private readonly slapPool: ActionEvent[] = [];
  private controls: ControlScheme = 'hands';
  // Scratch for the stick's direction: the camera's forward and right along the ground, and the result.
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly steer = new THREE.Vector3();
  /** Where the thumb points, before the road makes anything of it. */
  private readonly points = new THREE.Vector3();
  /** An arm hauls the car up a house: where the thumb was on the glass when it took hold, and what that meant. */
  private hauled = false;
  private readonly thumb = new THREE.Vector2();
  private readonly meant = new THREE.Vector3();

  constructor(
    query: WorldQuery,
    readonly spawn: { position: Vec3; heading: Vec3 },
    settings: Settings,
  ) {
    this.sim = new Simulation(query, { assist: settings.assist, spawn });
    this.rig = new CameraRig(query);
    this.road = new RoadSteer(query);
    this.rig.applySettings(settings);
    this.rig.reset(this.sim.snapshot);
  }

  get prev(): PlayerSnapshot {
    return this.sim.previous;
  }

  get current(): PlayerSnapshot {
    return this.sim.snapshot;
  }

  get alpha(): number {
    return this.sim.alpha;
  }

  get events(): readonly GameEvent[] {
    return this.sim.events;
  }

  get time(): number {
    return this.sim.time;
  }

  advance(input: InputFrame, dt: number, nowMs: number): void {
    const start = this.clockMs;
    this.clockMs += dt * 1000;
    const m = this.mapped;
    m.left.down = input.left.down;
    m.right.down = input.right.down;
    m.pause = input.pause;
    m.events.length = 0;
    m.actions.length = 0;
    m.slaps.length = 0;
    // The two round buttons and the hands are separate fingers: each keeps its own order.
    if (this.sim.player.slapHeld && !downBeforeFrame(input.slaps, input.slap)) this.lastSlapMs = this.queueButton(m.slaps, this.slapPool, 'release', Math.max(start, this.lastSlapMs));
    for (let i = 0; i < input.slaps.length; i++) {
      const e = input.slaps[i];
      const t = this.clockMs - Math.max(0, nowMs - e.time);
      this.lastSlapMs = this.queueButton(m.slaps, this.slapPool, e.kind, Math.min(this.clockMs, Math.max(t, start, this.lastSlapMs)));
    }
    if (this.controls === 'stick') {
      if (this.sim.player.actionDown() && !downBeforeFrame(input.actions, input.action)) this.lastEventMs = this.queueButton(m.actions, this.actionPool, 'release', Math.max(start, this.lastEventMs));
      for (let i = 0; i < input.actions.length; i++) {
        const e = input.actions[i];
        const t = this.clockMs - Math.max(0, nowMs - e.time);
        this.lastEventMs = this.queueButton(m.actions, this.actionPool, e.kind, Math.min(this.clockMs, Math.max(t, start, this.lastEventMs)));
      }
      const { stick, action } = input;
      const holds = action.down && input.actions.length === 0 && !this.sim.player.actionDown() && stick.x * stick.x + stick.y * stick.y > 0.09;
      this.unheard = holds ? this.unheard + dt : 0;
      if (this.unheard > STILL_HELD) this.lastEventMs = this.queueButton(m.actions, this.actionPool, 'press', Math.max(start, this.lastEventMs));
      this.steerFrom(stick, dt);
    } else {
      for (let h = 0; h < HANDS.length; h++) {
        const hand = HANDS[h];
        if (this.sim.player.handDown(hand) && !downBefore(hand, input)) this.queueHand(hand, 'release', Math.max(start, this.lastEventMs));
      }
      for (let i = 0; i < input.events.length; i++) {
        const e = input.events[i];
        const t = this.clockMs - Math.max(0, nowMs - e.time);
        this.queueHand(e.hand, e.kind, Math.min(this.clockMs, Math.max(t, start, this.lastEventMs)));
      }
    }
    this.sim.update(m, this.clockMs);
    this.rig.update(dt, this.sim.previous, this.sim.snapshot, this.sim.alpha, this.sim.events);
  }

  /** Queue one press or release for this frame, at game-clock time `t` (ms). */
  private queueHand(hand: Hand, kind: InputEvent['kind'], t: number): void {
    const m = this.mapped;
    const i = m.events.length;
    const out = this.pool[i] ?? (this.pool[i] = { hand: 'left', kind: 'press', time: 0 });
    out.hand = hand;
    out.kind = kind;
    out.time = t;
    this.lastEventMs = t;
    m.events.push(out);
  }

  /** Queue one press or release of a round button, at game-clock time `t` (ms), which it returns. */
  private queueButton(list: ActionEvent[], pool: ActionEvent[], kind: ActionEvent['kind'], t: number): number {
    const out = pool[list.length] ?? (pool[list.length] = { kind: 'press', time: 0 });
    out.kind = kind;
    out.time = t;
    list.push(out);
    return t;
  }

  /**
   * The stick (x right, y up the screen) as a direction for the simulation: the camera's forward
   * along the ground at the hero for up, its right for right; or what the road makes of it.
   */
  private steerFrom(stick: StickState, dt: number): void {
    const { x, y } = stick;
    const amount = Math.min(1, Math.hypot(x, y));
    if (amount <= 0) {
      this.road.rest();
      this.sim.setStick(null, 0);
      return;
    }
    const pose = this.rig.pose;
    const up = this.up.set(this.sim.snapshot.up.x, this.sim.snapshot.up.y, this.sim.snapshot.up.z);
    const fwd = this.fwd.set(pose.target.x - pose.position.x, pose.target.y - pose.position.y, pose.target.z - pose.position.z);
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-8) fwd.set(this.sim.snapshot.heading.x, this.sim.snapshot.heading.y, this.sim.snapshot.heading.z);
    fwd.normalize();
    // Right = forward × up (left would be up × forward, as the simulation has it).
    const right = this.right.crossVectors(fwd, up).normalize();
    const points = this.points.copy(right).multiplyScalar(x).addScaledVector(fwd, y).normalize();
    this.keepMeaning(x, y, points);
    const steer = this.steer;
    if (!this.road.steer(stick, fwd, this.sim.snapshot, dt, steer)) steer.copy(points);
    this.sim.setStick(steer, amount * this.road.pace, points);
  }

  /**
   * While an arm hauls the car up a house the view turns to that house by itself. The thumb has not moved, so it
   * goes on meaning what it did: else a thumb at a house behind the camera would come to pull away from it.
   */
  private keepMeaning(x: number, y: number, points: THREE.Vector3): void {
    if (!this.sim.snapshot.haul.on) {
      this.hauled = false;
      return;
    }
    if (!this.hauled) {
      this.hauled = true;
      this.thumb.set(x, y).normalize();
      this.meant.copy(points);
    } else if (this.thumb.x * x + this.thumb.y * y > STEADY * Math.hypot(x, y)) points.copy(this.meant);
  }

  /** Two hands, or the stick and the action button (the shell picks: Free Swing's setting, or hands). */
  setControls(c: ControlScheme): void {
    this.controls = c;
    this.sim.setControls(c);
  }

  setGravity(scale: number): void {
    this.sim.player.gravityScale = scale;
  }

  setThrough(ring: { center: Vec3; normal: Vec3; radius: number } | null): void {
    this.sim.setThrough(ring);
  }

  setGoals(at: readonly Vec3[], count: number, offers: boolean): void {
    this.sim.setGoals(at, count, offers);
  }

  setArms(left: boolean, right: boolean): void {
    this.sim.player.setArms(left, right);
  }

  setTricks(on: boolean): void {
    this.sim.player.tricksOn = on;
  }

  setSpeedLimit(metresPerSecond: number): void {
    this.sim.player.speedLimit = metresPerSecond;
  }

  push(dv: Vec3): void {
    this.sim.player.push(dv);
  }

  tow(hand: Hand, bodyId: number, point: Vec3): boolean {
    return this.sim.player.tow(hand, bodyId, point);
  }

  addFlow(amount: number): void {
    this.sim.player.addFlow(amount);
  }

  get slapHeld(): boolean {
    return this.sim.player.slapHeld;
  }

  get slaps(): number {
    return this.sim.player.slaps;
  }

  get towed(): boolean {
    return this.sim.player.towed;
  }

  get touches(): readonly BodyTouch[] {
    return this.sim.player.touches;
  }

  get touchCount(): number {
    return this.sim.player.touchCount;
  }

  look(yaw: number, pitch: number): void {
    this.rig.setLook(yaw, pitch);
  }

  zoom(share: number): void {
    this.rig.zoom = share;
  }

  punch(fov: number, trauma: number): void {
    this.rig.punch(fov, trauma);
  }

  idle(dt: number): void {
    this.rig.update(dt, this.sim.previous, this.sim.snapshot, this.sim.alpha, NO_EVENTS);
  }

  putDown(): void {
    this.sim.putDown();
  }

  cameraPose(out: CameraPose): CameraPose {
    const p = this.rig.pose;
    out.position.set(p.position.x, p.position.y, p.position.z);
    out.target.set(p.target.x, p.target.y, p.target.z);
    out.up.set(p.up.x, p.up.y, p.up.z);
    out.fov = p.fov;
    out.shift = 0;
    return out;
  }

  reset(): void {
    this.teleport(this.spawn.position, this.spawn.heading);
  }

  teleport(position: Vec3, heading: Vec3): void {
    this.sim.spawn(position, heading);
    this.rig.reset(this.sim.snapshot);
  }

  applySettings(s: Settings): void {
    this.sim.applySettings(s);
    this.rig.applySettings(s);
  }
}

/** Whether a round button was held when this frame began: its first event says, else its state now. */
function downBeforeFrame(events: readonly ActionEvent[], now: HandState): boolean {
  return events.length > 0 ? events[0].kind === 'release' : now.down;
}

/** Whether `hand`'s finger was down when this frame began: its first event says, else its state now. */
function downBefore(hand: Hand, input: InputFrame): boolean {
  for (let i = 0; i < input.events.length; i++) if (input.events[i].hand === hand) return input.events[i].kind === 'release';
  return input[hand].down;
}

/** A fresh pose (planet-local metres). */
export function newPose(): CameraPose {
  return { position: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: 60, shift: 0 };
}
