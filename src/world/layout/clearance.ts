/**
 * How far a lot is from the nearest road surface, measured against the paving the road generator
 * actually built (the flat pieces, before they are bent), not against where the layout meant the
 * roads to be. Junction corners are where the two differ: a footway wrapping a kerb corner swells
 * into the block, so a lot set back from both roads' straight back edges can still come within a
 * metre of it. Those corners are cut off (`clearLot`).
 *
 * The index holds every paved triangle (asphalt, concrete, grass) of every kept piece, in plan, in
 * a grid; triangles within reach of the seam are filed a second time a period away, so a lot either
 * side of x = 0 sees the paving on the other side.
 */
import type { Point2 } from '../../contracts/city';
import { CIRCUMFERENCE } from '../chart';
import type { FlatPiece } from '../roads/flat';
import type { MaterialKey } from '../../vendor/roads/model/Profile';
import { MIN_LOT_ANGLE_DEG } from './params';
import { area, clipHalfPlane, contains, interiorAngle, pointSegment2, segmentDistance2, validOutline, type Polygon } from './polygon';

const CELL = 8;
const SEAM_REACH = 80;
/** The grid covers the belt one period wide plus the seam reach either side. */
const GRID_X0 = -SEAM_REACH - CELL;
const GRID_Z0 = -360;
const GRID_NX = Math.ceil((CIRCUMFERENCE + 2 * SEAM_REACH + 2 * CELL) / CELL);
const GRID_NZ = Math.ceil(720 / CELL);
const SHIFTS = [0, -CIRCUMFERENCE, CIRCUMFERENCE];

export class PavingIndex {
  /** x0, z0, x1, z1, x2, z2 per triangle, then its box: minX, minZ, maxX, maxZ. */
  private readonly tris: Float64Array;
  private readonly cellStart: Int32Array;
  private readonly cellItems: Int32Array;
  private readonly count: number;
  private readonly seen: Uint32Array;
  private stamp = 0;

