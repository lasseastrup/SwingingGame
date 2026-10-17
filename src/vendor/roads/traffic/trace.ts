import type { LaneNetwork } from '../lanenet/LaneNetwork';
import type { TrafficInput } from './Events';
import { Traffic, type Vehicle, type VehicleType } from './Traffic';

/**
 * A recorded run, for checking another implementation against this one.
 *
 * The simulation is deterministic to the bit, and `Traffic.checksum()` folds
 * everything a decision reads into one number. So a run can be *described*
 * rather than merely repeated: the checksum after every tick is a trace, and a
 * second implementation — a C# port, a refactor, the same code on another
 * machine — is right exactly when it produces the same trace from the same
 * network, seed and density. Not "close": the same.
 *
 * The per-tick checksums say *whether* two runs agree and, when they do not,
 * at which tick they parted. The checkpoints say *what* the state was at a
 * handful of ticks, so the tick that parted can be diagnosed by diffing two
 * lists of vehicles rather than by staring at two hashes.
 *
 * Everything recorded is a plain number, a string or a boolean, so the same
 * file reads in any language. Doubles are written by `JSON.stringify`, which
 * is the shortest representation that reads back to the same bits.
 */

export interface TraceOptions {
  seed: number;
  /** Vehicles per kilometre of lane. */
  density: number;
  drivingSide: 'left' | 'right';
  /** The type table the run spawns from; the simulation's default when absent. */
  vehicleTypes?: readonly VehicleType[];
  /** How many ticks to run after seeding. */
  ticks: number;
  /** Ticks at which the whole decision state is written out, in addition to the last. */
  checkpoints?: readonly number[];
  /**
   * Asked before each tick is advanced, with the simulation as it stands: what to submit
   * now. Absent for a run with no events, which is every trace written before events were.
   *
   * A function rather than a list because an event worth recording usually names something
   * only the run knows — the car to hold, the lane traffic has queued on — and the trace
   * records what was actually submitted, so a port replays the list and never the function.
   */
  schedule?: (traffic: Traffic) => readonly ScheduledInput[];
}

/** One thing a schedule asks to submit. `lasting` is always stated; see `TraceEvent`. */
export interface ScheduledInput {
  input: TrafficInput;
  lasting: number;
}

/**
 * An event as a trace records it: submitted through `Traffic.submit` when the simulation's
 * tick was `tick`, before it advanced.
 *
 * `lasting` is always written out, closures included. The reference gives a closure no expiry
 * unless told otherwise, and "no expiry" is not a number JSON can carry; a closure's expiry
 * decides nothing, so any stated number replays the same run.
 */
export interface TraceEvent {
  tick: number;
  lasting: number;
  input: TrafficInput;
}

/**
 * Every field a decision reads, for one vehicle, plus the few that explain the
 * ones that do. Sorted by id when listed, so the state describes the world and
 * not the order the array happened to be in.
 */
export interface VehicleState {
  id: string;
  style: number;
  length: number;
  pathId: string;
  onLink: boolean;
  distance: number;
  speed: number;
  offset: number;
  since: number;
  nextId: string | null;
  cleared: boolean;
  wants: string | null;
  across: number;
  swing: number;
  run: number;
  leaving: string | null;
  leavingAt: number;
  /** Ticks this driver has been held by something it cannot pass. */
  blocked: number;
  /** Lanes visited, which the watchdog reads. */
  visits: number;
}

export interface TraceCheckpoint {
  tick: number;
  checksum: number;
  vehicles: VehicleState[];
}

export interface TrafficTrace {
  version: 1;
  seed: number;
  density: number;
  drivingSide: 'left' | 'right';
  /** The table the run used, whether it was given or defaulted. */
  vehicleTypes: VehicleType[];
  ticks: number;
  /**
   * The fixture network the run was on, when the trace is not named after it — a second run
   * on the same network, with events. Absent otherwise.
   */
  network?: string;
  /** What was submitted during the run, in the order it was; absent for a run with none. */
  events?: TraceEvent[];
  /** Checksum after `seedNetwork()`, before any tick. */
  seeded: number;
  /** `checksums[i]` is the checksum after tick `i + 1`. */
  checksums: number[];
  checkpoints: TraceCheckpoint[];
}

/** Where a trace writes the whole state, unless told otherwise. Always the last tick too. */
export const DEFAULT_CHECKPOINTS: readonly number[] = [1, 20, 100, 600, 1500, 3000];

/** The decision state of every vehicle, in id order. */
export function decisionState(traffic: Traffic): VehicleState[] {
  // Ordinal, by code unit, as the checksum's own ordering is: a port must sort
  // these the same way or the same world reads as two different ones.
  return [...traffic.vehicles]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(stateOf);
}

function stateOf(v: Vehicle): VehicleState {
  return {
    id: v.id,
    style: v.style,
    length: v.length,
    pathId: v.pathId,
    onLink: v.onLink,
    distance: v.distance,
    speed: v.speed,
    offset: v.offset,
    since: v.since,
    nextId: v.nextId,
    cleared: v.cleared,
    wants: v.wants,
    across: v.across,
    swing: v.swing,
    run: v.run,
    leaving: v.leaving,
    leavingAt: v.leavingAt,
    blocked: v.blocked,
    visits: v.visits,
  };
}

/**
 * Run a network and record it.
 *
 * The procedure is the contract a port has to follow to compare: construct
 * with the seed, density, driving side and type table; `setNetwork`;
 * `seedNetwork`; then `advance` once per tick, reading the checksum after
 * each. Anything else — `update(seconds)`, restocking, a network change — is
 * a different run and will not match.
 */
export function traceTraffic(
  network: LaneNetwork,
  options: TraceOptions,
  networkName?: string,
): TrafficTrace {
  const traffic = new Traffic({
    seed: options.seed,
    density: options.density,
    drivingSide: options.drivingSide,
    vehicleTypes: options.vehicleTypes,
  });
  traffic.setNetwork(network);
  traffic.seedNetwork();

  const wanted = new Set(options.checkpoints ?? DEFAULT_CHECKPOINTS);
  wanted.add(options.ticks);

  const checksums: number[] = [];
  const checkpoints: TraceCheckpoint[] = [];
  const events: TraceEvent[] = [];
  for (let tick = 1; tick <= options.ticks; tick++) {
    for (const { input, lasting } of options.schedule?.(traffic) ?? []) {
      events.push({ tick: traffic.tick, lasting, input });
      traffic.submit(input, lasting);
    }
    traffic.advance();
    const checksum = traffic.checksum();
    checksums.push(checksum);
    if (wanted.has(tick)) checkpoints.push({ tick, checksum, vehicles: decisionState(traffic) });
  }

  return {
    version: 1,
    seed: options.seed,
    density: options.density,
    drivingSide: options.drivingSide,
    vehicleTypes: traffic.vehicleTypes.map((t) => ({ ...t })),
    ticks: options.ticks,
    // Only when there is something to say, so a trace with no events is byte for byte the
    // one written before either field existed.
    ...(networkName !== undefined ? { network: networkName } : {}),
    ...(options.schedule ? { events } : {}),
    seeded: seededChecksum(network, options),
    checksums,
    checkpoints,
  };
}

/** The checksum a fresh run has the moment it is seeded, before it moves. */
function seededChecksum(network: LaneNetwork, options: TraceOptions): number {
  const traffic = new Traffic({
    seed: options.seed,
    density: options.density,
    drivingSide: options.drivingSide,
    vehicleTypes: options.vehicleTypes,
  });
  traffic.setNetwork(network);
  traffic.seedNetwork();
  return traffic.checksum();
}
