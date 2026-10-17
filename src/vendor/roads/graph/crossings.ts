import { Vector3 } from 'three';
import { add2, right2, scale2, type Vec2 } from '../core/xz';
import type { Arm, Junction } from './NetworkGraph';
import { junctionCrossfall, junctionHeightAt } from './grade';
import {
  stageTicksFor,
  stagesFor,
  greenTicksIn,
  ticksIn,
  TICK,
  MIN_WALK,
  CLEARANCE_PACE,
} from '../walknet/WalkNetwork';

/**
 * Where a pedestrian crossing sits on each arm of a junction.
 *
 * Split out of the mesh because two things need the answer and they must not
 * each have their own: the paint is drawn from it, and the walk network is
 * baked from it. A crossing painted a metre from where pedestrians step out is
 * the same class of bug as a signal head showing green while the traffic waits
 * — two derivations of one fact, drifting.
 *
 * Everything here comes off the arm's *gate*: the point where the swept road
 * actually stops, resolved against the curve rather than projected along a
 * straight. On a bend those two differ by enough to leave the crossing skewed
 * to the road it crosses.
 */

/**
 * How far back onto the approach a roundabout's crossing sits.
 *
 * Enough to clear the give-way band at the gate: the crossing is 2.6 m of bars
 * and the band another 0.5 m inside the gate, so anything less overlaps them.
 * The road's cross-fall is all but flattened out by here, so painting at the
 * junction's own height leaves under a centimetre of float at the kerb.
 */
export const ROUNDABOUT_CROSSING_SETBACK = 3.5;

export interface Crossing {
  /** Middle of the carriageway being crossed. */
  centre: Vec2;
  /** Unit vector along the crossing, from one kerb toward the other. */
  across: Vec2;
  /** Toward the junction: the direction traffic on this arm is travelling. */
  inward: Vec2;
  /** Distance from `centre` to each kerb along `across`. */
  toLeft: number;
  toRight: number;
  /** The surface's height at `centre`. */
  y: number;
  /**
   * How far the surface rises per metre along `across`, or absent where it is level — on the arm
   * of a tilted junction. See `crossingHeight`.
   */
  rise?: number;
}

/** The surface's height under a point of a crossing. */
export function crossingHeight(crossing: Crossing, p: Vec2): number {
  return crossing.rise ? crossing.y + crossing.rise * crossingOffset(crossing, p.x, p.z) : crossing.y;
}

/** The crossing on one arm, or null when the junction has none. */
export function crossingOn(junction: Junction, arm: Arm): Crossing {
  const setback = junction.style === 'roundabout' ? ROUNDABOUT_CROSSING_SETBACK : 0;
  const centre = add2(arm.gateCenter, scale2(arm.gateHeading, setback));
  const inward: Vec2 = { x: -arm.gateHeading.x, z: -arm.gateHeading.z };
  // Right of inward, so the crossing's lateral axis matches the arm's own
  // left and right and the two half-widths below are not swapped.
  const across = right2(inward);
  return {
    centre,
    across,
    inward,
    toLeft: arm.carLeft,
    toRight: arm.carRight,
    // On the junction's surface, which on a tilted junction is a plane. See `JunctionPlane`.
    y: junctionHeightAt(junction, centre),
    ...(junction.slope ? { rise: junctionCrossfall(junction, across) } : {}),
  };
}

/**
 * A crossing the user placed along a road, resolved against the geometry.
 *
 * The junction kind is derived — it exists because the junction does. This kind
 * is authored, so the identity comes from the document (`RoadCrossing.id`) and
 * survives every rebuild, which is what lets a signal keep its phase and a
 * driver keep claiming the same patch of ground while the road is being edited
 * around it.
 */
export interface PlacedCrossing {
  /** The authored crossing's own id: stable, and unique across the network. */
  id: string;
  splineId: string;
  /** The edge it landed on, whose footways it splits. */
  edgeId: string;
  /** Where along the spline it ended up, after being kept clear of the ends. */
  u: number;
  /** Whether the traffic gets a red for it. */
  signals: boolean;
  at: Crossing;
}

/**
 * A crossing straight across a road at a point on it.
 *
 * Set up to read exactly like an arm's: `inward` runs *against* the spline, so
 * `toLeft` and `toRight` mean the same left and right they do on an arm whose
 * outward heading points along the spline. Getting that backwards swaps the two
 * half-widths on an asymmetric road and skews the paint off the carriageway.
 */
export function crossingAlong(
  centre: Vec2,
  tangent: Vec2,
  y: number,
  carLeft: number,
  carRight: number,
): Crossing {
  const inward: Vec2 = { x: -tangent.x, z: -tangent.z };
  return { centre, across: right2(inward), inward, toLeft: carLeft, toRight: carRight, y };
}