  /**
   * Every footway and kerb triangle of every kept piece (concrete). That is enough: every road in
   * the city has footways on both sides and every junction apron lies inside its corners' kerbs, so
   * from anywhere outside the paving the nearest paving is concrete.
   */
  constructor(pieces: readonly FlatPiece[], materials: readonly MaterialKey[] = ['concrete']) {
    const raw: number[] = [];
    for (const piece of pieces) {
      if (!piece.kept) continue;
      const dx = piece.offset ? piece.offset[0] : 0;
      const dz = piece.offset ? piece.offset[1] : 0;
      for (const material of materials) {
        const gb = piece.buckets.get(material);
        if (!gb) continue;
        const p = gb.positions;
        const t = gb.triangles;
        for (let k = 0; k < t.length; k += 3) {
          const a = t[k] * 3, b = t[k + 1] * 3, c = t[k + 2] * 3;
          const x0 = p[a] + dx, z0 = p[a + 2] + dz, x1 = p[b] + dx, z1 = p[b + 2] + dz, x2 = p[c] + dx, z2 = p[c + 2] + dz;
          if (Math.abs((x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0)) < 1e-9) continue;
          const minX = Math.min(x0, x1, x2), maxX = Math.max(x0, x1, x2);
          // Filed again a period away when within reach of the seam, so both sides see it.
          for (let s = 0; s < 3; s++) {
            const shift = SHIFTS[s];
            if (shift < 0 && maxX < CIRCUMFERENCE - SEAM_REACH) continue;
            if (shift > 0 && minX > SEAM_REACH) continue;
            if (shift === 0 && (maxX < -SEAM_REACH || minX > CIRCUMFERENCE + SEAM_REACH)) continue;
            raw.push(x0 + shift, z0, x1 + shift, z1, x2 + shift, z2);
          }
        }
      }
    }
    const n = raw.length / 6;
    this.count = n;
    this.tris = new Float64Array(n * 10);
    const cells = new Int32Array(GRID_NX * GRID_NZ + 1);
    const span = new Int32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const x0 = raw[i * 6], z0 = raw[i * 6 + 1], x1 = raw[i * 6 + 2], z1 = raw[i * 6 + 3], x2 = raw[i * 6 + 4], z2 = raw[i * 6 + 5];
      const minX = Math.min(x0, x1, x2), maxX = Math.max(x0, x1, x2);
      const minZ = Math.min(z0, z1, z2), maxZ = Math.max(z0, z1, z2);
      const o = i * 10;
      const t = this.tris;
      t[o] = x0; t[o + 1] = z0; t[o + 2] = x1; t[o + 3] = z1; t[o + 4] = x2; t[o + 5] = z2;
      t[o + 6] = minX; t[o + 7] = minZ; t[o + 8] = maxX; t[o + 9] = maxZ;
      const cx0 = cellX(minX), cx1 = cellX(maxX), cz0 = cellZ(minZ), cz1 = cellZ(maxZ);
      span[i * 4] = cx0; span[i * 4 + 1] = cx1; span[i * 4 + 2] = cz0; span[i * 4 + 3] = cz1;
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) cells[cx * GRID_NZ + cz + 1]++;
    }
    for (let k = 1; k < cells.length; k++) cells[k] += cells[k - 1];
    const items = new Int32Array(cells[cells.length - 1]);
    const fill = cells.slice(0, cells.length - 1);
    for (let i = 0; i < n; i++) {
      for (let cx = span[i * 4]; cx <= span[i * 4 + 1]; cx++) {
        for (let cz = span[i * 4 + 2]; cz <= span[i * 4 + 3]; cz++) items[fill[cx * GRID_NZ + cz]++] = i;
      }
    }
    this.cellStart = cells;
    this.cellItems = items;
    this.seen = new Uint32Array(n);
  }

  get triangleCount(): number {
    return this.count;
  }

  /** Visit every triangle whose cell overlaps the box, each once; stop when `visit` returns true. */
  private near(minX: number, minZ: number, maxX: number, maxZ: number, visit: (i: number) => boolean): void {
    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.seen.fill(0);
      this.stamp = 1;
    }
    const cx0 = cellX(minX), cx1 = cellX(maxX), cz0 = cellZ(minZ), cz1 = cellZ(maxZ);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const c = cx * GRID_NZ + cz;
        for (let k = this.cellStart[c]; k < this.cellStart[c + 1]; k++) {
          const i = this.cellItems[k];
          if (this.seen[i] === this.stamp) continue;
          this.seen[i] = this.stamp;
          if (visit(i)) return;
        }
      }
    }
  }

  /**
   * The distance from a polygon's outline to the nearest paving, capped at `limit`. Side by side:
   * each side only looks at the paving near it. (Paving wholly inside a lot would be missed, which
   * the layout cannot make: its blocks lie outside the roads. The tests check that separately.)
   */
  clearance(poly: Polygon, limit: number): number {
    let best = limit;
    const t = this.tris;
    const n = poly.length;
    for (let k = 0; k < n; k++) {
      const [ax, az] = poly[k];
      const [bx, bz] = poly[k + 1 === n ? 0 : k + 1];
      const minX = Math.min(ax, bx), maxX = Math.max(ax, bx), minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
      this.near(minX - best, minZ - best, maxX + best, maxZ + best, (i) => {
        const o = i * 10;
        if (t[o + 6] > maxX + best || t[o + 8] < minX - best || t[o + 7] > maxZ + best || t[o + 9] < minZ - best) return false;
        const x0 = t[o], z0 = t[o + 1], x1 = t[o + 2], z1 = t[o + 3], x2 = t[o + 4], z2 = t[o + 5];
        const d2 = Math.min(
          segmentDistance2(ax, az, bx, bz, x0, z0, x1, z1),
          segmentDistance2(ax, az, bx, bz, x1, z1, x2, z2),
          segmentDistance2(ax, az, bx, bz, x2, z2, x0, z0),
        );
        if (d2 < best * best) best = Math.sqrt(d2);
        return best === 0;
      });
      if (best === 0) return 0;
    }
    return best;
  }

  /** Whether any paving lies inside the polygon (a triangle corner inside it, or it inside one). */
  overlaps(poly: Polygon): boolean {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of poly) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const t = this.tris;
    let hit = false;
    this.near(minX, minZ, maxX, maxZ, (i) => {
      const o = i * 10;
      if (t[o + 6] > maxX || t[o + 8] < minX || t[o + 7] > maxZ || t[o + 9] < minZ) return false;
      const x0 = t[o], z0 = t[o + 1], x1 = t[o + 2], z1 = t[o + 3], x2 = t[o + 4], z2 = t[o + 5];
      hit =
        contains(poly, x0, z0) ||
        contains(poly, x1, z1) ||
        contains(poly, x2, z2) ||
        contains(poly, (x0 + x1 + x2) / 3, (z0 + z1 + z2) / 3) ||
        inTriangle(poly[0][0], poly[0][1], x0, z0, x1, z1, x2, z2);
      return hit;
    });
    return hit;
  }

  /** The distance from a point to the nearest paving, capped at `limit`. */
  pointClearance(x: number, z: number, limit: number): number {
    let best2 = limit * limit;
    const t = this.tris;
    this.near(x - limit, z - limit, x + limit, z + limit, (i) => {
      const o = i * 10;
      const x0 = t[o], z0 = t[o + 1], x1 = t[o + 2], z1 = t[o + 3], x2 = t[o + 4], z2 = t[o + 5];
      if (inTriangle(x, z, x0, z0, x1, z1, x2, z2)) {
        best2 = 0;
        return true;
      }
      best2 = Math.min(best2, pointSegment2(x, z, x0, z0, x1, z1), pointSegment2(x, z, x1, z1, x2, z2), pointSegment2(x, z, x2, z2, x0, z0));
      return false;
    });
    return Math.sqrt(best2);
  }
}

