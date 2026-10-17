import {
  pathLength,
  seatOn,
  signalAspect,
  stageStart,
  stageAt,
  greenTicksIn,
  SIGNAL_AMBER_TICKS,
  type SignalAspect,
  type LaneCrossing,
  type LaneLink,
  type LaneStretch,
  type LaneBend,
  type LaneLogic,
  type LaneConflict,
  type LaneNetworkNode,
  type LanePortal,
  type LaneTopology,
  type LaneNeighbour,
  type LaneTurn,
  alongside,
} from '../lanenet/LaneNetwork';
import { DRIVERS, type Occupancy } from '../conflict/Occupancy';
import { DECEL, HEADWAY, MIN_GAP, doubleFollowing, type Following } from './Following';
import { arrivalsPerTick, dayCurve, targetAt } from './Population';
import {
  APPLY_DELAY,
  BLOCKING,
  BLOCK_TTL,
  EDGING,
  EventLog,
  holdsAt,
  noConditions,
  type Conditions,
  type TrafficEvent,
  type TrafficInput,
} from './Events';

/**
 * Traffic: vehicles driving a lane network.
 *
 * ## What this file may depend on
 *
 * The contract, and nothing else. No three.js, no splines, no graph, no maths
 * helpers borrowed from the road system. That restriction is the whole point:
 * everything here is arithmetic over plain arrays, so it ports to C# by
 * translation rather than by rewrite, and it can ship as a package that has
 * never heard of the road builder. `tests/packaging.test.ts` enforces it.
 *
 * The rendering lives in `TrafficView.ts` — the one file allowed a three.js
 * import — which mirrors the split an engine would want anyway: simulation in
 * plain objects, presentation in a component that reads them.
 *
 * ## The model
 *
 * A vehicle is always on exactly one path, a lane or a link, at some distance
 * along it, and moves to the next when it runs off the end. Moving across is
 * the one step that is not along the graph: the driver switches to the lane
 * beside them at the matching distance, in one go, and carries a lateral offset
 * that starts at the width between the two and steers out. Keeping the logical
 * position on exactly one lane is what lets the following model stay as simple
 * as it is.
 *
 * That offset is the shape of a manoeuvre rather than a number being eased
 * down, because a car cannot move sideways. It is a fixed length of road, so
 * the sideways movement is paid for out of the forward movement and a driver
 * who has stopped is not going anywhere in either direction; the body points
 * along the path it is taking; and how much road it takes depends on the speed,
 * because a change at forty metres is a long shallow curve and nudging out of a
 * crawling queue is the same width in a few metres and a lot more lock.
 *
 * It replaced a fork — the lane beside a turn pocket cut short and two links
 * leaving it — which was a lane change wearing a disguise and only ever fitted
 * the one case it was invented for. A driver now gets into the pocket the way
 * a driver does.
 *
 * Longitudinal control is the Intelligent Driver Model, which is four lines of
 * arithmetic and gives free-flow cruising, comfortable car following, and
 * queues that form and dissolve from the same equation. Everything a driver
 * must stop for — a red light, a give-way with something coming, a queue that
 * has backed into the junction — is expressed as a stationary obstacle at a
 * distance, so there is one braking law rather than a special case per rule.
 *
 * ## Who goes first
 *
 * The interesting part is not the following model but the arbitration, and it
 * is where a naive simulation deadlocks. Every vehicle wanting to cross a node
 * asks for its link; the answer is yes only if nothing it conflicts with is
 * already claimed. Claims are granted in a *total order*, so the grants can
 * never form a cycle and the junction cannot lock against itself. The order is
 * priority first — signal, then who has right of way, then how sharp the turn
 * is — with a hard override for anyone who has waited too long, which is what
 * stops a busy main road starving a side street forever.
 */

// --- Driver model ---------------------------------------------------------

/**
 * The hardest anyone brakes, m/s².
 *
 * Stays here rather than in `Following` because it is not part of the model: it is
 * the floor the caller puts under whatever the model returns, whichever model that
 * is. It is also what makes the fixed-point saturation unobservable — see
 * `SATURATE` there.
 */
const MAX_BRAKE = 8;

/**
 * How far before a bend's tightest point its limit starts to apply, m.
 *
 * Two car lengths. Nearer than this and braking for it is over — a driver should
 * already be at the corner speed and holding it, which is what a limit does.
 * Further and it is something to plan for, which is what `bendToFollow` does.
 */
const BEND_LEAD = 8;

/**
 * How hard to brake to be down to a bend's speed by the time it arrives, m/s².
 *
 * The plain kinematics — `(v² − u²) / 2s` — and the point is what it is *not*.
 *
 * A bend used to be handed to the following model as a virtual vehicle sitting
 * at the corner doing the corner speed, on the reasoning that braking for a
 * slower thing ahead is exactly what that model is for. It is, for a vehicle.
 * A vehicle also wants a *following distance* behind it — `MIN_GAP` plus a
 * second and a quarter of headway, twelve metres at eight metres a second — and
 * a corner wants nothing of the sort. You do not keep a headway behind a bend.
 * You arrive at it doing the corner speed.
 *
 * So a driver eight metres from a bend they must take at 4 m/s, doing 8, was
 * told it wanted a nineteen-metre gap, found eight, and braked at the emergency
 * limit. The physics asks for 2.8 m/s². Measured on the city map, that is 16,883
 * car-ticks of hard braking on roads with nothing in front for thirty metres —
 * a car standing on its nose for a corner, and every car behind it braking for
 * that, which is the complaint this came from.
 *
 * Measured against the point braking has to be *finished* by, which is
 * `BEND_LEAD` short of the bend — the same lead-in `bendsHere` holds the corner
 * speed over. Floored rather than divided by zero: past that point there is no
 * distance left to do it in and the answer is as hard as the caller allows.
 */
function easeIntoBend(speed: number, gap: number, corner: number): number {
  const room = Math.max(gap, 0.35);
  return (corner * corner - speed * speed) / (2 * room);
}
/**
 * One simulation step, in seconds.
 *
 * The clock of record is a count of these, not an accumulated float, and the
 * step never varies. Both properties are what let two machines running the same
 * seed and the same network agree exactly: a driver's whole future turns on
 * comparisons — is the light green, is the gap wide enough, who reaches the
 * point first — and a step that differed by a microsecond between two clients
 * would eventually land one of those comparisons on the other side of the line.
 * Measured on a signalised crossroads, a single frame one microsecond longer
 * put the two runs 180 m apart inside two minutes.
 *
 * Twenty a second, which is what the whole test suite already stepped at.
 */
export const TICK = 0.05;

/** Most simulated time one `update` will catch up on, s. */
const MAX_CATCH_UP = 1;


// --- Junction arbitration -------------------------------------------------

/** How far back a driver starts asking to cross, m. */
const CLAIM_ZONE = 30;
/**
 * How far short of the line a turner still counts as standing at it for a lead,
 * m. A queue's second car, stopped a length back: it reaches the line in the
 * time the first takes to clear it, so it is the lead's to serve. See
 * `Traffic.holdLeads`.
 */
const LEAD_STANDING = 12;
/** Inside this, a driver who has been waved on is going, m. */
const COMMIT_ZONE = 5;
/** And only if already moving this fast, m/s. */
const COMMIT_SPEED = 2;
/** Below this, a stop line counts as having been stopped at, m/s. */
const STOPPED = 0.6;
/** After this many ticks waiting, a driver goes ahead of anything else. */
const PATIENCE = 9 / TICK;

/**
 * Spare time a turn waved on during the amber must have in hand, s.
 *
 * The estimate of how long a driver needs to reach the line assumes they pull
 * away cleanly; the one behind the wheel is following whatever is in front and
 * arrives a little later. Without the margin three cars in the gridlock
 * fixture started across as the light went red.
 */
const CLEAR_MARGIN = 0.6;

/**
 * How long a driver waits with nowhere to go before the junction gives up and
 * lets them in anyway, in ticks.
 *
 * Two and a half seconds, which is the brief's figure, and it is short because of
 * what it is counting. `blocked` advances only while a driver is allowed to go and
 * has nowhere to go, which is not a state that resolves by waiting; it is a state
 * somebody else has to leave. Two and a half seconds of it is already a long time,
 * and on the two crossroads fixtures it never happens at all.
 *
 * What the watchdog is *not* is a fix for a saturated network. It was measured
 * against one: a four-by-four grid filled to 56% of standstill capacity locked
 * solid, and the watchdog made it worse — 3,499 ticks of total standstill against
 * 2,295 without — because forcing a car into a junction spends road rather than
 * making it. That case is the capacity cap's, and the two are not alternatives.
 * What this catches is the other thing: `roomBeyond` looks four lanes ahead for a
 * car's length of road and is deliberately conservative, so a driver it refuses can
 * be refused for a minute by traffic that is itself moving. Worth about 6% of mean
 * speed and 12% off the longest wait at the cap, which is the honest figure.
 *
 * What it costs is a car standing in a junction it cannot clear — the ordinary way
 * a real driver blocks a crossroads, and recoverable, because the far side drains.
 * What it must never cost is a collision, so it overrules exactly one test, whether
 * there is room to come out, and none of the ones that answer whether the movement
 * can be made at all.
 */
const STUCK = 2.5 / TICK;
/**
 * Below this a vehicle counts as standing where it is rather than passing through it.
 *
 * Walking pace, and it is asked of a car *inside* a junction. A car crossing at any
 * real speed will be out of the box in a second and is nobody's obstacle; one down at
 * a metre a second is parked there as far as everything it crosses is concerned. The
 * figure only has to separate those two, so it is deliberately nowhere near either.
 */
const CREEPING = 1;
/** Room needed on the far side before crossing a junction, m. */
const EXIT_ROOM = 6;
/** And before merging into a stream, where the gap in it is the real test, m. */
const MERGE_ROOM = 5.5;
/** How far into a road not taken another vehicle still counts as in the way, m. */
const DIVERGE_SIGHT = 12;

// --- Changing lanes -------------------------------------------------------

/**
 * How much road a change takes: this many seconds of it, and never less than
 * `CHANGE_MIN_RUN` metres.
 *
 * A length rather than a duration, because a car changes lanes by steering: the
 * sideways movement is a consequence of the forward movement, so a driver who
 * is not moving is not moving across either. Timing it instead is what let a
 * stopped car slide sideways.
 *
 * The length depends on the speed because the steering does. At forty metres a
 * change is a lane's width over a long, shallow curve; nudging out of a crawling
 * queue is the same width over a few metres and a lot more lock, and a driver
 * who could only do the first would be stuck in the queue for ever.
 */
const CHANGE_SECONDS = 2.2;
const CHANGE_MIN_RUN = 7;
/** And below this a car is not rolling enough to steer across at all, m/s. */
const CHANGE_ROLLING = 1;


/** How many lanes across a driver will look for the turn they want. */
const CHANGE_HOPS = 2;
/** Clear road wanted ahead and behind in the lane being joined, m. */
const CHANGE_AHEAD = 7;
const CHANGE_BEHIND = 6;
/** And how much of the vehicle behind's speed to add to that, s. */
const CHANGE_CLOSING = 0.7;
/** Room left before the end of a lane; nobody swerves across a stop line. */
const CHANGE_HEADROOM = 7;
/** How much better the road ahead must be before changing for the sake of it. */
const OVERTAKE_GAIN = 1.8;
/** Clear road wanted beyond the time it takes to get out of the way, s. */
const MERGE_MARGIN = 0.6;
/**
 * Between these, how fast the road being joined has to be before a driver who
 * has run out of patience still holds out for a real gap, m/s.
 *
 * A roundabout's ring and a residential street sit below the first, a trunk road
 * above the second, and the city map's highway at 16.9 m/s most of the way up
 * the ramp. A ramp rather than a threshold because nothing about the road
 * changes at a particular speed; what changes is how much a driver already on it
 * would have to do to let somebody in.
 */
const MERGE_SLOW = 10;
const MERGE_FAST = 18;
/**
 * And how much of the judgement survives at the top of it, as a share of
 * `MERGE_MARGIN`.
 *
 * One: a driver joining a fast road out of patience asks for what a driver who
 * has just arrived asks for, and no less. Above one — holding out for *more*
 * than the ordinary margin — buys more of what this is for and costs somebody
 * else: at 1.5 the through road stops a third less often again, and a driver
 * turning off the major road waits 12.05 s where `does not hold a turn that
 * crosses nothing` allows 11. That bound is about a different failure and is not
 * this change's to spend.
 */
const FAST_MERGE_KEEN = 1;

/**
 * The floor under a merge margin on a road of this speed, as a share of
 * `MERGE_MARGIN`.
 *
 * Exported so the ramp can be checked on its own. Asserting it through a run
 * cannot be done honestly: changing a road's speed limit changes its flow, its
 * gaps and its queueing all at once, so two runs at two speeds differ for a
 * dozen reasons and the margin is not one that can be read back out of them.
 */
export function mergeFloor(limit: number): number {
  const fast = (limit - MERGE_SLOW) / (MERGE_FAST - MERGE_SLOW);
  return Math.max(0, Math.min(1, fast)) * FAST_MERGE_KEEN;
}
/**
 * How much harder a driver pulls away while clearing a merge onto a faster road.
 *
 * Nobody emerges from a side road onto a trunk at the same relaxed rate they
 * use pulling away from a queue. They get a move on, because the thing they are
 * standing on is somebody else's road and the whole cost of being there is how
 * long they take over it.
 *
 * This is *not* a licence to go faster: `free` still returns nothing once the
 * link's own limit is reached, and the cornering limit and any leader still cap
 * it as a minimum. All it does is reach that limit sooner, which is what
 * shortens the time the merge is occupied.
 *
 * Only onto a road that is genuinely faster. Between two arms of the same
 * street there is nothing to hurry for, and a turn taken briskly for no reason
 * reads as a driver who has misjudged it.
 */
const HURRY = 1.6;
/** Within this of the line, a driver is taking the gap rather than eyeing it, s. */
const RESERVE_TIME = 0.4;
/** How far back the traffic being joined is looked for, m, and in how many hops. */
const PRIORITY_REACH = 70;
const PRIORITY_HOPS = 6;
/** Clearance kept around a vehicle at a crossing point, m. */
const CROSS_CLEARANCE = 2.4;
/**
 * How near a conflict point another driver has to be for this one to defer to
 * them: a fixed margin, m, and how far ahead their speed carries them, s.
 */
const CONFLICT_REACH = 2.4;
const CONFLICT_LOOKAHEAD = 1.5;
/**
 * Where a driver stops for a mid-lane signal, m short of the line.
 *
 * The bars start a metre and a half past it and the bonnet is ahead of the
 * point the distance is measured to, so stopping *on* the line puts the front
 * of the car over the paint.
 */
const STOP_LINE_GAP = 3;
/**
 * Nearer than this and an amber is run rather than braked for, m.
 *
 * Not a rule about driving, a rule about the model: the signal changes between
 * one step and the next, and a driver who happens to be two metres from the
 * line when it does cannot stop without decelerating harder than a car can.
 * Committing is what a real driver does there too.
 */
const STOP_LINE_COMMIT = 5;
/**
 * How close to a pedestrian crossing counts as standing on it, m, before the
 * distance covered in a headway is added on top.
 *
 * The speed term is the part that matters. A fixed six metres is fine for a car
 * crawling out of a junction and useless for one doing thirty: it does not
 * claim the crossing until it is under a second away, by which time somebody
 * has already stepped onto it and neither of them can do anything about it.
 */
const CROSSING_REACH = 6;
/** And in time, either side of when it is there, s. */
const CROSS_MARGIN = 0.7;

// --- Population -----------------------------------------------------------

/** Gap needed at the start of a lane before another vehicle appears, m. */
const SPAWN_GAP = 16;


/**
 * How near a lane's own start a neighbour has to run to count as alongside it,
 * and how far along that neighbour has to already be, m.
 */

/** Largest step the integrator takes; longer frames are split. */

/**
 * A kind of vehicle: how big it is, how it drives, and how often it appears.
 *
 * `style` indexes the run's table, and it is the only thing the simulation says
 * about appearance — a number a renderer maps to a mesh and a colour. Anything
 * more (paint, materials, wheel count) would be presentation leaking into the
 * side that has to stay portable.
 *
 * It is an *input*, because a game has models for particular cars and the
 * simulation has to drive those rather than five hardcoded boxes. Length and
 * width are not decoration: they feed the following model, so a longer car
 * arriving where a shorter one would have changes every gap behind it for the
 * rest of the run. Two machines that must agree need the same table in the same
 * order, which is why a trace records the one it ran with.
 */
export interface VehicleType {
  length: number;
  width: number;
  /** Multiplier on the road's free-flow speed. */
  speedScale: number;
  /**
   * Multiplier on how briskly this kind pulls away, against the following
   * model's own `ACCEL`. Absent is 1, which is that figure unchanged.
   *
   * Separate from `speedScale` because they are different facts about a
   * vehicle: how fast it likes to go, and how long it takes to get there. A van
   * that cruises at the limit still leaves a junction slowly, and a hatchback
   * that is quick away is not thereby faster down the road.
   *
   * Applied to the acceleration a driver has *already* settled on — see
   * `plan`, where it scales what survived every limit rather than the free-road
   * term alone — and only while that is positive. Braking is not scaled: a car
   * that pulls away smartly does not thereby stop harder, and the gaps every
   * driver keeps are the following model's to decide, not a catalogue's.
   *
   * It does not reach `timeToCover`, which is the arbitration's forecast of how
   * long a driver takes to cross a point. That stays a generic driver on
   * purpose: it is asked about *other* people's vehicles as much as one's own,
   * and both ways round the error from assuming the model's own figure is
   * conservative — a brisk car reserves a slightly longer window than it needs,
   * and whoever is waiting for one waits a moment longer than they must.
   */
  accelScale?: number;
  /** Relative likelihood of appearing. Any positive number; only ratios matter. */
  weight: number;
}

/**
 * The table used when a caller does not supply one.
 *
 * The acceleration figures are a scale on `ACCEL`, 1.9 m/s²: 2.4 m/s² for the
 * small hatchback down to the model's own figure for the van, so the fleet
 * averages about 2.2. Chosen by what it does to the traffic rather than from any
 * manufacturer's figure, and swept rather than guessed — across ten scenes and
 * seven seeds each it puts 3 to 4% more vehicles through, and about half of that
 * is already there at half the boost. Twice this much reverses it: the junctions
 * fill faster than they empty and the figure comes back down.
 */
export const VEHICLE_TYPES: readonly VehicleType[] = [
  { length: 4.3, width: 1.82, speedScale: 1.0, accelScale: 1.2, weight: 1 },
  { length: 4.7, width: 1.86, speedScale: 1.02, accelScale: 1.15, weight: 1 },
  { length: 4.1, width: 1.76, speedScale: 0.98, accelScale: 1.25, weight: 1 },
  { length: 5.2, width: 1.95, speedScale: 0.94, accelScale: 1.1, weight: 1 },
  { length: 6.8, width: 2.15, speedScale: 0.82, accelScale: 1.0, weight: 1 },
];

/**
 * Road a stationary car takes up, m: the table's mean length plus the gap the
 * following model keeps at a standstill.
 *
 * The mean rather than the largest, because a lane holds a mixture and sizing it
 * for a run of lorries under-counts every real lane. It is only ever used to work
 * out how many cars a network can hold, never to place one.
 *
 * Per run rather than a constant, because the table is an input: a fleet of
 * lorries fills a lane at half the count a fleet of hatchbacks does, and a
 * network sized by the default table would be asked to hold either.
 */
const jamSpacingOf = (types: readonly VehicleType[]): number =>
  types.reduce((total, type) => total + type.length, 0) / types.length + MIN_GAP;

/**
 * How much of that a network is allowed to be asked to hold.
 *
 * Half, and it is a defence rather than a tuning knob: `density` is an input, and
 * nothing stopped it asking for more cars than the roads can hold and still move.
 * Measured on a four-by-four grid, filling to 79% of standstill capacity locked
 * solid — eight hundred and ninety cars stopped for the last three thousand five
 * hundred ticks of the run and never moving again — while 62% crawled at 0.5 m/s
 * with drivers waiting two minutes, and 48% flowed. There is no watchdog for the
 * first case, because forcing a car into a junction spends road rather than making
 * it: at that occupancy the answer is not to put the cars there.
 *
 * Half is under the lock with margin and above anything the demo asks for, so it
 * binds on a runaway and on nothing else.
 */
const FLOW_SHARE = 0.5;

export interface Vehicle {
  /**
   * Who this is: the lane it joined the network on, the tick it did, and where
   * along that lane it arrived.
   *
   * Derived, never allocated. A counter is simpler and is the one thing
   * identity here may not be — a replay that changes *whether* some vehicle
   * spawned shifts every id issued after it, so every car downstream of the
   * change becomes a different car, with a different colour, a different turn,
   * and a different place in every tiebreak. Every part of this is a fact about
   * the vehicle itself, so it survives anything happening to anybody else.
   *
   * The last part is the position rather than an index among that tick's
   * arrivals, which is what an index would be for: two vehicles cannot arrive on
   * one lane at one tick within a centimetre of each other, so it separates them
   * just as well, and unlike an index it does not change when the vehicle beside
   * it turns out not to have fitted.
   */
  readonly id: string;
  /** Index into `VEHICLE_TYPES`. */
  readonly style: number;
  readonly length: number;
  readonly width: number;

  /** Id of the lane or link currently being driven. */
  pathId: string;
  /** True when `pathId` names a link rather than a lane. */
  onLink: boolean;
  /** Front bumper's distance along the current path, m. */
  distance: number;
  /** m/s. */
  speed: number;

  /** The link this vehicle will take at the end of its lane, if any. */
  nextId: string | null;
  /** Whether it has been given permission to take that link. */
  cleared: boolean;
  /** When it started asking, or -1 when it is not asking. */
  /** Tick this driver started waiting at, or -1 if it is not. */
  since: number;

  /**
   * Consecutive ticks this driver has been refused a junction *for want of room
   * on the far side*, and for no other reason. Zero whenever they are not.
   *
   * A second clock next to `since`, and the extra field is the whole reason the
   * watchdog does not quietly replace the rule it exists to bend. `since` counts
   * every tick a driver has been asking, a red phase included, so on `since` a
   * driver arriving at green after a full cycle is indistinguishable from one in a
   * deadlock. Both were built and measured, over six thousand ticks each:
   *
   *                              forced entries per tick
   *                              this clock      on `since`
   *   signalised crossroads         0.00            0.09
   *   the same, light traffic       0.00            0.10
   *   grid at the capacity cap      0.57            2.02
   *
   * Zero, twice. The watchdog never fires on a network that is not in trouble,
   * and fires half a dozen times a second on the one that is. Clocked on `since`
   * it fires steadily on a junction with nothing wrong with it, which does not read
   * as a bug — it reads as 22% more mean speed, because `roomBeyond` is conservative
   * and overruling it does move more cars. That is the trap. The design's rule is
   * that a car is never admitted unless its exit has room, and a watchdog firing on
   * every approach every few seconds has not bent that rule for an emergency, it has
   * deleted it and kept the name.
   *
   * Neither clock can run a red light — `allowed` asks the signal first and does not
   * consult either of them. The difference is only how often the watchdog speaks.
   */
  blocked: number;

