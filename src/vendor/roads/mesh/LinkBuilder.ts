import { Vector3 } from 'three';
import { GRADE_DROP, type CrossSection, type SectionVertex } from '../model/Profile';
import type { Junction, NetworkGraph, RoadEdge } from '../graph/NetworkGraph';
import { JUNCTION_ARMS } from '../graph/crossings';
import { bucket, type GeoBuckets } from './GeoBuilder';
import { localToWorld, type Frame } from './frames';
import { carries } from './sweep';
import type { SegmentResult } from './RoadSegmentBuilder';

/**
 * The short stretch of road between two road ends that meet.
 *
 * Two splines whose tips come within the graph's endpoint tolerance already
 * form a node, and everything derived from the graph treats it as one road: the
 * lanes join, the pavement runs past, traffic drives through and — since a node
 * with two arms is a road continuing rather than a junction — nothing is
 * crossed there. The one thing that did not follow was the tarmac. Each road is
 * swept between its own trimmed extents, and neither owns the ground between
 * them, so a pair of ends left a metre apart left a metre of grass with cars
 * driving over it.
 *
 * This is not the junction builder with a lower arm count, and deliberately is
 * not. A junction paves an apron: one flat surface at one height, the
 * approaches' camber eased out into it, a kerb walked round its boundary. That
 * is right where three roads meet and wrong here, where what is wanted is a
 * road that keeps going — its crown, its kerbs, its footways and its verges
 * carrying straight across.
 *
 * ## Built from the gate rings the roads produced, not from the splines
 *
 * The obvious implementation resolves each gate from its spline again. It is
 * also wrong, and wrong in a way that shows: by the time a segment reaches a
 * node its cross-section has had the camber eased out of it and its centreline
 * pulled toward the node's height, so a ring computed fresh from the profile
 * sits a couple of centimetres off the ring the road actually ends on, and the
 * link meets it in a lip along the whole seam. Taking the rings the segments
 * already emitted makes the join exact by construction rather than by keeping
 * two derivations in step.
 *
 * ## Both ends turned to face the same way, once
 *
 * A road can be drawn toward its join or away from it, so a gate's frame points
 * along the link or against it depending only on which end the user started
 * from. Every step downstream would otherwise need to know: which vertex of one
 * ring meets which of the other, which way round the quads wind, which side a
 * lane line is on. Turning the gate to face along the link — and mirroring its
 * cross-section to match, which the fixed symmetric vertex layout makes a
 * reversal — settles all of that once, and leaves a pair that the ordinary
 * sweep and marking code can read as two frames of one road.
 */

/** Nearer than this, the two ends already meet and there is nothing to pave. */
const TOUCHING = 0.01;

export interface LinkOptions {
  groundY: number;
}

/** One end of a road, turned to face along the link. */
export interface LinkGate {
  frame: Frame;
  section: CrossSection;
  splineId: string;
  /** Where on that spline the gate is, for asking about profiles and flares. */
  u: number;
  /** Whether facing along the link meant turning this end round. */
  mirrored: boolean;
}

/** A paved link, handed back so the markings pass can follow it. */
export interface Link {
  junctionId: string;
  from: LinkGate;
  to: LinkGate;
}

/**
 * Pave the gap at every node where two roads meet end to end.
 *
 * `segments` is what `buildRoadSegment` returned for each edge, keyed by edge
 * id. An edge with no entry — too short to sweep — has no gate to join.
 */
export function buildLinks(
  graph: NetworkGraph,
  segments: Map<string, SegmentResult>,
  buckets: GeoBuckets,
  options: LinkOptions,
): Link[] {
  const built: Link[] = [];
  for (const junction of graph.junctions) {
    if (junction.arms.length !== JUNCTION_ARMS - 1) continue;
    const link = linkAt(junction, graph, segments);
    if (!link) continue;
    emitSurface(link, buckets, options);
    built.push(link);
  }
  return built;
}

/**
 * The major road's run across a priority junction, for the markings pass only.
 *
 * A junction apron carries no lane markings, and at every other control that is
 * right: the box is where traffic waits or crosses, and painting lines through
 * it would be telling drivers to stay in a lane they are in the middle of
 * leaving. A priority junction is the exception, because the road running
 * through it is not stopping — it does not know the side road is there. Leaving
 * its box bare, now that the stop line has correctly gone too, is what puts a
 * blank patch of tarmac in the middle of a trunk road: nineteen metres of it on
 * the forecourt fixture.
 *
 * Markings only. The apron is already paved by the junction builder, so this
 * asks for the same pair of gates a two-arm node would be linked by and stripes
 * between them without emitting a surface.
 */
export function majorRuns(
  graph: NetworkGraph,
  segments: Map<string, SegmentResult>,
): Link[] {
  const out: Link[] = [];
  for (const junction of graph.junctions) {
    if (junction.control !== 'priority') continue;
    // Exactly two, by construction — `majorArms` picks the most nearly opposite
    // pair — but read rather than assumed, because a node that somehow has one
    // or three has no through road to paint and is better left bare.
    const major = junction.arms.filter((arm) => arm.priority);
    if (major.length !== 2) continue;
    const run = spanning(junction, major[0], major[1], graph, segments);
    if (run) out.push(run);
  }
  return out;
}

