/**
 * The car as the story handles it: put somewhere, held still, driven, made to feel things. While the
 * story holds the reins the player's hands are off: the simulation gets a stick and two buttons that
 * the story moves, so the car drives through a scene by the same physics as ever.
 */
import { Vector3 } from 'three';
import type { CameraPose } from '../app/runtime';
import type { InputFrame, PlayerSnapshot } from '../contracts/game';
import { newInputFrame } from '../contracts/game';
import type { FaceMood, HeroGesture } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { addScaled, clamp, copy, cross, dist, dot, len, lerpV, normalize, projectOnPlane, sub, v3 } from '../sim/vec';
import type { At } from './camera';
import type { Flow } from './flow';
import type { StoryHost } from './host';
import type { Spot } from './places';

const get = (a: At): Vec3 => (typeof a === 'function' ? a() : a);

export class Hero {
  /** Where the car is drawn this frame, which way it faces, and which way is up there. */
  readonly at = v3();
  readonly ahead = v3(1, 0, 0);
  readonly up = v3(0, 1, 0);
  /** How many hold the reins: the car is the player's when nobody does. */
  private holders = 0;
  private readonly frame: InputFrame = newInputFrame();
  private readonly stick = { x: 0, y: 0 };
  private hand = false;
  private slap = false;
  private limit = Infinity;
  private readonly pose: CameraPose = { position: new Vector3(), target: new Vector3(), up: new Vector3(0, 1, 0), fov: 60, shift: 0 };
  private readonly f = v3();
  private readonly r = v3();
  private readonly d = v3();

  constructor(
    private readonly host: StoryHost,
    /** Scenes that are being skipped do not wait for the car: it is simply there. */
    private readonly fast: () => boolean,
  ) {}

  get now(): PlayerSnapshot {
    return this.host.sim.current;
  }
  get speed(): number {
    return this.now.speed;
  }
  /** On its wheels. */
  get grounded(): boolean {
    return this.now.supported;
  }
  get swinging(): boolean {
    return this.now.left.active || this.now.right.active;
  }

  /** Once a frame, after the simulation's steps. */
  update(): void {
    const { prev, current, alpha } = this.host.sim;
    lerpV(this.at, prev.position, current.position, alpha);
    copy(this.up, current.up);
    projectOnPlane(this.f, current.heading, current.up);
    if (normalize(this.f, this.f) > 0) copy(this.ahead, this.f);
  }

  // -------------------------------------------------------------------------------------------
  // The reins

  get held(): boolean {
    return this.holders > 0;
  }

