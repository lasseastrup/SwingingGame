import { Vector3 } from 'three';
import type { CrossSection, LaneMarking, MaterialKey } from '../model/Profile';
import type { RoadNetwork } from '../model/RoadNetwork';
import type { NetworkGraph, RoadEdge } from '../graph/NetworkGraph';
import {
  armCrossed,
  crossingOn,
  crossingSpace,
  crossingWidth,
  type Crossing,
  type PlacedCrossing,
} from '../graph/crossings';
import type { RoadSpline } from '../model/RoadSpline';
import { add2, clamp, scale2, type Vec2 } from '../core/xz';
import { bucket, type GeoBuckets } from './GeoBuilder';
import {
  bendsOf,
  cornerSpans,
  NONE,
  squareOff,
  straightStations,
  trimSelfCrossings,
  type CornerSpan,
} from './sweep';
import { frameAt, localToWorld, type Frame } from './frames';
import { surfaceHeightAt, type ProfileEvaluator } from './ProfileEvaluator';
import type { SegmentResult } from './RoadSegmentBuilder';
import type { Link } from './LinkBuilder';

/**
 * Height above the road surface at which paint is drawn.
 *
 * Markings are geometry, not texture. Painting them into the asphalt map would
 * tie their sharpness to texel density and, worse, tie their *position* to the
 * UV layout — so a section that gains a lane would need its texture regenerated
 * rather than just its marking list rebuilt. Separate geometry stays crisp at
 * any zoom and follows the lane data directly.
 *
 * The lift is a millimetre-scale offset; `polygonOffset` on the paint material
 * does the rest of the z-fighting work.
 */
const PAINT_LIFT = 0.012;

/** A marking's offset from the centreline at a given frame of a run. */
type Lateral = (index: number) => number;

const DASH_LENGTH = 3;
const DASH_GAP = 6;
/** Spacing between the two lines of a double centre line. */
const DOUBLE_SEPARATION = 0.18;

/**
 * Lay down lane lines along an already-swept segment.
 *
 * Reuses the frames the sweep produced rather than resampling: identical
 * sampling guarantees the paint follows exactly the same curve as the surface
 * beneath it, so it cannot drift off the road on a tight bend.
 */
export function buildEdgeMarkings(
  edge: RoadEdge,
  segment: SegmentResult,
  network: RoadNetwork,
  evaluator: ProfileEvaluator,
  buckets: GeoBuckets,
): void {
  const spline = network.splines.get(edge.splineId);
  if (!spline) return;

  const { frames, sections } = segment;
  if (frames.length < 2) return;

  // The same corners the sweep found, so paint on the outside of one follows the kerb it belongs to
  // rather than staying on a curve the tarmac no longer has.
  const roundness = network.settings.bendRoundness;
  const corners = roundness >= 1 ? [] : cornerSpans(frames, sections);

  // Markings vary along the edge two ways: the profile changes at a section
  // boundary, and a turn pocket flares the road out toward a junction. The
  // first changes which markings exist, the second only where they sit — but
  // it changes *how many* as the extra lane line appears, so a run has to hold
  // both the profile and the set of sides being flared constant.
  const flares = frames.map((frame) => evaluator.flaresAt(edge.splineId, frame.u));
  const profileIds = frames.map((frame) => evaluator.profileIdAt(edge.splineId, frame.u));
  const keys = frames.map((_, i) => runKey(profileIds[i], flares[i]));

  let runStart = 0;
  const flushRun = (endIndex: number) => {
    if (endIndex - runStart < 1) return;

    // Runs overlap by one frame so the paint has no gap where they meet — which
    // means the shared frame has to be described twice, once in each run's
    // terms. A flare of exactly zero has one marking fewer than a flare of
    // almost zero, so the run's own sides are forced on with a hair of width
    // rather than read off the frame.
    const sides = flares[runStart].map((f) => f.side);
    const perFrame: LaneMarking[][] = [];
    for (let i = runStart; i <= endIndex; i++) {
      const own = sides.map((side) => ({
        side,
        amount: Math.max(flares[i].find((f) => f.side === side)?.amount ?? 0, FLARE_EPSILON),
      }));
      // Blended at this frame's own u, so the paint tapers with the surface through a
      // section transition instead of stepping to the new offsets and waiting for the
      // kerb to catch up.
      //
      // Except on the frame a run shares with the next one, which has to be described
      // in *this* run's terms — see the note above about runs overlapping by one. Its
      // own u belongs to the next span, so asking for that frame's markings answers
      // with the next profile's, and where the two differ in lane count that is a list
      // of the wrong length for this run: `lateralAt` then indexes past the end of it.
      // Which is what happened, immediately, on the first fixture written to cover the
      // taper — the crash the note was warning about, reached by ignoring it.
      perFrame.push(
        profileIds[i] === profileIds[runStart]
          ? evaluator.markingsAt(edge.splineId, frames[i].u, own)
          : evaluator.markingsFor(profileIds[runStart], own),
      );
    }

    stripeRun(
      frames.slice(runStart, endIndex + 1),
      sections.slice(runStart, endIndex + 1),
      perFrame,
      buckets,
      corners.map((c) => ({ ...c, from: c.from - runStart, to: c.to - runStart })),
      roundness,
    );
  };

  for (let i = 1; i < frames.length; i++) {
    if (keys[i] !== keys[runStart]) {
      flushRun(i);
      runStart = i;
    }
  }
  flushRun(frames.length - 1);
}

