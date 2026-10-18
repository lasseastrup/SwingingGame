/**
 * Bot players for playtesting the movement headless (DESIGN §6, PLAN §4 D).
 *
 * - **Masher**: a random side, held for a random time, then a random gap. It never looks at the
 *   screen: this is what the assists alone make of nonsense input.
 * - **Skilled**: follows a course, as a player follows the arrow. It reads each marker for where
 *   its swing would go, takes the better side (alternating when they are as good), lets go in the
 *   perfect zone or holds on round a corner, fires on the way down, dives from height, slingshots
 *   down straights, zips out of a fall and wall-jumps off wall-runs.
 *
 * Both drive the simulation only through its input (`pushInput`), like a player, and see what a
 * player sees: the snapshot (markers, swing angle, speed, mode) and, for the skilled bot, the city
 * in view (rays along its path) and the course.
 */
import type { Hand, PlayerSnapshot } from '../contracts/game';
import type { Vec3, WorldQuery } from '../contracts/world';
import { newGroundSample, newRayHit } from '../contracts/world';
import { Rng } from '../core/rng';
import { chartToLocal, deltaX, localToChart } from '../world/chart';
import { SIM_DT, Simulation } from './simulation';
import type { AssistLevel } from '../contracts/game';
import { type Tuning, dragCoefficient } from './tuning';
import { DEG, clamp, copy, cross, dot, normalize, projectOnPlane, signedAngle, sub, v3 } from './vec';

export interface Bot {
  readonly name: string;
  /** Called before every simulation step: look at the snapshot, push presses and releases. */
  act(sim: Simulation): void;
}

function press(sim: Simulation, hand: Hand): void {
  sim.pushInput({ hand, kind: 'press', time: sim.inputClockNow() });
}

function release(sim: Simulation, hand: Hand): void {
  sim.pushInput({ hand, kind: 'release', time: sim.inputClockNow() });
}

// ---------------------------------------------------------------------------------------------
// Masher

export interface MasherOptions {
  seed?: number;
  /** Hold time range (s). DESIGN §6 / the brief: 0.3–1.5 s. */
  hold?: [number, number];
  /** Gap between holds (s). */
  gap?: [number, number];
}

export class MasherBot implements Bot {
  readonly name = 'masher';
  private readonly rng: Rng;
  private holding: Hand | null = null;
  private until = 0;
  private nextPress = 0.3;
  private readonly hold: [number, number];
  private readonly gap: [number, number];

  constructor(o: MasherOptions = {}) {
    this.rng = new Rng(o.seed ?? 1);
    this.hold = o.hold ?? [0.3, 1.5];
    this.gap = o.gap ?? [0.05, 0.6];
  }

