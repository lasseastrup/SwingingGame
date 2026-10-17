import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import {
  NetworkGraph,
  type Junction,
  type RoundaboutOverride,
} from '../../../src/vendor/roads/graph/NetworkGraph';
import { newBuckets, type GeoBuckets, type GeoBuilder } from '../../../src/vendor/roads/mesh/GeoBuilder';
import { ProfileEvaluator } from '../../../src/vendor/roads/mesh/ProfileEvaluator';
import { buildRoadSegment, type SegmentResult } from '../../../src/vendor/roads/mesh/RoadSegmentBuilder';
import { buildLinks, type Link } from '../../../src/vendor/roads/mesh/LinkBuilder';
import { buildEdgeMarkings, buildLinkMarkings } from '../../../src/vendor/roads/mesh/Markings';
import { buildJunction } from '../../../src/vendor/roads/mesh/JunctionBuilder';
import type { Vec2 } from '../../../src/vendor/roads/core/xz';
import type { MaterialKey } from '../../../src/vendor/roads/model/Profile';

/**
 * Automated seam auditing.
 *
 * Every defect found in this project so far has been the same shape: two
 * independently-built pieces of geometry disagreeing where they meet. Each was
 * spotted by eye, then pinned with a bespoke test written afterwards — a poor
 * way to find the next one.
 *
 * The audit deliberately does **not** re-derive where paving ought to be.
 * Doing that would repeat whatever mistake the builder made and agree with it.
 * It asks a question the construction maths cannot influence: rasterise the
 * paved surface in plan, then flood fill the empty cells inward from the edge
 * of the region. Any empty cell the flood cannot reach is enclosed by paving,
 * which is exactly what a seam gap is.
 *
 * ## Why not a topological test
 *
 * Welding the mesh and looking for interior boundary loops is cheaper and was
 * the first attempt. Two properties of this geometry defeat it:
 *
 *  - **Elevation.** The demo spans 8.5 m, so projecting to plan folds the
 *    overpass onto the avenue beneath it and the boundary loops become
 *    meaningless. Welding in 3D avoids that but then loops are space curves.
 *  - **T-vertices.** A road arrives at a junction with thirteen cross-section
 *    vertices along the gate line; the apron meets it with two. The seam is
 *    geometrically closed but topologically open, so the two pieces never weld
 *    and a gap between them never registers as *interior*.
 *
 * Rasterising sidesteps both: it only asks whether a point is covered.
 *
 * ## Resolution floor
 *
 * Sampling at `SAMPLE` metres means gaps much narrower than that are invisible
 * here — the centimetre-scale slivers left when two pieces sample the same
 * curve at different rates slip straight through. That class is caught
 * structurally instead, by asserting the apron and the kerb share a segment
 * count, which is exact and costs nothing. The two are complementary: this
 * finds gaps of visible size anywhere, that one finds sub-pixel gaps at a known
 * seam.
 */

export interface SeamFinding {
  kind: 'hole';
  where: Vec2;
  /** Square metres. */
  area: number;
  detail: string;
}

/** Materials that together form the continuous walkable/drivable surface. */
const PAVED: MaterialKey[] = ['asphalt', 'concrete'];

/** Plan sampling pitch, in metres. */
export const SAMPLE = 0.2;
/** Ignore gaps below this; they are sampling noise rather than visible holes. */
const MIN_HOLE_CELLS = 4;
/**
 * Ignore gaps you can stand this far from the paving inside, in metres.
 *
 * <b>Because past a certain size a bare patch is not a seam, it is a block.</b> This audit asks
 * whether bare ground is ringed by hard surface, which was an exact proxy for a seam while the
 * only things that could ring anything were a road and an apron a few metres apart. It stops being
 * one as the paving gets better: a footway that wraps a corner properly, meeting the footways
 * either side of it, encloses the verge behind it — and a verge ringed by pavement is a grass
 * island, which is what a corner is *supposed* to leave behind.
 *
 * That is not hypothetical. Widening the corner footway where it meets a road with no pavement —
 * which it had been pinching to two centimetres, see `cornerMix` — closed the last two metres of
 * one such ring on a 45 m roundabout, and this audit called the 427 m² of grass inside it a hole.
 * Measured: a circle of 7.25 m radius fits in it.
 *
 * So the discriminator is width, and five metres is the line. Every seam this project has actually
 * produced is narrower: the widest was a gate read at the node instead of at the gate, which put
 * an apron edge 7 m from the road edge it was meant to meet — a strip, so 3.5 m of clearance at its
 * middle, comfortably still caught. The cost of the rule is that it would not report a gap wide
 * enough to stand five metres inside, which is no longer a seam between two pieces but a piece
 * that never got built, and that is the failure every other test in this file would notice first.
 */
