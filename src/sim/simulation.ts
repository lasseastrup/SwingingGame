/**
 * The simulation the app drives (DESIGN §15.5): a fixed 120 Hz step with an accumulator, input
 * events applied in the step their timestamps fall in (DESIGN §2.2), the aim assist at about
 * 30 Hz per hand, and the previous and current `PlayerSnapshot` for render interpolation.
 *
 * Determinism: nothing here reads a clock or `Math.random`. A run is a function of the world, the
 * spawn, the tuning and the input stream (each event's simulation time). A recording of
 * `(hand, kind, time)` replays exactly, whatever the frame timing was (a ghost is just its input).
 */
import type { ActionEvent, AssistLevel, ControlScheme, GameEvent, Hand, InputEvent, InputFrame, PlayerSnapshot, Settings, TargetSnapshot } from '../contracts/game';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../contracts/game';
import type { Vec3, WorldQuery } from '../contracts/world';
import { AimAssist, type AimState } from './aim';
import { Player, type TargetSource } from './player';
import { StickAim } from './reach';
import { TUNING_PROFILES, type Tuning, tuningFor } from './tuning';
import { copy } from './vec';

export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;
/** Steps between aim updates for one hand: 120 Hz / 4 = 30 Hz, the two hands interleaved. */
export const AIM_EVERY = 4;
/**
 * The most simulated time one `update` may run (s). After a hitch or a hidden tab, the clock jumps
 * ahead instead of replaying seconds of input in one frame.
 */
const MAX_CATCH_UP = 0.25;
/** A line this fresh (s) makes the other hand's aim look for a matching anchor (double swing). */
const PAIR_WINDOW = 0.3;

interface QueuedInput {
  /** A hand, or one of the round buttons: the stick scheme's HAND, and SLAP. */
  hand: Hand | 'action' | 'slap';
  kind: 'press' | 'release';
  /** Simulation time (s). */
  t: number;
}

export interface SimulationOptions {
  assist?: AssistLevel;
  /** Where to start (centre of mass) and which way to face. Without it: call `spawn`. */
  spawn?: { position: Vec3; heading: Vec3 };
}

/**
 * Simulation state besides the `PlayerSnapshot`. The snapshot now carries altitude, perfect streak
 * and support too, and the gait as a two-step cycle; these are the raw values, plus the dive time.
 */
export interface SimExtras {
  /** Height of the centre of mass above the city ground or sea (m). */
  altitude: number;
  /** Gait phase: one unit per footstep, for the character's legs. */
  gaitPhase: number;
  /** Perfect releases in a row. */
  perfectStreak: number;
  /** Seconds into the current dive. */
  diveTime: number;
  /** Feet on a street, roof or the sea. */
  supported: boolean;
  /** SLAP is held; how many of its presses so far were slaps (the rest were tricks). */
  slapHeld: boolean;
  slaps: number;
  /** A vehicle is pulling the hero along. */
  towed: boolean;
}

export class Simulation {
  readonly player: Player;
  /** Two hands' aim, and the stick's. */
  readonly aim: AimAssist;
  readonly reach: StickAim;
  /** The state after the latest step. */
  readonly snapshot: PlayerSnapshot = newPlayerSnapshot();
  /** The state one step earlier: render between the two with `alpha`. */
  readonly previous: PlayerSnapshot = newPlayerSnapshot();
  /** Events from the steps run by the latest `update` (cleared by `update`, appended by `step`). */
  readonly events: GameEvent[] = [];
  /** Where the render frame lies between `previous` and `snapshot`, in [0, 1). */
  alpha = 0;
  tuning: Tuning;
  assist: AssistLevel;
  /** Two hands, or the stick and the action button (DESIGN §2.4): `setControls`. */
  controls: ControlScheme = 'hands';
  readonly extras: SimExtras = { altitude: 0, gaitPhase: 0, perfectStreak: 0, diveTime: 0, supported: false, slapHeld: false, slaps: 0, towed: false };

  private readonly targetLeft: TargetSnapshot = newPlayerSnapshot().targetLeft;
  private readonly targetRight: TargetSnapshot = newPlayerSnapshot().targetRight;
  private readonly aimState: AimState;
  private queue: QueuedInput[] = [];
  private spare: QueuedInput[] = [];
  private stepIndex = 0;
  /** A spawn happened since the last step: the next step reports it ('respawned'). */
  private respawned = false;
  /** Input-clock milliseconds at simulation time 0. Bots use 0; the first `update` resyncs it. */
  private originMs = 0;
  private synced = false;
  private readonly sink = (e: GameEvent): void => {
    this.events.push(e);
  };

