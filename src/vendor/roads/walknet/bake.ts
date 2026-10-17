import { Vector3 } from 'three';
import type { RoadNetwork } from '../model/RoadNetwork';
import type { Arm, Junction, NetworkGraph, RoadEdge } from '../graph/NetworkGraph';
import { footwaysOf } from '../model/Profile';
import { ProfileEvaluator } from '../mesh/ProfileEvaluator';
import { inwardNormals } from '../mesh/JunctionBuilder';
import { ringCornerPath } from '../mesh/RoundaboutBuilder';
import {
  armCrossed,
  crossingReach,
  crossingStaged,
  crossingHeight,
  crossingOffset,
  crossingOn,
  crossingPoint,
  onCarriageway,
  crossingSpace,
  crossingStages,
  crossingWidth,
  placedStageTicks,
  JUNCTION_ARMS,
  PLACED_GROUPS,
  PLACED_TRAFFIC_GROUP,
  type Crossing,
  type PlacedCrossing,
} from '../graph/crossings';
import { add2, dist2, norm2, right2, scale2, sub2, type Vec2 } from '../core/xz';
import {
  measureWalk,
  makeWalk,
  sampleWalk,
  timeCrossing,
  evenStages,
  walkLength,
  type WalkNetwork,
  type WalkNetworkLink,
  type WalkNetworkPath,
  type WalkPoint,
} from './WalkNetwork';

/**
 * Bake the road system into a walk network.
 *
 * The *road* side of the pedestrian seam, and the sibling of `lanenet/bake.ts`:
 * it reads splines, profiles and the graph, and emits nothing but plain data.
 * Neither bake knows the other exists, which is the point — they are two
 * outputs of one road system, not one output in two shapes.
 *
 * ## What it derives, and from where
 *
 * Footway centrelines are read off the same resolved cross-section the mesh is
 * swept from — `ProfileEvaluator` with the graph's pockets — so a pedestrian
 * walks down the middle of the pavement that was actually built, flare, taper
 * and all, rather than down an independent guess at where it went. Crossings
 * come from `crossingOn`, which is where the paint is drawn from, for the same
 * reason. Both were bugs before they were shared: the footway ran onto the road
 * for the last thirty metres of every approach with a turn pocket on it.
 *
 * ## Where it is approximate, and why that is the right place to be
 *
 * The corner between two footways at an ordinary junction is a quadratic fillet
 * through the point where the two footway lines would meet, rather than the
 * kerb return offset inward the way the mesh builds it. Those agree to a few
 * centimetres on an ordinary corner and diverge on a very tight or very shallow
 * one, and the difference buys a pedestrian tracking the kerb a little more
 * closely round a bend nobody is looking at.
 *
 * A roundabout is not that case and does not get the approximation. There is no
 * corner between its arms to turn — the block between two mouths is an arc of
 * the ring, and the fillet's control point lands near the middle of the island,
 * so the pavement went straight across the circulating carriageway. That one
 * takes `ringCornerPath`, which is the same boundary the apron and the kerb are
 * built from. Being cheap about a corner is a judgement; being cheap about
 * whether the pavement is on the road is not.
 *
 * The centrelines and the crossings — the two places an error is visible as
 * someone walking through a wall or stepping out in the wrong place — are taken
 * from shared functions and are exact.
 */

/** Spacing along a baked footway, in metres. */
const SAMPLE = 3;
/** Pavement left between two footway pieces either side of a crossing, m. */
const JOINT = 1;
/** Segments in a corner fillet. */
const CORNER_STEPS = 8;
/** Beyond this, two footways are near enough parallel to just be joined. */
const MAX_FILLET = 60;

export interface WalkBakeOptions {
  /**
   * Signal group per arm of a node.
   *
   * Injected rather than computed, and for a sharper reason than the lane
   * bake's: the group a crossing waits on is the group the *vehicles* on that
   * arm are given, so this has to be the same answer the traffic was baked
   * with. Deriving it a second time here is how a crossing ends up telling
   * people to walk into moving traffic.
   */
  groupsFor(junction: Junction): number[];
}

