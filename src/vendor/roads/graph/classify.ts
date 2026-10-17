import { anglePositive, wrapAngle } from '../core/xz';

/**
 * How a junction should be drawn.
 *
 * Note that `tee` and `wye` are **not** different topologies — both are
 * three-arm nodes. They differ only in how the arms are spread, which changes
 * the corner radii and whether a splitter island makes sense. Treating them as
 * separate node types would duplicate the entire junction builder for no gain,
 * so the distinction lives here, as a style hint, and the geometry code reads
 * it as a parameter.
 */
export type JunctionStyle = 'end' | 'link' | 'tee' | 'wye' | 'cross' | 'multi' | 'roundabout';

/**
 * What controls traffic at a node. `auto` defers to the rules below.
 *
 * `priority` is the only one that is not the same for everybody at the node,
 * and that is the whole point of it: the major road is *uncontrolled* — no
 * stop line, no give-way line, nothing posted, drivers who never slow — and
 * the minor arm alone waits for a gap in it. A petrol station on a trunk road,
 * a farm track, a supermarket access. Which arms are the major road is
 * `majorArms`.
 *
 * `none` is not the same thing and is not a substitute. It means nothing is
 * posted for *anybody*, so every driver crossing the node still looks first —
 * see `yieldFor` — which is right for two quiet streets and wrong for a
 * highway, where the through traffic should not be looking at all.
 *
 * Never chosen by `decideControl`. A junction is a priority junction because
 * somebody says it is: the road that gets to ignore the other one is a
 * decision about the place, and lane counts do not carry it — a two-lane
 * distributor with a supermarket on it and a two-lane street meeting another
 * are the same node to any rule written here.
 */
export type TrafficControl = 'auto' | 'signals' | 'stop' | 'yield' | 'none' | 'priority';

/** What a driver does to get from one arm to another. */
export type TurnKind = 'left' | 'through' | 'right' | 'uturn';

/** Turns gentler than this are a road continuing, not a turn. */
const THROUGH_LIMIT = (30 * Math.PI) / 180;
/** Turns sharper than this have doubled back. */
const UTURN_LIMIT = (150 * Math.PI) / 180;

/**
 * Classify a signed turn, negative to the driver's left.
 *
 * Lives here rather than with the lane graph because the graph needs it too:
 * whether an approach is offered enough lanes for its turns decides whether it
 * flares into a pocket, and that has to be settled before the lanes exist.
 */
export function classifyTurn(turn: number): TurnKind {
  const magnitude = Math.abs(turn);
  if (magnitude < THROUGH_LIMIT) return 'through';
  if (magnitude >= UTURN_LIMIT) return 'uturn';
  return turn < 0 ? 'left' : 'right';
}

/**
 * A group of destinations one lane can be marked for, and its pull on traffic.
 *
 * Consecutive destinations of the same kind, because lanes are dedicated to
 * *kinds* of turn rather than to individual arms: a five-way with two left-ish
 * exits wants one left-turn lane serving both, not two.
 */
export interface TurnRun {
  kind: TurnKind;
  /** Destination indices this run's every lane serves, ascending. */
  destinations: number[];
  /**
   * Destinations folded in from the run on the centreline side of this one,
   * carried only by this run's innermost lane. See `turnRuns`.
   */
  before: number[];
  /** The same from the kerb side, carried only by the outermost lane. */
  after: number[];
  /** Summed weight of every road the run leads to, folded ones included. */
  weight: number;
}

/**
 * Every destination one lane of a run serves, ascending.
 *
 * `inner` and `outer` say whether this is the run's first and last lane, which
 * is what decides whether the folded turns ride along: a minor right filtered
 * into a through run belongs to the kerb-side lane of it and nowhere else.
 * A run given a single lane is both, and carries everything.
 */
export function runDestinations(run: TurnRun, inner: boolean, outer: boolean): number[] {
  const out = [...(inner ? run.before : []), ...run.destinations, ...(outer ? run.after : [])];
  return out.sort((a, b) => a - b);
}

