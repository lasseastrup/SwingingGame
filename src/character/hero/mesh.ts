/**
 * Building the hero's meshes: parts (clay, lathes, tubes, stock geometry) gathered into one
 * skinned geometry in the rig's vertex format.
 *
 * Every vertex says what it is made of. `aTint` is its colour (sRGB) with ambient occlusion in the
 * alpha; `aMat` is a kind of surface (`KIND`: plain, the painted shell, an eye, a knitted sleeve …),
 * how glossy and how metallic it is, and a number for the kind's own use. The one shader reads
 * them (hero/shader.ts), so a chrome bumper, a rubber hose and a sleeping cat are one draw.
 */
import * as THREE from 'three';
import { type Clay, type ClayMesh, type ClayOptions, meshClay, occlusion } from '../clay';

/** What a vertex is made of; the numbers are in the shader too (hero/shader.ts). */
export const KIND = {
  /** Its own tint, gloss and metal. */
  plain: 0,
  /** The car's clay: paint, roof, windows, panel lines, chosen per pixel from where it is. */
  shell: 1,
  /** Painted like the bumpers. */
  trim: 2,
  /** Painted like the body, pattern and all (mirror caps, headlight peaks). */
  paint: 3,
  /** A headlight's lens: the eye drawn on it. Param: 0 left, 1 right. */
  eye: 4,
  /** A tail lamp's lens. Param: 0 left, 1 right. */
  tail: 5,
  /** The number plate. */
  plate: 6,
  /** Tyre rubber: tread and side walls from where it is on the wheel. */
  tyre: 7,
  /** A wheel's face (cheese, vinyl, a cookie …). Param: which. */
  disc: 8,
  /** A glove: stitched lines, cuff. Param: 0 left, 1 right. */
  glove: 9,
  /** The rubber hose of an arm. Param: 0 left, 1 right. */
  hose: 10,
  /** Cloth and fur: soft, no shine. Param: weave (0 plain, 1 knit, 2 fur, 3 wicker, 4 quilt, 5 corrugated). */
  cloth: 11,
  /** Its own light: tint times brightness. Param: a blink phase (255: steady). */
  light: 12,
  /** A picture from the decal sheet on its own tint. Param: which. */
  decal: 13,
  /** Food with a glaze: tint, soft gloss, light scattered inside. */
  soft: 14,
  /** Glass over a headlight, on its bone: draws the eye again in its tint. Param: 0 left, 1 right; +2 magnifies. */
  lens: 15,
} as const;

/**
 * The three programs that draw all this between them (hero/glsl.ts, `surface()`): the body with its windows, its
 * mouth and its panel lines; the face, which is the eyes, the tail lamps and whatever else wears the body's paint;
 * and the kit, which is everything else. It used to be one. The browser of a PC with Windows has every program
 * translated by a compiler that takes four times as long over twice the length, and that one took it the best part
 * of a minute, if the graphics card did not give up before.
 */
export const PART = { body: 0, face: 1, kit: 2 } as const;

const FACE: readonly number[] = [KIND.paint, KIND.eye, KIND.tail, KIND.lens];

/** Which of them draws this kind of surface. */
export const partOf = (kind: number): number => (kind === KIND.shell ? PART.body : FACE.includes(kind) ? PART.face : PART.kit);

export interface Look {
  kind?: number;
  /** sRGB hex. */
  color?: number;
  /** 0 matt … 1 mirror. */
  gloss?: number;
  metal?: number;
  /** 0 … 255. */
  param?: number;
}

/** A look for each vertex: fill `out` from where it is. */
export type LookAt = (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Required<Look>) => void;

/** Bone weights for each vertex: fill `out` with up to two bones and the second one's share. */
export type WeighAt = (x: number, y: number, z: number, out: { a: number; b: number; t: number }) => void;

export type Bone = number | WeighAt;

const DEFAULT_LOOK: Required<Look> = { kind: KIND.plain, color: 0xffffff, gloss: 0.35, metal: 0, param: 0 };

const vP = new THREE.Vector3();
const vN = new THREE.Vector3();
const nm = new THREE.Matrix3();

export type Profile = readonly (readonly [number, number])[];

export class HeroMesh {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly tint: number[] = [];
  readonly mat: number[] = [];
  readonly si: number[] = [];
  readonly sw: number[] = [];
  readonly idx: number[] = [];
  /** What darkens the parts added from now on (in their bones' frame), and how far it looks. */
  occluder: Clay | null = null;
  aoReach = 0.3;
  /** How many steps a bent rod takes from one of its points to the next: it is seen close up in the studio. */
  private readonly supple: number;
  private readonly look: Required<Look> = { ...DEFAULT_LOOK };
  private readonly weight = { a: 0, b: 0, t: 0 };

