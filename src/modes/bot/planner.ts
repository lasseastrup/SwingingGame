/**
 * The planner bot: a skilled player for the challenge courses, used to check that every course can
 * be finished and to set the medal times (tools/modes/medals.mjs).
 *
 * It plays only through the simulation's input, like a player, with a player's moves: swing on a
 * hand's marked anchor for a while, swing and let go in the sweet spot, zip, hold a side with no
 * anchor (turn, lean, leap off a perch), slingshot, or wait. It cannot aim: a press goes to the anchor
 * the aim assist shows, as for everyone.
 *
 * What it does better than D's skilled bot is look ahead. Whenever its hands are free it tries every
 * move it could make now, and after each every follow-up move, on copies of the simulation (exact:
 * the simulation is deterministic), runs each pair to a common horizon a few seconds on, and scores
 * where it ended up with the course's goal (`goals.ts`). It makes the best first move and thinks
 * again when that move is done. Its limits keep it human: one move at a time, zips at most about
 * twice a second, decisions no faster than every 0.12 s.
 *
 * With the stick (`scheme: 'stick'`) it has one button and a direction: every move is made with the
 * thumb somewhere, straight for where the course goes on or to one side of it.
 */
import type { ControlScheme, GameEvent, Hand } from '../../contracts/game';
import type { Vec3 } from '../../contracts/world';
import type { Bot } from '../../sim/bots';
import type { Simulation } from '../../sim/simulation';
import { Scratch } from './clone';
import type { PlanGoal, Reward } from './goals';
import { newProjection } from './path';

export type MoveKind = 'wait' | 'swing' | 'sweet' | 'zip' | 'steer' | 'sling';

export interface Move {
  kind: MoveKind;
  hand: Hand;
  /** Hold time (s); for `wait`, how long to wait; unused by `sweet`. */
  dur: number;
  /** With the stick: where it points meanwhile (planet-local, unit). */
  dir?: Vec3;
}

export interface PlannerOptions {
  goal: PlanGoal;
  /** Two hands unless told otherwise. */
  scheme?: ControlScheme;
  /** Every try runs this long after the decision (s). */
  horizon?: number;
  /** Shortest time between two zips (s). */
  zipGap?: number;
  /** Lines of what it decides, for debugging. */
  log?: (line: string) => void;
}

const DEG = Math.PI / 180;
/** Hold times tried for a first move and for a follow-up (s). */
const HOLDS_FIRST = [0.45, 0.65, 0.85, 1.1, 1.4, 1.8];
const HOLDS_NEXT = [0.6, 1.1];
/** A sweet-spot swing lets go by this long at the latest (s). */
const SWEET_MAX = 2.5;
const WAIT = 0.12;
const STUMBLE = 40;
const HANDS: readonly Hand[] = ['left', 'right'];
/** With the stick: how far to either side of the way the thumb goes (rad), at first and afterwards. */
const AIMS_FIRST = [0, -0.3, 0.3, -0.7, 0.7, -1.3, 1.3];
const AIMS_NEXT = [0, -0.6, 0.6];

interface Running {
  move: Move;
  t0: number;
  end: number;
  released: boolean;
}

export class PlannerBot implements Bot {
  readonly name = 'planner';
  readonly goal: PlanGoal;
  /** Progress on the live run (the goal's state). */
  state: number;
  decisions = 0;
  /** Simulation steps run while trying moves. */
  trySteps = 0;
  private readonly scheme: ControlScheme;
  private readonly horizon: number;
  private readonly zipGap: number;
  private readonly log: ((line: string) => void) | null;
  private s1: Scratch | null = null;
  private s2: Scratch | null = null;
  private readonly live: Running = { move: { kind: 'wait', hand: 'left', dur: 0 }, t0: 0, end: -1, released: true };
  private readonly r1: Running = { move: { kind: 'wait', hand: 'left', dur: 0 }, t0: 0, end: 0, released: true };
  private readonly r2: Running = { move: { kind: 'wait', hand: 'left', dur: 0 }, t0: 0, end: 0, released: true };
  private lastZip = -10;
  private hint = -1;
  private readonly prev: Vec3 = { x: 0, y: 0, z: 0 };
  private hasPrev = false;
  private readonly reward: Reward = { value: 0 };
  private readonly proj = newProjection();

  constructor(o: PlannerOptions) {
    this.goal = o.goal;
    this.state = o.goal.initial;
    this.scheme = o.scheme ?? 'hands';
    this.horizon = o.horizon ?? 3.2;
    this.zipGap = o.zipGap ?? 0.45;
    this.log = o.log ?? null;
  }

  get done(): boolean {
    return this.goal.done(this.state);
  }