/** Enough to keep a flare's extra lane line in existence at the taper's very start. */
const FLARE_EPSILON = 1e-4;

/**
 * Runs are split wherever this changes, so a run's markings line up index for index.
 *
 * Exported so the differential corpus can record the split directly. A wrong key
 * shows up in the paint buffers too, but only on a case where the split actually
 * moves — and "the buffers matched, so the rule matched" is the reasoning that
 * lets a rule with a latent difference in it through.
 */
export function runKey(profileId: string, flares: { side: string }[]): string {
  if (flares.length === 0) return profileId;
  return `${profileId}|${flares.map((f) => f.side).sort().join('')}`;
}

/**
 * Stripe one run, taking each marking's lateral offset per frame.
 *
 * A marking is no longer at a fixed offset: along a pocket's taper the edge
 * line slides outward as the carriageway widens under it. The markings arrive
 * already matched up index for index, because the run was cut wherever their
 * number could change.
 */
function stripeRun(
  frames: Frame[],
  sections: CrossSection[],
  markings: LaneMarking[][],
  buckets: GeoBuckets,
  corners: CornerSpan[] = [],
  roundness = 1,
): void {
  const shape = markings[0];

  for (let m = 0; m < shape.length; m++) {
    const marking = shape[m];
    const offsets =
      marking.kind === 'double'
        ? [-DOUBLE_SEPARATION * 0.5, DOUBLE_SEPARATION * 0.5]
        : [0];

    for (const offset of offsets) {
      // Held inside the tarmac the section actually has, by its own half-width so the stripe itself
      // stays on the road rather than only its centreline. On a bend tight enough for the sweep to
      // pull the carriageway in — see `capSection` — the profile's own offsets put the edge line out
      // over the kerb and, on a hairpin, two metres past it into the grass. Paint cannot be wider
      // than the road it is painted on.
      //
      // It also holds across a link, where both ends are painted from the near end's list: at a
      // four-lane road meeting a two-lane one the edge line used to finish the join 1.48 m out over
      // the narrow road's footway, and now walks in to meet its kerb the way the tarmac does.
      const inset = marking.width * 0.5;
      const lateralAt = (i: number) => {
        const section = sections[i];
        const lo = section.carriagewayLeft + inset;
        const hi = section.carriagewayRight - inset;
        // Nowhere to put the paint but the middle: a carriageway narrower than its own paint is
        // wide, which takes lanes under 12 cm.
        if (lo > hi) return (section.carriagewayLeft + section.carriagewayRight) * 0.5;
        return clamp(markings[i][m].lateral + offset, lo, hi);
      };
      if (marking.kind === 'dashed') {
        stripeDashed(frames, sections, lateralAt, marking.width, marking.color, buckets, corners, roundness);
      } else {
        stripeContinuous(
          frames,
          sections,
          0,
          frames.length - 1,
          lateralAt,
          marking.width,
          marking.color,
          buckets,
          corners,
          roundness,
        );
      }
    }
  }
}

