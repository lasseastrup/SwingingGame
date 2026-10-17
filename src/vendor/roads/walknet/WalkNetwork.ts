/**
 * The walk network: what a road system hands to anything that walks on it.
 *
 * ## Why this file has no imports
 *
 * The same reason `LaneNetwork.ts` has none, and the reason there are two files
 * rather than one. Three packages are meant to come out of this repository — a
 * road system, a traffic system, and a pedestrian system — and the way that
 * stays possible is that each consumer depends on a contract and on nothing
 * else. Not on the road system, and *not on each other*: a pedestrian package
 * that imported the traffic package would be one package wearing two names.
 *
 * `tests/packaging.test.ts` enforces it.
 *
 * ## Why it is not just the lane network again
 *
 * Because walking is not driving, and modelling it as driving is how you end up
 * with pedestrians that queue politely in single file and cannot turn round.
 * Three differences shape everything here:
 *
 * - **A footway is two-way.** A lane has a direction and a vehicle enters at
 *   one end; a path here is walked in either direction, so a link joins an
 *   *end* of one path to an end of another and a walker carries a sign.
 * - **A footway has width that is used.** People walk two abreast, overtake,
 *   and stand still. There is a `width` and consumers are expected to spread
 *   across it rather than file along the centreline.
 * - **The interesting links are crossings, not turns.** A vehicle's hard
 *   problem is the junction interior; a pedestrian's is the twelve metres of
 *   carriageway between one kerb and the other.
 *
 * ## The signal clock, and why it is written twice
 *
 * `signalAspect` below is a copy of the one in `LaneNetwork.ts`, deliberately.
 * The two packages have to agree on the cycle — a crossing that says walk while
 * the traffic beside it still says go is the worst bug either could have — and
 * there are only two ways to get agreement: share a module, or duplicate and
 * check. Sharing means a third package that both depend on, for twenty lines of
 * arithmetic, and it is exactly the dependency this file exists to avoid. So it
 * is duplicated, and `tests/packaging.test.ts` asserts the two are numerically
 * identical across a whole cycle. Drift becomes a failing test rather than a
 * pedestrian walking into traffic.
 */

export interface WalkPoint {
  x: number;
  y: number;
  z: number;
}

/** A stretch of footway, walked in either direction. */
export interface WalkNetworkPath {
  id: string;
  /** How long it is, in metres. Carried rather than measured — see `walkLength`. */
  length: number;
  /** Centreline in world space. Direction of the array is arbitrary. */
  points: WalkPoint[];
  /** Cumulative distance to each point. The last entry is the path's length. */
  distances: number[];
  /** How much room there is to spread across, in metres. */
  width: number;
  /** Links leaving the `distance = 0` end. */
  exitsAtStart: string[];
  /** Links leaving the far end. */
  exitsAtEnd: string[];
}

/** What a walker is doing on a link. */
export type WalkLinkKind =
  /** Round a junction corner, or along a kerb between two stretches of footway. */
  | 'corner'
  /** Across a carriageway. */
  | 'crossing';

/**
 * A path from one end of a footway to an end of another.
 *
 * `points` always run from the `from` end to the `to` end, so a walker taking a
 * link reads them forwards regardless of which way round either footway is.
 */
