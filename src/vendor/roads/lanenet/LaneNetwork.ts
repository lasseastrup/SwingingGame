/**
 * The lane network: what a road system hands to anything that drives on it.
 *
 * ## Why this file has no imports
 *
 * This is the seam between two things that should ship separately. The road
 * system *produces* a `LaneNetwork`; a traffic system *consumes* one. Neither
 * needs to know the other exists, so neither may import it — and the only way
 * to keep that true is for the contract between them to depend on nothing at
 * all. No splines, no graph, no three.js, no maths helpers. Plain data and the
 * few pure functions needed to read it.
 *
 * `tests/packaging.test.ts` enforces it, because an architectural boundary that
 * is only written down is a boundary that quietly stops being one.
 *
 * ## Why it is baked rather than queried
 *
 * Every centreline is a polyline in world space with its arc lengths already
 * summed. A consumer never evaluates a spline, never offsets by a cross-section,
 * never asks which profile applies where. That is what makes it portable: the
 * same structure crosses a serialisation boundary, an engine boundary, or a
 * package boundary without dragging the road model behind it.
 */

export interface LanePoint {
  x: number;
  y: number;
  z: number;
}

/**
 * A lane running alongside another, and where a driver may move across.
 *
 * The one relation in this file that is not longitudinal. A link joins the end
 * of one lane to the start of another; this joins a *stretch* of one lane to
 * the stretch of another beside it, because moving over happens in the middle
 * of a lane rather than at the end of it. Trying to express it as a link is
 * what forced a turn pocket to be modelled as a fork — the neighbouring lane
 * cut short and two leaving it — which is a lane change wearing a disguise, and
 * only ever fitted the one case it was invented for.
 *
 * The ranges are what make it usable: a change is legal only where the two
 * really do run together, and `at`/`span` say where a point on this lane lands
 * on that one, which is not the same distance when the two are different
 * lengths — an inner and an outer lane round a bend, or round a roundabout.
 */
export interface LaneNeighbour {
  lane: string;
  /** Which side of this lane's direction of travel it is on. */
  side: 'left' | 'right';
  /** Range along this lane over which the two run alongside each other. */
  from: number;
  to: number;
  /**
   * Where this lane lies on that one, sampled evenly from `from` to `to`.
   *
   * Here so that a driver changing lane never has to look at either centreline.
   * The obvious runtime answer — start a lane's width out, on the side the record
   * names — is wrong twice over: a car is narrower than its lane, and two lanes
   * that run together are not abreast, because the outside of a bend is longer
   * than the inside. Measuring it at the moment of the change fixed both, and
   * cost the simulation the one thing it should not need, which is the shape of
   * the road.
   *
   * A table rather than the two ends, and that is measured rather than cautious:
   * the correspondence between two lanes on a bend is not linear, so interpolating
   * between the ends alone put the landing point up to 1.01 m along the road from
   * where it belongs on a 3+3 sweep — a car changing lane visibly jumping a metre
   * forward. Sampled every `SEAT_SPACING` metres the worst case is under a
   * centimetre, which is the accuracy the across figure already had.
   */
  seats: LaneSeat[];
}

/** Where one lane's centreline lies on the lane beside it, at one station. */
export interface LaneSeat {
  /** Distance along the neighbour. */
  at: number;
  /** How far across the neighbour this lane sits: positive to its right. */
  lateral: number;
}

/** How finely the seats are sampled along a shared run, m. */
export const SEAT_SPACING = 8;

/** A stretch of one lane that a vehicle drives end to end. */
export interface LaneNetworkLane {
  id: string;
  /**
   * How long it is, in metres.
   *
   * Carried rather than measured, and the distinction is the whole point of
   * `LaneTopology` below: a simulation asks for this twenty times a tick and asks
   * for the *shape* twice, so a contract that only offers the shape makes every
   * one of those twenty reads a geometry read. Baked from the polyline it was
   * measured on, so the two cannot disagree.
   */
  length: number;
  /** Centreline in world space, ordered along the direction of travel. */
  points: LanePoint[];
  /** Cumulative distance to each point. The last entry is the lane's length. */
  distances: number[];
  /** The bends along it, tightest point of each. See `LaneBend`. */
  bends: LaneBend[];
  width: number;
  /** Free-flow speed, in metres per second. */
  speed: number;
  /**
   * How much of the traffic offered a choice comes down this lane's road.
   *
   * Relative to the other roads meeting at whichever node the choice is made
   * at, with 1 meaning an ordinary road; a consumer never reads it on its own,
   * only against the alternatives at one junction. It is the road system's
   * answer to a question a traffic system would otherwise have to invent one
   * for: turning off a trunk road into a service road is not a coin flip, and
   * nothing in the geometry says which of the two is which.
   *
   * Multiplied into whatever weighting the consumer already applies to the
   * *shape* of a turn rather than replacing it, so a sharp turn onto a major
   * road and a gentle one onto a minor road both come out plausible.
   */
  weight: number;
  /** Links leaving the far end of this lane, by id. */
  exits: string[];
  /** Lanes running alongside, and where a driver may cross into them. */
  neighbours: LaneNeighbour[];
  /**
   * Where a link crosses this lane, for a lane that runs *inside* a node.
   *
   * Empty for every ordinary lane, because an ordinary lane is a stretch of road
   * between junctions and nothing crosses it. A roundabout's circulating lanes are
   * the exception: they run inside the node, and the entries reaching past them to
   * an inner lane cross them.
   *
   * A driver on such a lane has priority — this is a roundabout — so the lane's
   * conflicts are what it *publishes*, never what it waits for. See
   * `Traffic.arbitrate`.
   */
  conflicts: LaneConflict[];
  /**
   * Pedestrian crossings painted over this lane, and how far along it.
   *
   * A crossing is not only inside a junction. The paint sits at the mouth of
   * each arm, which is on the approach and the exit — so a driver who checked
   * only the junction interior would stop for somebody in the middle of the
   * road and drive straight over the same person on their way out.
   */
  crossings: LaneCrossing[];
  /**
   * Signals a driver meets part-way along this lane, rather than at its end.
   *
   * Everything else that stops traffic in this contract is a `LaneNetworkLink`
   * — a junction is somewhere lanes end and a driver asks permission to get to
   * the next one. A crossing set down in the middle of a road is not that: the
   * road carries straight on, and there is simply a red light over it.
   *
   * Modelling it as a link would mean cutting the lane in two, which would cut
   * the *edge* in two, which would restart the sweep and the dash pattern and
   * open a seam in the middle of a road for the sake of a set of lights. So the
   * signal is an annotation on the lane, and a driver treats it as a stop line
   * they may pass only on a green.
   */
  signals: LaneSignal[];
}