/**
 * A continuous ribbon of paint following the road surface.
 *
 * ## Trimmed, like the surface it lies on
 *
 * A stripe is two offset curves a hand's width apart, so on the inside of a bend it turns inside out
 * at exactly the point everything else does — an edge line 3.8 m from the crown, on a bend of 2.7 m
 * radius, traces a curve of radius −1.1. Held inside the local radius instead, as it was for one
 * commit, it dives to the crown at the apex and back out again: a white V pointing at the middle of
 * the road, which is precisely what somebody reported seeing.
 *
 * So both edges of the ribbon are trimmed where they cross themselves, by the same rule the sweep
 * uses on the surface. The line then mitres at the apex, which is what a real edge line does, and
 * stops rather than crossing the carriageway when the bend is tighter than the line's own offset.
 * The heights still come from the untrimmed offset: paint sits a few millimetres above the tarmac,
 * and the difference between where the camber is read is smaller than the lift.
 */
function stripeContinuous(
  frames: Frame[],
  sections: CrossSection[],
  from: number,
  to: number,
  lateralAt: Lateral,
  width: number,
  material: MaterialKey,
  buckets: GeoBuckets,
  corners: CornerSpan[] = [],
  roundness = 1,
): void {
  if (to - from < 1) return;
  const gb = bucket(buckets, material);
  const half = width * 0.5;

  const span = frames.slice(from, to + 1);
  const edgeA: Vector3[] = [];
  const edgeB: Vector3[] = [];
  let rightA = 0;
  let leftA = 0;
  let rightB = 0;
  let leftB = 0;
  for (let i = from; i <= to; i++) {
    const lateral = lateralAt(i);
    const lA = lateral - half;
    const lB = lateral + half;
    edgeA.push(
      localToWorld(frames[i], lA, surfaceHeightAt(sections[i], lA) + PAINT_LIFT, new Vector3()),
    );
    edgeB.push(
      localToWorld(frames[i], lB, surfaceHeightAt(sections[i], lB) + PAINT_LIFT, new Vector3()),
    );

    if (lA > rightA) rightA = lA;
    if (-lA > leftA) leftA = -lA;
    if (lB > rightB) rightB = lB;
    if (-lB > leftB) leftB = -lB;
  }

  // Only where the line reaches further than the road's own tightest bend, which is the same
  // question the sweep asks of its offsets and the same answer — see `bendsOf`. Asking it matters
  // more here than there: a stripe runs the whole length of a stretch, the search for a crossing is
  // quadratic in the stations it has, and there are as many stripes as the profile has lane
  // boundaries. On a long road with no junction to break it up that was the single most expensive
  // thing in a rebuild, and every one of those searches on every one of those stripes found
  // nothing, because a lane line on a road a car can drive round does not turn inside out.
  const bends = bendsOf(span);
  const movedA = bends.canFold(rightA, leftA) ? trimSelfCrossings(edgeA, span) : NONE;
  const movedB = bends.canFold(rightB, leftB) ? trimSelfCrossings(edgeB, span) : NONE;
  if (roundness < 1) {
    const here = corners
      .map((c) => ({ ...c, from: c.from - from, to: c.to - from }))
      .filter((c) => c.to >= 0 && c.from < span.length);
    const lateral = lateralAt(Math.floor((from + to) / 2));
    squareOff(edgeA, span, lateral - half, here, roundness, movedA);
    squareOff(edgeB, span, lateral + half, here, roundness, movedB);
  }

  // A station the ribbon would run straight through anyway is left out, as the sweep leaves it out
  // of the surface underneath — see `straightStations`. Paint is twelve millimetres proud of the
  // road and each is held to a millimetre of its own stations, so it cannot sink into the tarmac.
  const keep = straightStations(
    [edgeA, edgeB],
    span.map((f) => f.distance),
    [],
    (i) => [movedA, movedB].some((moved) => moved !== NONE && (moved[i] || moved[i - 1] || moved[i + 1])),
  );

  let prevA = -1;
  let prevB = -1;

  for (let i = from; i <= to; i++) {
    if (!keep[i - from]) continue;
    const pa = edgeA[i - from];
    const pb = edgeB[i - from];

    const ia = gb.vertex(pa.x, pa.y, pa.z, 0, frames[i].distance);
    const ib = gb.vertex(pb.x, pb.y, pb.z, 1, frames[i].distance);

    if (prevA >= 0) gb.quad(prevA, prevB, ib, ia);
    prevA = ia;
    prevB = ib;
  }
}