export const WIDEST_SEAM = 5;
/** Spatial index cell size, in metres. */
const INDEX_CELL = 2;

export interface AuditOptions {
  /**
   * Which nodes to build as roundabouts, chosen from a first-pass graph.
   *
   * A predicate rather than a set of keys because keys are spline ids, which
   * are minted at run time — a test cannot name one in advance.
   */
  roundabout?(junction: Junction): boolean;
  /** Build the painted markings too. Off by default: paint is not paving. */
  markings?: boolean;
  /** Radii to pin on every node built as a roundabout. */
  roundaboutSize?: RoundaboutOverride;
}

export function buildNetworkMesh(
  network: RoadNetwork,
  options: AuditOptions = {},
): {
  buckets: GeoBuckets;
  graph: NetworkGraph;
  /** Handed back so a test can ask what a gate looks like, not only what it paved. */
  links: Link[];
} {
  const graph = new NetworkGraph();
  graph.build(network, { clusterRadius: 4 });

  if (options.roundabout) {
    const roundabouts = new Set(
      graph.junctions.filter(options.roundabout).map((j) => graph.keyFor(j.id)),
    );
    if (roundabouts.size > 0) {
      const size = options.roundaboutSize;
      graph.build(network, {
        clusterRadius: 4,
        roundabouts,
        roundaboutRadii: size ? new Map([...roundabouts].map((k) => [k, size])) : undefined,
      });
    }
  }

  const buckets = newBuckets();
  const evaluator = new ProfileEvaluator(network, graph);
  const markings = options.markings ?? false;
  const segments = new Map<string, SegmentResult>();
  for (const edge of graph.edges) {
    const segment = buildRoadSegment(edge, network, graph, evaluator, buckets);
    if (!segment) continue;
    segments.set(edge.id, segment);
    if (markings) buildEdgeMarkings(edge, segment, network, evaluator, buckets);
  }
  for (const junction of graph.junctions) {
    buildJunction(junction, network, buckets, { markings });
  }
  const links = buildLinks(graph, segments, buckets, { groundY: network.settings.groundY });
  if (markings) for (const link of links) buildLinkMarkings(link, evaluator, buckets);
  return { buckets, graph, links };
}

/** A patch of ground that is meant to be unpaved even though paving surrounds it. */
interface Exempt {
  centre: Vec2;
  radius: number;
}

/** Scan every junction's neighbourhood for gaps in the paving. */
export function auditPaving(network: RoadNetwork, options: AuditOptions = {}): SeamFinding[] {
  const { buckets, graph } = buildNetworkMesh(network, options);
  const index = new PavingIndex(buckets);

  // A roundabout's central island is bare ground ringed by carriageway, which
  // is precisely the shape this audit hunts for. Exempting it by radius rather
  // than by suppressing the whole node keeps every other seam at that node —
  // the eight joins where the approaches meet the ring — still under test.
  const exempt: Exempt[] = graph.junctions
    .filter((j) => j.roundabout)
    .map((j) => ({ centre: j.center, radius: j.roundabout!.islandRadius }));

  const findings: SeamFinding[] = [];
  for (const junction of graph.junctions) {
    if (junction.arms.length < 3) continue;
    findings.push(...scanAround(index, junction, exempt));
  }
  return findings.sort((a, b) => b.area - a.area);
}

function scanAround(index: PavingIndex, junction: Junction, exempt: Exempt[]): SeamFinding[] {
  // Far enough out to include every gate and the kerb returns beyond them.
  const reach = Math.max(...junction.arms.map((a) => a.trim)) + 10;
  return findEnclosedGaps(index, junction.center, reach, exempt);
}

// ---------------------------------------------------------------------------
// Rasterised gap detection
// ---------------------------------------------------------------------------

