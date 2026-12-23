/**
 * The geometry of everything that is put on the city's walls, roofs and yards (README.md): one vertex format, one
 * material (material.ts), 28 bytes a vertex.
 *
 * A piece is built in a frame of its own: x to the right as you face it, y up, z towards you, so whatever is
 * written on it reads the right way round. For a wall that frame lies on the wall's face; for a thing on a roof
 * or in a yard, on the ground under it.
 *
 * **Folding.** Small things are drawn near the eye only. So that none of them pops, every vertex carries the way
 * back into the wall (or the floor) it stands out of, and the vertex shader pushes it home over the last stretch of
 * the range: by the time a cell is dropped, there is nothing left of it to see. What is no bigger than a chair
 * (`small`) does so at half the distance; its triangles come last in the index, so a cell further off is the same
 * mesh with a shorter draw. Within the big and within the small they lie block by block (blocks.ts).
 *
 * No three.js and no DOM: this runs in a worker, and in Node.
 */
import { sortIntoBlocks } from './blocks';

export type V3 = [number, number, number];

/** What the shader does with a vertex's texture coordinates, its paint and its glow (`aFold.w`; material.ts). */
export const KIND = {
  /** Paint; `glow` shines at night. */
  plain: 0,
  /** Paint times the atlas; `glow` shines at night. */
  picture: 1,
  /** The atlas shining by itself: a little by day, enough to bloom by night. */
  neon: 2,
  /** The atlas, or its famous twin once the car is as famous as `glow` (posters, murals). */
  advert: 3,
  /** A video screen: coordinates across it; `glow` is its place in the programme. */
  screen: 4,
  /** Paint on something that sways; `glow` is how much. */
  cloth: 5,
  /** Leaves: paint broken up by noise; `glow` is how much they move; coordinates say how much of it is in flower, and in which colour. */
  leaf: 6,
  /** A bulb on a string: paint that is a light at night. */
  bulb: 7,
  /** A fan behind its grille, turning; coordinates across the disc. */
  fan: 8,
  /** Water in a pool; coordinates are metres/8. */
  water: 9,
  /** A billboard: coordinates across it; its paint is not a colour but [advert/255, fame it takes, photographs it shows]. */
  board: 10,
  /** The news in lights: coordinates along the strip and across it; `glow` is its length, m/64. */
  ticker: 11,
} as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** A rectangle of the atlas in 0…1, y down: [left, top, right, bottom]. */
export type Rect = readonly [number, number, number, number];

/** How far a vertex can fold, m: what a signed byte of `aFold` spans. */
export const FOLD_REACH = 4;

export interface DressArrays {
  /** Relative to `origin`, planet-local metres. */
  position: Float32Array;
  /** Four signed bytes: the normal, and nothing. */
  normal: Int8Array;
  /** sRGB, and the glow. */
  color: Uint8Array;
  uv: Uint16Array;
  /** Four signed bytes: the way home over `FOLD_REACH`, and the kind. */
  fold: Int8Array;
  index: Uint16Array | Uint32Array;
  /** How many of the indices are left when the small things are not worth drawing. */
  big: number;
  /** Which of the indices stand on which piece of ground (blocks.ts, `BLOCK_STRIDE` numbers each). */
  blocks: Float32Array;
  origin: V3;
  /** Bounding sphere, relative to `origin`: centre and radius. */
  sphere: [number, number, number, number];
}

/** Faces of a box, to leave out. */
export const FACE = { left: 1, right: 2, bottom: 4, top: 8, back: 16, front: 32 } as const;

/** What flowers in window boxes, on balconies and in beds (sRGB): the shader paints them, `leaves` picks one. */
export const PETALS = [0xe2604f, 0xe98fa6, 0xf6e9d8, 0xb85a9a, 0xd9506a, 0xf3c5b4, 0x8f7ad0, 0xf2d06b] as const;
/** The greens. */
export const LEAVES = [0x5f8f45, 0x7da556, 0x4f7d45, 0x86a85a, 0x5a8a5c] as const;