/**
 * A broken line.
 *
 * Dash boundaries are found by arc length and the run is split at the frames
 * that straddle them. Snapping dashes to whichever frames happen to exist would
 * make their length depend on the mesh resolution slider, so a low-resolution
 * road would get visibly different road markings — which it should not.
 */
function stripeDashed(
  frames: Frame[],
  sections: CrossSection[],
  lateralAt: Lateral,
  width: number,
  material: MaterialKey,
  buckets: GeoBuckets,
  corners: CornerSpan[] = [],
  roundness = 1,
): void {
  const startDist = frames[0].distance;
  const endDist = frames[frames.length - 1].distance;
  const period = DASH_LENGTH + DASH_GAP;

  // Anchor the pattern to absolute distance along the spline so dashes line up
  // across a section boundary instead of restarting.
  let d = Math.floor(startDist / period) * period;

  for (; d < endDist; d += period) {
    const dashStart = Math.max(d, startDist);
    const dashEnd = Math.min(d + DASH_LENGTH, endDist);
    if (dashEnd - dashStart < 0.2) continue;

    const from = indexAtOrAfter(frames, dashStart);
    const to = indexAtOrBefore(frames, dashEnd);
    if (to - from >= 1) {
      stripeContinuous(frames, sections, from, to, lateralAt, width, material, buckets, corners, roundness);
    } else if (to >= 0 && from < frames.length) {
      // The dash falls between two samples on a long straight; emit it as a
      // single quad interpolated between the bracketing frames.
      emitInterpolatedDash(frames, sections, dashStart, dashEnd, lateralAt, width, material, buckets);
    }
  }
}