function findEnclosedGaps(
  index: PavingIndex,
  centre: Vec2,
  reach: number,
  exempt: Exempt[] = [],
): SeamFinding[] {
  const n = Math.ceil((reach * 2) / SAMPLE);
  const originX = centre.x - reach;
  const originZ = centre.z - reach;

  const covered = new Uint8Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const x = originX + (ix + 0.5) * SAMPLE;
      const z = originZ + (iz + 0.5) * SAMPLE;
      // Exempt ground counts as covered: it is neither a hole itself nor a way
      // for the flood to leak into one.
      if (index.covered(x, z) || insideAny(exempt, x, z)) covered[iz * n + ix] = 1;
    }
  }

  // Flood the empty space inward from the border. Whatever it cannot reach is
  // walled in by paving.
  const outside = new Uint8Array(n * n);
  const stack: number[] = [];
  const push = (ix: number, iz: number) => {
    if (ix < 0 || iz < 0 || ix >= n || iz >= n) return;
    const i = iz * n + ix;
    if (covered[i] || outside[i]) return;
    outside[i] = 1;
    stack.push(i);
  };
  for (let i = 0; i < n; i++) {
    push(i, 0);
    push(i, n - 1);
    push(0, i);
    push(n - 1, i);
  }
  while (stack.length > 0) {
    const i = stack.pop()!;
    const ix = i % n;
    const iz = (i - ix) / n;
    push(ix + 1, iz);
    push(ix - 1, iz);
    push(ix, iz + 1);
    push(ix, iz - 1);
  }

  // Group the unreachable empty cells into connected gaps.
  const findings: SeamFinding[] = [];
  const seen = new Uint8Array(n * n);

  for (let start = 0; start < covered.length; start++) {
    if (covered[start] || outside[start] || seen[start]) continue;

    const group: number[] = [];
    const queue = [start];
    seen[start] = 1;

    while (queue.length > 0) {
      const i = queue.pop()!;
      group.push(i);
      const ix = i % n;
      const iz = (i - ix) / n;
      for (const [nx, nz] of [
        [ix + 1, iz],
        [ix - 1, iz],
        [ix, iz + 1],
        [ix, iz - 1],
      ]) {
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        const j = nz * n + nx;
        if (covered[j] || outside[j] || seen[j]) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }

    if (group.length < MIN_HOLE_CELLS) continue;
    if (clearance(group, n) > WIDEST_SEAM) continue;

    let sx = 0;
    let sz = 0;
    for (const i of group) {
      const ix = i % n;
      const iz = (i - ix) / n;
      sx += originX + (ix + 0.5) * SAMPLE;
      sz += originZ + (iz + 0.5) * SAMPLE;
    }
    const area = group.length * SAMPLE * SAMPLE;
    findings.push({
      kind: 'hole',
      where: { x: sx / group.length, z: sz / group.length },
      area,
      detail: `${area.toFixed(2)} m² of bare ground enclosed by paving`,
    });
  }

  return findings;
}

/**
 * How far into a gap you can get from the paving around it, in metres.
 *
 * Peeled inward a ring at a time from the gap's own boundary, so the answer is the radius of the
 * largest circle that fits — the one number that says whether this is a crack between two surfaces
 * or the middle of a block. See {@link WIDEST_SEAM}.
 *
 * Every cell of an enclosed gap has covered ground or another gap cell beside it, by construction,
 * so the boundary this starts from is exactly the gap's edge against the paving.
 *
 * Exported for the one test that pins the number, because this decides what the audit reports and
 * nothing else in this file would notice if it started returning nought — every seams test asserts
 * that there is nothing to report.
 */
export function clearance(group: number[], n: number): number {
  const inGap = new Uint8Array(n * n);
  for (const i of group) inGap[i] = 1;

  const depth = new Int32Array(n * n).fill(-1);
  let front: number[] = [];
  for (const i of group) {
    const ix = i % n;
    const iz = (i - ix) / n;
    const edge =
      ix === 0 || iz === 0 || ix === n - 1 || iz === n - 1 ||
      !inGap[i + 1] || !inGap[i - 1] || !inGap[i + n] || !inGap[i - n];
    if (!edge) continue;
    depth[i] = 0;
    front.push(i);
  }

  let deepest = 0;
  while (front.length > 0) {
    const next: number[] = [];
    for (const i of front) {
      const ix = i % n;
      const iz = (i - ix) / n;
      for (const [ax, az] of [[ix + 1, iz], [ix - 1, iz], [ix, iz + 1], [ix, iz - 1]]) {
        if (ax < 0 || az < 0 || ax >= n || az >= n) continue;
        const j = az * n + ax;
        if (!inGap[j] || depth[j] >= 0) continue;
        depth[j] = depth[i] + 1;
        deepest = Math.max(deepest, depth[j]);
        next.push(j);
      }
    }
    front = next;
  }

  // Half a cell for the step from the boundary cell into the paving beside it.
  return (deepest + 0.5) * SAMPLE;
}