const colours = new Map<string, number>();
function hexOf(c: string | number): number {
  if (typeof c === 'number') return c;
  let v = colours.get(c);
  if (v === undefined) colours.set(c, (v = parseInt(c.slice(1), 16)));
  return v;
}

/** An sRGB colour scaled (k < 1 darkens; k > 1 goes towards white). */
export function tone(c: string | number, k: number): number {
  const h = hexOf(c);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1))));
  return (f(h >> 16) << 16) | (f((h >> 8) & 255) << 8) | f(h & 255);
}

/** Two sRGB colours mixed. */
export function blend(a: string | number, b: string | number, t: number): number {
  const x = hexOf(a), y = hexOf(b);
  const f = (s: number) => Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * t);
  return (f(16) << 16) | (f(8) << 8) | f(0);
}

export class Dresser {
  private cap = 2048;
  private pos = new Float32Array(this.cap * 3);
  private nrm = new Int8Array(this.cap * 4);
  private rgb = new Uint8Array(this.cap * 4);
  private uvs = new Uint16Array(this.cap * 2);
  private fld = new Int8Array(this.cap * 4);
  private idx = new Uint32Array(4096);
  /** The indices of what is small, kept apart until `finish`. */
  private sidx = new Uint32Array(1024);
  /** Vertices and indices so far. */
  count = 0;
  private indices = 0;
  private smalls = 0;
  private little = 0;
  /** Going through the motions: nothing is built (a rooftop's colliders are asked for before its looks). */
  mute = false;
  /** What is built next stands on a roof, at the height 0 of its frames: its lights are for the roof. */
  onRoof = false;
  /** The lights that hang here, seven numbers each: where (planet-local metres), what they lay on the ground (linear), and how high over the roof they light, or −1. */
  readonly glows: number[] = [];

  // The place everything is put with, relative to the origin: a building's own metres, or the planet's.
  private readonly M = new Float64Array(12);
  // The current frame, composed with it: right, up, out, and where it stands.
  private readonly F = new Float64Array(12);
  private readonly f0 = new Float64Array(12);

  private r = 255;
  private g = 255;
  private b = 255;
  private glow = 0;
  private kind: Kind = KIND.plain;
  private rect: Rect | null = null;
  /** How dark the foot of upright faces is, against their head: what stands on something has a shadow at its foot. */
  foot = 0.84;
  private homeward: 'none' | 'wall' | 'floor' = 'none';

