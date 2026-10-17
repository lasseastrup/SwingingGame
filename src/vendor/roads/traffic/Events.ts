/**
 * The only way anything outside the simulation may change what it does.
 *
 * ## Why a log rather than a setter
 *
 * The simulation is a pure function of a seed, a tick count and a network, which
 * is what lets two machines run the same world without exchanging a single
 * vehicle. The moment something can reach in and move a car, that stops being
 * true — not because the change is wrong, but because it happened at a moment
 * neither machine agreed on. Two clients told "block this lane" at the same
 * wall-clock instant are on different ticks, and from there they are simulating
 * different worlds and nothing will bring them back.
 *
 * So an input is a value with a tick stamped on it, and it is applied *at* that
 * tick by everyone. The stamp is a few ticks in the future — long enough for the
 * value to have travelled — which is what makes the normal case need no repair
 * at all: everybody already holds a tick's events before they simulate it.
 *
 * ## The order
 *
 * Two events applying on the same tick have to be applied in the same sequence
 * everywhere, and that order has to be decidable by each machine alone, with no
 * round trip. So it is a lexicographic sort over three fields that are all known
 * at submission: the tick it applies on, who submitted it, and their own counter.
 * No two events from one source share a sequence and no two sources share a name,
 * so there are no ties to break and nothing to negotiate.
 *
 * `sourceId` is compared as a sequence of UTF-16 code units — what JavaScript's
 * `<` does on strings and what .NET's `string.CompareOrdinal` does — rather than
 * with anything locale-aware. `localeCompare` and .NET's default `CompareTo` are
 * culture-dependent, and a comparison that depends on a culture is a comparison
 * two clients can disagree about, which here means two different worlds.
 *
 * ## Ending without being told
 *
 * Everything has an expiry, computed from the event and nothing else. A client
 * that submits "I am standing in this lane" and then loses its connection has to
 * stop blocking that lane on a tick every other client works out for itself, or
 * a dropped player leaves a permanent roadblock in everybody's city. That is why
 * there is no "unblock" message and no owner to ask: the block ends because the
 * arithmetic says so.
 *
 * An event may be re-applied — a replay does exactly that — so applying one
 * twice has to leave the same state as applying it once. Each is keyed by the
 * triple that orders it, which is unique, so a re-apply overwrites rather than
 * accumulates.
 */

/** What an event asks for. */
export type TrafficInput =
  /**
   * Something in a lane, over a range of it.
   *
   * The one event type the design leans on hardest, because so much reduces to
   * it: a cone, a broken-down bus, a delivery van on a double yellow, and a
   * player who has stopped in traffic long enough that their own client decided
   * to tell everyone about it. From here they are the same thing, which is what
   * keeps the following model free of a case per feature.
   */
  | { kind: 'obstacle'; lane: string; from: number; to: number; severity: number }
  /**
   * A lane shut, or opened again.
   *
   * A flag rather than an edit to the graph. The graph is baked and identical
   * everywhere, so an event that changed it would have to describe the change
   * *and* be applied before anything read the topology; a flag is read at the
   * same point every other condition is.
   */
  | { kind: 'closure'; lane: string; closed: boolean }
  /**
   * Hold a junction's signals on one stage.
   *
   * For a crossing held open, or an emergency vehicle given the road. The stage
   * is forced rather than the cycle restarted, because the cycle is derived from
   * the tick number and restarting it would mean storing a phase offset — state
   * outside the tick, which is the one thing there must not be.
   */
  | { kind: 'signal'; node: string; stage: number }
  /**
   * Hold one vehicle, optionally at a stated place.
   *
   * The narrowest of the four and the one most obviously an escape hatch: a car
   * a player has climbed into, or one being towed. Named rather than indexed, so
   * it survives the vehicle list being rebuilt in a different order.
   *
   * `at` is a distance along the lane the car is on, and it is how the simulation
   * is *told* where a car it no longer controls has got to — a car promoted out
   * into a real entity, reported back. Left out, the car simply stops where the
   * simulation had it.
   *
   * The field exists for a second reason worth stating, because it is the reason
   * it is not merely a flag: two sources reporting different places for the same
   * car is the one case where the events genuinely do not commute. A flag would
   * make every ordering of two holds identical by construction — which is not the
   * total order working, it is the total order never being asked. With a place,
   * the last event in the order wins, and "both arrival orders agree" becomes a
   * claim about the order rather than about set union.
   */
  | { kind: 'hold'; vehicle: string; at?: number };

/** An input with the three fields that place it in the log, and its expiry. */
export interface TrafficEvent {
  /** The tick it takes effect on. Everyone applies it on this tick, not on receipt. */
  applyTick: number;
  /** Who submitted it. Part of the order, so it may not be blank. */
  sourceId: string;
  /** That source's own counter. Part of the order, so it may not repeat. */
  sequence: number;
  /**
   * The first tick it no longer applies on.
   *
   * Not a duration, deliberately: a duration would be added to the tick it was
   * *received* on somewhere, and two clients receive at different times. An
   * absolute tick is a number both of them already have.
   */
  untilTick: number;
  input: TrafficInput;
}