/** A stop line part-way along a lane, and the clock that governs it. */
export interface LaneSignal {
  /** Distance along the lane to the line. */
  at: number;
  /** The node whose cycle this belongs to; look up its `groups` and `stage`. */
  nodeId: string;
  /** Which group of that cycle this traffic is in. */
  group: number;
}

/** What a driver has to do to get from one lane to the next. */
export type LaneTurn = 'left' | 'through' | 'right' | 'uturn';

/** What a driver must satisfy before entering a link. */
export type LaneYield = 'none' | 'stop' | 'giveway' | 'signal';

/**
 * Where two crossing paths meet.
 *
 * The point matters, not just the fact. "These two paths cross" only supports
 * one answer — let one through at a time — and a junction run that way passes a
 * handful of vehicles a minute. Knowing *where* they cross, and how far along
 * each, lets two movements that share a junction but reach the crossing at
 * different moments both proceed, which is what real ones do all day.
 */
export interface LaneConflict {
  /**
   * The other path — a lane or a link.
   *
   * A lane, and not only a link, because of roundabouts. Inside an ordinary
   * junction every path is a link, so link-against-link covered everything and
   * this field was called `link`. A roundabout is the exception: its circulating
   * carriageway is made of *lanes*, and an entry to an inner circulating lane has
   * to cross the outer one to reach it. That crossing is real — measured at 4 cm
   * on a two-lane ring — and while a conflict could only name a link it was
   * inexpressible, so nothing yielded and cars drove through each other.
   *
   * Exactly the failure the design's own notes warn about: a missing conflict span
   * is silent, deterministic, and identical on every client, so no checksum and no
   * soak can reach it. It sat in the README as a known gap for the length of nine
   * other pieces of work.
   */
  path: string;
  /** Distance along *this* path to the crossing point. */
  at: number;
  /** Distance along the other path to the same point. */
  other: number;
}

/** A pedestrian crossing laid over a link, and where along it. */
/**
 * A bend on a path, and how sharply it turns at its tightest.
 *
 * **Why a list of bends rather than a curvature per point.** The simulation
 * works on a deliberately geometry-free view of the network — see `LaneLogic`,
 * which omits `points` and `distances` — because it reasons about distances
 * along paths and leaves shapes to whatever draws them. A curvature per point is
 * a shape. What a driver actually needs is the answer to "how sharp is the
 * worst thing in the next thirty metres", and that is a handful of numbers per
 * path: one per bend, at its tightest point. A straight lane carries none.
 *
 * So this is the same shape as `LaneCrossing` and `LaneConflict` — a scalar at a
 * distance — and it is read the same way.
 *
 * **What it is for.** Nothing in the simulation knew how sharp a path was. A lane
 * ran at its profile's speed and a junction turn at a flat cap chosen from which
 * *way* it turned, so a 3.2 m roundabout entry and a 25 m sweep were both taken
 * at 7.5 m/s — which the geometry of the demo network puts at 1.8 g and 217
 * degrees of yaw per second, where the body can deliver 48. Running it, where
 * give-way behaviour has already slowed the worst of those entries, the measured
 * peak was 9.3 m/s²; with a 3 m/s² budget it is 3.6. Either way it is a body that
 * cannot rotate fast enough, sliding sideways through the corner and then
 * swinging round to catch up.
 */
export interface LaneBend {
  /** Distance along the path to where the bend begins. */
  at: number;
  /**
   * Distance along the path to where it ends.
   *
   * A bend is a stretch, not a point, and carrying both ends is what makes "am I
   * in it" an interval test instead of a guess at how far either side of a
   * marker the bend probably runs. It also removes a tie: a constant-radius
   * curve is a plateau with no single tightest point, and picking one meant
   * picking whichever index won by a last bit — which the port and the reference
   * did differently, on the roundabout's own ring lanes.
   */
  to: number;
  /**
   * Reciprocal of the radius at its tightest, in reciprocal metres, in plan.
   *
   * A 10 m bend is 0.1. Unsigned: a cornering limit wants the magnitude and
   * nothing else, which also leaves it invariant under the reflection that
   * carries a network between the two handednesses. In plan because a road
   * cresting a hill is no reason to slow for a bend.
   */
  curvature: number;
}

export interface LaneCrossing {
  /** Shared name for the patch of ground. Meaningless to this package alone. */
  space: string;
  /** Distance along the link to the near edge of it. */
  at: number;
}

