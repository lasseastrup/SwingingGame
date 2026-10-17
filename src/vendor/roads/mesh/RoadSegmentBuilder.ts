import type { RoadNetwork } from '../model/RoadNetwork';
import type { RoadSpline } from '../model/RoadSpline';
import { blendCrossSections, type CrossSection } from '../model/Profile';
import type { Arm, Junction, NetworkGraph, RoadEdge } from '../graph/NetworkGraph';
import { clamp, smoothstep, type Vec2 } from '../core/xz';
import {
  gradeBlend,
  gradeSamples,
  gradedCrossfall,
  gradedY,
  junctionCrossfall,
  junctionHeightAt,
} from '../graph/grade';
import { frameAt, framesFor, type Frame } from './frames';
import { clipFootways, pavesBeyondKerb } from './footwayClip';
import { sampleSpline } from './sampling';
import { sweep } from './sweep';
import type { GeoBuckets } from './GeoBuilder';
import type { ProfileEvaluator } from './ProfileEvaluator';

/** Distance over which a road's height eases into its junction's height. */

export interface SegmentResult {
  frames: Frame[];
  sections: CrossSection[];
  /** Whether the road turns tighter than it is wide anywhere along here. See `TightBend`. */
  tight: TightBend | null;
}

/**
 * A bend tight enough that the cross-section did not fit round it.
 *
 * The geometry is right either way — the sweep trims the offsets that would fold and paves the
 * corner between them, see `layOut` — but a bend a cross-section cannot follow is built as a corner
 * rather than as a curve, with a mitred kerb and no pavement wrapping the inside of it. That is what
 * the shape asks for and rarely what anybody meant, so the authoring side says so instead of leaving
 * it to be noticed.
 *
 * `metres` is how far past the radius of its own bend the widest offset reached, and `u` is where.
 */
export interface TightBend {
  metres: number;
  u: number;
}

/**
 * Sweep one edge — the stretch of road between two junctions.
 *
 * Returns the frames and sections it used so the markings pass can reuse them
 * instead of resampling the spline a second time.
 */
export function buildRoadSegment(
  edge: RoadEdge,
  network: RoadNetwork,
  graph: NetworkGraph,
  evaluator: ProfileEvaluator,
  buckets: GeoBuckets,
): SegmentResult | null {
  const spline = network.splines.get(edge.splineId);
  if (!spline || !spline.isValid) return null;
  if (edge.meshUEnd - edge.meshUStart <= 1e-5) return null;

  // Section boundaries must land exactly on a sample, or the profile taper
  // starts a fraction of a metre from where the section says it does.
  const forced = network
    .sectionList(edge.splineId)
    .boundaries()
    .filter((u) => u > edge.meshUStart && u < edge.meshUEnd);

  // And inside the elevation blend, where the surface follows a curve the plan
  // sampler cannot see: it budgets for how the road bends left and right, and the
  // grade is added to the frames afterwards. See `graph/grade.ts`.
  forced.push(...gradeSamplesFor(edge, graph, spline));

  const lay = (findCorners: boolean) => {
    const us = sampleSpline(spline, network.settings.resolution, {
      uStart: edge.meshUStart,
      uEnd: edge.meshUEnd,
      forced,
    });
    const frames = framesFor(spline, us);
    const sections = us.map((u) => evaluator.crossSectionAt(edge.splineId, u));
    flattenCamberIntoJunctions(frames, sections, edge, evaluator);
    // Where this road's footway meets a neighbouring arm's at a sharp angle, each paves only its
    // own side of the line between them. See `clipFootways`.
    const clip = clipFootways(
      edge,
      graph,
      frames,
      sections,
      (u) => frameAt(spline, u),
      (u) => evaluator.crossSectionAt(edge.splineId, u),
      (arm, side, reach) => traceKerb(network, evaluator, arm, side, reach),
      findCorners,
      (arm, side) =>
        pavesBeyondKerb(
          evaluator.crossSectionAt(arm.splineId, arm.trimU),
          (side === 'right') === (arm.dir === 1) ? 1 : -1,
        ),
    );
    return { us, frames, sections: clip.sections, corners: clip.corners };
  };
  let laid = lay(true);
  // The clip line meets the pavement's outer edge between two stations, and a station there is
  // what keeps that corner square rather than cut across.
  if (laid.corners.length > 0) {
    forced.push(...laid.corners);
    laid = lay(false);
  }
  const { us, frames, sections } = laid;
  if (us.length < 2) return null;
  applyJunctionElevation(frames, edge, graph, spline.length);

  // The bend that is tighter than the cross-section is wide is the sweep's own business now: it
  // trims each offset curve where it meets itself and paves the corner, rather than this pulling the
  // offsets in beforehand. Pulling them in worked and looked wrong — fifteen metres of visibly
  // narrowing pavement either side of a corner — for the reason set out in `layOut`.
  sweep(frames, sections, buckets, {
    groundY: network.settings.groundY,
    bendRoundness: network.settings.bendRoundness,
  });

  return { frames, sections, tight: tightestBend(frames, sections) };
}