/**
 * How far outside the painted band a point still counts as being on a crossing.
 *
 * A little either way along the road, because the bars are only 2.6 m deep and
 * a pointer lands where it lands; and a little past each kerb, because the
 * landings at the ends are part of the crossing as far as anybody aiming at one
 * is concerned.
 */
const PICK_ALONG = 3.8;
/** Half the depth of the box drawn round a selected one, m. */
const CROSSING_PICK_DEPTH = 1.9;
const PICK_ACROSS = 2;

/**
 * Which placed crossing a point on the ground is on, if any.
 *
 * Judged in each crossing's own frame — so far across, so far along — rather
 * than by distance to its middle. A crossing is a long thin thing, and a radius
 * wide enough to catch the ends of a twenty-metre one would also catch the road
 * twenty metres away.
 *
 * Answered against the crossings the graph *built*, which is what is painted on
 * the road, and not against the list the user authored. Those are not the same
 * place: one authored too near a junction is nudged along the road to where it
 * fits, by up to `CROSSING_CLEARANCE`.
 */
export function crossingUnder(
  crossings: readonly PlacedCrossing[],
  x: number,
  z: number,
): PlacedCrossing | null {
  let best: PlacedCrossing | null = null;
  let nearest = Infinity;

  for (const crossing of crossings) {
    const at = crossing.at;
    const dx = x - at.centre.x;
    const dz = z - at.centre.z;
    const along = Math.abs(dx * at.inward.x + dz * at.inward.z);
    if (along > PICK_ALONG || along >= nearest) continue;

    const across = dx * at.across.x + dz * at.across.z;
    if (across > at.toLeft + PICK_ACROSS || across < -at.toRight - PICK_ACROSS) continue;

    nearest = along;
    best = crossing;
  }
  return best;
}

/**
 * The ground a placed crossing covers, as a closed ring, for the editor to
 * outline when it is selected.
 *
 * Here rather than in the editor because it is the crossing's own geometry, and
 * the same `Crossing` frame the paint and the walk link are built from — an
 * outline derived separately would be an outline that could disagree with what
 * it is round.
 */
export function crossingRing(crossing: PlacedCrossing): Vector3[] {
  const at = crossing.at;
  const half = CROSSING_PICK_DEPTH;
  const corner = (along: number, across: number): Vector3 =>
    new Vector3(
      at.centre.x + at.inward.x * along + at.across.x * across,
      at.y,
      at.centre.z + at.inward.z * along + at.across.z * across,
    );

  const left = at.toLeft + 0.6;
  const right = -(at.toRight + 0.6);
  return [corner(-half, right), corner(-half, left), corner(half, left), corner(half, right)];
}

/**
 * How much road a placed crossing needs either side of it, m.
 *
 * Two things set it. The paint is 2.6 m of bars and a stop line a metre before
 * them, so under about 4 m the crossing overlaps whatever is at the end of the
 * edge. And the walk bake splits the footway at the crossing and throws away
 * pieces shorter than 2 m, so a crossing any nearer than that to a junction
 * leaves a stub of pavement that vanishes and takes the link with it.
 */
export const CROSSING_CLEARANCE = 8;

/**
 * Groups in a placed crossing's own little cycle: the traffic, then the walk.
 *
 * Two, because that is the smallest cycle the clock can express — one group is
 * a permanent green and never stops anybody. It also means a signalised
 * crossing away from a junction holds the road for half its cycle, which is
 * more than a real demand-actuated pelican would: those stay green until
 * somebody presses the button. Making this one behave that way would mean the
 * signal was no longer a pure function of the time, and it is that property
 * that lets the two contracts each keep their own copy of the clock and be
 * checked against each other. A fixed cycle is the price of the seam.
 */
export const PLACED_GROUPS = 2;

/** Which group the traffic on the road belongs to; the walk runs in the other. */
export const PLACED_TRAFFIC_GROUP = 0;

/**
 * How long each stage of a placed crossing's cycle runs for, s.
 *
 * The sibling of `crossingStage`, and shared for the same reason: the walk bake
 * sizes the clearance against it and the lane bake runs the traffic's red on it,
 * and the two disagreeing would let a car go while somebody was still walking.
 */
export function placedStageTicks(crossing: PlacedCrossing): number {
  return stageTicksFor(crossingWidth(crossing.at), PLACED_GROUPS);
}

/**
 * The fewest arms that make a node a junction rather than a road continuing.
 *
 * The junction builder has said this since it was written — "two arms in line
 * is a road continuing, not a junction" — and everything else had to be told
 * separately. The two bakes were not, so an end-to-end join between two roads
 * emitted a crossing on each arm that nothing painted: pedestrians stepped into
 * an unmarked carriageway and drivers braked for bars that were not there.
 */