/** A path from the end of one lane to the start of another. */
export interface LaneNetworkLink {
  id: string;
  from: string;
  to: string;
  /** How long it is, in metres. See `LaneNetworkLane.length`. */
  length: number;
  points: LanePoint[];
  distances: number[];
  /** The bends along it. See `LaneBend`; this is where they matter most. */
  bends: LaneBend[];
  turn: LaneTurn;
  /**
   * The node whose traffic this has to be let through by, or null when there
   * is nothing to ask.
   *
   * Null covers two cases and they are the same case: a lane change within one
   * stretch of road, and a driver already inside a roundabout carrying on round
   * it or coming off it. Neither crosses anybody — the first is lane discipline
   * and the second has priority — so neither queues for permission.
   */
  nodeId: string | null;
  /** Signal group at that node; -1 when nothing signalises it. */
  group: number;
  yield: LaneYield;
  /**
   * Where other links cross this one.
   *
   * Baked rather than derived on the fly: it is a property of the geometry, so
   * whoever built the geometry is the one that can compute it cheaply and
   * exactly. A consumer only has to look it up.
   */
  conflicts: LaneConflict[];
  /**
   * Pedestrian crossings this link drives over, and how far along it they are.
   *
   * The names are opaque strings, and that is the point: this contract cannot
   * describe a footway and must not try. A traffic system that ignores them is
   * correct and complete on its own; one handed an `Occupancy` can use them to
   * find out whether anybody is standing there. The road system guarantees the
   * name matches the one the walk network uses for the same tarmac.
   *
   * The distance is what makes yielding possible rather than merely refusing.
   * Without it the only question a driver can ask is "is any crossing on this
   * whole link busy", and the only answer is to sit at the line and wait — so a
   * car will not enter a junction because somebody is stepping onto the far
   * side of it, which they will have finished long before it arrives. With it,
   * a crossing is just another thing to stop at, in the right place.
   */
  crossings: LaneCrossing[];
}

export interface LaneNetworkNode {
  id: string;
  /**
   * What is posted here.
   *
   * Read it as a description of the place and not as an instruction: what a
   * given driver must do is on their `LaneNetworkLink`, as `yield`, because at
   * a `priority` node the answer is not the same for every arm — the major road
   * is uncontrolled and yields to nothing, the minor arm gives way. A consumer
   * that switched on this field instead would either stop the highway or wave
   * the side road out.
   */
  control: 'signals' | 'stop' | 'yield' | 'none' | 'priority';
  /** How many signal groups the cycle steps through. */
  groups: number;
  /**
   * How long each of those groups holds the junction, s.
   *
   * Per node rather than a constant because cycle length is not a matter of
   * taste: a junction with a twenty-metre crossing has to hold its traffic long
   * enough for somebody to walk over it, and a narrow one does not. Sizing every
   * junction to the widest would leave the small ones idling at an empty red;
   * sizing them all to the smallest would leave people stranded in the road.
   *
   * A traffic system does not need to know that is where the number came from —
   * it reads a stage length and runs it — but it does need to be told, which is
   * why this is on the node and not a constant in this file.
   */
  /**
   * How long each group's stage runs, in whole ticks — one entry per group.
   *
   * An array rather than a number because the split between directions is an
   * authored setting: a junction whose main road carries four times the traffic
   * of its side road wants four times the green, and a controller that could
   * only divide the cycle evenly could not say so. Even is still the default,
   * and a node nobody has touched has every entry the same, which is exactly
   * what a single `stageTicks` used to mean.
   *
   * The lengths, not the shares, because the cycle is integer arithmetic from
   * the bake onwards — see `TICK`. Rounding a ratio at read time would put the
   * boundary a tick either side depending on who did the arithmetic, which is
   * the one thing this clock may not do.
   *
   * Sized in the first place by what the junction is: a twenty-metre crossing
   * has to hold its traffic long enough for somebody to walk over it, and a
   * narrow one does not. Sizing every junction to the widest would leave the
   * small ones idling at an empty red; sizing them all to the smallest would
   * leave people stranded in the road.
   */
  stages: number[];
  /**
   * How long, at most, at the start of each group's stage, that group's through
   * movements hold at red while its turns run — a protected turn — in whole
   * ticks. Zero where there is none.
   *
   * A turn across the oncoming traffic shares its green with the through
   * movements it crosses and outranks none of them, so with a steady through
   * stream it goes only on the amber. A lead gives it the front of the stage
   * instead, throughs waiting; then the throughs get their green and the turn
   * drops to permissive for the rest of it. Real signals call this a leading
   * protected-permissive left, and it is the standard answer to a left-turn
   * queue that backs up across the junction before.
   *
   * At most, because the lead is demand-actuated: it runs while a turn is
   * waiting to use it and ends the moment none is, so a stage that no turn
   * arrives for is a stage the throughs have from its first tick. Which is what
   * a real arrow does, and what makes the lead affordable — a fixed one costs
   * the throughs its whole length every cycle whether anybody turns or not.
   * Whether the lead is running is therefore the traffic's to say; this is the
   * window it may run in. See `inLead`.
   *
   * Carried per node because the cycle is: a consumer showing a green while the
   * traffic in front of it waits is the most obvious way for two packages to
   * drift apart, so how long the lead may run is agreed here and not decided by
   * either side.
   */
  leadTicks: number;
  /**
   * The tick this node's cycle begins on, modulo its length — its offset. Zero
   * for a node with no signalised neighbour, which is where every node used to
   * begin.
   *
   * Read the cycle at `tick - offsetTicks`, never at `tick`.
   *
   * The stage lengths divide the green; this says where the division sits in
   * time, and without it every signal in a network starts its cycle together.
   * Two signals a hundred metres apart that start together are not merely
   * uncoordinated, they are coordinated wrongly half the time: with equal
   * cycles their greens either coincide permanently or miss permanently, and
   * which one is settled by the group index each movement was assigned rather
   * than by anything about the road. A block whose greens miss permanently
   * fills with the platoon the first signal released, and the room check then
   * shuts that signal for the rest of its own green.
   *
   * Carried per node rather than derived by a consumer for the same reason the
   * stages are: two packages that each worked out where the cycle starts would
   * be two opinions about when the light is red. See `signalOffsets`.
   */
  offsetTicks: number;
}