  constructor(fine = false) {
    this.supple = fine ? 3 : 1;
  }

  get vertices(): number {
    return this.pos.length / 3;
  }

  get triangles(): number {
    return this.idx.length / 3;
  }

  /** The heart of it: vertices and triangles, dressed. `ao` may be null (worked out, or none). */
  add(
    position: ArrayLike<number>,
    normal: ArrayLike<number>,
    index: ArrayLike<number>,
    ao: ArrayLike<number> | null,
    bone: Bone,
    look: Look | LookAt,
    matrix?: THREE.Matrix4,
  ): this {
    const n = position.length / 3;
    const base = this.vertices;
    const l = this.look;
    const fixed = typeof look === 'function' ? null : look;
    const flip = matrix ? matrix.determinant() < 0 : false;
    if (matrix) nm.getNormalMatrix(matrix);
    let room = ao;
    if (!room && this.occluder) {
      const p = new Float32Array(n * 3);
      const q = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        vP.fromArray(position, i * 3);
        vN.fromArray(normal, i * 3);
        if (matrix) {
          vP.applyMatrix4(matrix);
          vN.applyMatrix3(nm).normalize();
        }
        vP.toArray(p, i * 3);
        vN.toArray(q, i * 3);
      }
      room = occlusion(p, q, this.occluder, this.aoReach);
    }
    for (let i = 0; i < n; i++) {
      vP.fromArray(position, i * 3);
      vN.fromArray(normal, i * 3);
      // Looks and weights are asked in the part's own frame, before it is placed.
      Object.assign(l, DEFAULT_LOOK);
      if (fixed) Object.assign(l, fixed);
      else (look as LookAt)(vP.x, vP.y, vP.z, vN.x, vN.y, vN.z, l);
      if (matrix) {
        vP.applyMatrix4(matrix);
        vN.applyMatrix3(nm).normalize();
      }
      this.pos.push(vP.x, vP.y, vP.z);
      this.nrm.push(vN.x, vN.y, vN.z);
      const c = l.color;
      this.tint.push((c >> 16) & 255, (c >> 8) & 255, c & 255, Math.round(255 * (room ? room[i] : 1)));
      this.mat.push(l.kind, Math.round(255 * l.gloss), Math.round(255 * l.metal), l.param);
      if (typeof bone === 'number') {
        this.si.push(bone, 0, 0, 0);
        this.sw.push(255, 0, 0, 0);
      } else {
        const w = this.weight;
        w.a = w.b = w.t = 0;
        bone(vP.x, vP.y, vP.z, w);
        const t = Math.round(255 * Math.min(1, Math.max(0, w.t)));
        this.si.push(w.a, w.b, 0, 0);
        this.sw.push(255 - t, t, 0, 0);
      }
    }
    const own = new Map<string, number>();
    for (let t = 0; t < index.length; t += 3) {
      const a = base + index[t];
      const b = base + index[t + (flip ? 2 : 1)];
      const c = base + index[t + (flip ? 1 : 2)];
      const as = this.madeOf(b) === this.madeOf(c) ? b : a;
      this.idx.push(this.like(a, as, own), this.like(b, as, own), this.like(c, as, own));
    }
    return this;
  }

  /** A vertex's kind and the number for the kind's own use, as one number. */
  private madeOf(i: number): number {
    return this.mat[i * 4] * 256 + this.mat[i * 4 + 3];
  }

  /**
   * The vertex itself, or its twin made of what `as` is made of. A triangle is made of one thing: half way
   * between two kinds the shader would find a third one, and a cow whose nose is `soft` and whose hide is
   * `cloth` has a ring of lamps and lettering round her nose.
   */
  private like(i: number, as: number, own: Map<string, number>): number {
    if (this.madeOf(i) === this.madeOf(as)) return i;
    const key = `${i} ${this.madeOf(as)}`;
    let twin = own.get(key);
    if (twin === undefined) {
      twin = this.vertices;
      own.set(key, twin);
      this.pos.push(...this.pos.slice(i * 3, i * 3 + 3));
      this.nrm.push(...this.nrm.slice(i * 3, i * 3 + 3));
      this.tint.push(...this.tint.slice(i * 4, i * 4 + 4));
      this.mat.push(this.mat[as * 4], this.mat[i * 4 + 1], this.mat[i * 4 + 2], this.mat[as * 4 + 3]);
      this.si.push(...this.si.slice(i * 4, i * 4 + 4));
      this.sw.push(...this.sw.slice(i * 4, i * 4 + 4));
    }
    return twin;
  }

  /** A clay shape (or its mesh, made already). */
  clay(shape: Clay | ClayMesh, o: ClayOptions | null, bone: Bone, look: Look | LookAt, matrix?: THREE.Matrix4): this {
    const m = typeof shape === 'function' ? meshClay(shape, o!) : shape;
    return this.add(m.position, m.normal, m.index, m.ao, bone, look, matrix);
  }

  /** A three.js geometry. */
  stock(g: THREE.BufferGeometry, bone: Bone, look: Look | LookAt, matrix?: THREE.Matrix4): this {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position').array;
    const n = g.getAttribute('normal').array;
    const count = p.length / 3;
    const index = g.index ? g.index.array : Uint32Array.from({ length: count }, (_, i) => i);
    this.add(p as Float32Array, n as Float32Array, index, null, bone, look, matrix);
    g.dispose();
    return this;
  }

  /**
   * A profile of (radius, height) points turned round the y axis. Corners sharper than about 40°
   * stay sharp; the rest shade smoothly. `from`/`to` turn part of the way (radians, 0 at +z, towards +x).
   */
  lathe(profile: Profile, segments: number, bone: Bone, look: Look | LookAt, matrix?: THREE.Matrix4, from = 0, to = 2 * Math.PI, crease = 0.76): this {
    const strips = creased(profile, crease);
    const p: number[] = [];
    const n: number[] = [];
    const idx: number[] = [];
    for (const s of strips) {
      const base = p.length / 3;
      for (let k = 0; k <= segments; k++) {
        const a = from + ((to - from) * k) / segments;
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        for (const [r, h, nr, nh] of s) {
          p.push(r * sa, h, r * ca);
          n.push(nr * sa, nh, nr * ca);
        }
      }
      const w = s.length;
      for (let k = 0; k < segments; k++) {
        for (let i = 0; i + 1 < w; i++) {
          const a = base + k * w + i;
          const b = a + w;
          // Skip the slivers where the profile touches the axis.
          if (s[i][0] > 1e-6) idx.push(a, b, a + 1);
          if (s[i + 1][0] > 1e-6) idx.push(b, b + 1, a + 1);
        }
      }
    }
    return this.add(p, n, idx, null, bone, look, matrix);
  }

  /**
   * A tube through points, with a radius for each (or one for all), rounded or flat at the ends.
   * The frame along it is carried without twisting.
   */
  tube(points: readonly THREE.Vector3[], radius: number | readonly number[], sides: number, bone: Bone, look: Look | LookAt, o: { caps?: boolean; closed?: boolean; flatten?: number; matrix?: THREE.Matrix4 } = {}): this {
    if (this.supple > 1 && !o.closed && points.length > 2 && points.length < 9) [points, radius] = supple(points, radius, this.supple);
    const count = points.length;
    const closed = o.closed ?? false;
    const p: number[] = [];
    const n: number[] = [];
    const idx: number[] = [];
    const t = new THREE.Vector3();
    const u = new THREE.Vector3();
    const v = new THREE.Vector3();
    const c = new THREE.Vector3();
    const flat = o.flatten ?? 1;
    // Any direction across the first stretch will do.
    t.subVectors(points[1], points[0]).normalize();
    u.set(Math.abs(t.y) < 0.9 ? 0 : 1, Math.abs(t.y) < 0.9 ? 1 : 0, 0);
    u.addScaledVector(t, -u.dot(t)).normalize();
    const rAt = (i: number) => (typeof radius === 'number' ? radius : radius[i]);
    for (let i = 0; i < count; i++) {
      const a = points[closed ? (i + count - 1) % count : Math.max(0, i - 1)];
      const b = points[closed ? (i + 1) % count : Math.min(count - 1, i + 1)];
      t.subVectors(b, a).normalize();
      u.addScaledVector(t, -u.dot(t)).normalize();
      v.crossVectors(t, u);
      const slope = closed ? 0 : (rAt(Math.max(0, i - 1)) - rAt(Math.min(count - 1, i + 1))) / (a.distanceTo(b) || 1);
      for (let k = 0; k <= sides; k++) {
        const an = (2 * Math.PI * k) / sides;
        const cs = Math.cos(an);
        const sn = Math.sin(an);
        c.copy(points[i]).addScaledVector(u, cs * rAt(i)).addScaledVector(v, sn * rAt(i) * flat);
        p.push(c.x, c.y, c.z);
        c.set(0, 0, 0).addScaledVector(u, cs * flat).addScaledVector(v, sn).addScaledVector(t, slope).normalize();
        n.push(c.x, c.y, c.z);
      }
    }
    const w = sides + 1;
    const spans = closed ? count : count - 1;
    for (let i = 0; i < spans; i++) {
      const i1 = (i + 1) % count;
      for (let k = 0; k < sides; k++) {
        const a = i * w + k;
        const b = i1 * w + k;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    if (!closed && (o.caps ?? true)) {
      for (const end of [0, count - 1]) {
        const a = points[end === 0 ? 0 : count - 2];
        const b = points[end === 0 ? 1 : count - 1];
        t.subVectors(b, a).normalize().multiplyScalar(end === 0 ? -1 : 1);
        const r = rAt(end);
        const base = p.length / 3;
        // A dome of two rings and a tip.
        const ringStart = end * w;
        const rings = 2;
        for (let j = 0; j <= rings; j++) {
          const q = (j / rings) * (Math.PI / 2);
          for (let k = 0; k <= sides; k++) {
            const o3 = (ringStart + k) * 3;
            const nx = n[o3];
            const ny = n[o3 + 1];
            const nz = n[o3 + 2];
            // Back to the pure radial direction (the stored normal leans with the taper).
            const lean = nx * t.x + ny * t.y + nz * t.z;
            vN.set(nx - lean * t.x, ny - lean * t.y, nz - lean * t.z).normalize();
            c.set(p[o3], p[o3 + 1], p[o3 + 2]).sub(points[end]);
            const rr = c.length() || r;
            const cs = Math.cos(q);
            const sn = Math.sin(q);
            p.push(points[end].x + c.x * cs + t.x * sn * rr, points[end].y + c.y * cs + t.y * sn * rr, points[end].z + c.z * cs + t.z * sn * rr);
            n.push(vN.x * cs + t.x * sn, vN.y * cs + t.y * sn, vN.z * cs + t.z * sn);
          }
        }
        for (let j = 0; j < rings; j++) {
          for (let k = 0; k < sides; k++) {
            const a0 = base + j * w + k;
            const b0 = a0 + w;
            if (end === 0) idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
            else idx.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
          }
        }
      }
    }
    return this.add(p, n, idx, null, bone, look, o.matrix);
  }

  /**
   * A surface from a function of two numbers (0 … 1), `nu` × `nv` quads, its normals worked out from
   * the function; `both` draws its back as well, for things as thin as paper. Front is where
   * ∂u × ∂v points, or the other side with `flip`.
   */
  sheet(f: (u: number, v: number, out: THREE.Vector3) => void, nu: number, nv: number, bone: Bone, look: Look | LookAt, o: { both?: boolean; flip?: boolean; matrix?: THREE.Matrix4 } = {}): this {
    const p: number[] = [];
    const n: number[] = [];
    const idx: number[] = [];
    const flip = o.flip ? -1 : 1;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const du = new THREE.Vector3();
    const dv = new THREE.Vector3();
    const e = 1e-3;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        f(Math.min(1, u + e), v, a);
        f(Math.max(0, u - e), v, b);
        du.subVectors(a, b);
        f(u, Math.min(1, v + e), a);
        f(u, Math.max(0, v - e), b);
        dv.subVectors(a, b);
        // (Where a side shrinks to a point the slope along it is nothing: look a little way in.)
        if (du.lengthSq() < 1e-14) {
          const w = v < 0.5 ? v + 0.02 : v - 0.02;
          f(Math.min(1, u + e), w, a);
          f(Math.max(0, u - e), w, b);
          du.subVectors(a, b);
        }
        if (dv.lengthSq() < 1e-14) {
          const w = u < 0.5 ? u + 0.02 : u - 0.02;
          f(w, Math.min(1, v + e), a);
          f(w, Math.max(0, v - e), b);
          dv.subVectors(a, b);
        }
        du.cross(dv).normalize().multiplyScalar(flip);
        f(u, v, a);
        p.push(a.x, a.y, a.z);
        n.push(du.x, du.y, du.z);
      }
    }
    const w = nu + 1;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const k = j * w + i;
        if (o.flip) idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
        else idx.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
      }
    }
    this.add(p, n, idx, null, bone, look, o.matrix);
    if (o.both) {
      const back: number[] = [];
      for (let t = 0; t < idx.length; t += 3) back.push(idx[t], idx[t + 2], idx[t + 1]);
      this.add(p, n.map((x) => -x), back, null, bone, look, o.matrix);
    }
    return this;
  }

  /**
   * A drawing from the sheet (hero/decals.ts) on a flat panel `w` × `h`, facing +z with its top
   * towards +y before `matrix` places it. The panel's colour, then the ink's.
   */
  decal(which: number, w: number, h: number, ground: number, bone: Bone, matrix: THREE.Matrix4, ink = 0x14131a): this {
    const first = this.vertices;
    const x = w / 2;
    const y = h / 2;
    this.add([-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], [0, 1, 2, 0, 2, 3], [1, 1, 1, 1], bone, { kind: KIND.decal, color: ground, param: which + (ink === 0xffffff ? 128 : 0) }, matrix);
    // Where a pixel is on the drawing rides in the gloss and the metal, which lettering has no use for.
    const uv = [0, 0, 255, 0, 255, 255, 0, 255];
    for (let k = 0; k < 4; k++) {
      this.mat[(first + k) * 4 + 1] = uv[k * 2];
      this.mat[(first + k) * 4 + 2] = uv[k * 2 + 1];
    }
    return this;
  }

  /** The other half: a copy of the vertices from `first` on, mirrored in x and given their twin bones. */
  mirrorFrom(first: number, firstIndex: number, twin: (bone: number) => number, param?: (kind: number, param: number) => number): this {
    const end = this.vertices;
    const base = end;
    for (let i = first; i < end; i++) {
      this.pos.push(-this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      this.nrm.push(-this.nrm[i * 3], this.nrm[i * 3 + 1], this.nrm[i * 3 + 2]);
      for (let k = 0; k < 4; k++) {
        this.tint.push(this.tint[i * 4 + k]);
        this.sw.push(this.sw[i * 4 + k]);
        this.si.push(this.sw[i * 4 + k] > 0 ? twin(this.si[i * 4 + k]) : 0);
      }
      const kind = this.mat[i * 4];
      this.mat.push(kind, this.mat[i * 4 + 1], this.mat[i * 4 + 2], param ? param(kind, this.mat[i * 4 + 3]) : this.mat[i * 4 + 3]);
    }
    const stop = this.idx.length;
    for (let t = firstIndex; t < stop; t += 3) {
      this.idx.push(base + this.idx[t] - first, base + this.idx[t + 2] - first, base + this.idx[t + 1] - first);
    }
    return this;
  }

  /** Append another mesh as it is. */
  append(o: HeroMesh): this {
    const base = this.vertices;
    // Not push(...array): these are long enough to overflow the argument list.
    for (const [to, from] of [[this.pos, o.pos], [this.nrm, o.nrm], [this.tint, o.tint], [this.mat, o.mat], [this.si, o.si], [this.sw, o.sw]] as const) {
      for (let i = 0; i < from.length; i++) to.push(from[i]);
    }
    for (let i = 0; i < o.idx.length; i++) this.idx.push(base + o.idx[i]);
    return this;
  }

  /** The geometry, its triangles in groups: one for each program that draws some of them, numbered by `PART`. */
  build(name: string): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.name = name;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aTint', new THREE.Uint8BufferAttribute(this.tint, 4, true));
    g.setAttribute('aMat', new THREE.Uint8BufferAttribute(this.mat, 4, false));
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(this.si, 4, false));
    g.setAttribute('skinWeight', new THREE.Uint8BufferAttribute(this.sw, 4, true));
    const sorted: number[] = [];
    for (const part of Object.values(PART)) {
      const start = sorted.length;
      for (let t = 0; t < this.idx.length; t += 3) {
        // (All three corners are of one kind: what lies between two kinds would be neither.)
        if (partOf(this.mat[4 * this.idx[t]]) === part) sorted.push(this.idx[t], this.idx[t + 1], this.idx[t + 2]);
      }
      if (sorted.length > start) g.addGroup(start, sorted.length - start, part);
    }
    g.setIndex(this.vertices > 65535 ? new THREE.Uint32BufferAttribute(sorted, 1) : new THREE.Uint16BufferAttribute(sorted, 1));
    return g;
  }
}