export interface WalkNetworkLink {
  id: string;
  from: string;
  /** Which end of `from` this leaves: 0 is the start, 1 is the far end. */
  fromEnd: 0 | 1;
  to: string;
  toEnd: 0 | 1;
  /** How long it is, in metres. Carried rather than measured — see `walkLength`. */
  length: number;
  points: WalkPoint[];
  distances: number[];
  kind: WalkLinkKind;
  /** The node governing it, or null when nothing does. */
  nodeId: string | null;
  /**
   * The signal group of the traffic being crossed; -1 when unsignalised.
   *
   * What the walker is stepping out in front of, and so the thing the whole
   * arrangement has to stay safe against. It is not itself an instruction — the
   * instruction is `walkSignal`, which reads this along with the two intervals
   * below — but the invariant is stated in terms of it: a crossing's walk and
   * clearance both fall inside the red on `group`, and never overlap its green.
   */
  group: number;
  /**
   * Seconds of steady walk from the moment that traffic goes red: when you may
   * set off. Zero when there is no signal to obey.
   *
   * A crossing has its own light, as it does in the street. It is still driven
   * off the same controller — a pedestrian signal is part of the junction, not
   * a second clock — but the *intervals* are the junction's answer, worked out
   * once from the width, rather than each walker deciding at the kerb whether
   * the red will last long enough for them. That is the difference that
   * matters: the walker's version depends on how fast they personally walk, so
   * a slow one on a wide road finds there is never enough time and stands there
   * for ever. A clearance interval is how a junction solves that. A pedestrian
   * cannot solve it at all.
   */
  walk: number;
  /**
   * Seconds after that when you must finish but must not start.
   *
   * The flashing interval, and the reason a crossing works at all: it is sized
   * to the width, so anybody who set off during `walk` has time to get across
   * however slowly they walk. It is what a real junction uses instead of hoping.
   */
  clear: number;
  /** Whether a walker has to look before stepping out at all. */
  giveWay: boolean;
  /**
   * The name this crossing is known by, or null when it is not one.
   *
   * The other half of the pair in `LaneNetworkLink.crossings`. Neither contract
   * can describe the other's world, so they share a string and the road system
   * guarantees it means the same piece of ground in both.
   */
  space: string | null;
  /**
   * The stretch of this crossing that is actually road, as distances along it.
   *
   * A crossing link is anchored on the two footway centrelines, so a couple of
   * metres at each end are pavement. Somebody walking those is not on the road
   * and is holding nobody up — which is the whole of the difference between a
   * driver who moves off as the last walker steps up onto the kerb and one who
   * waits for them to finish strolling to the middle of the footway.
   *
   * `from` equals `to` when there is no carriageway to speak of.
   */
  onRoad: { from: number; to: number };
}

export interface WalkNetworkNode {
  id: string;
  control: 'signals' | 'stop' | 'yield' | 'none' | 'priority';
  /** How many signal groups the cycle steps through. */
  groups: number;
  /**
   * How long each of those groups holds the junction, s.
   *
   * The junction's answer to how wide its widest crossing is: long enough that
   * the red on any one group covers a steady walk plus the clearance that
   * crossing needs. Sized here rather than assumed, because a fixed cycle is
   * exactly what leaves a `clear` truncated and a walker halfway over as the
   * traffic is let go.
   */
  /** How long each group's stage runs, in whole ticks — one entry per group. */
  stages: number[];
}

export interface WalkNetwork {
  paths: WalkNetworkPath[];
  links: WalkNetworkLink[];
  nodes: WalkNetworkNode[];
}

// ---------------------------------------------------------------------------
// Signal timing — see the note at the top of this file
// ---------------------------------------------------------------------------

/** The shortest green worth showing, s. */
export const SIGNAL_GREEN = 8;
export const SIGNAL_AMBER = 2.2;
export const SIGNAL_ALL_RED = 1.4;
/** The shortest stage, then: a minimum green and the two intervals after it. */
export const SIGNAL_STAGE = SIGNAL_GREEN + SIGNAL_AMBER + SIGNAL_ALL_RED;

/**
 * One simulation tick, in seconds, and the phase lengths in whole ticks.
 *
 * The traffic contract carries the same three constants and derives them the
 * same way, on purpose — see the note there for why the phase is decided on
 * integers, and `tests/packaging.test.ts` for the check that the two copies
 * agree instant by instant across a whole cycle. Two clocks that could drift
 * apart is a walker crossing on a green the drivers never saw.
 */
export const TICK = 0.05;

/** Seconds as a whole number of ticks, never rounding a duration away. */
export const ticksIn = (seconds: number): number => Math.max(1, Math.round(seconds / TICK));

export const SIGNAL_AMBER_TICKS = ticksIn(SIGNAL_AMBER);
export const SIGNAL_ALL_RED_TICKS = ticksIn(SIGNAL_ALL_RED);
export const SIGNAL_STAGE_TICKS = ticksIn(SIGNAL_STAGE);

/**
 * The green inside a stage of a given length, in ticks.
 *
 * A longer stage is a longer green, not a longer wait on an empty junction:
 * amber and all-red are fixed by how long it takes to stop and to clear, and
 * neither has anything to do with how long the stage runs for.
 */
