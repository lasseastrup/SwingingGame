/**
 * The toymaker's lathe: everything a puppet is made of that is not a hose is turned from rings.
 *
 * A shape is a list of closed pieces (blobs, capsules, bent tubes, turned profiles, rounded boxes),
 * each a stack of rings with a superellipse cross-section. The same shape can be baked at any
 * number of segments, into a geometry of its own (the named cast) or into a grid of fixed size
 * (the crowd's wardrobe: every hat has the same topology, so a crowd in forty different hats is
 * one draw). Pieces begin and end in a point, so in a grid the quads that join one piece to the
 * next have no area.
 *
 * Two identical rings in a row make a crease; otherwise normals are smooth.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

export type V3 = readonly [number, number, number];

/** How the following pieces are painted and what they hang on. */
export interface Style {
  node: number;
  ink: number;
  gloss: number;
  /** A second node and how much of it (for pieces that bend with two). */
  node2: number;
  blend: number;
  /** Baked darkness (1 none). */
  ao: number;
  /** How the fragment shader paints it (geometry.ts MODE); plain when missing. */
  mode?: number;
}

interface Ring {
  cx: number;
  cy: number;
  cz: number;
  ux: number;
  uy: number;
  uz: number;
  vx: number;
  vy: number;
  vz: number;
  /** Superellipse exponent of the cross-section (2 = ellipse, 8 = rounded box). */
  e: number;
  style: Style;
  /** First ring of a piece. */
  start: boolean;
  /** Push along an axis by angle (0 at the front, + to the left): hairlines, hems. */
  wave?: { x: number; y: number; z: number; at: (angle: number) => number; k: number };
}

export interface BlobOptions {
  at: V3;
  r: V3;
  /** Euler angles (rad, YXZ). */
  rot?: V3;
  rings?: number;
  /** Cross-section exponent, and the profile's (2 = round). */
  e?: number;
  ev?: number;
  /** Only the part between these heights, −1 (bottom pole) to 1 (top pole); the cut is closed flat. */
  from?: number;
  to?: number;
  /** Shape of the lower cut edge: metres up the axis by angle (0 front, + left). Fades out over the blob. */
  hem?: (angle: number) => number;
}

export interface TubeOptions {
  /** Flatten the section: radius across the bend divided by the radius along it. */
  flat?: number;
  e?: number;
  /** Rings in each rounded end (0: a flat end). */
  cap?: number;
  /** The direction the flat side faces at the start. */
  ref?: V3;
}

const q = new Quaternion();
const eu = new Euler();
const m4 = new Matrix4();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const d = new Vector3();