/**
 * How much of the busiest way out of a node a run has to carry to be worth a
 * lane of its own.
 *
 * A half, which is the point at which "some of the traffic goes that way" turns
 * into "that is where the road goes". Below it the run is folded into the
 * neighbouring one and shares the lane of it nearest to where it sits, which is
 * how a minor turn is really marked — an arterial does not paint a mandatory
 * turn lane for a service road, it lets the kerb lane do both.
 *
 * Measured against the largest run rather than against the total, and that is
 * the property that matters: with every road weighted alike, every run equals
 * the largest and nothing is ever folded, so a network that says nothing about
 * weights is assigned exactly as it was before weights existed. Against the
 * total the threshold would depend on how many ways out there are, and three
 * equal roads would start folding into each other.
 */
const DEDICATION_SHARE = 0.5;

/**
 * Group destinations into the runs an approach's lanes are marked for.
 *
 * Destinations arrive sorted from the centreline side outward, so consecutive
 * ones of the same kind are what a lane can be dedicated to. A run that does not
 * carry enough of the traffic to justify a lane is then *folded* into the
 * nearest run that does — kept as a separate list rather than merged into it,
 * because a folded turn is still made from one side of its host: filtering a
 * minor right into the through run must leave it available from the kerb lane
 * and not from the lane against the median, which no driver could make it from.
 *
 * Shared with `planPocket`, which has to reach the same answer about how many
 * lanes an approach needs *before* the lanes exist — otherwise a junction flares
 * tarmac for a movement the assignment then refuses to dedicate, or refuses to
 * flare for one it does.
 */
export function turnRuns(kinds: TurnKind[], weights: number[]): TurnRun[] {
  const runs: TurnRun[] = [];
  for (let i = 0; i < kinds.length; i++) {
    const last = runs[runs.length - 1];
    const weight = Math.max(0, weights[i] ?? 1);
    if (last && last.kind === kinds[i]) {
      last.destinations.push(i);
      last.weight += weight;
    } else {
      runs.push({ kind: kinds[i], destinations: [i], before: [], after: [], weight });
    }
  }

  const busiest = runs.reduce((max, run) => Math.max(max, run.weight), 0);
  const bar = busiest * DEDICATION_SHARE;
  const kept = runs.filter((run) => run.weight >= bar);
  // The largest run is never below half of itself, so something always survives,
  // and with equal weights every run clears the bar and this returns them whole.
  if (kept.length === runs.length) return runs;

  // Folded into the nearest run that did earn a lane — nearest in the sorted
  // order, which is the road either side of it, so a minor turn ends up sharing
  // with the traffic it would have to filter out of anyway. Ties go to the
  // heavier of the two, and then to the one nearer the centreline, so nothing
  // here depends on which way a sort happened to break even.
  for (let i = 0; i < runs.length; i++) {
    if (kept.includes(runs[i])) continue;
    let host = kept[0];
    let hostAt = runs.indexOf(host);
    for (const run of kept) {
      const at = runs.indexOf(run);
      const mine = Math.abs(at - i);
      const theirs = Math.abs(hostAt - i);
      if (mine < theirs || (mine === theirs && run.weight > host.weight)) {
        host = run;
        hostAt = at;
      }
    }
    const side = i < hostAt ? host.before : host.after;
    side.push(...runs[i].destinations);
    side.sort((a, b) => a - b);
    host.weight += runs[i].weight;
  }
  return kept;
}

/**
 * How many lanes a through movement keeps against a near-side turn.
 *
 * Two, and the reason is that one is a road narrowing. A carriageway that drops
 * to a single through lane at every side street is not a two-lane carriageway,
 * and that is what dedicating a lane to each run does as soon as there are as
 * many runs as there are lanes: with a divided road's far-side turns taken away
 * by the median, a two-lane approach faces exactly two runs, one lane goes to
 * each, and the kerb lane is marked turn-only. Reported from a four-lane road
 * crossed by an ordinary street with the median blocking the turns across it —
 * traffic in the outer lane had nowhere to go but down the side road.
 *
 * A floor and nothing more. Above it the dedication rule is left alone, so a
 * three-lane approach still marks a turn lane and the four-lane, three-run case
 * is still one left, two through and one right.
 */
const THROUGH_LANES_KEPT = 2;

export function keepThrough(running: number, onward: number): number {
  return Math.min(running, onward, THROUGH_LANES_KEPT);
}

