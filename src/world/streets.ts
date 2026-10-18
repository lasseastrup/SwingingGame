/**
 * The streets as the simulation sees them (DESIGN §3.3, street steering): which street a point is
 * over and which way it runs there. Built once from the layout's street lines (chart metres) into
 * a grid of segments; `streetAt` takes planet-local points and directions, answers in planet-local
 * directions and allocates nothing, so the swing can ask every step.
 */
import type { StreetLine } from '../contracts/city';
import type { StreetSample, Vec3 } from '../contracts/world';
import { frameAt, localToChart, newFrame, scaleAt } from './chart';

/**
 * A street is found up to this far past its kerb (m): past the sidewalk and the facades, so a hero
 * coming out of a turn wide, or flying over a corner lot, still finds the street ahead.
 */
export const STREET_REACH = 25;
/** How much worse a street counts per metre past its kerb, against the cosine of its angle to `along`. */
const DISTANCE_COST = 0.004;
/** Grid cell size (m). */
const CELL = 25;

export class StreetIndex {
  /** Segment ends, unit directions, lengths and half widths, by segment. */
  private readonly ax: Float64Array;
  private readonly az: Float64Array;
  private readonly dx: Float64Array;
  private readonly dz: Float64Array;
  private readonly len: Float64Array;
  private readonly half: Float64Array;
  /** The grid: the segments near each cell, as a flat list with offsets per cell. */
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly start: Int32Array;
  private readonly items: Int32Array;

  private readonly c = { x: 0, y: 0, z: 0 };
  private readonly frame = newFrame();

  constructor(streets: readonly StreetLine[]) {
    const ax: number[] = [];
    const az: number[] = [];
    const bx: number[] = [];
    const bz: number[] = [];
    const half: number[] = [];
    for (const s of streets) {
      const n = s.points.length;
      const last = s.closed ? n : n - 1;
      for (let i = 0; i < last; i++) {
        const a = s.points[i];
        const b = s.points[(i + 1) % n];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
        ax.push(a[0]);
        az.push(a[1]);
        bx.push(b[0]);
        bz.push(b[1]);
        half.push(s.width / 2);
      }
    }
    const count = ax.length;
    this.ax = Float64Array.from(ax);
    this.az = Float64Array.from(az);
    this.dx = new Float64Array(count);
    this.dz = new Float64Array(count);
    this.len = new Float64Array(count);
    this.half = Float64Array.from(half);
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      const l = Math.hypot(bx[i] - ax[i], bz[i] - az[i]);
      this.len[i] = l;
      this.dx[i] = (bx[i] - ax[i]) / l;
      this.dz[i] = (bz[i] - az[i]) / l;
      const r = half[i] + STREET_REACH;
      minX = Math.min(minX, ax[i] - r, bx[i] - r);
      minZ = Math.min(minZ, az[i] - r, bz[i] - r);
      maxX = Math.max(maxX, ax[i] + r, bx[i] + r);
      maxZ = Math.max(maxZ, az[i] + r, bz[i] + r);
    }
    if (count === 0) minX = minZ = maxX = maxZ = 0;
    this.x0 = minX;
    this.z0 = minZ;
    this.nx = Math.max(1, Math.ceil((maxX - minX) / CELL));
    this.nz = Math.max(1, Math.ceil((maxZ - minZ) / CELL));
    // Each segment goes in every cell its reach's bounding box touches.
    const cells: number[][] = Array.from({ length: this.nx * this.nz }, () => []);
    for (let i = 0; i < count; i++) {
      const r = half[i] + STREET_REACH;
      const i0 = this.cellX(Math.min(ax[i], bx[i]) - r);
      const i1 = this.cellX(Math.max(ax[i], bx[i]) + r);
      const j0 = this.cellZ(Math.min(az[i], bz[i]) - r);
      const j1 = this.cellZ(Math.max(az[i], bz[i]) + r);
      for (let cj = j0; cj <= j1; cj++) for (let ci = i0; ci <= i1; ci++) cells[cj * this.nx + ci].push(i);
    }
    this.start = new Int32Array(cells.length + 1);
    for (let k = 0; k < cells.length; k++) this.start[k + 1] = this.start[k] + cells[k].length;
    this.items = new Int32Array(this.start[cells.length]);
    for (let k = 0; k < cells.length; k++) this.items.set(cells[k], this.start[k]);
  }

  /**
   * `WorldQuery.streetAt`: the street near `p` running nearest `along` (within STREET_REACH of its
   * kerb); false when there is none.
   */
  streetAt(p: Vec3, along: Vec3, out: StreetSample): boolean {
    const c = localToChart(p.x, p.y, p.z, this.c);
    const ci = Math.floor((c.x - this.x0) / CELL);
    const cj = Math.floor((c.z - this.z0) / CELL);
    if (ci < 0 || cj < 0 || ci >= this.nx || cj >= this.nz) return false;
    const f = frameAt(c.x, c.z, this.frame);
    // `along` in chart terms.
    const ux = along.x * f.east.x + along.y * f.east.y + along.z * f.east.z;
    const uz = along.x * f.south.x + along.y * f.south.y + along.z * f.south.z;
    let best = -1;
    let bestScore = -Infinity;
    let bestDist = Infinity;
    let bestT = 0;
    const k = cj * this.nx + ci;
    for (let n = this.start[k]; n < this.start[k + 1]; n++) {
      const i = this.items[n];
      const rx = c.x - this.ax[i];
      const rz = c.z - this.az[i];
      const t = Math.max(0, Math.min(this.len[i], rx * this.dx[i] + rz * this.dz[i]));
      const dist = Math.hypot(rx - this.dx[i] * t, rz - this.dz[i] * t);
      const out = dist - this.half[i];
      if (out > STREET_REACH) continue;
      // The street running nearest `along`, less a little for each metre past its kerb: where
      // streets meet, the one the hero is turning into; between parallel ones, the hero's own.
      const score = Math.abs(ux * this.dx[i] + uz * this.dz[i]) - DISTANCE_COST * Math.max(0, out);
      if (score > bestScore + 1e-9 || (score > bestScore - 1e-9 && dist < bestDist)) {
        best = i;
        bestScore = score;
        bestDist = dist;
        bestT = t;
      }
    }
    if (best < 0) return false;
    const sign = ux * this.dx[best] + uz * this.dz[best] < 0 ? -1 : 1;
    const sdx = this.dx[best] * sign;
    const sdz = this.dz[best] * sign;
    // The frame is orthonormal, so this is a unit vector.
    const d = out.direction;
    d.x = f.east.x * sdx + f.south.x * sdz;
    d.y = f.east.y * sdx + f.south.y * sdz;
    d.z = f.east.z * sdx + f.south.z * sdz;
    // Left of travel (dx, dz) on the chart is (dz, −dx) (x east, z south); chart metres to sphere metres.
    const qx = this.ax[best] + this.dx[best] * bestT;
    const qz = this.az[best] + this.dz[best] * bestT;
    const scale = scaleAt(c.x, c.z);
    out.offset = ((c.x - qx) * sdz - (c.z - qz) * sdx) * scale;
    out.distance = bestDist * scale;
    out.halfWidth = this.half[best] * scale;
    return true;
  }

  private cellX(x: number): number {
    return Math.min(this.nx - 1, Math.max(0, Math.floor((x - this.x0) / CELL)));
  }

  private cellZ(z: number): number {
    return Math.min(this.nz - 1, Math.max(0, Math.floor((z - this.z0) / CELL)));
  }
}
