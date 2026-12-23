/**
 * Puppet geometry: shapes on nodes, hoses, hands, the torso, the head, and the empty grids the
 * wardrobe texture fills in. Every vertex says what kind of thing it is (`aPart`) and how it is
 * painted (`aSkin`); the shader in material.ts places it from the puppet's row.
 */
import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry } from 'three';
import { INK, KIND, LIMB, NODE, REST } from './layout';
import { Shape, type BakedShape, type V3 } from './shape';

/** How a fragment is painted (aSkin.y). */
export const MODE = {
  plain: 0,
  top: 1,
  bottom: 2,
  face: 3,
  sleeve: 4,
  bare: 5,
  sign: 6,
  skirt: 7,
  /** Lit from inside (windows, lamps, the Professor's bulb). */
  glow: 8,
  /** Knitted: stripes of the vertex's ink and the next one in the palette, in ribs. */
  knit: 9,
  /** The cotton of a glove that a car can stand in: its weave, the seam round its edge, the lines of its palm. */
  cotton: 10,
} as const;

export interface ClothPoint {
  p: V3;
  node: number;
  node2?: number;
  blend?: number;
  ink?: number;
  ao?: number;
}

export class PuppetGeometryBuilder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly part: number[] = [];
  private readonly skin: number[] = [];
  private readonly index: number[] = [];

  get vertices(): number {
    return this.position.length / 3;
  }

  get triangles(): number {
    return this.index.length / 3;
  }

  private vertex(p: ArrayLike<number>, po: number, n: ArrayLike<number>, no: number, part: readonly number[], skin: readonly number[]): number {
    this.position.push(p[po], p[po + 1], p[po + 2]);
    this.normal.push(n[no], n[no + 1], n[no + 2]);
    this.part.push(part[0], part[1], part[2], part[3]);
    this.skin.push(skin[0], skin[1], skin[2], skin[3]);
    return this.position.length / 3 - 1;
  }

  private quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }

  /** Index a baked grid whose first vertex is `base`, leaving out triangles without area. */
  private indexBaked(g: BakedShape, base: number): void {
    const S = g.segments;
    for (let i = 0; i < g.rings - 1; i++) {
      if (g.starts[i + 1]) continue;
      const p0 = isPole(g, i);
      const p1 = isPole(g, i + 1);
      if ((p0 && p1) || sameRing(g, i, i + 1)) continue;
      for (let s = 0; s < S; s++) {
        const s1 = (s + 1) % S;
        const A = base + i * S + s;
        const B = base + i * S + s1;
        const C = base + (i + 1) * S + s1;
        const D = base + (i + 1) * S + s;
        if (!p0) this.index.push(A, B, C);
        if (!p1) this.index.push(A, C, D);
      }
    }
  }

  /** Rigid pieces on their nodes (or bent between two). */
  shape(s: Shape, segments: number, mode: number = MODE.plain, kind: number = KIND.node): this {
    const g = s.bake(segments);
    const base = this.vertices;
    for (let i = 0; i < g.rings; i++) {
      const st = g.style[i];
      for (let k = 0; k < g.segments; k++) {
        const o = (i * g.segments + k) * 3;
        this.vertex(g.pos, o, g.nrm, o, [kind, st.node, st.node2, st.blend], [st.ink, mode, st.gloss, st.ao]);
      }
    }
    this.indexBaked(g, base);
    return this;
  }

  /**
   * A rubber hose along a limb's Bézier: clothed as far as the cut, bare beyond it, both in rings of
   * `sides`. `cap` closes the far end (tails; arms and legs end inside a hand or a shoe).
   */
  hose(limb: number, sides: number, clothed: number, bare: number, inkClothed: number, inkBare: number, cap = 0, gloss = 0.25, bareMode: number = MODE.bare): this {
    const ring = (zone: number, w: number, mode: number, ink: number): number => {
      const base = this.vertices;
      for (let s = 0; s < sides; s++) {
        const f = (s / sides) * Math.PI * 2;
        const p = [Math.cos(f), Math.sin(f), 0];
        this.vertex(p, 0, p, 0, [KIND.hose, limb, zone, w], [ink, mode, gloss, 1]);
      }
      return base;
    };
    const join = (a: number, b: number) => {
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        this.quad(a + s, a + s1, b + s1, b + s);
      }
    };
    let last = -1;
    if (clothed > 0) {
      // A sleeve begins with a round shoulder: on a wide or a leaning body its end would show.
      if (limb === LIMB.armL || limb === LIMB.armR) {
        for (const w of sides > 5 ? [-1, -0.5] : [-1]) {
          const r = ring(0, w, MODE.sleeve, inkClothed);
          if (last >= 0) join(last, r);
          last = r;
        }
      }
      for (let k = 0; k <= clothed; k++) {
        const r = ring(0, k / clothed, MODE.sleeve, inkClothed);
        if (last >= 0) join(last, r);
        last = r;
      }
      // The cuff's rim: from the cloth down to the arm inside it.
      const rim = ring(0, 2, MODE.sleeve, inkClothed);
      join(last, rim);
      last = -1;
    }
    for (let k = 0; k <= bare; k++) {
      const r = ring(1, k / bare, bareMode, inkBare);
      if (last >= 0) join(last, r);
      last = r;
    }
    for (let k = 1; k <= cap; k++) {
      const r = ring(1, 1 + k / cap, bareMode, inkBare);
      join(last, r);
      last = r;
    }
    return this;
  }

  /**
   * A free hose (a tail, a scarf, a sleeve): rings at `[position along it, thickness]`, thickness
   * times the radius the CPU gives it. A ring of thickness 0 closes an end.
   */
  free(limb: number, sides: number, rings: readonly (readonly [number, number])[], ink: number, mode: number = MODE.plain, gloss = 0.25): this {
    let last = -1;
    for (const [w, k] of rings) {
      const base = this.vertices;
      for (let s = 0; s < sides; s++) {
        const f = (s / sides) * Math.PI * 2;
        const p = [Math.cos(f) * k, Math.sin(f) * k, 0];
        this.vertex(p, 0, p, 0, [KIND.hose, limb, 1, w], [ink, mode, gloss, 1]);
      }
      if (last >= 0) {
        for (let s = 0; s < sides; s++) {
          const s1 = (s + 1) % sides;
          this.quad(last + s, last + s1, base + s1, base + s);
        }
      }
      last = base;
    }
    return this;
  }

  /**
   * Something stuck on a hose (a plaster on a knee): from `t0` to `t1` along its bare part, `half` rad
   * to either side of `angle` (0: the outside of the bend, which on a leg is the front of the knee).
   */
  patch(limb: number, t0: number, t1: number, angle: number, half: number, ink: number, proud = 1.1, gloss = 0.1): this {
    const U = 6;
    const V = 4;
    const base = this.vertices;
    for (let j = 0; j <= V; j++) {
      for (let i = 0; i <= U; i++) {
        const u = (i / U) * 2 - 1;
        const v = (j / V) * 2 - 1;
        // The edges tuck in under the skin; round corners.
        const edge = Math.max(Math.abs(u), Math.abs(v));
        const k = edge > 0.99 ? 0.94 : proud;
        const round = 1 - 0.12 * Math.max(0, Math.abs(u) - 0.5) * 2;
        const f = angle + u * half - Math.PI / 2;
        const p = [Math.cos(f) * k, Math.sin(f) * k, 0];
        this.vertex(p, 0, [Math.cos(f), Math.sin(f), 0], 0, [KIND.hose, limb, 1, (t0 + t1) / 2 + ((t1 - t0) / 2) * v * round], [ink, MODE.plain, gloss, 1]);
      }
    }
    const W = U + 1;
    for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) this.quad(base + j * W + i, base + j * W + i + 1, base + (j + 1) * W + i + 1, base + (j + 1) * W + i);
    return this;
  }

  /**
   * Cloth: a sheet given by a function of u and v (0–1 each), with an inside and a rim. `at` says
   * where a point is, and on which nodes it hangs. `closed`: u runs all the way round.
   */
  cloth(nu: number, nv: number, at: (u: number, v: number) => ClothPoint, o: { ink: number; lining?: number; mode?: number; gloss?: number; thick?: number; closed?: boolean; flip?: boolean }): this {
    const W = o.closed ? nu : nu + 1;
    const pts: ClothPoint[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i < W; i++) pts.push(at(i / nu, j / nv));
    const nrm = new Float32Array(pts.length * 3);
    const P = (i: number, j: number) => pts[Math.min(nv, Math.max(0, j)) * W + (o.closed ? (i + W) % W : Math.min(W - 1, Math.max(0, i)))].p;
    const sign = o.flip ? -1 : 1;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i < W; i++) {
        const a = P(i + 1, j);
        const b = P(i - 1, j);
        const c = P(i, j + 1);
        const d = P(i, j - 1);
        const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2];
        const vx = c[0] - d[0], vy = c[1] - d[1], vz = c[2] - d[2];
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        const l = (Math.hypot(x, y, z) || 1) * sign;
        nrm.set([x / l, y / l, z / l], (j * W + i) * 3);
      }
    }
    const thick = o.thick ?? 0.012;
    const layer = (inside: boolean): number => {
      const base = this.vertices;
      pts.forEach((q, k) => {
        const n = [nrm[k * 3], nrm[k * 3 + 1], nrm[k * 3 + 2]];
        const s = inside ? -thick : 0;
        this.vertex([q.p[0] + n[0] * s, q.p[1] + n[1] * s, q.p[2] + n[2] * s], 0, inside ? [-n[0], -n[1], -n[2]] : n, 0,
          [KIND.node, q.node, q.node2 ?? q.node, q.blend ?? 0], [inside ? (o.lining ?? o.ink) : (q.ink ?? o.ink), o.mode ?? MODE.plain, o.gloss ?? 0.1, (q.ao ?? 1) * (inside ? 0.62 : 1)]);
      });
      return base;
    };
    const out = layer(false);
    const inn = layer(true);
    const n = o.closed ? nu : nu;
    const put = (a: number, b: number, c: number, d: number, turned: boolean) => (turned ? this.quad(a, d, c, b) : this.quad(a, b, c, d));
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < n; i++) {
        const i1 = o.closed ? (i + 1) % W : i + 1;
        const A = j * W + i, B = j * W + i1, C = (j + 1) * W + i1, D = (j + 1) * W + i;
        put(out + A, out + B, out + C, out + D, sign < 0);
        put(inn + A, inn + B, inn + C, inn + D, sign > 0);
      }
    }
    // The rim: inside and outside joined round the edges.
    const seam = (a: number, b: number, turned: boolean) => put(out + a, inn + a, inn + b, out + b, turned);
    for (let i = 0; i < n; i++) {
      const i1 = o.closed ? (i + 1) % W : i + 1;
      seam(i, i1, sign < 0);
      seam(nv * W + i, nv * W + i1, sign > 0);
    }
    if (!o.closed) {
      for (let j = 0; j < nv; j++) {
        seam(j * W, (j + 1) * W, sign > 0);
        seam(j * W + W - 1, (j + 1) * W + W - 1, sign < 0);
      }
    }
    return this;
  }

  /**
   * A hand: a palm on its node and three fingers and a thumb the shader spreads and curls.
   * Hand space: the wrist at the origin, fingers along +y, the palm facing +z; the thumb of the
   * right hand on +x (the puppet's left when the palm faces forward), of the left hand on −x.
   * With no `detail` at all it is a mitten as long as the fingers.
   */
  hand(right: boolean, segments: number, detail: number, ink: number = INK.skin, palmInk: number = INK.palm, gloss = 0.25): this {
    const node = right ? NODE.handR : NODE.handL;
    if (detail <= 0) return this.shape(new Shape(1).on(node).ink(ink, gloss).blob({ at: [0, 0.088, 0], r: [0.072, 0.096, 0.036], rings: 4, e: 2.5, ev: 2.3 }), segments);
    const palm = new Shape(detail);
    palm.on(node).ink(ink, gloss).blob({ at: [0, 0.062, 0], r: [0.071, 0.07, 0.036], rings: 7, e: 2.5, ev: 2.3 });
    // The heel of the hand narrows into the arm.
    if (detail >= 1) palm.blob({ at: [0, 0.012, 0], r: [0.041, 0.036, 0.034], rings: 4 });
    if (palmInk !== ink) palm.ink(palmInk, gloss).blob({ at: [0, 0.066, 0.021], r: [0.0625, 0.061, 0.0172], rings: detail >= 1 ? 6 : 4, e: 2.5 });
    this.shape(palm, segments);
    // Fingers: each along +y from its own knuckle; the shader turns them.
    const near = detail >= 1;
    const fingers = near ? Math.max(5, segments - 3) : 4;
    for (let f = 0; f < 4; f++) {
      const thumb = f === 3;
      const len = thumb ? 0.05 : f === 1 ? 0.072 : 0.063;
      const r = (thumb ? 0.026 : 0.0255) * (near ? 1 : 1.12);
      const g = new Shape(1).on(0).tube(near ? [[0, 0, 0], [0, len * 0.55, 0], [0, len, 0]] : [[0, 0, 0], [0, len, 0]], near ? [r * 0.94, r * 1.06, r] : r, { cap: near ? 2 : 1 });
      this.finger(right, f, g, fingers, ink, gloss);
    }
    return this;
  }

  /** One finger (0 index … 2 last, 3 thumb), made along +y from its knuckle: the shader puts it on its hand, spreads and curls it. */
  finger(right: boolean, f: number, shape: Shape, segments: number, ink: number, gloss: number, mode: number = MODE.plain): this {
    const g = shape.bake(segments);
    const base = this.vertices;
    for (let o = 0; o < g.rings * g.segments * 3; o += 3) this.vertex(g.pos, o, g.nrm, o, [KIND.finger, right ? 1 : 0, f, right ? 1 : -1], [ink, mode, gloss, 1]);
    this.indexBaked(g, base);
    return this;
  }

  /**
   * The torso: a bean turned round the spine, in two halves (shirt and trousers) with a step at the
   * hem, whose girth the shader shapes from the build. The rest radius travels in the position.
   */
  torso(segments: number, detail: number): this {
    const ring = (y: number, r: number, half: number, ny: number, ao: number): number => {
      const base = this.vertices;
      const nr = Math.sqrt(Math.max(0, 1 - ny * ny));
      for (let s = 0; s < segments; s++) {
        const f = (s / segments) * Math.PI * 2;
        const x = Math.sin(f);
        const z = Math.cos(f);
        this.vertex([x * r, y, z * r], 0, [x * nr, ny, z * nr], 0, [KIND.torso, half, r, 0], [half ? INK.bottom : INK.top, half ? MODE.bottom : MODE.top, 0.2, ao]);
      }
      return base;
    };
    const loft = (ys: number[], half: number, grow: number) => {
      let last = -1;
      for (const y of ys) {
        const r = Math.max(0, bodyRadius(y)) * grow;
        const dr = (bodyRadius(y + 0.004) - bodyRadius(y - 0.004)) / 0.008;
        const ny = y >= BODY_TOP - 1e-4 ? 1 : y <= BODY_BOTTOM + 1e-4 ? -1 : -dr / Math.hypot(1, dr);
        const ao = half ? 0.66 + 0.3 * smooth(0.36, 0.46, y) : 1 - 0.4 * smooth(0.84, 0.95, y);
        const b = ring(y, r, half, ny, ao);
        if (last >= 0) {
          for (let s = 0; s < segments; s++) {
            const s1 = (s + 1) % segments;
            // Rings go up, angles go from the front to the left.
            this.quad(last + s, last + s1, b + s1, b + s);
          }
        }
        last = b;
      }
    };
    const level = detail >= 1 ? 0 : detail > 0 ? 1 : 2;
    loft([[BODY_BOTTOM, 0.366, 0.385, 0.42, 0.47, 0.52], [BODY_BOTTOM, 0.375, 0.43, 0.52], [BODY_BOTTOM, 0.385, 0.52]][level], 1, 0.965);
    // The shirt hangs just outside the trousers, and turns in at its hem.
    loft([[0.488, 0.49, 0.55, 0.62, 0.69, 0.75, 0.81, 0.86, 0.9, 0.93, 0.948, BODY_TOP], [0.488, 0.49, 0.62, 0.76, 0.86, 0.925, BODY_TOP], [0.49, 0.62, 0.84, 0.93, BODY_TOP]][level], 0, 1.03);
    return this;
  }

  /** A skirt, a coat's tails or a dress below the waist: collapses inside the body when its length is 0. */
  skirt(segments: number, rings: number): this {
    const ring = (lining: number, w: number): number => {
      const base = this.vertices;
      const r = bodyRadius(REST.waistY + 0.045);
      for (let s = 0; s < segments; s++) {
        const f = (s / segments) * Math.PI * 2;
        const x = Math.sin(f);
        const z = Math.cos(f);
        const n = lining ? -1 : 1;
        this.vertex([x * r, 0, z * r], 0, [x * n, 0, z * n], 0, [KIND.skirt, lining, w, r], [INK.bottom, MODE.skirt, 0.2, lining ? 0.45 : 1]);
      }
      return base;
    };
    let last = -1;
    const join = (b: number) => {
      if (last >= 0) {
        for (let s = 0; s < segments; s++) {
          const s1 = (s + 1) % segments;
          this.quad(last + s, b + s, b + s1, last + s1);
        }
      }
      last = b;
    };
    for (let k = 0; k <= rings; k++) join(ring(0, k / rings));
    join(ring(1, 1));
    join(ring(1, 0.35));
    return this;
  }

  /** The head: an egg the build shapes, with the face painted on by the fragment shader; ears and a nose. */
  head(segments: number, rings: number, extras = true, fine = 7): this {
    const s = new Shape(1).on(NODE.head).ink(INK.skin, 0.3);
    s.blob({ at: [0, REST.headUp, 0], r: [REST.headW, REST.headH, REST.headD], rings, e: 2.12, ev: 2.16 });
    this.shape(s, segments, MODE.face, KIND.head);
    if (extras) {
      // aPart.y of a head vertex: 1 the skull, 2 the nose, 3 the ears (sized by the look).
      const nose = new Shape(1).on(2).ink(INK.skin, 0.35).blob({ at: [0, REST.headUp - 0.045, REST.headD * 0.985], r: [0.034, 0.03, 0.034], rings: fine > 7 ? 9 : 5 });
      this.shape(nose, fine, MODE.plain, KIND.head);
      const ears = new Shape(1).on(3).ink(INK.skin, 0.25, 0.9);
      for (const x of [-1, 1]) ears.blob({ at: [x * REST.headW * 0.985, REST.headUp - 0.03, -0.012], r: [0.032, 0.058, 0.04], rings: fine > 7 ? 9 : 5 });
      this.shape(ears, fine, MODE.plain, KIND.head);
    }
    return this;
  }

  /** An empty grid for a wardrobe slot: `texel` is where its points start in a row of the wardrobe. */
  slot(slot: number, texel: number, segments: number, rings: number): this {
    const base = this.vertices;
    const zero = [0, 0, 0];
    const up = [0, 1, 0];
    for (let i = 0; i < rings * segments; i++) this.vertex(zero, 0, up, 0, [KIND.slot, slot, texel + i * 2, 0], [0, MODE.plain, 0.25, 1]);
    for (let i = 0; i < rings - 1; i++) {
      for (let s = 0; s < segments; s++) {
        const s1 = (s + 1) % segments;
        this.quad(base + i * segments + s, base + i * segments + s1, base + (i + 1) * segments + s1, base + (i + 1) * segments + s);
      }
    }
    return this;
  }

  /** The finished geometry, with room for `instances` rows (the `aRow` attribute). */
  build(instances: number, pick = false): InstancedBufferGeometry {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('aPart', new BufferAttribute(new Float32Array(this.part), 4));
    g.setAttribute('aSkin', new BufferAttribute(new Float32Array(this.skin), 4));
    g.setIndex(this.vertices > 65535 ? new BufferAttribute(new Uint32Array(this.index), 1) : new BufferAttribute(new Uint16Array(this.index), 1));
    const row = new InstancedBufferAttribute(new Float32Array(instances), 1);
    row.setUsage(35048); // DynamicDrawUsage
    g.setAttribute('aRow', row);
    if (pick) {
      const p = new InstancedBufferAttribute(new Float32Array(instances * 4), 4);
      p.setUsage(35048);
      g.setAttribute('aPick', p);
    }
    g.instanceCount = 0;
    return g;
  }
}