/**
 * An arm's kerb on one side, from its gate out to `reach` metres along its own spline: the
 * carriageway's edge as the road's own cross-sections put it, a point every `KERB_STEP`.
 */
function traceKerb(
  network: RoadNetwork,
  evaluator: ProfileEvaluator,
  arm: Arm,
  side: 'left' | 'right',
  reach: number,
): Vec2[] {
  // Each kerb is asked for by both roads of its pair and by both passes of each, always to the same
  // length — see `clipFootways` — so it is traced once a build. An arm is rebuilt with its graph, and
  // the evaluator with every build, so neither outlives what it was traced from.
  let byArm = kerbCache.get(evaluator);
  if (!byArm) kerbCache.set(evaluator, (byArm = new WeakMap()));
  let traces = byArm.get(arm);
  if (!traces) byArm.set(arm, (traces = new Map()));
  const key = `${side}:${reach}`;
  const known = traces.get(key);
  if (known) return known;
  const traced = tracedKerb(network, evaluator, arm, side, reach);
  traces.set(key, traced);
  return traced;
}

const kerbCache = new WeakMap<ProfileEvaluator, WeakMap<Arm, Map<string, Vec2[]>>>();

function tracedKerb(
  network: RoadNetwork,
  evaluator: ProfileEvaluator,
  arm: Arm,
  side: 'left' | 'right',
  reach: number,
): Vec2[] {
  const spline = network.splines.get(arm.splineId);
  if (!spline || !spline.isValid) return [];
  const from = spline.uToDistance(arm.trimU);
  const to = clamp(from + arm.dir * reach, 0, spline.length);
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / KERB_STEP));
  // The arm's own right is the spline's where it leaves toward increasing `u`.
  const splineRight = (side === 'right') === (arm.dir === 1);
  const out: Vec2[] = [];
  for (let k = 0; k <= steps; k++) {
    const u = spline.distanceToU(from + ((to - from) * k) / steps);
    const frame = frameAt(spline, u);
    const section = evaluator.crossSectionAt(arm.splineId, u);
    const lateral = splineRight ? section.carriagewayRight : section.carriagewayLeft;
    out.push({ x: frame.position.x + frame.right.x * lateral, z: frame.position.z + frame.right.z * lateral });
  }
  return out;
}

/** How far apart the points of a traced kerb are, m. A kerb is only ever the line two pavements are
 * split along, by both roads alike, so a chord short of a curve moves that line a centimetre or two
 * and opens nothing. */
const KERB_STEP = 2;

/** Distance over which a road's cross-fall eases out before a junction. */
const CAMBER_FLATTEN = 14;

/**
 * Ease the cross-fall to zero as the road reaches a junction.
 *
 * A junction apron is a single flat surface, but a cambered road arrives with
 * its crown up to `MAX_CAMBER_FALL` above its own edges. Butting the two
 * together leaves a lip along the whole gate line, and — more visibly — drops
 * the road's footway below the kerb wrapping the corner, so the pavement steps
 * down and back up as it crosses the junction.
 *
 * Real roads flatten their crown on the approach for exactly this reason, so
 * the fix is also the physically correct one. Because a flat variant of each
 * cross-section is cached alongside the cambered one, easing between them is a
 * per-vertex lerp rather than a rebuild.
 */
/**
 * The worst place the cross-section did not fit the bend, measured as metres of offset past the
 * local radius.
 *
 * Read off the same segment-by-segment turn the sweep's own fold test uses, so the two agree about
 * which bends are tight: a vertex at lateral d on the inside of a bend of radius r traces a curve of
 * radius r − d, and at d > r that curve has folded and been trimmed.
 */
function tightestBend(frames: Frame[], sections: CrossSection[]): TightBend | null {
  let worst: TightBend | null = null;
  for (let i = 1; i < frames.length; i++) {
    const before = frames[i - 1];
    const after = frames[i];
    let turn =
      Math.atan2(after.tangent.z, after.tangent.x) - Math.atan2(before.tangent.z, before.tangent.x);
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const run = after.distance - before.distance;
    if (run <= 1e-6 || Math.abs(turn) < 1e-9) continue;

    const radius = run / Math.abs(turn);
    // Only the inside of the bend can fold, and a positive turn is toward the road's own right.
    let reach = 0;
    for (const vert of sections[i].verts) {
      reach = Math.max(reach, turn > 0 ? vert.l : -vert.l);
    }
    const over = reach - radius;
    if (over > (worst?.metres ?? 0)) worst = { metres: over, u: frames[i].u };
  }
  return worst;
}