/**
 * A place traffic enters or leaves the network.
 *
 * Baked, not derived at runtime, and that is the change worth explaining. A
 * consumer used to work this out for itself: a lane nothing fed into was where
 * traffic appeared, unless a neighbouring lane joined it from behind, in which
 * case it was the far side of a merge rather than the edge of the map. That test
 * is a question about geometry — how far along a neighbour begins, and where it
 * sits when it does — and geometry is the one thing a simulation must not have to
 * look at. So the road system answers it once, here.
 *
 * **Entry and exit are the same object**, which is the part that stops this being
 * a renamed list of spawn points. A tunnel mouth swallows the traffic it also
 * produces; a garage does both; a map edge does both. Keeping them separate would
 * mean two lists that have to be kept consistent, and a network where cars pour
 * out of somewhere they can never drive back into.
 */
export interface LanePortal {
  id: string;
  /** The lane traffic appears on, or disappears from. */
  lane: string;
  /** Traffic may appear here. */
  entry: boolean;
  /** Traffic may leave the network here. */
  exit: boolean;
  /**
   * How much of the arriving traffic uses this one, relative to the others.
   *
   * A whole number, and taken from how fast the lane behind it is signed scaled
   * by how much of the traffic that road is meant to carry: a trunk road brings
   * more traffic onto a network than a lane does, and speed and
   * `LaneNetworkLane.weight` are the two things the bake knows that say so. A
   * garage would carry a weight authored rather than derived, which is why this
   * is a field and not something the consumer recomputes.
   */
  weight: number;
}

export interface LaneNetwork {
  lanes: LaneNetworkLane[];
  links: LaneNetworkLink[];
  nodes: LaneNetworkNode[];
  portals: LanePortal[];
}

// ---------------------------------------------------------------------------
// The same network with the shape taken out
// ---------------------------------------------------------------------------

/**
 * What a traffic simulation is actually handed.
 *
 * `LaneNetwork` is the full contract: it describes the roads *and* carries their
 * centrelines, because something has to draw them and something has to place a
 * car in the world. A simulation is not either of those things. It asks which
 * lane leads where, how long it is, how fast it is signed for, who has to yield
 * to whom, and where the seats are on the lane alongside — and every one of
 * those is a number the bake wrote down. It never asks where any of it *is*.
 *
 * So this is the same network with `points` and `distances` omitted, and it is
 * what `Traffic.setNetwork` takes. Three things fall out of that, and they are
 * the reason it is worth a type of its own rather than a comment saying please
 * do not:
 *
 * - The restriction is checked. Reaching for a centreline inside the simulation
 *   is a compile error rather than a review note, and `tests/rules.test.ts` says
 *   the same thing about the module names so that neither can drift.
 * - A snapshot is small. What a save file or a network packet has to carry is
 *   exactly this minus the parts that never change, and the shape was the bulk
 *   of it — a few thousand points per junction against a few dozen scalars.
 * - A port has nothing to reimplement. `samplePath` is the only function in the
 *   contract with real geometry in it; a consumer that cannot see a polyline
 *   cannot need it, so the C# side is arithmetic over arrays and not a second
 *   implementation of curve sampling that has to agree bit for bit with this one.
 *
 * `LaneNetwork` satisfies this structurally, so nothing at a call site changes:
 * the bake keeps producing one network, and the simulation simply cannot see all
 * of it. The renderer and `Bodies` take the full type, which is the correct
 * asymmetry — drawing a road needs its shape and driving on it does not.
 */
export interface LaneTopology {
  lanes: LaneLogic[];
  links: LaneLink[];
  nodes: LaneNetworkNode[];
  portals: LanePortal[];
}

/** A lane with everything a driver decides on, and no centreline. */
export type LaneLogic = Omit<LaneNetworkLane, 'points' | 'distances'>;
/** A link with everything a driver decides on, and no centreline. */
export type LaneLink = Omit<LaneNetworkLink, 'points' | 'distances'>;

/**
 * Either kind of stretch a vehicle drives along.
 *
 * A driver is always on exactly one of the two and a good deal of the code does
 * not care which — how long is this, how fast may I go, is anyone ahead. The
 * union is what lets those read `stretch.length` without a cast while still
 * making `stretch.to` a question you have to establish you are on a link to ask.
 */
export type LaneStretch = LaneLogic | LaneLink;

// ---------------------------------------------------------------------------
// Signal timing
// ---------------------------------------------------------------------------

/**
 * The cycle, in seconds.
 *
 * Part of the contract rather than of either side, because both sides have to
 * agree: a signal head showing green while the traffic in front of it waits is
 * the most obvious way for two packages to drift apart, and the only fix that
 * survives them being developed separately is a shared definition of the clock.
 */
