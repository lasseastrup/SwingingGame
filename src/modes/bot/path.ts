/**
 * A course's path (planet-local points on the ground) for a bot: where along it the hero is, how far
 * to the side, and which way it runs there. Projection drops the hero onto the path's sphere first,
 * so height does not count as being off the path. Allocation-free after construction.
 */
import type { Vec3 } from '../../contracts/world';

export interface PathProjection {
  /** Distance along the path (m). */
  along: number;
  /** Distance from the path, on the ground (m). */
  lateral: number;
  /** Index of the segment the projection is on. */
  segment: number;
  /** Unit direction of that segment. */
  tangent: Vec3;
}

export class CoursePath {
  readonly cumulative: number[];
  readonly length: number;

  constructor(readonly points: readonly Vec3[]) {
    const c = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      c.push(c[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
    this.cumulative = c;
    this.length = c[c.length - 1] ?? 0;
  }

  /**
   * Project `p` onto the path, searching `window` segments either side of `hint` (the last segment
   * found), or the whole path when the hint is negative. Writes into `out`.
   */
  project(p: Vec3, hint: number, window: number, out: PathProjection): PathProjection {
    const pts = this.points;
    const n = pts.length - 1;
    const i0 = hint < 0 ? 0 : Math.max(0, hint - window);
    const i1 = hint < 0 ? n - 1 : Math.min(n - 1, hint + window);
    const r = Math.hypot(p.x, p.y, p.z);
    let best = Infinity;
    for (let i = i0; i <= i1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ra = Math.hypot(a.x, a.y, a.z);
      const qx = (p.x / r) * ra;
      const qy = (p.y / r) * ra;
      const qz = (p.z / r) * ra;
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const abz = b.z - a.z;
      const l2 = abx * abx + aby * aby + abz * abz;
      if (l2 < 1e-12) continue;
      let t = ((qx - a.x) * abx + (qy - a.y) * aby + (qz - a.z) * abz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = qx - (a.x + abx * t);
      const dy = qy - (a.y + aby * t);
      const dz = qz - (a.z + abz * t);
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) {
        best = d;
        const l = Math.sqrt(l2);
        out.along = this.cumulative[i] + t * l;
        out.segment = i;
        out.tangent.x = abx / l;
        out.tangent.y = aby / l;
        out.tangent.z = abz / l;
      }
    }
    out.lateral = Math.sqrt(best);
    return out;
  }

  /** The point `along` metres down the path (clamped to its ends). */
  pointAt(along: number, out: Vec3): Vec3 {
    const c = this.cumulative;
    const pts = this.points;
    if (along <= 0) return copy(out, pts[0]);
    if (along >= this.length) return copy(out, pts[pts.length - 1]);
    let lo = 0;
    let hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= along) lo = mid;
      else hi = mid;
    }
    const f = (along - c[lo]) / Math.max(1e-9, c[hi] - c[lo]);
    const a = pts[lo];
    const b = pts[hi];
    out.x = a.x + (b.x - a.x) * f;
    out.y = a.y + (b.y - a.y) * f;
    out.z = a.z + (b.z - a.z) * f;
    return out;
  }
}

export function newProjection(): PathProjection {
  return { along: 0, lateral: 0, segment: 0, tangent: { x: 1, y: 0, z: 0 } };
}

function copy(out: Vec3, a: Vec3): Vec3 {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}