export const greenTicksIn = (stageTicks: number): number =>
  Math.max(stageTicks - SIGNAL_AMBER_TICKS - SIGNAL_ALL_RED_TICKS, 0);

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

export type SignalAspect = 'red' | 'amber' | 'green';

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

/** Pace a clearance interval is sized for, m/s. Slow on purpose. */
export const CLEARANCE_PACE = 1.2;
/** Shortest steady-walk interval worth showing, s. */
export const MIN_WALK = 3;

export type WalkSignal =
  /** Set off. */
  | 'walk'
  /** Finish if you have started; do not start. */
  | 'clearing'
  /** Stay on the kerb. */
  | 'stop';

/**
 * How many ticks the traffic on `group` is held at a red, per cycle.
 *
 * The whole cycle less that group's own green and amber, which is why an
 * unequal split is felt here first: give a direction more green and the people
 * crossing *that* direction's road get less red to do it in. `crossingCaps` is
 * where that is stopped from going too far.
 */
export function redTicksFor(group: number, stages: readonly number[]): number {
  const mine = stages[group] ?? 0;
  return Math.max(cycleTicksIn(stages) - greenTicksIn(mine) - SIGNAL_AMBER_TICKS, 0);
}

/**
 * How much of a red a crossing may actually use.
 *
 * Everything but the all-red at the end of it. The crossing could have that
 * second and a half too — the traffic is still stopped — but then the clearance
 * would run to the exact instant the green appears, and a margin that is zero
 * is not a margin. The all-red exists to separate one group's movement from the
 * next; a pedestrian finishing inside it is the same encroachment as a car
 * doing so, and is what the interval is there to absorb.
 */
export function windowTicksFor(group: number, stages: readonly number[]): number {
  return Math.max(redTicksFor(group, stages) - SIGNAL_ALL_RED_TICKS, 0);
}

/**
 * How long a stage has to run for a crossing this wide to be crossable.
 *
 * The other half of `timeCrossing`, and the half that makes it honest. Given a
 * fixed stage, a wide crossing simply cannot be cleared inside one red, and
 * `timeCrossing` can do nothing but truncate the clearance and hand somebody a
 * green man they have not got time to obey. The way out is the one a real
 * controller takes: the cycle is an output of the junction's geometry, not an
 * input to it. A twenty-metre crossing needs a longer cycle, so it gets one.
 *
 * Read off `windowFor`, which for `groups` stages comes to `stage * (groups -
 * 1)`. A single-group junction never stops its traffic at all, so no crossing
 * there can be signalised and there is nothing to size — the bake gives those
 * crossings no group and they are walked by looking.
 */
export function stageTicksFor(width: number, groups: number): number {
  if (groups <= 1) return SIGNAL_STAGE_TICKS;
  // Sized in seconds, because pace and clearance are, then rounded once. After
  // this the cycle is whole ticks and every comparison in it is exact.
  return Math.max(SIGNAL_STAGE_TICKS, ticksIn((MIN_WALK + width / CLEARANCE_PACE) / (groups - 1)));
}

/**
 * What a crossing's own signal is showing.
 *
 * The window is the whole time the traffic being crossed is stopped, not one
 * stage of the cycle. That distinction is the difference between a crossing
 * that works and one that does not: pinned to a single stage, a wide crossing
 * has to fit its clearance inside eleven seconds and is left with three to walk
 * in. Allowed to run the length of the red, it has the clearance it needs and
 * the walk fills whatever is left over — which is how a real controller phases
 * it, and why a pedestrian light can still be flashing as the cross traffic
 * moves off behind you.
 */
export function walkSignal(
  tick: number,
  group: number,
  stages: readonly number[],
  walkTicks: number,
  clearTicks: number,
): WalkSignal {
  // Nothing to obey. A walker at an unsignalised crossing looks and goes, which
  // is a judgement rather than a light, and is the caller's problem.
  if (stages.length <= 0 || group < 0 || group >= stages.length) return 'walk';

  const cycle = cycleTicksIn(stages);
  const t = ((tick % cycle) + cycle) % cycle;
  // From the moment that traffic's amber ends, which is when its red begins.
  const from = stageOffset(stages, group) + greenTicksIn(stages[group]) + SIGNAL_AMBER_TICKS;
  let into = t - from;
  if (into < 0) into += cycle;

  if (into < walkTicks) return 'walk';
  if (into < walkTicks + clearTicks) return 'clearing';
  return 'stop';
}

