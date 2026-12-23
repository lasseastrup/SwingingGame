/**
 * City blocks: the ground between roads, set back from the back of every footway (DESIGN §9.3).
 *
 * The plan leaves the city cut into convex pieces along the roads' centrelines. A block is a piece
 * with each side moved in by its road's half-width (`buildCrossSection(profile).edgeRight`, the
 * back of its footway) plus `LOT_SETBACK`: the intersection of those half-planes, so it is convex
 * too. Most blocks of a neighbourhood's grid come out rectangles; where a grid meets a radial or the
 * Ring at an angle, trapezoids and the triangles that flatirons stand on. The park takes its piece
 * whole. Along the shore, the quays: a strip between the Edge Road and the water, one row of lots
 * deep.
 *
 * Every edge of a block remembers what it faces, so a lot knows which of its sides is its front.
 */
import type { DistrictId, Point2 } from '../../contracts/city';
import { buildCrossSection, type Profile } from '../../vendor/roads/model/Profile';
import { sampleAt } from '../site';
import { LOT_SETBACK, QUAY_DISTRICT, type RoadClassId } from './params';
import type { RoadRole, StreetPlan } from './plan';
import { area, interiorAngle, sideOf, type Polygon } from './polygon';

export type Facing = 'avenue' | 'boulevard' | 'street' | 'none';

/** Which road a lot would rather face, highest first. */
export const FACING_RANK: Record<Facing, number> = { avenue: 3, boulevard: 3, street: 2, none: 0 };

export interface Block {
  polygon: Polygon;
  /** What edge i (polygon[i] → polygon[i + 1]) faces. */
  facing: Facing[];
  district: DistrictId;
  /** All four corners square: lots ring it round a courtyard, in its own frame. */
  rect: boolean;
  /** One row of lots deep, facing its road (the quays). */
  single: boolean;
  /** The plan piece it came from, or −1 for a quay. */
  piece: number;
}

export interface Park {
  polygon: Polygon;
  /** The park's polygon out to the back of the footways round it (the lawn meets the paving). */
  lawn: Polygon;
}

/** The quays keep this far from the water's edge (the city's outline). */
const QUAY_WATER = 3;
/** A stretch of the Edge Road is quayside where the outline beyond it is at least this much shore. */
const QUAY_SHORE = 0.6;
/** Quays shallower than this are left as an open waterfront. */
const QUAY_MIN_DEPTH = 14;

/** Half-width (centreline to the back of the footway) of each road class, from its profile. */
export function halfWidths(profiles: Record<RoadClassId, Profile>): Record<RoadClassId, number> {
  const out = {} as Record<RoadClassId, number>;
  for (const id of Object.keys(profiles) as RoadClassId[]) out[id] = buildCrossSection(profiles[id]).edgeRight;
  return out;
}

/** What a road of each role looks like to the lot facing it. */
const FACING_OF: Record<RoadRole, Facing> = { ring: 'boulevard', radial: 'avenue', edge: 'avenue', grid: 'street' };

export function buildBlocks(plan: StreetPlan, hw: Record<RoadClassId, number>): { blocks: Block[]; parks: Park[] } {
  const roads = new Map(plan.roads.map((r) => [r.id, r]));
  const blocks: Block[] = [];
  const parks: Park[] = [];
  plan.pieces.forEach((piece, index) => {
    const widths = piece.roads.map((id) => hw[roads.get(id)!.cls]);
    const facing = piece.roads.map((id) => FACING_OF[roads.get(id)!.role]);
    if (index === plan.park) {
      parks.push({ polygon: inset(piece.polygon, widths.map((w) => w + LOT_SETBACK), facing)[0], lawn: inset(piece.polygon, widths, facing)[0] });
      return;
    }
    const [polygon, faces] = inset(piece.polygon, widths.map((w) => w + LOT_SETBACK), facing);
    if (polygon.length < 3 || area(polygon) < 60) return;
    blocks.push({ polygon, facing: faces, district: piece.district, rect: isRect(polygon), single: false, piece: index });
  });
  blocks.push(...quays(plan, hw));
  return { blocks, parks };
}

/**
 * A convex polygon with edge i moved in by d[i]: the intersection of the moved edges' half-planes,
 * each new edge labelled with what its edge faced.
 */
