/**
 * The toy workshop: builds the geometry of everything in the living city that is not a person (cars,
 * bins, balloons, pigeons) out of a handful of rounded primitives, in one vertex format.
 *
 * A model is a function that calls these primitives on a `Toy`; the same function called with another
 * `detail` makes the model for farther away (0 close up, 1 across the street, 2 down the road), with
 * fewer segments and without the small parts, so the versions never drift apart.
 *
 * What a vertex carries besides its place and normal is read by the one shader that draws it all
 * (`toyMaterial.ts`): its colour, how much of the vehicle's own paint shows, how glossy it is, what
 * moves it (a wheel turns about its hub, an eyelid about its hinge), what lights it (a brake light),
 * and where in the picture atlas its decoration is.
 *
 * The model frame is the hero's: x to its left, y up, z forward, metres, the origin on the ground
 * under the middle. Normals are worked out from the finished shape (a surface's own neighbours, or a
 * box's rounding), so shapes may be bent at will.
 */
import * as THREE from 'three';

/** What moves a part. The body leans on its springs; `still` parts do not, and what `dangle`s from them swings on its own. */
export const MOVE = { body: 0, still: 1, wheel: 2, steer: 3, lid: 4, arm: 5, wing: 6, spin: 7, beacon: 8, sway: 9, dangle: 10 } as const;
/** What lights a part: see the instance data in `toyBatch.ts`. `skin` is a balloon's: a flame inside, brightest at phase 0. */
export const GLOW = { none: 0, head: 1, tail: 2, left: 3, right: 4, beacon: 5, window: 6, sign: 7, skin: 8 } as const;
/** Where a part's picture is: nowhere, at its uv in the atlas, or in the instance's own livery or plate cell. */
export const ART = { none: 0, atlas: 1, livery: 2, plate: 3 } as const;

/** What a part is made of. */
export interface Stuff {
  /** sRGB, 0…255. */
  r: number;
  g: number;
  b: number;
  /** How much the instance's paint shows through the colour, 0…255. */
  paint: number;
  /** 0 rubber … ~130 paint … ~200 glass … 255 chrome. */
  gloss: number;
  glow: number;
  art: number;
}

export function stuff(hex: number, o: { paint?: number; gloss?: number; glow?: number; art?: number } = {}): Stuff {
  return {
    r: (hex >> 16) & 255,
    g: (hex >> 8) & 255,
    b: hex & 255,
    paint: Math.round((o.paint ?? 0) * 255),
    gloss: Math.round((o.gloss ?? 0.3) * 255),
    glow: o.glow ?? GLOW.none,
    art: o.art ?? ART.none,
  };
}

/** A rectangle of the atlas: left, top, right, bottom, 0…1. */
export type Rect = readonly [number, number, number, number];

/** Pivots are stored as fractions of this (m). */
export const PIVOT_RANGE = 16;

/** A cross-section of a loft: at `at` along its axis, half-width `a`, reaching from `b0` to `b1`. */
export interface Slice {
  at: number;
  a: number;
  b0: number;
  b1: number;
  /** Corner radius at the `b1` side, and at the `b0` side (default the same). */
  r: number;
  r0?: number;
  /** Half-width at the `b0` side, when it differs. */
  a0?: number;
  /** How far the flats belly out in their middle: across the b sides, and across the a sides (m). */
  bowB?: number;
  bowA?: number;
}

/** The sides of a loft's ring, as its colour rule sees them. */
export const SIDE = { corner: 0, b1: 1, right: 2, b0: 3, left: 4 } as const;

export interface RingSpec {
  /** Segments round each corner. */
  round: number;
  /** Where the flat sides are cut into panes: fractions from corner to corner. */
  b1?: readonly number[];
  right?: readonly number[];
  b0?: readonly number[];
  left?: readonly number[];
}

type At = (i: number, j: number, out: Float64Array) => void;

const MAX_V = 30000;
const MAX_I = 120000;
/** Scratch, shared by all toys: models are built one at a time. */
const V = {
  pos: new Float32Array(MAX_V * 3),
  nrm: new Int8Array(MAX_V * 4),
  tint: new Uint8Array(MAX_V * 4),
  part: new Uint8Array(MAX_V * 4),
  pivot: new Int16Array(MAX_V * 4),
  uv: new Uint16Array(MAX_V * 2),
  idx: new Uint32Array(MAX_I),
};
const MAX_GRID = 12000;
const gp = new Float64Array(MAX_GRID * 3);
const gn = new Float64Array(MAX_GRID * 3);
const gu = new Float64Array(MAX_GRID * 2);
const remap = new Int32Array(MAX_GRID);
const O = new Float64Array(5);

