/**
 * One hand's line (DESIGN §3.2 with the stick, §3.3 with two hands): its anchor, its flight out to the anchor, its length (which reels
 * in after attaching), the soft-catch state and, for a slingshot, its elastic rest length.
 *
 * The constraint maths lives in `player.ts`, next to the rest of the step, so the order of
 * operations reads in one place; this file is the state and its bookkeeping.
 */
import type { Hand, RopeSnapshot } from '../contracts/game';
import type { AnchorKind, SurfaceKind } from '../contracts/world';
import { copy, v3 } from './vec';

/** Steps of swing-angle history kept for judging late releases (16 steps = 133 ms at 120 Hz). */
const HISTORY = 16;

export class Rope {
  active = false;
  phase: 'flying' | 'attached' = 'flying';
  readonly anchor = v3();
  /**
   * The point the hero swings about: the anchor moved sideways over the hero's line of travel
   * (tuning: pivotShift), so a swing runs straight, and moved again as a held line turns the hero.
   */
  readonly pivot = v3();
  /**
   * How far the pivot sits above the anchor's height (m): moved sideways over the line of travel, it
   * is raised to keep the swing's radius that of the line drawn (tuning: pivotLift).
   */
  lift = 0;
  /** Surface normal at the anchor (out of the solid). */
  readonly normal = v3();
  surface: SurfaceKind = 'wall';
  kind: AnchorKind | 'surface' = 'surface';
  objectId = -1;
  /**
   * What it holds moves (a blimp, a bus): the anchor's place in that object's own frame, from which the
   * anchor is put back in the world at the start of every step. −1 on the standing city.
   */
  bodyId = -1;
  readonly local = v3();
  /** It holds on to something marked that there is no way up on to (`Player.hangOn`): no swing, but where the car wanted to get. */
  hung = false;
  /** Held low behind a vehicle to be pulled along the ground, not swung from (VISION §6: water-ski). */
  tow = false;
  /** Where the end of the line is: travelling out to the anchor, then at it. */
  readonly tip = v3();
  flightTime = 0;
  flightLeft = 0;
  /** Current constraint length (m): starts at the distance on attach and reels in to `targetLength`. */
  length = 0;
  targetLength = 0;
  /** The longest this line may be: the anchor's height above the ground, less the clearance (m). */
  maxLength = 0;
  /** The reel's speed now (m/s): it builds up rather than starting at full speed. */
  reelRate = 0;
  /** Seconds left of turning the hero's approach into the arc (tuning: carryTime), and since it began. */
  carryLeft = 0;
  carryAge = 0;
  /** Stretch left over after a soft catch (m), taken back up at `stretchTakeUp`. */
  takeUp = 0;
  /** Slingshot line: a spring toward `restLength` instead of an inextensible constraint. */
  elastic = false;
  restLength = 0;
  /** Simulation time the line was fired and attached (s). */
  firedAt = 0;
  attachedAt = 0;
  /** The press was a tap: zip as soon as the line lands (DESIGN §3.5). */
  zipOnAttach = false;
  /** The stick's zip: the arm pulls once and lets go again by itself, and nothing swings from it. */
  pulling = false;
  /** Fired from the ground: reel in so the swing starts in the air (DESIGN §3.3). */
  liftOff = false;
  /** The reel-in finished this step (the player turns the pull into a swing). */
  reelDone = false;
  /** How long the hero had been diving when this line was fired (s): the dive bonus. */
  diveTime = 0;
  /** At the end of its length (or beyond it, in the soft catch). */
  taut = false;
  /** Time into the soft catch (s), or −1 when not catching. */
  catchTimer = -1;
  /** The hero touched the ground or a roof while this line was attached (no flow for the swing). */
  touchedGround = false;
  /** 0 slack … 1 at full stretch, for the line's look. */
  tension = 0;
  /** Signed swing angle of this line (rad), see `Player.swingAngleOf`; and whether it gets less: the car comes in under its hold, or swings back. */
  theta = 0;
  closes = false;
  /** This swing has been through the bottom of its arc, and has come round to the best place to let go: from this angle on (°). */
  wasLow = false;
  wasSweet = false;
  sweetFrom = 0;

  private readonly histTime = new Float64Array(HISTORY);
  private readonly histTheta = new Float64Array(HISTORY);
  private histCount = 0;
  private histNext = 0;

  constructor(readonly hand: Hand) {}

  /** Back to an unused line (keeps nothing from the last one). */
  reset(): void {
    this.active = false;
    this.phase = 'flying';
    this.flightTime = 0;
    this.flightLeft = 0;
    this.lift = 0;
    this.length = 0;
    this.targetLength = 0;
    this.maxLength = 0;
    this.reelRate = 0;
    this.carryLeft = 0;
    this.carryAge = 0;
    this.takeUp = 0;
    this.elastic = false;
    this.restLength = 0;
    this.zipOnAttach = false;
    this.pulling = false;
    this.liftOff = false;
    this.reelDone = false;
    this.diveTime = 0;
    this.taut = false;
    this.catchTimer = -1;
    this.touchedGround = false;
    this.bodyId = -1;
    this.hung = false;
    this.tow = false;
    this.tension = 0;
    this.theta = 0;
    this.closes = false;
    this.wasLow = false;
    this.wasSweet = false;
    this.sweetFrom = 0;
    this.histCount = 0;
    this.histNext = 0;
  }

  /** On its anchor and holding the hero up. (A tow line only pulls, and so does a zip: `towing`, `pulling`.) */
  get attached(): boolean {
    return this.active && this.phase === 'attached' && !this.tow && !this.pulling;
  }

  /** Holding on to a vehicle that pulls the hero along the ground. */
  get towing(): boolean {
    return this.active && this.phase === 'attached' && this.tow;
  }

  /** Remember this step's swing angle, for releases that arrive after the step they happened in. */
  recordTheta(time: number, theta: number): void {
    this.histTime[this.histNext] = time;
    this.histTheta[this.histNext] = theta;
    this.histNext = (this.histNext + 1) % HISTORY;
    if (this.histCount < HISTORY) this.histCount++;
    this.closes = theta < this.theta;
    this.theta = theta;
  }

  /**
   * The swing angle at simulation time `t`: the latest one for anything at or after the last step,
   * linearly interpolated from the history for an event that happened during an earlier step.
   */
  thetaAt(t: number): number {
    if (this.histCount === 0) return this.theta;
    const newest = (this.histNext - 1 + HISTORY) % HISTORY;
    if (t >= this.histTime[newest]) return this.histTheta[newest];
    let later = newest;
    for (let k = 1; k < this.histCount; k++) {
      const i = (newest - k + HISTORY) % HISTORY;
      if (this.histTime[i] <= t) {
        const t0 = this.histTime[i];
        const t1 = this.histTime[later];
        const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
        return this.histTheta[i] + (this.histTheta[later] - this.histTheta[i]) * f;
      }
      later = i;
    }
    return this.histTheta[later];
  }

  writeSnapshot(out: RopeSnapshot): void {
    out.active = this.active;
    out.phase = this.phase;
    copy(out.anchor, this.anchor);
    copy(out.tip, this.tip);
    out.length = this.elastic ? this.restLength : this.length;
    out.tension = this.tension;
    out.elastic = this.elastic;
  }
}
