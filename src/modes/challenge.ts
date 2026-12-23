/**
 * A running challenge (DESIGN §11, contract `ModeRuntime`): ring runs, the City Circuit, the Summit
 * and the flow trials, timed from the hero's first move.
 *
 * **Start.** `start()` gives the course's start; the app spawns the hero there (standing still, as a
 * fresh spawn does until the first press). There is no countdown: the clock starts with the first
 * move, a press of either side (or any movement at all), so the player starts when ready and the
 * time measures only the run. `challengeStart` is emitted then.
 *
 * **Rings** count in order, only when crossed the right way, through the hoop or touching it. A ring that was
 * missed is gone: `RING_PENALTY` seconds go on the clock, `ringMissed` tells the HUD, and the next one lights
 * up. Nobody has to turn round for one, because what a run is made of is not stopping. Going round a
 * ring altogether is the same thing, noticed as soon as one of the next two is reached, and
 * three seconds is more than any way round saves. **The City Circuit**
 * counts its gates (the start line, a hidden checkpoint in the middle of every side of the Ring, the
 * start line again) in order, crossed the way the circuit runs near the Ring, so it cannot be cut
 * short across downtown. **The Summit** ends within the goal's radius of the
 * spire's tip. **Flow trials** end when the snapshot shows flow level 3, or the streak of perfect
 * releases reaches the goal.
 *
 * **Finish.** The time is placed between the last two updates by where along the hero's path the
 * finish was crossed. `status.result` holds the time, the medal (`medalTimes`: at or under a time
 * earns it) and whether it beats `best` (the player's best so far, from `Progress.bestTimes`);
 * `challengeEnd` is emitted. Recording the result in `Progress` is the app's (or the UI's
 * `results.finish`) job, once.
 *
 * **Progress** (`status.progress`) counts toward the goal for the HUD where rings do not: the
 * circuit's gates, the flow level, the perfect streak.
 *
 * Times are simulation seconds from the snapshots, so a run does not depend on the frame rate.
 */
import type { GameEvent, PlayerSnapshot } from '../contracts/game';
import type { ChallengeDescriptor, ModeRuntime, ModeStatus } from '../contracts/modes';
import type { Vec3 } from '../contracts/world';
import type { Course, Placement, Ring } from '../world/content/types';
import { medalFor } from './challenges';
import { crossGate, crossingAt, reachSphere, ringReached } from './crossing';

/** What a missed ring costs (s): more than cutting any corner saves, less than going back for it. */
export const RING_PENALTY = 3;

/** Moving this fast (m/s) or this far from the start (m) counts as the first move. */
const MOVE_SPEED = 1;
const MOVE_DISTANCE = 1;

export type ChallengePhase = 'ready' | 'running' | 'finished';

export interface ChallengeOptions {
  /** The player's best time so far (s), from `Progress.bestTimes[id]`. */
  best?: number;
}

export class ChallengeMode implements ModeRuntime {
  readonly status: ModeStatus;
  phase: ChallengePhase = 'ready';
  /** Index of the next ring or gate (rings passed or missed, gates crossed). */
  next = 0;
  /** Simulation time the clock started at (s). */
  startTime = 0;
  /** The finishing time (s), once finished; what was missed is in it. */
  time = 0;
  /** Rings missed so far: `RING_PENALTY` seconds each. */
  misses = 0;
  /** Perfect releases in a row, from the latest release event. */
  streak = 0;

  private readonly prev: Vec3 = { x: 0, y: 0, z: 0 };
  private prevTime = 0;
  private hasPrev = false;
  private best: number | undefined;

  constructor(
    readonly descriptor: ChallengeDescriptor,
    readonly course: Course,
    options: ChallengeOptions = {},
  ) {
    if (descriptor.id !== course.id) throw new Error(`ChallengeMode: course ${course.id} is not challenge ${descriptor.id}`);
    this.best = options.best;
    this.status = { mode: 'challenge', timer: 0, objective: null };
    this.reset();
  }

  get id(): string {
    return this.descriptor.id;
  }

  /** The ring to go through next, for `Simulation.setThrough`; null on a course without, and after the last. */
  get through(): Ring | null {
    return this.course.kind === 'rings' && this.phase !== 'finished' ? (this.course.rings[this.next] ?? null) : null;
  }

  /** The course's start: spawn the hero here. Also puts the challenge back to its start (a restart). */
  start(): Placement {
    this.reset();
    return this.course.start;
  }

  /** Back to the start line: not running, nothing passed (the best time is kept). */
  reset(best: number | undefined = this.best): void {
    this.best = best;
    this.phase = 'ready';
    this.next = 0;
    this.time = 0;
    this.misses = 0;
    this.streak = 0;
    this.hasPrev = false;
    const s = this.status;
    s.timer = 0;
    s.result = undefined;
    if (this.course.kind === 'rings') s.rings = { passed: 0, total: this.course.rings.length };
    s.progress = progressFor(this.course);
    this.updateObjective();
  }