function flattenCamberIntoJunctions(
  frames: Frame[],
  sections: CrossSection[],
  edge: RoadEdge,
  evaluator: ProfileEvaluator,
): void {
  const atStart = edge.startJunctionId !== null;
  const atEnd = edge.endJunctionId !== null;
  if (!atStart && !atEnd) return;

  const startDist = frames[0].distance;
  const endDist = frames[frames.length - 1].distance;
  const run = Math.max(1e-6, endDist - startDist);
  const reach = Math.min(CAMBER_FLATTEN, run * 0.5);

  for (let i = 0; i < frames.length; i++) {
    let t = 0;
    if (atStart) t = Math.max(t, 1 - clamp((frames[i].distance - startDist) / reach, 0, 1));
    if (atEnd) t = Math.max(t, 1 - clamp((endDist - frames[i].distance) / reach, 0, 1));
    if (t <= 1e-4) continue;

    const flat = evaluator.crossSectionAt(edge.splineId, frames[i].u, true);
    sections[i] = blendCrossSections(sections[i], flat, smoothstep(t));
  }
}

/**
 * Pull the ends of a segment toward the height of the junctions they meet.
 *
 * A junction surface is flat at the average height of its arms. If the roads
 * kept their own heights right up to the seam, any spline whose height differs
 * from that average would step at the junction edge. Easing over a blend
 * distance turns the step into a grade, which is what a real road does when it
 * approaches an intersection.
 */
/**
 * Where this segment needs extra samples for its grade, if it has one.
 *
 * The step at each end is the difference between the junction's flat height and
 * the height the spline arrives at, which is exactly what the blend has to
 * absorb — and what decides how finely it has to be sampled to stay smooth.
 */
function gradeSamplesFor(edge: RoadEdge, graph: NetworkGraph, spline: RoadSpline): number[] {
  const start = edge.startJunctionId ? findJunction(graph, edge.startJunctionId) : null;
  const end = edge.endJunctionId ? findJunction(graph, edge.endJunctionId) : null;
  if (!start && !end) return [];

  const startDist = spline.uToDistance(edge.meshUStart);
  const endDist = spline.uToDistance(edge.meshUEnd);
  const blend = gradeBlend(Math.max(1e-6, endDist - startDist), spline.length);

  return gradeSamples(
    edge.meshUStart,
    edge.meshUEnd,
    spline.length,
    start ? gateY(start, spline, edge.meshUStart) - spline.pointAt(edge.meshUStart).y : 0,
    end ? gateY(end, spline, edge.meshUEnd) - spline.pointAt(edge.meshUEnd).y : 0,
    blend,
  );
}

function applyJunctionElevation(
  frames: Frame[],
  edge: RoadEdge,
  graph: NetworkGraph,
  splineLength: number,
): void {
  const start = edge.startJunctionId ? findJunction(graph, edge.startJunctionId) : null;
  const end = edge.endJunctionId ? findJunction(graph, edge.endJunctionId) : null;
  if (!start && !end) return;

  const first = frames[0];
  const last = frames[frames.length - 1];
  const startDist = first.distance;
  const endDist = last.distance;
  const runLength = Math.max(1e-6, endDist - startDist);
  const blend = gradeBlend(runLength, splineLength);

  const tilted = Boolean(start?.slope || end?.slope);

  // Through `gradedY`, which the lane layer also calls, because the lanes have to
  // sit on the tarmac this is grading. See `graph/grade.ts`.
  for (const frame of frames) {
    // And tipped across its width to meet a tilted junction's plane, by the plane's slope along
    // this frame's own right — at the gate that is the gate line, which is what the junction's
    // edge lies along. Read before the height is graded, from the frame as the spline put it.
    if (tilted) {
      const right = { x: frame.right.x, z: frame.right.z };
      frame.crossfall = gradedCrossfall(
        frame.distance,
        startDist,
        endDist,
        start ? junctionCrossfall(start, right) : null,
        end ? junctionCrossfall(end, right) : null,
        blend,
      );
    }
    // Eased toward the junction's surface under this frame: a constant for a flat junction, and for
    // a tilted one its plane carried on beyond the gate — so a road that already lies in the plane,
    // which is the one the plane was fitted to, is left exactly where it is. Easing it toward the
    // plane's height at the gate instead would hold it level across the blend and put back the
    // ramps the tilt is there to take away.
    const at = { x: frame.position.x, z: frame.position.z };
    frame.position.y = gradedY(
      frame.position.y,
      frame.distance,
      startDist,
      endDist,
      start ? junctionHeightAt(start, at) : null,
      end ? junctionHeightAt(end, at) : null,
      blend,
    );
  }
}

/** The height a road meets a junction at, at its gate on the spline at `u`. */
function gateY(junction: Junction, spline: RoadSpline, u: number): number {
  if (!junction.slope) return junction.y;
  const p = spline.pointAt(u);
  return junctionHeightAt(junction, { x: p.x, z: p.z });
}

function findJunction(graph: NetworkGraph, id: string): Junction | null {
  return graph.junctions.find((j) => j.id === id) ?? null;
}