  constructor(
    readonly world: WorldQuery,
    options: SimulationOptions = {},
  ) {
    this.assist = options.assist ?? 'standard';
    this.tuning = tuningFor(this.assist);
    const source: TargetSource = {
      target: (hand) => (hand === 'left' ? this.targetLeft : this.targetRight),
      refresh: (hand, anything) => this.updateAim(hand, anything),
    };
    this.player = new Player(world, this.tuning, source, this.sink);
    this.aim = new AimAssist(world, this.tuning);
    this.reach = new StickAim(world, this.tuning);
    const p = this.player;
    this.aimState = { position: p.p, velocity: p.v, up: p.up, heading: p.heading, altitude: 0, pairWith: null, through: p.through };
    if (options.spawn) this.spawn(options.spawn.position, options.spawn.heading);
  }

  /** Simulation time (s). */
  get time(): number {
    return this.player.time;
  }

  /** Place the hero and start from rest (targets and queued input are cleared). */
  spawn(position: Vec3, heading: Vec3): void {
    this.player.spawn(position, heading);
    this.targetLeft.valid = false;
    this.targetRight.valid = false;
    this.recycleQueue();
    this.updateAim('left');
    this.updateAim('right');
    this.writeSnapshot(this.snapshot);
    copyPlayerSnapshot(this.snapshot, this.previous);
    // Reported by the next step rather than here: `update` clears the event list before stepping.
    this.respawned = true;
  }

  /** Down onto whatever is right under the hero, without a step: while nobody plays there are none. */
  putDown(): void {
    this.player.putDown();
    this.writeSnapshot(this.snapshot);
    copyPlayerSnapshot(this.snapshot, this.previous);
  }

  /**
   * Switch the assist profile (DESIGN §7). The current tuning object is overwritten in place with
   * that profile's values, so anything bound to it (the debug panel) stays bound.
   */
  setAssist(level: AssistLevel): void {
    this.assist = level;
    Object.assign(this.tuning, TUNING_PROFILES[level]);
  }

  /**
   * Two hands, or the stick and the action button (DESIGN §2.4). With the stick, the frame's action
   * presses and releases are applied (its hand events are not expected) and `setStick` steers.
   */
  setControls(c: ControlScheme): void {
    this.controls = c;
    this.player.setStickMode(c === 'stick');
  }

  /**
   * The stick scheme's stick: where the player wants to go, a planet-local direction of which the
   * part along the ground at the hero counts (the shell turns the stick by the camera), and how far
   * it is pushed (0..1; null or 0 when centred). It holds until set again: once a frame. `points`: where the
   * thumb itself points, when `dir` is what the road has made of that (`RoadSteer`): a house is meant by pointing at it.
   */
  setStick(dir: Vec3 | null, amount: number, points: Vec3 | null = dir): void {
    this.player.setStick(dir, amount, points);
  }

  /** Use a tuning table (e.g. one edited live in the debug panel). */
  setTuning(t: Tuning): void {
    this.tuning = t;
    this.player.tuning = t;
    this.aim.tuning = t;
    this.reach.tuning = t;
  }

  /** Settings the simulation cares about: the assist level. (Camera settings go to `CameraRig`.) */
  applySettings(s: Settings): void {
    if (s.assist !== this.assist) this.setAssist(s.assist);
  }

  /**
   * Advance to `nowMs` (the input clock, `performance.now()`), applying this frame's presses and
   * releases in the steps they happened in. Returns the number of steps run.
   */
  update(input: InputFrame, nowMs: number): number {
    this.events.length = 0;
    this.player.clearTouches();
    // A broken clock reading runs nothing (a NaN here would freeze the clock for good); this
    // frame's input waits for the next good one.
    if (!Number.isFinite(nowMs)) {
      if (this.synced) {
        for (const e of input.events) this.pushInput(e);
        for (const e of input.actions) this.pushAction(e);
        for (const e of input.slaps) this.pushSlap(e);
      }
      return 0;
    }
    if (!this.synced) this.syncClock(nowMs);
    let target = (nowMs - this.originMs) / 1000;
    let clamped = false;
    if (target - this.time > MAX_CATCH_UP) {
      // After a hitch the clock jumps ahead: input already queued moves with it, and this frame's
      // input is stamped on the moved clock, so a press made just before the hitch ended lands
      // just before this frame's end, not after the skipped time has been made up.
      const shift = target - this.time - MAX_CATCH_UP;
      this.originMs += shift * 1000;
      target = this.time + MAX_CATCH_UP;
      for (const q of this.queue) q.t = Math.max(this.time, q.t - shift);
      clamped = true;
    }
    const queued = this.queue.length;
    for (const e of input.events) this.pushInput(e);
    for (const e of input.actions) this.pushAction(e);
    for (const e of input.slaps) this.pushSlap(e);
    // Input from the part of the hitch that was skipped: at once, in the order it happened.
    if (clamped) for (let i = queued; i < this.queue.length; i++) this.queue[i].t = Math.max(this.time, this.queue[i].t);
    let steps = 0;
    while (this.time + SIM_DT <= target + 1e-9) {
      this.world.beginStep?.(this.player.p, this.time + SIM_DT - target);
      this.step();
      steps++;
    }
    this.alpha = Math.min(1, Math.max(0, (target - this.time) / SIM_DT));
    return steps;
  }