export function bakeWalkNetwork(
  network: RoadNetwork,
  graph: NetworkGraph,
  options: WalkBakeOptions,
): WalkNetwork {
  return new WalkBake(network, graph, options).run();
}

/** Which end of a path a link leaves from. */
type End = 0 | 1;

/**
 * How long a pedestrian refuge is, along the road, m.
 *
 * Long enough that the two halves of a staged crossing are offset rather than
 * in line, which is what turns a walker to face the traffic they step into, and
 * long enough to clear the two-metre floor every footway piece has to meet.
 */
const REFUGE_LENGTH = 3;

/** How much of a refuge's width is actually stood on, m. See `refuge`. */
const REFUGE_STAND = 1;

interface Landing {
  path: string;
  end: End;
}

class WalkBake {
  private readonly out: WalkNetwork = { paths: [], links: [], nodes: [] };
  /**
   * Footway pieces by edge and side of the spline, in order along it.
   *
   * A list rather than one path because a crossing placed along the edge cuts
   * the pavement in two; an edge with no crossings has a single-entry list. A
   * null entry is a piece that came out too short to walk.
   */
  private readonly byEdge = new Map<string, (WalkNetworkPath | null)[]>();
  private readonly edges: RoadEdge[];
  private readonly road: ProfileEvaluator;
  private nextLink = 0;

  constructor(
    private readonly network: RoadNetwork,
    private readonly graph: NetworkGraph,
    private readonly options: WalkBakeOptions,
  ) {
    this.edges = graph.edges;
    // The same resolver the mesh sweeps from, with the same pockets, so a
    // footway follows the kerb that was actually built.
    this.road = new ProfileEvaluator(network, graph);
  }

  run(): WalkNetwork {
    for (const edge of this.edges) this.emitFootways(edge);
    for (const junction of this.graph.junctions) this.emitJunction(junction);
    for (const crossing of this.graph.placedCrossings) this.emitPlaced(crossing);
    this.attachExits();
    this.prune();
    return this.out;
  }

  // -------------------------------------------------------------------------
  // Crossings placed along a road
  // -------------------------------------------------------------------------

  /**
   * A crossing part-way along a road, and the two joints that carry the
   * pavement past it.
   *
   * The signalised kind gets a node of its own with two groups — the traffic's
   * and the walk's — which is the smallest cycle the clock can express. That is
   * also what makes it work with no new machinery on either side of the seam:
   * the drivers read group 0's aspect and the walkers read the same group's red,
   * exactly as they do at a junction, and the two never have to speak.
   *
   * The unsignalised kind is a zebra: no node, no group, and the crossing is
   * walked by looking. Drivers still stop for anybody standing on it, but that
   * is `Occupancy` doing its job and not a signal.
   */
  private emitPlaced(crossing: PlacedCrossing): void {
    const edge = this.edges.find((e) => e.id === crossing.edgeId);
    if (!edge) return;

    const leftPieces = this.byEdge.get(`${edge.id}:left`) ?? [];
    const rightPieces = this.byEdge.get(`${edge.id}:right`) ?? [];
    const index = this.placedOn(edge).indexOf(crossing);
    if (index < 0) return;

    // The piece before the cut on each side. Its far end is the landing.
    const nearLeft = leftPieces[index];
    const nearRight = rightPieces[index];

    // The pavement continues past the crossing on both sides, whether or not
    // there is anywhere to cross to. Emitted first so a footway piece is never
    // orphaned by a crossing that could not be built.
    this.joint(leftPieces[index], leftPieces[index + 1]);
    this.joint(rightPieces[index], rightPieces[index + 1]);

    if (!nearLeft || !nearRight) return;
    const from: Landing = { path: nearLeft.id, end: 1 };
    const to: Landing = { path: nearRight.id, end: 1 };
    const at = crossing.at;

    // Same shape as a junction arm's: anchored on the two footway ends and
    // bowed through the paint, so the middle of the walk is on the bars even
    // though the landings sit a half-metre to one side of them.
    const points = [
      this.endPoint(from),
      this.onCrossing(at, crossingPoint(at, 0.72)),
      this.onCrossing(at, crossingPoint(at, 0)),
      this.onCrossing(at, crossingPoint(at, -0.72)),
      this.endPoint(to),
    ];

    const placed = evenStages(PLACED_GROUPS, placedStageTicks(crossing));
    // Walked while the road's own group is stopped, which is the other one.
    const timing = crossing.signals
      ? timeCrossing(crossingWidth(at), PLACED_TRAFFIC_GROUP, placed)
      : { walk: 0, clear: 0 };

    if (crossing.signals) {
      this.out.nodes.push({
        id: crossing.id,
        control: 'signals',
        groups: PLACED_GROUPS,
        stages: placed,
      });
    }

    this.link(from, to, points, {
      kind: 'crossing',
      nodeId: crossing.signals ? crossing.id : null,
      space: crossing.id,
      onRoad: carriagewayAlong(at, points),
      group: crossing.signals ? PLACED_TRAFFIC_GROUP : -1,
      walk: timing.walk,
      clear: timing.clear,
      giveWay: true,
    });
  }

