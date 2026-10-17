/**
 * The road network built flat, in chart metres, one piece at a time: every edge (a stretch of road
 * between junctions) and every junction gets its own geometry buckets, so each piece can be kept
 * once by its centre (the seam rule, DESIGN §15.3) and routed into the chunk it belongs to.
 *
 * This is the bucket-level pipeline of the road generator (`RoadMeshBuilder.buildInto` without
 * its scene graph): graph → profile evaluator → segments and their paint → junctions → links.
 * Nothing here touches the DOM, so it runs in Node and in a Worker.
 *
 * Two economies:
 * - **Halo copies are not meshed.** The network extends past the seam so that the pieces either
 *   side of it see the same neighbourhood, but only the copy whose centre lies in
 *   [0, CIRCUMFERENCE) is kept, so the other is never built.
 * - **Repeated pieces are built once.** A grid repeats the same crossing over and over: same
 *   arms, same widths, same trims, only the position differs, and the same block-long stretch of
 *   road between two such crossings. Junctions are keyed by everything the junction builder reads
 *   (relative to the junction's centre), edges by their profile, direction, length and the keys of
 *   the junctions at their two ends; a piece whose key has been built before is that geometry
 *   moved. The one thing this changes is where a dashed line's dashes fall: the road generator
 *   phases them from the start of the spline, a moved edge keeps the phase of the one it copies,
 *   so dashes restart at each junction instead of running on through it.
 */
import { CIRCUMFERENCE } from '../chart';
import { NetworkGraph, type GraphBuildOptions, type Junction, type RoadEdge } from '../../vendor/roads/graph/NetworkGraph';
import type { RoadSpline } from '../../vendor/roads/model/RoadSpline';
import type { RoadNetwork } from '../../vendor/roads/model/RoadNetwork';
import type { MaterialKey } from '../../vendor/roads/model/Profile';
import { newBuckets, type GeoBuckets } from '../../vendor/roads/mesh/GeoBuilder';
import { ProfileEvaluator } from '../../vendor/roads/mesh/ProfileEvaluator';
import { buildRoadSegment, type SegmentResult } from '../../vendor/roads/mesh/RoadSegmentBuilder';
import { buildEdgeMarkings, buildLinkMarkings } from '../../vendor/roads/mesh/Markings';
import { buildJunction } from '../../vendor/roads/mesh/JunctionBuilder';
import { buildLinks } from '../../vendor/roads/mesh/LinkBuilder';

/** Graph options for the city: the cluster radius the road generator uses, and no turn pockets. */
export const CITY_GRAPH_OPTIONS: GraphBuildOptions = {
  clusterRadius: 4,
  // Pockets flare every approach that has more kinds of turn than lanes, which on a grid is every
  // street: the kerbs would wiggle at every junction. The city's roads keep their width.
  turnPockets: false,
};

export interface FlatPiece {
  kind: 'edge' | 'junction' | 'link';
  /** The graph's id for the edge or junction. */
  id: string;
  splineId: string | null;
  /** Where the piece is, chart metres: what decides whether it is kept and which chunk it is in. */
  cx: number;
  cz: number;
  /** True for the one copy of the piece that is kept (centre in [0, CIRCUMFERENCE)). */
  kept: boolean;
  /**
   * The piece's geometry, or, for a repeated junction, the geometry of the first one built with the
   * same key: then `offset` says how far to move it and `template` names that first one.
   */
  buckets: GeoBuckets;
  offset: [dx: number, dz: number] | null;
  template: string;
}

export interface FlatRoads {
  graph: NetworkGraph;
  evaluator: ProfileEvaluator;
  /** Every kept piece (and, with `everyCopy`, the halo copies too). */
  pieces: FlatPiece[];
  /**
   * The swept frames and sections of every edge that was built, by edge id. A moved edge has none
   * of its own: see `segmentOf`.
   */
  segments: Map<string, SegmentResult>;
  stats: {
    graphMs: number;
    edgesMs: number;
    junctionsMs: number;
    edgesBuilt: number;
    edgesCopied: number;
    junctionsBuilt: number;
    junctionsCopied: number;
  };
}