  /** Make input-clock time `nowMs` correspond to the current simulation time. */
  syncClock(nowMs: number): void {
    this.originMs = nowMs - this.time * 1000;
    this.synced = true;
  }

  /** The input-clock time (ms) of the current simulation time: stamp synthetic input with it. */
  inputClockNow(): number {
    return this.originMs + this.time * 1000;
  }

  /** Queue one press or release (time on the input clock, ms). Bots and tests may call this directly. */
  pushInput(e: InputEvent): void {
    this.enqueue(e.hand, e.kind, e.time);
  }

  /** Queue a press or release of the stick scheme's action button (time on the input clock, ms). */
  pushAction(e: ActionEvent): void {
    this.enqueue('action', e.kind, e.time);
  }

  /** Queue a press or release of SLAP (time on the input clock, ms). */
  pushSlap(e: ActionEvent): void {
    this.enqueue('slap', e.kind, e.time);
  }

  private enqueue(hand: QueuedInput['hand'], kind: 'press' | 'release', time: number): void {
    const q = this.spare.pop() ?? { hand: 'left', kind: 'press', t: 0 };
    q.hand = hand;
    q.kind = kind;
    // An event with no usable time happens now (a NaN would never come due and block the queue).
    q.t = Number.isFinite(time) ? (time - this.originMs) / 1000 : this.time;
    this.queue.push(q);
  }

  /** Run one fixed step. Events are appended to `events`. */
  step(): void {
    const p = this.player;
    // 1. Input due in this step, in the order it happened (DESIGN §2.2).
    const end = p.time + SIM_DT;
    if (this.queue.length > 0) {
      let kept = 0;
      for (let i = 0; i < this.queue.length; i++) {
        const q = this.queue[i];
        if (q.t < end) {
          if (q.hand === 'action') {
            if (q.kind === 'press') p.actionPress(q.t);
            else p.actionRelease(q.t);
          } else if (q.hand === 'slap') {
            if (q.kind === 'press') p.slapPress();
            else p.slapRelease();
          } else if (q.kind === 'press') p.press(q.hand, q.t);
          else p.release(q.hand, q.t);
          this.spare.push(q);
        } else this.queue[kept++] = q;
      }
      this.queue.length = kept;
    }
    if (this.respawned) {
      this.respawned = false;
      this.events.push({ type: 'respawned' });
    }
    // 2. Player state, lines, assists, collision, flow (DESIGN §15.5 order).
    copyPlayerSnapshot(this.snapshot, this.previous);
    p.step(SIM_DT);
    // 3. Aim assist, about 30 Hz per hand, interleaved.
    const phase = this.stepIndex % AIM_EVERY;
    if (phase === 0) this.updateAim('left');
    else if (phase === AIM_EVERY / 2) this.updateAim('right');
    else if (phase === 1) p.lookUp();
    this.stepIndex++;
    this.writeSnapshot(this.snapshot);
  }

  clearEvents(): void {
    this.events.length = 0;
  }

  /**
   * The next ring of a course, or nothing. With the stick a thumb that points about at it means through it,
   * as a thumb about along a street means the street: the aim looks for a line that swings that way, and the
   * car leans to its middle.
   */
  setThrough(ring: { center: Vec3; normal: Vec3; radius: number } | null): void {
    const t = this.player.through;
    t.on = ring !== null;
    if (!ring) return;
    copy(t.center, ring.center);
    copy(t.normal, ring.normal);
    t.radius = ring.radius;
  }

  /**
   * The places a mission has marked, the first `count` of them (as many as there is room for). With the stick a thumb
   * that points about at one means it: HAND gets the car there, up on a roof or down in the street, from as far off as the
   * arm is long. `offers`: nobody has to go there now, and the thumb means one only if it really points at it.
   */
  setGoals(at: readonly Vec3[], count = at.length, offers = false): void {
    const p = this.player;
    p.goalCount = Math.min(count, p.goals.length);
    p.goalsAreOffers = offers;
    for (let i = 0; i < p.goalCount; i++) copy(p.goals[i], at[i]);
  }