  /** Take the car out of the player's hands; call what comes back to give it back. */
  hold(): () => void {
    this.holders++;
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      this.holders--;
      if (this.holders === 0) this.idle();
    };
  }

  private idle(): void {
    this.stick.x = this.stick.y = 0;
    this.hand = this.slap = false;
    this.host.sim.setSpeedLimit(this.limit);
  }

  /** What the simulation is told this frame: the player's input, or the story's. */
  steer(input: InputFrame, now: number): InputFrame {
    const f = this.frame;
    f.events.length = f.actions.length = f.slaps.length = 0;
    if (this.holders === 0) {
      // The next hold starts from what the simulation was last told.
      f.action.down = input.action.down;
      f.slap.down = input.slap.down;
      return input;
    }
    f.pause = input.pause;
    f.left.down = f.right.down = false;
    f.stick.x = this.stick.x;
    f.stick.y = this.stick.y;
    if (f.action.down !== this.hand) {
      f.action.down = this.hand;
      f.action.since = now;
      f.actions.push({ kind: this.hand ? 'press' : 'release', time: now });
    }
    if (f.slap.down !== this.slap) {
      f.slap.down = this.slap;
      f.slap.since = now;
      f.slaps.push({ kind: this.slap ? 'press' : 'release', time: now });
    }
    return f;
  }

  /** The two buttons, while held. */
  press(hand: boolean, slap: boolean): void {
    this.hand = hand;
    this.slap = slap;
  }

  /** The fastest the car may go for now (m/s), whoever drives. */
  speedLimit(metresPerSecond: number): void {
    this.limit = metresPerSecond;
    this.host.sim.setSpeedLimit(metresPerSecond);
  }

  /** Lean the stick towards a point; `amount` 0…1. */
  private head(to: Vec3, amount: number): void {
    const s = this.now;
    // The stick turns with the simulation's own camera, whatever the scene is showing.
    this.host.sim.cameraPose(this.pose);
    projectOnPlane(this.f, sub(this.f, this.pose.target, this.pose.position), s.up);
    if (normalize(this.f, this.f) === 0) copy(this.f, s.heading);
    cross(this.r, this.f, s.up);
    projectOnPlane(this.d, sub(this.d, to, s.position), s.up);
    if (normalize(this.d, this.d) === 0) amount = 0;
    this.stick.x = dot(this.d, this.r) * amount;
    this.stick.y = dot(this.d, this.f) * amount;
  }

  /** Metres to a point, along the ground. */
  distance(to: Vec3): number {
    const s = this.now;
    return len(projectOnPlane(this.d, sub(this.d, to, s.position), s.up));
  }

  // -------------------------------------------------------------------------------------------
  // Going places

  /** Be there, at rest, `lift` metres above it. The camera cuts too. */
  place(s: Spot, lift = 0): void {
    this.host.sim.teleport(this.host.places.stand(s, lift), s.ahead);
    this.host.play.placed();
    this.update();
  }

  /** Drive there and stop. Needs the reins. */
  *drive(to: At, o: { speed?: number; within?: number; timeout?: number; stop?: boolean; clock: () => number }): Flow {
    if (this.fast()) {
      const p = get(to);
      const u = v3();
      const r = normalize(u, p);
      const ahead = projectOnPlane(v3(), sub(v3(), p, this.now.position), u);
      if (normalize(ahead, ahead) === 0) copy(ahead, this.now.heading);
      this.host.sim.teleport(addScaled(v3(), v3(), u, r + 1.02), ahead);
      this.host.play.placed();
      this.update();
      return;
    }
    const speed = o.speed ?? 9;
    const within = o.within ?? 1.5;
    let left = o.timeout ?? 12;
    const end = o.clock() + left;
    while (this.distance(get(to)) > within && left > 0) {
      const d = this.distance(get(to));
      // Ease off in time to stop: the car's brakes are good, its manners better.
      const want = o.stop === false ? speed : Math.min(speed, Math.max(1.6, (d - within) * 1.4));
      this.host.sim.setSpeedLimit(want);
      this.head(get(to), 1);
      yield;
      left = end - o.clock();
    }
    this.stick.x = this.stick.y = 0;
    this.host.sim.setSpeedLimit(this.limit);
    if (o.stop !== false) while (this.speed > 0.6 && o.clock() < end + 2) yield;
  }

  /** Turn on the spot to face a point (as far as a car can: it takes a small run at it). */
  face(to: Vec3): void {
    const s = this.now;
    projectOnPlane(this.d, sub(this.d, to, s.position), s.up);
    if (normalize(this.d, this.d) === 0) return;
    this.host.sim.teleport({ ...s.position }, { ...this.d });
    this.update();
  }

  // -------------------------------------------------------------------------------------------
  // Being somebody

  gesture(g: HeroGesture | null, seconds?: number): void {
    this.host.play.acts.gesture(g, seconds);
  }
  /** A flash of feeling, or with no time given the mood from now on. */
  feel(mood: FaceMood, seconds?: number): void {
    if (seconds === undefined) this.host.play.acts.mood = mood;
    else this.host.play.acts.feel(mood, seconds);
  }
  look(at: Vec3 | null): void {
    this.host.play.acts.look(at);
  }

  /** How near a point is, straight there (m). */
  to(p: Vec3): number {
    return dist(this.now.position, p);
  }

  /** 0…1: how fast, against a comfortable cruise. */
  get pace(): number {
    return clamp(this.speed / 24, 0, 1);
  }
}