function insideAny(regions: Exempt[], x: number, z: number): boolean {
  for (const r of regions) {
    if (Math.hypot(x - r.centre.x, z - r.centre.z) <= r.radius) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Spatial index over the paved triangles
// ---------------------------------------------------------------------------

/**
 * Ask whether a point is on paved ground.
 *
 * The same index the seam audit is built on, exposed so other tests can put a
 * question to it the audit does not: not "is there a hole in the paving" but
 * "does this path a vehicle drives stay on the road".
 */
export function pavingOf(
  network: RoadNetwork,
  options: AuditOptions = {},
  materials: MaterialKey[] = PAVED,
): (x: number, z: number) => boolean {
  const { buckets } = buildNetworkMesh(network, options);
  const index = new PavingIndex(buckets, materials);
  return (x, z) => index.covered(x, z);
}

export class PavingIndex {
  private readonly cells = new Map<number, number[]>();
  /** Flat triangle store: 6 numbers per triangle (ax, az, bx, bz, cx, cz). */
  private readonly tris: number[] = [];

  constructor(buckets: GeoBuckets, materials: MaterialKey[] = PAVED) {
    for (const material of materials) {
      const gb = buckets.get(material);
      if (gb) this.addAll(gb);
    }
  }

  private addAll(gb: GeoBuilder): void {
    const idx = gb.triangles;
    const p = gb.positions;

    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3;
      const b = idx[t + 1] * 3;
      const c = idx[t + 2] * 3;
      const ax = p[a];
      const az = p[a + 2];
      const bx = p[b];
      const bz = p[b + 2];
      const cx = p[c];
      const cz = p[c + 2];

      // A face seen edge-on in plan covers nothing.
      if (Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) < 1e-9) continue;

      const handle = this.tris.length;
      this.tris.push(ax, az, bx, bz, cx, cz);

      const x0 = Math.floor(Math.min(ax, bx, cx) / INDEX_CELL);
      const x1 = Math.floor(Math.max(ax, bx, cx) / INDEX_CELL);
      const z0 = Math.floor(Math.min(az, bz, cz) / INDEX_CELL);
      const z1 = Math.floor(Math.max(az, bz, cz) / INDEX_CELL);

      for (let cxi = x0; cxi <= x1; cxi++) {
        for (let czi = z0; czi <= z1; czi++) {
          const key = cxi * 46337 + czi;
          const list = this.cells.get(key);
          if (list) list.push(handle);
          else this.cells.set(key, [handle]);
        }
      }
    }
  }

  covered(x: number, z: number): boolean {
    const key = Math.floor(x / INDEX_CELL) * 46337 + Math.floor(z / INDEX_CELL);
    const list = this.cells.get(key);
    if (!list) return false;

    for (const h of list) {
      const ax = this.tris[h];
      const az = this.tris[h + 1];
      const bx = this.tris[h + 2];
      const bz = this.tris[h + 3];
      const cx = this.tris[h + 4];
      const cz = this.tris[h + 5];

      const d1 = (x - bx) * (az - bz) - (ax - bx) * (z - bz);
      const d2 = (x - cx) * (bz - cz) - (bx - cx) * (z - cz);
      const d3 = (x - ax) * (cz - az) - (cx - ax) * (z - az);
      const neg = d1 < 0 || d2 < 0 || d3 < 0;
      const pos = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(neg && pos)) return true;
    }
    return false;
  }
}

/** Compact summary for test failure messages. */
export function describeFindings(findings: SeamFinding[], limit = 6): string {
  if (findings.length === 0) return 'none';
  return findings
    .slice(0, limit)
    .map((f) => `${f.detail} at (${f.where.x.toFixed(1)}, ${f.where.z.toFixed(1)})`)
    .join('\n  ');
}