/** The shortest green worth showing, s. */
export const SIGNAL_GREEN = 8;
export const SIGNAL_AMBER = 2.2;
export const SIGNAL_ALL_RED = 1.4;
/**
 * How long a protected turn has the junction before the throughs join it, s.
 *
 * Long enough for a short queue of turning traffic to clear — three or four
 * cars from a standing start — and short enough that the through movements,
 * which are most of the traffic, keep most of the green.
 */
export const SIGNAL_LEAD = 5;
/** The shortest stage, then: a minimum green and the two intervals after it. */
export const SIGNAL_STAGE = SIGNAL_GREEN + SIGNAL_AMBER + SIGNAL_ALL_RED;

/**
 * One simulation tick, in seconds, and the length of a phase in whole ticks.
 *
 * The signal phase is the one place in this system where a hair of difference
 * turns into a completely different world. Everything else is dissipative — a
 * perturbation shrinks — but a phase boundary is a comparison, and a comparison
 * decided one way on one machine and the other way on another sends one car
 * through a junction that the other car stopped at. Measured on a signalised
 * crossroads, a single frame one microsecond longer put two otherwise identical
 * runs 180 m apart inside two minutes; with the signals taken off the same
 * junction, the same perturbation decayed to exactly zero within thirty
 * seconds.
 *
 * So the phase is decided on integers. Durations are sized in seconds, because
 * that is what walking pace and stopping distance are measured in, and rounded
 * to whole ticks once, at bake time. After that the cycle is integer arithmetic
 * and there is no boundary left to fall either side of.
 */
export const TICK = 0.05;

/** Seconds as a whole number of ticks, never rounding a duration away. */
export const ticksIn = (seconds: number): number => Math.max(1, Math.round(seconds / TICK));

export const SIGNAL_AMBER_TICKS = ticksIn(SIGNAL_AMBER);
export const SIGNAL_ALL_RED_TICKS = ticksIn(SIGNAL_ALL_RED);
export const SIGNAL_STAGE_TICKS = ticksIn(SIGNAL_STAGE);
export const SIGNAL_LEAD_TICKS = ticksIn(SIGNAL_LEAD);

/**
 * The green inside a stage of a given length, in ticks.
 *
 * A longer stage is a longer green, not a longer wait on an empty junction:
 * amber and all-red are fixed by how long it takes to stop and to clear, and
 * neither has anything to do with how long the stage runs for.
 */
export const greenTicksIn = (stageTicks: number): number =>
  Math.max(stageTicks - SIGNAL_AMBER_TICKS - SIGNAL_ALL_RED_TICKS, 0);

export type SignalAspect = 'red' | 'amber' | 'green';

/**
 * A cycle divided between its groups in proportion to weights.
 *
 * ## Why weights and not seconds
 *
 * The author's question is "the main road should get more of the green than the
 * side road", and the answer to it that survives the junction being edited is a
 * ratio. Seconds do not: the cycle length is an output of the geometry — widen a
 * crossing and it grows — so a split authored in seconds would silently become a
 * different split the next time the road moved. Weights of 3 and 1 mean the same
 * thing at any cycle length.
 *
 * ## Why the cycle can come out longer, and cannot always be held
 *
 * The obvious reading is that biasing a split only moves green from one
 * direction to the other, leaving the cycle where it was. That is what happens
 * when there is slack, and it is not what happens here, because of where the
 * cycle length comes from in the first place.
 *
 * A crossing is walked while the traffic it crosses is stopped — every stage of
 * the cycle but its own — and `stageTicksFor` sizes the stage so that the widest
 * crossing exactly fills the red it gets. Exactly: there is no slack at the
 * widest crossing, by construction. So the stage that has to be *shortened* to
 * pay for a longer one is often the very stage somebody is walking across the
 * main road in, and shortening it strands them. `least` is that constraint, one
 * entry per group, and it is a floor rather than a ceiling because what a
 * crossing needs is time on the *other* stages.
 *
 * The result is that asking for three to one on a junction with a wide crossing
 * gives the favoured direction its three shares and leaves the other where it
 * was, and the cycle grows to cover both. The junction gets slower and the split
 * is honoured; the alternative was honouring the split by handing somebody a
 * green man they have not got time to obey. The editor shows the seconds each
 * direction actually gets, so what this decided is on screen rather than
 * inferred.
 *
 * Integer arithmetic throughout: the cycle is whole ticks from the bake onwards
 * and two machines dividing the same junction divide it the same way. See
 * `TICK`.
 */
export function stagesFor(
  groups: number,
  stageTicks: number,
  weights?: readonly number[],
  least?: readonly number[],
): number[] {
  if (groups <= 0) return [];
  const even = evenStages(groups, stageTicks);
  if (!weights || weights.length !== groups) return even;

  const total = weights.reduce((a, w) => a + Math.max(w, 0), 0);
  if (!(total > 0)) return even;

  // Shares of the cycle the geometry asked for, then held up to whatever each
  // group owes the crossings on the other arms.
  const cycle = stageTicks * groups;
  return weights.map((weight, i) =>
    Math.max(
      Math.round((cycle * Math.max(weight, 0)) / total),
      SIGNAL_STAGE_TICKS,
      least?.[i] ?? 0,
    ),
  );
}

/** An even split: the shape a node has until somebody asks for another. */
export const evenStages = (groups: number, stageTicks = SIGNAL_STAGE_TICKS): number[] =>
  new Array(Math.max(groups, 0)).fill(stageTicks);

/** How long the whole cycle runs, in ticks. */
export const cycleTicksIn = (stages: readonly number[]): number =>
  stages.reduce((a, b) => a + b, 0);