export class Toy {
  /** 0 close up … 2 far away. */
  readonly detail: number;
  /** How dark things get towards the ground and underneath: the shade a parked car stands in. */
  shadeTop = 0.7;
  shadeLow = 0.62;
  /** How much darker still what faces straight down is. Nothing, for things that are looked at from below. */
  shadeUnder = 0.3;
  move: number = MOVE.body;
  /** What the part turns about, model frame; and its place in a row (how far along an arm it is). */
  private pivot: readonly number[] = [0, 0, 0];
  phase = 0;
  /** For a skin with a lamp behind it: how far from the lamp a point is (0 next to it … 1 out of its reach). Without one, `phase` says. */
  lamp: ((x: number, y: number, z: number) => number) | null = null;
  private vertices = 0;
  private indices = 0;
  /** The current frame: a 3×3 matrix by rows and a translation. */
  private m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  private flipped = false;

  constructor(detail: number) {
    this.detail = detail;
  }

  get triangles(): number {
    return this.indices / 3;
  }

  /** Segments for this detail: `n` close up, about half across the street, a quarter down the road. */
  seg(n: number, least = 4): number {
    return Math.max(least, Math.round(n / (this.detail === 0 ? 1 : this.detail === 1 ? 1.9 : 3.2)));
  }

  // -------------------------------------------------------------------------------------------
  // Frames