  /**
   * True when braking hard enough to show it.
   *
   * A decision rather than a pose — the sign of the acceleration this driver
   * chose — so it stays here while the position and the facing live in `Bodies`.
   */
  braking: boolean;

  /**
   * Sideways displacement from the lane's centre, m, positive to the right.
   *
   * A lane change happens at once in the model — the vehicle is on the new lane
   * from that moment — and this is what makes it look like a manoeuvre rather
   * than a jump: it starts a lane's width toward the lane just left and eases
   * to nothing. Keeping the logical position on exactly one lane is what lets
   * the following model stay as simple as it is.
   *
   * Derived from `swing` and `across` rather than integrated, so the path taken
   * is a definite shape rather than whatever the steps happened to add up to.
   */
  offset: number;
  /**
   * How much of a change is still to come: 1 at the start, 0 when it is over.
   *
   * The manoeuvre is a shape, and this is the position along it. An eased shape
   * matters more than it sounds: moving across at a constant rate means
   * starting and stopping the sideways movement instantly, which is a car that
   * pivots on the spot twice rather than one that steers out and back.
   */
  across: number;
  /** The whole sideways distance of that change, m, signed like `offset`. */
  swing: number;
  /** And how much road it takes, m, fixed when it starts so the shape is one shape. */
  run: number;
  /**
   * The lane a change is still coming out of, or null when not mid-change.
   *
   * A car half way across is in two lanes at once, whatever the model says
   * about it being on one. Naming the other one is what lets both sides of the
   * manoeuvre see it: the driver still has to get past what is in front of them
   * in the lane they are leaving, and whoever is behind them there is still
   * following a car that has not gone yet.
   */
  leaving: string | null;
  /** Where along that lane the body still is, m. */
  leavingAt: number;
  /** The turn this driver means to make at the end of the road, if any. */
  wants: LaneTurn | null;
  /**
   * How many lanes this driver has started since it arrived.
   *
   * Load-bearing, and only because every choice is a hash now. A hash of
   * (who, where) gives the same answer however often it is asked — so a driver
   * arriving back on a lane it has driven before would take the same exit again,
   * and again, and a ring road would fill up with traffic that can never come
   * off it. Counting the lanes makes each arrival a different question.
   *
   * It belongs in the hash's *input*, where its effect stops at this one
   * vehicle. In the weights instead it would make every driver's turn depend on
   * it, which is the shape of bug where a late event changes the route of cars
   * nowhere near it.
   */
  visits: number;
  /**
   * How many lanes this driver means to cross before leaving, from its own id.
   *
   * A trip, and the whole mechanism by which the population comes *down*. When the
   * day curve falls through the evening the network has to empty, and there are two
   * ways to do that. Removing cars because a count says there are too many is a
   * decision taken on a city-wide number, so a late event that changes the count by
   * one changes which car is removed on the other side of the map — the long-range
   * coupling that makes a rollback expensive and a divergence likely. Instead each
   * car carries its own ending, hashed from its identity when it appears, and
   * nothing about it depends on any other car.
   *
   * Counted in lanes rather than metres because `visits` already counts them: a trip
   * needs no running total of its own, so the state a rollback restores does not
   * grow by anything but this constant.
   */
  readonly trip: number;

  /** Scratch: position within its path's queue, tail first. */
  slot: number;
  /** Scratch: acceleration decided this step. */
  accel: number;
}

export interface TrafficOptions {
  /**
   * Somewhere to publish what is standing on a pedestrian crossing, and to read
   * whether anybody else is. Optional, and without one the simulation behaves
   * exactly as it did before crossings were shared — which is the property that
   * keeps this an optional dependency rather than a third package to ship.
   */
  occupancy?: Occupancy;
  /** Vehicles per kilometre of lane. */
  density?: number;
  /** Which side traffic keeps to. Affects which turn is the easy one. */
  drivingSide?: 'left' | 'right';
  /** Fixed so a run is reproducible; tests depend on it. */
  seed?: number;
  /**
   * The kinds of vehicle to spawn, indexed by `Vehicle.style`.
   *
   * Defaults to `VEHICLE_TYPES`. An empty list is treated as absent rather than
   * as a request for no traffic.
   */
  vehicleTypes?: readonly VehicleType[];
  /**
   * How long a day is, in ticks, or 0 for no day at all.
   *
   * With a day, the population follows an authored curve — quiet overnight, two
   * commutes, a busy flat middle — and the density setting becomes what the network
   * holds at *rush hour* rather than always. `DAY_TICKS` in `Population.ts` is a
   * sensible value; the default is 0, so a simulation nobody told holds a steady
   * population.
   */
  dayTicks?: number;
  /**
   * How a driver's acceleration is worked out.
   *
   * The brief asks for the following rule to sit behind one interface so it can be
   * swapped without touching data, events or tests. It is also the seam a
   * *representation* swaps at: `fixedFollowing` computes the same three shapes in
   * integers, and running the whole simulation through it is what says whether a
   * port's arithmetic holds up.
   */
  following?: Following;
  /**
   * How hard a driver is willing to corner, in metres per second squared.
   *
   * The one number behind "slow down for the bend". A driver's speed is capped
   * at `sqrt(corneringAccel / curvature)` over the bends within braking
   * distance, so a tight junction turn is taken slowly and a sweep is not.
   *
   * Three is normal brisk driving. One and a half is the comfort standard used
   * for buses and rail and reads as very cautious; four is firmer and keeps more
   * momentum through junctions. Ten is about a gravel-strewn racetrack, and is
   * roughly what the simulation allowed before this existed: the demo network's
   * tightest roundabout entry asks eighteen of its geometry, and a run of it
   * measured a peak of 9.3.
   *
   * Zero switches it off, which is the old behaviour: the flat per-turn caps in
   * `crossingSpeed` and nothing else.
   */
  corneringAccel?: number;
}

/**
 * Anything a conflict can be measured along: a lane inside a node, or a link.
 *
 * Both publish and both are crossed. The union exists because a roundabout's
 * circulating traffic is on lanes, so "the paths that cross each other inside a
 * node" is not the same set as "the links".
 */
interface LaneCrossed {
  readonly id: string;
  readonly length: number;
  readonly conflicts: LaneConflict[];
}

/** A driver asking to cross a node, and how far off the line they are. */
interface Claim {
  vehicle: Vehicle;
  link: LaneLink;
  far: number;
}

/** Another path in the same fork mouth, with both measured from the fork. */
interface Peer {
  path: string;
  /** Where this vehicle's own path begins, past the fork. */
  mine: number;
  /** Where the peer's path begins, past the same fork. */
  theirs: number;
}

/** Traffic with right of way over a lane, and how far it is from reaching it. */
interface Feeder {
  path: string;
  /** Distance from that path's start to the lane in question. */
  run: number;
  /**
   * The link a driver on that path has to take next to still be coming this
   * way, or null when they are already on it and committed.
   *
   * What turns "everybody on the road behind" into "everybody on the road
   * behind who is actually coming". A driver indicating off is not traffic to
   * wait for, and waiting for them is the difference between a side road that
   * takes the next gap and one that sits through it. See `heading`.
   */
  via: string | null;
}

/** When one crossing point is spoken for, and by traffic on which link. */
interface Window {
  link: string;
  from: number;
  to: number;
}

/** One key for a crossing, whichever of its two links is asking. */
// `<` on two strings compares UTF-16 code units, one by one. A port must do the
// same — `string.CompareOrdinal` in C#, never a culture-aware compare — or two
// ids that sort one way here sort the other way there. The key is only ever a
// map key, so any injective pairing would do; what matters is that both sides
// pick the same one for the same pair.
const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface TrafficStats {
  count: number;
  /** Vehicles moving at more than walking pace. */
  moving: number;
  /** Mean speed over all vehicles, m/s. */
  meanSpeed: number;
  /**
   * Drivers whose deadlock clock has run out: permitted to go, nowhere to go, and
   * waiting long enough that the junction is about to let them in anyway.
   *
   * Derived, not stored. Here because the number a watchdog has to be judged on is
   * how often it fires on a network that was going to be fine — see `blocked`.
   */
  stuck: number;
}

export class Traffic {
  vehicles: Vehicle[] = [];
  /**
   * Whole ticks since the network was set. The clock of record.
   *
   * An integer rather than accumulated seconds because it is what the signals
   * are read from, and `+= dt` twenty times a second is a float that depends on
   * every step that came before it. A count cannot drift, and two clients on the
   * same tick are on the same instant by construction rather than by luck.
   */
  tick = 0;

  density: number;
  drivingSide: 'left' | 'right';

  private topology: LaneTopology = { lanes: [], links: [], nodes: [], portals: [] };
  private readonly laneById = new Map<string, LaneLogic>();
  private readonly linkById = new Map<string, LaneLink>();
  private readonly nodeById = new Map<string, LaneNetworkNode>();
  /**
   * Where traffic may appear, and the lane each one is on.
   *
   * Read from the contract rather than worked out. It used to be derived here — a
   * lane nothing fed into, unless a neighbour joined it from behind — and that test
   * is a question about geometry, which is the one thing this file may not look at.
   * The bake answers it once and hands over a list.
   */
  private entries: { portal: LanePortal; lane: LaneLogic }[] = [];
  /** And the lanes traffic may leave by, for a driver whose trip is done. */
  private readonly ways = new Set<string>();
  /** The whole weight of the entry portals, so a roll has a total to go against. */
  private entryWeight = 0;
  /**
   * Whether any lane in this network has a link crossing it.
   *
   * Lanes carrying conflicts is a roundabout thing — a multi-lane ring specifically
   * — and every other network has none at all, so the two places that consider a
   * lane's conflicts can skip a map lookup per vehicle per tick on all of them.
   *
   * Kept for that reason and not because it was needed: a first measurement seemed
   * to show the lane-conflict path costing 50%, and measuring it properly — same
   * harness, best of three, against the commit before — showed 1.12 ms a tick
   * against 1.19, so the change is if anything slightly *faster* and the 50% was
   * two different benchmark setups being compared. The demo has no multi-lane ring,
   * so it exercises none of this either way.
   */
  private laneConflicts = false;

  /**
   * The turns a lead protects, each with the through movements it crosses: at a
   * node with a lead, every turn crossing a through that shares its green. From
   * the network, once; see `holdLeads`.
   */
  private readonly protects = new Map<string, string[]>();
  /** The through movements at nodes with a lead — the ones a lead can hold. */
  private leadThroughs: LaneLink[] = [];
  /**
   * The same two, keyed by the lane the movement leaves, so a signal head can
   * ask about the approach it stands over. See `aspect` and `leading`.
   */
  private readonly throughsFrom = new Map<string, string[]>();
  private readonly protectsFrom = new Map<string, string[]>();
  /** Through movements the lead is holding at red this tick. Rebuilt by `holdLeads`. */
  private readonly holding = new Set<string>();
  /**
   * Through movements whose lead has ended early this stage, each with the tick
   * the stage began — so an entry from a past stage is recognisable as stale,
   * and a restore into the middle of a stage knows what the stage has already
   * decided. The one piece of state the signals keep outside the tick, and it
   * is in the snapshot and the checksum for that reason. See `holdLeads`.
   */
  private readonly released = new Map<string, number>();

  /**
   * The most cars this network may be asked to hold, from the bake and nothing
   * else — so every client works it out identically and it never moves.
   */
  private roomFor = Infinity;

  /**
   * The same figure, for a readout.
   *
   * Worth exposing because a cap nobody can see is indistinguishable from a
   * simulation that has stopped filling for some other reason — which is exactly
   * the confusion the app's density slider would otherwise cause, since the demo
   * reaches its cap at 68 cars per kilometre and the slider used to stop at 70.
   */
  get capacity(): number {
    return this.roomFor;
  }
  /** Vehicles on each path, ordered from the tail of the queue forward. */
  private readonly occupants = new Map<string, Vehicle[]>();
  /** Paths that share the mouth of a fork, and how far each begins past it. */
  private readonly peers = new Map<string, Peer[]>();
  /** Traffic with right of way over each lane, for anyone joining it. */
  private readonly priority = new Map<string, Feeder[]>();
  /** Give-way links landing on each lane: traffic that may pull out in front. */
  private readonly merging = new Map<string, string[]>();
  /**
   * Every link landing on each lane, give-way or not.
   *
   * `merging` holds only the ones that have to give way, which is the right set
   * for deciding who waits. This is the set for deciding whether a lane is
   * *about to be occupied*, and that is every link that discharges into it.
   */
  private readonly landing = new Map<string, LaneLink[]>();
  /** Vehicles part-way out of each lane, which are still in it. */
  private readonly straddling = new Map<string, Vehicle[]>();
  /** Real time carried over from the last `update` that did not fill a tick. */
  private carry = 0;

  /** Simulated seconds, derived. Nothing decides anything from this. */
  get time(): number {
    return this.tick * TICK;
  }
  private seed: number;
  private readonly model: Following;
  /** See `TrafficOptions.corneringAccel`. */
  private readonly corneringAccel: number;
  /** Per path, the corner speed of its tightest bend. See `tightest`. */
  private readonly tightestOn = new Map<string, number>();
  /** How long a day is, in ticks; 0 for a flat population. */
  readonly dayTicks: number;
  private readonly occupancy?: Occupancy;
  /**
   * Everything asked of the simulation from outside, in one ordered log.
   *
   * Public so a host can read it back to broadcast, and because a replay is the
   * log plus a tick count and nothing else. Nothing writes to it except through
   * `submit`, which is what stamps the tick that makes it agree everywhere.
   */
  readonly log = new EventLog();
  /** What the log has produced, as of the last tick applied. */
  private conditions: Conditions = noConditions();
  /** This host's own counter, so its events never tie with each other. */
  private sequence = 0;
  /** What this host calls itself in the order. */
  sourceId = 'local';
  /** Reused between steps so publishing costs no allocation. */
  private readonly standing = new Set<string>();

  /** The kinds of vehicle this run spawns, and their weights summed. */
  readonly vehicleTypes: readonly VehicleType[];
  private readonly typeWeight: number;
  /** Road a stationary car of this run's fleet takes up, m. */
  private readonly jamSpacing: number;

  constructor(options: TrafficOptions = {}) {
    this.occupancy = options.occupancy;
    this.density = options.density ?? 22;
    this.drivingSide = options.drivingSide ?? 'right';
    this.seed = options.seed ?? 20250815;
    this.model = options.following ?? doubleFollowing;
    this.corneringAccel = options.corneringAccel ?? 3;
    this.dayTicks = Math.max(0, options.dayTicks ?? 0);
    this.vehicleTypes =
      options.vehicleTypes && options.vehicleTypes.length > 0 ? options.vehicleTypes : VEHICLE_TYPES;
    // Summed left to right, and the pick below walks the same way, so the
    // thresholds a port compares against are the same doubles.
    let weight = 0;
    for (const type of this.vehicleTypes) weight += type.weight;
    this.typeWeight = weight;
    this.jamSpacing = jamSpacingOf(this.vehicleTypes);
  }

  /**
   * Which kind of vehicle a roll produces, drawn by weight.
   *
   * One roll scaled to the summed weights, then a walk along the running total.
   * With every weight at one this is exactly `floor(roll * count)` — the
   * thresholds are whole numbers, so the same roll lands in the same bucket —
   * which is why runs recorded before weights existed still replay.
   */
  private pickType(roll: number): number {
    const types = this.vehicleTypes;
    const pick = roll * this.typeWeight;
    let style = 0;
    let edge = types[0].weight;
    while (style < types.length - 1 && pick >= edge) edge += types[++style].weight;
    return style;
  }

  /**
   * Point the simulation at a network, keeping whatever traffic still fits.
   *
   * The road system rebuilds its whole lane network on every edit, including
   * every frame of a drag. Throwing the traffic away each time would make the
   * road undriveable while it was being edited, so a vehicle survives as long
   * as the path it is on still exists and is still long enough to hold it.
   * Anything else is removed — which is the honest answer when the road it was
   * driving on has just been deleted.
   */
  setNetwork(network: LaneTopology): void {
    this.topology = network;
    this.laneById.clear();
    this.linkById.clear();
    this.nodeById.clear();
    // Keyed by path id, and a new network reuses the ids for different shapes.
    this.tightestOn.clear();
    for (const lane of network.lanes) this.laneById.set(lane.id, lane);
    for (const link of network.links) this.linkById.set(link.id, link);
    for (const node of network.nodes) this.nodeById.set(node.id, node);

    this.protects.clear();
    this.protectsFrom.clear();
    this.throughsFrom.clear();
    this.leadThroughs = [];
    this.holding.clear();
    this.released.clear();
    for (const link of network.links) {
      if (link.yield !== 'signal' || link.group < 0 || !link.nodeId) continue;
      const node = this.nodeById.get(link.nodeId);
      if (!node || node.leadTicks <= 0) continue;
      if (link.turn === 'through') {
        this.leadThroughs.push(link);
        push(this.throughsFrom, link.from, link.id);
        continue;
      }
      const crossed: string[] = [];
      for (const c of link.conflicts) {
        const other = this.linkById.get(c.path);
        if (other?.turn === 'through' && other.nodeId === link.nodeId && other.group === link.group) {
          crossed.push(other.id);
        }
      }
      if (crossed.length > 0) {
        this.protects.set(link.id, crossed);
        for (const through of crossed) push(this.protectsFrom, link.from, through);
      }
    }

    this.entries = [];
    this.ways.clear();
    this.entryWeight = 0;
    this.laneConflicts = network.lanes.some((lane) => lane.conflicts.length > 0);

    // Counted per lane and then summed, rather than from the total length, because
    // a lane shorter than one car holds none and rounding the total would hand it
    // a fraction of one. Which is the same reason the brief puts the limit on the
    // lane: it is a property of the road, not of the network's size.
    let jam = 0;
    for (const lane of network.lanes) jam += Math.floor(pathLength(lane) / this.jamSpacing);
    this.roomFor = Math.max(1, Math.floor(jam * FLOW_SHARE));
    for (const portal of network.portals) {
      const lane = this.laneById.get(portal.lane);
      if (!lane) continue;
      if (portal.exit) this.ways.add(portal.lane);
      if (!portal.entry) continue;
      this.entries.push({ portal, lane });
      this.entryWeight += portal.weight;
    }
    this.indexForks(network);
    this.indexPriority(network);

    const kept: Vehicle[] = [];
    for (const vehicle of this.vehicles) {
      const path = this.pathOf(vehicle);
      // Gone, or shortened past where this vehicle was standing on it.
      if (!path || vehicle.distance > pathLength(path)) continue;

      vehicle.cleared = false;
      vehicle.since = -1;
      vehicle.blocked = 0;
      // Its onward choice may have been down a road that no longer exists.
      if (!vehicle.onLink) {
        vehicle.wants = this.chooseTurn(vehicle.pathId, vehicle.id, vehicle.visits);
        vehicle.nextId = this.pickExit(vehicle.pathId, vehicle.wants, vehicle.id, vehicle.visits, vehicle.trip);
      }
      kept.push(vehicle);
    }
    this.vehicles = kept;
  }

  /**
   * Work out which paths share the mouth of a fork.
   *
   * Where a lane forks, the two ways out start at the same place and separate
   * over the next several metres. Until they have, a vehicle on one is beside a
   * vehicle on the other, and each has to see the other or they pass through
   * each other — which is what happens when a driver stops half way across into
   * a full turn pocket and the traffic behind carries on down the lane it is
   * still sitting in.
   *
   * Measured from the fork itself rather than from each path's own start, so
   * the two are directly comparable: whoever is further past the fork is in
   * front, whichever branch they took. Indexed once because it is a property of
   * the network, not of the traffic.
   */
  private indexForks(network: LaneTopology): void {
    this.peers.clear();

    for (const lane of network.lanes) {
      const forks = lane.exits
        .map((id) => this.linkById.get(id))
        .filter((link): link is LaneLink => !!link && !link.nodeId);
      if (forks.length < 2) continue;

      // Each branch is the link itself, then the lane it lands on.
      const branches = forks.map((link) => {
        const reach = [{ path: link.id, at: 0 }];
        const to = this.laneById.get(link.to);
        if (to) reach.push({ path: to.id, at: pathLength(link) });
        return reach;
      });

      for (let i = 0; i < branches.length; i++) {
        for (let j = 0; j < branches.length; j++) {
          if (i === j) continue;
          for (const mine of branches[i]) {
            for (const theirs of branches[j]) {
              const list = this.peers.get(mine.path);
              const entry = { path: theirs.path, mine: mine.at, theirs: theirs.at };
              if (list) list.push(entry);
              else this.peers.set(mine.path, [entry]);
            }
          }
        }
      }
    }
  }

  /**
   * Work out, for each lane, whose traffic a driver joining it must wait for.
   *
   * A give-way line does not mean "stop until the junction is empty" — it means
   * "wait for the traffic you are joining". Crossing traffic is a conflict and
   * is answered by the reservation of a shared point; *merging* traffic never
   * shares a point with you until it is too late, because you are both aiming
   * at the same lane and only meet at its mouth.
   *
   * So the rule is read off the network rather than off the junction's type: a
   * link with no yield is traffic with right of way, and anything joining the
   * lane it feeds gives way to it. That answers a roundabout — where the whole
   * question is whether there is a gap on the ring — and an unsignalised
   * crossroads, where a driver turning into a road must wait for what is
   * already coming along it. At a signalised node nothing has bare priority, so
   * nothing here applies and the phases do the work.
   *
   * The walk back keeps going until it is far enough away to be out of the
   * question, rather than stopping at the lane next door. Stopping short is how
   * a driver joins in front of something they could not see: a roundabout is
   * cut at every entry and exit, so the arc immediately upstream of one can be
   * two metres long, and a look-back that ends there sees a quarter of a second
   * of the traffic it is supposed to be waiting for.
   */
  private indexPriority(network: LaneTopology): void {
    this.priority.clear();
    this.merging.clear();
    this.landing.clear();

    const feedsInto = new Map<string, LaneLink[]>();
    for (const link of network.links) {
      const arriving = this.landing.get(link.to);
      if (arriving) arriving.push(link);
      else this.landing.set(link.to, [link]);
    }
    for (const link of network.links) {
      if (link.yield !== 'none') {
        const joining = this.merging.get(link.to);
        if (joining) joining.push(link.id);
        else this.merging.set(link.to, [link.id]);
        continue;
      }
      const list = feedsInto.get(link.to);
      if (list) list.push(link);
      else feedsInto.set(link.to, [link]);
    }

    for (const lane of network.lanes) {
      if (!feedsInto.has(lane.id)) continue;

      const found: Feeder[] = [];
      // A ring is a cycle, so the walk has to remember where it has been or it
      // goes round for ever.
      const seen = new Set<string>([lane.id]);

      const walk = (from: string, run: number, hop: number): void => {
        if (hop >= PRIORITY_HOPS || run >= PRIORITY_REACH) return;
        for (const link of feedsInto.get(from) ?? []) {
          if (seen.has(link.id)) continue;
          seen.add(link.id);
          const viaLink = run + pathLength(link);
          found.push({ path: link.id, run: viaLink, via: null });

          const upstream = this.laneById.get(link.from);
          if (!upstream || seen.has(upstream.id)) continue;
          seen.add(upstream.id);
          const viaLane = viaLink + pathLength(upstream);
          // A driver on the lane is only coming this way if they mean to take
          // the link that reaches it.
          found.push({ path: upstream.id, run: viaLane, via: link.id });
          walk(upstream.id, viaLane, hop + 1);
        }
      };

      walk(lane.id, 0, 0);
      if (found.length > 0) this.priority.set(lane.id, found);
    }
  }