/**
 * The tick within the cycle that a group's stage begins on.
 *
 * Everything else here is written in terms of this, and it is the one thing
 * unequal stages cost: with every stage the same length a group's stage began
 * on a multiple of it and no lookup was needed. It is a handful of additions
 * over a handful of groups, which is cheaper than carrying a second array that
 * could disagree with the first.
 */
export function stageOffset(stages: readonly number[], group: number): number {
  let at = 0;
  for (let i = 0; i < group && i < stages.length; i++) at += stages[i];
  return at;
}

/** Which group holds the junction on a given tick, and how far into its stage. */
export function stageAt(
  tick: number,
  stages: readonly number[],
): { group: number; into: number; start: number } {
  const cycle = cycleTicksIn(stages);
  const t = ((tick % cycle) + cycle) % cycle;
  let at = 0;
  for (let i = 0; i < stages.length; i++) {
    if (t < at + stages[i]) return { group: i, into: t - at, start: tick - (t - at) };
    at += stages[i];
  }
  const last = stages.length - 1;
  return { group: last, into: t - (at - stages[last]), start: tick };
}

/**
 * What a signal group is showing on a given tick.
 *
 * A junction with nothing to separate is held green rather than cycled, and
 * that is the `<= 1` rather than the `<= 0` it reads as. The amber and the
 * all-red are a *handover*: they exist to empty the junction before the next
 * group is released into it. Where there is only one group there is no next
 * group, so the interval clears the junction for nobody — every arm goes amber
 * together, every arm goes red together, and the whole junction stops for four
 * seconds an unprovoked twice a minute.
 *
 * Which is what was being reported from the city map, and it is not cosmetic.
 * Three of its nine signalised junctions colour to one group, because a median
 * blocks the turns that would cross and every movement left is a near-side
 * merge. They were paying the full clearance interval every cycle to protect a
 * conflict that does not exist there.
 *
 * The walk bake has assumed this all along — "a junction running one group
 * never stops anybody, so there is no red for a crossing to sit in", which is
 * why it signs those crossings as unsignalised and sends walkers across them on
 * their own judgement. Until now the two contracts disagreed and this was the
 * half that was wrong: traffic did stop, for an interval no walker was told
 * about and none could use.
 *
 * Nothing else guards the junction any less for it. A one-group green is a
 * permission, not a promise the junction is empty, and the same arbitration
 * that gets drivers through an unsignalised junction still applies underneath.
 */
export function signalAspect(
  tick: number,
  group: number,
  stages: readonly number[],
): SignalAspect {
  if (stages.length <= 1) return 'green';
  const active = stageAt(tick, stages);
  if (active.group !== group) return 'red';

  const green = greenTicksIn(stages[group]);
  if (active.into < green) return 'green';
  if (active.into < green + SIGNAL_AMBER_TICKS) return 'amber';
  return 'red';
}

/** The first tick of the stage a tick falls in. */
export function stageStart(tick: number, stages: readonly number[]): number {
  return stageAt(tick, stages).start;
}

/**
 * Whether a tick falls in the lead window at the front of its stage.
 *
 * The window and not the lead: see `LaneNetworkNode.leadTicks`. The through
 * movements are held at red on a tick in this window only while a turn is
 * waiting to use it, which is the traffic's to know. A consumer that has only
 * the clock can say when a lead *could* be running, and this is that.
 */
export function inLead(tick: number, stages: readonly number[], leadTicks: number): boolean {
  return leadTicks > 0 && tick - stageStart(tick, stages) < leadTicks;
}

// ---------------------------------------------------------------------------
// Reading a path
// ---------------------------------------------------------------------------

export interface PathSample {
  position: LanePoint;
  /** Unit heading along the path. */
  heading: LanePoint;
}

/** Anything with a baked centreline: a lane or a link. */
export interface LanePath extends LaneRun {
  points: LanePoint[];
  distances: number[];
}

/** Anything a length can be read off, which is a lane or a link without its shape. */
export interface LaneRun {
  length: number;
}

/**
 * How long a path is.
 *
 * Reads the baked number rather than the last cumulative distance, so a caller
 * that only wants a length does not have to be handed a shape to get it. Kept as
 * a function because it is what twenty call sites already say, and because it is
 * the one place to explain that the answer is carried and not measured.
 */
export const pathLength = (path: LaneRun): number => path.length;

/**
 * Position and heading at a distance along a path.
 *
 * Walks from the start rather than binary-searching: a vehicle advances a metre
 * or two per step, so the answer is nearly always in the same segment as last
 * time, and the caller passes back the index it was given.
 *
 * The heading is *not* the direction of the segment the distance falls in. That
 * answer is constant along a segment and steps at every vertex, so anything
 * pointing itself along it holds still and then snaps — measured on the demo,
 * four steps in five with no rotation at all and then a spike of over a hundred
 * degrees a second. A road sampled every few metres is a smooth curve
 * approximated by a polyline, and the heading wanted is the curve's, so it is
 * blended between the tangents at the two ends of the segment instead.
 */
export function samplePath(
  path: LanePath,
  distance: number,
  hint = 0,
): PathSample & { index: number } {
  const { points, distances } = path;
  const last = points.length - 1;
  if (last <= 0) {
    const only = points[0] ?? { x: 0, y: 0, z: 0 };
    return { position: only, heading: { x: 0, y: 0, z: 1 }, index: 0 };
  }

  let i = Math.min(Math.max(hint, 0), last - 1);
  while (i > 0 && distances[i] > distance) i -= 1;
  while (i < last - 1 && distances[i + 1] < distance) i += 1;

  const a = points[i];
  const b = points[i + 1];
  const span = distances[i + 1] - distances[i];
  const t = span > 1e-9 ? Math.min(Math.max((distance - distances[i]) / span, 0), 1) : 0;

  return {
    position: {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    },
    heading: headingAlong(points, i, t),
    index: i,
  };
}