  update(_dt: number, snap: PlayerSnapshot, events: readonly GameEvent[], out: GameEvent[]): void {
    if (this.phase === 'finished') return;
    let teleported = false;
    let moved = false;
    for (const e of events) {
      if (e.type === 'respawned') teleported = true;
      else if (e.type === 'lineFired' || e.type === 'lineFizzled' || e.type === 'zip' || e.type === 'slingshotFired') moved = true;
      // The streak as each release reports it (the snapshot's own field may not be filled in).
      if (e.type === 'lineReleased') this.streak = e.streak;
      else if (e.type === 'landed') this.streak = 0;
    }
    const p = snap.position;
    if (!this.hasPrev || teleported) {
      this.setPrev(p, snap.time);
      if (this.phase === 'ready' && !moved) return;
    }
    if (this.phase === 'ready') {
      const st = this.course.start.position;
      const away = Math.hypot(p.x - st.x, p.y - st.y, p.z - st.z);
      if (!moved && snap.speed < MOVE_SPEED && away < MOVE_DISTANCE) {
        this.setPrev(p, snap.time);
        return;
      }
      // The move happened during the frame that ended at this snapshot: start the clock at its start.
      this.phase = 'running';
      this.startTime = this.prevTime;
      out.push({ type: 'challengeStart', id: this.id });
    }
    const finishAt = this.advance(snap, out);
    if (finishAt >= 0) this.finish(this.prevTime + (snap.time - this.prevTime) * finishAt, out);
    else this.status.timer = snap.time - this.startTime + this.misses * RING_PENALTY;
    this.setPrev(p, snap.time);
  }

  dispose(): void {
    // Nothing to free: the mode is plain data.
  }

  /** Count what this update's segment passed; returns where along it the finish was, or −1. */
  private advance(snap: PlayerSnapshot, out: GameEvent[]): number {
    const c = this.course;
    const p0 = this.prev;
    const p1 = snap.position;
    switch (c.kind) {
      case 'rings': {
        const total = c.rings.length;
        if (this.next >= total) return 0;
        const at = ringReached(c.rings, this.next, p0, p1);
        if (at < 0) return -1;
        const { through, fraction } = crossingAt;
        // Whatever comes before the one reached was flown round.
        for (; this.next < (through ? at : at + 1); this.next++) {
          this.misses++;
          out.push({ type: 'ringMissed', index: this.next, penalty: RING_PENALTY });
        }
        if (through) {
          out.push({ type: 'ringPassed', index: this.next, total });
          this.next++;
        }
        if (this.status.rings) this.status.rings.passed = this.next - this.misses;
        this.updateObjective();
        return this.next >= total ? fraction : -1;
      }
      case 'lap': {
        const gates = c.gates;
        if (this.next >= gates.length) return 0;
        const f = crossGate(gates[this.next], p0, p1);
        if (f < 0) return -1;
        this.next++;
        if (this.status.progress) this.status.progress.value = this.next;
        this.updateObjective();
        return this.next >= gates.length ? f : -1;
      }
      case 'summit':
        return reachSphere(c.goal, c.goalRadius, p0, p1);
      case 'flow': {
        const g = c.goal;
        const value = g.kind === 'flowLevel' ? snap.flowLevel : Math.max(snap.perfectStreak, this.streak);
        const goal = g.kind === 'flowLevel' ? g.level : g.count;
        if (this.status.progress) this.status.progress.value = Math.min(value, goal);
        return value >= goal ? 1 : -1;
      }
    }
  }

  private finish(at: number, out: GameEvent[]): void {
    const time = Math.max(0, at - this.startTime) + this.misses * RING_PENALTY;
    const medal = medalFor(time, this.descriptor.medalTimes);
    const best = this.best === undefined || time < this.best;
    this.phase = 'finished';
    this.time = time;
    this.status.timer = time;
    this.status.objective = null;
    this.status.result = { id: this.id, time, medal, best };
    out.push({ type: 'challengeEnd', id: this.id, time, medal, best });
  }

  private updateObjective(): void {
    const c = this.course;
    const s = this.status;
    switch (c.kind) {
      case 'rings':
        s.objective = this.next < c.rings.length ? c.rings[this.next].center : null;
        break;
      case 'lap':
        s.objective = this.next < c.gates.length ? c.gates[this.next].marker : null;
        break;
      case 'summit':
        s.objective = c.goal;
        break;
      case 'flow':
        s.objective = null;
        break;
    }
  }

  private setPrev(p: Vec3, time: number): void {
    this.prev.x = p.x;
    this.prev.y = p.y;
    this.prev.z = p.z;
    this.prevTime = time;
    this.hasPrev = true;
  }
}

/** The count toward the goal the HUD shows beside the clock, for the courses that have no rings. */
function progressFor(c: Course): ModeStatus['progress'] {
  switch (c.kind) {
    case 'lap':
      return { value: 0, total: c.gates.length, label: 'gates' };
    case 'flow':
      return c.goal.kind === 'flowLevel' ? { value: 0, total: c.goal.level, label: 'flow level' } : { value: 0, total: c.goal.count, label: 'perfect streak' };
    default:
      return undefined;
  }
}