function cellX(x: number): number {
  return Math.max(0, Math.min(GRID_NX - 1, Math.floor((x - GRID_X0) / CELL)));
}

function cellZ(z: number): number {
  return Math.max(0, Math.min(GRID_NZ - 1, Math.floor((z - GRID_Z0) / CELL)));
}

function inTriangle(px: number, pz: number, x0: number, z0: number, x1: number, z1: number, x2: number, z2: number): boolean {
  const d1 = (px - x1) * (z0 - z1) - (x0 - x1) * (pz - z1);
  const d2 = (px - x2) * (z1 - z2) - (x1 - x2) * (pz - z2);
  const d3 = (px - x0) * (z2 - z0) - (x2 - x0) * (pz - z0);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/**
 * A lot kept at least `required` metres from the paving: as it is if it already is, otherwise with
 * the corner nearest the paving cut off square to its bisector, deeper each try; null if no cut
 * short of ruining the lot clears it. The front edge is followed through the cuts.
 */
export function clearLot(
  index: PavingIndex,
  outline: Polygon,
  frontEdge: number,
  required: number,
): { outline: Polygon; frontEdge: number } | null {
  let poly = outline;
  let front = frontEdge;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (index.clearance(poly, required + 0.5) >= required) return { outline: poly, frontEdge: front };
    // The corner closest to the paving.
    let worst = 0;
    let worstD = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const d = index.pointClearance(poly[i][0], poly[i][1], required + 20);
      if (d < worstD) {
        worstD = d;
        worst = i;
      }
    }
    const cut = chamferCorner(poly, worst, required - worstD + 0.4 + attempt * 1.2);
    if (!cut) return null;
    // Follow the front edge: it is the same edge, shifted by one if the cut added a vertex before it.
    const a = poly[front];
    const b = poly[(front + 1) % poly.length];
    let found = -1;
    for (let i = 0; i < cut.length; i++) {
      const p = cut[i];
      const q = cut[(i + 1) % cut.length];
      if (onSegmentLine(p, a, b) && onSegmentLine(q, a, b)) {
        found = i;
        break;
      }
    }
    if (found < 0) return null;
    poly = cut;
    front = found;
  }
  return index.clearance(poly, required + 0.5) >= required ? { outline: poly, frontEdge: front } : null;
}

function onSegmentLine(p: Point2, a: Point2, b: Point2): boolean {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l = Math.hypot(dx, dz);
  return Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / l < 1e-4;
}

/**
 * Cut corner i off with a line square to its bisector, moved in so the corner retreats along the
 * bisector by `depth` metres. Null if the result is not a valid lot.
 */
function chamferCorner(poly: Polygon, i: number, depth: number): Polygon | null {
  const n = poly.length;
  const v = poly[i];
  const prev = poly[(i + n - 1) % n];
  const next = poly[(i + 1) % n];
  const ux = prev[0] - v[0], uz = prev[1] - v[1];
  const wx = next[0] - v[0], wz = next[1] - v[1];
  const lu = Math.hypot(ux, uz), lw = Math.hypot(wx, wz);
  if (lu < 1e-9 || lw < 1e-9) return null;
  let bx = ux / lu + wx / lw;
  let bz = uz / lu + wz / lw;
  const lb = Math.hypot(bx, bz);
  if (lb < 1e-6 || interiorAngle(poly, i) > 179) return null;
  bx /= lb;
  bz /= lb;
  const cut = clipHalfPlane(poly, bx, bz, bx * v[0] + bz * v[1] + Math.max(0.3, depth));
  if (cut.length < 3 || area(cut) < 40) return null;
  return validOutline(cut, MIN_LOT_ANGLE_DEG - 2) ? cut : null;
}