  act(sim: Simulation): void {
    const t = sim.time;
    if (this.holding) {
      if (t >= this.until) {
        release(sim, this.holding);
        this.holding = null;
        this.nextPress = t + this.rng.range(this.gap[0], this.gap[1]);
      }
      return;
    }
    if (t >= this.nextPress) {
      this.holding = this.rng.chance(0.5) ? 'left' : 'right';
      press(sim, this.holding);
      this.until = t + this.rng.range(this.hold[0], this.hold[1]);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Courses

/** A closed loop of waypoints on the ground, in planet-local metres. */
export interface Course {
  name: string;
  points: Vec3[];
  /** Cumulative distance at each point; `length` closes the loop. */
  cumulative: number[];
  length: number;
}

/** Course legs are cut into pieces at most this long, so a straight chord stays on the ground (m). */
const COURSE_PIECE = 10;

/**
 * A course from chart (x, z) waypoints (closed: the last point leads back to the first). Each leg is
 * subdivided in chart space before it is mapped onto the planet: a 600 m leg's chord would run
 * 70 m under the ground, and following a chord is not following the street.
 */
export function courseFromChart(name: string, chart: [number, number][]): Course {
  const points: Vec3[] = [];
  for (let i = 0; i < chart.length; i++) {
    const [x0, z0] = chart[i];
    const [x1, z1] = chart[(i + 1) % chart.length];
    const dx = deltaX(x1, x0);
    const pieces = Math.max(1, Math.ceil(Math.hypot(dx, z1 - z0) / COURSE_PIECE));
    for (let k = 0; k < pieces; k++) points.push(chartToLocal(x0 + (dx * k) / pieces, 0, z0 + ((z1 - z0) * k) / pieces, v3()));
  }
  const cumulative: number[] = [0];
  let length = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    length += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (i + 1 < points.length) cumulative.push(length);
  }
  return { name, points, cumulative, length };
}

/**
 * The standard bot course on the stand-in world: a loop through downtown and midtown along two
 * avenues and two cross streets (about 2.8 km). It stays out of the stand-in's park district,
 * which is 730 m of open ground with nothing to swing from. On the real city its east end crosses
 * the park: z = 0 from x ≈ 990 to 1350 and the leg back north at x = 1350 run over open lawn,
 * whose trees stand too low for the aim to offer from the path, so every bot runs there.
 */
export const CITY_LOOP: [number, number][] = [
  [150, 0],
  [750, 0],
  [1350, 0],
  [1350, 150],
  [750, 150],
  [150, 150],
];

/** Where the bots start: mid-block on the loop's first avenue, facing along it. */
export const CITY_LOOP_START: [number, number] = [200, 0];

/**
 * Once round the planet along the central avenue, through every district. On the real city it
 * crosses the park from x ≈ 990 to 1390, 400 m with nothing to swing from.
 */
export const AVENUE_LAP: [number, number][] = Array.from({ length: 12 }, (_, i) => [i * 366.5 + 50, 0] as [number, number]);

/** Tracks progress along a course and finds the point to steer for (pure pursuit). */
export class CourseTracker {
  segment = 0;
  /** Distance along the loop, counting laps (m). */
  progress = 0;
  /** Signed distance of the hero from the course line, positive to its left (m). */
  offset = 0;
  /** The course's direction at the hero's projection (unit, planet-local). */
  readonly tangent = v3(1, 0, 0);
  private best = 0;
  private along = 0;
  private readonly q = v3();
  private readonly last = v3();
  private hasLast = false;
  private hasAlong = false;
  /** The way made along the course so far, back and forth (m). */
  private made = 0;

  constructor(readonly course: Course) {}

  /**
   * Update from the hero's position: the nearest point on the segments round the current one (a
   * few back, more ahead), so a hero thrown backwards or off to the side is still placed right.
   */
  update(p: Vec3): void {
    const c = this.course;
    const n = c.points.length;
    let bestSeg = this.segment;
    let bestD = Infinity;
    let bestT = 0;
    let bestOffset = 0;
    // A jump (a respawn) looks along the whole course; otherwise round where it was.
    const jumped = this.hasLast && (p.x - this.last.x) ** 2 + (p.y - this.last.y) ** 2 + (p.z - this.last.z) ** 2 > TRACK_JUMP * TRACK_JUMP;
    this.last.x = p.x;
    this.last.y = p.y;
    this.last.z = p.z;
    this.hasLast = true;
    const k0 = jumped ? 0 : -TRACK_BACK;
    const k1 = jumped ? n - 1 : TRACK_AHEAD;
    for (let k = k0; k <= k1; k++) {
      const i = (((this.segment + k) % n) + n) % n;
      this.project(i, p);
      if (this.lastDistance < bestD - 1e-9) {
        bestD = this.lastDistance;
        bestSeg = i;
        bestT = this.lastT;
        bestOffset = this.offset;
      }
    }
    this.segment = bestSeg;
    this.offset = bestOffset;
    const a = c.points[bestSeg];
    const b = c.points[(bestSeg + 1) % n];
    this.tangent.x = b.x - a.x;
    this.tangent.y = b.y - a.y;
    this.tangent.z = b.z - a.z;
    normalize(this.tangent, this.tangent);
    const along = c.cumulative[bestSeg] + bestT * this.segmentLength(bestSeg);
    // Progress is the way made along the course, step by step (round the loop's end and start
    // too), not a jump: a respawn moves the hero, not the progress.
    let delta = along - this.along;
    if (delta > c.length / 2) delta -= c.length;
    else if (delta < -c.length / 2) delta += c.length;
    if (this.hasAlong && !jumped) this.made += delta;
    this.hasAlong = true;
    this.along = along;
    if (this.made > this.best) this.best = this.made;
    this.progress = this.best;
  }

  /** The point `ahead` metres further along the course from the hero's projection. */
  pointAhead(ahead: number, out: Vec3): Vec3 {
    const c = this.course;
    const n = c.points.length;
    let i = this.segment;
    let rest = ahead + (this.along - c.cumulative[i]);
    for (let k = 0; k <= n; k++) {
      const segLen = this.segmentLength(i);
      if (rest <= segLen) {
        const a = c.points[i];
        const b = c.points[(i + 1) % n];
        const f = rest / segLen;
        out.x = a.x + (b.x - a.x) * f;
        out.y = a.y + (b.y - a.y) * f;
        out.z = a.z + (b.z - a.z) * f;
        return out;
      }
      rest -= segLen;
      i = (i + 1) % n;
    }
    const last = c.points[i];
    out.x = last.x;
    out.y = last.y;
    out.z = last.z;
    return out;
  }

  get laps(): number {
    return this.best / this.course.length;
  }

  private lastT = 0;
  private lastDistance = 0;

  private segmentLength(i: number): number {
    const c = this.course;
    return (i + 1 < c.points.length ? c.cumulative[i + 1] : c.length) - c.cumulative[i];
  }

  private project(i: number, p: Vec3): void {
    const c = this.course;
    const a = c.points[i];
    const b = c.points[(i + 1) % c.points.length];
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const l2 = abx * abx + aby * aby + abz * abz;
    // Compare on the ground: drop the hero onto the sphere of the waypoints.
    const r = Math.hypot(p.x, p.y, p.z);
    const ra = Math.hypot(a.x, a.y, a.z);
    const q = this.q;
    q.x = (p.x / r) * ra;
    q.y = (p.y / r) * ra;
    q.z = (p.z / r) * ra;
    const tRaw = ((q.x - a.x) * abx + (q.y - a.y) * aby + (q.z - a.z) * abz) / l2;
    const t = Math.max(0, Math.min(1, tRaw));
    const dx = q.x - (a.x + abx * t), dy = q.y - (a.y + aby * t), dz = q.z - (a.z + abz * t);
    this.lastT = t;
    this.lastDistance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // Side: left of the segment direction is up × along, measured square to the segment's line
    // (not from a clamped end, whose sign would flip as the hero passes it).
    const ux = q.x / ra, uy = q.y / ra, uz = q.z / ra;
    const lx = uy * abz - uz * aby, ly = uz * abx - ux * abz, lz = ux * aby - uy * abx;
    const ex = q.x - (a.x + abx * tRaw), ey = q.y - (a.y + aby * tRaw), ez = q.z - (a.z + abz * tRaw);
    this.offset = ex * lx + ey * ly + ez * lz >= 0 ? this.lastDistance : -this.lastDistance;
  }
}

/** Segments the tracker looks back and ahead for the hero (courses are cut into pieces of at most 10 m). */
const TRACK_BACK = 4;
const TRACK_AHEAD = 8;
/** Moving further than this between two updates (m) is a jump: the tracker looks along the whole course. */
const TRACK_JUMP = 30;

// ---------------------------------------------------------------------------------------------
// Skilled

export interface SkilledOptions {
  course: Course;
  /** Slingshots down the course when both markers are well ahead (DESIGN §6, 7). */
  slingshots?: boolean;
  /** Double swings on straights. Off by default: alternating sides holds a line better. */
  doubles?: boolean;
  /** Let itself fall from height and catch the swing low, for the dive bonus (DESIGN §6, 3). */
  dives?: boolean;
  /** Zips to fix a bad line: out of a fall onto the street (DESIGN §6, 6). */
  zips?: boolean;
  /** Seeds the reaction time: every press and release lands 0–2 steps after the bot decides on it. */
  seed?: number;
  /** A line for every decision, for debugging. */
  log?: (line: string) => void;
}

/** What a held hand is for. */
type Plan = 'swing' | 'zip' | 'sling' | 'turn';
/**
 * How a swing is let go: at a swing angle (deg) in the release window, or (FACE) once facing the
 * course, a turn round the anchor.
 */
type Release = number;
const FACE = -1;

/**
 * The skilled bot: a good player's habits, reacting to what is on screen (the snapshot and its two
 * markers, a look along its path for walls) and to where it wants to go (a course, as a player
 * follows the arrow to the next ring). It does not search or run the simulation ahead: it reads
 * each marker the way a player who knows the game reads one, by a rough picture of where a swing
 * from it goes (`predict`: a plain pendulum from the anchor, as swings feel on this assist level).
 *
 * - **Line choice** (DESIGN §4, §6 1). Of the two markers, the one whose swing leaves it best placed:
 *   moving fast, along the course, near its middle, with no wall in the way. Two about as good:
 *   the other side from last time (alternating in rhythm keeps to the middle of an avenue).
 * - **Release** (§6 2). In the middle of the perfect zone, unless the course needs a turn the sweet
 *   spot cannot give: then it holds on until it faces the course (a tetherball, a corner whip).
 * - **Timing** (§6 5, 8). It lets a release carry it up and fires on the way down (a line caught
 *   while rising loses most of the swing's carry), and waits for a better marker while it has
 *   height; low, or heading for a wall, it takes what there is.
 * - **Dives** (§6 3). From high up it lets itself fall and catches the swing low.
 * - **Slingshots** (§6 7). With both markers well ahead and the gap between them down the course.
 * - **Zips** (§6 6) out of a fall onto the street, **wall-jumps** off a wall-run (§6 9).
 */
export class SkilledBot implements Bot {
  readonly name = 'skilled';
  readonly tracker: CourseTracker;
  private readonly slingshots: boolean;
  private readonly doubles: boolean;
  private readonly dives: boolean;
  private readonly zips: boolean;
  private readonly rng: Rng;
  private readonly log: ((line: string) => void) | null;

  // Hands: when each was pressed (−1 when free), what for, how to let go, and when its line landed.
  private readonly pressedAt: Record<Hand, number> = { left: -1, right: -1 };
  private readonly plan: Record<Hand, Plan> = { left: 'swing', right: 'swing' };
  private readonly release: Record<Hand, Release> = { left: 40, right: 40 };
  private readonly attachedAt: Record<Hand, number> = { left: -1, right: -1 };
  private readonly thetaMax: Record<Hand, number> = { left: -90, right: -90 };
  /** Facing the course: the smallest course error seen while holding (deg). */
  private readonly errMin: Record<Hand, number> = { left: 180, right: 180 };
  /** Decided presses and releases waiting out the reaction time (simulation time, or −1). */
  private readonly duePress: Record<Hand, number> = { left: -1, right: -1 };
  private readonly dueRelease: Record<Hand, number> = { left: -1, right: -1 };
  private readonly duePlan: Record<Hand, Plan> = { left: 'swing', right: 'swing' };
  private readonly dueHow: Record<Hand, Release> = { left: 40, right: 40 };
  /** The second hand of a double swing and when to press it. */
  private secondHand: Hand | null = null;
  private secondAt = -1;
  private lastSide: Hand = 'right';
  private lastZip = -10;

  // What it sees this step.
  private err = 0;
  private wallAhead = false;
  private readonly goal = v3();
  private readonly desired = v3();
  private readonly fwd = v3();
  private readonly left = v3();
  private readonly tmp = v3();
  private readonly ray = v3();
  private readonly hit = newRayHit();
  // Reading a marker (`predict`, `rate`): the moments to let go at, and scratch.
  /** Swing angles (deg) the read lets go at, rising, and what it finds there (time −1: not reached). */
  private readonly slotTheta = new Float64Array(SLOTS);
  private readonly slotTime = new Float64Array(SLOTS);
  private readonly slotP: Vec3[] = Array.from({ length: SLOTS }, () => v3());
  private readonly slotV: Vec3[] = Array.from({ length: SLOTS }, () => v3());
  private readonly faceP = v3();
  private readonly faceV = v3();
  private faceTime = -1;
  private faceTheta = 0;
  private readonly x = v3();
  private readonly u = v3();
  private readonly pivot = v3();
  private readonly r = v3();
  private readonly checkpoint = v3();
  private readonly courseLeft = v3();
  private readonly goal2 = v3();
  private readonly dir = v3();
  private readonly vh = v3();
  private readonly ground = newGroundSample();
  /** The release that `rate` found best for the marker it last read. */
  private rated: Release = 40;
  /** The read follows a held line round the anchor (facing well away from the course). */
  private turnRound = false;
  /** When every swing on offer started to read as blocked (−1: one is clear). */
  private blockedSince = -1;
  /** When it last came down onto the ground (−1: in the air). */
  private groundSince = -1;
  // For the log: what the bot expected of each hand's swing.
  private scored = '';
  private ratedText = '';
  private readonly rateText: Record<Hand, string> = { left: '', right: '' };
  private readonly expect: Record<Hand, string> = { left: '', right: '' };

  constructor(o: SkilledOptions) {
    this.tracker = new CourseTracker(o.course);
    this.slingshots = o.slingshots ?? true;
    this.doubles = o.doubles ?? false;
    this.dives = o.dives ?? true;
    this.zips = o.zips ?? true;
    this.rng = new Rng(o.seed ?? 1);
    this.log = o.log ?? null;
  }

  act(sim: Simulation): void {
    const t = sim.time;
    this.look(sim);

    // Decisions whose reaction time is up.
    for (const hand of HANDS) {
      if (this.dueRelease[hand] >= 0 && t >= this.dueRelease[hand] - 1e-9) {
        this.dueRelease[hand] = -1;
        this.letGo(sim, hand);
      }
      if (this.duePress[hand] >= 0 && t >= this.duePress[hand] - 1e-9) {
        this.duePress[hand] = -1;
        this.pressNow(sim, hand, this.duePlan[hand], this.dueHow[hand]);
      }
    }
    if (this.secondHand && t >= this.secondAt) {
      const hand = this.secondHand;
      this.secondHand = null;
      if (this.marker(sim.snapshot, hand).valid) this.pressNow(sim, hand, 'swing', sweetSpot(sim.tuning));
    }

    // Held hands let go by their plan's rules.
    for (const hand of HANDS) if (this.pressedAt[hand] >= 0 && this.dueRelease[hand] < 0) this.hold(sim, hand);

    if (this.busy()) return;
    this.decide(sim);
  }

  // --- Seeing --------------------------------------------------------------------------------

  private look(sim: Simulation): void {
    const s = sim.snapshot;
    const up = s.up;
    this.tracker.update(s.position);
    // Pure pursuit: a point on the course a little ahead, further the faster it goes.
    this.tracker.pointAhead(lookAhead(s.speed), this.goal);
    sub(this.desired, this.goal, s.position);
    projectOnPlane(this.desired, this.desired, up);
    normalize(this.desired, this.desired);
    projectOnPlane(this.fwd, s.velocity, up);
    if (normalize(this.fwd, this.fwd) < 2) {
      projectOnPlane(this.fwd, s.heading, up);
      normalize(this.fwd, this.fwd);
    }
    cross(this.left, up, this.fwd);
    // Positive: the course lies to the left.
    this.err = signedAngle(this.fwd, this.desired, up) / DEG;
    this.wallAhead = this.wallAlong(sim, s.position, s.velocity, 0.45);
  }

  /** A wall (not the street or a roof under it) within `seconds` of travel along `v` from `p`. */
  private wallAlong(sim: Simulation, p: Vec3, v: Vec3, seconds: number): boolean {
    const speed = Math.sqrt(dot(v, v));
    if (speed < 3) return false;
    this.ray.x = v.x / speed;
    this.ray.y = v.y / speed;
    this.ray.z = v.z / speed;
    if (!sim.world.raycast(p, this.ray, Math.max(4, speed * seconds), this.hit)) return false;
    if (this.hit.surface === 'ground' || this.hit.surface === 'water' || this.hit.surface === 'roof') return false;
    // Only walls it would hit fairly square: glancing ones are wall-runs.
    return -dot(this.ray, this.hit.normal) > 0.5;
  }

  private marker(s: PlayerSnapshot, hand: Hand) {
    return hand === 'left' ? s.targetLeft : s.targetRight;
  }

  private busy(): boolean {
    return this.pressedAt.left >= 0 || this.pressedAt.right >= 0 || this.duePress.left >= 0 || this.duePress.right >= 0 || this.secondHand !== null;
  }

  // --- Holding -------------------------------------------------------------------------------

  private hold(sim: Simulation, hand: Hand): void {
    const s = sim.snapshot;
    const T = sim.tuning;
    const t = sim.time;
    const held = t - this.pressedAt[hand];
    const plan = this.plan[hand];
    const rope = hand === 'left' ? s.left : s.right;
    if (plan === 'zip' || plan === 'sling') return; // let go on a timer
    if (plan === 'turn') {
      // Holding a side with no line turns on the ground: until facing the course or a marker shows.
      // A buffered press that found an anchor after all has fired a line: swing on it.
      if (rope.active) this.plan[hand] = 'swing';
      else {
        // Not before the tap time is past: a tap with no line is a 45° side-step, not a turn.
        const turning = hand === 'left' ? this.err : -this.err;
        if (held > T.tapTime + 0.05 && (turning < 5 || held > 1.5 || this.marker(s, hand).valid)) this.letGoSoon(sim, hand);
        return;
      }
    }
    if (held < T.tapTime + 0.04) return; // never a tap by accident
    if (!rope.active) {
      this.letGoSoon(sim, hand); // the line is gone: a stumble, a fizzle
      return;
    }
    if (rope.phase !== 'attached') {
      if (held > 0.6) this.letGoSoon(sim, hand); // a far anchor that never landed
      return;
    }
    if (this.attachedAt[hand] < 0) this.attachedAt[hand] = t;
    const swingTime = t - this.attachedAt[hand];
    const theta = s.swingAngle / DEG;
    const grounded = s.mode === 'running' || s.mode === 'rolling' || s.mode === 'stumbling';
    if (grounded || held > 3) {
      this.letGoSoon(sim, hand);
      return;
    }
    // A slack line (flying at the anchor after a catch let go, say) is no swing yet: wait for it.
    if (rope.tension <= 0 && theta === 0) {
      if (swingTime > 0.9) this.letGoSoon(sim, hand);
      return;
    }
    // The top of this upswing (θ is negative on the way down: a new arc starts the count again).
    if (theta <= 0) this.thetaMax[hand] = -90;
    const peaked = theta > 5 && theta < this.thetaMax[hand] - 0.3;
    if (theta > this.thetaMax[hand]) this.thetaMax[hand] = theta;
    const abs = Math.abs(this.err);
    if (abs < this.errMin[hand]) this.errMin[hand] = abs;
    const other: Hand = hand === 'left' ? 'right' : 'left';
    const otherRope = other === 'left' ? s.left : s.right;
    const double = this.pressedAt[other] >= 0 && otherRope.active;
    if (swingTime < T.minSwingTime + 0.02) return;
    const inWindow = theta >= T.windowMin && theta <= T.windowMax;
    let go = false;
    if (this.release[hand] !== FACE) {
      // At the chosen angle; or now, if the swing has already turned it past the course.
      const over = hand === 'left' ? -this.err : this.err;
      go = theta >= this.release[hand] || peaked || (theta > 0 && s.speed < 6) || (over > OVERTURN && theta > 0);
    } else {
      // Facing the course: let go once facing it, once the turn stops getting better, or at the
      // top of the swing; in the release window if it can be had on the way.
      go = abs < 8 || abs > this.errMin[hand] + 4 || peaked || (theta > 0 && s.speed < 6) || (inWindow && theta >= sweetSpot(T) && abs < 20);
    }
    // Heading for a wall: let go and let the next line take it round.
    if (!go && this.wallAhead && swingTime > 0.25 && theta > -10) go = true;
    if (go) {
      this.letGoSoon(sim, hand);
      if (double) this.letGoSoon(sim, other);
    }
  }

  // --- Deciding ------------------------------------------------------------------------------

  private decide(sim: Simulation): void {
    const s = sim.snapshot;
    const t = sim.time;
    const up = s.up;
    // A stumble, or a zip still pulling (its line has not landed yet, or it has just pulled): what
    // it sees now is not where it will be.
    if (s.mode === 'stumbling' || s.mode === 'zipping' || t - this.lastZip < ZIP_SETTLE) return;
    if (s.mode === 'wallrun') {
      // Kick off the wall: the hand away from it (the press is a wall-jump and a line).
      this.press(sim, dot(this.left, s.contactNormal) > 0 ? 'left' : 'right', 'swing', sweetSpot(sim.tuning));
      return;
    }
    const grounded = s.mode === 'running' || s.mode === 'rolling' || s.mode === 'waterRun' || s.mode === 'perched';
    if (!grounded) this.groundSince = -1;
    const toward: Hand = this.err >= 0 ? 'left' : 'right';
    const vu = dot(s.velocity, up);
    const altitude = s.altitude;
    const low = grounded || altitude < 7 || (altitude < 12 && vu < -8);

    if (!grounded) {
      // Let a release or a launch carry it up first: a line caught while climbing fast hangs slack
      // and catches hard (DESIGN §6: firing on the way down is a skill).
      if (vu > CLIMB_WAIT && !low && !this.wallAhead) return;
      // Dive: from high up, fall and catch the swing low, for speed and the dive bonus.
      if (this.dives && altitude > DIVE_FROM && vu < 1.5 && Math.abs(this.err) < 30 && !this.wallAlong(sim, s.position, s.velocity, 1.2)) return;
      // Slingshot: both markers well ahead, the gap between them down the course.
      if (this.slingshots && s.slingshotCooldown <= 0 && this.slingReady(sim)) {
        this.log?.(`${t.toFixed(2)} slingshot`);
        this.press(sim, 'left', 'sling', 0);
        this.press(sim, 'right', 'sling', 0, true);
        return;
      }
    }

    // On the ground with the course well off to a side that has no marker: hold that side, which
    // turns the hero toward it (DESIGN §2.1), rather than lift off the wrong way.
    if (grounded && s.mode !== 'perched' && Math.abs(this.err) > GROUND_TURN && !this.marker(s, toward).valid) {
      this.press(sim, toward, 'turn', 0);
      return;
    }

    // A line: the marker whose swing leaves it best placed to go on down the course; two about as
    // good, the other side from last time (alternating in rhythm keeps to the middle of an avenue).
    const rl = this.rate(sim, 'left');
    const howL = this.rated;
    if (this.log) this.rateText.left = this.ratedText;
    const rr = this.rate(sim, 'right');
    const howR = this.rated;
    if (this.log) this.rateText.right = this.ratedText;
    if (rl === -Infinity && rr === -Infinity) {
      // Nothing to swing from: on the ground, turn toward the course by holding that side.
      if (grounded && s.mode !== 'perched' && Math.abs(this.err) > 10) this.press(sim, toward, 'turn', 0);
      else if (s.mode === 'perched') this.press(sim, toward, 'swing', sweetSpot(sim.tuning)); // a press on a perch is a leap
      return;
    }
    let side: Hand = rl >= rr ? 'left' : 'right';
    if (Math.abs(rl - rr) < ALTERNATE_MARGIN && (side === 'left' ? rr : rl) > -Infinity) side = this.other(this.lastSide);
    const best = side === 'left' ? rl : rr;
    const how = side === 'left' ? howL : howR;
    if (!grounded) {
      // A zip can fix a bad line (DESIGN §6, 6): out of a fall, away from a wall, back toward the course.
      const zipping = this.zips && altitude < ZIP_BELOW;
      const zl = zipping ? this.rateZip(sim, 'left') : -Infinity;
      const zr = zipping ? this.rateZip(sim, 'right') : -Infinity;
      const zip: Hand = zl >= zr ? 'left' : 'right';
      const zbest = Math.max(zl, zr);
      // Or keep flying: while there is height, a better marker may come.
      const fly = low ? -Infinity : this.score(sim, s.position, s.velocity, 0, 0) - WAIT_COST;
      if (zbest > best + ZIP_MARGIN && zbest > fly && best < FIRE_SCORE) {
        this.log?.(`${t.toFixed(2)} ${s.mode} h ${altitude.toFixed(1)} v ${s.speed.toFixed(1)} err ${this.err.toFixed(0)} → zip ${zip} (${zbest.toFixed(2)}; swing ${best.toFixed(2)}, fly ${fly.toFixed(2)})`);
        this.press(sim, zip, 'zip', 0);
        return;
      }
      if (fly > best && vu > -14 && !this.wallAhead) return;
    }
    // Every swing on offer runs into something: a line now is likely a stumble. Run or fall on for
    // a moment until a clear one shows (in a narrow gap between buildings, bouncing from wall to
    // wall is the trap); if none does, take the best there is.
    if (best <= BLOCKED) {
      if (this.blockedSince < 0) this.blockedSince = t;
      if (t - this.blockedSince < BLOCKED_WAIT) return;
    } else this.blockedSince = -1;
    // On the ground, a poor lift-off is worse than running on: wait for a good one (a while). Not
    // standing still (a fresh start stands until the first press): there is no running on to keep.
    if (grounded) {
      if (this.groundSince < 0) this.groundSince = t;
      if (best < FIRE_SCORE && t - this.groundSince < GROUND_WAIT && s.speed > STILL) return;
    }
    this.log?.(`${t.toFixed(2)} ${s.mode} h ${altitude.toFixed(1)} v ${s.speed.toFixed(1)} err ${this.err.toFixed(0)} → ${side} ${how === FACE ? 'face' : `at ${how.toFixed(0)}°`} (L ${rl.toFixed(2)} R ${rr.toFixed(2)})`);
    // On a straight, with both markers good: a double swing, if asked for.
    if (this.doubles && !grounded && Math.abs(this.err) < 10 && Math.min(rl, rr) > FIRE_SCORE) {
      this.press(sim, side, 'swing', sweetSpot(sim.tuning));
      this.secondHand = this.other(side);
      this.secondAt = t + 0.16;
      return;
    }
    if (this.log) this.expect[side] = this.rateText[side];
    this.press(sim, side, 'swing', how);
  }

  /**
   * A zip to a hand's marker (DESIGN §3.5): a pull to at least the zip speed toward it and a lift,
   * then the flight. Rated like a swing; −Infinity with no marker or too soon after the last zip.
   */
  private rateZip(sim: Simulation, hand: Hand): number {
    const s = sim.snapshot;
    const T = sim.tuning;
    const m = this.marker(s, hand);
    if (!m.valid || sim.time - this.lastZip < ZIP_GAP || this.perches(sim, m.point, m.normal, m.kind === 'surface')) return -Infinity;
    const strength = sim.time - this.lastZip < T.zipRepeatWindow ? T.zipRepeatFactor : 1;
    sub(this.dir, m.point, s.position);
    normalize(this.dir, this.dir);
    copy(this.x, s.position);
    copy(this.u, s.velocity);
    const toward = dot(this.u, this.dir);
    const pull = T.zipSpeed * strength;
    if (toward < pull) {
      this.u.x += this.dir.x * (pull - toward);
      this.u.y += this.dir.y * (pull - toward);
      this.u.z += this.dir.z * (pull - toward);
    }
    this.u.x += s.up.x * T.zipUp * strength;
    this.u.y += s.up.y * T.zipUp * strength;
    this.u.z += s.up.z * T.zipUp * strength;
    return this.score(sim, this.x, this.u, 0, ZIP_TIME);
  }

  /**
   * A zip to this marker would land perched on the roof above it (DESIGN §3.5): a roof within the
   * perch range above a wall marker, or right at a corner's. (Perching stops the run; the bot zips
   * to fix a line, not to stop.)
   */
  private perches(sim: Simulation, point: Vec3, normal: Vec3, wall: boolean): boolean {
    const T = sim.tuning;
    const up = sim.snapshot.up;
    const probe = wall ? T.perchRange + 0.5 : 2;
    const nu = dot(normal, up);
    const ox = normal.x - up.x * nu;
    const oy = normal.y - up.y * nu;
    const oz = normal.z - up.z * nu;
    const ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (ol < 0.1) return false;
    this.tmp.x = point.x + up.x * probe - (ox / ol) * 0.7;
    this.tmp.y = point.y + up.y * probe - (oy / ol) * 0.7;
    this.tmp.z = point.z + up.z * probe - (oz / ol) * 0.7;
    this.ray.x = -up.x;
    this.ray.y = -up.y;
    this.ray.z = -up.z;
    if (!sim.world.raycast(this.tmp, this.ray, probe + 1.5, this.hit)) return false;
    return dot(this.hit.normal, up) >= 0.8 && this.hit.surface !== 'ground' && this.hit.surface !== 'water' && this.hit.distance <= probe + 0.5;
  }

  /**
   * Both markers well ahead and the gap between them along the course. The gap is always well up
   * (the markers sit 40–65° above the horizon), so a slingshot is a launch up and on: the height
   * pays out in the dive after it.
   */
  private slingReady(sim: Simulation): boolean {
    const s = sim.snapshot;
    if (Math.abs(this.err) > SLING_ERR || s.altitude > SLING_HIGH || s.speed > 40) return false;
    const a = s.targetLeft;
    const b = s.targetRight;
    if (!a.valid || !b.valid) return false;
    this.tmp.x = (a.point.x + b.point.x) / 2 - s.position.x;
    this.tmp.y = (a.point.y + b.point.y) / 2 - s.position.y;
    this.tmp.z = (a.point.z + b.point.z) / 2 - s.position.z;
    const rise = dot(this.tmp, s.up);
    const ahead = dot(this.tmp, this.desired);
    if (ahead < SLING_AHEAD || rise > ahead * SLING_STEEP) return false;
    // The gap's sideways offset from the course direction, and the flight through it.
    const sideways2 = dot(this.tmp, this.tmp) - rise * rise - ahead * ahead;
    if (sideways2 > ahead * ahead * SLING_SIDE * SLING_SIDE) return false;
    return !this.wallAlong(sim, s.position, this.tmp, 1);
  }

  /**
   * How good a swing from a hand's marker looks (higher is better; −Infinity for no marker): where
   * it would leave the hero, how fast, along the course and near its middle, with nothing in the
   * way. Of the two ways to let go, the better one is left in `rated`.
   */
  private rate(sim: Simulation, hand: Hand): number {
    const s = sim.snapshot;
    const T = sim.tuning;
    const m = this.marker(s, hand);
    this.rated = sweetSpot(T);
    if (!m.valid) return -Infinity;
    if (!this.predict(sim, m.point)) return BLOCKED;
    const boost = T.releaseBoost * (1 + s.flowLevel * T.flowLevelBonus);
    let best = -Infinity;
    for (let k = 0; k < SLOTS; k++) {
      if (this.slotTime[k] < 0) continue;
      const theta = this.slotTheta[k];
      const perfect = theta >= T.perfectMin && theta <= T.perfectMax;
      const f = this.score(sim, this.slotP[k], this.slotV[k], boost * releaseQuality(T, theta), this.slotTime[k]) + (perfect ? PERFECT_BONUS : 0);
      if (f > best) {
        best = f;
        this.rated = theta;
        if (this.log) this.ratedText = `at ${theta.toFixed(0)}° in ${this.slotTime[k].toFixed(2)} s: ${this.scored}`;
      }
    }
    // Holding on to face the course: for a turn the release window cannot give, on a real swing.
    if (this.faceTime >= T.minSwingTime + 0.1 && Math.abs(this.err) > FACE_TURN) {
      const f = this.score(sim, this.faceP, this.faceV, boost * releaseQuality(T, this.faceTheta), this.faceTime);
      if (f > best + FACE_MARGIN) {
        best = f;
        this.rated = FACE;
        if (this.log) this.ratedText = `face in ${this.faceTime.toFixed(2)} s: ${this.scored}`;
      }
    }
    return best === -Infinity ? BLOCKED : best;
  }

  /**
   * Letting go at P with velocity V (plus `boost` along it) `time` seconds from now: how fast that
   * gets it along the course (m/s, over the swing and a short flight after it), less what it costs
   * to end up off the middle of the street, pointing away from the course, or heading for a wall.
   */
  private score(sim: Simulation, P: Vec3, V: Vec3, boost: number, time: number): number {
    const s = sim.snapshot;
    const up = s.up;
    const speed = Math.sqrt(dot(V, V));
    const k = speed > 0.5 ? (speed + boost) / speed : 1;
    // Where the flight after letting go reaches, falling.
    const F = FLIGHT;
    this.tmp.x = P.x + V.x * k * F - up.x * 10 * F * F - s.position.x;
    this.tmp.y = P.y + V.y * k * F - up.y * 10 * F * F - s.position.y;
    this.tmp.z = P.z + V.z * k * F - up.z * 10 * F * F - s.position.z;
    const progress = dot(this.tmp, this.tracker.tangent);
    cross(this.courseLeft, up, this.tracker.tangent);
    const offset = this.tracker.offset + dot(this.tmp, this.courseLeft);
    // Heading against the way the course goes from there.
    this.tracker.pointAhead(Math.max(0, progress) + lookAhead(speed), this.goal2);
    sub(this.dir, this.goal2, P);
    projectOnPlane(this.dir, this.dir, up);
    normalize(this.dir, this.dir);
    projectOnPlane(this.vh, V, up);
    normalize(this.vh, this.vh);
    const signed = signedAngle(this.vh, this.dir, up) / DEG;
    const off = Math.max(0, Math.abs(offset) - OFFSET_FREE) / OFFSET_SCALE;
    let score = progress / (time + F) / 10 - Math.abs(signed) / ANGLE_SCALE - off * off;
    // A wall along the flight: the sooner, the worse.
    const wall = this.wallTime(sim, P, V, WALL_LOOK);
    if (wall < WALL_LOOK) score -= WALL_COST * (1 - wall / WALL_LOOK);
    if (this.log) this.scored = `err ${signed.toFixed(0)} v ${(speed + boost).toFixed(1)} off ${offset.toFixed(1)} rate ${(progress / (time + F)).toFixed(1)}${wall < WALL_LOOK ? ` wall in ${wall.toFixed(2)} s` : ''}`;
    return score;
  }

  /** Seconds of travel along `v` from `p` to a wall (not the street or a roof under it), or Infinity. */
  private wallTime(sim: Simulation, p: Vec3, v: Vec3, seconds: number): number {
    const speed = Math.sqrt(dot(v, v));
    if (speed < 1) return Infinity;
    this.ray.x = v.x / speed;
    this.ray.y = v.y / speed;
    this.ray.z = v.z / speed;
    if (!sim.world.raycast(p, this.ray, speed * seconds, this.hit)) return Infinity;
    if (this.hit.surface === 'ground' || this.hit.surface === 'water' || this.hit.surface === 'roof') return Infinity;
    return this.hit.distance / speed;
  }

  /**
   * A player's read of a marker: roughly where a swing from it goes. A plain pendulum from the
   * anchor pulled part of the way toward the line of travel (swings feel like that: the assist's
   * pivot shift), its line no longer than clears the street, reeled in at once if it is longer
   * (the reel brings the hero up to the reel's cap), the speed toward the anchor carried into the
   * arc. Coarse steps and a ray along each piece of the arc. It finds the moments to let go at: a
   * few swing angles in the release window (`slot*`), and facing the course best before the swing
   * tops out (`face*`). False if the arc runs into something before the first of them.
   */
  private predict(sim: Simulation, anchor: Vec3): boolean {
    const s = sim.snapshot;
    const T = sim.tuning;
    const up = s.up;
    const x = this.x;
    const v = this.u;
    const pivot = this.pivot;
    this.faceTime = -1;
    this.turnRound = Math.abs(this.err) > TURN_ROUND;
    // The angles to let go at: the window's start, the perfect zone's start, its middle and its end.
    this.slotTheta[0] = T.windowMin + 1;
    this.slotTheta[1] = T.perfectMin + 1;
    this.slotTheta[2] = sweetSpot(T);
    this.slotTheta[3] = T.perfectMax - 1;
    for (let k = 0; k < SLOTS; k++) this.slotTime[k] = -1;
    sub(this.tmp, anchor, s.position);
    const reach = Math.sqrt(dot(this.tmp, this.tmp));
    const a = dot(this.tmp, this.fwd);
    const h = dot(this.tmp, up);
    const k = T.pivotShift;
    pivot.x = anchor.x - (this.tmp.x - this.fwd.x * a - up.x * h) * k;
    pivot.y = anchor.y - (this.tmp.y - this.fwd.y * a - up.y * h) * k;
    pivot.z = anchor.z - (this.tmp.z - this.fwd.z * a - up.z * h) * k;
    sub(this.r, s.position, pivot);
    const L0 = Math.sqrt(dot(this.r, this.r));
    if (L0 < 1) return false;
    normalize(this.r, this.r);
    sim.world.groundAt(pivot, this.ground);
    let L = Math.min(L0, Math.sqrt(dot(pivot, pivot)) - this.ground.radius - T.clearance);
    if (s.supported) L = Math.min(L, L0 * T.liftOffReel);
    L = Math.max(L, Math.min(L0, T.minLength));
    x.x = pivot.x + this.r.x * L;
    x.y = pivot.y + this.r.y * L;
    x.z = pivot.z + this.r.z * L;
    v.x = s.velocity.x;
    v.y = s.velocity.y;
    v.z = s.velocity.z;
    if (s.supported) {
      v.x += up.x * T.liftOffJump;
      v.y += up.y * T.liftOffJump;
      v.z += up.z * T.liftOffJump;
    }
    // The carry (Player.carryIntoSwing): speed toward the anchor turns into speed along the arc, the
    // way the hero was heading. All of it after a reel-in (whose pull the reel's cap limits); less
    // of it for a line that lands while the hero is still climbing (DESIGN §6, firing on the way
    // down is a skill).
    let speed = Math.sqrt(dot(v, v));
    const vr = dot(v, this.r);
    const reeled = L < L0 - 0.05;
    let pull = Math.max(0, -vr);
    let keep = 0;
    if (reeled) {
      pull = T.reelSpeed;
      speed = Math.max(speed, Math.min(Math.sqrt(speed * speed + pull * pull), T.reelCap));
    } else if (vr < 0) {
      const rising = clamp(dot(v, up) / T.carryRiseSpeed, 0, 1);
      keep = vr * (1 - T.attachCarry * (1 - rising * (1 - T.carryWhenRising)));
    }
    if (reeled || vr < 0) {
      v.x -= this.r.x * vr;
      v.y -= this.r.y * vr;
      v.z -= this.r.z * vr;
      projectOnPlane(this.tmp, this.fwd, this.r);
      v.x += this.tmp.x * pull;
      v.y += this.tmp.y * pull;
      v.z += this.tmp.z * pull;
      if (normalize(v, v) < 1e-6) copy(v, this.tmp);
      const along = Math.sqrt(Math.max(0, speed * speed - keep * keep));
      v.x = v.x * along + this.r.x * keep;
      v.y = v.y * along + this.r.y * keep;
      v.z = v.z * along + this.r.z * keep;
    }

    // Before the arc: the line's flight out to the anchor, and the reel-in.
    const lead = reach / T.lineSpeed + Math.max(0, L0 - L) / T.reelSpeed;
    const g = T.gravity * PREDICT_DT;
    const drag = dragCoefficient(T) * PREDICT_DT;
    const cap = T.swingSoftCap * (1 + s.flowLevel * T.flowCapBonus);
    let bestAngle = Infinity;
    let rose = false;
    copy(this.checkpoint, x);
    for (let i = 1; i <= PREDICT_STEPS; i++) {
      // Gravity, drag, and the pump below the pivot (DESIGN §3.3), as the swing feels.
      const sp = Math.sqrt(dot(v, v));
      sub(this.r, x, pivot);
      const below = -dot(this.r, up) / L;
      const push = below > 0 && sp > 1 ? (T.pump * below * clamp((cap - sp) / T.capBand, 0, 1) * PREDICT_DT) / sp : 0;
      const keep = 1 - drag * sp + push;
      v.x = v.x * keep - up.x * g;
      v.y = v.y * keep - up.y * g;
      v.z = v.z * keep - up.z * g;
      x.x += v.x * PREDICT_DT;
      x.y += v.y * PREDICT_DT;
      x.z += v.z * PREDICT_DT;
      sub(this.r, x, pivot);
      const d = Math.sqrt(dot(this.r, this.r));
      if (d > L) {
        x.x = pivot.x + (this.r.x * L) / d;
        x.y = pivot.y + (this.r.y * L) / d;
        x.z = pivot.z + (this.r.z * L) / d;
        const out = dot(v, this.r) / d;
        if (out > 0) {
          v.x -= (this.r.x / d) * out;
          v.y -= (this.r.y / d) * out;
          v.z -= (this.r.z / d) * out;
        }
      }
      const vu = dot(v, up);
      const cosTheta = -dot(this.r, up) / d;
      // The top of the swing: rising then falling on a taut line. (A line that lands while the hero
      // is still climbing hangs slack while it rises and falls; the swing starts when it catches.)
      const taut = d >= L - 0.05;
      const topped = rose && vu < 0 && taut;
      if (vu > 0 && taut) rose = true;
      if (i % PREDICT_RAY_EVERY === 0 || topped || i === PREDICT_STEPS) {
        if (this.blocked(sim, this.checkpoint, x)) return this.slotTime[0] >= 0 || this.faceTime >= 0;
        copy(this.checkpoint, x);
      }
      // Facing well away from the course, a held line is a turn round the anchor: follow it on past
      // the top of the swing (a tetherball). Otherwise the read ends there.
      if (topped && !this.turnRound) break;
      // Facing the course: the angle between the motion and the way the course goes.
      projectOnPlane(this.vh, v, up);
      if (normalize(this.vh, this.vh) > 2) {
        const angle = Math.abs(signedAngle(this.vh, this.desired, up));
        if (angle < bestAngle - 1e-3) {
          bestAngle = angle;
          copy(this.faceP, x);
          copy(this.faceV, v);
          this.faceTime = lead + i * PREDICT_DT;
          this.faceTheta = vu > 0 ? Math.acos(clamp(cosTheta, -1, 1)) / DEG : 0;
        }
      }
      if (vu > 0 && taut && i * PREDICT_DT >= T.minSwingTime) {
        const theta = Math.acos(clamp(cosTheta, -1, 1)) / DEG;
        for (let k = 0; k < SLOTS; k++) {
          if (this.slotTime[k] >= 0 || theta < this.slotTheta[k]) continue;
          copy(this.slotP[k], x);
          copy(this.slotV[k], v);
          this.slotTime[k] = lead + i * PREDICT_DT;
        }
      }
    }
    return true;
  }

  /** Something solid (not the street) between two points of a predicted path. */
  private blocked(sim: Simulation, a: Vec3, b: Vec3): boolean {
    sub(this.dir, b, a);
    const d = normalize(this.dir, this.dir);
    if (d < 0.1) return false;
    if (!sim.world.raycast(a, this.dir, d, this.hit)) return false;
    return this.hit.surface !== 'ground' && this.hit.surface !== 'water';
  }

  // --- Acting --------------------------------------------------------------------------------

  /** Decide a press: it lands after the reaction time (`together`: at the same time as the other hand). */
  private press(sim: Simulation, hand: Hand, plan: Plan, how: Release, together = false): void {
    const at = together ? this.duePress[this.other(hand)] : sim.time + this.reaction();
    if (at <= sim.time + 1e-9) this.pressNow(sim, hand, plan, how);
    else {
      this.duePress[hand] = at;
      this.duePlan[hand] = plan;
      this.dueHow[hand] = how;
    }
  }

  private pressNow(sim: Simulation, hand: Hand, plan: Plan, how: Release): void {
    if (this.pressedAt[hand] >= 0) return;
    press(sim, hand);
    const t = sim.time;
    this.pressedAt[hand] = t;
    this.plan[hand] = plan;
    this.release[hand] = how;
    this.attachedAt[hand] = -1;
    this.thetaMax[hand] = -90;
    this.errMin[hand] = 180;
    if (plan === 'zip') {
      this.dueRelease[hand] = t + 0.08;
      this.lastZip = t;
    } else if (plan === 'sling') this.dueRelease[hand] = t + 0.5;
  }

  /** Decide a release: it lands after the reaction time. */
  private letGoSoon(sim: Simulation, hand: Hand): void {
    if (this.dueRelease[hand] >= 0) return;
    const at = sim.time + this.reaction();
    if (at <= sim.time + 1e-9) this.letGo(sim, hand);
    else this.dueRelease[hand] = at;
  }

  private letGo(sim: Simulation, hand: Hand): void {
    if (this.pressedAt[hand] < 0) return;
    if (this.log && this.plan[hand] === 'swing') {
      const s = sim.snapshot;
      const swing = this.attachedAt[hand] >= 0 ? sim.time - this.attachedAt[hand] : -1;
      this.log(`${sim.time.toFixed(2)} let go ${hand} after ${swing.toFixed(2)} s: err ${this.err.toFixed(0)} v ${s.speed.toFixed(1)} off ${this.tracker.offset.toFixed(1)} θ ${(s.swingAngle / DEG).toFixed(0)} (expected ${this.expect[hand]})`);
    }
    release(sim, hand);
    this.pressedAt[hand] = -1;
    this.attachedAt[hand] = -1;
    if (this.plan[hand] === 'swing') this.lastSide = hand;
  }

  /** 0, 1 or 2 steps. */
  private reaction(): number {
    return Math.floor(this.rng.next() * 3) * SIM_DT;
  }

  private other(hand: Hand): Hand {
    return hand === 'left' ? 'right' : 'left';
  }
}

const HANDS: readonly Hand[] = ['left', 'right'];
/** The skilled bot steers for a point this far along the course (m), further the faster it goes. */
function lookAhead(speed: number): number {
  return clamp(22 + 0.7 * speed, 25, 55);
}
/** The middle of the perfect zone (deg): the best release. */
function sweetSpot(T: Tuning): number {
  return (T.perfectMin + T.perfectMax) / 2;
}
/** The share of the release boost a release at swing angle θ (deg) earns (Player.releaseLine). */
function releaseQuality(T: Tuning, theta: number): number {
  if (theta >= T.windowMin && theta <= T.windowMax) {
    const centre = (T.windowMin + T.windowMax) / 2;
    const half = (T.windowMax - T.windowMin) / 2;
    return 0.25 + 0.75 * (1 - Math.abs(theta - centre) / half);
  }
  return T.boostFloor > 0 && theta > 0 ? T.boostFloor : 0;
}
/** Release angles the skilled bot weighs on each swing. */
const SLOTS = 4;
/** What a perfect release is worth to the skilled bot beyond its boost (the flow it brings). */
const PERFECT_BONUS = 1.0;
/** A rating loses one point per this many degrees between the heading and the course after letting go. */
const ANGLE_SCALE = 30;
/** Two markers rated within this of each other are as good: alternate. */
const ALTERNATE_MARGIN = 0.3;
/** A marker rated below this is not worth a line while there is height to wait for a better one. */
const FIRE_SCORE = 0.5;
/** Holding on to face the course must rate this much better than letting go in the sweet spot. */
const FACE_MARGIN = 0.8;
/** The rating of a marker whose swing runs into something. */
const BLOCKED = -20;
/** With every swing blocked, the bot holds off this long (s) before taking the best of them. */
const BLOCKED_WAIT = 1;
/** Above this (m), falling with nothing in the way, the skilled bot dives before the next line. */
const DIVE_FROM = 45;
/**
 * A slingshot: the course within SLING_ERR (deg), below SLING_HIGH (m), the gap at least
 * SLING_AHEAD (m) ahead and rising no more than SLING_STEEP times that.
 */
const SLING_ERR = 15;
const SLING_HIGH = 34;
const SLING_AHEAD = 14;
const SLING_STEEP = 1.8;
/** …and no further to the side of the course than this times its distance ahead. */
const SLING_SIDE = 0.25;
/** The flight after letting go that a marker's rating includes (s). */
const FLIGHT = 0.6;
/** Off the course's line by more than this (m), a rating starts to pay for it, by OFFSET_SCALE. */
const OFFSET_FREE = 4;
const OFFSET_SCALE = 5;
/** A wall within this much flight after letting go (s) costs up to WALL_COST, the sooner the more. */
const WALL_LOOK = 0.9;
const WALL_COST = 8;
/** Holding on to face the course is considered when the course is this far off (deg). */
const FACE_TURN = 25;
/** Facing further than this from the course (deg), the bot reads a held line as a turn round its anchor. */
const TURN_ROUND = 90;
/** On the ground, the course this far to a side with no marker (deg): the bot turns by holding that side. */
const GROUND_TURN = 25;
/** Slower than this on the ground counts as standing still (m/s). */
const STILL = 3;
/** On the ground it waits this long (s) for a good lift-off before taking the best there is. */
const GROUND_WAIT = 3;
/** Climbing faster than this (m/s), the skilled bot waits before the next line. */
const CLIMB_WAIT = 4;
/** Zips fix a line low down (m); higher up, a swing or the fall does it. */
const ZIP_BELOW = 22;
/** A zip must rate this much better than the best swing to be worth it; and no sooner than ZIP_GAP (s) after the last. */
const ZIP_MARGIN = 0.4;
const ZIP_GAP = 0.45;
/** From a tap to the pull (s): the press, the line's flight and the tap's release. */
const ZIP_TIME = 0.12;
/** After a zip the skilled bot looks again only once the pull has happened (s). */
const ZIP_SETTLE = 0.2;
/** A swing that has turned it this far past the course (deg) is let go at once. */
const OVERTURN = 12;
/** Waiting for a better marker costs this much of a rating: the next line comes lower and later. */
const WAIT_COST = 0.3;
/** The swing read: step (s), most steps, and a ray along the arc every so many steps. */
const PREDICT_DT = 1 / 30;
const PREDICT_STEPS = 90;
const PREDICT_RAY_EVERY = 5;

// ---------------------------------------------------------------------------------------------
// Running a bot and measuring it

export interface BotMetrics {
  bot: string;
  assist: AssistLevel;
  seconds: number;
  meanSpeed: number;
  maxSpeed: number;
  /** Share of the time on a street, roof or the sea (running, rolling, stumbling there, perched). */
  groundedFraction: number;
  stumbles: number;
  /** Path length (m). */
  distance: number;
  /** Laps of the course (skilled bot) — 0 without a course. */
  laps: number;
  /** Progress along the course divided by time (m/s) — 0 without a course. */
  courseSpeed: number;
  releases: number;
  boosted: number;
  perfects: number;
  zips: number;
  slingshots: number;
  wallruns: number;
  fizzles: number;
  respawns: number;
  meanFlow: number;
  /** Seconds at each flow level. */
  flowLevelTime: [number, number, number, number];
}

export interface RunOptions {
  seconds: number;
  assist?: AssistLevel;
  spawn: { position: Vec3; heading: Vec3 };
  /** Called after every step, e.g. for invariant checks. */
  onStep?: (sim: Simulation) => void;
  /**
   * Where the run counts: out of bounds for `outOfBoundsTime` the bot is put back at the spawn
   * (counted in `respawns`). On the stand-in world a masher can wander off the city belt into
   * empty countryside, which measures the stand-in rather than the movement.
   */
  inBounds?: (p: Vec3) => boolean;
  outOfBoundsTime?: number;
  /** Overrides on top of the assist profile (for tuning sweeps). */
  tune?: Partial<Tuning>;
}

/** The stand-in world's built-up city: inside the outer avenues and outside the park district. */
export function standInCityBounds(p: Vec3): boolean {
  const c = localToChart(p.x, p.y, p.z, BOUNDS_TMP);
  return Math.abs(c.z) < 315 && !(c.x > 2199 && c.x < 2932);
}
const BOUNDS_TMP = v3();

export function runBot(world: WorldQuery, bot: Bot, o: RunOptions): BotMetrics {
  const assist = o.assist ?? 'standard';
  const sim = new Simulation(world, { assist, spawn: o.spawn });
  if (o.tune) Object.assign(sim.tuning, o.tune);
  const steps = Math.round(o.seconds / SIM_DT);
  const m: BotMetrics = {
    bot: bot.name,
    assist,
    seconds: o.seconds,
    meanSpeed: 0,
    maxSpeed: 0,
    groundedFraction: 0,
    stumbles: 0,
    distance: 0,
    laps: 0,
    courseSpeed: 0,
    releases: 0,
    boosted: 0,
    perfects: 0,
    zips: 0,
    slingshots: 0,
    wallruns: 0,
    fizzles: 0,
    respawns: 0,
    meanFlow: 0,
    flowLevelTime: [0, 0, 0, 0],
  };
  let speedSum = 0;
  let grounded = 0;
  let flowSum = 0;
  const last = v3(o.spawn.position.x, o.spawn.position.y, o.spawn.position.z);
  let outside = 0;
  for (let i = 0; i < steps; i++) {
    bot.act(sim);
    sim.step();
    if (o.inBounds) {
      outside = o.inBounds(sim.player.p) ? 0 : outside + SIM_DT;
      if (outside > (o.outOfBoundsTime ?? 3)) {
        for (const hand of ['left', 'right'] as const) if (sim.player.handDown(hand)) release(sim, hand);
        sim.spawn(o.spawn.position, o.spawn.heading);
        m.respawns++;
        outside = 0;
        last.x = o.spawn.position.x;
        last.y = o.spawn.position.y;
        last.z = o.spawn.position.z;
      }
    }
    const s = sim.snapshot;
    speedSum += s.speed;
    if (s.speed > m.maxSpeed) m.maxSpeed = s.speed;
    if (sim.extras.supported && s.mode !== 'swinging' && s.mode !== 'wallrun') grounded++;
    flowSum += s.flow;
    m.flowLevelTime[s.flowLevel] += SIM_DT;
    m.distance += Math.hypot(s.position.x - last.x, s.position.y - last.y, s.position.z - last.z);
    last.x = s.position.x;
    last.y = s.position.y;
    last.z = s.position.z;
    for (const e of sim.events) {
      if (e.type === 'stumble') m.stumbles++;
      else if (e.type === 'lineReleased') {
        m.releases++;
        if (e.boost > 0) m.boosted++;
        if (e.perfect) m.perfects++;
      } else if (e.type === 'zip') m.zips++;
      else if (e.type === 'slingshotLaunched') m.slingshots++;
      else if (e.type === 'wallrunStart') m.wallruns++;
      else if (e.type === 'lineFizzled') m.fizzles++;
    }
    sim.clearEvents();
    o.onStep?.(sim);
  }
  m.meanSpeed = speedSum / steps;
  m.groundedFraction = grounded / steps;
  m.meanFlow = flowSum / steps;
  if (bot instanceof SkilledBot) {
    m.laps = bot.tracker.laps;
    m.courseSpeed = bot.tracker.progress / o.seconds;
  }
  return m;
}

/** A start on the ground at chart (x, z), facing east along the avenue. */
export function chartSpawn(x: number, z: number, height = 1): { position: Vec3; heading: Vec3 } {
  const position = chartToLocal(x, height, z, v3());
  const east = chartToLocal(x + 1, height, z, v3());
  sub(east, east, position);
  normalize(east, east);
  return { position, heading: east };
}

/** Chart x of a planet-local point, unwrapped near `near` (for progress along an avenue). */
export function chartXNear(p: Vec3, near: number): number {
  const c = localToChart(p.x, p.y, p.z, v3());
  return near + deltaX(c.x, near);
}
