/**
 * What the planner bot is trying to do on each kind of course, as two things: how its progress state
 * moves along a step (a ring passed, a gate crossed, a streak grown) with the reward for it, and how
 * good a moment is (`value`, roughly metres of progress, higher is better). The progress state is one
 * number (the next ring or gate, the perfect streak, 1 once the goal is reached), so the planner can
 * carry it through its tries without allocating.
 */
import type { GameEvent, PlayerSnapshot } from '../../contracts/game';
import type { Vec3 } from '../../contracts/world';
import { GROUND_RADIUS } from '../../world/chart';
import type { Course, FlowCourse, LapCourse, RingCourse, SummitCourse } from '../../world/content/types';
import { RING_PENALTY } from '../challenge';
import { crossGate, crossingAt, reachSphere, ringReached } from '../crossing';
import { CoursePath, newProjection } from './path';

export interface Reward {
  value: number;
}

export interface PlanGoal {
  readonly name: string;
  readonly path: CoursePath;
  /** The state at the start of the course. */
  readonly initial: number;
  /**
   * Move `state` on over one step (the hero went from p0 to p1, `events` happened, `t` seconds into
   * the try): returns the new state and adds any reward to `reward`.
   */
  advance(state: number, p0: Vec3, p1: Vec3, events: readonly GameEvent[], t: number, reward: Reward): number;
  /** How good it is to be here with this progress (higher is better). `hint`: the path segment last seen. */
  value(s: PlayerSnapshot, state: number, hint: number): number;
  /** Where to head for from here, for a thumb on a stick: a point a little way on. */
  lead(s: PlayerSnapshot, state: number, hint: number, out: Vec3): Vec3;
  done(state: number): boolean;
}

/** How far down the path a thumb points (m). */
const LEAD = 38;

function down(path: CoursePath, s: PlayerSnapshot, hint: number, out: Vec3): Vec3 {
  const pr = path.project(s.position, hint, 40, proj);
  path.pointAt(pr.along + LEAD, out);
  // At its end, straight on.
  if (path.length - pr.along < LEAD * 0.5) {
    out.x = s.position.x + pr.tangent.x * LEAD;
    out.y = s.position.y + pr.tangent.y * LEAD;
    out.z = s.position.z + pr.tangent.z * LEAD;
  }
  return out;
}

const proj = newProjection();

/** Height of a point above the city ground (m). */
function heightOf(p: Vec3): number {
  return Math.hypot(p.x, p.y, p.z) - GROUND_RADIUS;
}

/** Reward for passing a ring or reaching a goal, less a little for every second it took. */
const PASS = 300;
const PER_SECOND = 4;
/** What a missed ring takes off it: the way it could have got in the time that costs, at a good pace (m), and its pride. */
const MISS = RING_PENALTY * 25 + 45;

export class RingGoal implements PlanGoal {
  readonly name = 'rings';
  readonly path: CoursePath;
  readonly initial = 0;
  /** How hard to steer for a line through the next ring (per metre off). */
  aim = 4;

  constructor(readonly course: RingCourse) {
    this.path = new CoursePath(course.path);
  }

  advance(state: number, p0: Vec3, p1: Vec3, _events: readonly GameEvent[], t: number, reward: Reward): number {
    const rings = this.course.rings;
    if (state >= rings.length) return state;
    const at = ringReached(rings, state, p0, p1);
    if (at < 0) return state;
    // Either way it is on to the next; the ones that were left out on the way to this one count as missed.
    const missed = at - state + (crossingAt.through ? 0 : 1);
    reward.value += (at + 1 - state) * (PASS - PER_SECOND * t) - missed * MISS;
    return at + 1;
  }

  /**
   * The ring to go for with `state` as the next, `along` metres down the path: that one, or the one after it if
   * this one was flown round so wide that nobody has noticed yet. Only the last is worth turning round for.
   */
  private ahead(state: number, along: number, p: Vec3): number {
    const rings = this.course.rings;
    if (state + 1 >= rings.length) return state;
    const { center: c, normal: n } = rings[state];
    return along > rings[state].along && (p.x - c.x) * n.x + (p.y - c.y) * n.y + (p.z - c.z) * n.z >= 0 ? state + 1 : state;
  }