  /**
   * A number in [0, 1) from a hash of what the decision is about.
   *
   * There is no generator here and no stream, deliberately. A stream is mutable
   * state that a replay has to reproduce draw for draw: one extra call anywhere
   * shifts every decision made after it, so a rollback that changes whether one
   * car spawned re-rolls the turn of every car in the city. A hash of the
   * decision's own inputs gives the same answer whenever it is asked, in any
   * order, after any replay.
   *
   * `kind` keeps two decisions about the same thing apart, so a driver does not
   * pick its colour and its turn out of one number. `nonce` is whatever makes
   * this asking distinct from the last — a visit count, or the tick.
   *
   * The divisor is a power of two, so the conversion is exact rather than nearly
   * exact, and everything above it is integer arithmetic.
   */
  private roll(about: string, kind: number, nonce: number): number {
    let h = mixInt(0x811c9dc5, this.seed);
    h = mixText(h, about);
    h = mixInt(h, kind);
    h = mixInt(h, nonce);
    return avalanche(h) / 4294967296;
  }

  /** Empty the roads and refill them from scratch. */
  reset(): void {
    this.vehicles = [];
    this.tick = 0;
    this.carry = 0;
    // A lead released in the stage the clock is being put back into would read as
    // this run's decision; the first stage after a reset has made none yet.
    this.released.clear();
    this.holding.clear();
    this.seedNetwork();
  }

  /** Take every vehicle off the road, leaving the clock running. */
  clear(): void {
    this.vehicles = [];
  }

  /**
   * Scatter traffic across every lane at once.
   *
   * Waiting for vehicles to arrive from the edges leaves the middle of a
   * network empty for a minute or more, which is no use for looking at it.
   * Spacing them evenly within each lane guarantees the starting state has no
   * overlaps to resolve, and skipping spots that are already taken makes this
   * safe to call again on a road that is already busy.
   *
   * `wanted` is how many to lay down, and it defaults to the target because
   * filling an empty network is what this is mostly for. It is a parameter because a
   * *top-up* wants the shortfall instead: seeding a whole target onto a road that
   * already holds most of one asks for both, and however much of the surplus finds
   * room is a population above target that can only drain. See `restock`, which has
   * the measurements.
   */
  seedNetwork(wanted = this.target()): void {
    this.queue();
    // Spaced to hit the target for *this* tick, not the base. With a day running,
    // seeding to the base at midnight put ten times the night-time population on the
    // network at once and gridlocked it — which is what a spacing that ignores the
    // curve does, and it took fifteen failing tests to say so.
    //
    // Road over cars, rather than a spacing worked back from `density` and scaled by
    // how far the curve is from the base. That is the same number — the density and
    // the base cancel — and it is the same number *only while nothing caps the
    // target*, which is why it is written this way round now. Spacing from `density`
    // laid nine hundred cars on a grid whose target had been capped at five hundred:
    // the cap held every arrival for the rest of the run and was invisible at the one
    // moment it mattered, because seeding had already filled the network past it.
    let road = 0;
    for (const lane of this.network.lanes) road += pathLength(lane);
    const spacing = road / Math.max(wanted, 1);

    for (const lane of this.network.lanes) {
      const length = pathLength(lane);
      const count = Math.floor(length / spacing + this.roll(lane.id, ROLL_SCATTER, 0));
      const here = this.occupants.get(lane.id) ?? [];
      for (let i = 0; i < count; i++) {
        const at = ((i + 0.5) * length) / Math.max(count, 1);
        if (here.some((v) => Math.abs(v.distance - at) < SPAWN_GAP)) continue;
        this.add(lane, at, lane.speed * 0.6);
      }
    }
  }

  /**
   * Bring the population to whatever the density now asks for.
   *
   * The shortfall, not the target. Seeding a whole target's worth onto a road that
   * already holds most of one lays down both: turning the density up from 26 to 200
   * on the demo asked for 35 cars and put 44 on, because the 15 already driving were
   * never subtracted. Nothing *overlapped* — seeding skips anywhere there is no room
   * — so it read as a population that overshot and then drained, which is what a day
   * curve falling looks like anyway, and is why it survived being watched.
   *
   * ## It undershoots now, and that is the better way to be wrong
   *
   * Worth stating plainly, because the old arithmetic often landed *closer*: seeding
   * a whole target onto an existing population had most of the surplus rejected for
   * want of headway, and what was left was near the target by cancellation. Measured
   * over twenty-five combinations of warm-up and density step, though, the
   * cancellation failed a good share of the time — ten of them finished above
   * target, the worst by twelve cars — and this finished above it in none.
   *
   * Over is the expensive direction. A population past what the roads hold is a
   * density outside anything the following model was tuned against, which is a lane
   * change into an occupied space and a junction that will not clear; and it can only
   * come down by trips ending, over minutes. Under is what `arrivalsPerTick` exists
   * to close, at half a car a tick, in seconds. So this aims low and lets the
   * mechanism finish.
   */
  restock(): void {
    const target = this.target();
    if (this.vehicles.length > target) this.vehicles.length = Math.max(0, target);
    else this.seedNetwork(target - this.vehicles.length);
  }

  /** How many vehicles the current density calls for. */
  private target(): number {
    return targetAt(this.tick, this.base(), this.dayTicks);
  }

  /**
   * The population at the busiest hour, from the density setting.
   *
   * Split from `target` because the two answer different questions: this is what the
   * network is *sized* for, and `target` is what it should be holding right now. The
   * day curve peaks at 1, so the density slider still reads as "cars per kilometre
   * at rush hour".
   */
  private base(): number {
    let total = 0;
    for (const lane of this.network.lanes) total += pathLength(lane);
    // Not `Math.round`: JavaScript rounds a half up and .NET rounds it to even,
    // so the same network would ask for one more car on one side of a port than
    // the other. Floor of x + 0.5 says the same thing in both languages.
    const asked = Math.floor((total / 1000) * this.density + 0.5);
    // Capped, and capped *here* rather than at the portals, because a limit applied
    // where cars arrive is a limit enforced by rejection: the target stays high, the
    // shortfall never closes, and every portal is asked every tick for ever. Capping
    // the target means the network is simply not asked for cars it cannot hold.
    return asked < this.roomFor ? asked : this.roomFor;
  }

  /** How busy the day is now, 0 to 1, for a readout. Nothing decides from this. */
  get busyness(): number {
    return dayCurve(this.tick, this.dayTicks);
  }

  /** Where in the day the simulation is, 0 to 1. For a clock in the UI. */
  get dayAt(): number {
    return this.dayTicks > 0 ? (this.tick % this.dayTicks) / this.dayTicks : 0;
  }

  /**
   * Put the clock at a time of day, for somebody who does not want to wait for it.
   *
   * ## Forwards, always
   *
   * The tick is the clock of record and three things read it as one instant: a
   * waiting driver's `since`, the events in the log, and the signal cycle. Winding it
   * back would put all three in the future — a wait of minus four hours reads to the
   * deadlock watchdog as a driver who has been asking since before the network
   * existed — so this advances to the *next* occurrence of the time asked for, even
   * when that is nearly a whole day ahead.
   *
   * Which costs nothing, and that is the payoff for the population being a target
   * rather than a rate. Nothing between here and there is simulated: the target is a
   * pure function of the tick, so arriving at eight o'clock is the same state as
   * having driven there, and a rate would have had to be run tick by tick to find
   * out. The one thing that is *not* the same is the traffic itself — these are not
   * the cars that would have been here, they are cars for this hour — which is the
   * honest difference between skipping a day and simulating one.
   *
   * Waits move with the clock rather than being reset, so a queue that has been held
   * six seconds is still six seconds old on the other side of the jump. The
   * conditions are rebuilt from the log by the same call a rollback makes, so a skip
   * is not a second code path with its own bugs, and the population is restocked to
   * whatever the new hour asks for.
   */
  skipToDay(fraction: number): void {
    if (this.dayTicks <= 0) return;
    const within = ((fraction % 1) + 1) % 1;
    const want = Math.round(within * this.dayTicks) % this.dayTicks;
    const ahead = (want - (this.tick % this.dayTicks) + this.dayTicks) % this.dayTicks;
    // Already there: nothing to move. Everything below happens to be idempotent at
    // zero — the tick would not change, the rebuild is the same fold, and a restock
    // finds a population that already suits this hour — so this guard buys no
    // behaviour, only the saying of it. Kept for that: "already there, nothing to
    // do" is a clearer thing to read than three steps that each quietly amount to
    // nothing.
    if (ahead === 0) return;

    this.tick += ahead;
    // Waits are stated relative to the clock, so they travel with it. `-1` means
    // "not waiting" rather than naming a tick, and has to stay that.
    for (const vehicle of this.vehicles) if (vehicle.since >= 0) vehicle.since += ahead;
    // A lead released in a stage that is now hours in the past says nothing about
    // the stage the clock has landed in; `holdLeads` would drop it as stale anyway.
    this.released.clear();
    this.conditions = this.log.rebuild(this.tick);
    this.restock();
  }

  /**
   * One tick. The deterministic entry point.
   *
   * Anything that has to agree between machines drives this and counts the
   * calls; `update` below is the convenience for a single-player frame loop.
   */
  advance(): void {
    if (this.network.lanes.length === 0) return;
    this.tick += 1;
    this.step(TICK);
  }

  /**
   * Run whatever whole ticks a frame of real time covers, keeping the rest.
   *
   * The remainder is carried rather than dropped, so the simulation keeps real
   * time at any frame rate without the frame rate reaching the simulation. What
   * varies between two machines is then how many ticks each ran, which is a
   * thing a network can agree on; the contents of a tick are the same
   * everywhere.
   *
   * Capped so a backgrounded tab does not resume by teleporting every vehicle
   * through the junction it was waiting at.
   */
  update(seconds: number): void {
    if (this.network.lanes.length === 0) return;
    this.carry = Math.min(this.carry + seconds, MAX_CATCH_UP);
    while (this.carry >= TICK) {
      this.carry -= TICK;
      this.advance();
    }
  }

  /**
   * A number that changes whenever anything a decision rests on does.
   *
   * For catching a desync, and for catching it at the tick it happened rather
   * than three minutes later when the cars visibly disagree. Two clients on the
   * same tick with the same checksum are running the same world; the first tick
   * where they differ is the one to go and look at.
   *
   * Only the state that decides things goes in — where each vehicle is, how
   * fast, on what, and what it has committed to. Not the rendered pose, which
   * is derived and would make the hash sensitive to arithmetic that no driver
   * reads back. Vehicles are taken in id order so the answer describes the
   * state rather than the order the array happens to be in, and it is built
   * from integer operations only, so a port reproduces it exactly.
   */
  checksum(): number {
    let h = 0x811c9dc5;
    for (const vehicle of [...this.vehicles].sort(byId)) {
      h = mixText(h, vehicle.id);
      h = mixText(h, vehicle.pathId);
      h = mixDouble(h, vehicle.distance);
      h = mixDouble(h, vehicle.speed);
      h = mixDouble(h, vehicle.offset);
      h = mixInt(h, vehicle.onLink ? 1 : 0);
      h = mixInt(h, vehicle.since);
      // The watchdog clock decides things — it is what lets a driver past a full
      // far side — so it belongs here for the same reason `since` does.
      h = mixInt(h, vehicle.blocked);
    }

    // The conditions decide things, so they are part of the state a checksum is
    // about. Left out, the one thing this number exists to catch — two clients
    // whose event logs have diverged — would be the one thing it could not see,
    // and it would stay invisible until the queues had visibly grown apart.
    //
    // Taken in sorted order throughout, because a `Map` iterates in insertion
    // order here and in hash order in a port, and this must not be a number that
    // depends on which events happened to arrive first.
    for (const lane of [...this.conditions.closed].sort(byText)) h = mixText(h, lane);
    for (const lane of [...this.conditions.obstacles.keys()].sort(byText)) {
      h = mixText(h, lane);
      for (const obstacle of this.conditions.obstacles.get(lane) ?? []) {
        h = mixText(h, obstacle.key);
        h = mixDouble(h, obstacle.from);
        h = mixDouble(h, obstacle.to);
        h = mixDouble(h, obstacle.severity);
      }
    }
    for (const node of [...this.conditions.forced.keys()].sort(byText)) {
      h = mixText(h, node);
      h = mixInt(h, this.conditions.forced.get(node)!.stage);
    }
    // A lead that has ended decides what the throughs are shown for the rest of
    // the window, so two clients disagreeing about it are running two worlds.
    for (const link of [...this.released.keys()].sort(byText)) h = mixText(h, link);
    for (const id of [...this.conditions.held.keys()].sort(byText)) {
      h = mixText(h, id);
      const at = this.conditions.held.get(id) ?? null;
      // A place reported for a held car decides where it is, so it is state a
      // checksum is about. `null` — held wherever it stands — is its own value
      // rather than a distance, or two clients disagreeing about whether a place
      // was given would agree on the number.
      h = mixInt(h, at === null ? 0 : 1);
      if (at !== null) h = mixDouble(h, at);
    }

    return mixInt(h, this.tick);
  }

  // -------------------------------------------------------------------------
  // What the outside world may ask for
  // -------------------------------------------------------------------------

  /**
   * Ask for something, applying a few ticks from now.
   *
   * The only door in. A host that wants a lane blocked does not block it — it
   * submits, and every host including this one applies the same value on the
   * same tick. Which is the difference between a feature and a desync: an editor
   * that reached in and shut a lane would shut it on whichever tick that host
   * happened to be on, and two hosts are never on the same one at the same
   * instant.
   *
   * The returned event is what a host broadcasts, verbatim. It carries its own
   * tick, so a peer that receives it late does not have to guess when it was
   * meant to happen — and one that receives it *very* late puts it in the right
   * place in the log and replays, which is step 8.
   *
   * `lasting` is in ticks and defaults to five seconds for anything standing in
   * for a presence. A closure gets no expiry, because roadworks should not clear
   * themselves while a client is asleep; it is ended by another event.
   */
  submit(input: TrafficInput, lasting?: number): TrafficEvent {
    const applyTick = this.tick + APPLY_DELAY;
    const ttl = lasting ?? (input.kind === 'closure' ? Infinity : BLOCK_TTL);
    const event: TrafficEvent = {
      applyTick,
      sourceId: this.sourceId,
      sequence: this.sequence++,
      untilTick: ttl === Infinity ? Infinity : applyTick + ttl,
      input,
    };
    this.log.submit(event);
    return event;
  }

  /**
   * Take an event somebody else submitted.
   *
   * Separate from `submit` because it must not restamp: the tick and the
   * sequence in the event are what make every host apply it identically, so
   * anything that rewrote them would be inventing a different event. Returns
   * false for one already held, which is what makes a re-broadcast harmless.
   */
  receive(event: TrafficEvent): boolean {
    return this.log.submit(event);
  }

  /** What is in force right now. Read-only; the log is the only way to change it. */
  get inForce(): Conditions {
    return this.conditions;
  }

  /** The network as handed over, for a host that needs to name a lane in an event. */
  get network(): LaneTopology {
    return this.topology;
  }

  /**
   * What a group at a node is showing, override included — and, given the
   * approach a head stands over, what *that* traffic is being shown.
   *
   * The one reading a signal head should take, rather than calling
   * `signalAspect` itself: an event can force a stage, and a lamp still showing
   * the derived cycle while the drivers obey the override is the most visible
   * way for a renderer and a simulation to disagree. A protected lead is the
   * second such case and the reason for the `approach` — during one, the
   * throughs of the approach the turn crosses are held at red while their
   * group's lamp would otherwise be green, and a head that read the group alone
   * would show that traffic a green it is not being given. Named by lane,
   * because a lane is what a road system and a traffic system both call the
   * same thing; see `approachLanes`.
   *
   * Without an approach this is the group's own aspect, which is what a
   * crossing's mast and anything asking about a junction as a whole want.
   */
  aspect(nodeId: string, group: number, approach?: readonly string[]): SignalAspect {
    const shown = this.aspectOf(this.nodeById.get(nodeId), group);
    if (!approach || shown !== 'green' || this.holding.size === 0) return shown;
    for (const lane of approach) {
      for (const through of this.throughsFrom.get(lane) ?? []) {
        if (this.holding.has(through)) return 'red';
      }
    }
    return shown;
  }

