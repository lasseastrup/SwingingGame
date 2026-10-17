import type { Traffic, TrafficState } from './Traffic';
import type { TrafficEvent } from './Events';

/**
 * Taking an event that arrived too late, without anybody seeing a car move wrong.
 *
 * ## What this is for, and what it is not for
 *
 * Events apply a few ticks after they are submitted, which is enough for one to
 * cross a network before the tick it belongs to is simulated. So in the normal
 * case nothing here runs: the event arrives early, goes in the log, and applies
 * on its tick like everybody else's. This is the safety net for the case where
 * the network was slower than the delay — a jittery connection, a client that
 * stalled — and it is *only* that. A design that rolls back routinely has the
 * apply delay set wrong.
 *
 * The mechanism is the one the brief describes and it is almost embarrassingly
 * simple, because the simulation was built for it: put the state back to before
 * the event's tick, insert the event, and run forward again. Replay is exact —
 * every decision is a hash of what the decision is about, there is no generator
 * to resynchronise and no counter to rewind — so the result is bit-identical to
 * what would have happened had the event arrived on time. Everything downstream
 * of it changes; nothing else does.
 *
 * ## Why the save states are a setting and not a design
 *
 * They are a cache over recomputation. Nothing is *stored* that could not be
 * recomputed from the genesis state and the log, so how many to keep and how far
 * apart is a question about how much memory to spend to make a replay short —
 * and, critically, **it never has to agree between clients**. Two machines with
 * different policies compute the same world; one just takes longer to repair.
 * That is why this is a separate class with a configurable stride list rather
 * than something baked into the simulation.
 *
 * ## What a replay does not touch
 *
 * The rendering. `Bodies` reads the newest tick and nothing else — it holds no
 * history, so there is nothing in it to rewind. A car whose data position moved
 * during a replay is simply drawn where it now is on the next frame, and because
 * a late event moves a car by a fraction of a metre in the ordinary case, that is
 * invisible. The brief asks for the body to *drive toward* a corrected target
 * rather than snap to it, which would matter for a very late event over a long
 * replay; that is a smoothing feature in `Bodies` and is deliberately not built
 * on speculation about how late events actually get.
 *
 * The shared `Occupancy` is also untouched in the end, though not because it is
 * skipped: `publishCrossings` rewrites it every tick, so a replay overwrites its
 * own intermediate writes and leaves it holding exactly the final tick's answer.
 * Nothing observes the intermediate values because nothing else is running.
 */

/**
 * How often to keep a state, in ticks, coarsest last.
 *
 * A state is saved on every tick that is a multiple of a stride, so the set of
 * saved ticks is dense near the present and sparse behind it — which is the shape
 * the cost wants, because lateness is overwhelmingly small and occasionally
 * enormous. The default covers a fifth of a second exactly, three seconds within
 * a few ticks, and half a minute within a few seconds of replay.
 *
 * At 20 Hz: every tick, every half second, every five seconds, every thirty.
 */
export const STRIDES = [1, 10, 100, 600];

/**
 * How many states to keep per stride.
 *
 * Three, and the third one is not slack. A state saved at tick T is the state
 * *after* T ran, so an event applying on T needs one from T−1 or earlier — which
 * means covering a lateness of L needs a state at T−L−1, one further back than
 * the arithmetic suggests. Two per stride covers back to T−(stride), which is one
 * tick short of the lateness that stride is there for: an event a single tick
 * late fell through to the next stride and replayed ten ticks instead of two.
 */
const PER_STRIDE = 3;

interface Slot {
  stride: number;
  /** Newest first. */
  saved: TrafficState[];
}

export interface RewindStats {
  /** How many states are held. */
  held: number;
  /** How many replays have been run. */
  replays: number;
  /** Ticks re-simulated across all of them. */
  ticks: number;
  /** The longest single replay, in ticks. */
  worst: number;
  /** Events that arrived too late for any saved state to reach. */
  lost: number;
}

export class Rewind {
  private readonly slots: Slot[];
  /**
   * The oldest state there is, kept forever.
   *
   * The brief's day-start keyframe, and the reason no event within a day is ever
   * too late to apply: with this in the set the worst case is a long replay
   * rather than a divergence that has to be repaired by asking a peer. Here it is
   * whatever state the `Rewind` was first shown, which for a fresh simulation is
   * the seeded network at tick zero.
   */
  private genesis: TrafficState | null = null;