export const JUNCTION_ARMS = 3;

/**
 * Whether an arm of a node is crossed on foot at all.
 *
 * Two facts in one answer, and both bakes need both: the node has to be a
 * junction, and the arm's own switch has to be on. Here rather than in either
 * bake for the usual reason — the paint, the walk and the traffic all have to
 * agree about which arms have crossings, and three derivations of that would be
 * three chances to disagree.
 */
export function armCrossed(junction: Junction, arm: Arm): boolean {
  return junction.arms.length >= JUNCTION_ARMS && arm.crossing;
}

/**
 * The name both simulations know this crossing by.
 *
 * The one string a traffic system and a pedestrian system have to agree on
 * without either being able to see the other's contract. Both bakes read it
 * from here and from the same arm order, which is the same trick the signal
 * groups use: agreement through the road system, not at runtime.
 */
export function crossingSpace(junction: Junction, armIndex: number): string {
  return `${junction.id}:x${armIndex}`;
}

/**
 * Whether an offset across a crossing is on the carriageway at all.
 *
 * The crossing keeps one name. Dividing it and letting a driver claim only the
 * piece they drive over is the obvious way to stop them waiting for somebody
 * who has already passed, and it does not work: each name claimed whole is what
 * guarantees a car and a walker are never on one at the same time, and once
 * they can share a crossing how near they pass comes down to how accurately a
 * turning car's swept body maps onto the pieces. Measured over five runs, two
 * metre pieces put cars within 0.7 m of somebody and halves within 0.5 m —
 * through them, where the undivided crossing never came closer than 2.2 m.
 *
 * What is safe to leave out is the pavement. A walker on the landing at either
 * end is not on the road, and nobody should be waiting for them.
 */
export function onCarriageway(crossing: Crossing, across: number): boolean {
  return across >= -crossing.toRight && across <= crossing.toLeft;
}

/** How far a point lies across a crossing, in metres from its middle. */
export function crossingOffset(crossing: Crossing, x: number, z: number): number {
  return (x - crossing.centre.x) * crossing.across.x + (z - crossing.centre.z) * crossing.across.z;
}

/** A point on the crossing, from -1 at the arm's right kerb to +1 at its left. */
export function crossingPoint(crossing: Crossing, t: number): Vec2 {
  const reach = t < 0 ? crossing.toRight : crossing.toLeft;
  return add2(crossing.centre, scale2(crossing.across, t * reach));
}

/**
 * How wide a median has to be before somebody may stand in it, m.
 *
 * Two metres, which is a person plus the room not to be brushed by a wing
 * mirror on either side. Below it the painted strip is a road marking and
 * standing on it is standing in the road; at or above it the strip is an
 * island, and a crossing can be walked in two goes with a wait in the middle.
 */
export const REFUGE_WIDTH = 2;

/**
 * Whether this arm's crossing is walked in two halves, waiting in the median.
 *
 * The thing that sets a signalised junction's cycle length is not its traffic;
 * it is the widest crossing on it, because a crossing is walked while the
 * traffic it crosses is stopped, so every *other* stage has to be long enough
 * for the whole walk. On the city map that is a 24.7 m carriageway at 1.2 m/s —
 * 24 s — which forces a 48 s cycle on three junctions and with it a 24 s red
 * for the busiest road on the map. No split of the green can help: the number
 * is a floor under somebody else's stage, not a share of this one.
 *
 * A refuge is the way out, and it is what every real crossing of a divided road
 * does. Halving the distance that has to be covered in one go halves the floor,
 * and the cycle falls with it — measured on the city map, from 48 s to 27 s,
 * which is almost exactly where the same measurement says the traffic is
 * happiest: shorter cycles than that start losing capacity to the amber and
 * all-red at every change.
 *
 * Only at a signal, because the whole mechanism is about what a red has to be
 * long enough for, and an unsignalised crossing has no red to sit in. Only with
 * a median wide enough to stand in, because the alternative is telling somebody
 * to wait on a painted line.
 */
export function crossingStaged(junction: Junction, arm: Arm): boolean {
  return (
    junction.control === 'signals' && armCrossed(junction, arm) && arm.median >= REFUGE_WIDTH
  );
}

/**
 * The longest stretch of road this arm's crossing must be cleared in one go, m.
 *
 * The whole carriageway, or the wider of its two halves once a refuge splits
 * it. The wider of the two rather than half the total, because a crossing is
 * only as good as its worse half and a divided road need not be symmetric.
 */
export function crossingReach(junction: Junction, arm: Arm): number {
  const at = crossingOn(junction, arm);
  if (!crossingStaged(junction, arm)) return crossingWidth(at);
  const refuge = arm.median / 2;
  return Math.max(at.toLeft - refuge, at.toRight - refuge, 0);
}