/**
 * Length of a vector, built only from operations specified to be exact.
 *
 * `Math.hypot` is the obvious call and it is the wrong one for anything that
 * has to agree between machines: ECMAScript calls it implementation-approximated,
 * so two engines may differ in the last bits, and .NET makes the same
 * non-guarantee. Multiplication, addition and `Math.sqrt` are all required to be
 * correctly rounded, so this returns the same double everywhere. What it gives
 * up is `hypot`'s guard against overflowing part-way through, which would need
 * coordinates around 1e154 to matter.
 */
function vectorLength(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

/** Unit direction of the segment leaving point `i`. */
function segmentDirection(points: LanePoint[], i: number): LanePoint {
  const a = points[i];
  const b = points[i + 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const length = vectorLength(dx, dy, dz) || 1;
  return { x: dx / length, y: dy / length, z: dz / length };
}

/**
 * Unit tangent at a vertex: the mean of the segments meeting there.
 *
 * The ends of the path keep their one segment's direction, which is what makes
 * this safe to use across a join — a vehicle leaving a lane and picking up the
 * link after it finds the two agree, provided the geometry did.
 */
function vertexTangent(points: LanePoint[], k: number): LanePoint {
  const before = k > 0 ? segmentDirection(points, k - 1) : null;
  const after = k < points.length - 1 ? segmentDirection(points, k) : null;
  if (!before) return after!;
  if (!after) return before;

  const x = before.x + after.x;
  const y = before.y + after.y;
  const z = before.z + after.z;
  const length = vectorLength(x, y, z);
  // A path that doubles straight back on itself has no tangent at the fold.
  // The segment being entered is a better answer there than a zero vector.
  return length > 1e-9 ? { x: x / length, y: y / length, z: z / length } : after;
}

/** Heading a fraction `t` along the segment leaving point `i`. */
function headingAlong(points: LanePoint[], i: number, t: number): LanePoint {
  const a = vertexTangent(points, i);
  const b = vertexTangent(points, i + 1);
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const z = a.z + (b.z - a.z) * t;
  const length = vectorLength(x, y, z);
  return length > 1e-9
    ? { x: x / length, y: y / length, z: z / length }
    : segmentDirection(points, i);
}

/**
 * Where a distance on one lane lands on the lane beside it.
 *
 * Proportional rather than a fixed offset, because two lanes that run together
 * need not be the same length — the outside of a bend is longer than the inside
 * of it, and the outer lane of a roundabout is longer than the inner by the
 * ratio of their radii.
 */
/**
 * Where a distance on this lane sits on the lane beside it: how far along, and
 * how far across.
 *
 * One reading for both halves, so nothing can interpolate the along part and the
 * across part to two different places on the same table.
 */
export function seatOn(neighbour: LaneNeighbour, distance: number): LaneSeat {
  const seats = neighbour.seats;
  const last = seats.length - 1;
  if (last < 1) return seats[0] ?? { at: 0, lateral: 0 };

  const run = neighbour.to - neighbour.from;
  const t = run > 0 ? clampUnit((distance - neighbour.from) / run) * last : 0;
  const i = Math.min(Math.floor(t), last - 1);
  const f = t - i;
  const a = seats[i];
  const b = seats[i + 1];
  return { at: a.at + (b.at - a.at) * f, lateral: a.lateral + (b.lateral - a.lateral) * f };
}

const clampUnit = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

export function alongside(neighbour: LaneNeighbour, distance: number): number {
  return seatOn(neighbour, distance).at;
}

/** How far across the lane beside it a distance on this one sits. */
export function acrossTo(neighbour: LaneNeighbour, distance: number): number {
  return seatOn(neighbour, distance).lateral;
}

/**
 * A path from a polyline: its length and its cumulative distances, measured once.
 *
 * The one place either number is worked out, so a length can never disagree with
 * the distances it came from.
 */
export function makePath(points: LanePoint[]): LanePath {
  const distances = measurePath(points);
  return { length: distances[distances.length - 1] ?? 0, points, distances };
}

/**
 * How sharply a polyline bends at each of its points, in reciprocal metres.
 *
 * The reciprocal of the circumradius of each point and its two neighbours,
 * which is exact for a polyline sampled off a circle and is what a driver needs
 * to know how fast the bend may be taken. In plan: see `LaneNetworkLane.curvature`
 * for why the vertical is left out.
 *
 * The ends take their neighbour's value. A curvature needs a point either side,
 * and a lane's first point is where a driver arrives from the link before it —
 * already committed to the bend — so answering zero there would be an
 * invitation to enter a hairpin at full speed.
 */
/**
 * Curvature so gentle that no driver would slow for it, in reciprocal metres.
 *
 * A 200 m radius. Cornering at even a firm 4 m/s² permits 28 m/s round one,
 * which is faster than any lane in this network is signed for, so a bend this
 * gentle can never bind and carrying it would be a list entry per lane for
 * nothing.
 */
const BEND_FLOOR = 1 / 200;

/**
 * How much road a bend must occupy before it counts as one, m.
 *
 * A bend you are through before you could react to it is not a bend, whatever
 * the arithmetic says about three points in a row. The case that forced this: a
 * road closed into a loop joins its own tail through a link two centimetres
 * long, carrying thirteen points a millimetre and a half apart. Three points
 * that close wobble, and the circle through a wobble is tiny — the loop's seam
 * measured a radius of nought, so every driver approaching it braked to a crawl
 * for a join they cross in two milliseconds. Mean speed on a 60 m ring road fell
 * from 9.2 m/s to 2.7.
 *
 * A metre is well under the shortest real bend — a 3.2 m radius turning ninety
 * degrees occupies five — and well over any join, kink or seam.
 */
const BEND_RUN = 1;

/**
 * Points closer together than this are the same point, m.
 *
 * A millimetre. Not a numerical guard — doubles have far more precision than
 * that at world scale — but a statement that a polyline is a description of a
 * road, and a road is not described at sub-millimetre resolution. Three points
 * inside a millimetre carry no direction worth taking a curvature from.
 */
const SAME_POINT = 1e-3;

/**
 * The bends along a polyline: one per run of curvature, at its tightest point.
 *
 * A bend is a *run* rather than a peak because a constant-radius curve has a
 * plateau and no peak at all. Each run is published whole — where it starts,
 * where it ends, and how tight it gets anywhere inside — so a driver holds the
 * sharpest part's speed for the length of the bend. That is early rather than
 * wrong, and early is the side to err on, since the failure being fixed is
 * arriving too fast.
 */
export function measureBends(points: LanePoint[], distances: number[]): LaneBend[] {
  const curvature = measureCurvature(points);
  const out: LaneBend[] = [];

  let i = 0;
  while (i < curvature.length) {
    if (curvature[i] <= BEND_FLOOR) {
      i += 1;
      continue;
    }
    let worst = i;
    let j = i;
    while (j < curvature.length && curvature[j] > BEND_FLOOR) {
      if (curvature[j] > curvature[worst]) worst = j;
      j += 1;
    }
    // Long enough to be a bend rather than a kink or a seam. See BEND_RUN.
    if (distances[j - 1] - distances[i] >= BEND_RUN) {
      out.push({ at: distances[i], to: distances[j - 1], curvature: curvature[worst] });
    }
    i = j;
  }

  return out;
}

export function measureCurvature(points: LanePoint[]): number[] {
  const out = new Array<number>(points.length).fill(0);
  if (points.length < 3) return out;

  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];

    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const bcx = c.x - b.x;
    const bcz = c.z - b.z;
    const acx = c.x - a.x;
    const acz = c.z - a.z;

    const ab = Math.sqrt(abx * abx + abz * abz);
    const bc = Math.sqrt(bcx * bcx + bcz * bcz);
    const ac = Math.sqrt(acx * acx + acz * acz);
    if (ab < SAME_POINT || bc < SAME_POINT || ac < SAME_POINT) continue;

    // Twice the triangle's area, from the cross product. Zero for three points
    // in a line, which is a straight and a curvature of nothing.
    const cross = abx * bcz - abz * bcx;
    // 1/R for the circle through the three, from R = abc / 4A with A = |cross| / 2.
    out[i] = (2 * Math.abs(cross)) / (ab * bc * ac);
  }

  out[0] = out[1];
  out[out.length - 1] = out[out.length - 2];
  return out;
}