/** The pair of gates at a two-arm node, both facing along the link. */
function linkAt(
  junction: Junction,
  graph: NetworkGraph,
  segments: Map<string, SegmentResult>,
): Link | null {
  return spanning(junction, junction.arms[0], junction.arms[1], graph, segments);
}

/** Two arms of a node, gated and turned to face each other. */
function spanning(
  junction: Junction,
  first: Junction['arms'][number],
  second: Junction['arms'][number],
  graph: NetworkGraph,
  segments: Map<string, SegmentResult>,
): Link | null {
  const a = gateOf(junction, first, graph, segments);
  const b = gateOf(junction, second, graph, segments);
  if (!a || !b) return null;

  const gap = Math.hypot(
    b.frame.position.x - a.frame.position.x,
    b.frame.position.z - a.frame.position.z,
  );
  // Ends that already touch have nothing between them: one dragged onto
  // another by the editor's snap, or a loop closing on itself, whose two arms
  // are the same point on the same spline and measure exactly zero apart. An
  // early-out rather than a correctness guard — every band of a zero-length
  // link fails the fold test below anyway, since none of them advances — but it
  // says so plainly, and it is the common case.
  if (gap < TOUCHING) return null;

  const travel = _travel
    .set(b.frame.position.x - a.frame.position.x, 0, b.frame.position.z - a.frame.position.z)
    .normalize();

  const from = facing(a, travel);
  const to = facing(b, travel);
  // The link's own length, so a dashed line keeps its phase across it and the
  // road texture does not jump.
  to.frame.distance = from.frame.distance + gap;
  return { junctionId: junction.id, from, to };
}

/** One end of a road, as the segment builder left it. */
interface RawGate {
  frame: Frame;
  section: CrossSection;
  splineId: string;
  u: number;
}

/**
 * The ring the road on this arm actually ends on.
 *
 * Which end of the edge that is follows from the arm's direction, the same way
 * the graph's own arm-to-edge lookup does it: an arm running away toward
 * increasing `u` leaves from the edge's start, and the other from its end. A
 * road closed into a loop has both arms on one edge and picks a different end
 * for each, which is right — its seam is a link like any other, and one whose
 * two ends coincide.
 */
function gateOf(
  junction: Junction,
  arm: Junction['arms'][number],
  graph: NetworkGraph,
  segments: Map<string, SegmentResult>,
): RawGate | null {
  const edge = graph.edges.find(
    (e: RoadEdge) =>
      e.splineId === arm.splineId &&
      (arm.dir === 1 ? e.startJunctionId : e.endJunctionId) === junction.id,
  );
  const segment = edge ? segments.get(edge.id) : undefined;
  if (!segment || segment.frames.length === 0) return null;

  const at = arm.dir === 1 ? 0 : segment.frames.length - 1;
  return {
    frame: segment.frames[at],
    section: segment.sections[at],
    splineId: arm.splineId,
    u: segment.frames[at].u,
  };
}

/** Turn a gate to face along the link, mirroring its section if it has to. */
function facing(gate: RawGate, travel: Vector3): LinkGate {
  const along = gate.frame.tangent.x * travel.x + gate.frame.tangent.z * travel.z >= 0;
  if (along) return { ...gate, mirrored: false };

  const frame: Frame = {
    u: gate.frame.u,
    distance: gate.frame.distance,
    position: gate.frame.position.clone(),
    tangent: gate.frame.tangent.clone().negate(),
    right: gate.frame.right.clone().negate(),
    // Unchanged: turning about the vertical leaves which way is up alone, and
    // it is what keeps the mirrored basis right-handed.
    up: gate.frame.up.clone(),
    // A rise to the right is a fall to the right once the road is read the other way.
    ...(gate.frame.crossfall ? { crossfall: -gate.frame.crossfall } : {}),
  };
  return { ...gate, frame, section: mirror(gate.section), mirrored: true };
}

/**
 * A cross-section read from the other end.
 *
 * The vertex layout is fixed and laid out left to right, so its mirror is its
 * reverse with every lateral negated. Paired with a frame whose `right` has
 * also been negated, every vertex lands back exactly where the road put it —
 * which is the whole point, since the link has to meet that road with no lip.
 */
function mirror(section: CrossSection): CrossSection {
  const last = section.verts.length - 1;
  const verts: SectionVertex[] = section.verts
    .map((_, i) => section.verts[last - i])
    .map((v) => ({ ...v, l: -v.l }));
  return {
    verts,
    // Swapped as well as remapped. A strip names its two edges left to right,
    // and reversing the layout turns its left edge into its right one, so
    // carrying `a` to `last - a` alone leaves every strip running backwards and
    // the whole section facing the ground.
    strips: section.strips.map((s) => ({ a: last - s.b, b: last - s.a, mat: s.mat })),
    // Negated as well as swapped, which is what makes them describe the same road the mirrored
    // vertices do. Swapping alone reads right for left and leaves the sign of the old side, so a
    // symmetric profile came out as [+4, -4] — an interval inside out — and a road with one lane
    // one way and three the other came out as [+11, -4], neither end of its own carriageway. It
    // stayed invisible while nothing read these on a mirrored gate; the first thing that did was
    // the paint clamp, which then held every line at that end of the link to the centre.
    edgeLeft: -section.edgeRight,
    edgeRight: -section.edgeLeft,
    carriagewayLeft: -section.carriagewayRight,
    carriagewayRight: -section.carriagewayLeft,
    // Not mirrored: a thickness has no side to be on.
    underside: section.underside,
  };
}