  /** The metre of pavement carrying a footway past a crossing cut into it. */
  private joint(before: WalkNetworkPath | null, after: WalkNetworkPath | null): void {
    if (!before || !after) return;
    const from: Landing = { path: before.id, end: 1 };
    const to: Landing = { path: after.id, end: 0 };
    this.link(from, to, [this.endPoint(from), this.endPoint(to)], {
      kind: 'corner',
      nodeId: null,
      space: null,
      onRoad: { from: 0, to: 0 },
      group: -1,
      walk: 0,
      clear: 0,
      giveWay: false,
    });
  }

  // -------------------------------------------------------------------------
  // Footways
  // -------------------------------------------------------------------------

  /**
   * The footways along one edge, cut at every crossing placed on it.
   *
   * A `WalkNetworkLink` joins the *end* of one path to the end of another, so a
   * crossing part-way along a road has nowhere to attach unless the pavement is
   * split there — which is also what the pavement is, topologically: a place two
   * stretches of footway meet a way over the road.
   *
   * The two pieces stop a little short of each other rather than meeting, and a
   * joint link covers the metre between. Meeting exactly would be tidier and the
   * joint would then have no length, no direction and no heading to face along,
   * which shows up as a walker snapping round for a frame as they step over it.
   * A metre of real pavement costs a metre of backtrack for somebody who walked
   * past the crossing and turned round, and nothing else.
   */
  private emitFootways(edge: RoadEdge): void {
    const spline = this.network.splines.get(edge.splineId);
    if (!spline || !spline.isValid) return;

    const lo = Math.min(edge.meshUStart, edge.meshUEnd);
    const hi = Math.max(edge.meshUStart, edge.meshUEnd);
    if (spline.length * (hi - lo) < 2) return;

    const gap = JOINT / 2 / Math.max(spline.length, 1e-6);
    // A node the road runs *through* has no junction surface for the pavement
    // to go round: the arm is not trimmed back, so the two footways meet
    // exactly and the link between them comes out with no length, no direction
    // and no heading to face along — which is the same problem a crossing cut
    // into a footway has, and takes the same answer. Leave the joint, and let a
    // real metre of pavement carry the walk over the seam.
    const head = lo + (this.continues(edge.startJunctionId) ? gap : 0);
    const tail = hi - (this.continues(edge.endJunctionId) ? gap : 0);

    const cuts = this.placedOn(edge);
    const runs: [number, number][] = [];
    let from = head;
    for (const cut of cuts) {
      runs.push([from, cut.u - gap]);
      from = cut.u + gap;
    }
    runs.push([from, tail]);

    for (const side of ['left', 'right'] as const) {
      const pieces = runs.map((run, i) =>
        this.samplePiece(edge, side, run[0], run[1], runs.length > 1 ? i : null),
      );
      this.byEdge.set(`${edge.id}:${side}`, pieces);
    }
  }

