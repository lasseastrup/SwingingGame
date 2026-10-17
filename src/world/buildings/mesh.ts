/**
 * A builder for extra massing geometry (foundation skirts, landmarks) in the vertex format of Storey's LOD2, so it
 * merges into the same cells and draws with the same facade shader: position, Int8 normal, `fac` (4 floats; zero
 * here), `fac2` (bay 0, kind), and the parameter slot. Kinds 2–4 are plain colours from the slot's row (2 roof,
 * 3 trim, 4 wall). Faces are wound counter-clockwise seen from the side their normal points to.
 */

export type V3 = [number, number, number];

export const KIND_ROOF = 2;
export const KIND_TRIM = 3;
export const KIND_WALL = 4;

export class MassingBuilder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly fac2: number[] = [];
  readonly slot: number[] = [];
  readonly idx: number[] = [];
  /** Current parameter slot and kind for the next faces. */
  s = 0;
  kind = KIND_WALL;

  get count(): number {
    return this.pos.length / 3;
  }

  use(slot: number, kind: number): this {
    this.s = slot;
    this.kind = kind;
    return this;
  }

  private v(p: V3, n: V3): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.fac2.push(0, this.kind);
    this.slot.push(this.s);
    return this.count - 1;
  }

  /** A planar polygon (fan-triangulated: convex only) facing along `n`. */
  poly(pts: V3[], n: V3): void {
    const [a, b, c] = pts;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
    const base = this.count;
    for (const p of pts) this.v(p, n);
    for (let j = 1; j < pts.length - 1; j++) {
      if (flip) this.idx.push(base, base + j + 1, base + j);
      else this.idx.push(base, base + j, base + j + 1);
    }
  }

  /** A quad facing away from `inside` (a point inside the solid it bounds). */
  quadOut(pts: [V3, V3, V3, V3], inside: V3): void {
    const n = faceNormal(pts[0], pts[1], pts[2]);
    const c = centre(pts);
    if (n[0] * (c[0] - inside[0]) + n[1] * (c[1] - inside[1]) + n[2] * (c[2] - inside[2]) < 0) {
      n[0] = -n[0];
      n[1] = -n[1];
      n[2] = -n[2];
    }
    this.poly(pts, n);
  }

  /**
   * A beam: a box of square section `w` from p0 to p1 (any direction), closed at both ends. Used for the
   * lattices of cranes and the legs of water towers.
   */
  beam(p0: V3, p1: V3, w: number, ends = true): void {
    const d = sub(p1, p0);
    const L = len(d);
    if (L < 1e-6) return;
    const ax = scale(d, 1 / L);
    const ref: V3 = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const e1 = normalise(cross(ax, ref));
    const e2 = cross(ax, e1);
    const h = w / 2;
    const corner = (p: V3, a: number, b: number): V3 => [p[0] + (e1[0] * a + e2[0] * b) * h, p[1] + (e1[1] * a + e2[1] * b) * h, p[2] + (e1[2] * a + e2[2] * b) * h];
    const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
    const A = ring.map(([a, b]) => corner(p0, a, b));
    const B = ring.map(([a, b]) => corner(p1, a, b));
    const mid = scale(add(p0, p1), 0.5);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quadOut([A[i], A[j], B[j], B[i]], mid);
    }
    if (ends) {
      this.poly([A[3], A[2], A[1], A[0]], scale(ax, -1));
      this.poly([B[0], B[1], B[2], B[3]], ax);
    }
  }

  /** An axis-aligned box in the building's frame (all six faces). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, skipBottom = false): void {
    const c: V3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    const P = (x: number, y: number, z: number): V3 => [x, y, z];
    this.quadOut([P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], c);
    this.quadOut([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], c);
    this.quadOut([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], c);
    this.quadOut([P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0)], c);
    this.quadOut([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], c);
    if (!skipBottom) this.quadOut([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], c);
  }

  /**
   * A vertical prism (or frustum) round a vertical axis at (x, z): `sides` faces from y0 (radius r0) to y1
   * (radius r1), with a cap on top when `top` and on the bottom when `bottom`.
   */
  prism(x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number, top = true, bottom = false, phase = 0): void {
    const at = (r: number, y: number, i: number): V3 => {
      const a = phase + (i / sides) * Math.PI * 2;
      return [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
    };
    const inside: V3 = [x, (y0 + y1) / 2, z];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      if (r1 > 1e-6) this.quadOut([at(r0, y0, i), at(r0, y0, j), at(r1, y1, j), at(r1, y1, i)], inside);
      else this.triOut(at(r0, y0, i), at(r0, y0, j), [x, y1, z], inside);
    }
    if (top && r1 > 1e-6) this.poly(Array.from({ length: sides }, (_, i) => at(r1, y1, i)), [0, 1, 0]);
    if (bottom) this.poly(Array.from({ length: sides }, (_, i) => at(r0, y0, sides - 1 - i)), [0, -1, 0]);
  }

  /** A triangle facing away from `inside`. */
  triOut(a: V3, b: V3, c: V3, inside: V3): void {
    const n = faceNormal(a, b, c);
    const m = centre([a, b, c]);
    if (n[0] * (m[0] - inside[0]) + n[1] * (m[1] - inside[1]) + n[2] * (m[2] - inside[2]) < 0) {
      n[0] = -n[0];
      n[1] = -n[1];
      n[2] = -n[2];
    }
    this.poly([a, b, c], n);
  }
}

export function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function scale(a: V3, k: number): V3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}
export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function len(a: V3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
export function normalise(a: V3): V3 {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function faceNormal(a: V3, b: V3, c: V3): V3 {
  return normalise(cross(sub(b, a), sub(c, a)));
}
function centre(pts: V3[]): V3 {
  const s: V3 = [0, 0, 0];
  for (const p of pts) {
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
  }
  return scale(s, 1 / pts.length);
}