  value(s: PlayerSnapshot, state: number, hint: number): number {
    const pr = this.path.project(s.position, hint, 40, proj);
    const rings = this.course.rings;
    let v: number;
    if (state < rings.length) {
      const next = this.ahead(state, pr.along, s.position);
      const ring = rings[next];
      const c = ring.center;
      const n = ring.normal;
      const p = s.position;
      const tx = c.x - p.x;
      const ty = c.y - p.y;
      const tz = c.z - p.z;
      const dist = Math.hypot(tx, ty, tz);
      // Signed distance past the ring's plane: past the last one (without passing), the way to it is round
      // the back, to a point 25 m before it.
      const past = -(tx * n.x + ty * n.y + tz * n.z);
      let detour: number;
      let dx: number;
      let dy: number;
      let dz: number;
      if (past < -1) {
        detour = dist;
        dx = tx;
        dy = ty;
        dz = tz;
      } else {
        dx = c.x - n.x * 25 - p.x;
        dy = c.y - n.y * 25 - p.y;
        dz = c.z - n.z * 25 - p.z;
        detour = Math.hypot(dx, dy, dz) + 25;
      }
      const alongPath = ring.along - pr.along;
      const togo = Math.max(alongPath, detour);
      const near = alongPath < 45 || past >= -1;
      const dl = Math.max(1e-6, Math.hypot(dx, dy, dz));
      const vToward = near ? (s.velocity.x * dx + s.velocity.y * dy + s.velocity.z * dz) / dl : s.velocity.x * pr.tangent.x + s.velocity.y * pr.tangent.y + s.velocity.z * pr.tangent.z;
      v = -togo + 0.8 * vToward;
      // Aim: where a straight line along the velocity would cross the ring's plane.
      if (past < -1) {
        const vn = s.velocity.x * n.x + s.velocity.y * n.y + s.velocity.z * n.z;
        if (vn > 1) {
          const tc = -past / vn;
          if (tc < 2.5) {
            const mx = p.x + s.velocity.x * tc - c.x;
            const my = p.y + s.velocity.y * tc - c.y;
            const mz = p.z + s.velocity.z * tc - c.z;
            v -= this.aim * Math.max(0, Math.hypot(mx, my, mz) - 0.5 * ring.radius) * (1 - tc / 2.5);
          }
        }
      }
      const w = 0.3 + 1.5 * Math.max(0, 1 - dist / 80);
      v -= w * Math.abs(heightOf(p) - heightOf(c));
      v -= (next - state) * MISS;
    } else {
      v = pr.along + 0.8 * (s.velocity.x * pr.tangent.x + s.velocity.y * pr.tangent.y + s.velocity.z * pr.tangent.z);
    }
    v -= 1.5 * Math.max(0, pr.lateral - 4);
    if (s.mode === 'running' || s.mode === 'rolling' || s.mode === 'stumbling') v -= 15;
    return v;
  }

  lead(s: PlayerSnapshot, state: number, hint: number, out: Vec3): Vec3 {
    const p = s.position;
    const ring = this.course.rings[this.ahead(state, this.path.project(p, hint, 40, proj).along, p)];
    if (!ring) return down(this.path, s, hint, out);
    const { center: c, normal: n } = ring;
    const past = (p.x - c.x) * n.x + (p.y - c.y) * n.y + (p.z - c.z) * n.z;
    const away = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z);
    // Through it when it is near; round the back when it was the last and has been missed.
    const k = past > -1 ? -25 : away < 55 ? 6 : NaN;
    if (Number.isNaN(k)) return down(this.path, s, hint, out);
    out.x = c.x + n.x * k;
    out.y = c.y + n.y * k;
    out.z = c.z + n.z * k;
    return out;
  }

  done(state: number): boolean {
    return state >= this.course.rings.length;
  }
}

export class LapGoal implements PlanGoal {
  readonly name = 'lap';
  readonly path: CoursePath;
  readonly initial = 0;

  constructor(readonly course: LapCourse) {
    this.path = new CoursePath(course.path);
  }

  advance(state: number, p0: Vec3, p1: Vec3, _events: readonly GameEvent[], t: number, reward: Reward): number {
    const gates = this.course.gates;
    if (state >= gates.length) return state;
    if (crossGate(gates[state], p0, p1) < 0) return state;
    reward.value += 100 - PER_SECOND * t;
    return state + 1;
  }

  value(s: PlayerSnapshot, _state: number, hint: number): number {
    const pr = this.path.project(s.position, hint, 40, proj);
    let v = pr.along + 0.8 * (s.velocity.x * pr.tangent.x + s.velocity.y * pr.tangent.y + s.velocity.z * pr.tangent.z);
    // Stay near the Ring: the route round is the bot's choice within the gates' stretch.
    v -= 1.0 * Math.max(0, pr.lateral - 12);
    const h = heightOf(s.position);
    v -= 0.4 * Math.max(0, h - 40);
    if (s.mode === 'stumbling') v -= 15;
    else if (s.mode === 'running' || s.mode === 'rolling') v -= 6;
    return v;
  }