  /** A node the road runs through: two arms, and no junction surface. */
  private continues(junctionId: string | null): boolean {
    if (!junctionId) return false;
    const junction = this.graph.junctions.find((j) => j.id === junctionId);
    return junction !== undefined && junction.arms.length < JUNCTION_ARMS;
  }

  /** The crossings placed on an edge, in order along it. */
  private placedOn(edge: RoadEdge): PlacedCrossing[] {
    return this.graph.placedCrossings
      .filter((c) => c.edgeId === edge.id)
      .sort((a, b) => a.u - b.u);
  }

  /** One stretch of footway between two `u`, or null if there is none to walk. */
  private samplePiece(
    edge: RoadEdge,
    side: 'left' | 'right',
    lo: number,
    hi: number,
    piece: number | null,
  ): WalkNetworkPath | null {
    const spline = this.network.splines.get(edge.splineId)!;
    const length = spline.length * (hi - lo);
    if (length < 2) return null;

    const steps = Math.max(1, Math.ceil(length / SAMPLE));
    const points: WalkPoint[] = [];
    let width = 0;

    for (let i = 0; i <= steps; i++) {
      const u = lo + ((hi - lo) * i) / steps;
      // Resolved per sample rather than once for the edge: the flare of a
      // turn pocket and the taper of a section change both move the kerb
      // along the road, and a footway that ignores them walks into traffic
      // for the last stretch of every approach.
      const footway = footwaysOf(this.road.crossSectionAt(edge.splineId, u)).find(
        (f) => f.side === side,
      );
      // The pavement runs out part-way along. Keep what there is of it.
      if (!footway) break;
      width = Math.max(width, footway.width);

      const p = spline.pointAt(u, _point);
      const t = spline.tangentAt(u, _tangent);
      const across = right2({ x: t.x, z: t.z });
      points.push({
        x: p.x + across.x * footway.lateral,
        y: p.y + footway.height,
        z: p.z + across.z * footway.lateral,
      });
    }

    if (points.length < 2) return null;
    const path: WalkNetworkPath = {
      id: `${edge.id}:w${side === 'left' ? 'L' : 'R'}${piece === null ? '' : `:${piece}`}`,
      ...makeWalk(points),
      width,
      exitsAtStart: [],
      exitsAtEnd: [],
    };
    if (walkLength(path) < 2) return null;
    this.out.paths.push(path);
    return path;
  }

  // -------------------------------------------------------------------------
  // Junctions
  // -------------------------------------------------------------------------