/**
 * How a crossing of this width is timed.
 *
 * The clearance comes first and the walk gets what is left, which is the right
 * way round: the clearance is a safety requirement set by how far there is to
 * go, and the walk is whatever the cycle can spare after it.
 *
 * The `Math.min` is the last line of defence rather than the design. Handed a
 * stage from `stageFor` there is always room for the clearance in full, and the
 * cap does nothing; it bites only if a caller picks its own stage and picks one
 * too short, and then it fails towards a short walk rather than a clearance
 * that lies about how long somebody has.
 */
export function timeCrossing(
  width: number,
  group: number,
  stages: readonly number[],
): { walk: number; clear: number } {
  const window = windowTicksFor(group, stages);
  const needed = ticksIn(width / CLEARANCE_PACE);
  const clear = Math.min(needed, Math.max(window - ticksIn(MIN_WALK), 0));
  return { walk: Math.max(window - clear, 0), clear };
}

// ---------------------------------------------------------------------------
// Reading a path
// ---------------------------------------------------------------------------

export interface WalkSample {
  position: WalkPoint;
  /** Unit heading along the path, in the direction of increasing distance. */
  heading: WalkPoint;
}

/** Anything with a measured centreline: a path or a link. */
export interface WalkPath extends WalkRun {
  points: WalkPoint[];
  distances: number[];
}

/**
 * How long a path is.
 *
 * The baked number, not the last cumulative distance: a walker asks for this far
 * more often than it asks where the footway actually goes, and a length that has
 * to be read off a shape makes every one of those a geometry read.
 */
export const walkLength = (path: WalkRun): number => path.length;

/** Anything a length can be read off: a footway or a link, without its shape. */
export interface WalkRun {
  length: number;
}

/**
 * Position and heading at a distance along a path.
 *
 * Walks from a hint rather than binary-searching, for the same reason the lane
 * network does: a pedestrian covers a metre or two a second and the answer is
 * nearly always in the segment it was in last time.
 *
 * The heading is blended between the tangents at the two ends of the segment
 * rather than being the segment's own direction — again as the lane network
 * does, and for the same reason. A direction that is constant along a segment
 * and steps at every vertex makes anything facing along it hold still and then
 * snap: measured on the demo, ninety-eight walking steps in a hundred with no
 * turn at all, and the turning done in flicks in between.
 */
export function sampleWalk(
  path: WalkPath,
  distance: number,
  hint = 0,
): WalkSample & { index: number } {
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
function segmentDirection(points: WalkPoint[], i: number): WalkPoint {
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
 * The ends of the path keep their one segment's direction, so a walker
 * stepping from a footway onto the crossing that leaves it finds the two agree.
 */
function vertexTangent(points: WalkPoint[], k: number): WalkPoint {
  const before = k > 0 ? segmentDirection(points, k - 1) : null;
  const after = k < points.length - 1 ? segmentDirection(points, k) : null;
  if (!before) return after!;
  if (!after) return before;

  const x = before.x + after.x;
  const y = before.y + after.y;
  const z = before.z + after.z;
  const length = vectorLength(x, y, z);
  // A path that doubles straight back on itself has no tangent at the fold.
  return length > 1e-9 ? { x: x / length, y: y / length, z: z / length } : after;
}

/** Heading a fraction `t` along the segment leaving point `i`. */
function headingAlong(points: WalkPoint[], i: number, t: number): WalkPoint {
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

/** Cumulative distances for a polyline, for building a `WalkPath`. */
/**
 * A path from a polyline: its length and its cumulative distances, measured once.
 *
 * The one place either number is worked out, so a length can never disagree with
 * the distances it came from.
 */
export function makeWalk(points: WalkPoint[]): WalkPath {
  const distances = measureWalk(points);
  return { length: distances[distances.length - 1] ?? 0, points, distances };
}

export function measureWalk(points: WalkPoint[]): number[] {
  const distances = new Array<number>(points.length);
  distances[0] = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    distances[i] = distances[i - 1] + vectorLength(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return distances;
}