  /** Runs `fn` with the frame moved to (x, y, z), turned (radians, about y, then x, then z) and scaled. */
  put(x: number, y: number, z: number, fn: () => void, o: { yaw?: number; pitch?: number; roll?: number; scale?: number | readonly [number, number, number] } = {}): void {
    const before = this.m;
    const flipped = this.flipped;
    const cy = Math.cos(o.yaw ?? 0), sy = Math.sin(o.yaw ?? 0);
    const cx = Math.cos(o.pitch ?? 0), sx = Math.sin(o.pitch ?? 0);
    const cz = Math.cos(o.roll ?? 0), sz = Math.sin(o.roll ?? 0);
    const s = o.scale ?? 1;
    const kx = typeof s === 'number' ? s : s[0], ky = typeof s === 'number' ? s : s[1], kz = typeof s === 'number' ? s : s[2];
    // Ry · Rx · Rz · S
    const l = [
      (cy * cz + sy * sx * sz) * kx, (-cy * sz + sy * sx * cz) * ky, sy * cx * kz, x,
      cx * sz * kx, cx * cz * ky, -sx * kz, y,
      (-sy * cz + cy * sx * sz) * kx, (sy * sz + cy * sx * cz) * ky, cy * cx * kz, z,
    ];
    const m = new Array<number>(12);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        m[r * 4 + c] = before[r * 4] * l[c] + before[r * 4 + 1] * l[4 + c] + before[r * 4 + 2] * l[8 + c] + (c === 3 ? before[r * 4 + 3] : 0);
      }
    }
    this.m = m;
    if (kx * ky * kz < 0) this.flipped = !flipped;
    fn();
    this.m = before;
    this.flipped = flipped;
  }

  /** Runs `fn` for the left side and again mirrored for the right. `s` is 1, then −1. */
  both(fn: (s: number) => void): void {
    fn(1);
    this.put(0, 0, 0, () => fn(-1), { scale: [-1, 1, 1] });
  }

  /** Runs `fn` with another thing moving its parts, about a pivot given in the current frame. */
  moving(move: number, x: number, y: number, z: number, fn: () => void): void {
    const move0 = this.move;
    const pivot0 = this.pivot;
    const m = this.m;
    this.move = move;
    this.pivot = [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
    fn();
    this.move = move0;
    this.pivot = pivot0;
  }

  // -------------------------------------------------------------------------------------------
  // Vertices

  private vertex(px: number, py: number, pz: number, nx: number, ny: number, nz: number, u: number, v: number, s: Stuff): number {
    const m = this.m;
    const i = this.vertices++;
    if (i >= MAX_V) throw new Error('a toy with too many vertices');
    const x = m[0] * px + m[1] * py + m[2] * pz + m[3];
    const y = m[4] * px + m[5] * py + m[6] * pz + m[7];
    const z = m[8] * px + m[9] * py + m[10] * pz + m[11];
    // Normals through the cofactors, so uneven scales keep them square to the surface.
    const c0 = m[5] * m[10] - m[6] * m[9], c1 = m[6] * m[8] - m[4] * m[10], c2 = m[4] * m[9] - m[5] * m[8];
    const c3 = m[2] * m[9] - m[1] * m[10], c4 = m[0] * m[10] - m[2] * m[8], c5 = m[1] * m[8] - m[0] * m[9];
    const c6 = m[1] * m[6] - m[2] * m[5], c7 = m[2] * m[4] - m[0] * m[6], c8 = m[0] * m[5] - m[1] * m[4];
    let a = c0 * nx + c1 * ny + c2 * nz;
    let b = c3 * nx + c4 * ny + c5 * nz;
    let c = c6 * nx + c7 * ny + c8 * nz;
    const l = (this.flipped ? -1 : 1) / (Math.sqrt(a * a + b * b + c * c) || 1);
    a *= l;
    b *= l;
    c *= l;
    V.pos[i * 3] = x;
    V.pos[i * 3 + 1] = y;
    V.pos[i * 3 + 2] = z;
    V.nrm[i * 4] = a * 127;
    V.nrm[i * 4 + 1] = b * 127;
    V.nrm[i * 4 + 2] = c * 127;
    // The shade near the ground and underneath, in the colour itself (gamma of the bytes included).
    const t = Math.max(0, Math.min(1, y / this.shadeTop));
    let shade = this.shadeLow + (1 - this.shadeLow) * t * t * (3 - 2 * t);
    if (b < 0) shade *= 1 + this.shadeUnder * b;
    V.tint[i * 4] = s.r * shade;
    V.tint[i * 4 + 1] = s.g * shade;
    V.tint[i * 4 + 2] = s.b * shade;
    V.tint[i * 4 + 3] = s.paint;
    V.part[i * 4] = this.move;
    V.part[i * 4 + 1] = s.glow;
    V.part[i * 4 + 2] = s.gloss;
    V.part[i * 4 + 3] = s.art;
    const p = this.pivot;
    const k = 32767 / PIVOT_RANGE;
    V.pivot[i * 4] = p[0] * k;
    V.pivot[i * 4 + 1] = p[1] * k;
    V.pivot[i * 4 + 2] = p[2] * k;
    const lit = this.lamp && s.glow === GLOW.skin && this.move === MOVE.still;
    V.pivot[i * 4 + 3] = (lit ? Math.max(0, Math.min(1, this.lamp!(x, y, z))) : this.phase) * 32767;
    V.uv[i * 2] = Math.max(0, Math.min(1, u)) * 65535;
    V.uv[i * 2 + 1] = Math.max(0, Math.min(1, v)) * 65535;
    return i;
  }

  private triangle(a: number, b: number, c: number): void {
    if (this.indices + 3 > MAX_I) throw new Error('a toy with too many triangles');
    V.idx[this.indices++] = a;
    V.idx[this.indices++] = this.flipped ? c : b;
    V.idx[this.indices++] = this.flipped ? b : c;
  }

  // -------------------------------------------------------------------------------------------
  // Primitives

  /**
   * A surface over a grid of `nu` × `nv` points; `ring` joins the last column to the first. Normals
   * come from each point's neighbours, and face away from the middle of the grid, or along `out`.
   * `stuffAt` gives each cell what it is made of (null: a hole); cells of different stuff share no
   * vertices, so colours meet in a clean edge while the shading stays smooth across it. `at` may put
   * a picture coordinate in out[3], out[4]; `phase` says how far along an arm each row is.
   */
  grid(nu: number, nv: number, at: At, s: Stuff | ((i: number, j: number) => Stuff | null), o: { ring?: boolean; out?: readonly [number, number, number]; phase?: (j: number) => number } = {}): void {
    const count = nu * nv;
    if (count > MAX_GRID) throw new Error('a grid with too many points');
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const k = j * nu + i;
        O[3] = O[4] = 0;
        at(i, j, O);
        gp[k * 3] = O[0];
        gp[k * 3 + 1] = O[1];
        gp[k * 3 + 2] = O[2];
        gu[k * 2] = O[3];
        gu[k * 2 + 1] = O[4];
        cx += O[0];
        cy += O[1];
        cz += O[2];
      }
    }
    cx /= count;
    cy /= count;
    cz /= count;
    let facing = 0;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const k = (j * nu + i) * 3;
        const l = (j * nu + (i > 0 ? i - 1 : o.ring ? nu - 1 : 0)) * 3;
        const r = (j * nu + (i < nu - 1 ? i + 1 : o.ring ? 0 : nu - 1)) * 3;
        const d = (Math.max(0, j - 1) * nu + i) * 3;
        const u = (Math.min(nv - 1, j + 1) * nu + i) * 3;
        const ax = gp[r] - gp[l], ay = gp[r + 1] - gp[l + 1], az = gp[r + 2] - gp[l + 2];
        const bx = gp[u] - gp[d], by = gp[u + 1] - gp[d + 1], bz = gp[u + 2] - gp[d + 2];
        let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
        const len = Math.sqrt(x * x + y * y + z * z);
        // A pole (a whole row in one point) has no normal of its own: filled in below.
        if (len < 1e-10) x = y = z = 0;
        else {
          x /= len;
          y /= len;
          z /= len;
        }
        gn[k] = x;
        gn[k + 1] = y;
        gn[k + 2] = z;
        const v = o.out;
        facing += v ? x * v[0] + y * v[1] + z * v[2] : x * (gp[k] - cx) + y * (gp[k + 1] - cy) + z * (gp[k + 2] - cz);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const k = (j * nu + i) * 3;
        if (gn[k] !== 0 || gn[k + 1] !== 0 || gn[k + 2] !== 0) continue;
        const row = j === 0 ? 1 : j === nv - 1 ? nv - 2 : j - 1;
        let x = 0, y = 0, z = 0;
        for (let q = 0; q < nu; q++) {
          const n = (row * nu + q) * 3;
          x += gn[n];
          y += gn[n + 1];
          z += gn[n + 2];
        }
        const len = Math.sqrt(x * x + y * y + z * z) || 1;
        gn[k] = x / len;
        gn[k + 1] = y / len;
        gn[k + 2] = z / len;
      }
    }
    const sign = facing < 0 ? -1 : 1;
    const cols = o.ring ? nu : nu - 1;
    const cell = typeof s === 'function' ? s : null;
    const done: Stuff[] = [];
    for (;;) {
      // One stuff at a time: the first cell with one not made yet decides which.
      let now: Stuff | null = cell ? null : (s as Stuff);
      if (cell) {
        for (let j = 0; j < nv - 1 && !now; j++) {
          for (let i = 0; i < cols && !now; i++) {
            const c = cell(i, j);
            if (c && !done.includes(c)) now = c;
          }
        }
        if (!now) break;
        done.push(now);
      }
      remap.fill(-1, 0, count);
      const vert = (i: number, j: number): number => {
        const k = j * nu + (i === nu ? 0 : i);
        if (remap[k] < 0 && o.phase) this.phase = o.phase(j);
        if (remap[k] < 0) remap[k] = this.vertex(gp[k * 3], gp[k * 3 + 1], gp[k * 3 + 2], gn[k * 3] * sign, gn[k * 3 + 1] * sign, gn[k * 3 + 2] * sign, gu[k * 2], gu[k * 2 + 1], now!);
        return remap[k];
      };
      for (let j = 0; j < nv - 1; j++) {
        for (let i = 0; i < cols; i++) {
          if (cell && cell(i, j) !== now) continue;
          const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
          if (sign > 0) {
            this.solid(a, b, c);
            this.solid(a, c, d);
          } else {
            this.solid(a, c, b);
            this.solid(a, d, c);
          }
        }
      }
      if (!cell) break;
    }
  }

  /** A triangle, unless two of its corners are in one place. */
  private solid(a: number, b: number, c: number): void {
    const p = V.pos;
    const same = (i: number, j: number): boolean => Math.abs(p[i * 3] - p[j * 3]) + Math.abs(p[i * 3 + 1] - p[j * 3 + 1]) + Math.abs(p[i * 3 + 2] - p[j * 3 + 2]) < 1e-6;
    if (!same(a, b) && !same(b, c) && !same(a, c)) this.triangle(a, b, c);
  }

  /**
   * A box of half-size (hx, hy, hz) centred at (x, y, z), its edges rounded to `r` in 2`n` segments
   * (`n` 0: sharp). `bend` moves the finished points; `skip` leaves faces out (say, '-y').
   */
  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number, s: Stuff, o: { n?: number; bend?: (p: Float64Array) => void; skip?: string } = {}): void {
    let n = o.n ?? 1;
    // From across the street a small rounding is not seen; down the road none is.
    if (this.detail === 1) n = r < 0.055 ? 0 : Math.min(n, 1);
    if (this.detail === 2) n = 0;
    r = n === 0 ? 0 : Math.min(r, hx, hy, hz);
    const h = [hx, hy, hz];
    const c = [x, y, z];
    // Where the points lie along a face: the flat, and either side of it the rounding up to 45°.
    const k = n === 0 ? 2 : 2 * n + 2;
    const steps = (half: number): number[] => {
      if (n === 0) return [-half, half];
      const out: number[] = [];
      for (let i = n; i >= 0; i--) out.push(-(half - r) - r * Math.tan((Math.PI / 4) * (i / n)));
      for (let i = 0; i <= n; i++) out.push(half - r + r * Math.tan((Math.PI / 4) * (i / n)));
      return out;
    };
    const along = [steps(hx), steps(hy), steps(hz)];
    const q = [0, 0, 0];
    const p = new Float64Array(3);
    const t1 = new Float64Array(3);
    const t2 = new Float64Array(3);
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [1, -1]) {
        if (o.skip?.includes((sign > 0 ? '+' : '-') + 'xyz'[axis])) continue;
        const u = (axis + 1) % 3, v = (axis + 2) % 3;
        const base = this.vertices;
        for (let j = 0; j < k; j++) {
          for (let i = 0; i < k; i++) {
            q[axis] = sign * h[axis];
            q[u] = along[u][i];
            q[v] = along[v][j];
            const d = [0, 0, 0];
            let l = 0;
            for (let e = 0; e < 3; e++) {
              const inner = Math.max(-(h[e] - r), Math.min(h[e] - r, q[e]));
              d[e] = q[e] - inner;
              l += d[e] * d[e];
              p[e] = inner;
            }
            l = Math.sqrt(l);
            if (r === 0 || l < 1e-9) {
              d[0] = d[1] = d[2] = 0;
              d[axis] = sign;
            } else for (let e = 0; e < 3; e++) d[e] /= l;
            for (let e = 0; e < 3; e++) p[e] += d[e] * r + c[e];
            if (o.bend) {
              // The normal of the bent surface: from where two short steps along it end up.
              const w = Math.abs(d[0]) < 0.7 ? 0 : 1;
              const a = [0, 0, 0];
              const dot = d[w];
              for (let e = 0; e < 3; e++) a[e] = (e === w ? 1 : 0) - dot * d[e];
              const b = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
              const eps = 1e-3;
              for (let e = 0; e < 3; e++) {
                t1[e] = p[e] + a[e] * eps;
                t2[e] = p[e] + b[e] * eps;
              }
              o.bend(p);
              o.bend(t1);
              o.bend(t2);
              for (let e = 0; e < 3; e++) {
                t1[e] -= p[e];
                t2[e] -= p[e];
              }
              d[0] = t1[1] * t2[2] - t1[2] * t2[1];
              d[1] = t1[2] * t2[0] - t1[0] * t2[2];
              d[2] = t1[0] * t2[1] - t1[1] * t2[0];
              l = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1;
              for (let e = 0; e < 3; e++) d[e] /= l;
            }
            this.vertex(p[0], p[1], p[2], d[0], d[1], d[2], 0, 0, s);
          }
        }
        for (let j = 0; j < k - 1; j++) {
          for (let i = 0; i < k - 1; i++) {
            const a = base + j * k + i;
            if (sign > 0) {
              this.solid(a, a + 1, a + k + 1);
              this.solid(a, a + k + 1, a + k);
            } else {
              this.solid(a, a + k + 1, a + 1);
              this.solid(a, a + k, a + k + 1);
            }
          }
        }
      }
    }
  }

  /**
   * A body drawn through cross-sections: rounded rectangles along z (a car's body: a is x, b is y) or
   * along y (a cabin: a is x, b is z). The ring runs from the +a corner of the b1 side over that side
   * to −a and back underneath; its colour rule sees which side and which pane of it a cell is on, and
   * which slices it lies between. `caps` closes the ends flat.
   */
  loft(
    axis: 'y' | 'z',
    slices: readonly Slice[],
    ring: RingSpec,
    s: Stuff | ((side: number, pane: number, level: number) => Stuff | null),
    o: { caps?: readonly [Stuff | null, Stuff | null]; uv?: (side: number, a: number, b: number, at: number, out: Float64Array) => void } = {},
  ): void {
    // The ring as a list of points: a corner (0…3) and an angle, or a side and a fraction along it.
    const kind: number[] = [];
    const where: number[] = [];
    const sides: number[] = [];
    const panes: number[] = [];
    const cuts = [ring.b1 ?? [], ring.right ?? [], ring.b0 ?? [], ring.left ?? []];
    const round = Math.max(1, this.detail === 0 ? ring.round : this.detail === 1 ? Math.ceil(ring.round / 2) : 1);
    for (let c = 0; c < 4; c++) {
      for (let i = 0; i <= round; i++) {
        kind.push(c);
        where.push(i / round);
        // The cell after the corner's last point is the first pane of the side that follows.
        sides.push(i < round ? SIDE.corner : c + 1);
        panes.push(i < round ? c : 0);
      }
      cuts[c].forEach((f, i) => {
        kind.push(4 + c);
        where.push(f);
        sides.push(c + 1);
        panes.push(i + 1);
      });
    }
    const point = (sl: Slice, i: number, out: number[]): void => {
      const r1 = Math.max(1e-4, sl.r), r0 = Math.max(1e-4, sl.r0 ?? sl.r);
      const a1 = sl.a, a0 = sl.a0 ?? sl.a;
      const corner = (c: number, f: number): void => {
        const th = (Math.PI / 2) * (c + f);
        const top = c < 2;
        const r = top ? r1 : r0;
        const half = (top ? a1 : a0) - r;
        out[0] = (c === 0 || c === 3 ? half : -half) + r * Math.cos(th);
        out[1] = (top ? sl.b1 - r : sl.b0 + r) + r * Math.sin(th);
      };
      if (kind[i] < 4) corner(kind[i], where[i]);
      else {
        const c = kind[i] - 4;
        corner(c, 1);
        const x = out[0], y = out[1];
        corner((c + 1) % 4, 0);
        const f = where[i];
        const belly = 4 * f * (1 - f);
        out[0] = x + (out[0] - x) * f + (c === 1 ? -1 : c === 3 ? 1 : 0) * belly * (sl.bowA ?? 0);
        out[1] = y + (out[1] - y) * f + (c === 0 ? 1 : c === 2 ? -1 : 0) * belly * (sl.bowB ?? 0);
      }
    };
    const n = kind.length;
    const ab = [0, 0];
    const at: At = (i, j, out) => {
      point(slices[j], i, ab);
      out[0] = ab[0];
      if (axis === 'z') {
        out[1] = ab[1];
        out[2] = slices[j].at;
      } else {
        out[1] = slices[j].at;
        out[2] = ab[1];
      }
      o.uv?.(sides[i], ab[0], ab[1], slices[j].at, out);
    };
    this.grid(n, slices.length, at, typeof s === 'function' ? (i, j) => s(sides[i], panes[i], j) : s, { ring: true });
    if (!o.caps) return;
    for (const end of [0, 1]) {
      const cap = o.caps[end];
      if (!cap) continue;
      const sl = slices[end === 0 ? 0 : slices.length - 1];
      const sign = end === 0 ? -1 : 1;
      const nx = 0, ny = axis === 'y' ? sign : 0, nz = axis === 'z' ? sign : 0;
      let first = -1;
      let last = -1;
      let start = -1;
      const mid = [0, (sl.b0 + sl.b1) / 2];
      first = axis === 'z' ? this.vertex(mid[0], mid[1], sl.at, nx, ny, nz, 0, 0, cap) : this.vertex(mid[0], sl.at, mid[1], nx, ny, nz, 0, 0, cap);
      // Seen from +z the ring runs one way, seen from +y (x left, z up the page) the other.
      const turn = (axis === 'z') === sign > 0;
      for (let i = 0; i <= n; i++) {
        point(sl, i % n, ab);
        const v = i === n ? start : axis === 'z' ? this.vertex(ab[0], ab[1], sl.at, nx, ny, nz, 0, 0, cap) : this.vertex(ab[0], sl.at, ab[1], nx, ny, nz, 0, 0, cap);
        if (i === 0) start = v;
        else if (turn) this.solid(first, last, v);
        else this.solid(first, v, last);
        last = v;
      }
    }
  }

  /**
   * A turned shape: `profile` is (radius, height) pairs, spun about the current y axis (or about x or
   * z). Two points at one height a hair apart make a crisp edge.
   */
  turn(profile: readonly (readonly [number, number])[], segments: number, s: Stuff | ((level: number, i: number) => Stuff | null), o: { axis?: 'x' | 'y' | 'z'; from?: number; to?: number } = {}): void {
    const axis = o.axis ?? 'y';
    const from = o.from ?? 0, to = o.to ?? Math.PI * 2;
    const full = Math.abs(to - from - Math.PI * 2) < 1e-6;
    const n = full ? segments : segments + 1;
    this.grid(
      n,
      profile.length,
      (i, j, out) => {
        const a = from + ((to - from) * i) / segments;
        const [r, h] = profile[j];
        const c = Math.cos(a) * r, d = Math.sin(a) * r;
        out[0] = axis === 'x' ? h : c;
        out[1] = axis === 'y' ? h : axis === 'x' ? c : d;
        out[2] = axis === 'z' ? h : d;
      },
      typeof s === 'function' ? (i, j) => s(j, i) : s,
      { ring: full },
    );
  }

  /** An ellipsoid centred at (x, y, z), or the part of it between two heights (−1 … 1 of its y radius). */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, s: Stuff | ((level: number) => Stuff | null), o: { segments?: number; rings?: number; from?: number; to?: number } = {}): void {
    const n = this.seg(o.segments ?? 14, 6);
    const m = this.seg(o.rings ?? 8, 3);
    const a0 = Math.asin(o.from ?? -1), a1 = Math.asin(o.to ?? 1);
    this.grid(
      n,
      m + 1,
      (i, j, out) => {
        const a = (i / n) * Math.PI * 2;
        const b = a0 + ((a1 - a0) * j) / m;
        const c = Math.abs(b) > Math.PI / 2 - 1e-6 ? 0 : Math.cos(b);
        out[0] = x + Math.cos(a) * c * rx;
        out[1] = y + Math.sin(b) * ry;
        out[2] = z + Math.sin(a) * c * rz;
      },
      typeof s === 'function' ? (_i, j) => s(j) : s,
      { ring: true },
    );
  }

  /** A tube of radius `r` (or a radius per point) along a path, its ends rounded off. `phase` along it runs 0…1. */
  tube(path: readonly (readonly [number, number, number])[], r: number | readonly number[], segments: number, s: Stuff, o: { phase?: boolean; round?: boolean; closed?: boolean } = {}): void {
    const n = path.length;
    const rad = (i: number): number => (typeof r === 'number' ? r : r[i]);
    // Frames carried along the path, so the tube does not twist.
    const side: number[][] = [];
    const up: number[][] = [];
    let prev: number[] | null = null;
    for (let i = 0; i < n; i++) {
      const a = path[o.closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = path[o.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const ref: number[] = prev ?? (Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
      const x = unit(cross(ref, t));
      const y = cross(t, x);
      side.push(x);
      up.push(y);
      prev = y;
    }
    const cap = o.closed ? 0 : o.round === false ? 1 : this.detail === 0 ? 2 : 1;
    const rows: { p: readonly number[]; i: number; k: number; r: number }[] = [];
    for (let c = 0; c < cap; c++) {
      const f = cap === 1 ? 0 : Math.sin(((Math.PI / 2) * c) / cap);
      rows.push({ p: path[0], i: 0, k: cap === 1 ? 0 : -Math.cos(((Math.PI / 2) * c) / cap), r: f });
    }
    for (let i = 0; i < n; i++) rows.push({ p: path[i], i, k: 0, r: 1 });
    if (o.closed) rows.push({ p: path[0], i: 0, k: 0, r: 1 });
    for (let c = cap - 1; c >= 0; c--) {
      const f = cap === 1 ? 0 : Math.sin(((Math.PI / 2) * c) / cap);
      rows.push({ p: path[n - 1], i: n - 1, k: cap === 1 ? 0 : Math.cos(((Math.PI / 2) * c) / cap), r: f });
    }
    this.grid(
      segments,
      rows.length,
      (i, j, out) => {
        const w = rows[j];
        const a = (i / segments) * Math.PI * 2;
        const q = rad(w.i);
        const x = side[w.i], y = up[w.i];
        const t = cross(x, y);
        const ca = Math.cos(a) * q * w.r, sa = Math.sin(a) * q * w.r;
        for (let e = 0; e < 3; e++) out[e] = w.p[e] + x[e] * ca + y[e] * sa + t[e] * w.k * q;
      },
      s,
      { ring: true, phase: o.phase ? (j) => rows[j].i / (n - 1) : undefined },
    );
    if (o.phase) this.phase = 0;
  }

  /**
   * A flat shape with thickness: a polygon in the current x–y plane (seen from +z, counter-clockwise
   * or not), `depth` thick along z, its rim rounded off by `bevel`. The polygon must be star-shaped
   * about the mean of its corners. A `front` picture covers its bounding box, on both faces when `back`.
   */
  slab(points: readonly (readonly [number, number])[], depth: number, bevel: number, s: Stuff, o: { front?: { rect: Rect; stuff: Stuff; back?: boolean } } = {}): void {
    const n = points.length;
    let mx = 0, my = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of points) {
      mx += x / n;
      my += y / n;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const inset = (i: number, d: number): [number, number] => {
      const [x, y] = points[i];
      const l = Math.hypot(x - mx, y - my) || 1;
      return [x - ((x - mx) / l) * d, y - ((y - my) / l) * d];
    };
    const h = depth / 2;
    bevel = this.detail === 2 ? 0 : Math.min(bevel, h * 0.98);
    const rows: [number, number][] = bevel > 0 ? [[bevel, -h], [bevel * 0.3, -h + bevel * 0.3], [0, -h + bevel], [0, h - bevel], [bevel * 0.3, h - bevel * 0.3], [bevel, h]] : [[0, -h], [0, h]];
    this.grid(
      n,
      rows.length,
      (i, j, out) => {
        const p = inset(i, rows[j][0]);
        out[0] = p[0];
        out[1] = p[1];
        out[2] = rows[j][1];
      },
      s,
      { ring: true },
    );
    for (const sign of [1, -1]) {
      const pic = o.front && (sign > 0 || o.front.back) ? o.front : null;
      const t = pic?.stuff ?? s;
      const uv = (x: number, y: number): [number, number] => {
        if (!pic) return [0, 0];
        const fx = sign > 0 ? (x - x0) / (x1 - x0) : (x1 - x) / (x1 - x0);
        return [pic.rect[0] + (pic.rect[2] - pic.rect[0]) * fx, pic.rect[3] + (pic.rect[1] - pic.rect[3]) * ((y - y0) / (y1 - y0))];
      };
      const m = uv(mx, my);
      const mid = this.vertex(mx, my, sign * h, 0, 0, sign, m[0], m[1], t);
      let last = -1;
      let start = -1;
      // Area sign: which way round the corners were given.
      let area = 0;
      for (let i = 0; i < n; i++) {
        const a = points[i], b = points[(i + 1) % n];
        area += a[0] * b[1] - a[1] * b[0];
      }
      for (let i = 0; i <= n; i++) {
        const p = inset(i % n, bevel);
        const w = uv(p[0], p[1]);
        const v = i === n ? start : this.vertex(p[0], p[1], sign * h, 0, 0, sign, w[0], w[1], t);
        if (i === 0) start = v;
        else if (area * sign > 0) this.solid(mid, last, v);
        else this.solid(mid, v, last);
        last = v;
      }
    }
  }

  /** A flat sheet in the current x–y plane, seen from both sides, with holes cut in it. */
  sheet(outline: readonly (readonly [number, number])[], holes: readonly (readonly (readonly [number, number])[])[], s: Stuff): void {
    const rings = [outline, ...holes];
    const flat = rings.flat();
    const v2 = (r: readonly (readonly [number, number])[]): THREE.Vector2[] => r.map(([x, y]) => new THREE.Vector2(x, y));
    const faces = THREE.ShapeUtils.triangulateShape(v2(outline), holes.map(v2));
    for (const side of [1, -1]) {
      const base = flat.map(([x, y]) => this.vertex(x, y, 0, 0, 0, side, 0, 0, s));
      for (const [a, b, c] of faces) {
        const [ax, ay] = flat[a], [bx, by] = flat[b], [cx, cy] = flat[c];
        const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (area * side > 0) this.triangle(base[a], base[b], base[c]);
        else this.triangle(base[a], base[c], base[b]);
      }
    }
  }

  /**
   * A flat picture: a rectangle of half-size (hx, hy) in the current x–y plane, facing +z. Whoever
   * reads it from there has x on their right, and so has the picture.
   */
  panel(hx: number, hy: number, rect: Rect, s: Stuff): void {
    const v = [
      this.vertex(-hx, -hy, 0, 0, 0, 1, rect[0], rect[3], s),
      this.vertex(hx, -hy, 0, 0, 0, 1, rect[2], rect[3], s),
      this.vertex(hx, hy, 0, 0, 0, 1, rect[2], rect[1], s),
      this.vertex(-hx, hy, 0, 0, 0, 1, rect[0], rect[1], s),
    ];
    this.triangle(v[0], v[1], v[2]);
    this.triangle(v[0], v[2], v[3]);
  }

  // -------------------------------------------------------------------------------------------

  /** The finished geometry, its own copy. */
  finish(): THREE.BufferGeometry {
    const n = this.vertices;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(V.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(V.nrm.slice(0, n * 4), 4, true));
    g.setAttribute('aTint', new THREE.BufferAttribute(V.tint.slice(0, n * 4), 4, true));
    g.setAttribute('aPart', new THREE.BufferAttribute(V.part.slice(0, n * 4), 4, false));
    g.setAttribute('aPivot', new THREE.BufferAttribute(V.pivot.slice(0, n * 4), 4, true));
    g.setAttribute('aUv', new THREE.BufferAttribute(V.uv.slice(0, n * 2), 2, true));
    g.setIndex(new THREE.BufferAttribute(V.idx.slice(0, this.indices), 1));
    // The bounding sphere about the box's middle: near enough to the smallest one.
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = V.pos[i * 3], y = V.pos[i * 3 + 1], z = V.pos[i * 3 + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    let r2 = 0;
    for (let i = 0; i < n; i++) r2 = Math.max(r2, (V.pos[i * 3] - c.x) ** 2 + (V.pos[i * 3 + 1] - c.y) ** 2 + (V.pos[i * 3 + 2] - c.z) ** 2);
    g.boundingSphere = new THREE.Sphere(c, Math.sqrt(r2));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    return g;
  }
}

function cross(a: readonly number[], b: readonly number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit(a: number[]): number[] {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** The slices of a body with its two ends rounded off to `r`, in `n` steps each. */
export function rounded(slices: readonly Slice[], r: number, n: number, ends: 'both' | 'start' | 'end' = 'both'): Slice[] {
  const inset = (s: Slice, k: number, at: number): Slice => {
    const d = r * (1 - Math.cos(k));
    const rr = Math.max(0.012, s.r - d), r0 = Math.max(0.012, (s.r0 ?? s.r) - d);
    return { at, a: s.a - d, b0: s.b0 + d, b1: s.b1 - d, r: rr, r0, a0: (s.a0 ?? s.a) - d, bowA: s.bowA, bowB: s.bowB };
  };
  const out: Slice[] = [];
  const first = slices[0], last = slices[slices.length - 1];
  const sign = last.at > first.at ? 1 : -1;
  if (ends !== 'end') for (let i = n; i >= 1; i--) out.push(inset(first, ((Math.PI / 2) * i) / n, first.at + sign * r * (1 - Math.sin(((Math.PI / 2) * i) / n))));
  if (ends !== 'end') out.push({ ...first, at: first.at + sign * r });
  else out.push(first);
  for (const s of slices.slice(1, -1)) out.push(s);
  if (ends !== 'start') {
    out.push({ ...last, at: last.at - sign * r });
    for (let i = 1; i <= n; i++) out.push(inset(last, ((Math.PI / 2) * i) / n, last.at - sign * r * (1 - Math.sin(((Math.PI / 2) * i) / n))));
  } else out.push(last);
  return out;
}