/** A bent rod's few points with `steps` to each stretch of it, on a curve through all of them. */
function supple(points: readonly THREE.Vector3[], radius: number | readonly number[], steps: number): [THREE.Vector3[], number | number[]] {
  const n = points.length;
  const at: THREE.Vector3[] = [];
  const r: number[] = [];
  const curve = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i + 1 < n; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];
    for (let k = 0; k < steps + (i + 2 === n ? 1 : 0); k++) {
      const t = k / steps;
      at.push(new THREE.Vector3(curve(p0.x, p1.x, p2.x, p3.x, t), curve(p0.y, p1.y, p2.y, p3.y, t), curve(p0.z, p1.z, p2.z, p3.z, t)));
      if (typeof radius !== 'number') r.push(curve(radius[Math.max(0, i - 1)], radius[i], radius[i + 1], radius[Math.min(n - 1, i + 2)], t));
    }
  }
  return [at, typeof radius === 'number' ? radius : r];
}

/** Between two sRGB colours. */
export function mixHex(a: number, b: number, t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const c = (s: number): number => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * k);
  return (c(16) << 16) | (c(8) << 8) | c(0);
}

/** A profile cut into smooth strips at its corners, each point with its normal (radial, along). */
function creased(profile: Profile, crease: number): [number, number, number, number][][] {
  const seg: [number, number][] = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const dr = profile[i + 1][0] - profile[i][0];
    const dh = profile[i + 1][1] - profile[i][1];
    const l = Math.hypot(dr, dh) || 1;
    // The outside is on the right of a profile that climbs.
    seg.push([dh / l, -dr / l]);
  }
  const out: [number, number, number, number][][] = [];
  let strip: [number, number, number, number][] = [];
  for (let i = 0; i < profile.length; i++) {
    const [r, h] = profile[i];
    const a = seg[Math.max(0, i - 1)];
    const b = seg[Math.min(seg.length - 1, i)];
    const smooth = a[0] * b[0] + a[1] * b[1] > crease;
    if (r < 1e-6 && (i === 0 || i === profile.length - 1)) {
      // On the axis everything meets: facing its own way each, the middle of a hub cap would be a fan of wedges.
      strip.push([r, h, 0, Math.sign(a[1] + b[1]) || 1]);
    } else if (i === 0 || smooth) {
      const nr = a[0] + b[0];
      const nh = a[1] + b[1];
      const l = Math.hypot(nr, nh) || 1;
      strip.push([r, h, nr / l, nh / l]);
    } else {
      strip.push([r, h, a[0], a[1]]);
      out.push(strip);
      strip = [[r, h, b[0], b[1]]];
    }
  }
  if (strip.length > 1) out.push(strip);
  return out;
}