  private emitJunction(junction: Junction): void {
    const arms = junction.arms;
    if (arms.length < 2) return;

    const groups = this.options.groupsFor(junction);
    const signalised = junction.control === 'signals';
    const count = signalised ? Math.max(1, new Set(groups).size) : 0;
    // The same stages the lane bake runs the traffic on, from the same function.
    const stages = crossingStages(junction, groups, count);
    this.out.nodes.push({
      id: junction.id,
      control: junction.control,
      groups: count,
      stages,
    });

    // Across each arm: the twelve metres of carriageway that is a pedestrian's
    // whole problem with a junction.
    for (let i = 0; i < arms.length; i++) {
      if (!armCrossed(junction, arms[i])) continue;
      const left = this.landing(junction, arms[i], 'left');
      const right = this.landing(junction, arms[i], 'right');
      if (!left || !right) continue;

      const at = crossingOn(junction, arms[i]);
      const from = this.endPoint(left);
      const to = this.endPoint(right);
      // Anchored on the footway ends so nobody steps out of thin air, but bowed
      // through the painted crossing so they walk over the bars rather than
      // beside them.
      //
      // `crossingPoint` runs +1 at the arm's left kerb to -1 at its right, so
      // the interior points count *down* to match `left` -> `right`. Running
      // them the other way still produces a path between the right two kerbs
      // and still looks plausible in a screenshot, but it is a zigzag: walkers
      // cross, come back, and cross again, spending twice as long on the
      // carriageway as the crossing is wide. `crossings are very nearly
      // straight` in the tests is what keeps that from coming back.
      const points = [
        from,
        this.onCrossing(at, crossingPoint(at, 0.72)),
        this.onCrossing(at, crossingPoint(at, 0)),
        this.onCrossing(at, crossingPoint(at, -0.72)),
        to,
      ];

      // Its own light, running the length of the red on the traffic it crosses,
      // with a clearance sized to how far there is to go. Both worked out here,
      // once, rather than by every walker at the kerb.
      //
      // Sized to the carriageway rather than to the whole link: the couple of
      // metres at each end are footway, and somebody standing on one of those
      // is on the pavement and out of it. `CLEARANCE_PACE` is what covers the
      // step off the near landing — it is slower than anybody in the crowd
      // actually walks, which is the point of setting it low.
      //
      // A junction running one group never stops anybody, so there is no red
      // for a crossing to sit in and no light worth showing: those are left
      // unsignalised and walked by looking, which is what they are. Claiming a
      // group there would hold every walker at the kerb for ever waiting for a
      // walk that cannot come.
      const group = signalised && count > 1 ? (groups[i] ?? -1) : -1;
      const space = crossingSpace(junction, i);

      // A crossing wide enough to have been given a refuge is walked in two
      // goes, waiting on the island between them — which is the whole reason
      // the stage that has to cover it is half as long. Emitted as two links
      // through a short path laid along the median, so a walker who has only
      // made it half way is standing somewhere, and the second half is a
      // decision they take at the kerb of it like any other crossing.
      //
      // Both halves keep the *one* name. Claiming a crossing in pieces so a
      // driver can take the piece nobody is on was tried and measured: halves
      // put cars within half a metre of somebody. What makes the refuge safe is
      // not that the claim is divided but that the island is not road — a
      // walker waiting there is off the carriageway and holding nobody up, the
      // same way somebody standing on the footway at either end is.
      const refuge = crossingStaged(junction, arms[i]) ? this.refuge(junction, arms[i], i) : null;
      if (refuge) {
        const half = crossingReach(junction, arms[i]);
        const timing = group >= 0 ? timeCrossing(half, group, stages) : { walk: 0, clear: 0 };
        const near = [from, this.onCrossing(at, crossingPoint(at, 0.72)), this.endPoint({ path: refuge, end: 0 })];
        const far = [this.endPoint({ path: refuge, end: 1 }), this.onCrossing(at, crossingPoint(at, -0.72)), to];
        for (const [a, b, pts] of [
          [left, { path: refuge, end: 0 as const }, near],
          [{ path: refuge, end: 1 as const }, right, far],
        ] as const) {
          this.link(a, b, pts, {
            kind: 'crossing',
            nodeId: junction.id,
            space,
            onRoad: carriagewayAlong(at, pts, arms[i].median / 2),
            group,
            walk: timing.walk,
            clear: timing.clear,
            giveWay: true,
          });
        }
        continue;
      }

      const timing =
        group >= 0 ? timeCrossing(crossingWidth(at), group, stages) : { walk: 0, clear: 0 };

      this.link(left, right, points, {
        kind: 'crossing',
        nodeId: junction.id,
        space,
        onRoad: carriagewayAlong(at, points),
        group,
        walk: timing.walk,
        clear: timing.clear,
        // Signalised or not, a crossing is somewhere you look first. At a
        // signal the phase does most of the work and this is the rest of it.
        giveWay: true,
      });
    }

    // Round each corner, in heading order. Two arms in line is a road
    // continuing, and the same rule joins its footways end to end — both of
    // them. `arms[i].right` to `arms[next].left` names a different pair each
    // time round even with only two arms: the two sides of the road, not the
    // same side twice. Stopping after the first left the far pavement joined to
    // nothing, and the crossings that used to be emitted here were all that
    // held the two halves of the network together.
    for (let i = 0; i < arms.length; i++) {
      const next = (i + 1) % arms.length;
      const a = this.landing(junction, arms[i], 'right');
      const b = this.landing(junction, arms[next], 'left');
      if (!a || !b) continue;

      this.link(a, b, this.corner(a, b, junction, arms[i], arms[next]), {
        onRoad: { from: 0, to: 0 },
        kind: 'corner',
        nodeId: null,
        space: null,
        group: -1,
        walk: 0,
        clear: 0,
        giveWay: false,
      });
    }
  }

