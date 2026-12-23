/**
 * A thumb: somebody who does what the game says and knows nothing else. The stick goes down the course,
 * now and then and not very exactly; HAND is held, let go a moment after it lights up, and held again when
 * the car falls. On the way over the top there is time for a trick.
 *
 * It is there for the flow trials. The planner (`planner.ts`) tries every way to let go in its head before
 * it does it, and has ten perfect ones in a row in eight seconds: a course that counts letting go well
 * would be measured against somebody who cannot get it wrong. This one is late like everybody.
 */
import type { Vec3 } from '../../contracts/world';
import { Rng } from '../../core/rng';
import type { Bot } from '../../sim/bots';
import type { Simulation } from '../../sim/simulation';
import type { Course } from '../../world/content/types';
import { CoursePath, newProjection } from './path';

export interface ThumbOptions {
  /** Who it is: the same seed is late in the same places. */
  seed?: number;
  /** How late it answers the light (s), at the quickest and at the slowest. */
  late?: readonly [number, number];
  /** A tap of SLAP in every flight that is long enough for a trick. */
  tricks?: boolean;
}

/** The thumb looks up this often (s), and points at the course so far on (m), so far off at most (rad). */
const LOOK = 0.1;
const LEAD = 45;
const ASIDE = 0.125;
/** Falling, it takes hold again this long after it let go, at the soonest (s). */
const AGAIN = 0.3;
/** A trick wants this much air under it (m), a climb of so much (m/s), and comes so long after letting go (s). */
const TRICK_ROOM = 14;
const TRICK_CLIMB = 3;
const TRICK_AFTER = 0.12;
const TAP = 0.08;

export class ThumbBot implements Bot {
  readonly name = 'thumb';
  private readonly path: CoursePath;
  private readonly rng: Rng;
  private readonly late: readonly [number, number];
  private readonly tricks: boolean;
  private readonly at = newProjection();
  private readonly to: Vec3 = { x: 0, y: 0, z: 0 };
  private hint = -1;
  private look = 0;
  /** HAND: whether it is held, since when it is or is not, and when it is due to be let go. */
  private held = false;
  private since = -Infinity;
  private due = Infinity;
  private trickAt = -Infinity;
  private slapping = false;

  constructor(course: Course, o: ThumbOptions = {}) {
    this.path = new CoursePath(course.path);
    this.rng = new Rng(o.seed ?? 1);
    this.late = o.late ?? [0.15, 0.35];
    this.tricks = o.tricks ?? (course.kind === 'flow' && course.goal.kind === 'flowLevel');
  }

  act(sim: Simulation): void {
    const s = sim.snapshot;
    const t = sim.time;
    const { up, velocity: v } = s;
    for (const e of sim.events) {
      if (e.type === 'swingSweet') this.due = t + this.rng.range(this.late[0], this.late[1]);
      else if (e.type === 'lineAttached') this.due = Infinity;
    }
    if (t >= this.look) {
      this.look = t + LOOK;
      this.steer(sim);
    }
    const climb = v.x * up.x + v.y * up.y + v.z * up.z;
    if (this.held ? t >= this.due : this.since === -Infinity || s.supported || (climb < 0 && t - this.since > AGAIN)) {
      this.held = !this.held;
      this.since = t;
      this.due = Infinity;
      sim.pushAction({ kind: this.held ? 'press' : 'release', time: sim.inputClockNow() });
    }
    if (this.slapping) {
      if (t < this.trickAt + TAP) return;
      this.slapping = false;
      sim.pushSlap({ kind: 'release', time: sim.inputClockNow() });
    } else if (this.tricks && !this.held && this.trickAt < this.since && t - this.since > TRICK_AFTER && !s.supported && s.altitude > TRICK_ROOM && climb > TRICK_CLIMB) {
      this.slapping = true;
      this.trickAt = t;
      sim.pushSlap({ kind: 'press', time: sim.inputClockNow() });
    }
  }

  /** The stick at a point down the course, a little off to one side or the other. */
  private steer(sim: Simulation): void {
    const { position: p, up } = sim.snapshot;
    const { to, at } = this;
    this.path.project(p, this.hint, 40, at);
    this.hint = at.segment;
    this.path.pointAt(at.along + LEAD, to);
    // At its end, straight on.
    const on = this.path.length - at.along < LEAD / 2;
    let x = on ? at.tangent.x : to.x - p.x;
    let y = on ? at.tangent.y : to.y - p.y;
    let z = on ? at.tangent.z : to.z - p.z;
    const high = x * up.x + y * up.y + z * up.z;
    x -= up.x * high;
    y -= up.y * high;
    z -= up.z * high;
    const l = Math.hypot(x, y, z) || 1;
    const off = this.rng.range(-ASIDE, ASIDE);
    const c = Math.cos(off) / l;
    const a = Math.sin(off) / l;
    sim.setStick({ x: x * c + (up.y * z - up.z * y) * a, y: y * c + (up.z * x - up.x * z) * a, z: z * c + (up.x * y - up.y * x) * a }, 1);
  }
}