/** How long an unrefreshed block lasts, in ticks — five seconds at 20 Hz. */
export const BLOCK_TTL = 100;

/**
 * How long after submission an event applies, in ticks.
 *
 * Three ticks in the brief, at its 10 Hz; the same 300 ms is six here. Long
 * enough that a value has crossed a network before the tick it belongs to is
 * simulated, short enough that nobody sees the delay — which together are what
 * make a rollback the exception rather than the normal path.
 */
export const APPLY_DELAY = 6;

/** The three fields that order an event, as one comparable string. */
export const keyOf = (event: TrafficEvent): string =>
  `${event.applyTick} ${event.sourceId} ${event.sequence}`;

/**
 * The total order: apply tick, then source, then that source's sequence.
 *
 * Returns 0 only for an event and itself, which is the property the whole
 * design rests on — a sort with a tie is a sort two machines may do differently.
 */
export function byOrder(a: TrafficEvent, b: TrafficEvent): number {
  if (a.applyTick !== b.applyTick) return a.applyTick - b.applyTick;
  // Code-unit order, not locale order. See the note at the top of the file.
  if (a.sourceId !== b.sourceId) return a.sourceId < b.sourceId ? -1 : 1;
  return a.sequence - b.sequence;
}

/**
 * Everything currently in force, derived only from events that have applied.
 *
 * Held apart from the simulation's own state because it is the part that arrives
 * from outside, and a replay has to be able to put it back exactly: a rollback
 * restores one of these alongside the vehicles and re-applies the log from there.
 */
export interface Conditions {
  /** Obstacles per lane, ordered by where they start and then by event key. */
  obstacles: Map<string, Obstacle[]>;
  /** Lanes and links shut. */
  closed: Set<string>;
  /** Signal stages forced, by node. */
  forced: Map<string, Forced>;
  /**
   * Vehicles held, and where each is being held, or null for "wherever it is".
   *
   * A map rather than a set because a hold may carry a place, and because that is
   * what makes two holds of one car something the order has to resolve.
   */
  held: Map<string, number | null>;
}

/** A blocked range of one lane, and how much of it is blocked. */
export interface Obstacle {
  /** The event that put it there, so re-applying it replaces rather than adds. */
  key: string;
  from: number;
  to: number;
  /**
   * How much of the lane it takes, 0 to 1.
   *
   * One number with two effects, and no third case. At or above `BLOCKING` there
   * is no way past and the near end is something to stop for — a stationary
   * leader, which is what every other reason to stop already is. Below it the
   * lane is passable and a driver eases over the span, in proportion, down to
   * `EDGING` at the threshold. So a cone is an inconvenience and a jackknifed
   * lorry is a wall, without the following model learning either word.
   */
  severity: number;
  untilTick: number;
}

/** A forced signal stage, and when it lets go. */
export interface Forced {
  stage: number;
  untilTick: number;
}

/** At or above this, a lane is impassable rather than merely awkward. */
export const BLOCKING = 0.75;
/** Speed past the worst obstacle that can still be passed, m/s: walking pace. */
export const EDGING = 1.5;

export const noConditions = (): Conditions => ({
  obstacles: new Map(),
  closed: new Set(),
  forced: new Map(),
  held: new Map(),
});

/**
 * The log, and the conditions it produces.
 *
 * Deliberately not merged into `Traffic`: the log is the same for any consumer,
 * and the conditions are exactly what a rollback has to restore, so keeping the
 * two together and apart from the vehicles is what makes a save state a pair of
 * fields rather than a tour of the simulation.
 */
export class EventLog {
  /** Every event, in order. Kept sorted rather than sorted on read. */
  private readonly events: TrafficEvent[] = [];
  private readonly seen = new Set<string>();

  /**
   * Add an event, wherever in the order it belongs.
   *
   * Late arrivals land in their correct place rather than at the end, which is
   * what makes the log's contents a function of the set of events rather than of
   * the order they turned up in — the property that lets two clients that
   * received the same events in different orders agree.
   *
   * Returns false for one already held, so a re-broadcast costs nothing.
   */
  submit(event: TrafficEvent): boolean {
    const key = keyOf(event);
    if (this.seen.has(key)) return false;
    this.seen.add(key);

    // Inserted by walking back from the end: submissions are nearly always the
    // newest thing in the log, so this is O(1) in the normal case and O(n) only
    // for the late arrival that is the whole reason it is a search at all.
    let at = this.events.length;
    while (at > 0 && byOrder(this.events[at - 1], event) > 0) at -= 1;
    this.events.splice(at, 0, event);
    return true;
  }

  /** Everything in the log, in order. For a replay, and for a test to check one. */
  all(): readonly TrafficEvent[] {
    return this.events;
  }