function emitInterpolatedDash(
  frames: Frame[],
  sections: CrossSection[],
  dashStart: number,
  dashEnd: number,
  lateralAt: Lateral,
  width: number,
  material: MaterialKey,
  buckets: GeoBuckets,
): void {
  const i = Math.max(0, indexAtOrBefore(frames, dashStart));
  const j = Math.min(frames.length - 1, i + 1);
  if (j <= i) return;

  const a = frames[i];
  const b = frames[j];
  const span = b.distance - a.distance;
  if (span < 1e-6) return;

  const t0 = (dashStart - a.distance) / span;
  const t1 = (dashEnd - a.distance) / span;

  const gb = bucket(buckets, material);
  const half = width * 0.5;
  const section = sections[i];
  // The offset is interpolated between the two frames, and taking the heights
  // from the near frame's offset alone is safe, because on today's profiles a
  // *dashed* marking never moves along a taper: `laneMarkings` puts the centre
  // line at a fixed offset and each lane divider at a whole number of lane
  // widths, so a fractional flare moves neither. What it does move is the edge
  // line, which is solid and never reaches this function. Verified by mutation:
  // taking both heights from the far frame's offset instead changes nothing on
  // any network in the corpus. Kept as an interpolation rather than collapsed to
  // a constant so that a profile which did place a dashed line relative to the
  // carriageway edge would come out right rather than subtly wrong.
  const latA = lateralAt(i);
  const latB = lateralAt(j);
  const lateralOf = (t: number) => latA + (latB - latA) * t;
  const hA = surfaceHeightAt(section, latA - half) + PAINT_LIFT;
  const hB = surfaceHeightAt(section, latA + half) + PAINT_LIFT;

  const corner = (t: number, lat: number, h: number): number => {
    _frameLerp.u = 0;
    _frameLerp.distance = 0;
    _frameLerp.position.lerpVectors(a.position, b.position, t);
    _frameLerp.right.lerpVectors(a.right, b.right, t).normalize();
    _frameLerp.up.lerpVectors(a.up, b.up, t).normalize();
    _frameLerp.tangent.lerpVectors(a.tangent, b.tangent, t).normalize();
    // And the tip across the road, where it has one, so paint near a tilted junction stays on it.
    _frameLerp.crossfall =
      a.crossfall || b.crossfall ? (a.crossfall ?? 0) + ((b.crossfall ?? 0) - (a.crossfall ?? 0)) * t : undefined;
    localToWorld(_frameLerp, lat, h, _pa);
    return gb.vertex(_pa.x, _pa.y, _pa.z, 0, 0);
  };

  const i0 = corner(t0, lateralOf(t0) - half, hA);
  const i1 = corner(t0, lateralOf(t0) + half, hB);
  const i2 = corner(t1, lateralOf(t1) + half, hB);
  const i3 = corner(t1, lateralOf(t1) - half, hA);
  gb.quad(i0, i1, i2, i3);
}

function indexAtOrAfter(frames: Frame[], distance: number): number {
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].distance >= distance) return i;
  }
  return frames.length - 1;
}

function indexAtOrBefore(frames: Frame[], distance: number): number {
  for (let i = frames.length - 1; i >= 0; i--) {
    if (frames[i].distance <= distance) return i;
  }
  return 0;
}

/** Depth of a zebra along the road, m. Exported so a caller can centre one. */
export const CROSSWALK_DEPTH = 2.6;

export interface CrosswalkOptions {
  bars?: boolean;
  /**
   * Lateral span of the stop line, in the same frame as the bars, or omitted
   * for no stop line.
   *
   * A span rather than a flag because a stop line belongs to *one* direction of
   * traffic: painting it across the full carriageway lays a line over the lanes
   * coming the other way, which have nothing to stop for.
   */
  stopLine?: { from: number; to: number };
  /**
   * Where the bars begin along `forward`. Default 0, which starts them at the
   * origin; a crossing that straddles a point passes minus half the depth.
   */
  from?: number;
  y: number;
}

/**
 * One crosswalk in the network: what it is called, and the patch of road it covers.
 *
 * The two kinds — a junction's derived crossings and a road's authored ones — flattened
 * into one shape, because everything that consumes a crossing from outside the mesh
 * treats them alike.
 *
 * Here rather than with `crossingOn` in the graph, because the *footprint* is a fact
 * about the paint: `buildCrosswalk` decides how far along the road a band runs and from
 * where, and the two builders below do not agree about it — see `crosswalkFootprint`.
 * Putting this in the graph layer would mean the graph guessing what the mesh draws.
 */
export interface CrosswalkPlacement {
  /**
   * Stable across rebuilds and unique across the network.
   *
   * A junction's is `crossingSpace`; an authored one's is the document's own id, which
   * is already the space name the walk bake gives it. Both survive the road being
   * edited, which is what lets something attached to a crossing stay attached to *that*
   * crossing rather than to whichever one now happens to be third in a list.
   */
  readonly id: string;
  readonly at: Crossing;
  /** Whether the traffic gets a red for it. */
  readonly signals: boolean;
  /** Middle of the painted band. Not `at.centre` — see `crosswalkFootprint`. */
  readonly middle: Vec2;
  /** Kerb to kerb, across the crossing. */
  readonly width: number;
  /** Along the road. */
  readonly depth: number;
}