  private replays = 0;
  private replayed = 0;
  private worst = 0;
  private lost = 0;

  constructor(
    private readonly traffic: Traffic,
    strides: readonly number[] = STRIDES,
  ) {
    this.slots = [...strides].sort((a, b) => a - b).map((stride) => ({ stride, saved: [] }));
  }

  /**
   * Save the current state if this tick is one of the ones worth saving.
   *
   * Called after each `advance`. Cheap when there is nothing to do, which is most
   * ticks once the strides are past the first: a tick is checked against a handful
   * of moduli and usually matches only the finest.
   */
  observe(): void {
    const state = this.traffic.snapshot();
    if (!this.genesis) this.genesis = state;

    for (const slot of this.slots) {
      if (state.tick % slot.stride !== 0) continue;
      slot.saved.unshift(state);
      if (slot.saved.length > PER_STRIDE) slot.saved.length = PER_STRIDE;
    }
  }

  /**
   * Take an event, replaying if it is for a tick already simulated.
   *
   * The whole of the public surface, and the reason it is one method: a caller
   * should not have to know whether an event is late. It submits, and either
   * nothing happens because the event is for the future, or the simulation
   * quietly repairs itself and ends on the tick it started on.
   *
   * Returns how many ticks were re-simulated — zero for the normal case, which is
   * the number a caller would want to log if it wanted to know whether its apply
   * delay was set sensibly.
   */
  accept(event: TrafficEvent): number {
    if (!this.traffic.receive(event)) return 0;
    // For a tick not yet simulated: it will apply on its own, in order, and this
    // is the path essentially every event takes.
    if (event.applyTick > this.traffic.tick) return 0;
    return this.replayFrom(event.applyTick);
  }

  /**
   * Rewind to before `tick` and run forward to where we were.
   *
   * Separate from `accept` because a checksum mismatch would use it too: the
   * repair for "my log and yours disagree" is to adopt the other log and replay,
   * which is the same two lines. Same code path for a late event, a desync repair
   * and a cold join is the point rather than a saving.
   */
  replayFrom(tick: number): number {
    const now = this.traffic.tick;
    const from = this.newestBefore(tick);
    if (!from) {
      // Older than anything held. The genesis state is kept forever precisely so
      // this cannot happen in a session; it can only be reached by a `Rewind`
      // that was attached after the simulation had already run.
      this.lost += 1;
      return 0;
    }

    this.traffic.restore(from);
    // Everything saved after the restore point described a world that had not
    // heard about this event, so it is not a state this simulation can be in.
    this.forget(from.tick);

    let ticks = 0;
    while (this.traffic.tick < now) {
      this.traffic.advance();
      this.observe();
      ticks += 1;
    }

    this.replays += 1;
    this.replayed += ticks;
    this.worst = Math.max(this.worst, ticks);
    return ticks;
  }

  stats(): RewindStats {
    const held = new Set<TrafficState>();
    for (const slot of this.slots) for (const state of slot.saved) held.add(state);
    if (this.genesis) held.add(this.genesis);
    return {
      held: held.size,
      replays: this.replays,
      ticks: this.replayed,
      worst: this.worst,
      lost: this.lost,
    };
  }

  clear(): void {
    for (const slot of this.slots) slot.saved.length = 0;
    this.genesis = null;
  }

  // -------------------------------------------------------------------------

  /**
   * The newest saved state strictly before `tick`.
   *
   * Strictly, because a state *at* `tick` has already had that tick's events
   * applied to it — it is the state after the tick ran, and the whole point is to
   * run that tick again with one more event in it.
   */
  private newestBefore(tick: number): TrafficState | null {
    let best: TrafficState | null = null;
    for (const slot of this.slots) {
      for (const state of slot.saved) {
        if (state.tick >= tick) continue;
        if (!best || state.tick > best.tick) best = state;
        // Newest first within a slot, so the first one that fits is that slot's best.
        break;
      }
    }
    if (this.genesis && this.genesis.tick < tick && (!best || this.genesis.tick > best.tick)) {
      best = this.genesis;
    }
    return best;
  }

  /** Drop every state after `tick`: they describe a world that did not happen. */
  private forget(tick: number): void {
    for (const slot of this.slots) slot.saved = slot.saved.filter((s) => s.tick <= tick);
  }
}