  act(sim: Simulation): void {
    const s = sim.snapshot;
    // Follow the live run's progress.
    if (this.hasPrev) {
      this.reward.value = 0;
      this.state = this.goal.advance(this.state, this.prev, s.position, sim.events, 0, this.reward);
    }
    copyV(this.prev, s.position);
    this.hasPrev = true;
    this.hint = this.goal.path.project(s.position, this.hint, this.hint < 0 ? 0 : 40, this.proj).segment;
    if (this.goal.done(this.state)) return;
    // Carry on with the move under way.
    if (!tick(sim, this.live)) return;
    const move = this.decide(sim);
    begin(sim, move, this.live);
    if (move.kind === 'zip') this.lastZip = sim.time;
    this.decisions++;
  }

  /** Try every move now and every follow-up after it; the first move of the best pair. */
  private decide(sim: Simulation): Move {
    this.s1 ??= new Scratch(sim);
    this.s2 ??= new Scratch(sim);
    const s1 = this.s1;
    const s2 = this.s2;
    const t0 = sim.time;
    let best: Move | null = null;
    let bestScore = -Infinity;
    for (const first of this.open(sim, true, this.lastZip, this.state)) {
      s1.load(sim);
      this.reward.value = 0;
      begin(s1.sim, first, this.r1);
      const state = this.run(s1.sim, this.r1, this.state, t0, Infinity);
      const reward1 = this.reward.value;
      let bestNext = -Infinity;
      if (this.goal.done(state)) bestNext = 0;
      else {
        s1.refreshAim();
        const zip = first.kind === 'zip' ? s1.sim.time : this.lastZip;
        for (const next of this.open(s1.sim, false, zip, state)) {
          s2.load(s1.sim);
          this.reward.value = 0;
          begin(s2.sim, next, this.r2);
          const st = this.run(s2.sim, this.r2, state, t0, t0 + this.horizon);
          const v = this.reward.value + this.goal.value(s2.sim.snapshot, st, this.hint);
          if (v > bestNext) bestNext = v;
        }
      }
      const score = reward1 + bestNext;
      if (score > bestScore) {
        bestScore = score;
        best = first;
      }
    }
    const move = best ?? { kind: 'wait', hand: 'left', dur: WAIT };
    this.log?.(`${t0.toFixed(2)} state ${this.state} ${sim.snapshot.mode} v ${sim.snapshot.speed.toFixed(1)} → ${move.kind} ${move.kind === 'wait' ? '' : move.hand} ${move.dur} (${bestScore.toFixed(1)})`);
    return move;
  }

  /**
   * Run a try: the move under way to its end, then (with a horizon) on with nothing pressed until the
   * horizon. Tracks the goal's state and adds rewards to `this.reward`; returns the state.
   */
  private run(S: Simulation, r: Running, state: number, t0: number, until: number): number {
    let p0x = S.snapshot.position.x;
    let p0y = S.snapshot.position.y;
    let p0z = S.snapshot.position.z;
    const p0 = this.prev2;
    for (let guard = 0; guard < 2000; guard++) {
      const moving = !tick(S, r);
      if (!moving && S.time >= until - 1e-9) break;
      if (!moving && until === Infinity) break;
      S.step();
      this.trySteps++;
      p0.x = p0x;
      p0.y = p0y;
      p0.z = p0z;
      const p1 = S.snapshot.position;
      state = this.goal.advance(state, p0, p1, S.events, S.time - t0, this.reward);
      if (hasStumble(S.events)) this.reward.value -= STUMBLE;
      S.clearEvents();
      p0x = p1.x;
      p0y = p1.y;
      p0z = p1.z;
      if (this.goal.done(state)) break;
    }
    return state;
  }
  private readonly prev2: Vec3 = { x: 0, y: 0, z: 0 };

  private open(sim: Simulation, first: boolean, lastZip: number, state: number): Move[] {
    return this.scheme === 'stick' ? this.thumbs(sim, first, lastZip, state) : this.moves(sim, first, lastZip);
  }

  /** The same with a stick and one button. */
  private thumbs(sim: Simulation, first: boolean, lastZip: number, state: number): Move[] {
    const s = sim.snapshot;
    const to = this.goal.lead(s, state, this.hint, this.to);
    const p = s.position;
    const u = s.up;
    let x = to.x - p.x;
    let y = to.y - p.y;
    let z = to.z - p.z;
    const up = x * u.x + y * u.y + z * u.z;
    x -= up * u.x;
    y -= up * u.y;
    z -= up * u.z;
    let l = Math.hypot(x, y, z);
    // Right under it: carry on.
    if (l < 1) [x, y, z, l] = [s.heading.x, s.heading.y, s.heading.z, 1];
    x /= l;
    y /= l;
    z /= l;
    // To the right of that.
    const rx = y * u.z - z * u.y;
    const ry = z * u.x - x * u.z;
    const rz = x * u.y - y * u.x;
    const hangs = s.targetLeft.valid || s.targetRight.valid;
    const zips = sim.time - lastZip >= this.zipGap;
    const out: Move[] = [];
    for (const a of first ? AIMS_FIRST : AIMS_NEXT) {
      const c = Math.cos(a);
      const n = Math.sin(a);
      const dir = { x: x * c + rx * n, y: y * c + ry * n, z: z * c + rz * n };
      out.push({ kind: 'wait', hand: 'left', dur: first ? 0.18 : 0.35, dir });
      if (Math.abs(a) > 1) continue;
      if (zips) out.push({ kind: 'zip', hand: 'left', dur: 0.08, dir });
      if (!hangs) continue;
      for (const dur of first ? HOLDS_FIRST : a === 0 ? HOLDS_NEXT : []) out.push({ kind: 'swing', hand: 'left', dur, dir });
      out.push({ kind: 'sweet', hand: 'left', dur: 0, dir });
    }
    return out;
  }
  private readonly to: Vec3 = { x: 0, y: 0, z: 0 };