/** Cumulative distances for a polyline, for building a `LanePath`. */
export function measurePath(points: LanePoint[]): number[] {
  const distances = new Array<number>(points.length);
  distances[0] = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    distances[i] = distances[i - 1] + vectorLength(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return distances;
}

// ---------------------------------------------------------------------------
// Naming a place on the network
// ---------------------------------------------------------------------------

/** A point on the network, as the vocabulary between the two sides has it. */
export interface LaneSpot {
  lane: string;
  /** Distance along that lane. */
  at: number;
  /** How far the queried point was from the centreline, m. */
  away: number;
}

/**
 * Which lane a point in the world is on, and how far along it.
 *
 * The translation in the direction nothing else needs: a simulation is given
 * "lane, range along it" and never asks where that is, but a person pointing at
 * a road has a position and needs it turned into a name. An editor placing a
 * cone, a physics body reporting where it came to rest, a player's client
 * deciding they have stopped in traffic long enough to tell everybody — all
 * three have coordinates and all three have to submit an event about a lane.
 *
 * Lives in the contract because it is exactly the contract's job: it reads the
 * centrelines, which is the part of the contract a simulation is not handed. The
 * caller is on the geometry side by definition — it had a position to begin with.
 *
 * Brute force over every segment of every lane. A network is a few thousand
 * segments and this runs on a click, not on a tick.
 */
export function nearestOn(
  network: { lanes: LaneNetworkLane[] },
  x: number,
  z: number,
): LaneSpot | null {
  let best: LaneSpot | null = null;
  for (const lane of network.lanes) {
    const spot = nearestOnPath(lane, x, z);
    if (spot && (!best || spot.away < best.away)) best = { ...spot, lane: lane.id };
  }
  return best;
}

/** The same, on one path. `lane` is left blank for the caller to fill in. */
export function nearestOnPath(path: LanePath, x: number, z: number): LaneSpot | null {
  const { points, distances } = path;
  if (points.length < 2) return null;

  let away = Infinity;
  let at = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const span = dx * dx + dz * dz;
    // A zero-length segment has no direction to project onto; its start is
    // already covered by the segment before it.
    if (span <= 0) continue;
    const t = clampUnit(((x - a.x) * dx + (z - a.z) * dz) / span);
    const ox = x - (a.x + dx * t);
    const oz = z - (a.z + dz * t);
    const off = vectorLength(ox, 0, oz);
    if (off >= away) continue;
    away = off;
    at = distances[i - 1] + (distances[i] - distances[i - 1]) * t;
  }
  return away === Infinity ? null : { lane: '', at, away };
}