  /**
   * The footway on one side of an arm, looking outward from the node.
   *
   * An arm's left and right are not the spline's: a road leaving the node
   * toward decreasing `u` has the two swapped, and the end of the footway
   * nearest the node is its far end rather than its start. Getting this
   * backwards joins a corner to the footway on the opposite side of the road,
   * which reads as a crossing nobody asked for.
   */
  private landing(junction: Junction, arm: Arm, side: 'left' | 'right'): Landing | null {
    const outward = arm.dir === 1;
    const splineSide = (side === 'right') === outward ? 'right' : 'left';
    const edge = this.edges.find(
      (e) =>
        e.splineId === arm.splineId &&
        (outward ? e.startJunctionId : e.endJunctionId) === junction.id,
    );
    if (!edge) return null;

    // The piece of the footway that reaches the node: the first one when the
    // road leaves toward increasing `u`, the last one when it leaves the other
    // way. Only ever more than one piece when a crossing has been placed along
    // the edge.
    const pieces = this.byEdge.get(`${edge.id}:${splineSide}`);
    const path = outward ? pieces?.[0] : pieces?.[pieces.length - 1];
    if (!path) return null;
    return { path: path.id, end: outward ? 0 : 1 };
  }

  /**
   * The pavement from one arm's footway round to the next arm's.
   *
   * A roundabout does not turn a corner between its arms — it goes *round* one,
   * and the block between two mouths can be most of a quadrant of the ring. The
   * fillet below assumes a corner and finds its control point where the two
   * arms' edges would meet if they ran on; at a roundabout those two lines meet
   * near the middle of the island, so the curve bulged inward and the pavement
   * ran straight across the circulating carriageway. Measured on a three-arm
   * roundabout with a 12 m outer radius, the corner links passed within 11 m of
   * the centre with both ends out at 16 m: people walked over the ring for
   * twenty seconds at a time, which is what this looked like from the outside.
   *
   * So a roundabout's corner follows the same boundary the apron and the kerb
   * are built from, offset out to where the two footway ends already are. Same
   * curve, one derivation — an independently reconstructed ring would be a
   * second answer to bow away from the first between samples, which is the very
   * thing `ringCornerPath` was made the single source of truth to avoid.
   */
  private corner(a: Landing, b: Landing, junction: Junction, armA: Arm, armB: Arm): WalkPoint[] {
    const ring = junction.roundabout;
    if (!ring) return this.fillet(a, b, armA, armB);

    const kerb = ringCornerPath(junction, ring, armA, armB);
    const from = this.endPoint(a);
    const to = this.endPoint(b);
    if (kerb.length < 2) return [from, to];

    // Out to the footway, by however far each end already is from the kerb
    // line. Taking it from the landings rather than from the profile is what
    // pins the two ends exactly where the straight pavements finish, so the
    // corner meets them without a step.
    const normals = inwardNormals(
      kerb,
      right2(armA.gateHeading),
      scale2(right2(armB.gateHeading), -1),
    );
    const offA = Math.sqrt(dist2(kerb[0], from));
    const offB = Math.sqrt(dist2(kerb[kerb.length - 1], to));

    const out: WalkPoint[] = [];
    for (let i = 0; i < kerb.length; i++) {
      const t = i / (kerb.length - 1);
      const p = add2(kerb[i], scale2(normals[i], offA + (offB - offA) * t));
      out.push({ x: p.x, y: from.y + (to.y - from.y) * t, z: p.z });
    }
    out[0] = from;
    out[out.length - 1] = to;
    return out;
  }