  /** Recompute one hand's anchor now; with the stick, `anything` that can be held on to will do. */
  updateAim(hand: Hand, anything = false): TargetSnapshot {
    const target = hand === 'left' ? this.targetLeft : this.targetRight;
    if (!this.player.arms[hand]) {
      // That arm is busy, or gone: it has nothing to reach for.
      target.valid = false;
      target.objectId = -1;
      return target;
    }
    this.aimState.altitude = this.player.altitude;
    this.aimState.wheels = this.player.offRoad;
    this.aimState.gravity = this.tuning.gravity * this.player.gravityScale;
    // Pair with the other hand's line if it has only just gone out (a double swing in the making).
    const other = this.player.rope(hand === 'left' ? 'right' : 'left');
    const fresh = other.active && !other.elastic && (other.phase === 'flying' || this.player.time - other.attachedAt < PAIR_WINDOW);
    this.aimState.pairWith = fresh ? other.anchor : null;
    if (this.controls === 'stick') {
      const next = this.player.nextHand() === hand;
      this.reach.update(hand, this.aimState, this.player.wishNow(), target, anything || next, anything);
      if (next && !anything) this.weighGrip(hand, target.valid);
    } else this.aim.update(hand, this.aimState, target);
    return target;
  }

  /** The thumb goes over while an arm holds on: how much better is what the next one would reach for? */
  private weighGrip(hand: Hand, found: boolean): void {
    const p = this.player;
    const rope = p.swung();
    const far = found && rope && rope.bodyId < 0 && this.reach.turn > 0.5;
    p.better = far ? this.reach.score - this.reach.worthOf(rope.anchor, rope.maxLength, hand) : 0;
    p.betterAt = p.time;
  }

  private writeSnapshot(s: PlayerSnapshot): void {
    const p = this.player;
    s.time = p.time;
    s.mode = p.mode;
    s.modeTime = p.modeTime;
    copy(s.position, p.p);
    copy(s.velocity, p.v);
    copy(s.up, p.up);
    copy(s.heading, p.heading);
    copy(s.contactNormal, p.contactNormal);
    s.surface = p.surface;
    p.left.writeSnapshot(s.left);
    p.right.writeSnapshot(s.right);
    copyTarget(this.targetLeft, s.targetLeft);
    copyTarget(this.targetRight, s.targetRight);
    s.nextHand = this.controls === 'stick' ? p.nextHand() : null;
    const way = p.hauling.on ? p.hauling : p.offer;
    s.haul.offered = p.offer.on;
    s.haul.on = p.hauling.on;
    s.haul.top = way.top;
    copy(s.haul.point, way.hold);
    copy(s.haul.normal, way.out);
    if (p.offer.on) {
      // That is what the next hand reaches for.
      const t = s.nextHand === 'left' ? s.targetLeft : s.targetRight;
      t.valid = true;
      t.kind = 'ledge';
      t.objectId = way.objectId;
      copy(t.point, way.hold);
      copy(t.normal, way.down ? p.up : way.out);
    }
    s.swingAngle = p.swingAngle();
    s.speed = Math.sqrt(p.v.x * p.v.x + p.v.y * p.v.y + p.v.z * p.v.z);
    s.flow = p.flow;
    s.flowLevel = p.flowLevel;
    s.slingshotCooldown = p.slingCooldown;
    s.altitude = p.altitude;
    s.over = p.over;
    s.gaitPhase = p.gaitCycle();
    s.perfectStreak = p.perfectStreak;
    s.supported = p.supported;
    s.climbing = p.climbing;
    s.throttle = p.throttle;
    s.steer = p.wheelSteer;
    s.drift = p.driftAmount();
    s.driftLevel = p.driftLevel;
    s.boost = p.boost;
    s.trick.id = p.tricks.id;
    s.trick.angle = p.tricks.angle;
    s.trick.turns = p.tricks.turns;
    s.gravityScale = p.gravityScale;
    const x = this.extras;
    x.altitude = p.altitude;
    x.gaitPhase = p.gaitPhase;
    x.perfectStreak = p.perfectStreak;
    x.diveTime = p.diveTime;
    x.supported = p.supported;
    x.slapHeld = p.slapHeld;
    x.slaps = p.slaps;
    x.towed = p.towed;
  }

  private recycleQueue(): void {
    for (const q of this.queue) this.spare.push(q);
    this.queue.length = 0;
  }
}

function copyTarget(a: TargetSnapshot, b: TargetSnapshot): void {
  b.valid = a.valid;
  copy(b.point, a.point);
  copy(b.normal, a.normal);
  b.kind = a.kind;
  b.objectId = a.objectId;
}