/**
 * Loft one gate ring onto the other, strip for strip.
 *
 * Both ends face the same way by now, so this is the ordinary sweep between two
 * frames — pair index for index, wind left-to-right against travel — with one
 * addition it needs and a road does not.
 */
function emitSurface(link: Link, buckets: GeoBuckets, options: LinkOptions): void {
  const { from, to } = link;
  const ground = { y: options.groundY - GRADE_DROP };
  const ringA = ringOf(from, ground);
  const ringB = ringOf(to, ground);
  const travel = _travel
    .set(to.frame.position.x - from.frame.position.x, 0, to.frame.position.z - from.frame.position.z)
    .normalize();

  for (const strip of from.section.strips) {
    // Both ends have to carry it. A link joins two road ends, which name their own profiles and
    // can therefore disagree about whether there is a verge — and lofting one end's grass onto an
    // end that has none would put a panel of it in the gap between two roads, half of it hanging
    // over nothing. The junctions answer this the same way, gating their kerb ribbon on both arms
    // wanting one.
    if (!carries(to.section, strip)) continue;
    if (collapsed(from.section, to.section, strip.a, strip.b)) continue;
    const pa = ringA[strip.a];
    const pb = ringA[strip.b];
    const qa = ringB[strip.a];
    const qb = ringB[strip.b];
    if (folds(pa, qa, travel) || folds(pb, qb, travel)) continue;

    const gb = bucket(buckets, strip.mat);
    _tan.subVectors(pb, pa);
    if (_tan.lengthSq() < 1e-12) _tan.copy(from.frame.right);
    else _tan.normalize();

    const uvA = from.section.verts[strip.a].uv;
    const uvB = from.section.verts[strip.b].uv;
    const near = from.frame.distance;
    const far = to.frame.distance;
    const ia = gb.vertex(pa.x, pa.y, pa.z, uvA, near, _tan.x, _tan.y, _tan.z, 1);
    const ib = gb.vertex(pb.x, pb.y, pb.z, uvB, near, _tan.x, _tan.y, _tan.z, 1);
    const ja = gb.vertex(qa.x, qa.y, qa.z, uvA, far, _tan.x, _tan.y, _tan.z, 1);
    const jb = gb.vertex(qb.x, qb.y, qb.z, uvB, far, _tan.x, _tan.y, _tan.z, 1);

    gb.quad(ia, ib, jb, ja);
  }
}

/**
 * Whether one edge of a band runs backwards across the link.
 *
 * Two ends that meet at an angle have their rings turned relative to each
 * other, and the further a vertex sits from the centreline the further that
 * turn carries it — so on the inside of a bend the outer kerb and verge of one
 * road end up *behind* the other's, and a quad joining them folds over on
 * itself. Nothing can be lofted between them that is not inside out: over a
 * metre of gap a sixteen-metre-wide ribbon cannot swing round, and the two
 * roads have already overlapped each other there anyway. Leaving the band out
 * turns that into a notch in the verge, which is a thing you can see and fix,
 * rather than a back-facing surface, which is a hole that also lights wrong.
 *
 * Measured on two roads joined 1.4 m apart: nothing dropped up to five degrees
 * between them, 0.8 m2 of verge at ten, and the carriageway itself intact past
 * thirty. Left in, thirty degrees produced 15 m2 of surface facing the ground.
 */
function folds(from: Vector3, to: Vector3, travel: Vector3): boolean {
  return (to.x - from.x) * travel.x + (to.z - from.z) * travel.z <= 0;
}

/** Every vertex of a gate's cross-section, in world space. */
function ringOf(gate: LinkGate, ground: { y: number }): Vector3[] {
  return gate.section.verts.map((v: SectionVertex) =>
    localToWorld(gate.frame, v.l, v.h, new Vector3(), v.ground ? ground : undefined),
  );
}

/**
 * Whether a strip has no width at either end, so the feature it stands for is
 * switched off on both roads.
 *
 * A strip collapsed on one side only is kept, and becomes the taper that grows
 * a kerb and a footway out of a road that had none — the same thing a section
 * transition does along a road, happening across a join instead.
 */
function collapsed(a: CrossSection, b: CrossSection, ia: number, ib: number): boolean {
  return flat(a.verts[ia], a.verts[ib]) && flat(b.verts[ia], b.verts[ib]);
}

const flat = (a: SectionVertex, b: SectionVertex): boolean =>
  Math.abs(a.l - b.l) <= 1e-4 &&
  Math.abs(a.h - b.h) <= 1e-4 &&
  Boolean(a.ground) === Boolean(b.ground);

const _travel = new Vector3();
const _tan = new Vector3();
