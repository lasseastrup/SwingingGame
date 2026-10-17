/**
 * City blocks: the ground between roads, set back from the back of every footway (DESIGN §9.3).
 *
 * The grid makes most blocks rectangles: between two avenues and two streets, each side moved in
 * from the road's centreline by that road's half-width (`buildCrossSection(profile).edgeRight`, the
 * outer edge of its footway) plus `LOT_SETBACK`. Where the boulevard runs through a block it splits
 * it in two along its own back edges, which is where the triangles and trapezoids that flatiron
 * buildings stand on come from: the boulevard is straight between its crossings, so every piece is
 * convex. The park takes its six blocks whole. Outside the two outer avenues a fringe of shallow
 * blocks runs to the edge of the flattened belt.
 *
 * Every edge of a block remembers what it faces, so a lot knows which of its sides is its front.
 */
import type { DistrictId, Point2 } from '../../contracts/city';
import { CIRCUMFERENCE } from '../chart';
import { buildCrossSection, type Profile } from '../../vendor/roads/model/Profile';
import { AVENUE_Z, BELT_LIMIT_Z, FRINGE_DISTRICTS, LOT_SETBACK, PARK_AVENUES, type RoadClassId } from './params';
import { districtAt, streetXAt, type StreetPlan } from './plan';
import { area, type Polygon } from './polygon';

export type Facing = 'avenue' | 'boulevard' | 'street' | 'none';

/** Which road a lot would rather face, highest first. */
export const FACING_RANK: Record<Facing, number> = { avenue: 3, boulevard: 3, street: 2, none: 0 };

export interface Block {
  polygon: Polygon;
  /** What edge i (outline[i] → outline[i + 1]) faces. */
  facing: Facing[];
  district: DistrictId;
  /** Axis-aligned rectangle with edges north, east, south, west (in that order). */
  rect: boolean;
  /** Row between avenues (0–3), or −1 / 4 for the fringe north / south of the outer avenues. */
  row: number;
  /** Index of the street on its west side (into the plan's streets, periodic). */
  column: number;
}

export interface Park {
  polygon: Polygon;
  /** The park's polygon out to the back of the footways round it (the lawn meets the paving). */
  lawn: Polygon;
}

/** Half-width (centreline to the back of the footway) of each road class, from its profile. */
export function halfWidths(profiles: Record<RoadClassId, Profile>): Record<RoadClassId, number> {
  const out = {} as Record<RoadClassId, number>;
  for (const id of Object.keys(profiles) as RoadClassId[]) out[id] = buildCrossSection(profiles[id]).edgeRight;
  return out;
}

