/**
 * The car (CAR WITH ARMS?): a chunky, rounded, Mini-like cartoon car built in code from rounded
 * boxes, a lathe and tori. Orange body, lighter on top and deeper low down, teal windows all round,
 * a cream roof slab overhanging a little, orange mirrors, maroon bumpers, sills and wheel-arch lips,
 * black tyres on dark teal-grey hubs. The front is a face: the headlights are big cream eyes, the
 * maroon grille is the mouth's panel with a rounded nose on top, and the mouth itself is open.
 *
 * The car's own frame: x to its left, y up, z forward (so x = y × z, the frame `FrameState` uses:
 * left = up × forward), origin on the ground under the middle of the car. About 2.7 m long, 1.45 m
 * wide, 1.4 m to the roof, on wheels of 0.33 m.
 *
 * What is drawn, and why it is split so:
 * - **body**: every rigid part of the shell merged into one vertex-coloured mesh (one draw call; it
 *   casts the car's shadow). Windows are coloured per triangle so their edges stay crisp while the
 *   shading stays smooth; the paint is coloured per vertex, a soft two-tone.
 * - **wheels**: one wheel (tyre, hub, lug nuts) instanced four times, so they can spin and steer.
 * - **eyes**: the two eye whites, instanced, in their own material because they light up at night.
 * - **face**: pupils, the mouth and the teeth, instanced from one sphere, so they can look, open and
 *   blink. They and the eyes ride on the body.
 */
import * as THREE from 'three';
import { createLitMaterial } from '../render/litMaterial';

/** Paint (sRGB). */
export const CAR_COLORS = {
  orangeLight: 0xf8ae3e,
  orange: 0xee912d,
  orangeDeep: 0xd8721f,
  mirror: 0xea6f26,
  teal: 0x12a596,
  tealDeep: 0x0b857c,
  cream: 0xf1eec2,
  eye: 0xf5f3cc,
  pupil: 0x141416,
  maroon: 0x8e3a4c,
  maroonDeep: 0x561b28,
  tyre: 0x1c1c22,
  hub: 0x2f4f59,
  hubLight: 0x4f7480,
  tail: 0xd8323c,
  metal: 0x4a4f58,
  /** What the eyes glow at night (headlights). */
  glow: 0xfff3c0,
} as const;

/** The lower body's half length: its front face is at +FRONT, its back at −FRONT. */
const FRONT = 1.19;

/** Measurements of the car (m, car frame). */
export const CAR = {
  length: 2 * (FRONT + 0.105),
  width: 1.48,
  height: 1.40,
  wheelRadius: 0.33,
  wheelWidth: 0.26,
  /** Wheel centres: ±x, and ±z for the front and rear axles. */
  wheelX: 0.6,
  wheelZ: 0.775,
  /** The body's middle, where it turns in the air and squashes about. */
  centreY: 0.72,
  /** Where the body squashes from: the axles' height. */
  pivotY: 0.33,
  /** Inside the side windows, where the arms come from (±x). */
  shoulder: new THREE.Vector3(0.5, 1.02, 0.02),
  /** An arm's thickness (radius) at rest. */
  armRadius: 0.062,
  /** The eyes' centres (±x): the headlights' lenses, their radius, and how far they bulge out. */
  eye: new THREE.Vector3(0.452, 0.668, 1.178),
  eyeRadius: 0.178,
  eyeDepth: 0.075,
  /** The mouth's centre, and the badge over it. */
  mouth: { x: 0, y: 0.468, z: 1.24 },
  badge: { y: 0.652, r: 0.056 },
  /** The tail lamps' centres (±x). */
  tail: { x: 0.485, y: 0.662, r: 0.122 },
  /** The number plate: where its top edge hangs, and its half-size. */
  plate: { y: 0.585, z: -1.2, half: { x: 0.18, y: 0.078 } },
  /** The exhaust's mouth (x is the car's left). */
  exhaust: new THREE.Vector3(-0.38, 0.22, -1.33),
} as const;

// ---------------------------------------------------------------------------------------------
// A small indexed mesh builder with smooth normals and per-vertex or per-triangle colour