  constructor(readonly origin: V3) {
    this.place([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  /** Everything from here on is in the metres of this column-major 4×4 matrix. */
  place(m: readonly number[]): this {
    const o = this.origin, M = this.M;
    M[0] = m[0]; M[1] = m[1]; M[2] = m[2];
    M[3] = m[4]; M[4] = m[5]; M[5] = m[6];
    M[6] = m[8]; M[7] = m[9]; M[8] = m[10];
    M[9] = m[12] - o[0]; M[10] = m[13] - o[1]; M[11] = m[14] - o[2];
    this.F.set(M);
    return this;
  }

  /** A frame standing at `at` with x along `right` (level) and z along `out` (level): both unit [x, z]. */
  frame(at: Readonly<V3>, right: readonly [number, number], out: readonly [number, number]): this {
    const M = this.M, F = this.F;
    this.little = 0;
    for (let k = 0; k < 3; k++) {
      F[k] = M[k] * right[0] + M[6 + k] * right[1];
      F[3 + k] = M[3 + k];
      F[6 + k] = M[k] * out[0] + M[6 + k] * out[1];
      F[9 + k] = M[k] * at[0] + M[3 + k] * at[1] + M[6 + k] * at[2] + M[9 + k];
    }
    this.f0.set(F);
    return this;
  }

  /** The frame moved and turned about its own up (radians, right towards out), from where `frame` put it. */
  shift(x: number, y: number, z: number, turn = 0): this {
    const A = this.f0, F = this.F, c = Math.cos(turn), s = Math.sin(turn);
    for (let k = 0; k < 3; k++) {
      F[k] = A[k] * c + A[6 + k] * s;
      F[3 + k] = A[3 + k];
      F[6 + k] = A[6 + k] * c - A[k] * s;
      F[9 + k] = A[k] * x + A[3 + k] * y + A[6 + k] * z + A[9 + k];
    }
    return this;
  }

  /** As `shift`, and tipped forward (radians) about its own x: a deckchair's back, a billboard's lamp. */
  tip(angle: number): this {
    const F = this.F, c = Math.cos(angle), s = Math.sin(angle);
    for (let k = 0; k < 3; k++) {
      const y = F[3 + k], z = F[6 + k];
      F[3 + k] = y * c + z * s;
      F[6 + k] = z * c - y * s;
    }
    return this;
  }

  /** Where pieces fold when they are far off: into the wall behind them, into the floor under them, or nowhere. */
  fold(way: 'none' | 'wall' | 'floor'): this {
    this.homeward = way;
    return this;
  }

  /** What follows, up to the next `frame`, is too small to be seen beyond the next street or two (or, `false`, is not). */
  small(on = true): this {
    this.little = on ? SMALL : 0;
    return this;
  }

  /** Paint for what follows: a colour (sRGB), how much it shines (0…1), and what kind of thing it is. */
  paint(c: string | number, glow = 0, kind: Kind = KIND.plain): this {
    const h = hexOf(c);
    this.r = h >> 16;
    this.g = (h >> 8) & 255;
    this.b = h & 255;
    this.glow = Math.max(0, Math.min(255, Math.round(glow * 255)));
    this.kind = kind;
    this.rect = null;
    return this;
  }

  /** The atlas for what follows, over `quad`s whole. */
  picture(rect: Rect, tint: string | number = 0xffffff, glow = 0, kind: Kind = KIND.picture): this {
    this.paint(tint, glow, kind);
    this.rect = rect;
    return this;
  }

  /** Leaves for what follows, swaying a little; `bloom` of them (0…1) in flower, in one of `PETALS`. */
  leaves(c: string | number, sway = 0.25, bloom = 0, petal = 0): this {
    const v = (petal + 0.5) / 8;
    return this.picture([bloom, v, bloom, v], c, sway, KIND.leaf);
  }

  /**
   * A light at (x, y, z), for whoever lights the city by night (render/cityGlow.ts): the ground, the walls, cars and
   * people near it take its colour. `power` 1 is a little over a street lamp's, on the ground right under it. `over`:
   * how high it hangs over the roof it lights; under 0, over the street.
   */
  light(x: number, y: number, z: number, c: string | number, power: number, over = this.onRoof ? y : -1): this {
    if (this.mute) return this;
    const F = this.F, o = this.origin, h = hexOf(c);
    for (let k = 0; k < 3; k++) this.glows.push(o[k] + F[k] * x + F[3 + k] * y + F[6 + k] * z + F[9 + k]);
    for (const s of [16, 8, 0]) this.glows.push((((h >> s) & 255) / 255) ** 2.2 * power);
    this.glows.push(over);
    return this;
  }

  private room(): void {
    if (this.count + 1 > this.cap) {
      this.cap *= 2;
      const grow = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array>(a: T, n: number): T => {
        const out = new (a.constructor as new (n: number) => T)(n);
        out.set(a as never);
        return out;
      };
      this.pos = grow(this.pos, this.cap * 3);
      this.nrm = grow(this.nrm, this.cap * 4);
      this.rgb = grow(this.rgb, this.cap * 4);
      this.uvs = grow(this.uvs, this.cap * 2);
      this.fld = grow(this.fld, this.cap * 4);
    }
  }

  /** One vertex, in the frame: position, normal (frame, any length), texture coordinates 0…1, shade. */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, shade = 1): number {
    if (this.mute) return 0;
    this.room();
    const F = this.F, i = this.count++;
    const p = i * 3, q = i * 4;
    this.pos[p] = F[0] * x + F[3] * y + F[6] * z + F[9];
    this.pos[p + 1] = F[1] * x + F[4] * y + F[7] * z + F[10];
    this.pos[p + 2] = F[2] * x + F[5] * y + F[8] * z + F[11];
    const ax = F[0] * nx + F[3] * ny + F[6] * nz, ay = F[1] * nx + F[4] * ny + F[7] * nz, az = F[2] * nx + F[5] * ny + F[8] * nz;
    const l = 127 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
    this.nrm[q] = Math.round(ax * l);
    this.nrm[q + 1] = Math.round(ay * l);
    this.nrm[q + 2] = Math.round(az * l);
    this.rgb[q] = Math.min(255, this.r * shade);
    this.rgb[q + 1] = Math.min(255, this.g * shade);
    this.rgb[q + 2] = Math.min(255, this.b * shade);
    this.rgb[q + 3] = this.glow;
    this.uvs[i * 2] = Math.max(0, Math.min(65535, Math.round(u * 65535)));
    this.uvs[i * 2 + 1] = Math.max(0, Math.min(65535, Math.round(v * 65535)));
    if (this.homeward !== 'none') {
      // Home is a little inside the wall or the floor, where nothing of it shows. (The frame may be tipped or
      // turned within its piece: home is where the piece's own first frame has it.)
      const A = this.f0, a = this.homeward === 'wall' ? 6 : 3;
      const dx = this.pos[p] - A[9], dy = this.pos[p + 1] - A[10], dz = this.pos[p + 2] - A[11];
      const far = dx * A[a] + dy * A[a + 1] + dz * A[a + 2] + 0.06;
      const k = (-127 * far) / FOLD_REACH;
      this.fld[q] = clampByte(A[a] * k);
      this.fld[q + 1] = clampByte(A[a + 1] * k);
      this.fld[q + 2] = clampByte(A[a + 2] * k);
    } else this.fld[q] = this.fld[q + 1] = this.fld[q + 2] = 0;
    this.fld[q + 3] = this.kind + this.little;
    return i;
  }

  triangle(a: number, b: number, c: number): void {
    if (this.mute) return;
    if (this.little) {
      if (this.smalls + 3 > this.sidx.length) this.sidx = doubled(this.sidx);
      this.sidx[this.smalls++] = a;
      this.sidx[this.smalls++] = b;
      this.sidx[this.smalls++] = c;
      return;
    }
    if (this.indices + 3 > this.idx.length) this.idx = doubled(this.idx);
    this.idx[this.indices++] = a;
    this.idx[this.indices++] = b;
    this.idx[this.indices++] = c;
  }

  /**
   * A flat quad, its corners anticlockwise as you look at its face, the first two its lower edge: the picture is
   * laid over it whole. `foot` and `head` shade the lower and the upper edge.
   */
  quad(a: Readonly<V3>, b: Readonly<V3>, c: Readonly<V3>, d: Readonly<V3>, foot = 1, head = 1): void {
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2];
    const vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const r = this.rect ?? WHOLE;
    const i = this.vertex(a[0], a[1], a[2], nx, ny, nz, r[0], r[3], foot);
    this.vertex(b[0], b[1], b[2], nx, ny, nz, r[2], r[3], foot);
    this.vertex(c[0], c[1], c[2], nx, ny, nz, r[2], r[1], head);
    this.vertex(d[0], d[1], d[2], nx, ny, nz, r[0], r[1], head);
    this.triangle(i, i + 1, i + 2);
    this.triangle(i, i + 2, i + 3);
  }

  /** A light bulb: round from the side, which is how they are seen. */
  bulb(x: number, y: number, z: number, r: number): void {
    const top = this.vertex(x, y + r, z, 0, 1, 0, 0, 0), foot = this.vertex(x, y - r, z, 0, -1, 0, 0, 0), i = foot + 1;
    for (let k = 0; k < 8; k++) {
      const t = (k >> 1) * (Math.PI / 2) + 0.4, c = Math.cos(t), s = Math.sin(t), h = k & 1 ? -0.42 : 0.42;
      this.vertex(x + c * r * 0.92, y + h * r, z + s * r * 0.92, c, h, s, 0, 0);
    }
    for (let k = 0; k < 8; k += 2) {
      const a = i + k, b = i + ((k + 2) % 8);
      this.triangle(top, b, a);
      this.triangle(a, b, b + 1);
      this.triangle(a, b + 1, a + 1);
      this.triangle(foot, a + 1, b + 1);
    }
  }

  /** A bird's head, a pearl on an aerial: eight faces. */
  bead(x: number, y: number, z: number, r: number, h = r): void {
    const i = this.vertex(x + r, y, z, 1, 0, 0, 0, 0);
    this.vertex(x, y, z + r, 0, 0, 1, 0, 0);
    this.vertex(x - r, y, z, -1, 0, 0, 0, 0);
    this.vertex(x, y, z - r, 0, 0, -1, 0, 0);
    const top = this.vertex(x, y + h, z, 0, 1, 0, 0, 0), foot = this.vertex(x, y - h, z, 0, -1, 0, 0, 0);
    for (let k = 0; k < 4; k++) {
      this.triangle(top, i + ((k + 1) % 4), i + k);
      this.triangle(foot, i + k, i + ((k + 1) % 4));
    }
  }

  /** The same quad with both its faces. */
  sheet(a: Readonly<V3>, b: Readonly<V3>, c: Readonly<V3>, d: Readonly<V3>, foot = 1, head = 1): void {
    this.quad(a, b, c, d, foot, head);
    this.quad(b, a, d, c, foot, head);
  }

  /** An upright picture or panel facing you, at depth z. */
  panel(x0: number, x1: number, y0: number, y1: number, z: number): void {
    this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
  }

  /** A box; `skip` leaves out faces nobody will see (`FACE`). Its back is left out by default: it is on a wall. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, skip: number = FACE.back): void {
    const f = this.foot;
    if (!(skip & FACE.front)) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], f, 1);
    if (!(skip & FACE.back)) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], f, 1);
    if (!(skip & FACE.left)) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], f, 1);
    if (!(skip & FACE.right)) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], f, 1);
    if (!(skip & FACE.top)) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (!(skip & FACE.bottom)) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], f * 0.8, f * 0.8);
  }

  /** A rod of `sides` round sides from p to q. */
  rod(p: Readonly<V3>, q: Readonly<V3>, r0: number, sides = 5, r1 = r0, caps = false): void {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const a: V3 = [dx / l, dy / l, dz / l];
    const ref: V3 = Math.abs(a[1]) < 0.8 ? [0, 1, 0] : [0, 0, 1];
    const e = unit([a[1] * ref[2] - a[2] * ref[1], a[2] * ref[0] - a[0] * ref[2], a[0] * ref[1] - a[1] * ref[0]]);
    const f: V3 = [a[1] * e[2] - a[2] * e[1], a[2] * e[0] - a[0] * e[2], a[0] * e[1] - a[1] * e[0]];
    const base = this.count;
    for (let i = 0; i < sides; i++) {
      const t = ((i + 0.5) / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const nx = e[0] * c + f[0] * s, ny = e[1] * c + f[1] * s, nz = e[2] * c + f[2] * s;
      this.vertex(p[0] + nx * r0, p[1] + ny * r0, p[2] + nz * r0, nx, ny, nz, 0, 0);
      this.vertex(q[0] + nx * r1, q[1] + ny * r1, q[2] + nz * r1, nx, ny, nz, 0, 0);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.triangle(base + i * 2, base + j * 2, base + j * 2 + 1);
      this.triangle(base + i * 2, base + j * 2 + 1, base + i * 2 + 1);
    }
    if (caps) {
      const c = this.count;
      for (let i = 0; i < sides; i++) {
        const t = ((i + 0.5) / sides) * Math.PI * 2, k = Math.cos(t), s = Math.sin(t);
        this.vertex(q[0] + (e[0] * k + f[0] * s) * r1, q[1] + (e[1] * k + f[1] * s) * r1, q[2] + (e[2] * k + f[2] * s) * r1, a[0], a[1], a[2], 0, 0);
      }
      for (let i = 1; i + 1 < sides; i++) this.triangle(c, c + i, c + i + 1);
    }
  }

  /** An upright drum, cone or bowl round (x, z): from y0 (radius r0) to y1 (r1), with a lid. */
  drum(x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number, lid = true, smooth = true): void {
    const f = this.foot, lean = (r0 - r1) / (y1 - y0 || 1);
    const at = (i: number): [number, number] => {
      const t = (i / sides) * Math.PI * 2;
      return [Math.cos(t), Math.sin(t)];
    };
    if (smooth) {
      const base = this.count;
      for (let i = 0; i < sides; i++) {
        const [c, s] = at(i);
        this.vertex(x + c * r0, y0, z + s * r0, c, lean, s, 0, 0, f);
        this.vertex(x + c * r1, y1, z + s * r1, c, lean, s, 0, 0);
      }
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.triangle(base + i * 2, base + i * 2 + 1, base + j * 2 + 1);
        this.triangle(base + i * 2, base + j * 2 + 1, base + j * 2);
      }
    } else {
      for (let i = 0; i < sides; i++) {
        const [c, s] = at(i), [c1, s1] = at(i + 1);
        this.quad([x + c1 * r0, y0, z + s1 * r0], [x + c * r0, y0, z + s * r0], [x + c * r1, y1, z + s * r1], [x + c1 * r1, y1, z + s1 * r1], f, 1);
      }
    }
    if (lid && r1 > 0.01) this.disc(x, y1, z, r1, sides);
  }

  /** A level disc facing up. Its coordinates run across it (0…1), or across its picture. */
  disc(x: number, y: number, z: number, r: number, sides: number): void {
    const k = this.rect ?? WHOLE, base = this.count;
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      this.vertex(x + c * r, y, z + s * r, 0, 1, 0, k[0] + (k[2] - k[0]) * (0.5 + 0.5 * c), k[1] + (k[3] - k[1]) * (0.5 + 0.5 * s));
    }
    for (let i = 1; i + 1 < sides; i++) this.triangle(base, base + i + 1, base + i);
  }