function inset(poly: Polygon, d: readonly number[], labels: readonly Facing[]): [Polygon, Facing[]] {
  let cur: Polygon = poly.slice();
  let curLabels: Facing[] = labels.slice();
  const n = poly.length;
  for (let i = 0; i < n && cur.length >= 3; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-9) continue;
    // Inward normal of a polygon with positive area: (−dz, dx).
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    [cur, curLabels] = clipLabelled(cur, curLabels, nx, nz, nx * a[0] + nz * a[1] + d[i], labels[i]);
  }
  return cur.length >= 3 ? [cur, curLabels] : [[], []];
}

/**
 * Keep the part of a polygon where nx·x + nz·z ≥ c, carrying each edge's label through and giving
 * the new edge along the cut `cutLabel`.
 */
export function clipLabelled(p: Polygon, labels: readonly Facing[], nx: number, nz: number, c: number, cutLabel: Facing): [Polygon, Facing[]] {
  const out: Polygon = [];
  const outLabels: Facing[] = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const da = nx * a[0] + nz * a[1] - c;
    const db = nx * b[0] + nz * b[1] - c;
    const sa = sideOf(da);
    const sb = sideOf(db);
    const crossing = sa * sb < 0;
    const at = (): Point2 => {
      const t = da / (da - db);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    if (sa >= 0) {
      out.push(a);
      // (From a corner on the line, out: the next side runs along the cut.)
      outLabels.push(sa === 0 && sb < 0 ? cutLabel : labels[i]);
      if (crossing) {
        out.push(at());
        outLabels.push(cutLabel);
      }
    } else if (crossing) {
      out.push(at());
      outLabels.push(labels[i]);
    }
  }
  return [out, outLabels];
}

/** Four corners, each within 1.5° of square. */
function isRect(p: Polygon): boolean {
  if (p.length !== 4) return false;
  for (let i = 0; i < 4; i++) if (Math.abs(interiorAngle(p, i) - 90) > 1.5) return false;
  return true;
}

/**
 * The quays: along every stretch of the Edge Road where the shore is beyond it, the strip from the
 * back of its outer footway to a few metres short of the water, one block per stretch.
 */
function quays(plan: StreetPlan, hw: Record<RoadClassId, number>): Block[] {
  const out: Block[] = [];
  const near = hw.avenue + LOT_SETBACK;
  for (const road of plan.roads) {
    if (road.role !== 'edge') continue;
    const pts = road.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      const ap = Math.atan2(p[1], p[0]);
      const aq = Math.atan2(q[1], q[0]);
      if (sampleAt(plan.outline.shore, ap) < QUAY_SHORE || sampleAt(plan.outline.shore, aq) < QUAY_SHORE) continue;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      // Outward: the side away from the centre.
      let nx = (q[1] - p[1]) / l;
      let nz = -(q[0] - p[0]) / l;
      if (nx * (p[0] + q[0]) + nz * (p[1] + q[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const rp = sampleAt(plan.outline.radius, ap) - QUAY_WATER;
      const rq = sampleAt(plan.outline.radius, aq) - QUAY_WATER;
      // Road side first, walking the way that keeps the area positive.
      const poly: Polygon = [
        [q[0] + nx * near, q[1] + nz * near],
        [p[0] + nx * near, p[1] + nz * near],
        [rp * Math.cos(ap), rp * Math.sin(ap)],
        [rq * Math.cos(aq), rq * Math.sin(aq)],
      ];
      const facing: Facing[] = ['avenue', 'none', 'none', 'none'];
      // Reversed, the road side is the third edge.
      const [polygon, faces] = area(poly) > 0 ? [poly, facing] : [poly.slice().reverse(), ['none', 'none', 'avenue', 'none'] as Facing[]];
      if (!convex(polygon)) continue;
      // How deep it is: the far side's distance from the road side.
      const depth = Math.max(...polygon.map(([x, z]) => (x - p[0]) * nx + (z - p[1]) * nz)) - near;
      if (depth < QUAY_MIN_DEPTH) continue;
      out.push({ polygon, facing: faces, district: QUAY_DISTRICT, rect: false, single: true, piece: -1 });
    }
  }
  return out;
}

function convex(p: Polygon): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const c = p[(i + 2) % n];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-9) return false;
  }
  return true;
}