/**
 * The patch of road a crosswalk's bars actually cover.
 *
 * **Neither axis is centred on `crossing.centre`, and they are off it for different
 * reasons.**
 *
 * Across the road: the centre is on the road's *centreline* and the two kerbs are
 * `toRight` and `toLeft` from it. Those differ on an asymmetric profile, a widened
 * approach, or one with a turn pocket — measured on a plain four-lane crossroads with
 * pockets on, 1.75 m — so the band spans `-toRight .. +toLeft` and its middle is half
 * their difference out.
 *
 * Along the road: `buildCrosswalk` lays its bars from `from` to `from + CROSSWALK_DEPTH`,
 * and `from` is zero for a junction — the band starts *at* the gate and runs into the
 * junction, which is why a stop line goes before it and not after. So its middle is
 * 1.3 m inward, not on the gate. `buildPlacedCrossing` centres its band instead, which
 * is `from = -CROSSWALK_DEPTH / 2`.
 *
 * Both offsets are invisible on the layout anybody would test first — a symmetric
 * approach, and a band whose depth is small next to its width — which is why they are
 * written down here and asserted against the paint rather than against this arithmetic.
 */
export function crosswalkFootprint(crossing: Crossing, from: number): Vec2 {
  const across = (crossing.toLeft - crossing.toRight) / 2;
  const along = from + CROSSWALK_DEPTH / 2;
  return add2(
    add2(crossing.centre, scale2(crossing.across, across)),
    scale2(crossing.inward, along),
  );
}

/** Where a junction arm's band begins, along the arm's inward direction. See `buildCrosswalk`. */
const JUNCTION_BAND_FROM = 0;

/** And an authored crossing's, which `buildPlacedCrossing` centres on the crossing. */
const PLACED_BAND_FROM = -CROSSWALK_DEPTH / 2;

/**
 * Every crosswalk in the network, with an identity and a footprint.
 *
 * Both kinds, in one list. They are the same thing to anything standing outside the
 * mesh — a trigger volume, a pedestrian spawner, a decal, a piece of AI that has to know
 * where it is legal to walk across — and that is what this is for. The Unity port gives
 * each one an object whose transform is its footprint.
 *
 * **Off the same calls the paint and the walk network use.** The whole reason
 * `crossingOn` and `armCrossed` exist is that several things needed those answers and
 * must not each have their own; this asks rather than deriving. A marker a metre from
 * where the zebra is painted would be the same class of bug as paint a metre from where
 * pedestrians step out.
 *
 * **Where a crossing *is*, not where paint was asked for.** An arm contributes one when
 * `armCrossed` says so, which is the switch a user turns off per arm, and not when
 * `junction.crosswalks` is — that setting is about whether bars get painted, and a scene
 * rendering its own crossing decals still has crossings. The walk network reads it the
 * same way.
 */
export function crosswalkPlacements(graph: NetworkGraph): CrosswalkPlacement[] {
  const out: CrosswalkPlacement[] = [];

  const add = (id: string, at: Crossing, signals: boolean, from: number) =>
    out.push({
      id,
      at,
      signals,
      middle: crosswalkFootprint(at, from),
      width: crossingWidth(at),
      depth: CROSSWALK_DEPTH,
    });

  for (const junction of graph.junctions) {
    junction.arms.forEach((arm, index) => {
      if (!armCrossed(junction, arm)) return;
      add(
        crossingSpace(junction, index),
        crossingOn(junction, arm),
        junction.control === 'signals',
        JUNCTION_BAND_FROM,
      );
    });
  }

  for (const crossing of graph.placedCrossings) {
    add(crossing.id, crossing.at, crossing.signals, PLACED_BAND_FROM);
  }

  return out;
}