  /** The moves open to the hero now. */
  private moves(sim: Simulation, first: boolean, lastZip: number): Move[] {
    const s = sim.snapshot;
    const out: Move[] = [{ kind: 'wait', hand: 'left', dur: WAIT }];
    const valid = { left: s.targetLeft.valid, right: s.targetRight.valid };
    for (const hand of HANDS) {
      if (valid[hand]) {
        for (const dur of first ? HOLDS_FIRST : HOLDS_NEXT) out.push({ kind: 'swing', hand, dur });
        out.push({ kind: 'sweet', hand, dur: 0 });
        if (sim.time - lastZip >= this.zipGap) out.push({ kind: 'zip', hand, dur: 0.08 });
      } else {
        // No anchor: holding a side turns on the ground, leans in the air, leaps from a perch.
        for (const dur of first ? [0.25, 0.6] : [0.4]) out.push({ kind: 'steer', hand, dur });
      }
    }
    if (valid.left && valid.right && s.slingshotCooldown <= 0) out.push({ kind: 'sling', hand: 'left', dur: 0.5 });
    return out;
  }
}

function hasStumble(events: readonly GameEvent[]): boolean {
  for (const e of events) if (e.type === 'stumble') return true;
  return false;
}

/** Start a move: press now, and queue the release when its length is known. */
function begin(sim: Simulation, m: Move, r: Running): void {
  r.move = m;
  r.t0 = sim.time;
  r.released = false;
  const now = sim.inputClockNow();
  if (m.dir) {
    sim.setStick(m.dir, 1);
    r.released = m.kind !== 'sweet';
    r.end = sim.time + (m.kind === 'sweet' ? SWEET_MAX : m.dur);
    if (m.kind === 'wait') return;
    sim.pushAction({ kind: 'press', time: now });
    if (r.released) sim.pushAction({ kind: 'release', time: now + m.dur * 1000 });
    return;
  }
  switch (m.kind) {
    case 'wait':
      r.end = sim.time + m.dur;
      r.released = true;
      break;
    case 'swing':
    case 'zip':
    case 'steer':
      sim.pushInput({ hand: m.hand, kind: 'press', time: now });
      sim.pushInput({ hand: m.hand, kind: 'release', time: now + m.dur * 1000 });
      r.end = sim.time + m.dur;
      r.released = true;
      break;
    case 'sling':
      sim.pushInput({ hand: 'left', kind: 'press', time: now });
      sim.pushInput({ hand: 'right', kind: 'press', time: now });
      sim.pushInput({ hand: 'left', kind: 'release', time: now + m.dur * 1000 });
      sim.pushInput({ hand: 'right', kind: 'release', time: now + m.dur * 1000 });
      r.end = sim.time + m.dur;
      r.released = true;
      break;
    case 'sweet':
      sim.pushInput({ hand: m.hand, kind: 'press', time: now });
      r.end = sim.time + SWEET_MAX;
      break;
  }
}

/** Before a step: let go of a sweet-spot swing at the right moment. True once the move is over. */
function tick(sim: Simulation, r: Running): boolean {
  if (!r.released) {
    const s = sim.snapshot;
    const held = sim.time - r.t0;
    // With one button, whichever hand took it.
    const rope = r.move.dir ? (s.left.active ? s.left : s.right) : r.move.hand === 'left' ? s.left : s.right;
    const T = sim.tuning;
    // The best moment to let go: in the middle of the window, which with the stick ends where the arm lets go by itself.
    const sweet = r.move.dir ? T.holdEnd - T.holdSweet / 2 : (T.perfectMin + T.perfectMax) / 2 - 2;
    const attached = rope.active && rope.phase === 'attached';
    if ((attached && held >= T.minSwingTime + 0.02 && s.swingAngle >= sweet * DEG) || held >= SWEET_MAX || (!rope.active && held > 0.3)) {
      if (r.move.dir) sim.pushAction({ kind: 'release', time: sim.inputClockNow() });
      else sim.pushInput({ hand: r.move.hand, kind: 'release', time: sim.inputClockNow() });
      r.released = true;
      r.end = sim.time;
    }
    return false;
  }
  return sim.time >= r.end - 1e-9;
}

function copyV(out: Vec3, a: Vec3): void {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
}