/** A smooth curve through a few points (Catmull-Rom), `n` steps between each two: paths for `tube`. */
export function curve(points: readonly V3[], n: number): V3[] {
  const out: V3[] = [];
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const f = (j: 0 | 1 | 2) =>
        0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t);
      out.push([f(0), f(1), f(2)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** As many numbers as `curve` makes of points, between the ones given for each point. */
export function along(values: readonly number[], n: number): number[] {
  return curve(values.map((v) => [v, 0, 0] as V3), n).map((p) => p[0]);
}

export class Shape {
  readonly rings: Ring[] = [];
  private style: Style = { node: 0, ink: 0, gloss: 0.25, node2: 0, blend: 0, ao: 1 };
  /** Multiplies the ring counts of blobs and tubes (less than 1 for the far level of detail). */
  constructor(readonly detail = 1) {}

  /** Hang what follows on a node. */
  on(node: number, node2 = node, blend = 0): this {
    this.style = { ...this.style, node, node2, blend };
    return this;
  }

  /** Paint what follows. */
  ink(ink: number, gloss = 0.25, ao = 1): this {
    this.style = { ...this.style, ink, gloss, ao };
    return this;
  }

  private n(rings: number, least = 3): number {
    return Math.max(least, Math.round(rings * this.detail));
  }

  private push(start: boolean, cx: number, cy: number, cz: number, u: Vector3, v: Vector3, r: number, e: number): void {
    this.rings.push({
      cx, cy, cz,
      ux: u.x * r, uy: u.y * r, uz: u.z * r,
      vx: v.x * r, vy: v.y * r, vz: v.z * r,
      e, style: this.style, start,
    });
  }

  /** An ellipsoid (or a slice of one). */
  blob(o: BlobOptions): this {
    const rot = o.rot ?? [0, 0, 0];
    q.setFromEuler(eu.set(rot[0], rot[1], rot[2], 'YXZ'));
    const from = o.from ?? -1;
    const to = o.to ?? 1;
    const p0 = Math.asin(from);
    const p1 = Math.asin(to);
    const n = this.n(o.rings ?? 7, 4);
    const ev = 2 / (o.ev ?? 2);
    const rings: [number, number][] = [];
    if (from > -1) rings.push([0, sgnPow(Math.sin(p0), ev)]);
    for (let k = 0; k < n; k++) {
      const p = p0 + ((p1 - p0) * k) / (n - 1);
      const r = Math.max(0, Math.cos(p));
      const at: [number, number] = [r < 1e-6 ? 0 : r ** ev, sgnPow(Math.sin(p), ev)];
      // A cut edge is a crease.
      if (k === 0 && from > -1) rings.push([...at]);
      rings.push(at);
      if (k === n - 1 && to < 1) rings.push([...at]);
    }
    if (to < 1) rings.push([0, sgnPow(Math.sin(p1), ev)]);
    const axis = d.set(0, 1, 0).applyQuaternion(q).clone();
    const y0 = rings[1]?.[1] ?? 0;
    rings.forEach(([r, y], k) => {
      const at = a.set(0, y * o.r[1], 0).applyQuaternion(q);
      const u = b.set(0, 0, o.r[2]).applyQuaternion(q);
      const v = c.set(o.r[0], 0, 0).applyQuaternion(q);
      this.push(k === 0, o.at[0] + at.x, o.at[1] + at.y, o.at[2] + at.z, u, v, r, o.e ?? 2);
      if (o.hem && r > 0) {
        const fade = Math.max(0, 1 - (y - y0) / 0.75) ** 2;
        if (fade > 0) this.rings[this.rings.length - 1].wave = { x: axis.x, y: axis.y, z: axis.z, at: o.hem, k: fade };
      }
    });
    return this;
  }

  /** A turned profile: [radius, height] pairs from the bottom up, closed at both ends. */
  lathe(profile: readonly (readonly [number, number])[], o: { at?: V3; rot?: V3; sx?: number; sz?: number; e?: number } = {}): this {
    const rot = o.rot ?? [0, 0, 0];
    const at = o.at ?? [0, 0, 0];
    q.setFromEuler(eu.set(rot[0], rot[1], rot[2], 'YXZ'));
    const pts = [...profile];
    if (pts[0][0] > 0) pts.unshift([0, pts[0][1]]);
    if (pts[pts.length - 1][0] > 0) pts.push([0, pts[pts.length - 1][1]]);
    pts.forEach(([r, y], k) => {
      const p = a.set(0, y, 0).applyQuaternion(q);
      const u = b.set(0, 0, o.sz ?? 1).applyQuaternion(q);
      const v = c.set(o.sx ?? 1, 0, 0).applyQuaternion(q);
      this.push(k === 0, at[0] + p.x, at[1] + p.y, at[2] + p.z, u, v, r, o.e ?? 2);
    });
    return this;
  }

  /** A hull (a car's, say): sections square to z, each `w` by `h` (half) about (0, y, z) with corners as square as `e`, closed at both ends. */
  hull(sections: readonly (readonly [z: number, y: number, w: number, h: number, e?: number])[], o: { at?: V3; rot?: V3 } = {}): this {
    const rot = o.rot ?? [0, 0, 0];
    const at = o.at ?? [0, 0, 0];
    q.setFromEuler(eu.set(rot[0], rot[1], rot[2], 'YXZ'));
    const ring = (first: boolean, s: readonly [number, number, number, number, number?], k: number) => {
      const p = a.set(0, s[1], s[0]).applyQuaternion(q);
      const u = b.set(0, s[3] * k, 0).applyQuaternion(q);
      const v = c.set(s[2] * k, 0, 0).applyQuaternion(q);
      this.push(first, at[0] + p.x, at[1] + p.y, at[2] + p.z, u, v, 1, s[4] ?? 3);
    };
    ring(true, sections[0], 0);
    for (const s of sections) ring(false, s, 1);
    ring(false, sections[sections.length - 1], 0);
    return this;
  }

  /** A box with rounded edges, `size` full extents. */
  box(at: V3, size: V3, o: { rot?: V3; round?: number; e?: number } = {}): this {
    const r = Math.min(o.round ?? 0.2, 1);
    const h = size[1] / 2;
    const bevel = Math.min(size[0], size[1], size[2]) * 0.5 * r;
    const k = 1 - bevel / Math.max(size[0], size[2], 1e-6) * 2;
    return this.lathe(
      [
        [k, -h],
        [1, -h + bevel],
        [1, -h + bevel],
        [1, h - bevel],
        [1, h - bevel],
        [k, h],
      ],
      { at, rot: o.rot, sx: size[0] / 2, sz: size[2] / 2, e: o.e ?? 7 },
    );
  }

  /** A plain box in four rings, square-edged (cards, sticks): cheap, and its faces are flat. */
  slab(at: V3, size: V3, rot?: V3): this {
    const h = size[1] / 2;
    return this.lathe([[0, -h], [1, -h], [1, h], [0, h]], { at, rot, sx: size[0] / 2, sz: size[2] / 2, e: 60 });
  }

  /** A tube through points, with a radius at each, round at both ends. */
  tube(points: readonly V3[], radii: number | readonly number[], o: TubeOptions = {}): this {
    const n = points.length;
    const rad = (i: number) => (typeof radii === 'number' ? radii : radii[Math.min(i, radii.length - 1)]);
    const flat = o.flat ?? 1;
    const cap = o.cap ?? 2;
    const e = o.e ?? 2;
    const tangent = (i: number, out: Vector3) => {
      const p = points[Math.max(0, i - 1)];
      const s = points[Math.min(n - 1, i + 1)];
      return out.set(s[0] - p[0], s[1] - p[1], s[2] - p[2]).normalize();
    };
    const t = new Vector3();
    const u = new Vector3();
    const v = new Vector3();
    tangent(0, t);
    const ref = o.ref ?? (Math.abs(t.y) > 0.9 ? [0, 0, 1] : [0, 1, 0]);
    u.set(ref[0], ref[1], ref[2]).addScaledVector(t, -(ref[0] * t.x + ref[1] * t.y + ref[2] * t.z)).normalize();
    let first = true;
    const ring = (p: V3, along: number, r: number) => {
      v.crossVectors(t, u).multiplyScalar(flat);
      this.push(first, p[0] + t.x * along, p[1] + t.y * along, p[2] + t.z * along, u, v, r, e);
      first = false;
    };
    const r0 = rad(0);
    ring(points[0], cap > 0 ? -r0 * 0.96 : 0, 0);
    for (let k = 1; k < cap; k++) {
      const f = (k / cap) * (Math.PI / 2);
      ring(points[0], -r0 * 0.96 * Math.cos(f), r0 * Math.sin(f));
    }
    if (cap === 0) ring(points[0], 0, r0);
    for (let i = 0; i < n; i++) {
      tangent(i, t);
      // Carry the frame along the tube.
      u.addScaledVector(t, -u.dot(t)).normalize();
      ring(points[i], 0, rad(i));
    }
    const r1 = rad(n - 1);
    if (cap === 0) ring(points[n - 1], 0, r1);
    for (let k = cap - 1; k > 0; k--) {
      const f = (k / cap) * (Math.PI / 2);
      ring(points[n - 1], r1 * 0.96 * Math.cos(f), r1 * Math.sin(f));
    }
    ring(points[n - 1], cap > 0 ? r1 * 0.96 : 0, 0);
    return this;
  }

  /** A straight peg with round ends. */
  capsule(p0: V3, p1: V3, r0: number, r1 = r0, o: TubeOptions = {}): this {
    return this.tube([p0, p1], [r0, r1], o);
  }

  /** A ring (torus) lying in the plane square to `axis`. */
  torus(at: V3, R: number, r: number, o: { axis?: V3; arc?: [number, number]; steps?: number; sx?: number } = {}): this {
    const axis = o.axis ?? [0, 1, 0];
    a.set(axis[0], axis[1], axis[2]).normalize();
    m4.identity();
    const x = Math.abs(a.x) > 0.8 ? d.set(0, 1, 0) : d.set(1, 0, 0);
    const ex = x.clone().addScaledVector(a, -x.dot(a)).normalize();
    const ey = new Vector3().crossVectors(a, ex);
    const [f0, f1] = o.arc ?? [0, Math.PI * 2];
    const steps = this.n(o.steps ?? 14, 6);
    const pts: V3[] = [];
    for (let k = 0; k <= steps; k++) {
      const f = f0 + ((f1 - f0) * k) / steps;
      const cs = Math.cos(f) * R * (o.sx ?? 1);
      const sn = Math.sin(f) * R;
      pts.push([at[0] + ex.x * cs + ey.x * sn, at[1] + ex.y * cs + ey.y * sn, at[2] + ex.z * cs + ey.z * sn]);
    }
    return this.tube(pts, r, { ref: axis, cap: f1 - f0 > 6.2 ? 0 : 1 });
  }

  /** Mirror everything added since `from` (a ring count) across x = 0, as new pieces. */
  mirror(from: number, node?: (n: number) => number): this {
    const end = this.rings.length;
    for (let i = from; i < end; i++) {
      const r = this.rings[i];
      const style = node ? { ...r.style, node: node(r.style.node), node2: node(r.style.node2) } : r.style;
      this.rings.push({ ...r, cx: -r.cx, ux: -r.ux, vx: -r.vx, style });
    }
    return this;
  }

  /**
   * Take rings away until at most `most` are left, each time the one that is missed least: for a
   * figure so far off that only its outline counts.
   */
  thin(most: number): this {
    const { rings } = this;
    /** How far a ring's points are from the straight lines that would join its neighbours' without it. */
    const missed = (i: number): number => {
      const p = rings[i - 1], r = rings[i], n = rings[i + 1];
      if (r.start || !n || n.start) return Infinity;
      let most = 0;
      for (const k of ['u', 'v'] as const) {
        for (const side of [1, -1]) {
          a.set(p.cx, p.cy, p.cz).addScaledVector(b.set(p[`${k}x`], p[`${k}y`], p[`${k}z`]), side);
          c.set(n.cx, n.cy, n.cz).addScaledVector(b.set(n[`${k}x`], n[`${k}y`], n[`${k}z`]), side).sub(a);
          d.set(r.cx, r.cy, r.cz).addScaledVector(b.set(r[`${k}x`], r[`${k}y`], r[`${k}z`]), side).sub(a);
          const t = Math.min(1, Math.max(0, d.dot(c) / (c.lengthSq() || 1)));
          most = Math.max(most, d.addScaledVector(c, -t).length());
        }
      }
      return most;
    };
    const point = (r: Ring): boolean => Math.hypot(r.ux, r.uy, r.uz) + Math.hypot(r.vx, r.vy, r.vz) < 1e-6;
    while (rings.length > most) {
      let least = Infinity;
      let at = -1;
      for (let i = 1; i < rings.length; i++) {
        const m = missed(i);
        if (m < least) {
          least = m;
          at = i;
        }
      }
      if (at < 0) break;
      rings.splice(at, 1);
      // Two ends with nothing between them are nothing.
      if (rings[at - 1].start && (rings[at + 1]?.start ?? true) && point(rings[at - 1]) && point(rings[at])) rings.splice(at - 1, 2);
    }
    return this;
  }

  /** Rings so far (for `mirror`). */
  get mark(): number {
    return this.rings.length;
  }

  /**
   * Bake the rings into a grid of `segments` points each: positions, normals and styles, one entry
   * a point. Pieces are wound outwards whatever way their rings were listed.
   */
  bake(segments: number): BakedShape {
    const rings = this.rings;
    const R = rings.length;
    const S = segments;
    const pos = new Float32Array(R * S * 3);
    const nrm = new Float32Array(R * S * 3);
    const style: Style[] = [];
    let i0 = 0;
    while (i0 < R) {
      let i1 = i0 + 1;
      while (i1 < R && !rings[i1].start) i1++;
      layRings(rings, i0, i1, S, pos, 1);
      if (volume(pos, i0, i1, S) < 0) layRings(rings, i0, i1, S, pos, -1);
      pieceNormals(rings, pos, nrm, i0, i1, S);
      for (let i = i0; i < i1; i++) style.push(rings[i].style);
      i0 = i1;
    }
    return { rings: R, segments: S, pos, nrm, style, starts: rings.map((r) => r.start) };
  }
}

export interface BakedShape {
  rings: number;
  segments: number;
  /** rings × segments points. */
  pos: Float32Array;
  nrm: Float32Array;
  /** One style a ring. */
  style: Style[];
  starts: boolean[];
}

function sgnPow(x: number, p: number): number {
  return Math.sign(x) * Math.abs(x) ** p;
}

function layRings(rings: Ring[], i0: number, i1: number, S: number, pos: Float32Array, dir: number): void {
  for (let i = i0; i < i1; i++) {
    const r = rings[i];
    for (let s = 0; s < S; s++) {
      const f = ((s + 0.5) / S) * Math.PI * 2 * dir;
      const p = 2 / r.e;
      const cs = sgnPow(Math.cos(f), p);
      const sn = sgnPow(Math.sin(f), p);
      const o = (i * S + s) * 3;
      let w = 0;
      if (r.wave) {
        const turn = f > Math.PI ? f - Math.PI * 2 : f < -Math.PI ? f + Math.PI * 2 : f;
        w = r.wave.at(turn) * r.wave.k;
      }
      pos[o] = r.cx + r.ux * cs + r.vx * sn + (r.wave ? r.wave.x * w : 0);
      pos[o + 1] = r.cy + r.uy * cs + r.vy * sn + (r.wave ? r.wave.y * w : 0);
      pos[o + 2] = r.cz + r.uz * cs + r.vz * sn + (r.wave ? r.wave.z * w : 0);
    }
  }
}

/** Signed volume of a piece with the quads (i, s) (i, s+1) (i+1, s+1) (i+1, s). */
function volume(p: Float32Array, i0: number, i1: number, S: number): number {
  let v = 0;
  // About the piece's own first point, so that a thin piece far from the origin is still measured well.
  const ox = p[i0 * S * 3];
  const oy = p[i0 * S * 3 + 1];
  const oz = p[i0 * S * 3 + 2];
  const tri = (a: number, b: number, c: number) => {
    const ax = p[a] - ox, ay = p[a + 1] - oy, az = p[a + 2] - oz;
    const bx = p[b] - ox, by = p[b + 1] - oy, bz = p[b + 2] - oz;
    const cx = p[c] - ox, cy = p[c + 1] - oy, cz = p[c + 2] - oz;
    v += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  };
  for (let i = i0; i < i1 - 1; i++) {
    for (let s = 0; s < S; s++) {
      const s1 = (s + 1) % S;
      const A = (i * S + s) * 3;
      const B = (i * S + s1) * 3;
      const C = ((i + 1) * S + s1) * 3;
      const D = ((i + 1) * S + s) * 3;
      tri(A, B, C);
      tri(A, C, D);
    }
  }
  return v;
}

function pieceNormals(rings: Ring[], p: Float32Array, n: Float32Array, i0: number, i1: number, S: number): void {
  const add = (o: number, x: number, y: number, z: number) => {
    n[o] += x;
    n[o + 1] += y;
    n[o + 2] += z;
  };
  const tri = (a: number, b: number, c: number) => {
    const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
    const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
    const x = e1y * e2z - e1z * e2y;
    const y = e1z * e2x - e1x * e2z;
    const z = e1x * e2y - e1y * e2x;
    add(a, x, y, z);
    add(b, x, y, z);
    add(c, x, y, z);
  };
  for (let i = i0; i < i1 - 1; i++) {
    for (let s = 0; s < S; s++) {
      const s1 = (s + 1) % S;
      const A = (i * S + s) * 3;
      const B = (i * S + s1) * 3;
      const C = ((i + 1) * S + s1) * 3;
      const D = ((i + 1) * S + s) * 3;
      tri(A, B, C);
      tri(A, C, D);
    }
  }
  for (let i = i0; i < i1; i++) {
    const r = rings[i];
    const size = Math.abs(r.ux) + Math.abs(r.uy) + Math.abs(r.uz) + Math.abs(r.vx) + Math.abs(r.vy) + Math.abs(r.vz);
    if (size < 1e-7) {
      // A pole: one normal for all its points.
      let x = 0;
      let y = 0;
      let z = 0;
      for (let s = 0; s < S; s++) {
        const o = (i * S + s) * 3;
        x += n[o];
        y += n[o + 1];
        z += n[o + 2];
      }
      for (let s = 0; s < S; s++) {
        const o = (i * S + s) * 3;
        n[o] = x;
        n[o + 1] = y;
        n[o + 2] = z;
      }
    }
    for (let s = 0; s < S; s++) {
      const o = (i * S + s) * 3;
      const l = Math.hypot(n[o], n[o + 1], n[o + 2]);
      if (l > 1e-12) {
        n[o] /= l;
        n[o + 1] /= l;
        n[o + 2] /= l;
      } else {
        n[o + 1] = 1;
      }
    }
  }
}