/**
 * A zebra crossing laid across a carriageway, plus a stop line for the traffic
 * approaching it.
 *
 * Drawn in the road's own frame rather than the junction's, so the bars stay
 * square to the road they cross even at a skewed junction.
 *
 * The stop line goes *before* the bars along `forward` — the side the traffic
 * comes from. It used to go after them, which put every stop line at a junction
 * between the crossing and the middle of the road: a driver obeying it had
 * already driven over the crossing. Measured on a four-lane crossroads, the bars
 * ran from 18 m out to 15.4 m and the line sat at 14.6 m.
 */
export function buildCrosswalk(
  origin: Vector3,
  forward: Vector3,
  right: Vector3,
  halfLeft: number,
  halfRight: number,
  buckets: GeoBuckets,
  options: CrosswalkOptions,
): void {
  const gb = bucket(buckets, 'paintWhite');
  const barWidth = BAR_WIDTH;
  const barGap = BAR_GAP;
  const depth = CROSSWALK_DEPTH;
  const start = options.from ?? 0;

  const quad = (
    aLat: number,
    aFwd: number,
    bLat: number,
    bFwd: number,
  ) => {
    const y = options.y + PAINT_LIFT;
    const p = (lat: number, fwd: number) =>
      gb.vertex(
        origin.x + right.x * lat + forward.x * fwd,
        y,
        origin.z + right.z * lat + forward.z * fwd,
        lat,
        fwd,
      );
    const i0 = p(aLat, aFwd);
    const i1 = p(bLat, aFwd);
    const i2 = p(bLat, bFwd);
    const i3 = p(aLat, bFwd);
    // `right x forward == up` for these frames, so traversing the rectangle in
    // (lateral, forward) order already yields an upward-facing normal.
    gb.quad(i0, i1, i2, i3);
  };

  if (options.bars !== false) {
    const span = halfLeft + halfRight;
    const pitch = barWidth + barGap;
    const count = Math.max(1, Math.floor(span / pitch));
    // Centre the bar pattern in the opening rather than letting it run off one side.
    const used = count * pitch - barGap;
    let lat = -halfLeft + (span - used) * 0.5;
    for (let i = 0; i < count; i++) {
      quad(lat, start, lat + barWidth, start + depth);
      lat += pitch;
    }
  }

  if (options.stopLine) {
    quad(options.stopLine.from, start - 1.0, options.stopLine.to, start - 0.6);
  }
}

/**
 * A crossing painted across a road, away from any junction.
 *
 * Drawn in the spline's own frame rather than in the crossing's, unlike the
 * junction kind, because there is a cambered road under it: `buildCrosswalk`
 * paints at one height, which is right on a flat junction apron and wrong here
 * — the fall from crown to kerb is up to 0.14 m on a wide road, so flat bars
 * would sink into the middle of the carriageway and float over the gutters.
 * Going through `localToWorld` and `surfaceHeightAt` is what every other
 * marking does, and it puts the paint on the surface.
 *
 * Two stop lines, one per direction, each only across the lanes coming toward
 * the crossing. A crossing set back from a junction is the one place a driver
 * meets a stop line with traffic passing the other way beside them, so a
 * full-width line here reads as a mistake rather than as a simplification.
 */
