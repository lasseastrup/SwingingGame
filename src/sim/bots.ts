/**
 * Bot players for playtesting the movement headless (DESIGN §6, PLAN §4 D).
 *
 * - **Masher**: a random side, held for a random time, then a random gap. It never looks at the
 *   screen: this is what the assists alone make of nonsense input.
 * - **Skilled**: follows a course of waypoints. It picks the side whose swing turns it toward the
 *   next waypoint (or alternates on a straight), releases in the sweet spot, holds a line longer
 *   to turn, zips when it is low and falling, slingshots on straights and lets itself fall from
 *   height before catching a swing.
 *
 * Both drive the simulation only through its input (`pushInput`), like a player, and see only
 * what a player sees: the snapshot (markers, swing angle, speed, mode).
 */
import type { Hand, PlayerSnapshot } from '../contracts/game';
import type { Vec3, WorldQuery } from '../contracts/world';
import { newRayHit } from '../contracts/world';
import { Rng } from '../core/rng';
import { chartToLocal, deltaX, localToChart } from '../world/chart';
import { SIM_DT, Simulation } from './simulation';
import type { AssistLevel } from '../contracts/game';
import type { Tuning } from './tuning';
import { DEG, cross, dot, normalize, projectOnPlane, signedAngle, sub, v3 } from './vec';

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
 * which is 730 m of open ground with nothing to swing from (the real city's park is two blocks).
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

/** Once round the planet along the central avenue, through every district (for information). */
export const AVENUE_LAP: [number, number][] = Array.from({ length: 12 }, (_, i) => [i * 366.5 + 50, 0] as [number, number]);

/** Tracks progress along a course and finds the point to steer for (pure pursuit). */
export class CourseTracker {
  segment = 0;
  /** Distance along the loop, counting laps (m). */
  progress = 0;
  /** Signed distance of the hero from the course line, positive to its left (m). */
  offset = 0;
  private best = 0;
  private along = 0;
  private readonly q = v3();

  constructor(readonly course: Course) {}

  /** Update from the hero's position. */
  update(p: Vec3): void {
    const c = this.course;
    const n = c.points.length;
    // Project onto the current segment and the next; move on once the next is the nearer.
    this.project(this.segment, p);
    const d0 = this.lastDistance;
    const t0 = this.lastT;
    const next = (this.segment + 1) % n;
    this.project(next, p);
    if (this.lastDistance < d0 && this.lastT > 0) {
      this.segment = next;
    } else {
      this.project(this.segment, p);
      this.lastT = t0;
    }
    const segStart = c.cumulative[this.segment];
    const segLen = this.segmentLength(this.segment);
    this.along = segStart + this.lastT * segLen;
    const lap = Math.floor(this.best / c.length);
    let prog = lap * c.length + this.along;
    if (prog < this.best - c.length / 2) prog += c.length;
    if (prog > this.best) this.best = prog;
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
    let t = ((q.x - a.x) * abx + (q.y - a.y) * aby + (q.z - a.z) * abz) / l2;
    t = Math.max(0, Math.min(1, t));
    const dx = q.x - (a.x + abx * t), dy = q.y - (a.y + aby * t), dz = q.z - (a.z + abz * t);
    this.lastT = t;
    this.lastDistance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // Side: left of the segment direction is up × along.
    const ux = q.x / ra, uy = q.y / ra, uz = q.z / ra;
    const lx = uy * abz - uz * aby, ly = uz * abx - ux * abz, lz = ux * aby - uy * abx;
    this.offset = (dx * lx + dy * ly + dz * lz) >= 0 ? this.lastDistance : -this.lastDistance;
  }
}

// ---------------------------------------------------------------------------------------------
// Skilled

export interface SkilledOptions {
  course: Course;
  /** Use slingshots on straights. */
  slingshots?: boolean;
  /** Use double swings on straights. */
  doubles?: boolean;
  seed?: number;
}

/**
 * The skilled bot. Every hand it holds is let go by its own rules; it presses only when no hand is
 * held (plus the second press of a double swing, scheduled when the first goes out).
 */
export class SkilledBot implements Bot {
  readonly name = 'skilled';
  readonly tracker: CourseTracker;
  private readonly slingshots: boolean;
  private readonly doubles: boolean;
  /** When each hand was pressed, or −1 when the bot is not holding it. */
  private readonly pressedAt = { left: -1, right: -1 };
  /** Release this hand at this time (taps and slingshots), or −1. */
  private readonly releaseAt = { left: -1, right: -1 };
  /** The second press of a double swing: which hand and when. */
  private secondHand: Hand | null = null;
  private secondAt = -1;
  private lastSide: Hand = 'left';
  private releasedAt = -10;
  private dudAt = -10;
  private prevTheta = 0;
  private readonly goal = v3();
  private readonly desired = v3();
  private readonly fwd = v3();
  private readonly tmp = v3();
  private readonly ray = v3();
  private readonly wallNormal = v3();
  private readonly hit = newRayHit();

  constructor(o: SkilledOptions) {
    this.tracker = new CourseTracker(o.course);
    this.slingshots = o.slingshots ?? true;
    this.doubles = o.doubles ?? true;
  }

  act(sim: Simulation): void {
    const s = sim.snapshot;
    const t = sim.time;
    const T = sim.tuning;
    const up = s.up;
    this.tracker.update(s.position);
    // Pure pursuit: steer for a point on the course a little ahead.
    this.tracker.pointAhead(35 + s.speed * 0.8, this.goal);
    sub(this.desired, this.goal, s.position);
    projectOnPlane(this.desired, this.desired, up);
    normalize(this.desired, this.desired);
    projectOnPlane(this.fwd, s.velocity, up);
    if (normalize(this.fwd, this.fwd) < 2) {
      projectOnPlane(this.fwd, s.heading, up);
      normalize(this.fwd, this.fwd);
    }
    // Positive: the course is to the left.
    const err = signedAngle(this.fwd, this.desired, up) / DEG;
    const theta = s.swingAngle / DEG;
    const peaked = theta > 0 && theta < this.prevTheta - 0.5;
    this.prevTheta = theta;
    // Eyes: is a wall coming up within half a second along the way we are going? (A player sees it.)
    const wallAhead = this.lookAhead(sim, 0.5);

    // Scheduled presses and releases.
    if (this.secondHand && t >= this.secondAt) {
      if (this.valid(s, this.secondHand)) this.press(sim, this.secondHand, t);
      this.secondHand = null;
    }
    for (const hand of HANDS) {
      if (this.releaseAt[hand] >= 0 && t >= this.releaseAt[hand]) {
        this.releaseAt[hand] = -1;
        this.letGo(sim, hand, t);
      }
    }

    // Let go of held lines by their own rules.
    const heldL = this.pressedAt.left >= 0;
    const heldR = this.pressedAt.right >= 0;
    for (const hand of HANDS) {
      const pressed = this.pressedAt[hand];
      if (pressed < 0 || this.releaseAt[hand] >= 0) continue;
      const held = t - pressed;
      if (held < T.tapTime + 0.04) continue; // never a tap by accident
      const rope = hand === 'left' ? s.left : s.right;
      if (!rope.active) {
        this.letGo(sim, hand, t); // the line is gone: a stumble, a slingshot that let go
        continue;
      }
      if (rope.phase !== 'attached') continue;
      const other: Hand = hand === 'left' ? 'right' : 'left';
      const otherRope = other === 'left' ? s.left : s.right;
      const otherHeld = other === 'left' ? heldL : heldR;
      const sweet = held > T.minSwingTime + 0.02 && theta >= (T.perfectMin + T.perfectMax) / 2 - 2;
      const bad = peaked || wallAhead || theta > T.windowMax || (s.mode === 'wallrun' && held > 0.25) || held > 2.6 || s.mode === 'stumbling' || (held > 0.6 && s.speed < 6);
      if (held > 0.6 && s.speed < 6) this.dudAt = t;
      if (otherHeld && (this.secondHand === other || (otherRope.active && otherRope.phase === 'flying'))) continue; // a double in the making
      if (otherHeld && otherRope.active) {
        // Double swing: steer by letting go of the off side a little early, else both in the sweet spot.
        const offSide: Hand | null = err > STEER_DEADBAND ? 'right' : err < -STEER_DEADBAND ? 'left' : null;
        if (hand === offSide && theta >= 12) this.letGo(sim, hand, t);
        else if (sweet || bad) this.letGo(sim, hand, t);
        continue;
      }
      // Single line: it turns us toward its side; let go when facing the course (DESIGN §4), in the
      // sweet spot if the turn is done by then.
      const turning = hand === 'left' ? err : -err;
      const settled = held > 0.3;
      if (bad || (settled && turning < 3 && theta >= T.windowMin) || (sweet && turning < 10) || (settled && turning < -8)) this.letGo(sim, hand, t);
    }
    if (this.pressedAt.left >= 0 || this.pressedAt.right >= 0 || this.secondHand) return;

    // Nothing held: decide the next move.
    const grounded = s.mode === 'running' || s.mode === 'rolling' || s.mode === 'waterRun' || s.mode === 'perched';
    const sinceRelease = t - this.releasedAt;
    if (s.mode === 'stumbling') return;
    if (s.mode === 'wallrun') {
      this.press(sim, this.awayFromWall(s), t); // kick off the wall
      return;
    }
    if (grounded) {
      const side: Hand = Math.abs(err) > 10 ? (err > 0 ? 'left' : 'right') : this.lastSide === 'left' ? 'right' : 'left';
      const pick = this.valid(s, side) ? side : side === 'left' ? 'right' : 'left';
      if (this.valid(s, pick) || s.mode === 'perched') this.press(sim, pick, t); // a perch press is a leap
      return;
    }
    const vu = dot(s.velocity, up);
    const altitude = sim.extras.altitude;
    if (t - this.dudAt < 1.2) return; // hung still last time: drop clear first
    if (vu > 1 && sinceRelease < 0.7 && altitude > 6) return; // let the release carry us up
    if (altitude > 40 && vu < 0 && s.speed < 42 && sinceRelease < 2.5) return; // dive for speed

    if (
      this.slingshots &&
      s.slingshotCooldown <= 0 &&
      Math.abs(err) < 10 &&
      s.speed < 34 &&
      altitude < 35 &&
      this.ahead(s, 'left', 10) &&
      this.ahead(s, 'right', 10)
    ) {
      this.press(sim, 'left', t);
      this.press(sim, 'right', t);
      this.releaseAt.left = this.releaseAt.right = t + 0.5;
      return;
    }
    // Low and dropping with nothing good ahead: zip for height.
    if (altitude < 5 && vu < -8) {
      const side: Hand = err >= 0 ? 'left' : 'right';
      if (this.valid(s, side) && !this.ahead(s, side, 12)) {
        this.press(sim, side, t);
        this.releaseAt[side] = t + 0.08;
        return;
      }
    }
    if (wallAhead) {
      // Swing away from the wall in front.
      cross(this.tmp, up, this.fwd); // left
      const away: Hand = dot(this.tmp, this.wallNormal) > 0 ? 'left' : 'right';
      if (this.valid(s, away)) this.press(sim, away, t);
      return;
    }
    if (Math.abs(err) > 20 || !this.doubles || !this.valid(s, 'left') || !this.valid(s, 'right')) {
      let side: Hand = Math.abs(err) > 6 ? (err > 0 ? 'left' : 'right') : this.lastSide === 'left' ? 'right' : 'left';
      if (!this.valid(s, side)) side = side === 'left' ? 'right' : 'left';
      if (this.valid(s, side)) this.press(sim, side, t);
      return;
    }
    // On a straight: a double swing, the steady way down an avenue (DESIGN §3.6).
    const first: Hand = this.lastSide === 'left' ? 'right' : 'left';
    this.press(sim, first, t);
    this.secondHand = first === 'left' ? 'right' : 'left';
    this.secondAt = t + 0.15;
  }

  private press(sim: Simulation, hand: Hand, t: number): void {
    if (this.pressedAt[hand] >= 0) return;
    press(sim, hand);
    this.pressedAt[hand] = t;
    this.prevTheta = -90;
  }

  private letGo(sim: Simulation, hand: Hand, t: number): void {
    if (this.pressedAt[hand] < 0) return;
    release(sim, hand);
    this.pressedAt[hand] = -1;
    this.lastSide = hand;
    this.releasedAt = t;
  }

  /** A wall (not the ground) within `seconds` of travel straight ahead; its normal is kept. */
  private lookAhead(sim: Simulation, seconds: number): boolean {
    const v = sim.snapshot.velocity;
    const speed = Math.sqrt(dot(v, v));
    if (speed < 3) return false;
    this.ray.x = v.x / speed;
    this.ray.y = v.y / speed;
    this.ray.z = v.z / speed;
    if (!sim.world.raycast(sim.snapshot.position, this.ray, Math.max(4, speed * seconds), this.hit)) return false;
    if (this.hit.surface === 'ground' || this.hit.surface === 'water' || this.hit.surface === 'roof') return false;
    // Only walls we would hit fairly square: glancing ones are wall-runs.
    if (-dot(this.ray, this.hit.normal) < 0.5) return false;
    this.wallNormal.x = this.hit.normal.x;
    this.wallNormal.y = this.hit.normal.y;
    this.wallNormal.z = this.hit.normal.z;
    return true;
  }

  private awayFromWall(s: PlayerSnapshot): Hand {
    // The contact normal points out of the wall; the hand on that side is away from it.
    cross(this.tmp, s.up, this.fwd); // left
    return dot(this.tmp, s.contactNormal) > 0 ? 'left' : 'right';
  }

  private valid(s: PlayerSnapshot, hand: Hand): boolean {
    return (hand === 'left' ? s.targetLeft : s.targetRight).valid;
  }

  /** The hand's marker is valid and at least `minAhead` metres ahead along the desired direction. */
  private ahead(s: PlayerSnapshot, hand: Hand, minAhead: number): boolean {
    const target = hand === 'left' ? s.targetLeft : s.targetRight;
    if (!target.valid) return false;
    sub(this.tmp, target.point, s.position);
    return dot(this.tmp, this.desired) > minAhead;
  }
}

const HANDS: readonly Hand[] = ['left', 'right'];
/**
 * The skilled bot steers only when the course is clearly off to one side (deg): a swing takes a
 * second or two to change the heading, and steering at every small error makes it oscillate.
 */
const STEER_DEADBAND = 12;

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