  /** How many events are held. */
  get size(): number {
    return this.events.length;
  }

  /**
   * Fold one tick's events into `conditions`, and expire whatever has run out.
   *
   * Expiry first, so an event that renews a block it also expires on this tick
   * leaves the block standing rather than removing what it just added. That is
   * not a hypothetical: a client refreshing its own block every second is
   * exactly this case, once a second, forever.
   */
  applyTick(tick: number, conditions: Conditions): void {
    expire(tick, conditions);
    for (const event of this.events) {
      // Sorted, so everything past this tick is past every tick after it too.
      if (event.applyTick > tick) break;
      if (event.applyTick === tick) apply(event, conditions);
    }
  }

  /**
   * Rebuild `conditions` from scratch as of a tick, applying every event up to it.
   *
   * What a rollback and a cold join both need, and the reason it is one function:
   * a client that has just been handed a keyframe and a log is in the same
   * position as one that has just rewound, and neither should be a second code
   * path with its own bugs.
   */
  rebuild(upTo: number): Conditions {
    const conditions = noConditions();
    for (const event of this.events) {
      if (event.applyTick > upTo) break;
      apply(event, conditions);
    }
    expire(upTo, conditions);
    return conditions;
  }

  /** Drop events that applied and expired before `tick`, which nothing can need again. */
  prune(before: number): number {
    let dropped = 0;
    while (this.events.length > 0 && this.events[0].untilTick <= before) {
      this.seen.delete(keyOf(this.events[0]));
      this.events.shift();
      dropped += 1;
    }
    return dropped;
  }

  clear(): void {
    this.events.length = 0;
    this.seen.clear();
  }
}

// ---------------------------------------------------------------------------

/** Fold one event in. Idempotent: applying it twice is applying it once. */
function apply(event: TrafficEvent, conditions: Conditions): void {
  const { input } = event;
  switch (input.kind) {
    case 'obstacle': {
      const key = keyOf(event);
      const list = conditions.obstacles.get(input.lane) ?? [];
      const at = list.findIndex((o) => o.key === key);
      const obstacle: Obstacle = {
        key,
        from: Math.min(input.from, input.to),
        to: Math.max(input.from, input.to),
        severity: Math.max(0, Math.min(1, input.severity)),
        untilTick: event.untilTick,
      };
      if (at >= 0) list[at] = obstacle;
      else list.push(obstacle);
      // Ordered by where it starts, ties by key: a driver meets the nearest
      // first, and two obstacles starting at the same metre have to be in the
      // same order on every machine.
      list.sort((a, b) => a.from - b.from || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      conditions.obstacles.set(input.lane, list);
      break;
    }
    case 'closure':
      if (input.closed) conditions.closed.add(input.lane);
      else conditions.closed.delete(input.lane);
      break;
    case 'signal':
      conditions.forced.set(input.node, { stage: input.stage, untilTick: event.untilTick });
      break;
    case 'hold':
      // Rebuilt from the log each tick rather than removed on expiry, because
      // "stop holding" would need a message from whoever asked and that is the
      // one thing a dropped client cannot send. See `holdsAt`.
      //
      // Last in the order wins, which is what makes two sources reporting
      // different places for one car resolve the same way everywhere.
      if (event.untilTick > event.applyTick) {
        conditions.held.set(input.vehicle, input.at ?? null);
      }
      break;
  }
}

/**
 * Drop everything whose expiry has arrived.
 *
 * A closure has none — it is switched off by another event, because a lane shut
 * for roadworks should not reopen itself while a client is asleep. Everything
 * that stands in for a *presence* does, because the thing being represented can
 * go away without saying so.
 */
function expire(tick: number, conditions: Conditions): void {
  for (const [lane, list] of conditions.obstacles) {
    const live = list.filter((o) => o.untilTick > tick);
    if (live.length === list.length) continue;
    if (live.length === 0) conditions.obstacles.delete(lane);
    else conditions.obstacles.set(lane, live);
  }
  for (const [node, forced] of conditions.forced) {
    if (forced.untilTick <= tick) conditions.forced.delete(node);
  }
}

/**
 * Which vehicles are held on a tick, straight from the log.
 *
 * The one condition rebuilt rather than accumulated. A hold has no counterpart
 * event that lifts it — the client that asked for it may be the one that
 * vanished — so the set is derived from which hold events are still in force,
 * which is a question the log can answer for any tick without being walked
 * forward from the beginning of time.
 */
export function holdsAt(log: EventLog, tick: number): Map<string, number | null> {
  const held = new Map<string, number | null>();
  // In log order, so the last hold in the total order is the one that stands.
  for (const event of log.all()) {
    if (event.applyTick > tick) break;
    if (event.untilTick <= tick) continue;
    if (event.input.kind === 'hold') held.set(event.input.vehicle, event.input.at ?? null);
  }
  return held;
}