export function buildBlocks(plan: StreetPlan, hw: Record<RoadClassId, number>): { blocks: Block[]; parks: Park[] } {
  const blocks: Block[] = [];
  const parks: Park[] = [];
  const n = plan.streets.length;
  const avenueHw = hw.avenue;
  const s = LOT_SETBACK;
  const [parkNorth, parkSouth] = PARK_AVENUES;

  // The boulevard's runs, each with the row and column of the cell it crosses.
  const runs = boulevardRuns(plan);

  for (let i = 0; i < n; i++) {
    // Cells between street i and the next street present in the row. Streets inside the park are
    // missing from the park's rows, so the cells there span the park.
    for (let row = -1; row <= AVENUE_Z.length - 1; row++) {
      const fringe = row === -1 || row === AVENUE_Z.length - 1;
      const present = (k: number) => fringe || coversRow(plan, k, row);
      if (!present(i)) continue;
      let j = i + 1;
      while (!present(j)) j++;
      const xa = streetXAt(plan, i);
      const xb = streetXAt(plan, j);
      const clsA = plan.streets[i % n].cls;
      const clsB = plan.streets[j % n].cls;
      let x0: number, x1: number, z0: number, z1: number;
      const facing: Facing[] = [];
      if (row === -1) {
        // North fringe: from the belt's edge to the northern outer avenue. Its sides are not roads.
        x0 = xa + 2;
        x1 = xb - 2;
        z0 = -BELT_LIMIT_Z;
        z1 = AVENUE_Z[0] - avenueHw - s;
        facing.push('none', 'none', 'avenue', 'none');
      } else if (row === AVENUE_Z.length - 1) {
        x0 = xa + 2;
        x1 = xb - 2;
        z0 = AVENUE_Z[row] + avenueHw + s;
        z1 = BELT_LIMIT_Z;
        facing.push('avenue', 'none', 'none', 'none');
      } else {
        x0 = xa + hw[clsA] + s;
        x1 = xb - hw[clsB] - s;
        z0 = AVENUE_Z[row] + avenueHw + s;
        z1 = AVENUE_Z[row + 1] - avenueHw - s;
        facing.push('avenue', 'street', 'avenue', 'street');
      }
      if (x1 - x0 < 6 || z1 - z0 < 6) continue;
      const rect: Polygon = [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ];
      const district = districtAt((x0 + x1) / 2);
      if (fringe && !FRINGE_DISTRICTS.includes(district)) continue;

      if (!fringe && i === plan.park.westStreet && row >= parkNorth && row < parkSouth) {
        parks.push({
          polygon: rect,
          lawn: [
            [xa + hw[clsA], AVENUE_Z[row] + avenueHw],
            [xb - hw[clsB], AVENUE_Z[row] + avenueHw],
            [xb - hw[clsB], AVENUE_Z[row + 1] - avenueHw],
            [xa + hw[clsA], AVENUE_Z[row + 1] - avenueHw],
          ],
        });
        continue;
      }

      const run = fringe ? undefined : runs.find((r) => r.row === row && r.column === i);
      if (!run) {
        blocks.push({ polygon: rect, facing, district, rect: true, row, column: i });
        continue;
      }
      // Split along the boulevard's back edges, each side set back like any other road.
      const reach = hw.boulevard + s;
      for (const side of [1, -1]) {
        const [poly, faces] = clipLabelled(rect, facing, run.nx * side, run.nz * side, run.c * side + reach, 'boulevard');
        if (poly.length >= 3 && area(poly) > 30) blocks.push({ polygon: poly, facing: faces, district, rect: false, row, column: i });
      }
    }
  }
  return { blocks, parks };
}

/** Whether street k (any index, periodic) runs through avenue row `row`. */
function coversRow(plan: StreetPlan, k: number, row: number): boolean {
  const s = plan.streets[((k % plan.streets.length) + plan.streets.length) % plan.streets.length];
  const z = (AVENUE_Z[row] + AVENUE_Z[row + 1]) / 2;
  return s.spans.some(([z0, z1]) => z > z0 && z < z1);
}

interface Run {
  row: number;
  column: number;
  /** The run's centreline as nx·x + nz·z = c, with (nx, nz) a unit normal. */
  nx: number;
  nz: number;
  c: number;
}

/** The boulevard's straight runs and the cell each one crosses. */
function boulevardRuns(plan: StreetPlan): Run[] {
  const w = plan.boulevard;
  const out: Run[] = [];
  for (let k = 0; k + 1 < w.length; k++) {
    const a = w[k];
    const b = w[k + 1];
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    let row = 0;
    while (row + 1 < AVENUE_Z.length && mz > AVENUE_Z[row + 1]) row++;
    let column = 0;
    while (column + 1 < plan.streets.length && mx > streetXAt(plan, column + 1)) column++;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz);
    const nx = -dz / l;
    const nz = dx / l;
    out.push({ row, column, nx, nz, c: nx * a.x + nz * a.z });
  }
  return out;
}

/**
 * Keep the part of a polygon where nx·x + nz·z ≥ c, carrying each edge's label through and giving
 * the new edge along the cut `cutLabel`.
 */
function clipLabelled(p: Polygon, labels: Facing[], nx: number, nz: number, c: number, cutLabel: Facing): [Polygon, Facing[]] {
  const out: Polygon = [];
  const outLabels: Facing[] = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const da = nx * a[0] + nz * a[1] - c;
    const db = nx * b[0] + nz * b[1] - c;
    const crossing = (da >= 0) !== (db >= 0);
    const at = (): Point2 => {
      const t = da / (da - db);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    if (da >= 0) {
      out.push(a);
      outLabels.push(labels[i]);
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

/** Lots and blocks are generated once per period; this is where a block's x is taken back to. */
export function periodOffset(x: number): number {
  return Math.floor(x / CIRCUMFERENCE) * CIRCUMFERENCE;
}