type ColorFn = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color) => void;

interface Grid {
  /** Deformed positions. */
  pos: number[];
  /** Undeformed positions and normals (what colour rules read). */
  raw: number[];
  rawN: number[];
  idx: number[];
}

const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const vC = new THREE.Vector3();
const nA = new THREE.Vector3();
const col = new THREE.Color();

/** Accumulates parts into one vertex-coloured geometry. */
export class MeshBuilder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];

  /**
   * Add a part. Normals are smooth over the part's shared vertices; `perTriangle` colours each
   * triangle by its centre (crisp edges between colours) instead of each vertex.
   */
  addGrid(g: Grid, color: ColorFn | THREE.ColorRepresentation, perTriangle = false): this {
    const normals = smoothNormals(g.pos, g.idx);
    const fixed = typeof color === 'function' ? null : new THREE.Color(color);
    const fn = color as ColorFn;
    if (!perTriangle) {
      const base = this.pos.length / 3;
      for (let i = 0; i < g.pos.length / 3; i++) {
        this.pos.push(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]);
        this.nrm.push(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
        if (fixed) col.copy(fixed);
        else fn(vA.fromArray(g.raw, i * 3), nA.fromArray(g.rawN, i * 3), col);
        this.col.push(col.r, col.g, col.b);
      }
      for (const k of g.idx) this.idx.push(base + k);
      return this;
    }
    for (let t = 0; t < g.idx.length; t += 3) {
      const a = g.idx[t];
      const b = g.idx[t + 1];
      const c = g.idx[t + 2];
      vA.fromArray(g.raw, a * 3).add(vB.fromArray(g.raw, b * 3)).add(vC.fromArray(g.raw, c * 3)).multiplyScalar(1 / 3);
      nA.fromArray(g.rawN, a * 3).add(vB.fromArray(g.rawN, b * 3)).add(vC.fromArray(g.rawN, c * 3)).normalize();
      if (fixed) col.copy(fixed);
      else fn(vA, nA, col);
      for (const k of [a, b, c]) {
        this.idx.push(this.pos.length / 3);
        this.pos.push(g.pos[k * 3], g.pos[k * 3 + 1], g.pos[k * 3 + 2]);
        this.nrm.push(normals[k * 3], normals[k * 3 + 1], normals[k * 3 + 2]);
        this.col.push(col.r, col.g, col.b);
      }
    }
    return this;
  }

  /** Add a three.js geometry (any indexing), placed by `matrix`, in one colour or coloured by `color`. */
  addGeometry(g: THREE.BufferGeometry, color: ColorFn | THREE.ColorRepresentation, matrix?: THREE.Matrix4): this {
    if (matrix) g.applyMatrix4(matrix);
    const grid = fromGeometry(g);
    g.dispose();
    return this.addGrid(grid, color);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const n = this.pos.length / 3;
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** A three.js geometry as a grid: coincident vertices merged so normals come out smooth. */
function fromGeometry(g: THREE.BufferGeometry): Grid {
  const p = g.getAttribute('position');
  const map = new Map<string, number>();
  const pos: number[] = [];
  const remap: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`;
    let j = map.get(k);
    if (j === undefined) {
      j = pos.length / 3;
      map.set(k, j);
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    remap.push(j);
  }
  const idx: number[] = [];
  const n = g.index ? g.index.count : p.count;
  for (let i = 0; i < n; i += 3) {
    const a = remap[g.index ? g.index.getX(i) : i];
    const b = remap[g.index ? g.index.getX(i + 1) : i + 1];
    const c = remap[g.index ? g.index.getX(i + 2) : i + 2];
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  const rawN = smoothNormals(pos, idx);
  return { pos, raw: pos.slice(), rawN, idx };
}

/** Area-weighted vertex normals of an indexed triangle list. */
function smoothNormals(pos: number[], idx: number[]): number[] {
  const n = new Array<number>(pos.length).fill(0);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3;
    const b = idx[t + 1] * 3;
    const c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
    const cx = uy * wz - uz * wy;
    const cy = uz * wx - ux * wz;
    const cz = ux * wy - uy * wx;
    for (const k of [a, b, c]) {
      n[k] += cx;
      n[k + 1] += cy;
      n[k + 2] += cz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

/** Samples along one axis of a rounded box: a few across the flat, many round the rounding. */
function axisSamples(h: number, r: number, flat: number, round: number, extra: readonly number[] = []): number[] {
  const out = new Set<number>();
  const inner = h - r;
  for (let i = 0; i <= flat; i++) out.add(-inner + (2 * inner * i) / flat);
  for (let i = 1; i <= round; i++) {
    const a = ((Math.PI / 2) * i) / round;
    out.add(inner + r * Math.sin(a));
    out.add(-inner - r * Math.sin(a));
  }
  for (const e of extra) if (e > -h && e < h) out.add(e);
  return [...out].map((x) => Math.round(x * 1e6) / 1e6).sort((a, b) => a - b);
}

export interface RoundedBoxOptions {
  /** Extra sample coordinates per axis, relative to the centre (colour edges, arches). */
  extraX?: readonly number[];
  extraY?: readonly number[];
  extraZ?: readonly number[];
  /** Segments across each flat and round each rounding. */
  flat?: number;
  round?: number;
  /** Bends the finished surface (positions relative to the car, after centring). */
  deform?: (p: THREE.Vector3) => void;
}

/**
 * A box of half-size (hx, hy, hz) with every edge and corner rounded to radius r, centred at
 * `c`: each face is a grid pushed out onto the rounding (the inner box's closest point plus r along
 * the way out), so faces meet seamlessly and normals are smooth.
 */
export function roundedBox(c: THREE.Vector3Like, hx: number, hy: number, hz: number, r: number, o: RoundedBoxOptions = {}): Grid {
  const flat = o.flat ?? 4;
  const round = o.round ?? 4;
  const sx = axisSamples(hx, r, flat, round, o.extraX);
  const sy = axisSamples(hy, r, flat, round, o.extraY);
  const sz = axisSamples(hz, r, flat, round, o.extraZ);
  const h = [hx, hy, hz];
  const samples = [sx, sy, sz];
  const pos: number[] = [];
  const raw: number[] = [];
  const rawN: number[] = [];
  const idx: number[] = [];
  const map = new Map<string, number>();
  const p = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const vertex = (x: number, y: number, z: number): number => {
    const key = `${x},${y},${z}`;
    const found = map.get(key);
    if (found !== undefined) return found;
    inner.set(clamp(x, -(hx - r), hx - r), clamp(y, -(hy - r), hy - r), clamp(z, -(hz - r), hz - r));
    p.set(x, y, z).sub(inner);
    const l = p.length();
    if (l > 1e-9) p.divideScalar(l);
    else p.set(0, 1, 0);
    rawN.push(p.x, p.y, p.z);
    p.multiplyScalar(r).add(inner).add(c as THREE.Vector3);
    raw.push(p.x, p.y, p.z);
    o.deform?.(p);
    pos.push(p.x, p.y, p.z);
    const i = pos.length / 3 - 1;
    map.set(key, i);
    return i;
  };
  // Each face: the axis it faces along, and two in-plane axes with u × v = +axis.
  const faces: Array<[number, number, number, number]> = [
    [0, 1, 1, 2],
    [0, -1, 2, 1],
    [1, 1, 2, 0],
    [1, -1, 0, 2],
    [2, 1, 0, 1],
    [2, -1, 1, 0],
  ];
  const coord = [0, 0, 0];
  for (const [axis, sign, u, v] of faces) {
    const su = samples[u];
    const sv = samples[v];
    const ids: number[] = [];
    for (let i = 0; i < su.length; i++) {
      for (let j = 0; j < sv.length; j++) {
        coord[axis] = sign * h[axis];
        coord[u] = su[i];
        coord[v] = sv[j];
        ids.push(vertex(coord[0], coord[1], coord[2]));
      }
    }
    const w = sv.length;
    for (let i = 0; i + 1 < su.length; i++) {
      for (let j = 0; j + 1 < w; j++) {
        const a = ids[i * w + j];
        const b = ids[(i + 1) * w + j];
        const cc = ids[i * w + j + 1];
        const d = ids[(i + 1) * w + j + 1];
        // u × v points out, so (b − a) × (c − a) does.
        idx.push(a, b, cc, b, d, cc);
      }
    }
  }
  return { pos, raw, rawN, idx };
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mixHex(a: number, b: number, t: number, out: THREE.Color): THREE.Color {
  return out.set(a).lerp(col2.set(b), clamp(t, 0, 1));
}
const col2 = new THREE.Color();

// ---------------------------------------------------------------------------------------------
// The shell

/** The paint: lighter where it faces up, deeper low down and underneath. */
const paint: ColorFn = (p, n, out) => {
  if (n.y >= 0) mixHex(CAR_COLORS.orange, CAR_COLORS.orangeLight, smooth(0.15, 0.85, n.y), out);
  else mixHex(CAR_COLORS.orange, CAR_COLORS.orangeDeep, smooth(0, 0.7, -n.y), out);
  // A little deeper toward the sills.
  out.lerp(col2.set(CAR_COLORS.orangeDeep), 0.55 * (1 - smooth(0.3, 0.6, p.y)) * (1 - Math.max(0, n.y)));
};

const LOWER = { c: new THREE.Vector3(0, 0.53, 0), hx: 0.71, hy: 0.29, hz: FRONT, r: 0.2 };
const CABIN = { c: new THREE.Vector3(0, 0.935, -0.3), hx: 0.655, hy: 0.385, hz: 0.8, r: 0.17 };
const BELT = 0.9;
const ROOF_LINE = 1.275;
const ARCH_R = 0.4;

/** The lower body's wheel wells: the shell pushed up round each wheel, near the sides only. */
function archDeform(p: THREE.Vector3): void {
  const bottom = LOWER.c.y - LOWER.hy;
  const top = LOWER.c.y + LOWER.hy;
  const side = smooth(0.3, 0.46, Math.abs(p.x));
  if (side <= 0) return;
  for (const wz of [CAR.wheelZ, -CAR.wheelZ]) {
    const dz = p.z - wz;
    if (Math.abs(dz) >= ARCH_R) continue;
    const ya = CAR.wheelRadius + Math.sqrt(ARCH_R * ARCH_R - dz * dz);
    if (ya <= bottom) continue;
    const lifted = ya + ((p.y - bottom) * (top - ya)) / (top - bottom);
    p.y += (lifted - p.y) * side;
  }
}

/** The greenhouse: narrower at the top, the windscreen laid back, the rear a little. */
function cabinDeform(p: THREE.Vector3): void {
  const t = smooth(BELT - 0.05, CABIN.c.y + CABIN.hy, p.y);
  p.x *= 1 - 0.1 * t;
  const lz = (p.z - CABIN.c.z) / CABIN.hz;
  if (lz > 0) p.z -= 0.3 * t * smooth(-0.2, 1, lz);
  else p.z += 0.07 * t * smooth(-0.2, 1, -lz);
}

/** Windows on the greenhouse, with orange pillars at its corners and down the middle of each side. */
const cabinColor: ColorFn = (p, n, out) => {
  const lx = p.x - CABIN.c.x;
  const lz = p.z - CABIN.c.z;
  let glass = false;
  if (p.y > BELT && p.y < ROOF_LINE) {
    if (Math.abs(n.x) > 0.75) glass = lz > -0.6 && lz < 0.56 && Math.abs(lz + 0.08) > 0.05;
    else if (n.z > 0.75) glass = Math.abs(lx) < 0.47;
    else if (n.z < -0.75) glass = Math.abs(lx) < 0.45;
  }
  // The glass deepens a little toward the sill.
  if (glass) mixHex(CAR_COLORS.teal, CAR_COLORS.tealDeep, 0.5 * smooth(ROOF_LINE, BELT, p.y), out);
  else paint(p, n, out);
};

/** Build the shell: every rigid part, in one geometry (car frame). */
export function buildBodyGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  // Lower body, with samples where the arches cut in.
  const archZ: number[] = [];
  for (const wz of [CAR.wheelZ, -CAR.wheelZ]) for (let k = -4; k <= 4; k++) archZ.push(wz + (ARCH_R * k) / 4);
  b.addGrid(
    roundedBox(LOWER.c, LOWER.hx, LOWER.hy, LOWER.hz, LOWER.r, { extraZ: archZ, extraX: [-0.46, -0.38, -0.3, 0.3, 0.38, 0.46], flat: 2, round: 3, deform: archDeform }),
    paint,
  );
  // The greenhouse, windows coloured per triangle; samples on the window edges keep them straight.
  b.addGrid(
    roundedBox(CABIN.c, CABIN.hx, CABIN.hy, CABIN.hz, CABIN.r, {
      extraY: [BELT - CABIN.c.y, BELT + 0.04 - CABIN.c.y, ROOF_LINE - CABIN.c.y],
      extraZ: [-0.6, -0.13, -0.03, 0.56],
      extraX: [-0.47, -0.45, 0.45, 0.47],
      flat: 2,
      round: 3,
      deform: cabinDeform,
    }),
    cabinColor,
    true,
  );
  // The roof slab, overhanging the greenhouse.
  const dome = (p: THREE.Vector3) => {
    p.y += 0.03 * (1 - ((p.x / 0.6) ** 2 + ((p.z + 0.42) / 0.72) ** 2) * 0.5);
  };
  b.addGrid(roundedBox(new THREE.Vector3(0, 1.335, -0.42), 0.6, 0.068, 0.715, 0.066, { flat: 2, round: 2, deform: dome }), (_p, n, out) => {
    mixHex(CAR_COLORS.cream, 0xd9d4a4, n.y < 0 ? 0.6 : 0, out);
  });
  // Bumpers, sills.
  const maroon = CAR_COLORS.maroon;
  b.addGrid(roundedBox(new THREE.Vector3(0, 0.3, FRONT - 0.005), 0.745, 0.09, 0.105, 0.085, { flat: 2, round: 2 }), maroon);
  b.addGrid(roundedBox(new THREE.Vector3(0, 0.3, -FRONT + 0.005), 0.745, 0.09, 0.105, 0.085, { flat: 2, round: 2 }), maroon);
  for (const s of [1, -1]) b.addGrid(roundedBox(new THREE.Vector3(s * 0.69, 0.285, 0), 0.05, 0.055, 0.44, 0.045, { flat: 1, round: 2 }), maroon);
  // Wheel-arch lips: half tori round the top of each wheel, standing a little proud of the sides.
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const g = new THREE.TorusGeometry(ARCH_R - 0.005, 0.058, 7, 14, Math.PI * 1.02);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(sx * 0.685, CAR.wheelRadius, sz * CAR.wheelZ),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, -Math.PI * 0.01)),
        new THREE.Vector3(1, 1, 1.25),
      );
      b.addGeometry(g, maroon, m);
    }
  }
  // The face: the grille panel, the nose on it, bezels round the eyes.
  b.addGrid(roundedBox(new THREE.Vector3(0, 0.505, FRONT - 0.004), 0.29, 0.175, 0.06, 0.05, { flat: 1, round: 2 }), maroon);
  b.addGrid(roundedBox(new THREE.Vector3(0, 0.675, FRONT + 0.015), 0.085, 0.07, 0.07, 0.062, { flat: 1, round: 3 }), (_p, n, out) => {
    mixHex(CAR_COLORS.maroon, 0xa94a5c, smooth(0.2, 0.9, n.y + n.z * 0.3), out);
  });
  for (const s of [1, -1]) {
    const g = new THREE.TorusGeometry(CAR.eyeRadius + 0.012, 0.026, 6, 22);
    const m = new THREE.Matrix4().makeTranslation(s * CAR.eye.x, CAR.eye.y, CAR.eye.z + 0.035);
    b.addGeometry(g, CAR_COLORS.orangeLight, m);
  }
  // Mirrors on stalks, just ahead of the side windows.
  for (const s of [1, -1]) {
    b.addGrid(roundedBox(new THREE.Vector3(s * 0.79, 0.95, 0.36), 0.065, 0.075, 0.1, 0.06, { flat: 1, round: 2 }), (_p, n, out) => {
      mixHex(CAR_COLORS.mirror, CAR_COLORS.orangeDeep, n.y < 0 ? 0.5 : 0, out);
    });
    b.addGrid(roundedBox(new THREE.Vector3(s * 0.69, 0.93, 0.36), 0.07, 0.02, 0.03, 0.018, { flat: 1, round: 2 }), CAR_COLORS.orangeDeep);
  }
  // The back: tail lights, a number plate, the exhaust.
  // Tail-light housings; the lenses are instances of the eyes' mesh, so they light up at night too.
  for (const s of [1, -1]) b.addGrid(roundedBox(new THREE.Vector3(s * 0.52, 0.62, -FRONT + 0.015), 0.08, 0.085, 0.03, 0.028, { flat: 1, round: 2 }), CAR_COLORS.maroonDeep);
  b.addGrid(roundedBox(new THREE.Vector3(0, 0.5, -FRONT - 0.005), 0.2, 0.07, 0.02, 0.018, { flat: 1, round: 2 }), CAR_COLORS.cream);
  {
    const g = new THREE.CylinderGeometry(0.05, 0.05, 0.16, 12, 1, false);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(CAR.exhaust.x, CAR.exhaust.y, CAR.exhaust.z + 0.06), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), new THREE.Vector3(1, 1, 1));
    b.addGeometry(g, CAR_COLORS.metal, m);
  }
  return b.build();
}

/**
 * One wheel, its axle along +x with the hub's face on the +x side: a tyre lathed from a rounded
 * profile, a recessed hub, a cap and five lug nuts (so its turning shows).
 */
export function buildWheelGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const R = CAR.wheelRadius;
  const W = CAR.wheelWidth / 2;
  const inner = 0.19;
  const rc = 0.075;
  // Profile (radius, along the axle) from the inner rim on one side, round the tread's two rounded
  // shoulders, to the inner rim on the other.
  const pts: THREE.Vector2[] = [new THREE.Vector2(inner, -W + 0.02)];
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / 5);
    pts.push(new THREE.Vector2(R - rc + rc * Math.cos(a), -W + rc + rc * Math.sin(a)));
  }
  for (let i = 0; i <= 5; i++) {
    const a = (Math.PI / 2) * (i / 5);
    pts.push(new THREE.Vector2(R - rc + rc * Math.cos(a), W - rc + rc * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(inner, W - 0.02));
  // The lathe turns round +y, the profile's axle: lay it along +x afterwards.
  const tyre = new THREE.LatheGeometry(pts, 20);
  const toX = new THREE.Matrix4().makeRotationZ(-Math.PI / 2);
  b.addGeometry(fixLathe(tyre), CAR_COLORS.tyre, toX);
  // The hub: a disc a little in from the tyre's face, both sides.
  for (const s of [1, -1]) {
    const hub = new THREE.CylinderGeometry(inner + 0.005, inner + 0.005, 0.02, 20, 1, false);
    b.addGeometry(hub, s > 0 ? CAR_COLORS.hub : CAR_COLORS.tyre, new THREE.Matrix4().makeRotationZ(-Math.PI / 2).premultiply(new THREE.Matrix4().makeTranslation(s * (W - 0.03), 0, 0)));
  }
  const cap = new THREE.SphereGeometry(0.075, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  b.addGeometry(cap, CAR_COLORS.hubLight, new THREE.Matrix4().compose(new THREE.Vector3(W - 0.02, 0, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2)), new THREE.Vector3(1, 0.55, 1)));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const nut = new THREE.SphereGeometry(0.022, 6, 4);
    b.addGeometry(nut, CAR_COLORS.hubLight, new THREE.Matrix4().makeTranslation(W - 0.015, Math.cos(a) * 0.125, Math.sin(a) * 0.125));
  }
  return b.build();
}

/** A lathe whose normals point out (three's lathe faces depend on the profile's direction). */
function fixLathe(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeVertexNormals();
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  // Compare a vertex on the outer tread with its normal: outward means away from the axis.
  let best = 0;
  let bestR = -1;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    if (r > bestR) {
      bestR = r;
      best = i;
    }
  }
  const out = p.getX(best) * n.getX(best) + p.getZ(best) * n.getZ(best);
  if (out >= 0) return g;
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, a);
  }
  return g;
}

// ---------------------------------------------------------------------------------------------
// Meshes

/** Instances of the face mesh. */
export const FACE = { pupilL: 0, pupilR: 1, mouth: 2, toothL: 3, toothR: 4, count: 5 } as const;
/** Instances of the lights' mesh: the eyes (headlights) and the tail-light lenses. */
export const LIGHTS = { eyeL: 0, eyeR: 1, tailL: 2, tailR: 3, count: 4 } as const;
/** The tail-light lenses' centres (±x) and half-sizes. */
export const TAIL = { at: new THREE.Vector3(0.52, 0.62, -FRONT - 0.012), size: new THREE.Vector3(0.066, 0.072, 0.022) } as const;

export interface CarMeshes {
  body: THREE.Mesh;
  wheels: THREE.InstancedMesh;
  eyes: THREE.InstancedMesh;
  face: THREE.InstancedMesh;
  eyeMaterial: THREE.Material;
}

/** Build the car's meshes. The body, eyes and face go on `body`; the wheels on `chassis`. */
export function buildCarMeshes(body: THREE.Object3D, chassis: THREE.Object3D): CarMeshes {
  const bodyMat = createLitMaterial({ name: 'car-body', vertexColors: true });
  const bodyMesh = new THREE.Mesh(buildBodyGeometry(), bodyMat);
  bodyMesh.name = 'car-body';
  bodyMesh.castShadow = true;
  bodyMesh.frustumCulled = false;
  body.add(bodyMesh);

  const wheelMat = createLitMaterial({ name: 'car-wheels', vertexColors: true });
  const wheels = new THREE.InstancedMesh(buildWheelGeometry(), wheelMat, 4);
  wheels.name = 'car-wheels';
  wheels.castShadow = true;
  wheels.frustumCulled = false;
  wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  chassis.add(wheels);

  // The eyes and the tail lights glow at night: their emissive is tinted by each instance's colour
  // (cream eyes, red tail lights), which three does not do by itself.
  const eyeMat = createLitMaterial({ name: 'car-lights', color: CAR_COLORS.eye, emissive: CAR_COLORS.glow, emissiveIntensity: 0 });
  eyeMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif',
    );
  };
  const eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 22, 14), eyeMat, LIGHTS.count);
  eyes.name = 'car-lights';
  eyes.frustumCulled = false;
  eyes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const lc = new THREE.Color();
  eyes.setColorAt(LIGHTS.eyeL, lc.set(0xffffff));
  eyes.setColorAt(LIGHTS.eyeR, lc.set(0xffffff));
  eyes.setColorAt(LIGHTS.tailL, lc.set(CAR_COLORS.tail));
  eyes.setColorAt(LIGHTS.tailR, lc.set(CAR_COLORS.tail));
  const m = new THREE.Matrix4();
  for (const k of [LIGHTS.tailL, LIGHTS.tailR]) {
    eyes.setMatrixAt(k, m.compose(new THREE.Vector3(k === LIGHTS.tailL ? TAIL.at.x : -TAIL.at.x, TAIL.at.y, TAIL.at.z), new THREE.Quaternion(), TAIL.size));
  }
  body.add(eyes);

  const faceMat = createLitMaterial({ name: 'car-face' });
  const face = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 8), faceMat, FACE.count);
  face.name = 'car-face';
  face.frustumCulled = false;
  face.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const c = new THREE.Color();
  face.setColorAt(FACE.pupilL, c.set(CAR_COLORS.pupil));
  face.setColorAt(FACE.pupilR, c.set(CAR_COLORS.pupil));
  face.setColorAt(FACE.mouth, c.set(CAR_COLORS.maroonDeep));
  face.setColorAt(FACE.toothL, c.set(CAR_COLORS.cream));
  face.setColorAt(FACE.toothR, c.set(CAR_COLORS.cream));
  body.add(face);
  return { body: bodyMesh, wheels, eyes, face, eyeMaterial: eyeMat };
}