/** Carriageway crossed on this arm, kerb to kerb, m. */
export const crossingWidth = (crossing: Crossing): number => crossing.toLeft + crossing.toRight;

/**
 * How long each stage of this junction's cycle runs for, s.
 *
 * The third fact both bakes have to agree on, alongside `crossingSpace` and the
 * signal groups, and settled the same way: derived here, once, from the graph,
 * and injected into each bake rather than worked out twice. A traffic system
 * running an 11.6-second stage while the pedestrian system times its clearances
 * against a 20-second one is the whole failure mode this arrangement exists to
 * rule out, and it would not show up as anything but people being run over.
 *
 * The number comes from the widest arm that actually has a crossing, because
 * the cycle has to suit the worst crossing at the junction rather than the
 * average one — and an arm nobody walks over is not a crossing to be sized for.
 * Unsignalised junctions get the minimum and never look at it.
 */
/**
 * The shortest each group's stage may be, ticks, before somebody else's crossing
 * stops working.
 *
 * A crossing is walked while the traffic it crosses is stopped, which is every
 * stage of the cycle but its own. So the time the crossings on *one* arm need is
 * a demand on all the *other* stages — shorten those and the walk over that arm
 * runs out. A group's floor is therefore the longest any other group's crossings
 * need, and it is what stops a split being paid for out of somebody's crossing.
 *
 * Sized against the widest crossing in each group, for the same reason
 * `crossingStageTicks` is: the cycle has to suit the worst crossing rather than
 * the average one. A junction nobody walks across has no floor beyond the
 * minimum stage.
 */
export function crossingFloors(
  junction: Junction,
  phases: readonly number[],
  groups: number,
): number[] {
  const needs = new Array<number>(Math.max(groups, 0)).fill(0);
  junction.arms.forEach((arm, i) => {
    const group = phases[i] ?? -1;
    if (group < 0 || group >= needs.length) return;
    if (!armCrossed(junction, arm)) return;
    // What one stage has to cover, which a refuge halves. See `crossingReach`.
    const reach = crossingReach(junction, arm);
    needs[group] = Math.max(needs[group], ticksIn(MIN_WALK + reach / CLEARANCE_PACE));
  });
  // What each group owes: the worst demand from every group but itself.
  return needs.map((_, g) => needs.reduce((a, need, i) => (i === g ? a : Math.max(a, need)), 0));
}

/**
 * How long each of this junction's stages runs for, ticks — the fourth fact
 * both bakes have to agree on, and settled exactly like the other three.
 *
 * The even stage the geometry asks for, divided by whatever split the author
 * set, and held off the ceiling each group's own crossings impose. A junction
 * nobody has split gets every entry the same, which is the number
 * `crossingStageTicks` used to be on its own.
 */
export function crossingStages(
  junction: Junction,
  phases: readonly number[],
  groups: number,
): number[] {
  return stagesFor(
    groups,
    crossingStageTicks(junction, groups),
    junction.greenSplit ?? undefined,
    crossingFloors(junction, phases, groups),
  );
}

export function crossingCaps(
  junction: Junction,
  phases: readonly number[],
  groups: number,
  cycleTicks: number,
): number[] {
  const widest = new Array<number>(Math.max(groups, 0)).fill(0);
  junction.arms.forEach((arm, i) => {
    const group = phases[i] ?? -1;
    if (group < 0 || group >= widest.length) return;
    if (!armCrossed(junction, arm)) return;
    widest[group] = Math.max(widest[group], crossingReach(junction, arm));
  });
  return widest.map((width) =>
    width > 0 ? cycleTicks - ticksIn(MIN_WALK + width / CLEARANCE_PACE) : cycleTicks,
  );
}

export function crossingStageTicks(junction: Junction, groups: number): number {
  let widest = 0;
  for (const arm of junction.arms) {
    if (!armCrossed(junction, arm)) continue;
    // What one stage must cover, not the whole carriageway: a refuge means the
    // two halves are walked in different stages. See `crossingReach`.
    widest = Math.max(widest, crossingReach(junction, arm));
  }
  return stageTicksFor(widest, groups);
}

/**
 * How many seconds of green each of this junction's directions actually gets.
 *
 * For the editor, which needs to show what a split bought rather than what it
 * asked for — the floors in `stagesFor` mean the two are not always the same.
 * Here rather than in the panel because the panel is upstream of the contracts
 * and has no business reading a clock out of them; this file already owns how a
 * junction is timed and tells both bakes the answer.
 */
export function crossingGreenSeconds(
  junction: Junction,
  phases: readonly number[],
  groups: number,
): number[] {
  return crossingStages(junction, phases, groups).map((stage) =>
    +(greenTicksIn(stage) * TICK).toFixed(1),
  );
}