  lead(s: PlayerSnapshot, _state: number, hint: number, out: Vec3): Vec3 {
    return down(this.path, s, hint, out);
  }

  done(state: number): boolean {
    return state >= this.course.gates.length;
  }
}

export class SummitGoal implements PlanGoal {
  readonly name = 'summit';
  readonly path: CoursePath;
  readonly initial = 0;

  constructor(readonly course: SummitCourse) {
    this.path = new CoursePath(course.path);
  }

  advance(state: number, p0: Vec3, p1: Vec3, _events: readonly GameEvent[], t: number, reward: Reward): number {
    if (state > 0) return state;
    if (reachSphere(this.course.goal, this.course.goalRadius, p0, p1) < 0) return state;
    reward.value += 2000 - PER_SECOND * t;
    return 1;
  }

  value(s: PlayerSnapshot, state: number): number {
    if (state > 0) return 0;
    const g = this.course.goal;
    const p = s.position;
    const r = Math.hypot(p.x, p.y, p.z);
    const rg = Math.hypot(g.x, g.y, g.z);
    // Horizontal distance: between the two points dropped onto one sphere.
    const k = rg / r;
    const horizontal = Math.hypot(p.x * k - g.x, p.y * k - g.y, p.z * k - g.z);
    const below = Math.max(0, rg - r);
    const climb = (s.velocity.x * p.x + s.velocity.y * p.y + s.velocity.z * p.z) / r;
    let v = -(horizontal + 1.4 * below) + 0.5 * climb;
    if (s.mode === 'stumbling') v -= 15;
    return v;
  }

  lead(_s: PlayerSnapshot, _state: number, _hint: number, out: Vec3): Vec3 {
    return Object.assign(out, this.course.goal);
  }

  done(state: number): boolean {
    return state > 0;
  }
}

export class FlowGoal implements PlanGoal {
  readonly name: string;
  readonly path: CoursePath;
  readonly initial = 0;

  constructor(readonly course: FlowCourse) {
    this.path = new CoursePath(course.path);
    this.name = course.goal.kind;
  }

  /** State: the perfect streak for a streak goal; for the flow-level goal, 1 once reached. */
  advance(state: number, _p0: Vec3, _p1: Vec3, events: readonly GameEvent[], t: number, reward: Reward): number {
    const g = this.course.goal;
    for (const e of events) {
      if (g.kind === 'perfectStreak') {
        if (e.type === 'lineReleased') {
          if (e.streak > state) reward.value += 40 - PER_SECOND * t;
          else if (e.streak < state) reward.value -= 30 * state;
          state = e.streak;
        } else if (e.type === 'landed') {
          if (state > 0) reward.value -= 30 * state;
          state = 0;
        }
      } else if (e.type === 'flowLevel' && e.level >= g.level && state === 0) {
        reward.value += 500 - PER_SECOND * t;
        state = 1;
      }
    }
    return state;
  }

  value(s: PlayerSnapshot, state: number, hint: number): number {
    const pr = this.path.project(s.position, hint, 40, proj);
    const g = this.course.goal;
    // Keep moving round the loop through good swinging, and keep the meter up.
    let v = 0.15 * pr.along - 1.0 * Math.max(0, pr.lateral - 20);
    v += g.kind === 'perfectStreak' ? 0.3 * s.flow : 1.5 * s.flow + 40 * s.flowLevel;
    if (g.kind === 'perfectStreak') v += 40 * state;
    if (s.mode === 'running' || s.mode === 'rolling' || s.mode === 'stumbling') v -= 25;
    return v;
  }

  lead(s: PlayerSnapshot, _state: number, hint: number, out: Vec3): Vec3 {
    return down(this.path, s, hint, out);
  }

  done(state: number): boolean {
    const g = this.course.goal;
    return g.kind === 'perfectStreak' ? state >= g.count : state > 0;
  }
}

/** The goal for a course. */
export function goalFor(course: Course): PlanGoal {
  switch (course.kind) {
    case 'rings':
      return new RingGoal(course);
    case 'lap':
      return new LapGoal(course);
    case 'summit':
      return new SummitGoal(course);
    case 'flow':
      return new FlowGoal(course);
  }
}