/**
 * Share the kerb lane between the through movement and the turn off it.
 *
 * Applied after the runs are known and against the lanes that actually exist,
 * which is why it is not part of `turnRuns`: the flare is decided first, and a
 * turn the approach has been widened for already has a lane of its own that
 * this must not undo.
 *
 * **Only the near-side turn, and only where there is no flare.** Both halves
 * are load-bearing, and each was measured:
 *
 * - A turn *across* the oncoming carriageway holding the lane against the
 *   centreline is a left-turn lane, which is how such a junction is really
 *   marked and is doing real work — it is what keeps a driver waiting for a gap
 *   out of the through traffic. Folding those away as well emptied the network:
 *   on the demo the watchdog found a node standing still for nine minutes.
 * - A flare *is* the turn's lane. Where one exists the kerb lane is already
 *   free to go straight on and there is nothing to share.
 *
 * What is left is the case the report was about: the kerb lane of a running
 * carriageway marked for a turn onto a side road, with no widening to put it
 * in. A driver there goes straight on as well.
 */
export function keepThroughLanes(
  runs: TurnRun[],
  lanes: number,
  running: number,
  onward: number,
  near: TurnKind,
): TurnRun[] {
  // A flare is a lane given to the turns, so it is not one the through movement
  // may count as its own.
  if (lanes > running) return runs;

  const want = keepThrough(running, onward);
  let left = runs;

  for (;;) {
    // Only where the runs are being dedicated lanes. With more runs than lanes
    // the windows already overlap and every lane has the through movement
    // anyway; folding there only takes the count back under the lane count and
    // hands out the dedicated lanes it was avoiding, which strands the inner
    // lane on its turn — the very thing this exists to stop.
    if (lanes < left.length) break;
    const at = left.length - 2;
    if (at < 0) break;
    const host = left[at];
    const fold = left[at + 1];
    if (host.kind !== 'through' || fold.kind !== near) break;
    // What the dedication rule gives the through run: one lane, plus every lane
    // no run has a claim on.
    if (lanes - left.length + 1 >= want) break;

    host.after.push(...fold.before, ...fold.destinations, ...fold.after);
    host.after.sort((a, b) => a - b);
    host.weight += fold.weight;
    left = left.slice(0, at + 1);
  }
  return left;
}

/**
 * A three-arm node is a tee when two conditions hold together:
 *
 *  1. **Some pair of arms is close to opposite** — there is a road that carries
 *     on through the junction rather than three roads all diverging.
 *  2. **No two arms are bunched together** — a pair separated by less than
 *     `MIN_TEE_GAP` is a fork, and a fork reads as a wye however straight the
 *     remaining arm happens to run.
 *
 * Both are needed. Testing only for a through road misclassifies a narrow fork
 * whose stem happens to line up with one branch (say arms at -90°, 73° and
 * 107°: the stem is within 17° of straight-through relative to one branch, yet
 * the 34° split between the branches makes it unmistakably a wye). Testing only
 * for a narrow gap misclassifies a skewed tee whose side road meets at 70°.
 *
 * This only selects a corner-radius multiplier — the per-corner setback already
 * adapts to each corner's angle on its own — so a borderline node landing on
 * either side still produces sound geometry.
 */
const TEE_STRAIGHT_TOLERANCE = (25 * Math.PI) / 180;
const MIN_TEE_GAP = (60 * Math.PI) / 180;

/**
 * Arms closer together than this are treated as one direction for styling —
 * below it a "junction" is really just two roads grazing.
 */
export const MIN_ARM_SEPARATION = (12 * Math.PI) / 180;

export function classifyStyle(sortedAngles: number[]): JunctionStyle {
  const n = sortedAngles.length;
  if (n <= 1) return 'end';
  if (n === 2) return 'link';
  if (n === 4) return 'cross';
  if (n > 4) return 'multi';

  const hasThroughRoad = Math.PI - straightestPair(sortedAngles) <= TEE_STRAIGHT_TOLERANCE;
  const hasFork = smallestGap(sortedAngles) < MIN_TEE_GAP;
  return hasThroughRoad && !hasFork ? 'tee' : 'wye';
}

/** Widest angular gap between consecutive arms, in radians. */
export function largestGap(sortedAngles: number[]): number {
  let max = 0;
  for (let i = 0; i < sortedAngles.length; i++) {
    const next = sortedAngles[(i + 1) % sortedAngles.length];
    const gap = anglePositive(sortedAngles[i], next);
    if (gap > max) max = gap;
  }
  return max;
}