function isPole(g: BakedShape, ring: number): boolean {
  const o = ring * g.segments * 3;
  const k = (ring * g.segments + (g.segments >> 1)) * 3;
  const j = (ring * g.segments + (g.segments >> 2)) * 3;
  const d = (a: number, b: number) => Math.abs(g.pos[a] - g.pos[b]) + Math.abs(g.pos[a + 1] - g.pos[b + 1]) + Math.abs(g.pos[a + 2] - g.pos[b + 2]);
  return d(o, k) < 1e-6 && d(o, j) < 1e-6;
}

function sameRing(g: BakedShape, i: number, j: number): boolean {
  for (let s = 0; s < g.segments; s += 2) {
    const a = (i * g.segments + s) * 3;
    const b = (j * g.segments + s) * 3;
    if (Math.abs(g.pos[a] - g.pos[b]) + Math.abs(g.pos[a + 1] - g.pos[b + 1]) + Math.abs(g.pos[a + 2] - g.pos[b + 2]) > 1e-6) return false;
  }
  return true;
}

export const BODY_BOTTOM = 0.36;
export const BODY_TOP = 0.955;

/** The body's radius at a height (m), before the build: a gumdrop, narrow at the neck and full at the hem. */
export function bodyRadius(y: number): number {
  const t = (y - BODY_BOTTOM) / (BODY_TOP - BODY_BOTTOM);
  if (t <= 0 || t >= 1) return 0;
  const below = 1 - Math.max(0, 1 - t / 0.2) ** 2.6;
  const above = (1 - Math.max(0, (t - 0.35) / 0.65) ** 2.5) ** 0.62;
  return Math.max(0, below) ** 0.5 * above * (0.206 - 0.012 * t);
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