  /**
   * A quadratic fillet between two footway ends.
   *
   * The control point is where the two footway lines would meet if they ran on,
   * which is the corner they are turning. When they are near enough parallel
   * for that to be far away or behind them — two arms in line, a shallow wye —
   * the answer is a straight join, which is also what the pavement does there.
   */
  private fillet(a: Landing, b: Landing, armA: Arm, armB: Arm): WalkPoint[] {
    const from = this.endPoint(a);
    const to = this.endPoint(b);
    const corner = meet(
      { x: from.x, z: from.z },
      armA.gateHeading,
      { x: to.x, z: to.z },
      armB.gateHeading,
    );
    if (!corner || dist2({ x: from.x, z: from.z }, corner) > MAX_FILLET) return [from, to];

    const out: WalkPoint[] = [];
    for (let i = 0; i <= CORNER_STEPS; i++) {
      const t = i / CORNER_STEPS;
      const s = 1 - t;
      out.push({
        x: s * s * from.x + 2 * s * t * corner.x + t * t * to.x,
        // Blended straight rather than through the control point, which has no
        // height of its own: borrowing one from either end tilts the corner.
        y: from.y + (to.y - from.y) * t,
        z: s * s * from.z + 2 * s * t * corner.z + t * t * to.z,
      });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Plumbing
  // -------------------------------------------------------------------------

  /**
   * The island a staged crossing waits on, as a short path along the median.
   *
   * Laid *along* the road rather than across it, so the two halves meet it at
   * opposite ends and a walker crosses, turns, walks the length of the island
   * and crosses again. That is a staggered crossing, which is what a refuge on
   * a divided road actually is, and the stagger is not decoration: it turns the
   * walker to face the traffic they are about to step into.
   *
   * Returns null when the island comes out too short to be a path at all, and
   * then the crossing stays a single link — the same fallback as any other
   * footway piece that measures under two metres. Better a long crossing than
   * one that has been shortened on paper and not on the ground.
   */
  private refuge(junction: Junction, arm: Arm, index: number): string | null {
    const at = crossingOn(junction, arm);
    const half = REFUGE_LENGTH / 2;
    const points = [
      this.onCrossing(at, add2(at.centre, scale2(at.inward, half))),
      this.onCrossing(at, add2(at.centre, scale2(at.inward, -half))),
    ];
    const path: WalkNetworkPath = {
      id: `${junction.id}:refuge${index}`,
      ...makeWalk(points),
      // The strip actually stood on, not the whole island: a refuge is kept
      // clear of both its edges, because the edges are where the wing mirrors
      // are. Given the median's full width instead, walkers spread across it
      // and shuffle sideways faster than anybody walks — 2.8 m/s of it on a
      // three-metre island, which `never jumps anybody from one place to
      // another` is there to catch.
      width: Math.min(Math.max(arm.median, 0), REFUGE_STAND),
      exitsAtStart: [],
      exitsAtEnd: [],
    };
    if (walkLength(path) < 2) return null;
    this.out.paths.push(path);
    return path.id;
  }

  private endPoint(landing: Landing): WalkPoint {
    const path = this.out.paths.find((p) => p.id === landing.path)!;
    return landing.end === 0 ? path.points[0] : path.points[path.points.length - 1];
  }

  /** A point on a crossing, at the surface under it — which across a tilted junction's arm tips. */
  private onCrossing(at: Crossing, p: Vec2): WalkPoint {
    return this.lift({ ...p, y: crossingHeight(at, p) });
  }

  private lift(p: { x: number; z: number; y: number }): WalkPoint {
    // Crossings are painted on the carriageway, so they sit at the road's
    // height rather than the kerb's. A hair above it, to clear the paint.
    return { x: p.x, y: p.y + 0.02, z: p.z };
  }

  private link(
    from: Landing,
    to: Landing,
    points: WalkPoint[],
    rest: Pick<
      WalkNetworkLink,
      'kind' | 'nodeId' | 'group' | 'giveWay' | 'space' | 'onRoad' | 'walk' | 'clear'
    >,
  ): void {
    if (points.length < 2) return;
    const link: WalkNetworkLink = {
      id: `w${this.nextLink++}`,
      from: from.path,
      fromEnd: from.end,
      to: to.path,
      toEnd: to.end,
      ...makeWalk(points),
      distances: measureWalk(points),
      ...rest,
    };
    if (walkLength(link) < 0.2) return;
    this.out.links.push(link);
  }

  /** Both ends of a link are exits, because a footway is walked either way. */
  private attachExits(): void {
    const byId = new Map(this.out.paths.map((p) => [p.id, p]));
    for (const path of this.out.paths) {
      path.exitsAtStart = [];
      path.exitsAtEnd = [];
    }
    for (const link of this.out.links) {
      const from = byId.get(link.from);
      const to = byId.get(link.to);
      if (!from || !to) continue;
      (link.fromEnd === 0 ? from.exitsAtStart : from.exitsAtEnd).push(link.id);
      (link.toEnd === 0 ? to.exitsAtStart : to.exitsAtEnd).push(link.id);
    }
  }

  /** Drop footways nothing connects to: a stub nobody can reach or leave. */
  private prune(): void {
    const doomed = new Set(
      this.out.paths
        .filter((p) => p.exitsAtStart.length === 0 && p.exitsAtEnd.length === 0)
        .map((p) => p.id),
    );
    if (doomed.size === 0) return;
    this.out.paths = this.out.paths.filter((p) => !doomed.has(p.id));
  }
}

/**
 * Where two lines meet, each given by a point and a direction.
 *
 * Null when they are parallel enough that the answer is meaningless, which the
 * caller reads as "these two footways do not turn a corner, they continue".
 */
function meet(pa: Vec2, da: Vec2, pb: Vec2, db: Vec2): Vec2 | null {
  const a = norm2(da);
  const b = norm2(db);
  const denominator = a.x * b.z - a.z * b.x;
  if (Math.abs(denominator) < 1e-3) return null;

  const delta = sub2(pb, pa);
  const t = (delta.x * b.z - delta.z * b.x) / denominator;
  return add2(pa, scale2(a, t));
}

const _point = new Vector3();
const _tangent = new Vector3();

/** How finely the crossing is walked to find where the road starts and stops. */
const SPAN_STEP = 0.2;

/**
 * The stretch of a crossing that is carriageway, as distances along the link.
 *
 * Found by walking it rather than by arithmetic on the widths, because the link
 * is anchored on the two footway ends and bowed through the paint between them:
 * where it leaves the road is a property of that shape, not of the numbers it
 * was built from.
 */
function carriagewayAlong(
  at: Crossing,
  points: WalkPoint[],
  refuge = 0,
): { from: number; to: number } {
  const path = makeWalk(points);
  const total = walkLength(path);
  let from = Infinity;
  let to = -Infinity;

  for (let d = 0; d <= total; d += SPAN_STEP) {
    const { position } = sampleWalk(path, d);
    const across = crossingOffset(at, position.x, position.z);
    // The island in the middle of a staged crossing is not road, any more than
    // the footway at either end is. Somebody standing on it is waiting, not
    // holding a driver up, and that difference is the whole point of it.
    if (Math.abs(across) < refuge) continue;
    if (!onCarriageway(at, across)) continue;
    from = Math.min(from, d);
    to = Math.max(to, d);
  }
  return from > to ? { from: 0, to: 0 } : { from, to };
}