/** An edge piece's frames and sections, and how far to move them (for an edge built as a copy). */
export function segmentOf(flat: FlatRoads, piece: FlatPiece): { segment: SegmentResult; dx: number; dz: number } | null {
  const segment = flat.segments.get(piece.template);
  if (!segment) return null;
  return { segment, dx: piece.offset ? piece.offset[0] : 0, dz: piece.offset ? piece.offset[1] : 0 };
}

export interface FlatBuildOptions {
  graph?: GraphBuildOptions;
  /** Build the halo copies as well (for tests that compare both sides of the seam). */
  everyCopy?: boolean;
  /** Build every piece from scratch rather than moving a repeated one (for tests). */
  noCache?: boolean;
}

export const SURFACE_MATERIALS: readonly MaterialKey[] = ['asphalt', 'concrete', 'grass'];
export const PAINT_MATERIALS: readonly MaterialKey[] = ['paintWhite', 'paintYellow'];

export function isKept(x: number): boolean {
  return x >= 0 && x < CIRCUMFERENCE;
}

export function buildFlatRoads(network: RoadNetwork, options: FlatBuildOptions = {}): FlatRoads {
  const t0 = now();
  const graph = new NetworkGraph();
  graph.build(network, options.graph ?? CITY_GRAPH_OPTIONS);
  const t1 = now();

  const evaluator = new ProfileEvaluator(network, graph);
  const pieces: FlatPiece[] = [];
  const segments = new Map<string, SegmentResult>();
  const every = options.everyCopy ?? false;
  const cache = !options.noCache;

  // Junction keys first: edges are keyed by the junctions at their ends.
  const junctionKeys = new Map<string, string>();
  const byId = new Map<string, Junction>();
  for (const junction of graph.junctions) {
    byId.set(junction.id, junction);
    if (cache && junction.arms.length >= 3) junctionKeys.set(junction.id, junctionKey(junction, network));
  }

  const edgeTemplates = new Map<string, { id: string; buckets: GeoBuckets; x: number; z: number }>();
  let edgesBuilt = 0;
  let edgesCopied = 0;
  for (const edge of graph.edges) {
    const spline = network.splines.get(edge.splineId);
    if (!spline) continue;
    const c = spline.pointAt((edge.meshUStart + edge.meshUEnd) / 2);
    const kept = isKept(c.x);
    if (!kept && !every) continue;
    const key = cache ? edgeKey(edge, spline, network, byId, junctionKeys) : null;
    const known = key ? edgeTemplates.get(key) : undefined;
    if (known) {
      pieces.push({
        kind: 'edge',
        id: edge.id,
        splineId: edge.splineId,
        cx: c.x,
        cz: c.z,
        kept,
        buckets: known.buckets,
        offset: [c.x - known.x, c.z - known.z],
        template: known.id,
      });
      edgesCopied++;
      continue;
    }
    const buckets = newBuckets();
    const segment = buildRoadSegment(edge, network, graph, evaluator, buckets);
    if (!segment) continue;
    segments.set(edge.id, segment);
    buildEdgeMarkings(edge, segment, network, evaluator, buckets);
    edgesBuilt++;
    if (key) edgeTemplates.set(key, { id: edge.id, buckets, x: c.x, z: c.z });
    pieces.push({ kind: 'edge', id: edge.id, splineId: edge.splineId, cx: c.x, cz: c.z, kept, buckets, offset: null, template: edge.id });
  }
  const t2 = now();

  const templates = new Map<string, { id: string; buckets: GeoBuckets; x: number; z: number }>();
  let built = 0;
  let copied = 0;
  for (const junction of graph.junctions) {
    if (junction.arms.length < 3) continue;
    const { x, z } = junction.center;
    const kept = isKept(x);
    if (!kept && !every) continue;
    const key = junctionKeys.get(junction.id) ?? null;
    const known = key ? templates.get(key) : undefined;
    if (known) {
      pieces.push({
        kind: 'junction',
        id: junction.id,
        splineId: null,
        cx: x,
        cz: z,
        kept,
        buckets: known.buckets,
        offset: [x - known.x, z - known.z],
        template: known.id,
      });
      copied++;
      continue;
    }
    const buckets = newBuckets();
    buildJunction(junction, network, buckets, { markings: true });
    built++;
    if (key) templates.set(key, { id: junction.id, buckets, x, z });
    pieces.push({ kind: 'junction', id: junction.id, splineId: null, cx: x, cz: z, kept, buckets, offset: null, template: junction.id });
  }

  // Two road ends meeting end to end. The city has none by construction (every street ends in a
  // tee), but a link is cheap to carry and dropping one would leave a hole.
  const linkBuckets = newBuckets();
  const links = buildLinks(graph, segments, linkBuckets, { groundY: network.settings.groundY });
  if (links.length > 0) {
    for (const link of links) buildLinkMarkings(link, evaluator, linkBuckets);
    const j = graph.junctions.find((jn) => jn.id === links[0].junctionId);
    const x = j?.center.x ?? 0;
    pieces.push({ kind: 'link', id: 'links', splineId: null, cx: x, cz: j?.center.z ?? 0, kept: isKept(x), buckets: linkBuckets, offset: null, template: 'links' });
  }
  const t3 = now();

  return {
    graph,
    evaluator,
    pieces,
    segments,
    stats: {
      graphMs: t1 - t0,
      edgesMs: t2 - t1,
      junctionsMs: t3 - t2,
      edgesBuilt,
      edgesCopied,
      junctionsBuilt: built,
      junctionsCopied: copied,
    },
  };
}