export function buildPlacedCrossing(
  crossing: PlacedCrossing,
  spline: RoadSpline,
  section: CrossSection,
  buckets: GeoBuckets,
  options: { bars: boolean; stopLines: boolean; drivingSide: 'left' | 'right' },
): void {
  const frame = frameAt(spline, crossing.u);
  const gb = bucket(buckets, 'paintWhite');
  // The spline's own lateral axis: negative left, positive right, matching the
  // cross-section. `toLeft` and `toRight` on the crossing are measured against
  // an arm running *with* the spline, so they map onto it directly.
  const left = -crossing.at.toLeft;
  const right = crossing.at.toRight;

  const quad = (latA: number, latB: number, fwdA: number, fwdB: number): void => {
    const corner = (lat: number, fwd: number): number => {
      localToWorld(frame, lat, surfaceHeightAt(section, lat) + PAINT_LIFT, _pa);
      _pa.addScaledVector(frame.tangent, fwd);
      return gb.vertex(_pa.x, _pa.y, _pa.z, lat, fwd);
    };
    gb.quad(corner(latA, fwdA), corner(latB, fwdA), corner(latB, fwdB), corner(latA, fwdB));
  };

  if (options.bars) {
    const pitch = BAR_WIDTH + BAR_GAP;
    const span = right - left;
    const count = Math.max(1, Math.floor(span / pitch));
    const used = count * pitch - BAR_GAP;
    let lat = left + (span - used) * 0.5;
    for (let i = 0; i < count; i++) {
      quad(lat, lat + BAR_WIDTH, -CROSSWALK_DEPTH / 2, CROSSWALK_DEPTH / 2);
      lat += pitch;
    }
  }

  if (!options.stopLines) return;
  const set = CROSSWALK_DEPTH / 2 + 0.6;
  // Traffic running with the spline stops on the near side; traffic running
  // against it stops on the far side. Which half of the road each keeps to is
  // the driving side and nothing else.
  const nearSide = options.drivingSide === 'right' ? [0, right] : [left, 0];
  const farSide = options.drivingSide === 'right' ? [left, 0] : [0, right];
  quad(nearSide[0], nearSide[1], -set - 0.4, -set);
  quad(farSide[0], farSide[1], set, set + 0.4);
}

const BAR_WIDTH = 0.5;
const BAR_GAP = 0.5;

/**
 * The half of a carriageway the traffic coming toward a crossing occupies.
 *
 * In the crossing's own lateral frame, where `+` is to the right of `forward`.
 * Traffic travelling along `forward` keeps to that side of the road on the
 * right, and to the other on the left — which is the whole of what driving side
 * means to a stop line.
 */
export function approachHalf(
  toLeft: number,
  toRight: number,
  drivingSide: 'left' | 'right',
): { from: number; to: number } {
  return drivingSide === 'right' ? { from: 0, to: toLeft } : { from: -toRight, to: 0 };
}

const _pa = new Vector3();
const _frameLerp: Frame = {
  u: 0,
  distance: 0,
  position: new Vector3(),
  tangent: new Vector3(),
  right: new Vector3(),
  up: new Vector3(),
};

/**
 * Carry the lane lines across a link between two road ends.
 *
 * The surface is only half of "one continuous road". A dashed centre line
 * hides a gap under a metre and a half — its own gaps are six — but the edge
 * lines are solid, and measured on two ends 1.2 m apart they broke by exactly
 * that on both sides, which is the thing you notice at eye level once the
 * tarmac itself is seamless.
 *
 * Painted with the near end's markings at both ends rather than each end's
 * own. Two roads that meet are nearly always the same road, so the two sets
 * agree; where they do not — a road gaining a lane at the join — this keeps the
 * paint straight across the link and steps it where the other road's own
 * markings begin, which is where the change actually is. Interpolating between
 * two different sets instead would slew every line over a metre and a half and
 * put the kink in the middle of the join.
 */
export function buildLinkMarkings(
  link: Link,
  evaluator: ProfileEvaluator,
  buckets: GeoBuckets,
): void {
  const { from, to } = link;
  const flares = evaluator.flaresAt(from.splineId, from.u);
  const markings = evaluator.markingsFor(evaluator.profileIdAt(from.splineId, from.u), flares);
  if (markings.length === 0) return;

  // A gate read from the far end has its frame turned round with it, so a
  // marking's offset has to be negated or every line lands on the wrong side of
  // the road. Only the offsets: the order they come in never reaches the paint,
  // because both ends of the link are striped from this one list.
  const own = from.mirrored ? markings.map((m) => ({ ...m, lateral: -m.lateral })) : markings;

  stripeRun([from.frame, to.frame], [from.section, to.section], [own, own], buckets);
}