  /**
   * Whether a turn out of this approach is being given the junction now — a
   * protected left, and the green arrow that says so.
   *
   * True only while the lead is actually running for it: the throughs it
   * crosses are being held, so the turn may be made without looking. The rest
   * of the green it is permissive and this is false, which is the difference an
   * arrow exists to draw. See `Traffic.holdLeads`.
   *
   * The node and group are the head's own, and are not consulted: an approach
   * belongs to one node, and naming it by its lanes is what lets a signal head
   * ask a question about the traffic underneath it without knowing what a link
   * is. They are taken for the same shape as `aspect`, so one signal head reads
   * both the same way.
   */
  leading(_nodeId: string, _group: number, approach: readonly string[]): boolean {
    if (this.holding.size === 0) return false;
    for (const lane of approach) {
      const crossed = this.protectsFrom.get(lane);
      if (!crossed) continue;
      let all = true;
      for (const through of crossed) if (!this.holding.has(through)) all = false;
      if (all) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Saving and restoring
  // -------------------------------------------------------------------------

  /**
   * Everything a replay needs, as plain data.
   *
   * Two things are deliberately *not* in here, and both are the point.
   *
   * The network is not, because the graph is baked and identical everywhere — a
   * snapshot that carried it would be a few thousand points per junction to say
   * something the receiver already knows. This is the payoff for `LaneTopology`:
   * the simulation's whole state is names and numbers, and it is this small
   * because nothing in it is geometry.
   *
   * The conditions are not, because they are a function of the log and the tick.
   * `EventLog.rebuild` recomputes them, and `tests/events.test.ts` pins that it
   * agrees with having walked forward tick by tick — so carrying them would be
   * carrying a second copy of something derivable, which is a second thing that
   * can disagree.
   */
  snapshot(): TrafficState {
    return {
      tick: this.tick,
      vehicles: this.vehicles.map(saveVehicle),
      released: [...this.released.keys()].sort(byText),
    };
  }

  /**
   * Put the simulation back to a saved state.
   *
   * Fresh vehicle objects rather than the saved ones mutated back into place, so
   * a state can be restored twice and the second restore is not handed objects
   * the first one has since driven. That is not hypothetical: a replay that gets
   * interrupted by a second late event restores the same state again.
   *
   * The per-path indexes are not restored because they are not state — `queue()`
   * rebuilds them from the vehicles at the top of every step. The conditions are
   * rebuilt from the log, which is the reason a snapshot does not carry them.
   */
  restore(state: TrafficState): void {
    this.tick = state.tick;
    this.vehicles = state.vehicles.map(loadVehicle);
    this.conditions = this.log.rebuild(this.tick);
    // Which stage a release belongs to is the one the saved tick is in, so the
    // snapshot carries the movements and not the ticks — `holdLeads` drops an
    // entry the moment its stage is over, so nothing older was ever in it.
    this.released.clear();
    for (const id of state.released) {
      const link = this.linkById.get(id);
      const node = link?.nodeId ? this.nodeById.get(link.nodeId) : undefined;
      if (node) this.released.set(id, stageStart(state.tick, node.stages));
    }
    this.occupants.clear();
    this.straddling.clear();
    // Real time carried past the last whole tick is about pacing, not about the
    // world, and a rollback is not a rewind of the wall clock: the frame that
    // triggered it is still the frame it is.
  }

  /**
   * Told why a claim was refused, when somebody is listening.
   *
   * A diagnostic and nothing else: it reads no state the simulation does not
   * already have, changes none, and costs a null check when unset. It exists so
   * a tool asking "why is that car stopped" gets an answer from the arbitration
   * itself instead of guessing from the outside — see `tools/survey-stuck.ts`.
   */
  onRefused: ((vehicle: Vehicle, link: LaneLink, why: string) => void) | null = null;

  stats(): TrafficStats {
    let total = 0;
    let moving = 0;
    let stuck = 0;
    for (const vehicle of this.vehicles) {
      total += vehicle.speed;
      if (vehicle.speed > 1) moving += 1;
      if (vehicle.blocked > STUCK) stuck += 1;
    }
    return {
      count: this.vehicles.length,
      moving,
      meanSpeed: this.vehicles.length > 0 ? total / this.vehicles.length : 0,
      stuck,
    };
  }

  // -------------------------------------------------------------------------

  private step(dt: number): void {
    // First, and on its own: everything that arrived from outside becomes part of
    // the world before anything reads the world. The brief's phase order, and the
    // reason for it is that a condition applied halfway through a tick would be
    // seen by whatever ran after it and not by whatever ran before — so which
    // drivers noticed a blocked lane would depend on the order of a loop.
    this.log.applyTick(this.tick, this.conditions);
    this.conditions.held = holdsAt(this.log, this.tick);
    this.pinHeld();

    this.queue();
    this.arbitrate();
    this.plan();
    this.integrate(dt);
    this.changeLanes(dt);
    this.publishCrossings();
    // Every tick, and the accumulator that used to gate it is gone. It was a seconds
    // counter compared against an interval — mutable state outside the tick, which a
    // snapshot had to carry and a rollback had to restore. Arrivals are now a hash of
    // a portal's name and the tick number, so "should anything appear here now" is
    // answerable for any tick from nothing but the tick.
    this.topUp();
  }

  /**
   * Put any car whose place has been reported where it was reported to be.
   *
   * The one thing in the simulation that moves a vehicle from outside, and the
   * one place "vehicles never teleport" does not apply — deliberately, because a
   * car being reported back is a car the simulation no longer owns. An ambient
   * car never gets one of these; a car a player has climbed into does, and then
   * where it is is a fact about the world rather than a result of the following
   * model.
   *
   * Iterated over the vehicles rather than over the held map, so nothing here
   * depends on a container's order — `Map` iterates by insertion here and by hash
   * in a port, and this runs before the queue is built, which decides who follows
   * whom.
   */
  private pinHeld(): void {
    if (this.conditions.held.size === 0) return;
    for (const vehicle of this.vehicles) {
      const at = this.conditions.held.get(vehicle.id);
      if (at === undefined || at === null) continue;
      vehicle.distance = at;
      vehicle.speed = 0;
      // Mid-manoeuvre state goes with it: a car set down at a stated place is not
      // partway through a lane change it was making somewhere else.
      vehicle.across = 0;
      vehicle.leaving = null;
    }
  }

  /** Sort every path's occupants from the back of the queue forward. */
  private queue(): void {
    this.occupants.clear();
    this.straddling.clear();
    for (const vehicle of this.vehicles) {
      const list = this.occupants.get(vehicle.pathId);
      if (list) list.push(vehicle);
      else this.occupants.set(vehicle.pathId, [vehicle]);

      if (!vehicle.leaving) continue;
      const half = this.straddling.get(vehicle.leaving);
      if (half) half.push(vehicle);
      else this.straddling.set(vehicle.leaving, [vehicle]);
    }
    for (const list of this.occupants.values()) {
      // Ties broken by id, so the order does not rest on the sort being stable.
      // It is in JavaScript and is not in C#, and this list decides who follows
      // whom.
      list.sort((a, b) => a.distance - b.distance || byId(a, b));
      for (let i = 0; i < list.length; i++) list[i].slot = i;
    }
  }

  /**
   * Decide who may cross each node this step.
   *
   * Claims are resolved in one pass over a totally ordered list, and each is
   * granted only if the *crossing points* it will pass through are free at the
   * times it will be there. Because the order is total and a grant only ever
   * removes options from later claims, the result cannot contain a cycle —
   * which is the property that keeps a four-way junction from locking solid.
   *
   * Reserving points rather than whole paths is what makes a junction look
   * alive. Two movements that cross usually do not cross *at the same moment*:
   * a turn taken behind an oncoming vehicle that has already gone by is the
   * commonest manoeuvre on the road. Treating "these paths cross" as "only one
   * of you may move" empties the junction and puts a permanent queue in every
   * turning lane.
   */
  private arbitrate(): void {
    this.holdLeads();
    const taken = new Map<string, Window[]>();
    const into = new Set<string>();
    const claims: Claim[] = [];
    /**
     * Nodes already holding a car that has stopped inside them.
     *
     * Collected here because the pass over vehicles already in a junction runs first,
     * and because it is the one thing the watchdog below needs to know and cannot
     * work out from a claim. See the note on `may`.
     */
    const stranded = new Set<string>();

    for (const vehicle of this.vehicles) {
      if (vehicle.onLink) {
        // Already in the junction, and in the way of whatever it crosses.
        const link = this.linkById.get(vehicle.pathId);
        if (link) this.reserve(taken, vehicle, link, 0);
        if (link?.nodeId && vehicle.speed < CREEPING) stranded.add(link.nodeId);
        vehicle.blocked = 0;
        continue;
      }

      const lane = this.laneById.get(vehicle.pathId);

      // A driver circulating a roundabout is on a *lane* inside the node, and is
      // just as much in the way — an entry reaching past it to an inner lane
      // crosses in front of it. It publishes and never asks, which is the whole of
      // what "circulating traffic has priority" means: the same treatment a driver
      // already on a link gets, for the same reason.
      if (this.laneConflicts && lane && lane.conflicts.length > 0) {
        this.reserve(taken, vehicle, lane, 0);
      }

      const link = vehicle.nextId ? this.linkById.get(vehicle.nextId) : undefined;
      if (!link) {
        vehicle.cleared = false;
        vehicle.blocked = 0;
        continue;
      }

      const far = lane ? pathLength(lane) - vehicle.distance : Infinity;
      const queue = this.occupants.get(vehicle.pathId);
      const head = !queue || vehicle.slot === queue.length - 1;

      // A link with no node crosses nobody: a lane change within a road, or a
      // driver already on a roundabout carrying on round it or coming off it.
      // There is no right of way to settle — only whether the move can be
      // finished. A driver who starts across into a full turn pocket, or off a
      // ring into a queued exit, ends up stopped astride two lanes and blocks
      // the one being left. So: only go if there is room to land, and if there
      // is not, take the other branch rather than stop in the mouth of it.
      // Going round again is exactly what a driver does when their exit is
      // backed up.
      if (!link.nodeId) {
        // Only the driver at the front is close enough for the question to be
        // real; anyone behind is held by the vehicle ahead of them anyway, and
        // diverting them would send the whole queue the wrong way.
        vehicle.blocked = 0;
        if (!head || far > CLAIM_ZONE) {
          vehicle.cleared = true;
          continue;
        }
        vehicle.cleared = this.roomBeyond(link) && !into.has(link.to);
        if (!vehicle.cleared) {
          const other = this.otherFork(vehicle, link, into);
          if (other) {
            vehicle.nextId = other.id;
            vehicle.cleared = true;
          }
        }
        // Only a driver about to arrive takes the gap. One still a second or
        // two back holds nothing: on a roundabout the arcs are short enough
        // that a circulating vehicle would otherwise reserve the next one for
        // the whole time it spent crossing this one, and no entry would open.
        if (vehicle.cleared && this.arriving(vehicle, far)) {
          into.add(this.linkById.get(vehicle.nextId!)?.to ?? '');
        }
        continue;
      }

      // A driver already at the mouth of the junction, waved on last step and
      // moving, is going. Withdrawing permission there would mean stopping dead
      // across the line — and it would let someone else claim a path this one
      // is about to be standing in.
      //
      // The speed is what makes it a commitment rather than a loophole: a
      // vehicle still crawling up to the line can always stop, so it gives up
      // its claim and asks again. Without that, one that was waved on and then
      // hesitated would drift across on a red half a cycle later.
      //
      // What it is not a commitment against is the road being occupied. A
      // driver waved on a moment ago can arrive to find the gap taken or
      // something coming, and no amount of having been committed makes it
      // possible to be there. So the commitment holds against the *signal*
      // changing — the case it exists for — and gives way to the far side
      // filling up and to the traffic being joined.
      // ...and gives way to somebody standing on a crossing it drives over. A
      // driver who has been waved on cannot be committed against a person who
      // is already there; that is the one thing having permission does not buy.
      const still = () =>
        !into.has(link.to) &&
        this.roomBeyond(link) &&
        (link.yield === 'none' || this.approachClear(vehicle, link, this.keenOf(vehicle))) &&
        !this.crossingBusy(link);
      if (vehicle.cleared && far < COMMIT_ZONE && vehicle.speed > COMMIT_SPEED && still()) {
        this.reserve(taken, vehicle, link, far);
        if (this.arriving(vehicle, far)) into.add(link.to);
        vehicle.blocked = 0;
        continue;
      }
      vehicle.cleared = false;

      // Only the vehicle at the head of the queue, and only once it is close
      // enough that the question is real.
      if (!head || far > CLAIM_ZONE) {
        vehicle.since = -1;
        vehicle.blocked = 0;
        continue;
      }

      if (vehicle.since < 0) vehicle.since = this.tick;
      // A driver at a red is not waiting on anybody, and the patience that lets
      // a passed-over claim jump the queue is about being passed over. Let the
      // red count and a left-turner arrives at green having "waited" the whole
      // cycle and outranks every opposing through for the whole of it. A turn
      // now has the amber to clear on — see `permitted` — so the throughs can
      // have the green.
      if (link.yield === 'signal') {
        const node = link.nodeId ? this.nodeById.get(link.nodeId) : undefined;
        if (node && node.groups > 0 && link.group >= 0 && this.aspectFor(node, link) === 'red') {
          vehicle.since = this.tick;
        }
      }
      claims.push({ vehicle, link, far });
    }

    claims.sort((a, b) => this.claimOrder(a, b));
    const forced = new Set<string>();
    for (const claim of claims) {
      const { vehicle, link } = claim;

      // Once per claim, and passed on rather than asked again: it walks up to four
      // lanes and there are as many claims as there are junction mouths.
      const room = this.roomBeyond(link);

      // The deadlock clock. It advances only when the rules say go and the road
      // says there is nowhere to, which is the condition a watchdog can break and
      // the only one it should. Anything else — a red light, a stop line, a queue
      // this driver is not at the head of — puts it back to zero.
      vehicle.blocked = this.permitted(vehicle, link) && !room ? vehicle.blocked + 1 : 0;

      if (this.crossingBusy(link)) continue;

      // At most one forced entry per junction per tick, and it goes to the front of
      // the sorted claims — which `claimOrder` has already put in patience order, so
      // it is the longest-waiting driver rather than the luckiest. Without the cap a
      // deadlocked junction would wave its whole queue into the box at once and turn
      // a jam that resolves into one that cannot.
      // ## And never into a box that is already blocked
      //
      // The last clause is the difference between a watchdog that breaks a jam and one
      // that builds a deadlock, and it went in after watching it build one.
      //
      // A forced entry is by definition a car sent across a junction with nowhere to
      // come to rest on the far side. Stranded there it holds every conflict point on
      // its path open-ended — see `windowAt`, and rightly, since nothing may be driven
      // into a stopped car — and `pointsFree` is not among the tests this override may
      // overrule. So a stranded car closes its junction to every crossing movement for
      // as long as it sits there.
      //
      // One is survivable: it leaves when the lane ahead moves, and the junction opens
      // again. The failure is *accumulation*. Nothing stopped the watchdog forcing a
      // second and a third into the same box, each of them then waiting on a lane that
      // the others' junctions had closed, and the arrangement has no way out from
      // inside. Four junctions of the demo scene reached that state together and stood
      // completely still for four hundred simulated seconds: twelve cars parked across
      // the boxes, a hundred queued behind them, and — because a trip ends by visiting
      // a lane and nothing visited anything — a population that could not even drain.
      //
      // Refusing to make a blocked box worse costs the watchdog nothing it was for. A
      // driver refused by the four-lane lookahead is still waved in; the case it can no
      // longer do is the one that was never helping. On the demo, over forty thousand
      // ticks at three seed and density pairs, standstill went from 10,608, 9,326 and
      // 9,047 ticks to not one tick, and the mean speed from 2.8, 3.2 and 3.1 m/s to
      // 5.3. `tests/gridlock.test.ts` holds the case.
      //
      // The grid at its cap is untouched by this and it is worth saying so: at 150 cars
      // a kilometre it stands still for thousands of ticks with this clause or without,
      // and averages under a metre a second either way. That row is the capacity cap's
      // to answer, not a watchdog's.
      // ## And never toward a lane that is not moving
      //
      // Forcing exists for the lookahead being wrong — room the four-lane walk
      // could not see. It cannot conjure room that is not there. Waved toward a
      // lane whose tail is stopped at its first metre, the car reaches the end of
      // the link and stands, and stands, with the junction closed behind it: 78 s
      // on a randomised grid, 31 s on the demo, both behind a lane packed solid
      // to a signal. A tail that is moving will make room; one that is not, will
      // not, and the car is better off at its line where it blocks nobody.
      const may =
        room ||
        (vehicle.blocked > STUCK &&
          !forced.has(link.nodeId ?? '') &&
          !stranded.has(link.nodeId ?? '') &&
          this.movingBeyond(link));
      if (!may) {
        if (this.onRefused) this.onRefused(vehicle, link, 'noRoom');
        continue;
      }
      if (!this.allowed(claim, taken, into)) continue;
      if (!room) forced.add(link.nodeId ?? '');

      vehicle.cleared = true;
      this.reserve(taken, vehicle, link, claim.far);
      if (this.arriving(vehicle, claim.far)) into.add(link.to);
    }
  }

  /**
   * When a vehicle will be standing on each point its path crosses.
   *
   * A window runs from the moment its nose reaches the point to the moment its
   * tail leaves, widened by a clearance so two vehicles never pass through the
   * same place a hair apart. It is keyed by the pair of links, because a
   * crossing belongs to both of them and each measures it from its own end.
   */
  private reserve(
    taken: Map<string, Window[]>,
    vehicle: Vehicle,
    path: LaneCrossed,
    far: number,
  ): void {
    for (const conflict of path.conflicts) {
      const window = this.windowAt(vehicle, path, far, conflict.at);
      if (!window) continue;
      const key = pairKey(path.id, conflict.path);
      const list = taken.get(key);
      if (list) list.push(window);
      else taken.set(key, [window]);
    }
  }

  /** Whether every crossing on a link is free when this vehicle needs it. */
  private pointsFree(claim: Claim, taken: Map<string, Window[]>): boolean {
    for (const conflict of claim.link.conflicts) {
      const window = this.windowAt(claim.vehicle, claim.link, claim.far, conflict.at);
      if (!window) continue;
      const list = taken.get(pairKey(claim.link.id, conflict.path));
      if (!list) continue;

      for (const other of list) {
        // Vehicles on the same path do not cross each other; they queue, and
        // that is the following model's business rather than this one's.
        if (other.link === claim.link.id) continue;
        if (window.from - CROSS_MARGIN < other.to && other.from - CROSS_MARGIN < window.to) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * When a vehicle expects to be at a point some distance along a link.
   *
   * The estimate assumes a driver who is stopped will get going, because one
   * waiting at a line is about to. A driver stopped *in* the junction is the
   * opposite case and gets an open-ended window: it is not going anywhere on
   * any schedule, and everything that crosses it should wait.
   */
  private windowAt(
    vehicle: Vehicle,
    path: LaneCrossed,
    far: number,
    at: number,
  ): Window | null {
    // On the very path the conflict is measured along, whichever kind it is. It
    // used to require `onLink` as well, which was true of every caller until a
    // circulating driver on a lane became one of them — and left such a driver
    // publishing a window measured from a stop line it was nowhere near.
    const inside = vehicle.pathId === path.id;
    const ahead = inside ? at - vehicle.distance : far + at;
    const half = vehicle.length * 0.5 + CROSS_CLEARANCE;
    // Already through it, and no longer anyone's problem.
    if (ahead + half < 0) return null;

    const stalled = inside && vehicle.speed < 0.5;
    const speed = Math.max(vehicle.speed, inside ? 2 : 3.5);
    return {
      link: path.id,
      from: Math.max(0, ahead - half) / speed,
      to: stalled ? Infinity : (ahead + half) / speed,
    };
  }

  /**
   * Who asks first.
   *
   * Anyone who has been waiting past `PATIENCE` jumps the whole queue, longest
   * wait leading. That override is what makes the ordering fair rather than
   * merely safe: without it a stream of priority traffic can hold a give-way
   * line closed indefinitely, which is a deadlock wearing a different hat.
   *
   * Otherwise it is priority, and then *distance to the line* — not who started
   * asking first. The difference is worth a lot of junction capacity: a driver
   * thirty metres back who asked early would otherwise hold a path closed for
   * the several seconds it takes to arrive, while someone already stopped at
   * the line waits for it. Nearest first is also what the drivers themselves
   * would agree on, which is the point of the rule.
   */
  private claimOrder(a: Claim, b: Claim): number {
    // Ticks, so this is exact integer arithmetic and two drivers who have
    // waited the same length of time are ordered by id rather than by rounding.
    const waitedA = this.tick - a.vehicle.since;
    const waitedB = this.tick - b.vehicle.since;
    const patientA = waitedA > PATIENCE;
    const patientB = waitedB > PATIENCE;
    if (patientA !== patientB) return patientA ? -1 : 1;
    // Two who have waited equally long are ordered by id. The array is already
    // in id order and `sort` is stable in JavaScript, so this changed nothing
    // here — but it is not stable in C#, and a port put two such drivers the
    // other way round at tick 184 of the demo. A comparator that returns 0
    // leaves the answer to the sort; this leaves it to nobody.
    if (patientA) return waitedB - waitedA || byId(a.vehicle, b.vehicle);

    const rank = this.rankOf(a.link) - this.rankOf(b.link);
    if (rank !== 0) return rank;
    if (a.far !== b.far) return a.far - b.far;
    return byId(a.vehicle, b.vehicle);
  }

  /**
   * Priority, lower first: right of way, then how much of the junction the
   * movement occupies.
   *
   * The turn ordering is what makes a permissive turn behave like one. At a
   * signal both the oncoming through movement and the turn across it are green
   * together — that is the whole idea of a permissive phase — so something has
   * to decide, and it is the turning driver who waits. Which turn is the easy
   * one follows from the driving side rather than being assumed.
   */
  private rankOf(link: LaneLink): number {
    const priority = { none: 0, signal: 1, giveway: 2, stop: 3 }[link.yield];
    const near = this.drivingSide === 'right' ? 'right' : 'left';
    const turn = link.turn === 'through' ? 0 : link.turn === near ? 1 : link.turn === 'uturn' ? 3 : 2;
    return priority * 4 + turn;
  }

  /**
   * What the *sign* says, on its own.
   *
   * Split out of `allowed` so the deadlock clock can ask it. A driver held on red
   * is not deadlocked, they are obeying a signal, and a watchdog that cannot tell
   * the two apart parks a car across a signalised junction once a cycle. This is
   * the question that separates them, and it is asked first for the same reason:
   * everything below it is about whether the movement is *possible*, and there is
   * no point deciding that for a driver who is not allowed to make it.
   */
  private permitted(vehicle: Vehicle, link: LaneLink): boolean {
    if (link.yield === 'signal') {
      const node = link.nodeId ? this.nodeById.get(link.nodeId) : undefined;
      const groups = node?.groups ?? 0;
      // An unphased node behaves as an open one; the conflict check still holds.
      if (groups > 0 && link.group >= 0) {
        const aspect = this.aspectFor(node, link);
        // A turn clears on the amber. The through movements it crosses share
        // its green and outrank it, so with a steady through stream a
        // permissive left never gets a gap while the light is green — which is
        // why, on the road, it goes as the green ends and the throughs stop.
        // Without this the only thing getting lefts through was patience
        // accrued sitting at the red, and that put them ahead of every through
        // for the *whole* green: on a randomised grid a 103 m through lane
        // queued solid to its start behind them.
        if (aspect !== 'green' && !(aspect === 'amber' && link.turn !== 'through' && node && this.canClear(vehicle, link, node))) {
          return false;
        }
      }
    } else if (link.yield === 'stop' && vehicle.speed > STOPPED) {
      // A stop line means stopping at it, not slowing for it.
      return false;
    }
    return true;
  }

  /**
   * Whether a turn waved on during the amber would be across the line before
   * the red.
   *
   * Clearing on the amber is for a driver already at the line; one two seconds
   * back who is waved on in the last half-second of it starts across on the
   * red, which is the one thing the signal is for. Measured against the time
   * they need from where they are at the speed they are doing.
   */
  private canClear(vehicle: Vehicle, link: LaneLink, node: LaneNetworkNode): boolean {
    const active = stageAt(this.tick - node.offsetTicks, node.stages);
    const amberLeft =
      (greenTicksIn(node.stages[active.group]) + SIGNAL_AMBER_TICKS - active.into) * TICK;
    const lane = this.laneById.get(vehicle.pathId);
    const far = lane ? pathLength(lane) - vehicle.distance : 0;
    const need = this.model.timeToCover(Math.max(far, 0), vehicle.speed, this.limitOn(link.id));
    return need + CLEAR_MARGIN < amberLeft;
  }

  /**
   * Whether a driver may take a link now, room on the far side aside.
   *
   * The far side is the caller's question, because it is the one the watchdog is
   * allowed to overrule and nothing else here is. Two drivers waved into the same
   * gap, a person on the crossing, a path already reserved: none of those is a
   * deadlock that yielding can break, and forcing any of them is not a jam clearing
   * but a collision.
   */
  private allowed(claim: Claim, taken: Map<string, Window[]>, into: Set<string>): boolean {
    const { vehicle, link } = claim;

    const refused = (why: string): false => {
      if (this.onRefused) this.onRefused(vehicle, link, why);
      return false;
    };
    if (!this.permitted(vehicle, link)) return refused('permitted');

    // Only one of us may take the gap beyond, however long either has waited.
    if (into.has(link.to)) return refused('into');

    // Give way to the traffic being joined, not merely to traffic in the way.
    const keen = Math.max(0, 1 - (this.tick - vehicle.since) / PATIENCE);
    // — unless posted nothing, in which case this driver asks nobody, and the
    // check has nothing to say that following does not. What it did say was
    // wrong: the traffic feeding the lane a `none` movement joins is its own
    // stream, so the only vehicles it could find were the ones behind it and,
    // where two paths from one arm fed one lane, its neighbour doing the same —
    // each waiting on the other, with no patience to run out.
    if (link.yield !== 'none' && !this.approachClear(vehicle, link, keen)) return refused('approachClear');

    // And to the traffic being driven *across*, which is a separate question and
    // for a long time nobody asked it.
    if (!this.crossingClear(vehicle, link, keen)) return refused('crossingClear');

    // And nothing may be driven into, whatever the sign says.
    return this.pointsFree(claim, taken) ? true : refused('pointsFree');
  }

  /**
   * Whether there is anywhere to go beyond a link.
   *
   * Not "is the next lane's mouth clear" — the road ahead is measured across as
   * many lanes as it takes to find a car's worth of it. A roundabout is cut
   * into an arc at every point traffic joins or leaves, and where an arm's
   * entry and exit sit close together the arc between them is shorter than a
   * car. Asking for clear road *inside* that arc asks for something that cannot
   * exist, and the entry it guards never opens.
   */
  private roomBeyond(link: LaneLink): boolean {
    // Crossing a junction and merging into a lane want different amounts. The
    // first must not stop half way over, so it wants somewhere to come to rest
    // on the far side. The second is joining a stream and only has to fit in
    // it: how big a gap that takes is the *timing* question `approachClear`
    // answers, and asking for a car's length of empty road on top of it vetoes
    // the ordinary business of pulling out behind somebody. On a roundabout,
    // where the arcs between entries and exits are a few metres long, that veto
    // shuts the entry whenever anything at all is on the arc ahead.
    const want = this.priority.has(link.to) ? MERGE_ROOM : EXIT_ROOM;

    let free = 0;
    let laneId: string | null = link.to;

    for (let hop = 0; hop < 4 && laneId; hop++) {
      const lane: LaneLogic | undefined = this.laneById.get(laneId);
      if (!lane) break;

      const tail = this.occupants.get(laneId)?.[0];
      if (tail) return free + tail.distance - tail.length >= want;

      free += pathLength(lane);
      if (free >= want) return true;
      laneId = this.roomiestOnward(lane);
    }
    return free >= want;
  }

  /** Whether the lane a link lands on is moving at its tail, or empty. */
  private movingBeyond(link: LaneLink): boolean {
    const tail = this.occupants.get(link.to)?.[0];
    return !tail || tail.speed >= CREEPING;
  }

  /** The way on from a lane with the most road free in it. */
  private roomiestOnward(lane: LaneLogic): string | null {
    let best: string | null = null;
    let most = -Infinity;

    for (const id of lane.exits) {
      const onward = this.linkById.get(id);
      const to = onward && this.laneById.get(onward.to);
      if (!to) continue;
      const tail = this.occupants.get(to.id)?.[0];
      const room = tail ? tail.distance - tail.length : pathLength(to);
      if (room > most) {
        most = room;
        best = to.id;
      }
    }
    return best;
  }

  /** Whether a driver is close enough to be taking a gap now rather than soon. */
  private arriving(vehicle: Vehicle, far: number): boolean {
    return far / Math.max(vehicle.speed, 2) < RESERVE_TIME;
  }

  /**
   * How much of a driver's judgement of a gap is left, 1 down to 0 over `PATIENCE`.
   *
   * `allowed` works it out inline for the claim it is deciding, where `since` is
   * always set. This is for the other caller — the commitment re-check on a
   * driver already waved on — which has to read the same number. Giving that one
   * a fresh, full-keenness judgement would withdraw permission granted under a
   * slackened one, and withdrawing it there means stopping dead across the line,
   * which is the case that re-check exists to avoid.
   */
  private keenOf(vehicle: Vehicle): number {
    if (vehicle.since < 0) return 1;
    return Math.max(0, 1 - (this.tick - vehicle.since) / PATIENCE);
  }

  /**
   * Whether there is a gap in the traffic this link joins.
   *
   * The question a driver at a give-way line actually asks. Anything with right
   * of way over the destination lane and less than `MERGE_TIME` from reaching
   * it is traffic to wait for — which on a roundabout is the vehicle coming
   * round that has not arrived at your entry yet, and is therefore invisible to
   * every other check here.
   *
   * ## And it slackens as the driver waits
   *
   * `keen` is how much of the judgement is left, and it is the same figure and
   * the same span `crossingClear` runs on — the argument for it is written out
   * there. It belongs here at least as much: this is the check a driver joining
   * a stream fails, and a fixed gap requirement on a stream that never opens is
   * a veto rather than a judgement. It was passed to the crossing question and
   * not to this one, and the cost of the omission was a side road that did not
   * get out: on a four-lane priority crossroads with a blocking median, the head
   * of the minor arm stood at the line for two and a half minutes, 48% of it
   * refused here, with the whole arm queued behind it.
   *
   * The margin on top of the windows, and only that. `gapOn` slackens a second
   * lever as well — it stops counting traffic beyond `PRIORITY_REACH * keen` —
   * and that one is deliberately not copied here, because the two questions are
   * not symmetrical. Crossing a stream you are in the way of it for a moment and
   * `pointsFree` still guards the point; joining one you are in front of it from
   * then on, and a driver who has stopped looking is a driver who pulls out at a
   * car doing twenty-five. Measured: tapering the reach as well takes the minor
   * arm's wait from 96 s to 11 s, and takes the share of *trunk road* through
   * traffic brought to a stand from under its budget to 10.2% — five times what
   * it was, which is the complaint this began with, arriving at the other end of
   * the junction. Tapering the margin alone gets 96 s to 52 s and leaves the
   * trunk road where it was. A negative margin was tried instead of blindness
   * and buys almost nothing before it costs the same: at −0.3 s the wait is 48 s
   * and the trunk road is already over.
   *
   * What is left untouched either way is the overlap test itself: patience buys
   * a driver a tighter gap, never one that does not exist.
   */
  private approachClear(vehicle: Vehicle, link: LaneLink, keen: number): boolean {
    const feeders = this.priority.get(link.to);
    if (!feeders) return true;

    // When this driver would be standing on the merge: from reaching it, at the
    // speed they can work up to from where they are, until their tail is past.
    // A driver stopped at a line takes far longer over that than one still
    // rolling, which is why they wait for a bigger gap.
    const run = pathLength(link);
    // Through `limitOn`, which knows about the bends in it. A driver who now
    // takes a roundabout entry at three metres a second rather than seven and a
    // half stands on the merge for twice as long, and a judgement made on the old
    // figure is a gap that has closed by the time it is used.
    const limit = this.limitOn(link.id);
    const reach = this.model.timeToCover(run, vehicle.speed, limit);
    const clear = this.model.timeToCover(run + vehicle.length, vehicle.speed, limit);
    // Patience slackens the margin toward nothing. On a fast road it stops
    // short of nothing — see `FAST_MERGE_KEEN`.
    const margin = MERGE_MARGIN * Math.max(keen, this.holdOutFor(link));

    for (const feeder of feeders) {
      // Never wait for yourself, or for the queue you are at the head of.
      if (feeder.path === vehicle.pathId) continue;
      const theirLimit = this.limitOn(feeder.path);
      for (const other of this.occupants.get(feeder.path) ?? []) {
        const remaining = feeder.run - other.distance;
        if (remaining < 0) continue;
        // Turning off before they get here, so not joining this lane at all.
        if (!this.heading(other, feeder.via)) continue;
        // Or standing at their own line, and so not coming.
        if (this.waitingAtLine(other)) continue;

        // Judged on the speed they will work up to, not the one they happen to
        // be doing. Taking the current speed is what let a driver pull out in
        // front of a car that was crawling away from the queue behind: at 2 m/s
        // it read as five seconds off, and it arrived in under three.
        const arrives = this.model.timeToCover(remaining, other.speed, theirLimit);
        const passes = this.model.timeToCover(remaining + other.length, other.speed, theirLimit);
        // Overlapping windows, and only overlapping windows. Waiting for
        // *every* vehicle to be further off than the whole manoeuvre takes is
        // the mistake that empties a roundabout: it refuses the commonest entry
        // there is, which is to pull out behind the car going past.
        if (reach < passes + margin && arrives < clear + margin) return false;
      }
    }
    return true;
  }

  /**
   * How much of a driver's judgement survives running out of patience here.
   *
   * Everywhere else the margin tapers to nothing, and it has to: a gap turned
   * down at the line is one taken after a minute of watching traffic go by, and
   * a check with no give is a veto rather than a judgement. On a roundabout,
   * where the arc between one entry and the next exit is a few metres, that veto
   * shuts the entry whenever anything at all is on the arc ahead.
   *
   * Joining a *fast* road is the case where tapering to nothing says the wrong
   * thing. A gap with no margin left in it is one the joining driver can only
   * take if somebody already on the road lifts off — at 7 m/s round a roundabout
   * they will, and at 17 m/s down a trunk road they will not, they will brake,
   * and the car behind them will stop. Reported from the map as cars on the
   * through road stopping at a tee posted side-road-gives-way with nothing
   * waiting to come out of the side road: the side-road car had already pulled
   * into the mouth on a gap that was never there.
   *
   * Keyed on the speed of the road being joined rather than on the junction's
   * control, and that distinction is load-bearing. At a tee, `priority` and
   * `none` produce the same yields — the stem has no through movement to be the
   * difference — so they have to produce the same run to the tick, and a rule
   * that read the control would quietly make two identical junctions behave
   * differently. `holds the trunk road no more than having nothing there at all
   * does` is that assertion.
   */
  private holdOutFor(link: LaneLink): number {
    return mergeFloor(this.limitOn(link.to));
  }

  /**
   * Whether there is a gap in the traffic this link is driven *across*.
   *
   * `approachClear` asks about the lane being joined. A give-way movement that
   * crosses a carriageway to reach the far one has a second question, and until
   * this existed nothing asked it: the only thing standing between such a driver
   * and the traffic they cut across was `pointsFree`, and a reservation is
   * published by a vehicle already on a link or one close enough to be claiming
   * — inside `CLAIM_ZONE`, which on a road signed for 22 m/s is under a second
   * and a half of warning. The crossing itself takes three or four. So the
   * driver pulled out in front of a car they could not see, and the car with
   * right of way stood on the brakes.
   *
   * From the main road that is indistinguishable from the main road giving way
   * to the side road, which is what it was reported as: a four-lane road with a
   * U-shaped service road off one side, both mouths set to give way, and cars on
   * the main road stopping dead with an empty road ahead of them.
   *
   * The judgement is `approachClear`'s, moved from the merge to the crossing
   * point: when this driver will be standing on it, against when everything with
   * right of way over it will be. Only against movements posted `none` — two
   * give-way movements crossing each other is a question the claim order settles,
   * and a signalised node settles it with phases.
   */
  private crossingClear(vehicle: Vehicle, link: LaneLink, keen: number): boolean {
    if (link.yield !== 'giveway' && link.yield !== 'stop') return true;

    // How much of the judgement is left. A gap a driver turns down at the line
    // is one they take after a minute of watching it go by, and a check with no
    // such give is a veto rather than a judgement: on a road busy enough that
    // something is always within `PRIORITY_REACH`, a driver turning across it
    // would never go at all, and at a tee without a flare the whole through
    // queue behind them stops with them. `PATIENCE` is the same span
    // `claimOrder` lets a passed-over claim jump the queue after, and is the
    // same idea — but eased across it rather than switched at it, because a
    // driver's judgement of a gap slackens rather than snapping.
    if (keen <= 0) return true;

    const limit = this.limitOn(link.id);
    for (const conflict of link.conflicts) {
      const across = this.linkById.get(conflict.path);
      if (!across || across.yield !== 'none') continue;
      // Two ways out of one lane are a fork, not a crossing. They share their
      // first few metres, so the geometry records a conflict between them, and
      // taking that at face value has a driver giving way to the stream they
      // are *in* — to the queue behind them, and to themselves. Every driver
      // turning off a priority junction's major road hit it: a right turn there
      // is posted give-way like every other movement off that road, it conflicts
      // with the through movement out of its own lane, and so it sat at the
      // mouth with nothing in front of it until `PATIENCE` ran out. 17.6% of the
      // time a driver spent meaning to turn off, and nine and a half seconds of
      // it in one go.
      if (across.from === link.from) continue;

      // From a standing start, at the speed the turn itself allows: the same
      // reason `approachClear` does it that way, which is that a driver waiting
      // at a line takes far longer over the manoeuvre than one still rolling and
      // therefore needs a bigger gap.
      const reach = this.model.timeToCover(conflict.at, vehicle.speed, limit);
      const clear = this.model.timeToCover(
        conflict.at + vehicle.length,
        vehicle.speed,
        limit,
      );
      if (!this.gapAt(vehicle, across, conflict.other, reach, clear, keen)) return false;
    }
    return true;
  }

  /**
   * Whether a point on a priority movement is free for a window of time.
   *
   * The look-back is the same chain `indexPriority` walks and for the same
   * reason: stopping at the path the point is on sees only the traffic already
   * committed to it, and the car that is about to arrive is the one being pulled
   * out in front of. Three steps cover it — the movement itself, the lane
   * feeding it, and whatever the priority index already found upstream of that.
   */
  private gapAt(
    vehicle: Vehicle,
    across: LaneLink,
    at: number,
    reach: number,
    clear: number,
    keen: number,
  ): boolean {
    if (!this.gapOn(vehicle, across.id, at, reach, clear, keen, null)) return false;

    const feeding = this.laneById.get(across.from);
    if (!feeding) return true;
    const span = at + pathLength(feeding);
    // Only the drivers on it who mean to take the movement that crosses. One
    // turning off the main road is leaving before they reach the point, and is
    // the gap rather than the traffic filling it.
    if (!this.gapOn(vehicle, feeding.id, span, reach, clear, keen, across.id)) return false;

    for (const feeder of this.priority.get(feeding.id) ?? []) {
      const run = span + feeder.run;
      if (!this.gapOn(vehicle, feeder.path, run, reach, clear, keen, feeder.via)) return false;
    }
    return true;
  }

  /**
   * Whether anything on one path reaches a point ahead of it in a window.
   *
   * `to` is measured from the start of the path, so a vehicle's distance
   * subtracts straight out of it however far upstream of the crossing the path
   * begins.
   */
  private gapOn(
    vehicle: Vehicle,
    pathId: string,
    to: number,
    reach: number,
    clear: number,
    keen: number,
    via: string | null,
  ): boolean {
    // Never wait for yourself, or for the queue you are at the head of —
    // `approachClear` says the same and for the same reason. A crossing fed by
    // the road this driver is on still reaches back past them.
    if (pathId === vehicle.pathId) return true;

    const queue = this.occupants.get(pathId);
    if (!queue) return true;

    const limit = this.limitOn(pathId);
    const margin = MERGE_MARGIN * keen;
    for (const other of queue) {
      const remaining = to - other.distance;
      // Past it, and no longer anything to wait for; or far enough back that a
      // driver this out of patience has stopped counting it.
      if (remaining < 0 || remaining > PRIORITY_REACH * keen) continue;
      // Or turning off before they reach the point, and so never on it.
      if (!this.heading(other, via)) continue;
      // Or standing at their own line, and so not coming.
      if (this.waitingAtLine(other)) continue;

      const arrives = this.model.timeToCover(remaining, other.speed, limit);
      const passes = this.model.timeToCover(remaining + other.length, other.speed, limit);
      // Overlapping windows, and only overlapping windows — pulling out behind
      // a car that has already gone by is the manoeuvre, not a fault.
      if (reach < passes + margin && arrives < clear + margin) return false;
    }
    return true;
  }

  /**
   * Whether a driver on a feeding path is actually coming this way.
   *
   * A driver indicating off before they reach you is not traffic to wait for,
   * and a gap-acceptance check that counts them anyway is a driver who cannot
   * see indicators. It was the commonest complaint about the side roads: a car
   * on the main road slowing to turn off held everyone at the give-way line
   * through the very gap it was making.
   *
   * `nextId` is that indicator, and it is the same thing a real driver reads —
   * a plan rather than a promise. The plan can still change, because a driver
   * refused the turn is diverted to the other branch of the fork; what stops
   * that from being a collision is that this only decides how big a gap looks,
   * and the reservations in `pointsFree` still have to be free before anybody
   * moves.
   */
  /**
   * Whether a driver is standing at a line rather than coming through it.
   *
   * Every judgement of who reaches a point first assumes the other driver will
   * get going — rightly, for one crawling away from a queue, who arrives far
   * sooner than their speed says. It is wrong for one stopped at a line and not
   * yet waved on: they are not on their way anywhere, and counting them as
   * arriving is how two heads at crossing lines each read the other as first
   * and neither moves. An uncontrolled crossroads stood 72% still with nobody
   * in the box on the strength of it.
   */
  private waitingAtLine(other: Vehicle): boolean {
    return !other.onLink && !other.cleared && other.speed < STOPPED;
  }

  private heading(vehicle: Vehicle, via: string | null): boolean {
    // Already on the path in question, and committed to it.
    if (via === null) return true;
    // Undecided, so no indicator to read: assume they are coming.
    return vehicle.nextId === null || vehicle.nextId === via;
  }

  /** The other way out of a fork: staying in lane instead of moving across. */
  private otherFork(
    vehicle: Vehicle,
    taken: LaneLink,
    into: Set<string>,
  ): LaneLink | null {
    const lane = this.laneById.get(vehicle.pathId);
    for (const id of lane?.exits ?? []) {
      if (id === taken.id) continue;
      const other = this.linkById.get(id);
      if (!other || other.nodeId) continue;
      if (!into.has(other.to) && this.roomBeyond(other)) return other;
    }
    return null;
  }

  // -------------------------------------------------------------------------

  /**
   * Say which pedestrian crossings have a vehicle on them, or all but.
   *
   * Published rather than asked for, because the other side cannot see a
   * vehicle and must not learn how. A crossing counts as taken while a vehicle
   * is driving over it *and* for the short distance before, which is the part
   * that matters: a car ten metres from the kerb at nine metres a second is not
   * on the crossing and is not stopping for anyone who steps onto it now.
   */
  private publishCrossings(): void {
    if (!this.occupancy) return;
    this.standing.clear();

    for (const vehicle of this.vehicles) {
      // Only the ones it is on or coming up to, not every crossing the path
      // touches: a car halfway out of a junction has finished with the one
      // behind it, and holding that would keep a crossing shut for the whole
      // manoeuvre.
      //
      // And only *coming up to* while actually moving. A queue at a red stands
      // a few metres short of the crossing it is waiting behind, and if a
      // stopped car claimed the ground in front of it nobody would ever get
      // over. What a stopped car does claim is the ground under itself, which
      // is not a hazard so much as an obstacle — a walker cannot step through
      // a parked car, and before this they tried.
      //
      // Moving means anything above standing still, not the speed that commits
      // a driver at a line. A queue creeping out of a junction rolls up to the
      // paint at a metre or two a second, and while this said `COMMIT_SPEED`
      // such a car let go of the crossing a metre short of it: somebody
      // stepped on in front of a bumper still rolling, and the car, its nose
      // past the paint a tick later, had nothing left to look at and crept
      // over them. Measured at 0.94 m between centres on the demo.
      const reach = vehicle.speed >= STOPPED ? CROSSING_REACH + vehicle.speed * HEADWAY : 0;
      for (const crossing of this.crossingsOf(vehicle) ?? []) {
        const away = crossing.at - vehicle.distance;
        if (away > reach || away < -vehicle.length - 1) continue;
        this.standing.add(crossing.space);
      }

      if (vehicle.onLink) continue;
      // About to commit: close enough to the end of the lane that the crossings
      // beyond it are effectively already claimed. Only while moving, though —
      // a queue stopped at a red sits within a few metres of the crossing it is
      // waiting behind, and a stopped car claiming it would hold the crossing
      // for the whole of the red and let nobody over. A car that is not moving
      // is not about to run anyone down.
      if (!vehicle.nextId) continue;
      const next = this.linkById.get(vehicle.nextId);
      if (!next) continue;

      // Waved on is committed. Everything the manoeuvre crosses is spoken for
      // from that moment, moving or not: the gap between a driver being cleared
      // and their wheels turning is long enough for somebody to step off the
      // kerb in front of them, and by the time the car is on the link the paint
      // is behind it and it has stopped looking.
      if (vehicle.cleared) {
        for (const crossing of next.crossings) this.standing.add(crossing.space);
        continue;
      }

      if (vehicle.speed < COMMIT_SPEED) continue;
      const lane = this.laneById.get(vehicle.pathId);
      if (!lane) continue;
      const toEnd = pathLength(lane) - vehicle.distance;
      if (toEnd > reach) continue;
      for (const crossing of next.crossings) {
        if (crossing.at > reach - toEnd) continue;
        this.standing.add(crossing.space);
      }
    }

    this.occupancy.publish(DRIVERS, this.standing);
  }

  /**
   * Whether stepping onto this link would put a vehicle straight onto somebody.
   *
   * Only the crossings at the mouth of it. Anything further along is not a
   * reason to stay at the line — it is a reason to stop when you get there,
   * which `barrier` does.
   */
  private crossingBusy(link: LaneLink): boolean {
    if (!this.occupancy) return false;
    for (const crossing of link.crossings) {
      if (crossing.at > CROSSING_REACH) continue;
      if (this.occupancy.busy(crossing.space, DRIVERS)) return true;
    }
    return false;
  }

  /**
   * Distance to the nearest occupied crossing ahead on whatever is being
   * driven, if any.
   *
   * Lanes as well as links. The paint at an arm's mouth lies on the approach
   * and on the exit, not inside the junction, so a driver who looked only while
   * *in* a junction stopped for somebody in the middle of the road and drove
   * over the same person on the way out — at speed, which is the one place it
   * matters.
   */
  private crossingAhead(vehicle: Vehicle): number | null {
    if (!this.occupancy) return null;
    const path = this.crossingsOf(vehicle);
    if (!path) return null;

    let nearest: number | null = null;
    for (const crossing of path) {
      const away = crossing.at - vehicle.distance;
      if (away < 0 || (nearest !== null && away >= nearest)) continue;
      if (!this.occupancy.busy(crossing.space, DRIVERS)) continue;
      nearest = away;
    }
    return nearest;
  }

  /** The crossings painted over whatever this vehicle is currently driving. */
  private crossingsOf(vehicle: Vehicle): LaneCrossing[] | undefined {
    return vehicle.onLink
      ? this.linkById.get(vehicle.pathId)?.crossings
      : this.laneById.get(vehicle.pathId)?.crossings;
  }

  /** Choose an acceleration for every vehicle. */
  private plan(): void {
    for (const vehicle of this.vehicles) {
      const path = this.pathOf(vehicle);
      if (!path) {
        vehicle.accel = 0;
        continue;
      }

      const type = this.vehicleTypes[vehicle.style];
      // The profile's limit is what the driver wants; the bends decide what they
      // may have. Scaled separately on purpose: `speedScale` says how fast this
      // kind of vehicle likes to go, and cornering is physics.
      let limit = Math.min(
        this.limitFor(vehicle, path) * type.speedScale,
        this.corneringLimit(vehicle, path),
      );
      // An obstacle that can be squeezed past is a lower limit over that stretch,
      // not something to stop for. Same term, different number — which is what
      // keeps it out of the following code. Linear from the limit at a severity of
      // nothing to `EDGING` at the threshold, so the two halves of the number meet
      // rather than step.
      const ease = this.easeFor(vehicle);
      if (ease > 0) limit = Math.max(EDGING, limit - ease * (limit - EDGING));
      let accel = this.model.free(vehicle.speed, limit);

      const ahead = this.leader(vehicle);
      if (ahead) accel = Math.min(accel, this.model.follow(vehicle.speed, ahead.gap, ahead.speed));

      // A line to stop at is just something in front that is not moving.
      const barrier = this.barrier(vehicle, path);
      if (barrier !== null) accel = Math.min(accel, this.model.follow(vehicle.speed, barrier, 0));

      // And a bend ahead is something to be down to a speed for by the time it
      // arrives. See `easeIntoBend`.
      const bend = this.bendToFollow(vehicle, path);
      if (bend) accel = Math.min(accel, easeIntoBend(vehicle.speed, bend.gap, bend.speed));

      // Last, and only ever on what is already a positive number: everything
      // above is a limit these must not lift, so they are applied to whatever
      // survived them rather than to the free-road term alone.
      if (accel > 0) {
        accel *= type.accelScale ?? 1;
        if (this.hurrying(vehicle, path)) accel *= HURRY;
      }

      vehicle.accel = Math.max(accel, -MAX_BRAKE);
      vehicle.braking = vehicle.accel < -0.9;
    }
  }

  /**
   * Whether this driver is clearing a merge onto a faster road than the one they
   * came off, and should therefore get on with it. See `HURRY`.
   */
  private hurrying(vehicle: Vehicle, path: LaneStretch): boolean {
    if (!vehicle.onLink) return false;
    const link = path as LaneLink;
    // A movement that asked nobody is not emerging from anywhere.
    if (link.yield === 'none') return false;
    const from = this.laneById.get(link.from);
    const into = this.laneById.get(link.to);
    return !!from && !!into && into.speed > from.speed;
  }

  /**
   * The next place this driver's road is joined by another, if any.
   *
   * One lane, whether it is about to be entered or is being driven along. A
   * driver on a link is heading for the lane it lands on; a driver on a lane is
   * heading for the lane past their chosen exit, which is where the traffic
   * they might meet will be coming from. `joining` says which side of the merge
   * they are on, and so whether anything there has right of way over them.
   */
  private mergeAhead(
    vehicle: Vehicle,
    toEnd: number,
  ): { lane: string; run: number; limit: number; joining: boolean } | null {
    if (vehicle.onLink) {
      const link = this.linkById.get(vehicle.pathId);
      if (!link) return null;
      const limit = Math.min(this.crossingSpeed(link), this.tightest(link));
      return { lane: link.to, run: toEnd, limit, joining: link.yield !== 'none' };
    }

    const next = vehicle.nextId ? this.linkById.get(vehicle.nextId) : null;
    if (!next) return null;
    const lane = this.laneById.get(vehicle.pathId);
    return {
      lane: next.to,
      run: toEnd + pathLength(next),
      limit: Math.min(lane ? this.limitOn(lane.id) : 12, this.limitOn(next.id)),
      // Still short of the give-way line, where stopping is settled by the line
      // itself. Watching priority traffic from back here as well would have a
      // driver slow for a roundabout they have not reached and may not have to.
      joining: false,
    };
  }

  /** Speed limit on the current path: a link inherits the lane it leaves. */
  private limitFor(vehicle: Vehicle, path: LaneStretch): number {
    if (!vehicle.onLink) return (path as LaneLogic).speed;
    return this.crossingSpeed(path as LaneLink);
  }

  /**
   * How fast a path is driven, whether it is a lane or a link.
   *
   * Used to predict when somebody arrives somewhere, so it has to agree with what
   * the drivers actually do. It did not, once cornering became a limit: the
   * predictions still had cars taking a roundabout entry at 7.5 m/s while the
   * cars themselves were doing three, so a driver judged a gap that had closed by
   * the time they took it. Measured, that put two of them 1.16 m apart on the demo
   * where two metres is the floor.
   *
   * The tightest bend on the whole path rather than the one where the other
   * driver will be. Coarse, but this is one number for a whole path and both
   * sides of every judgement use the same one, and a shared approximation is what
   * a gap calculation actually needs.
   */
  private limitOn(pathId: string): number {
    const lane = this.laneById.get(pathId);
    if (lane) return Math.min(lane.speed, this.tightest(lane));
    const link = this.linkById.get(pathId);
    return link ? Math.min(this.crossingSpeed(link), this.tightest(link)) : 12;
  }

  /**
   * The corner speed of the tightest bend anywhere on a path.
   *
   * Cached, because a path's bends never change and this is asked once per
   * prediction per tick.
   */
  private tightest(path: LaneStretch): number {
    const known = this.tightestOn.get(path.id);
    if (known !== undefined) return known;

    let limit = Infinity;
    if (this.corneringAccel > 0) {
      for (const bend of path.bends) {
        limit = Math.min(limit, Math.sqrt(this.corneringAccel / bend.curvature));
      }
    }
    this.tightestOn.set(path.id, limit);
    return limit;
  }

  /**
   * How fast the bends ahead allow.
   *
   * A driver's speed on a bend of radius `R` is limited by how hard they are
   * willing to corner: `v = sqrt(a R)`, or `sqrt(a / curvature)`. Nothing in the
   * simulation knew that before — a lane ran at its profile's speed and a
   * junction turn at a flat cap chosen from *which way* it turned, so a 3.2 m
   * roundabout entry and a 25 m sweep were taken at the same 7.5 m/s. The demo
   * network's geometry puts that at 1.8 g and 217 degrees of yaw per second where
   * `Bodies` can deliver 48; running it, the measured peak was 9.3 m/s², and a
   * body that cannot rotate fast enough slides sideways through the corner and
   * then swings round to catch up. Which is the artefact this removes: hold
   * `v ≤ sqrt(a R)` and the yaw rate the path demands, `v / R`, is at most
   * `a / v` — exactly the grip term the facing limiter already applies. The two
   * stop fighting by construction rather than by tuning.
   *
   * **Looked ahead, not read where the car is.** Braking to a corner speed takes
   * room, so the bends that matter are the ones within `v² / 2d` of here — the
   * standard target-speed-from-maximum-curvature rule, which is what game
   * path-followers and every real speed profiler do. A bend `s` away permits
   * `sqrt(corner² + 2 d s)` now, so a driver eases off early and arrives at the
   * bend already slow instead of braking in it.
   *
   * Across the join as well as along this path, because the tightest thing in
   * front of a driver at the end of a lane is usually the junction turn they are
   * about to take, and finding out on arrival is exactly the case that looked
   * worst.
   */
  private corneringLimit(vehicle: Vehicle, path: LaneStretch): number {
    if (this.corneringAccel <= 0) return Infinity;

    let limit = this.bendsHere(path.bends, vehicle.distance, 0);

    // The bend at the far end of a lane is usually the junction turn about to be
    // taken, so the lane's last few metres have to know about it.
    const ahead = this.committedTo(vehicle);
    if (ahead) {
      limit = Math.min(limit, this.bendsHere(ahead.bends, 0, path.length - vehicle.distance));
    }
    return limit;
  }

  /**
   * The corner speed of the bends a driver is *in*, as a limit.
   *
   * `offset` is how far short of this path's start the driver is, so one call
   * answers for the path under them and another for the one they are entering.
   *
   * The whole of the bend, since a bend is published as the stretch it occupies:
   * from a short lead-in before it starts — `BEND_LEAD`, by which point braking
   * should be over and the driver holding the corner speed — to where it ends.
   */
  private bendsHere(bends: LaneBend[], from: number, offset: number): number {
    let limit = Infinity;
    for (let i = 0; i < bends.length; i += 1) {
      const entry = offset + bends[i].at - from;
      const exit = offset + bends[i].to - from;
      if (entry > BEND_LEAD) break;
      if (exit < 0) continue;
      limit = Math.min(limit, Math.sqrt(this.corneringAccel / bends[i].curvature));
    }
    return limit;
  }

  /**
   * A bend far enough ahead to be braked for rather than obeyed, as something to
   * be slowed for.
   *
   * **Why following rather than a lower limit.** A limit reaches the driver
   * through `free`, which is the IDM's free-road term: it eases toward the limit
   * and barely brakes at all when only a little over it — measured, 0.65 m/s²
   * where the plan wanted 2.7. So a driver told about a bend thirty metres away
   * by way of a limit arrives at it still too fast, which is the whole failure
   * again. A bend is not a limit *here*; it is a slower thing *there*, which is
   * exactly what the following term is for and exactly how a red light and a
   * stopped car are already handled. Handing it a virtual vehicle sitting at the
   * bend, travelling at the corner speed, brakes on the model's own planning
   * instead of on a guess about it.
   */
  private bendToFollow(vehicle: Vehicle, path: LaneStretch): { gap: number; speed: number } | null {
    if (this.corneringAccel <= 0) return null;

    // No further than it takes to stop from here: a bend beyond that is not this
    // driver's business yet, and would have them crawling around the network.
    const reach = (vehicle.speed * vehicle.speed) / (2 * DECEL) + BEND_LEAD;

    let worst: { gap: number; speed: number } | null = null;
    const consider = (bends: LaneBend[], from: number, offset: number): void => {
      for (let i = 0; i < bends.length; i += 1) {
        const gap = offset + bends[i].at - from;
        if (gap > reach) break;
        // Inside the window is `bendsHere`'s business, and handing the model a
        // lead a metre away would be a brake it does not need.
        if (gap <= BEND_LEAD) continue;

        const speed = Math.sqrt(this.corneringAccel / bends[i].curvature);
        if (speed >= vehicle.speed) continue;
        if (!worst || speed < worst.speed) worst = { gap, speed };
      }
    };

    consider(path.bends, vehicle.distance, 0);
    const ahead = this.committedTo(vehicle);
    if (ahead) consider(ahead.bends, 0, path.length - vehicle.distance);

    return worst;
  }

  /**
   * The one path beyond this one a driver is committed to: on a lane the link
   * they have chosen, on a link the lane it lands on.
   */
  private committedTo(vehicle: Vehicle): LaneStretch | null {
    if (vehicle.onLink) {
      const link = this.linkById.get(vehicle.pathId);
      return link ? (this.laneById.get(link.to) ?? null) : null;
    }
    return vehicle.nextId ? (this.linkById.get(vehicle.nextId) ?? null) : null;
  }

  /** How fast a link is taken: the lane it leaves, slowed for the turn in it. */
  private crossingSpeed(link: LaneLink): number {
    const base = this.laneById.get(link.from)?.speed ?? 12;
    // Turns are taken slowly; the sharper the turn the slower.
    if (link.turn === 'through') return base;
    if (link.turn === 'uturn') return Math.min(base, 5);
    return Math.min(base, 7.5);
  }

  /**
   * What a group at a node is showing on this tick.
   *
   * `signalAspect` derived from the tick number, unless an event has forced the
   * node onto one stage — an emergency vehicle given the road, a crossing held
   * open for somebody slow. A forced node shows green to the stage that was asked
   * for and red to everything else, with no amber, because an override is not a
   * cycle and there is no next stage for the amber to be a warning about.
   *
   * The force is a stage rather than a phase offset on purpose. The cycle is a
   * function of the tick, so nothing has to be stored for it; an offset would be
   * state living outside the tick, which is the one place state may live.
   */
  /**
   * What the signal shows *this movement*: the group's aspect, with a through
   * movement held at red while the node's lead runs. See `holdLeads`.
   */
  private aspectFor(node: LaneNetworkNode | undefined, link: LaneLink): SignalAspect {
    const aspect = this.aspectOf(node, link.group);
    if (!node || link.turn !== 'through' || aspect !== 'green' || !this.holding.has(link.id)) return aspect;
    return 'red';
  }

  /**
   * Decide, for this tick, which through movements a lead is holding.
   *
   * A lead — `LaneNetworkNode.leadTicks` — is the front of a stage in which the
   * turns across the oncoming traffic go and the throughs they cross wait. Each
   * through is held while a turn that crosses it is waiting to go, and let go
   * for the rest of the stage the first tick none is: from then it has the
   * green, and a turn arriving later in the window finds the lamp already given
   * to the throughs and waits for a gap or the amber like any permissive turn.
   * Letting go for the stage, rather than re-asking every tick, is what keeps a
   * lamp from going green, red, green inside five seconds as turners come and
   * go — a driver braking for a red that becomes green as they reach it is the
   * hesitation the commitment in `arbitrate` exists to prevent.
   *
   * Per through movement and not per node, because a left crosses the throughs
   * coming the *other* way and travels alongside the ones from its own arm: a
   * single left waiting at a crossroads holds the opposing approach and nothing
   * else. Holding the whole node cost the throughs twice what the turns gained.
   *
   * The "waiting" is a turn at the line of a protected turn with the green, or
   * about to reach it — `arriving`, the same closeness that takes a gap — so a
   * queue of three uses the whole window and a single car about a second of it.
   * A turner still thirty metres back does not hold it: the junction would
   * stand empty while it drove up, which is time the throughs could have had,
   * and it loses nothing by finding the throughs going. A node with a forced
   * stage has no lead; the stage was asked for, and asked for whole.
   *
   * Which is why `released` is state and in the snapshot: whether a movement's
   * lead has ended this stage is a fact about ticks already run, and a client
   * restored into the middle of a window has to be told it rather than
   * re-derive it.
   */
  private holdLeads(): void {
    this.holding.clear();
    if (this.protects.size === 0) return;

    const wanted = new Set<string>();
    for (const vehicle of this.vehicles) {
      if (vehicle.onLink || !vehicle.nextId) continue;
      const crossed = this.protects.get(vehicle.nextId);
      if (!crossed) continue;
      const link = this.linkById.get(vehicle.nextId);
      const lane = this.laneById.get(vehicle.pathId);
      if (!link?.nodeId || !lane) continue;
      const far = pathLength(lane) - vehicle.distance;
      if (far > CLAIM_ZONE || !(far <= LEAD_STANDING || this.arriving(vehicle, far))) continue;
      if (this.aspectOf(this.nodeById.get(link.nodeId), link.group) !== 'green') continue;
      for (const through of crossed) wanted.add(through);
    }

    for (const link of this.leadThroughs) {
      const node = this.nodeById.get(link.nodeId!);
      if (!node || this.conditions.forced.has(node.id)) {
        this.released.delete(link.id);
        continue;
      }
      const start = stageStart(this.tick, node.stages);
      if (this.released.get(link.id) !== start) this.released.delete(link.id);
      if (this.tick - start >= node.leadTicks || this.released.has(link.id)) continue;
      if (this.aspectOf(node, link.group) !== 'green') continue;
      if (wanted.has(link.id)) this.holding.add(link.id);
      else this.released.set(link.id, start);
    }
  }

  private aspectOf(node: LaneNetworkNode | undefined, group: number): SignalAspect {
    if (!node || node.groups <= 0 || group < 0) return 'green';
    const forced = this.conditions.forced.get(node.id);
    if (forced) return forced.stage === group ? 'green' : 'red';
    return signalAspect(this.tick - node.offsetTicks, group, node.stages);
  }

  /**
   * Distance to the next thing to stop for, or null if the road is open.
   *
   * Two things, and a driver stops for whichever comes first.
   *
   * Somebody on a crossing this vehicle has not reached yet, wherever it is
   * driving. Stopping short of them rather than refusing to move at all is the
   * difference between a driver who waits at the kerb they have got to and one
   * who will not turn while anyone is anywhere on the junction. It applies on a
   * lane as much as inside a junction, because the paint at an arm's mouth is
   * on the approach and the exit: checking only the interior meant a driver
   * waved through the junction drove over the crossing on the way out at speed.
   *
   * And the end of the lane, for a driver who has not been cleared to leave it.
   * A lane with nowhere to go is the edge of the network, and traffic leaves
   * there rather than piling up against it.
   */
  private barrier(vehicle: Vehicle, path: LaneStretch): number | null {
    // A vehicle somebody has asked to be held is a wall at zero distance, and
    // it is the whole of what a hold means. Nothing else in the simulation knows
    // the word: the driver simply has something immovable touching their bumper.
    if (this.conditions.held.has(vehicle.id)) return 0;

    const crossing = this.crossingAhead(vehicle);
    let held = crossing === null ? null : Math.max(crossing - CROSS_CLEARANCE, 0);

    const red = this.redAhead(vehicle);
    if (red !== null) held = held === null ? red : Math.min(held, red);

    const box = this.occupiedPointAhead(vehicle);
    if (box !== null) held = held === null ? box : Math.min(held, box);

    // And an obstacle there is no way past, which is the same wall a little
    // further off. `blockAhead` is where the one event type the design leans on
    // hardest arrives, and it arrives as a distance like every other reason to
    // stop rather than as a case in the following code.
    const blocked = this.blockAhead(vehicle);
    if (blocked !== null) held = held === null ? blocked : Math.min(held, blocked);

    if (vehicle.onLink || vehicle.cleared || !vehicle.nextId) return held;
    const line = pathLength(path) - vehicle.distance;
    return held === null ? line : Math.min(held, line);
  }

  /**
   * Distance to the near end of the first impassable obstacle ahead, or null.
   *
   * Only on the path the driver is on: an obstacle on the *next* path is dealt
   * with when they are on it, because a driver stopping short of a junction for
   * a cone on the other side of it blocks the junction to no purpose. What keeps
   * that from being a rear-end shunt is that the obstacle is a wall and the
   * following model is what it is — the driver behind stops for the driver in
   * front, however abruptly the front one stopped.
   *
   * A stop a metre short of the obstacle rather than at it, because a driver
   * pulling up with their bumper touching a broken-down bus is not what happens.
   */
  private blockAhead(vehicle: Vehicle): number | null {
    const list = this.conditions.obstacles.get(vehicle.pathId);
    if (!list) return null;
    for (const obstacle of list) {
      if (obstacle.severity < BLOCKING) continue;
      // Behind the driver, or already passed: an obstacle they are inside is
      // behind them as far as stopping goes, and reversing is not a manoeuvre
      // this simulation has.
      const gap = obstacle.from - vehicle.distance - OBSTACLE_STANDOFF;
      if (obstacle.to <= vehicle.distance) continue;
      return Math.max(gap, 0);
    }
    return null;
  }

  /**
   * How much of their speed an obstacle costs a driver here, 0 to 1.
   *
   * The other half of `severity`, and the half that is not a wall: a lane with a
   * cone in it is still a lane, and a driver eases past rather than queueing.
   *
   * A share of the speed rather than a speed, because the alternative was a fixed
   * ceiling in metres per second and a fixed ceiling is wrong on every road but
   * one. Interpolating an absolute figure down from something high enough not to
   * slow a motorway meant a half-blocked residential street was not slowed at all
   * — the cap sat above its limit and did nothing until severity was nearly
   * blocking. Scaling whatever limit already applies makes "half the lane is
   * gone" mean the same thing everywhere, and it cannot raise anybody's speed.
   *
   * Applied on the approach as well as within the span, because a limit that
   * begins at the obstacle asks a driver at thirty to be at walking pace in no
   * distance at all, and the following model would answer that with the hardest
   * brake it has. `EASE_APPROACH` is roughly the distance that takes.
   */
  private easeFor(vehicle: Vehicle): number {
    const list = this.conditions.obstacles.get(vehicle.pathId);
    if (!list) return 0;
    let worst = 0;
    for (const obstacle of list) {
      if (obstacle.severity >= BLOCKING) continue;
      if (vehicle.distance > obstacle.to) continue;
      if (vehicle.distance < obstacle.from - EASE_APPROACH) continue;
      worst = Math.max(worst, obstacle.severity / BLOCKING);
    }
    return worst;
  }

  /**
   * The next point on this driver's path that somebody else is standing in.
   *
   * The backstop under `pointsFree`, and it exists because that is a *forecast*.
   * A claim is judged once, against where everyone is expected to be, and once
   * granted it is never revisited — so two drivers waved through movements that
   * legitimately share a green, whose paths cross, need only fall behind their
   * predicted schedules by a second for the forecast to have been wrong. There
   * is nothing left to stop them: from that point on a driver's only brakes are
   * the vehicle in front, a crossing, and a red.
   *
   * Measured over sixteen seeds on a signalised crossroads, that let two cars
   * pass within 0.22 m of each other — bodywork through bodywork — on three of
   * them, and the suite missed it because the one seed it ran happened to be
   * clear.
   *
   * This asks the present-tense question instead: is anybody *in* the box I am
   * about to drive through. It cannot deadlock the pair, because a driver
   * stopped short of a point is not in it.
   */
  private occupiedPointAhead(vehicle: Vehicle): number | null {
    // Either kind of path, and that is the second half of the roundabout fix.
    //
    // This used to ask only of drivers on links, which was every driver inside a
    // junction — until a circulating one on a ring lane became one too. So a car
    // entering a two-lane roundabout could be sitting on the crossing while a
    // circulating driver, having priority and therefore never asking, drove through
    // it. Priority means not having to *wait* for somebody; it does not mean not
    // having to notice one already in the way.
    //
    // It still cannot deadlock the pair, for the reason it never could: a driver
    // stopped short of a point is not standing in it.
    if (!vehicle.onLink && !this.laneConflicts) return null;
    const path: LaneCrossed | undefined = vehicle.onLink
      ? this.linkById.get(vehicle.pathId)
      : this.laneById.get(vehicle.pathId);
    if (!path || path.conflicts.length === 0) return null;

    let nearest: number | null = null;
    for (const conflict of path.conflicts) {
      const ahead = conflict.at - vehicle.distance;
      // Behind the nose already: the tail is somebody else's problem, and it is
      // the reservation that keeps them off it.
      if (ahead < 0 || (nearest !== null && ahead >= nearest)) continue;
      if (!this.standingAt(conflict.path, conflict.other, vehicle, ahead)) continue;
      nearest = ahead;
    }
    return nearest === null ? null : Math.max(nearest - CROSS_CLEARANCE, 0);
  }

  /**
   * Whether somebody else has a point on a path, and this driver should wait.
   *
   * Two questions, and the second is what makes the first usable. A vehicle
   * whose body covers the point has it, plainly. A vehicle still *approaching*
   * it also effectively has it, and has to, or two drivers converging on one
   * point from crossing paths only discover each other once one of them is
   * already in the way — measured on a signalised crossroads, twelve seeds in
   * sixteen ended with bodywork through bodywork at as little as 0.11 m.
   *
   * But if both of them defer to an approaching other, both stop for ever: the
   * first version of this deadlocked a pair at 48 s with their noses 0.4 m and
   * 1.4 m short of the point each was waiting for the other to leave. So among
   * drivers still on their way, only the one that will get there first has it.
   * That is a total order — nearer wins, and the lower id breaks a tie — so of
   * any two exactly one waits, and the other is free to go.
   */
  private standingAt(pathId: string, at: number, asking: Vehicle, myAhead: number): boolean {
    for (const other of this.occupants.get(pathId) ?? []) {
      if (other === asking) continue;
      const ahead = at - other.distance;

      // Through it, tail and all.
      if (ahead < -(other.length + CROSS_CLEARANCE)) continue;
      // Standing on it.
      if (ahead <= 0) return true;
      // Coming to it, and getting there first — which one standing at a line
      // they have not been waved through is not doing, however near it is.
      if (this.waitingAtLine(other)) continue;
      if (ahead > CONFLICT_REACH + other.speed * CONFLICT_LOOKAHEAD) continue;
      if (ahead < myAhead || (ahead === myAhead && other.id < asking.id)) return true;
    }
    return false;
  }

  /**
   * The next stop line along this lane that is not showing a green.
   *
   * The mid-lane counterpart of the check a driver makes before entering a link.
   * A junction stops traffic at the *end* of a lane and the question is whether
   * to leave it; a crossing set down along a road stops it part-way and the
   * question is whether to carry on. Same clock, same group, different place.
   *
   * A driver already past the line is not held by it — they are on the crossing,
   * and stopping there would be worse than finishing.
   */
  private redAhead(vehicle: Vehicle): number | null {
    if (vehicle.onLink) return null;
    const signals = this.laneById.get(vehicle.pathId)?.signals;
    if (!signals || signals.length === 0) return null;

    // What the lamp says to *this* driver: a turn clears on the amber, and a
    // through movement waits out the lead. See `permitted` and `aspectFor`.
    const next = vehicle.nextId ? this.linkById.get(vehicle.nextId) : undefined;
    const clearing = next !== undefined && next.turn !== 'through';

    let nearest: number | null = null;
    for (const signal of signals) {
      const away = signal.at - vehicle.distance;
      if (away < 0 || (nearest !== null && away >= nearest)) continue;
      const node = this.nodeById.get(signal.nodeId);
      if (!node || node.groups <= 0) continue;
      const aspect =
        next && next.group === signal.group && next.nodeId === node.id
          ? this.aspectFor(node, next)
          : this.aspectOf(node, signal.group);
      if (aspect === 'green' || (aspect === 'amber' && clearing)) continue;
      nearest = away;
    }
    // Right on top of it with no chance of stopping is worse than going: the
    // amber exists to be run when running it is the safer of the two.
    if (nearest === null || nearest < STOP_LINE_COMMIT) return null;
    return Math.max(nearest - STOP_LINE_GAP, 0);
  }

  /**
   * The vehicle in front, wherever it is.
   *
   * Looks past the end of the current path into whatever comes next, because a
   * queue that stops at a path boundary is a queue that reverses into itself:
   * the vehicle behind sees an empty road and accelerates into the back of a
   * stationary one three metres away.
   *
   * Past the end of a *lane* it looks along every exit, not only the one this
   * driver has chosen. Paths that leave a lane all leave through the same few
   * metres of road, so a vehicle that has taken a different one is still in the
   * way until its tail is clear — most visibly at a turn pocket, where a driver
   * moving across into a full pocket sits straddling the lane it is leaving.
   * Only the chosen exit is followed further than that, since beyond the mouth
   * the paths really have separated.
   */
  private leader(vehicle: Vehicle): { gap: number; speed: number } | null {
    // Both halves of a change, before anything else. A driver part-way out of a
    // lane still has to get past whatever is in front of them in it — which is
    // usually the very car they pulled out to go around — and a driver in that
    // lane is still behind a body that has not finished leaving. Without this
    // the manoeuvre reads as one car passing through another at walking pace.
    let straddle: { gap: number; speed: number } | null = null;
    if (vehicle.leaving) {
      for (const other of this.occupants.get(vehicle.leaving) ?? []) {
        const gap = other.distance - other.length - vehicle.leavingAt;
        if (gap < -other.length) continue;
        // Only if the two bodies will still overlap sideways when this one's
        // nose reaches that one's tail. The manoeuvre is a known curve, so
        // where the body will be after covering the gap is known too; and a car
        // that will have steered clear by then is going *around* the one in the
        // old lane, not into it. Holding it as a leader anyway is a change that
        // can never finish: a driver who had pulled out from behind a stopped
        // queue, more than half way into the next lane, sat at the queue's
        // minimum gap for as long as the queue did — covering road is the only
        // way the manoeuvre advances, and the road read as taken. The main
        // road at a give-way junction, stopped forty seconds with its lane
        // empty ahead of it.
        const then = Math.max(0, vehicle.across - Math.max(0, gap) / vehicle.run);
        const clearBy = Math.abs(vehicle.swing) * (1 - eased(then));
        if (clearBy >= (vehicle.width + other.width) / 2) break;
        straddle = { gap, speed: other.speed };
        break;
      }
    }
    for (const other of this.straddling.get(vehicle.pathId) ?? []) {
      const gap = other.leavingAt - other.length - vehicle.distance;
      if (gap < -other.length) continue;
      straddle = nearer(straddle, { gap, speed: other.speed });
    }

    const list = this.occupants.get(vehicle.pathId);
    if (list && vehicle.slot + 1 < list.length) {
      const ahead = list[vehicle.slot + 1];
      return nearer(straddle, {
        gap: ahead.distance - ahead.length - vehicle.distance,
        speed: ahead.speed,
      });
    }

    const path = this.pathOf(vehicle);
    if (!path) return null;
    const toEnd = pathLength(path) - vehicle.distance;

    let best: { gap: number; speed: number } | null = straddle;

    // Traffic converging on the same stretch of road, from either side of the
    // merge.
    //
    // Giving way settled whether to set off; it cannot settle what happens
    // next, because the gap that was there can be taken while the crossing is
    // being made — and once on the link there is no changing your mind. So
    // whoever will reach the merge first is followed, from here, as a leader.
    //
    // That has to hold both ways round, and only holding it one way is what
    // let two vehicles arrive together. A driver already on the lane being
    // joined is blind to one part-way along a link joining it: that vehicle is
    // on no path they will ever drive over, so no amount of looking ahead finds
    // it, and the merging driver had already written them off as arriving
    // second. Nobody was watching anybody.
    //
    // Both sides compare in time rather than in distance — whoever is nearer
    // the merge is not whoever reaches it first, since the traffic being joined
    // is up to speed and the one joining is pulling away from a line — so both
    // read the same order, and only the one who will be behind gives ground.
    const merge = this.mergeAhead(vehicle, toEnd);
    if (merge) {
      // Allowing for the speed this driver will *reach* rather than the one
      // they are doing now, or every merge is judged from a standstill and read
      // as a near miss.
      const mine = this.model.timeToCover(merge.run, vehicle.speed, merge.limit);

      // Traffic with right of way, watched only by a driver crossing to join
      // it.
      for (const feeder of (merge.joining ? this.priority.get(merge.lane) : undefined) ?? []) {
        // Over the whole of their journey to the merge, link included, which is
        // the same figure they use for themselves. Reading it off the lane
        // alone is what broke the ordering: a driver crossing a junction is
        // held to the junction's speed, so a watcher who only looked at the
        // road they were on thought them quicker than they thought themselves,
        // and each side read the other as arriving first. Both then gave ground
        // to the other, both slowed, and both kept reading it the same way —
        // a car frozen in the junction with an open-ended reservation, and the
        // give-way line behind it shut for three minutes at a stretch on a road
        // that was otherwise empty.
        const limit = feeder.via
          ? Math.min(this.limitOn(feeder.path), this.limitOn(feeder.via))
          : this.limitOn(feeder.path);
        for (const other of this.occupants.get(feeder.path) ?? []) {
          const remaining = feeder.run - other.distance;
          if (remaining < 0) continue;
          // Nor one turning off before they reach the merge.
          if (!this.heading(other, feeder.via)) continue;
          // Nor, once this driver is committed and at a standstill, one that is
          // itself barely moving. `arriving` is an argument about two vehicles
          // converging *at speed* and which of them gets there first; between
          // two that are stopped it is vacuous, and the gap it returns shrinks
          // as the other slows — so a driver who has committed to the link and
          // is waiting for a stream that has stopped for *them* brakes harder
          // the more room they are being given. Neither ever moves.
          if (vehicle.onLink && vehicle.speed < STOPPED && other.speed < CREEPING) continue;
          const when = this.model.timeToCover(remaining, other.speed, limit);
          best = nearer(best, arriving(merge.run, mine, when, other));
        }
      }

      // Traffic pulling out to join the same lane, watched by everybody —
      // including another driver joining it from a second entry. Anyone on such
      // a link is past the line and committed, so there is no need to ask
      // whether they mean it; the timing settles the rest.
      for (const id of this.merging.get(merge.lane) ?? []) {
        if (id === vehicle.pathId) continue;
        const link = this.linkById.get(id);
        if (!link) continue;
        const limit = this.limitOn(id);
        const run = pathLength(link);
        for (const other of this.occupants.get(id) ?? []) {
          const when = this.model.timeToCover(run - other.distance, other.speed, limit);
          best = nearer(best, arriving(merge.run, mine, when, other));
        }
      }
    }

    // Anyone else still in the mouth of a fork this vehicle is in.
    for (const peer of this.peers.get(vehicle.pathId) ?? []) {
      const here = peer.mine + vehicle.distance;
      if (here > DIVERGE_SIGHT) continue;
      for (const other of this.occupants.get(peer.path) ?? []) {
        const gap = peer.theirs + other.distance - other.length - here;
        if (gap < -other.length || gap > DIVERGE_SIGHT) continue;
        if (!best || gap < best.gap) best = { gap, speed: other.speed };
      }
    }

    if (!vehicle.onLink) {
      const lane = this.laneById.get(vehicle.pathId);
      for (const exit of lane?.exits ?? []) {
        if (exit === vehicle.nextId) continue;
        const branch = this.linkById.get(exit);
        if (!branch) continue;

        // The branch and then the lane it lands on. Stopping at the branch sees
        // nothing where the branch has no length — which is every join between
        // two arcs of a roundabout — and the vehicle sitting just beyond it,
        // still straddling this lane, is exactly the one to stop for.
        const reach: [string, number][] = [
          [branch.id, 0],
          [branch.to, pathLength(branch)],
        ];
        for (const [path, offset] of reach) {
          const tail = this.occupants.get(path)?.[0];
          if (!tail) continue;
          const past = offset + tail.distance - tail.length;
          if (past > DIVERGE_SIGHT) break;
          const gap = toEnd + past;
          if (!best || gap < best.gap) best = { gap, speed: tail.speed };
          break;
        }
      }
    }

    // Two hops along the chosen way covers a short link and the lane beyond it,
    // which is as far as anything can matter before the driver has to stop for
    // the node anyway.
    let gap = toEnd;
    let cursor: string | null = vehicle.onLink
      ? (this.linkById.get(vehicle.pathId)?.to ?? null)
      : vehicle.nextId;
    let onLink = !vehicle.onLink;

    for (let hop = 0; hop < 2 && cursor && gap < 90; hop++) {
      const next: LaneStretch | undefined = onLink
        ? this.linkById.get(cursor)
        : this.laneById.get(cursor);
      if (!next) break;

      // A body still in this lane counts as much as one registered on it. A
      // driver part-way out of the lane ahead — stopped, say, because the lane
      // they are moving into is full — is indexed under the lane they are
      // *leaving*, and the check at the top of this method only reads that
      // index for the lane this driver is on. On a roundabout, where an arc is
      // a few metres long, that is the whole of the sight line: a car came off
      // the arc behind at six metres a second and found one standing across the
      // next arc from a metre and a half away. Four centimetres between body
      // centres, on seed 7 of the two-lane ring.
      if (!onLink) {
        for (const other of this.straddling.get(cursor) ?? []) {
          const found = gap + other.leavingAt - other.length;
          if (found < -other.length) continue;
          if (!best || found < best.gap) best = { gap: found, speed: other.speed };
        }
      }

      const tail = this.occupants.get(cursor)?.[0];
      if (tail) {
        const found = gap + tail.distance - tail.length;
        return !best || found < best.gap ? { gap: found, speed: tail.speed } : best;
      }

      gap += pathLength(next);
      cursor = onLink ? (next as LaneLink).to : null;
      onLink = false;
    }
    return best;
  }

  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Changing lanes
  // -------------------------------------------------------------------------

  /**
   * Move drivers across, and ease the ones who already have.
   *
   * Two reasons to change, and they behave differently. A driver who needs a
   * lane that serves the turn they mean to make will keep asking until they get
   * it; a driver who merely fancies a clearer road ahead will not. Both have to
   * find room, and the room wanted behind grows with the speed of whoever is
   * back there, because cutting across in front of a fast car is not a gap.
   */
  private changeLanes(dt: number): void {
    this.queue();

    for (const vehicle of this.vehicles) {
      if (vehicle.across > 0) {
        // Along the manoeuvre by however much road was covered, and by nothing
        // else. A driver who has stopped part-way across stays where they are,
        // half in each lane, until they move again — which is what a car does.
        // Any floor under this rate is a car sliding sideways on a stationary
        // wheelbase, which is the thing the whole manoeuvre is shaped to avoid.
        vehicle.across = Math.max(vehicle.across - (vehicle.speed * dt) / vehicle.run, 0);
        if (vehicle.across <= 0) {
          vehicle.offset = 0;
          vehicle.leaving = null;
        } else {
          vehicle.offset = vehicle.swing * eased(vehicle.across);
        }
        continue;
      }
      if (vehicle.onLink) continue;

      const lane = this.laneById.get(vehicle.pathId);
      if (!lane || lane.neighbours.length === 0) continue;

      // Nobody starts a manoeuvre they will have to stop half way through: a
      // driver who did was left straddling the line until the queue they had
      // pulled out around moved off, which was sometimes the whole run. So the
      // road to finish in has to be there — before the end of the lane, and
      // before being brought to a halt by whatever is in front.
      //
      // The second is not the bare gap. A leader travelling at the same speed
      // leaves as much room as the manoeuvre needs however close they are,
      // because they are going as well; only a stopped one leaves just what is
      // already there. Reading it as a gap instead shut a driver out of the
      // turn pocket for the whole of an approach, which is the one lane change
      // that actually has to happen.
      const run = runFor(vehicle.speed);
      if (vehicle.speed < CHANGE_ROLLING) continue;
      if (pathLength(lane) - vehicle.distance < Math.max(run, CHANGE_HEADROOM)) continue;
      const ahead = this.leader(vehicle);
      if (ahead && ahead.gap + ahead.speed * (run / vehicle.speed) < run) continue;

      const side = this.wantedSide(vehicle, lane);
      if (!side) continue;

      const across = lane.neighbours.find(
        (n) => n.side === side && vehicle.distance >= n.from && vehicle.distance <= n.to,
      );
      if (!across || !this.roomAlongside(vehicle, across)) continue;

      // And the road to finish in has to be on the lane being *entered*, because
      // that is the one the manoeuvre runs along: `moveAcross` puts the driver on
      // it straight away, at the seat the bake measured, and the swing plays out
      // from there. The check above is on the lane being left, which is a
      // different length and a different distance along — most obviously on a
      // roundabout, where the inner arc is shorter than the outer one and the two
      // are barely abreast.
      //
      // Reading the wrong one is how a change came to be started that could not be
      // finished, and `transfer` then cleared `leaving` on the reasoning that
      // there is no longer a lane to be half in while the body carried on moving
      // sideways. Nothing tracks a body over a lane it is not on: two cars 1.62 m
      // apart on a two-lane ring, one of them a full 2.7 m out from the path it
      // was registered on. See `rings.test.ts`.
      const into = this.laneById.get(across.lane);
      if (!into) continue;
      const seat = seatOn(across, vehicle.distance);
      if (pathLength(into) - seat.at < Math.max(run, CHANGE_HEADROOM)) continue;

      this.moveAcross(vehicle, across);
      // A change rearranges two lanes, and everyone deciding after it in this
      // same step has to see that. Reading a queue the last change has already
      // invalidated is how two drivers moved into one gap.
      this.queue();
    }
  }

  /** Which way a driver would move, if they could. */
  private wantedSide(vehicle: Vehicle, lane: LaneLogic): 'left' | 'right' | null {
    // Needing a lane that goes where you are going beats wanting a clearer one.
    if (vehicle.wants) {
      const serves = lane.exits.some((id) => this.linkById.get(id)?.turn === vehicle.wants);
      if (!serves) {
        const toward = this.sideToward(lane, vehicle.wants);
        if (toward) return toward;
      }
    }
    // A lane that ends in nothing, where a neighbour carries on.
    if (lane.exits.length === 0) {
      const toward = lane.neighbours.find((n) => (this.laneById.get(n.lane)?.exits.length ?? 0) > 0);
      if (toward) return toward.side;
    }
    return this.overtakingSide(vehicle, lane);
  }

  /**
   * The first step toward a lane that serves a turn, or null if none does.
   *
   * A breadth-first walk sideways, so a driver in the left lane of three finds
   * the right-turn lane two across and starts moving now rather than on
   * arriving beside it.
   */
  private sideToward(from: LaneLogic, turn: LaneTurn): 'left' | 'right' | null {
    const seen = new Set([from.id]);
    let frontier = from.neighbours.map((n) => ({ id: n.lane, side: n.side }));

    for (let hop = 0; hop < CHANGE_HOPS && frontier.length > 0; hop++) {
      const next: { id: string; side: 'left' | 'right' }[] = [];
      for (const step of frontier) {
        if (seen.has(step.id)) continue;
        seen.add(step.id);

        const lane = this.laneById.get(step.id);
        if (!lane) continue;
        if (lane.exits.some((id) => this.linkById.get(id)?.turn === turn)) return step.side;
        // Keep the side of the *first* step, which is the one to take now.
        for (const n of lane.neighbours) next.push({ id: n.lane, side: step.side });
      }
      frontier = next;
    }
    return null;
  }

  /** Whether a neighbouring lane offers enough more road ahead to be worth it. */
  private overtakingSide(vehicle: Vehicle, lane: LaneLogic): 'left' | 'right' | null {
    const ahead = this.leader(vehicle);
    // Not held up by anything, so nothing to gain.
    if (!ahead || ahead.gap > OVERTAKE_GAIN * CHANGE_AHEAD) return null;
    if (vehicle.speed > lane.speed * 0.85) return null;

    for (const across of lane.neighbours) {
      if (vehicle.distance < across.from || vehicle.distance > across.to) continue;
      const target = this.laneById.get(across.lane);
      if (!target || target.exits.length === 0) continue;
      // Only worth it if the driver would not have to change straight back.
      if (vehicle.wants && !target.exits.some((id) => this.linkById.get(id)?.turn === vehicle.wants)) {
        continue;
      }
      const at = alongside(across, vehicle.distance);
      if (this.gapAhead(target, at) > ahead.gap * OVERTAKE_GAIN) return across.side;
    }
    return null;
  }

  /** Clear road in front of a point on a lane. */
  private gapAhead(lane: LaneLogic, at: number): number {
    let best = pathLength(lane) - at;
    for (const other of this.occupants.get(lane.id) ?? []) {
      if (other.distance - other.length < at) continue;
      best = Math.min(best, other.distance - other.length - at);
      break;
    }
    return best;
  }

  /** Whether the lane alongside has a gap big enough to move into. */
  private roomAlongside(vehicle: Vehicle, across: LaneNeighbour): boolean {
    const target = this.laneById.get(across.lane);
    if (!target) return false;

    const at = alongside(across, vehicle.distance);
    if (at < 0 || at > pathLength(target)) return false;

    for (const other of this.occupants.get(target.id) ?? []) {
      if (!this.clearOf(vehicle, at, other.distance, other.length, other.speed, other.accel))
        return false;
    }

    // And whoever is about to arrive on it. A driver on a link that discharges
    // into this lane is not one of its occupants and was therefore invisible
    // here, so a lane could be changed into in front of a car a metre from
    // entering it — the two ending up 1.16 m apart, centre to centre, which is
    // one car standing inside another. Measured on the demo scene once cornering
    // slowed junction traffic enough for the two to coincide; the hole was always
    // there, and traffic used to cross too quickly to fall into it.
    //
    // Their place in this lane's frame is negative: a driver five metres from the
    // end of the link is five metres before its start, and the same rule applies.
    for (const link of this.landing.get(target.id) ?? []) {
      for (const other of this.occupants.get(link.id) ?? []) {
        const before = other.distance - pathLength(link);
        if (!this.clearOf(vehicle, at, before, other.length, other.speed, other.accel))
          return false;
      }
    }
    return true;
  }

  /**
   * Whether `at` in a lane is clear of somebody at `their` in the same frame.
   *
   * In front, the room wanted is whatever it takes to finish the manoeuvre
   * without stopping in the middle of it — the same argument the lane being
   * *left* already makes two screens up, and for the same reason. A leader
   * travelling at this driver's speed leaves the whole manoeuvre's length
   * however close they are, because they are going as well; a stopped one
   * leaves only what is already there, and a driver who moves across behind one
   * is a driver who ends up stopped with their body over two lanes. Asking only
   * for `CHANGE_AHEAD` was how most of that happened. It stays as the floor, for
   * a leader quick enough that the arithmetic would otherwise ask for nothing at
   * all.
   *
   * And the room a leader makes is bounded by their own braking, not just by
   * their speed. A car doing four and a half on the way into a red light will
   * not travel the eighteen metres a two-second manoeuvre wants; it will travel
   * the two its deceleration leaves it, and the driver who moved across on the
   * strength of the first figure spends the red half in each lane. A stopping
   * distance is the honest reading of a leader who is already slowing, and it
   * costs nothing on one who is not, because a driver off the brakes is credited
   * exactly as before.
   *
   * The two together, measured over the five scenes in `tools/survey-stuck.ts`
   * that produce any of this at all, six seeds each, three thousand ticks: 708
   * vehicle-ticks spent standing in two lanes down to 59, the worst from sixteen
   * and a half seconds to one and a half, and 1740 vehicles through to 1763.
   * `straddling.test.ts` pins it.
   */
  private clearOf(
    vehicle: Vehicle,
    at: number,
    their: number,
    theirLength: number,
    theirSpeed: number,
    theirAccel: number,
  ): boolean {
    if (their > at) {
      const run = runFor(vehicle.speed);
      let covered = theirSpeed * (run / Math.max(vehicle.speed, CHANGE_ROLLING));
      if (theirAccel < 0) covered = Math.min(covered, (theirSpeed * theirSpeed) / (-2 * theirAccel));
      return their - theirLength - at >= Math.max(CHANGE_AHEAD, run - covered);
    }
    return at - vehicle.length - their >= CHANGE_BEHIND + theirSpeed * CHANGE_CLOSING;
  }

  /** Put a vehicle on the lane beside it, displaced back toward the old one. */
  private moveAcross(vehicle: Vehicle, across: LaneNeighbour): void {
    // Where the driver is *now*, read in the new lane's own frame, so the body
    // does not move at all in the step it changes lane on.
    //
    // The obvious version — start a lane's width out, on the side the neighbour
    // record names — assumes the two centrelines are exactly abreast and a car is
    // as wide as its lane. Neither holds: a car is narrower than its lane, a bend
    // puts the mapped point a little ahead or behind, and the result was a
    // sideways twitch of up to three quarters of a metre at the moment of the
    // change.
    //
    // Both numbers are read off the seat table the bake measured, rather than
    // sampled off the two centrelines here. That is the last thing this file
    // asked the shape of the road for, and asking cost it more than the answer
    // was worth: measured against the samples it replaces, the across figure
    // agrees to under three millimetres and the along figure to under three
    // centimetres, on a 3+3 sweep where the two lanes are least abreast.
    const seat = seatOn(across, vehicle.distance);

    vehicle.leaving = vehicle.pathId;
    vehicle.leavingAt = vehicle.distance;
    vehicle.distance = seat.at;
    vehicle.pathId = across.lane;
    vehicle.visits += 1;
    // Starts where it was, in the lane it has left, and steers over from there.
    vehicle.swing = seat.lateral;
    vehicle.across = 1;
    vehicle.run = runFor(vehicle.speed);
    vehicle.offset = vehicle.swing;
    vehicle.cleared = false;
    vehicle.since = -1;
    vehicle.blocked = 0;
    vehicle.nextId = this.pickExit(across.lane, vehicle.wants, vehicle.id, vehicle.visits, vehicle.trip);
  }

  /** Integrate, move between paths, and refresh every pose. */
  private integrate(dt: number): void {
    const survivors: Vehicle[] = [];
    const entered = new Set<string>();

    for (const vehicle of this.vehicles) {
      vehicle.speed = Math.max(0, vehicle.speed + vehicle.accel * dt);
      const step = vehicle.speed * dt;
      vehicle.distance += step;
      // The body in the lane being left moves with it, near enough: two lanes
      // that run alongside each other run alongside at the same rate.
      if (vehicle.leaving) vehicle.leavingAt += step;

      if (this.transfer(vehicle, entered)) survivors.push(vehicle);
    }

    this.vehicles = survivors;
  }

  /**
   * Move onto whatever comes next; false when the vehicle leaves the network.
   *
   * A lane may only be entered once per step, whoever else was waved on. The
   * permissions granted above are worked out against a snapshot, so two drivers
   * decided in a different order — one already committed at a give-way line,
   * one circulating a roundabout onto the same arc — can each be cleared
   * without either having seen the other. Everywhere else that costs nothing;
   * at a merge it puts them in the same place. This is the backstop, and it
   * holds whoever arrives second at the line for one step.
   */
  private transfer(vehicle: Vehicle, entered: Set<string>): boolean {
    for (let guard = 0; guard < 4; guard++) {
      const path = this.pathOf(vehicle);
      if (!path) return false;
      const length = pathLength(path);
      if (vehicle.distance <= length) return true;
      // Off the end of the road it was leaving, so there is no longer a lane to
      // be half in. The sideways part of the change carries on regardless.
      vehicle.leaving = null;

      if (vehicle.onLink) {
        const link = this.linkById.get(vehicle.pathId)!;
        const lane = this.laneById.get(link.to);
        if (!lane) return false;
        if (entered.has(lane.id)) return this.hold(vehicle, length);
        entered.add(lane.id);

        vehicle.pathId = lane.id;
        vehicle.onLink = false;
        vehicle.distance -= length;
        vehicle.visits += 1;
        // Keep an intention the driver arrived with and has not yet acted on,
        // and only choose afresh once it is spent or out of reach.
        //
        // Re-rolling on every lane made a driver forget where they were going
        // every few seconds, which nowhere else noticed because a lane is
        // usually long enough to act on a choice before the next one. The ring
        // of a roundabout is not: a driver on the inner lane who decides to
        // leave has one short arc to move over, and if they miss it they used
        // to arrive at the next arc with no memory of wanting to go anywhere.
        // Some of them went round for two minutes.
        vehicle.wants =
          this.keeping(vehicle, lane, link.turn) ??
          this.chooseTurn(lane.id, vehicle.id, vehicle.visits);
        vehicle.nextId = this.pickExit(lane.id, vehicle.wants, vehicle.id, vehicle.visits, vehicle.trip);
        vehicle.cleared = false;
        vehicle.since = -1;
        vehicle.blocked = 0;
        continue;
      }

      // Nowhere to go: either the edge of the network, or a driver who reached
      // the line without permission and must be held at it.
      if (!vehicle.nextId) return false;
      if (!vehicle.cleared) return this.hold(vehicle, length);

      const link = this.linkById.get(vehicle.nextId);
      if (!link) return false;
      vehicle.pathId = link.id;
      vehicle.onLink = true;
      vehicle.distance -= length;
      vehicle.since = -1;
      vehicle.blocked = 0;
    }
    return true;
  }

  /**
   * Where a vehicle is, and which way it faces.
   *
   * The simulation tracks the front bumper, so the body sits half a length
   * behind it — which for a driver who has just crossed onto a new path is
   * *before* that path begins. Clamping there would park every vehicle at the
   * start of the lane it had just joined for as long as it took to get a full
   * length in, which stacks them on top of each other at every boundary. So the
   * remainder is stepped back along the heading instead. Paths meet end to end
   * with matching headings, so on a straight join it is exact and on a curve it
   * is within a few centimetres.
   */
  /**
   * Stop a vehicle at the end of what it is on, rather than let it run off.
   *
   * The last resort, for a driver who reached a line without permission or was
   * beaten to a gap by a hair. It stops short of whatever is already there as
   * well as of the line itself: clamping to the line alone puts the bumper
   * inside the car in front whenever that car is still straddling the boundary,
   * which is a collision produced by the safety net rather than prevented by it.
   */
  private hold(vehicle: Vehicle, length: number): boolean {
    const ahead = this.leader(vehicle);
    const behind = ahead ? vehicle.distance + ahead.gap - MIN_GAP : Infinity;
    vehicle.distance = Math.max(0, Math.min(length - 0.05, behind));
    vehicle.speed = 0;
    return true;
  }


  // -------------------------------------------------------------------------

  private pathOf(vehicle: Vehicle): LaneStretch | undefined {
    return vehicle.onLink ? this.linkById.get(vehicle.pathId) : this.laneById.get(vehicle.pathId);
  }

  /**
   * How hard the road a lane belongs to pulls traffic onto itself.
   *
   * The road system's number, used as a multiplier on the shape-based weighting
   * that was here before it, and never as a replacement: how sharp a turn is and
   * how important the road it leads to are two independent reasons to take it or
   * not, and multiplying keeps both. A network that says nothing about weights
   * hands back 1 for every lane and every decision below is the one it was.
   *
   * Missing lanes answer 1 rather than 0. A lane the index does not hold is a
   * link leaving the network, and the edge of the map is not somewhere traffic
   * should refuse to go — `pickExit`'s own note about dead ends is the same
   * point, learnt the same way.
   */
  private pullOf(laneId: string | undefined): number {
    if (laneId === undefined) return 1;
    const lane = this.laneById.get(laneId);
    return lane ? Math.max(0, lane.weight) : 1;
  }

  /**
   * Pick which way to go at the end of a lane.
   *
   * Weighted so most traffic goes straight on, which is both what real traffic
   * does and what keeps a network's flows looking sensible rather than every
   * junction being an even four-way split.
   *
   * A lane with nothing beyond it is the edge of the network, and driving off
   * it is the right answer — so nothing here steers around one. That used to be
   * treated as a dead end to avoid, which quietly made every exit from a
   * roundabout unattractive, since an exit leads to a road that leaves the map.
   * Traffic went round and round until something forced it off. Pockets that
   * genuinely lead nowhere are removed by the bake instead.
   */
  private pickExit(
    laneId: string,
    wants: LaneTurn | null,
    who: string,
    visits: number,
    trip = Infinity,
  ): string | null {
    const lane = this.laneById.get(laneId);
    if (!lane || lane.exits.length === 0) return null;

    const near = this.drivingSide === 'right' ? 'right' : 'left';

    // A driver whose trip is spent takes the way out, if this lane offers one.
    //
    // Not routing — there is none in this simulation and this is not it. It is a
    // preference checked one lane at a time: an exit that lands on a portal is taken,
    // and otherwise the weighted choice below runs untouched. On a network whose
    // edges are a few lanes from anywhere that empties a spent car soon enough, and
    // where it does not the car keeps driving, which is the honest failure — late
    // leaving rather than stuck.
    //
    // The condition reads only this vehicle's own trip and its own visit count, so
    // nothing about it couples to how many cars there are or to what any other car is
    // doing. That is the property the whole population design rests on.
    if (visits >= trip) {
      for (const id of lane.exits) {
        const link = this.linkById.get(id);
        if (!link || this.conditions.closed.has(link.id) || this.conditions.closed.has(link.to)) {
          continue;
        }
        if (this.ways.has(link.to)) return id;
      }
    }

    // A closed link, or one landing on a closed lane, is an exit that is not
    // there — which is a case the roll below already had, because the weights are
    // baked and the walk skips what is shut.
    const open = lane.exits.map((id) => {
      const link = this.linkById.get(id);
      if (!link) return undefined;
      return this.conditions.closed.has(link.id) || this.conditions.closed.has(link.to)
        ? undefined
        : link;
    });

    // A driver who has already decided where they are going takes it if this
    // lane offers it; the weighting below is only for deciding.
    if (wants) {
      const wanted = open.filter((link): link is LaneLink => link?.turn === wants);
      if (wanted.length > 0) {
        const at = Math.floor(this.roll(who, ROLL_WANTED, visits) * wanted.length);
        return wanted[Math.min(at, wanted.length - 1)].id;
      }
    }

    // Rolled against the total of every exit the bake gave this lane, not
    // against the ones open at this instant, and then walked in index order to
    // the first that is open.
    //
    // The two are the same number until something can shut an exit, and the
    // moment something can they are the difference between a closure changing
    // the route of the drivers who meet it and a closure changing the route of
    // drivers on the other side of the map: a total that moves when an exit
    // shuts re-rolls every choice ever made against it.
    let total = 0;
    const weights = lane.exits.map((id) => {
      const link = this.linkById.get(id);
      const w = weightOf(link?.turn, near) * this.pullOf(link?.to);
      total += w;
      return w;
    });
    if (total <= 0) return null;

    let pick = this.roll(who, ROLL_EXIT, visits) * total;
    for (let i = 0; i < lane.exits.length; i++) {
      pick -= weights[i];
      if (pick <= 0 && open[i]) return lane.exits[i];
    }
    // The roll landed on an exit that is not there: take the first that is.
    for (let i = 0; i < lane.exits.length; i++) if (open[i]) return lane.exits[i];
    return null;
  }

  /**
   * Decide what turn a driver is going to make when they reach the end.
   *
   * Looked for across the lanes beside this one as well as in it, because that
   * is what a lane change is *for*: a driver in the middle of three does not
   * pick from what their own lane happens to offer, they pick a destination and
   * then get into the lane that serves it. Choosing before moving is also what
   * spreads traffic across the lanes of an approach — without it a lane that
   * only turns right fills up with whoever happened to be placed in it.
   *
   * Turns further across are less likely to be chosen, which stands in for the
   * effort of getting there and keeps most traffic going straight on.
   */
  /**
   * The intention a driver carries onto a new lane, or null to choose again.
   *
   * Only an *unsatisfied* one, and only while it is still reachable. A driver
   * who wanted to go straight on and did has nothing left to want; a driver who
   * wanted to turn off and could not is still trying to.
   */
  private keeping(vehicle: Vehicle, lane: LaneLogic, took: LaneTurn): LaneTurn | null {
    const held = vehicle.wants;
    if (!held || held === 'through') return null;
    // Taken: the movement that brought them here was the one they wanted.
    if (took === held) return null;
    if (lane.exits.some((id) => this.linkById.get(id)?.turn === held)) return held;
    return this.sideToward(lane, held) ? held : null;
  }

  private chooseTurn(laneId: string, who: string, visits: number): LaneTurn | null {
    const near = this.drivingSide === 'right' ? 'right' : 'left';
    const found = new Map<LaneTurn, number>();
    // The best-signed road that turn leads to, from anywhere within reach. Only
    // the best, not the sum: a driver deciding to turn left is deciding to go
    // somewhere, and two ways of getting there does not make them twice as
    // likely to want to — whereas summing them would make a node with two minor
    // left exits pull harder than one with a single major one.
    const pull = new Map<LaneTurn, number>();
    const seen = new Set([laneId]);
    let frontier = [laneId];

    for (let hop = 0; hop <= CHANGE_HOPS && frontier.length > 0; hop++) {
      const next: string[] = [];
      for (const id of frontier) {
        const lane = this.laneById.get(id);
        if (!lane) continue;
        for (const exit of lane.exits) {
          const link = this.linkById.get(exit);
          const turn = link?.turn;
          if (!turn) continue;
          if (!found.has(turn)) found.set(turn, hop);
          pull.set(turn, Math.max(pull.get(turn) ?? 0, this.pullOf(link.to)));
        }
        for (const n of lane.neighbours) if (!seen.has(n.lane)) (seen.add(n.lane), next.push(n.lane));
      }
      frontier = next;
    }
    if (found.size === 0) return null;

    // Walked in a fixed order rather than the map's, which is insertion order
    // here and is whatever the container feels like in a port. Nothing about
    // this decision should depend on which exit the search happened to reach
    // first.
    let total = 0;
    const options = TURNS.filter((turn) => found.has(turn)).map((turn) => {
      const weight = (weightOf(turn, near) * (pull.get(turn) ?? 1)) / (1 + found.get(turn)!);
      total += weight;
      return { turn, weight };
    });

    let pick = this.roll(who, ROLL_TURN, visits) * total;
    for (const option of options) {
      pick -= option.weight;
      if (pick <= 0) return option.turn;
    }
    return options[options.length - 1].turn;
  }

  /**
   * Feed the network from its edges, up to the target density.
   *
   * "Edges" is the load-bearing word — see `joinedFromBeside`.
   */
  private topUp(): void {
    if (this.entries.length === 0) return;
    const arrivals = arrivalsPerTick(this.vehicles.length, this.target());
    if (arrivals <= 0) return;

    // The queue was built before anything moved this step; new arrivals are placed
    // against where traffic is now.
    this.queue();

    // Every portal decides for itself, from its own name and the tick, against how
    // far below target the network is. Weighted, so a trunk road at the edge of the
    // map brings on more traffic than a lane does — the weight is baked and this
    // only reads it.
    for (const { portal, lane } of this.entries) {
      // The network's arrival rate, split by weight. Summed over the portals this is
      // `arrivals` again, whatever the network's shape — which is the property that
      // was missing when this was a per-portal chance.
      const chance = (arrivals * portal.weight) / Math.max(this.entryWeight, 1);
      if (this.roll(portal.id, ROLL_ENTRY, this.tick) >= chance) continue;
      this.add(lane, 0.5, lane.speed * 0.8);
    }
  }

  private add(lane: LaneLogic, at: number, speed: number): boolean {
    // Nothing arrives on a lane that is shut, and nothing arrives on top of an
    // obstacle. Gated here rather than in each caller because there are three of
    // them and a closure that only some of them honoured would look like traffic
    // leaking through a roadblock — which is exactly what it would be.
    if (this.conditions.closed.has(lane.id)) return false;
    for (const obstacle of this.conditions.obstacles.get(lane.id) ?? []) {
      if (obstacle.severity >= BLOCKING && at >= obstacle.from - SPAWN_GAP && at <= obstacle.to) {
        return false;
      }
    }

    // Minted before the room check, because the check needs the length and the
    // length comes from the style. Nothing is consumed by an arrival that does
    // not happen: every part of this is a fact about where and when, so an
    // attempt that finds no room leaves no mark on the next one.
    const id = `${lane.id}@${this.tick}#${Math.round(at * 100)}`;
    const style = this.pickType(this.roll(id, ROLL_STYLE, 0));
    const type = this.vehicleTypes[style];

    // Room for it, measured to the *back* of whatever is already there and from
    // the nose of what is arriving, and growing with the speed it arrives at.
    // A fixed gap between two noses is no gap at all behind a long vehicle, and
    // no gap at all is what a car joining at thirty behind a crawling lorry got
    // — it appeared already inside the manoeuvre it would have had to brake for.
    const nose = Math.min(at + type.length, pathLength(lane));
    const wanted = SPAWN_GAP + speed * HEADWAY;
    const ahead = this.occupants.get(lane.id)?.[0];
    if (ahead && ahead.distance - ahead.length - nose < wanted) return false;

    // And whoever is only *half* on this lane, which the check above cannot see.
    //
    // A car part-way into a neighbour is counted on the lane it is moving to, so
    // this lane's queue no longer mentions it — and a new arrival placed against
    // that queue alone can appear underneath it. Found by exactly that: a car
    // minted at the mouth of a lane, across into its neighbour within the tick, and
    // a second car minted at the same half-metre on the next tick, 6 cm apart.
    //
    // The hole was always there. What made it fire was arrivals moving from once
    // every fourteen ticks to every tick, which is the sort of thing a rate change
    // is supposed to expose and the reason the invariant is measured in world space
    // rather than along a lane.
    for (const half of this.straddling.get(lane.id) ?? []) {
      if (half.leavingAt - half.length - nose < wanted && half.leavingAt + wanted > nose) {
        return false;
      }
    }

    const vehicle: Vehicle = {
      id,
      style,
      length: type.length,
      width: type.width,
      pathId: lane.id,
      onLink: false,
      distance: nose,
      speed,
      wants: this.chooseTurn(lane.id, id, 0),
      nextId: null,
      visits: 0,
      // Between a few lanes and a couple of dozen, from the vehicle's own identity.
      // A short trip is somebody crossing the corner of the map; a long one is
      // somebody driving through it.
      trip: TRIP_MIN + Math.floor(this.roll(id, ROLL_TRIP, 0) * (TRIP_MAX - TRIP_MIN + 1)),
      cleared: false,
      since: -1,
      blocked: 0,
      braking: false,
      offset: 0,
      across: 0,
      swing: 0,
      run: CHANGE_MIN_RUN,
      leaving: null,
      leavingAt: 0,
      slot: 0,
      accel: 0,
    };
    vehicle.nextId = this.pickExit(lane.id, vehicle.wants, id, 0);
    this.vehicles.push(vehicle);
    return true;
  }
}

/**
 * The eased shape of a move across: 1 at the start of it, 0 at the end.
 *
 * Smoothstep, whose slope is zero at both ends. That is what makes the change
 * begin and end with the wheels straight, instead of the body snapping to an
 * angle and snapping back.
 */
const eased = (u: number): number => u * u * (3 - 2 * u);


/** How much road a driver at this speed needs to change lanes, m. */
const runFor = (speed: number): number => Math.max(CHANGE_MIN_RUN, speed * CHANGE_SECONDS);



/**
 * Where a rival reaching a merge at `when` leaves this driver, or null if they
 * will get there second and are therefore the wrong way round to follow.
 *
 * The projection is linear in the time still to run: at `when` this driver has
 * covered that fraction of `run`, and what is left of it is the gap to the back
 * of a vehicle that by then is sitting on the merge.
 */
function arriving(
  run: number,
  mine: number,
  when: number,
  other: Vehicle,
): { gap: number; speed: number } | null {
  if (when > mine) return null;
  return { gap: run * (1 - when / Math.max(mine, 1e-3)) - other.length, speed: other.speed };
}

/** Whichever of two leaders is closer, either of which may be absent. */
function nearer<T extends { gap: number }>(a: T | null, b: T | null): T | null {
  if (!a) return b;
  if (!b) return a;
  return b.gap < a.gap ? b : a;
}

// ---------------------------------------------------------------------------
// Checksum
// ---------------------------------------------------------------------------

/**
 * FNV-1a, over integers, text and the raw bits of a double.
 *
 * Integer operations throughout — `Math.imul` is a 32-bit multiply and the
 * shifts and xors are exact — so the same state hashes to the same number on
 * any engine, and in any port that keeps the arithmetic 32-bit.
 */
const mixInt = (h: number, value: number): number => Math.imul(h ^ (value | 0), 0x01000193) >>> 0;

function mixText(h: number, text: string): number {
  for (let i = 0; i < text.length; i++) h = mixInt(h, text.charCodeAt(i));
  return h;
}

function mixDouble(h: number, value: number): number {
  _bits.setFloat64(0, value);
  return mixInt(mixInt(h, _bits.getInt32(0)), _bits.getInt32(4));
}

const _bits = new DataView(new ArrayBuffer(8));

/**
 * Final mix, so the top bits are stirred as well as the bottom ones.
 *
 * FNV-1a is built to hash a stream of bytes into a bucket, and its avalanche is
 * poor in the high bits — which is exactly where a roll converted to `[0, 1)`
 * reads. Two vehicle ids differing only in their last character came out with
 * rolls a thousandth apart without this, so every one of them took the same
 * turn. Integer operations only, so it ports exactly.
 */
function avalanche(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A total order over vehicles, for tiebreaks and for the checksum. */
/**
 * A vehicle as plain data: no methods, no references, nothing derived.
 *
 * Written out field by field rather than spread, so adding a field to `Vehicle`
 * without deciding whether it belongs in a snapshot is a compile error rather
 * than a silent omission that shows up as a rollback that nearly works.
 */
export interface VehicleState {
  id: string;
  style: number;
  length: number;
  width: number;
  pathId: string;
  onLink: boolean;
  distance: number;
  speed: number;
  nextId: string | null;
  cleared: boolean;
  since: number;
  blocked: number;
  offset: number;
  across: number;
  swing: number;
  run: number;
  leaving: string | null;
  leavingAt: number;
  wants: LaneTurn | null;
  visits: number;
  trip: number;
}

/** The whole simulation, as plain data. See `Traffic.snapshot`. */
export interface TrafficState {
  tick: number;
  vehicles: VehicleState[];
  /** The through movements whose lead has ended early in the stage `tick` falls in. See `Traffic.holdLeads`. */
  released: string[];
}

const saveVehicle = (v: Vehicle): VehicleState => ({
  id: v.id,
  style: v.style,
  length: v.length,
  width: v.width,
  pathId: v.pathId,
  onLink: v.onLink,
  distance: v.distance,
  speed: v.speed,
  nextId: v.nextId,
  cleared: v.cleared,
  since: v.since,
  blocked: v.blocked,
  offset: v.offset,
  across: v.across,
  swing: v.swing,
  run: v.run,
  leaving: v.leaving,
  leavingAt: v.leavingAt,
  wants: v.wants,
  visits: v.visits,
  trip: v.trip,
});

/**
 * And back. `braking`, `slot` and `accel` are not carried: each is written
 * before it is read within a single step — `plan` sets the first two, `queue`
 * the third — so a restored vehicle has them again before anything looks.
 */
const loadVehicle = (v: VehicleState): Vehicle => ({
  ...v,
  braking: false,
  slot: 0,
  accel: 0,
});

const byId = (a: Vehicle, b: Vehicle): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The same, for the bare names the conditions are keyed by. Code-unit order. */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Add to the list under a key, starting one if there is none. */
const push = (index: Map<string, string[]>, key: string, value: string): void => {
  const list = index.get(key);
  if (list) list.push(value);
  else index.set(key, [value]);
};

/** How far short of an impassable obstacle a driver stops, m. */
const OBSTACLE_STANDOFF = 1;
/** How far ahead of a passable one they start easing off, m. */
const EASE_APPROACH = 25;

/** How much of the traffic at a fork takes each way out. */
const weightOf = (turn: LaneTurn | undefined, near: 'left' | 'right'): number =>
  turn === 'through' ? 3 : turn === near ? 1.6 : turn === 'uturn' ? 0.15 : 1.2;

/**
 * The shortest and longest trip, in lanes crossed.
 *
 * Wide, because the point is that cars leave at different times rather than that any
 * particular one leaves at a particular time. The floor is above one so a car does
 * not appear at a portal and immediately look for the way out of it.
 */
const TRIP_MIN = 4;
const TRIP_MAX = 26;

/** Every turn, in a fixed order, so no decision reads a container's. */
const TURNS: LaneTurn[] = ['left', 'right', 'through', 'uturn'];

/** Which decision a roll is for, so no two of them share a number. */
const ROLL_EXIT = 1;
const ROLL_TURN = 2;
const ROLL_STYLE = 3;
const ROLL_WANTED = 4;
const ROLL_SCATTER = 5;
const ROLL_ENTRY = 6;
const ROLL_TRIP = 7;