/**
 * Everything the junction builder reads, relative to the junction's centre. Two junctions with the
 * same key build the same geometry, moved. Positions are rounded to a hundredth of a millimetre, so
 * float noise between two copies of one crossing does not split them; the spline itself is read only
 * for its profile and, past the gate, its rise (none: the city is flat), so the profile stands in.
 */
export function junctionKey(j: Junction, network: RoadNetwork): string {
  const r = (v: number) => Math.round(v * 1e5);
  const c = j.center;
  const parts: (string | number)[] = [
    j.style,
    j.control,
    r(j.cornerRadius),
    r(j.y),
    j.roundabout ? 'ring' : '',
    j.slope ? 'tilt' : '',
    j.medianBlocksTurns ? 'median' : '',
  ];
  for (const a of j.arms) {
    parts.push(
      [
        a.dir,
        a.terminal ? 1 : 0,
        a.priority ? 1 : 0,
        a.crossing ? 1 : 0,
        a.pass,
        a.lanes,
        a.pocket ? 'pocket' : '',
        network.profileAt(a.splineId, a.trimU).id,
        r(a.heading.x),
        r(a.heading.z),
        r(a.gateHeading.x),
        r(a.gateHeading.z),
        r(a.carLeft),
        r(a.carRight),
        r(a.outLeft),
        r(a.outRight),
        r(a.median),
        r(a.trim),
        r(a.gateCenter.x - c.x),
        r(a.gateCenter.z - c.z),
        r(a.gateLeft.x - c.x),
        r(a.gateLeft.z - c.z),
        r(a.gateRight.x - c.x),
        r(a.gateRight.z - c.z),
      ].join(','),
    );
  }
  return parts.join('|');
}

/**
 * Everything an edge's geometry depends on, relative to where it is: its profile, its direction and
 * length, and the junction at each end (by key) with the arm it leaves by. A straight edge with the
 * same key is the same geometry moved; a curved one (the boulevard's bends lie inside its junctions,
 * but its spline is one curve) is keyed by its own id and never shared.
 */
function edgeKey(
  edge: RoadEdge,
  spline: RoadSpline,
  network: RoadNetwork,
  junctions: Map<string, Junction>,
  junctionKeys: Map<string, string>,
): string | null {
  if (spline.points.length !== 2) return null;
  const r = (v: number) => Math.round(v * 1e5);
  const a = spline.pointAt(edge.meshUStart);
  const b = spline.pointAt(edge.meshUEnd);
  const end = (junctionId: string | null, dir: 1 | -1, pass: number | null): string => {
    if (!junctionId) return 'open';
    const j = junctions.get(junctionId);
    const key = junctionKeys.get(junctionId);
    if (!j || !key) return `node:${junctionId}`;
    const arm = j.arms.findIndex((m) => m.splineId === edge.splineId && m.dir === dir && m.pass === (pass ?? 0));
    return `${arm}@${key}`;
  };
  return [
    network.profileAt(edge.splineId, (edge.meshUStart + edge.meshUEnd) / 2).id,
    r(b.x - a.x),
    r(b.z - a.z),
    end(edge.startJunctionId, 1, edge.startArmPass),
    end(edge.endJunctionId, -1, edge.endArmPass),
  ].join('#');
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