/** Narrowest angular gap between consecutive arms, in radians. */
export function smallestGap(sortedAngles: number[]): number {
  let min = Math.PI * 2;
  for (let i = 0; i < sortedAngles.length; i++) {
    const next = sortedAngles[(i + 1) % sortedAngles.length];
    const gap = anglePositive(sortedAngles[i], next);
    if (gap < min) min = gap;
  }
  return min;
}

/**
 * The separation of the most nearly opposite pair of arms, in radians.
 * A value approaching PI means those two arms form a road running through.
 */
export function straightestPair(angles: number[]): number {
  let best = 0;
  for (let i = 0; i < angles.length; i++) {
    for (let j = i + 1; j < angles.length; j++) {
      const separation = Math.abs(wrapAngle(angles[j] - angles[i]));
      if (separation > best) best = separation;
    }
  }
  return best;
}

/**
 * Which arms of a priority junction are the road that has priority.
 *
 * The most nearly opposite pair, which is the road running *through* the node —
 * at a tee that is the two arms of the main road and never the stem, whatever
 * the stem is called or how wide it is. Read off the geometry rather than from
 * a second thing to author, because "which of these is the through road" is a
 * question the angles already answer, and an authored answer is one more thing
 * to keep true when a road is dragged.
 *
 * Always exactly two, and always a pair — a junction where nothing has priority
 * is not a priority junction, it is `none`. That means a node with three arms
 * evenly spread gets an answer that is technically arbitrary; it is also the
 * best available reading of somebody having asked for this control, and picking
 * no pair at all would silently turn the node into an uncontrolled one.
 *
 * Indices into the same array the angles came from, which is the junction's own
 * arm order.
 */
export function majorArms(angles: number[]): Set<number> {
  let best: [number, number] = [0, angles.length > 1 ? 1 : 0];
  let widest = -1;
  for (let i = 0; i < angles.length; i++) {
    for (let j = i + 1; j < angles.length; j++) {
      const separation = Math.abs(wrapAngle(angles[j] - angles[i]));
      if (separation > widest) {
        widest = separation;
        best = [i, j];
      }
    }
  }
  return new Set(best);
}

/**
 * Corner radius for a given junction style.
 *
 * A wye's acute corners need a longer sweep to look like a road rather than a
 * pinch, and a large multi-way node is generally a bigger, faster place, so
 * both get more than the base radius.
 */
export function styleCornerRadius(style: JunctionStyle, base: number): number {
  switch (style) {
    case 'wye':
      return base * 1.8;
    case 'multi':
      return base * 1.3;
    default:
      return base;
  }
}

export interface ControlDecision {
  control: Exclude<TrafficControl, 'auto'>;
  reason: string;
}

/**
 * Decide what traffic control a node deserves when it is set to `auto`.
 *
 * The intent behind "traffic lights where it makes sense" is that signals are
 * expensive and only justified by conflicting volume — a quiet three-arm
 * junction of single-lane streets gets a give-way, not a full signal head.
 * Lane count stands in for volume here, which is the only proxy the model has.
 */
export function decideControl(
  style: JunctionStyle,
  armCount: number,
  totalLaneCount: number,
  maxArmLanes: number,
): ControlDecision {
  if (style === 'roundabout') {
    return { control: 'yield', reason: 'Roundabout — approaches give way to the ring' };
  }
  if (armCount < 3) {
    return { control: 'none', reason: 'Not a junction' };
  }
  if (armCount >= 5) {
    return { control: 'signals', reason: `${armCount} arms — too many conflicts to be unsignalised` };
  }
  // A multi-lane approach means turning traffic has to cross more than one
  // opposing lane, which is the point at which give-way stops being safe.
  if (maxArmLanes >= 4 || totalLaneCount >= 12) {
    return { control: 'signals', reason: `${totalLaneCount} lanes meeting — signalised` };
  }
  // Ten, not eight. Two ordinary two-way streets crossing come to exactly
  // eight between them without a single multi-lane approach among them, so a
  // threshold of eight signalised every residential crossroads there is and
  // left the all-way stop below unreachable by anything but a one-way grid.
  // Ten is the first total that needs an approach wider than one lane each way.
  if (style === 'cross' && totalLaneCount >= 10) {
    return { control: 'signals', reason: 'Four-way with multi-lane approaches' };
  }
  if (style === 'cross') {
    return { control: 'stop', reason: 'Minor four-way — all-way stop' };
  }
  return { control: 'yield', reason: 'Minor three-way — side road gives way' };
}