  /** A round thing (a bush, a ball, a dome with `half`): `sides` round, `rings` from top to bottom. */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, sides = 6, rings = 3, half = false): void {
    const base = this.count, k = this.rect;
    const span = half ? Math.PI / 2 : Math.PI;
    const top = this.vertex(x, y + ry, z, 0, 1, 0, k ? k[0] : (x + 4) / 8, k ? k[1] : (z + y + 4) / 8);
    for (let j = 1; j <= rings; j++) {
      const p = (j / rings) * span * (half ? 1 : rings / (rings + 1)), sp = Math.sin(p), cp = Math.cos(p);
      for (let i = 0; i < sides; i++) {
        const t = ((i + (j % 2) * 0.5) / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        this.vertex(x + rx * sp * c, y + ry * cp, z + rz * sp * s, (sp * c) / rx, cp / ry, (sp * s) / rz, k ? k[0] : (x + rx * sp * c + 4) / 8, k ? k[1] : (z + rz * sp * s + y + ry * cp + 4) / 8, 0.72 + 0.28 * (0.5 + 0.5 * cp));
      }
    }
    for (let i = 0; i < sides; i++) this.triangle(top, base + 1 + ((i + 1) % sides), base + 1 + i);
    for (let j = 1; j < rings; j++) {
      const a = base + 1 + (j - 1) * sides, b = a + sides, odd = j % 2;
      for (let i = 0; i < sides; i++) {
        const i1 = (i + 1) % sides;
        if (odd) {
          this.triangle(a + i, a + i1, b + i1);
          this.triangle(a + i, b + i1, b + i);
        } else {
          this.triangle(a + i, a + i1, b + i);
          this.triangle(a + i1, b + i1, b + i);
        }
      }
    }
  }

  /** A level ring facing up, from radius r0 out to r1: a rim. */
  rim(x: number, y: number, z: number, r0: number, r1: number, sides: number): void {
    const base = this.count, k = this.rect ?? WHOLE;
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      this.vertex(x + c * r0, y, z + s * r0, 0, 1, 0, k[0], k[1]);
      this.vertex(x + c * r1, y, z + s * r1, 0, 1, 0, k[0], k[1]);
    }
    for (let i = 0; i < sides; i++) {
      const a = base + i * 2, b = base + ((i + 1) % sides) * 2;
      this.triangle(a, b, b + 1);
      this.triangle(a, b + 1, a + 1);
    }
  }

  /**
   * A smooth skin over rings of points, all of one length: a hull, a car's body, an arm. Each ring runs right-handed
   * about the way the skin goes (thumb along it, fingers round it); `caps` closes the first end (1), the last (2) or both.
   */
  skin(rings: readonly (readonly V3[])[], caps = 0): void {
    const n = rings.length, m = rings[0].length, base = this.count, k = this.rect;
    const minus = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let low = Infinity, high = -Infinity;
    for (const r of rings) for (const p of r) [low, high] = [Math.min(low, p[1]), Math.max(high, p[1])];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        const p = rings[i][j];
        const t = minus(rings[i][(j + 1) % m], rings[i][(j + m - 1) % m]), a = minus(rings[Math.min(n - 1, i + 1)][j], rings[Math.max(0, i - 1)][j]);
        this.vertex(p[0], p[1], p[2], t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0], k ? k[0] : 0, k ? k[1] : 0, this.foot + ((1 - this.foot) * (p[1] - low)) / (high - low || 1));
      }
    }
    for (let i = 0; i + 1 < n; i++) {
      for (let j = 0; j < m; j++) {
        const a = base + i * m + j, b = base + i * m + ((j + 1) % m);
        this.triangle(a, b, b + m);
        this.triangle(a, b + m, a + m);
      }
    }
    for (const end of [0, 1]) {
      if (!(caps & (1 << end))) continue;
      const r = rings[end ? n - 1 : 0], c = this.count;
      const e = minus(rings[end ? n - 1 : 1][0], rings[end ? n - 2 : 0][0]);
      // The way the skin goes, from the ring itself: a ring need not lie square to its first point's step.
      const u = minus(r[Math.floor(m / 4)], r[0]), v = minus(r[Math.floor(m / 2)], r[0]);
      const f: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const s = (f[0] * e[0] + f[1] * e[1] + f[2] * e[2] < 0 ? -1 : 1) * (end ? 1 : -1);
      for (const p of r) this.vertex(p[0], p[1], p[2], f[0] * s, f[1] * s, f[2] * s, k ? k[0] : 0, k ? k[1] : 0);
      for (let j = 1; j + 1 < m; j++) if (end) this.triangle(c, c + j, c + j + 1);
        else this.triangle(c, c + j + 1, c + j);
    }
  }

  finish(): DressArrays | null {
    const n = this.count, big = this.indices, m = big + this.smalls;
    if (!m) return null;
    const index = n > 65535 ? new Uint32Array(m) : new Uint16Array(m);
    index.set(this.idx.subarray(0, big));
    index.set(this.sidx.subarray(0, this.smalls), big);
    const position = this.pos.slice(0, n * 3);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n * 3; i += 3) {
      x0 = Math.min(x0, position[i]); x1 = Math.max(x1, position[i]);
      y0 = Math.min(y0, position[i + 1]); y1 = Math.max(y1, position[i + 1]);
      z0 = Math.min(z0, position[i + 2]); z1 = Math.max(z1, position[i + 2]);
    }
    const c: V3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    let r = 0;
    for (let i = 0; i < n * 3; i += 3) r = Math.max(r, Math.hypot(position[i] - c[0], position[i + 1] - c[1], position[i + 2] - c[2]));
    const blocks = sortIntoBlocks(position, index, big, this.origin);
    return {
      position,
      normal: this.nrm.slice(0, n * 4),
      color: this.rgb.slice(0, n * 4),
      uv: this.uvs.slice(0, n * 2),
      fold: this.fld.slice(0, n * 4),
      index,
      big,
      blocks,
      origin: this.origin,
      sphere: [c[0], c[1], c[2], r],
    };
  }
}

/** Added to a vertex's kind when it is of something small. */
export const SMALL = 32;

const WHOLE: Rect = [0, 0, 1, 1];
function doubled(a: Uint32Array): Uint32Array<ArrayBuffer> {
  const out = new Uint32Array(a.length * 2);
  out.set(a);
  return out;
}
const clampByte = (v: number) => Math.max(-127, Math.min(127, Math.round(v)));
function unit(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
