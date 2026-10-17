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
import { Rng } from '../core/rng';
import { chartToLocal, deltaX, localToChart } from '../world/chart';
import { SIM_DT, Simulation } from './simulation';
import type { AssistLevel } from '../contracts/game';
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

/** A course from chart (x, z) waypoints (closed: the last point leads back to the first). */
export function courseFromChart(name: string, chart: [number, number][]): Course {
  const points = chart.map(([x, z]) => chartToLocal(x, 0, z, v3()));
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

type SkilledState = 'free' | 'single' | 'double' | 'sling' | 'tap';

export class SkilledBot implements Bot {
  readonly name = 'skilled';
  readonly tracker: CourseTracker;
  private readonly slingshots: boolean;
  private readonly doubles: boolean;
  private state: SkilledState = 'free';
  private side: Hand = 'left';
  private lastSide: Hand = 'left';
  private pressedAt = 0;
  private secondAt = -1;
  private secondPressedAt = -1;
  private releaseAt = 0;
  private releasedAt = -10;
  /** When a swing last died on us (hanging still): drop for a while before the next line. */
  private dudAt = -10;
  private prevTheta = 0;
  private readonly goal = v3();
  private readonly desired = v3();
  private readonly fwd = v3();
  private readonly tmp = v3();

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
    const grounded = s.mode === 'running' || s.mode === 'rolling' || s.mode === 'waterRun' || s.mode === 'perched';

    switch (this.state) {
      case 'tap':
      case 'sling':
        if (t >= this.releaseAt) {
          if (this.state === 'sling') release(sim, 'left');
          if (this.state === 'sling') release(sim, 'right');
          else release(sim, this.side);
          this.state = 'free';
          this.releasedAt = t;
        }
        return;
      case 'single':
      case 'double': {
        const other: Hand = this.side === 'left' ? 'right' : 'left';
        if (this.state === 'double' && this.secondAt >= 0 && t >= this.secondAt) {
          this.secondAt = -1;
          this.secondPressedAt = t;
          if (this.valid(s, other)) press(sim, other);
          else this.state = 'single';
        }
        const rope = this.side === 'left' ? s.left : s.right;
        const otherRope = other === 'left' ? s.left : s.right;
        if (!rope.active && !otherRope.active && t - this.pressedAt > 0.3) {
          this.letGo(sim, t);
          return;
        }
        if (this.state === 'double') {
          // Wait for both lines, and never let go of the second within a tap (that would zip).
          if (this.secondAt >= 0 || !rope.active || !otherRope.active) {
            if (!rope.active || !otherRope.active) this.state = 'single';
            else return;
          }
          if (rope.phase !== 'attached' || otherRope.phase !== 'attached') return;
          if (t - this.secondPressedAt < T.tapTime + 0.05) {
            this.prevTheta = theta;
            return;
          }
        } else if (rope.phase !== 'attached') return;
        const held = t - this.pressedAt;
        const peaked = theta < this.prevTheta - 0.5 && theta > 0;
        this.prevTheta = theta;
        const centre = (T.perfectMin + T.perfectMax) / 2;
        const sweet = held > T.minSwingTime + 0.02 && theta >= centre - 2;
        const late = theta > T.windowMax;
        const wall = s.mode === 'wallrun' && held > 0.15;
        // A dud: hanging nearly still (against a wall, or a swing that died). Let go and re-fire.
        const dud = held > 0.6 && s.speed < 6;
        let go = peaked || late || wall || dud || held > 2.6 || s.mode === 'stumbling';
        if (dud) this.dudAt = t;
        if (this.state === 'single') {
          // A single line turns us toward its side: let go when facing where we want to go
          // (DESIGN §4), in the sweet spot if the turn is done by then.
          const turning = this.side === 'left' ? err : -err; // > 0: still turning toward the course
          const facing = turning < 3;
          if (held > T.tapTime + 0.05 && facing && (sweet || turning < -3 || theta >= T.windowMin)) go = true;
          if (sweet && turning < 10) go = true;
        } else if (sweet) go = true;
        if (go) this.letGo(sim, t);
        return;
      }
      case 'free':
        break;
    }

    // Nothing held: decide the next move.
    const sinceRelease = t - this.releasedAt;
    if (s.mode === 'stumbling') return;
    if (s.mode === 'wallrun') {
      // Kick off the wall with the hand away from it.
      const away = this.awayFromWall(s);
      this.pressSingle(sim, away, t);
      return;
    }
    if (grounded) {
      const side: Hand = Math.abs(err) > 10 ? (err > 0 ? 'left' : 'right') : this.lastSide === 'left' ? 'right' : 'left';
      const pick = this.valid(s, side) ? side : side === 'left' ? 'right' : 'left';
      if (this.valid(s, pick)) this.pressSingle(sim, pick, t);
      return;
    }
    const vu = dot(s.velocity, up);
    const altitude = sim.extras.altitude;
    // After a dud (hung still in a slot or against a wall) fall clear before trying again.
    if (t - this.dudAt < 1.2) return;
    // Let the release carry the hero up; catch the next swing on the way down.
    if (vu > 1 && sinceRelease < 0.7 && altitude > 6) return;
    // From height, dive for speed before catching a line.
    if (altitude > 40 && vu < 0 && s.speed < 42 && sinceRelease < 2.5) return;

    if (this.slingshots && s.slingshotCooldown <= 0 && Math.abs(err) < 10 && s.speed < 34 && this.ahead(s, 'left', 10) && this.ahead(s, 'right', 10)) {
      press(sim, 'left');
      press(sim, 'right');
      this.state = 'sling';
      this.releaseAt = t + 0.5;
      return;
    }
    // Low and dropping with nothing good ahead: zip to gain height.
    if (altitude < 5 && vu < -8) {
      const side: Hand = err >= 0 ? 'left' : 'right';
      if (this.valid(s, side) && !this.ahead(s, side, 12)) {
        press(sim, side);
        this.side = side;
        this.state = 'tap';
        this.releaseAt = t + 0.08;
        return;
      }
    }
    if (Math.abs(err) > 6 || !this.doubles) {
      let side: Hand = Math.abs(err) > 6 ? (err > 0 ? 'left' : 'right') : this.lastSide === 'left' ? 'right' : 'left';
      if (!this.valid(s, side)) side = side === 'left' ? 'right' : 'left';
      if (this.valid(s, side)) this.pressSingle(sim, side, t);
      return;
    }
    // On a straight: a double swing, the steady way down an avenue (DESIGN §3.6).
    if (this.valid(s, 'left') && this.valid(s, 'right')) {
      const first: Hand = this.lastSide === 'left' ? 'right' : 'left';
      press(sim, first);
      this.side = first;
      this.state = 'double';
      this.pressedAt = t;
      this.secondAt = t + 0.15;
      this.prevTheta = -90;
      return;
    }
    const side: Hand = this.valid(s, 'left') ? 'left' : 'right';
    if (this.valid(s, side)) this.pressSingle(sim, side, t);
  }

  private pressSingle(sim: Simulation, side: Hand, t: number): void {
    press(sim, side);
    this.side = side;
    this.state = 'single';
    this.pressedAt = t;
    this.prevTheta = -90;
  }

  private letGo(sim: Simulation, t: number): void {
    if (sim.snapshot.left.active || sim.player.handDown('left')) release(sim, 'left');
    if (sim.snapshot.right.active || sim.player.handDown('right')) release(sim, 'right');
    this.lastSide = this.side;
    this.state = 'free';
    this.secondAt = -1;
    this.releasedAt = t;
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
}

export function runBot(world: WorldQuery, bot: Bot, o: RunOptions): BotMetrics {
  const assist = o.assist ?? 'standard';
  const sim = new Simulation(world, { assist, spawn: o.spawn });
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
    meanFlow: 0,
    flowLevelTime: [0, 0, 0, 0],
  };
  let speedSum = 0;
  let grounded = 0;
  let flowSum = 0;
  const last = v3(o.spawn.position.x, o.spawn.position.y, o.spawn.position.z);
  for (let i = 0; i < steps; i++) {
    bot.act(sim);
    sim.step();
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