/** A rounded profile between points: each inner corner replaced by an arc of `n` steps. */
export function rounded(profile: Profile, r: number, n = 3): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < profile.length; i++) {
    const p = profile[i];
    if (i === 0 || i === profile.length - 1) {
      out.push([p[0], p[1]]);
      continue;
    }
    const a = profile[i - 1];
    const b = profile[i + 1];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1;
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const ra = Math.min(r, la * 0.49);
    const rb = Math.min(r, lb * 0.49);
    const p0 = [p[0] + ((a[0] - p[0]) / la) * ra, p[1] + ((a[1] - p[1]) / la) * ra];
    const p1 = [p[0] + ((b[0] - p[0]) / lb) * rb, p[1] + ((b[1] - p[1]) / lb) * rb];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const u = 1 - t;
      out.push([u * u * p0[0] + 2 * u * t * p[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * p[1] + t * t * p1[1]]);
    }
  }
  return out;
}

/** The size of a clay's cells: in the game, where triangles are counted, and in a closeup (`S` over 1). */
export const grain = (play: number, close: number, S: number): number => (S > 1 ? close : play);

/** Place a part: position, then Euler turns (radians, XYZ), then scale. */
export function placed(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}

/** Place a part standing on a surface: its +y along the normal, its +z as near `ahead` as that allows. */
export function onSurface(p: { x: number; y: number; z: number; nx: number; ny: number; nz: number }, ahead: THREE.Vector3, lift = 0): THREE.Matrix4 {
  const y = new THREE.Vector3(p.nx, p.ny, p.nz);
  const z = ahead.clone().addScaledVector(y, -ahead.dot(y));
  if (z.lengthSq() < 1e-6) z.set(0, 1, 0).addScaledVector(y, -y.y);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(p.x + y.x * lift, p.y + y.y * lift, p.z + y.z * lift);
}
