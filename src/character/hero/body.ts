/**
 * The car itself: its clay, and everything screwed on to it.
 *
 * The clay (`carClay`) is the painted shell: a tub with a falling nose, fenders swelling over the
 * wheels, two headlight pods that make the frog's eyes of it, and a round little cabin. Paint,
 * windows, door lines and the mouth are drawn on it by the shader, from where a pixel is; what
 * stands proud of it (bumpers, bezels, handles, mirrors, wipers, plate, exhaust) is modelled and put
 * on the clay's own surface with `strike`, so a change of shape carries its trimmings along.
 */
import * as THREE from 'three';
import { CAR } from '../carModel';
import { type Clay, type ClayMesh, box, capsule, clamp01, drum, egg, lerp, meshClay, smax, smin, smoothstep, strike } from '../clay';
import { HeroMesh, KIND, onSurface, placed, rounded } from './mesh';
import { BONE } from './rig';

/** Where the cabin stands on the tub, and the top of its roof. */
export const BELT = 0.868;
export const ROOF = 1.392;
/** The gutter: roof colour above it. */
export const GUTTER = 1.262;

/** Cabin's front and rear face at a height (the rake of the windscreen, the tuck of the tail). */
export const cabinFront = (y: number): number => 0.5 - 0.66 * (y - 0.86);
export const cabinRear = (y: number): number => -0.955 + 0.36 * (y - 0.86);

export const WHEEL_Y = CAR.wheelRadius + 0.012;
/** The arches' radius: the tyre, its travel, and a finger of air. */
export const ARCH = 0.386;

function tub(x: number, y: number, z: number): number {
  const t = z / 1.2;
  const t2 = t * t;
  // Narrower towards both ends, and barrel-sided.
  const plan = 1 - 0.03 * t2 - 0.115 * t2 * t2;
  const s = (y - 0.55) / 0.36;
  const side = 1 - 0.075 * s * s;
  // The bonnet falls to the nose and the tail tucks down a little: only the upper half follows.
  const upper = smoothstep(0.3, 0.8, y);
  const drop = 0.105 * smoothstep(0.35, 1.22, z) + 0.03 * smoothstep(-0.85, -1.25, z);
  // The bonnet's crown, across.
  const crown = 0.05 * (x / 0.6) * (x / 0.6) * upper;
  const yy = y + drop * upper + crown;
  // The nose leans back, the tail leans in.
  const zz = z + (z > 0 ? 0.1 : -0.13) * Math.max(0, y - 0.46) * (z > 0 ? 1 : 1);
  return box(x / (plan * side), yy - 0.545, zz - 0.012, 0.668, 0.325, 1.165, 0.185);
}

function cabin(x: number, y: number, z: number): number {
  const h = (y - 0.86) / 0.53;
  const w = lerp(0.6, 0.492, clamp01(h)) - 0.02 * h * h;
  const zf = cabinFront(y);
  const zr = cabinRear(y);
  const zc = (zf + zr) / 2;
  const hz = (zf - zr) / 2;
  const dz = (z - zc) / hz;
  // Domed roof, screens and sides bowed.
  const dome = 0.045 * (x / 0.5) * (x / 0.5) + 0.05 * dz * dz;
  const bow = 1 - 0.05 * (x / 0.5) * (x / 0.5);
  const bowSide = 1 - 0.05 * dz * dz;
  return box(x / bowSide, y + dome - 1.06, (z - zc) / bow, w, ROOF - 1.06, hz, 0.175);
}

/** The car's outside before the wheels' wells are cut (what trimmings are stood on). */
export const carSkin: Clay = (px, y, z) => {
  const x = Math.abs(px);
  let d = tub(x, y, z);
  // Fenders: a swelling over each wheel, higher at the front, a haunch at the back.
  d = smin(d, egg(x - 0.46, y - 0.46, z - 0.79, 0.27, 0.345, 0.475), 0.1);
  d = smin(d, egg(x - 0.45, y - 0.48, z + 0.77, 0.295, 0.38, 0.51), 0.12);
  // Headlight pods, standing out of the front fenders.
  d = smin(d, capsule(x, y, z, 0.452, 0.69, 0.72, CAR.eye.x, CAR.eye.y, 1.03, 0.15, 0.218), 0.08);
  // A full, round nose, the mouth on it.
  d = smin(d, egg(x, y - 0.5, z - 0.93, 0.42, 0.3, 0.315), 0.1);
  // The bonnet's raised middle, running down to the badge.
  d = smin(d, egg(x, y - 0.735, z - 0.7, 0.21, 0.09, 0.5), 0.1);
  // Tail lamp pods.
  d = smin(d, egg(x - CAR.tail.x, y - CAR.tail.y, z + 1.0, 0.17, 0.175, 0.205), 0.08);
  d = smin(d, cabin(x, y, z), 0.075);
  // A square seat for each lens; the bezel covers its edge.
  const ex = x - CAR.eye.x;
  const ey = y - CAR.eye.y;
  if (z > 1 && ex * ex + ey * ey < 0.12) d = smax(d, -smax(Math.hypot(ex, ey) - CAR.eyeRadius - 0.031, -(ex * 0.1 + ey * 0.05 + (z - CAR.eye.z + 0.006) * 0.993), 0.03), 0.06);
  // Flat underneath.
  return smax(d, 0.205 - y, 0.07);
};

const well = (x: number, y: number, z: number): number => {
  const w = Math.min(Math.hypot(y - WHEEL_Y, z - CAR.wheelZ), Math.hypot(y - WHEEL_Y, z + CAR.wheelZ));
  return Math.max(w - ARCH, 0.36 - x);
};

export const carClay: Clay = (px, y, z) => {
  const x = Math.abs(px);
  return smax(carSkin(x, y, z), -well(x, y, z), 0.016);
};

/** The whole car as occlusion sees it: wheels, bumpers and all. */
export const carBulk: Clay = (px, y, z) => {
  const x = Math.abs(px);
  let d = carClay(x, y, z);
  for (const s of [1, -1]) d = Math.min(d, drum(Math.hypot(y - CAR.wheelRadius, z - s * CAR.wheelZ), x - CAR.wheelX, CAR.wheelRadius, CAR.wheelWidth / 2, 0.05));
  return Math.min(d, bumper(x, y, z));
};

/** The bumpers, wrapped round the corners a finger's breadth clear of the paint. */
const bumper: Clay = (px, y, z) => {
  const x = Math.abs(px);
  if (Math.abs(z) < 0.5) return 0.4;
  const yy = Math.abs(z) > 0 ? y - (z > 0 ? 0.268 : 0.3) : 0;
  // Their line in plan: a rounded rectangle, a little fuller in the middle.
  const qx = x - 0.712 + 0.34;
  const qz = Math.abs(z) + 0.05 * (x / 0.6) * (x / 0.6) - 1.292 + 0.34;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - 0.34;
  const a = Math.abs(out) - 0.042;
  const b = Math.abs(yy) - 0.062;
  const r = 0.036;
  const oa = Math.max(a + r, 0);
  const ob = Math.max(b + r, 0);
  const d = Math.hypot(oa, ob) + Math.min(Math.max(a + r, b + r), 0) - r;
  // They end just short of the wheels, with round ends.
  return smax(d, 0.955 - Math.abs(z), 0.06);
};

let shellMesh: Map<number, ClayMesh> | null = null;

/** The clay as triangles (made once for each fineness). */
export function shellClay(cell: number): ClayMesh {
  shellMesh ??= new Map();
  let m = shellMesh.get(cell);
  if (!m) {
    m = meshClay(carClay, {
      min: [-0.8, 0.16, -1.34],
      max: [0.8, 1.46, 1.34],
      cell,
      mirror: true,
      occluder: carBulk,
      aoReach: 0.42,
    });
    shellMesh.set(cell, m);
  }
  return m;
}

const AHEAD = new THREE.Vector3(0, 0, 1);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const chrome = { color: 0xf2f4f6, gloss: 0.94, metal: 1 };
const rubber = { color: 0x1b1c21, gloss: 0.3, metal: 0 };
const dark = { color: 0x23252b, gloss: 0.45, metal: 0 };

/**
 * Everything but the wheels, arms and wardrobe. `fine` is the studio's closeup build: more
 * triangles in the clay and the round parts.
 */
export function buildCar(fine = false): HeroMesh {
  const m = new HeroMesh();
  const S = fine ? 2 : 1;
  m.clay(shellClay(fine ? 0.033 : 0.05), null, BONE.body, { kind: KIND.shell, color: 0xffffff, gloss: 0.9 });

  m.occluder = carBulk;
  m.aoReach = 0.16;

  // --- One side, then its mirror image -----------------------------------------------------------
  const v0 = m.vertices;
  const i0 = m.idx.length;

  // Headlight: chrome bezel, the lens (an eye) set in it, a painted peak above that moves like a brow.
  const E = CAR.eye;
  const E_R = CAR.eyeRadius;
  const eyeAt = placed(E.x, E.y, E.z, -0.05, 0.1, 0);
  m.lathe(rounded([[E_R - 0.006, -0.03], [E_R - 0.001, 0.014], [E_R + 0.016, 0.03], [E_R + 0.033, 0.012], [E_R + 0.041, -0.05]], 0.012, 2), 28 * S, BONE.body, { ...chrome }, eyeAt.clone().multiply(placed(0, 0, 0, Math.PI / 2, 0, 0)));
  const lens: [number, number][] = [];
  const steps = 7 * S;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    lens.push([CAR.eyeRadius * Math.cos(a) ** 0.9, CAR.eyeDepth * Math.sin(a)]);
  }
  // The lens is in the eye bone's own frame: its middle, z out of the car.
  m.occluder = null;
  m.lathe(lens, 32 * S, BONE.eyeL, { kind: KIND.eye, color: 0xffffff, gloss: 0.97, param: 0 }, placed(0, 0, 0, Math.PI / 2, 0, 0));
  peak(m, S);

  // Door handle: a chrome pull on two feet.
  m.occluder = carBulk;
  {
    const at = strike(carSkin, 2, 0.79, -0.25, -1, 0, 0)!;
    const f = onSurface(at, AHEAD);
    m.tube([V(0, 0.004, -0.07), V(0, 0.028, -0.052), V(0, 0.034, 0), V(0, 0.03, 0.05), V(0, 0.004, 0.066)], [0.012, 0.013, 0.013, 0.013, 0.011], 8 * S, BONE.body, chrome, { matrix: f });
  }
  // Tail lamp: bezel and lens.
  {
    const T = CAR.tail;
    const at = strike(carSkin, T.x, T.y, -2, 0, 0, 1)!;
    const f = placed(T.x, T.y, at.z + 0.012, 0.05, Math.PI - 0.12, 0);
    m.lathe(rounded([[T.r - 0.006, -0.03], [T.r - 0.002, 0.012], [T.r + 0.014, 0.026], [T.r + 0.032, 0.004], [T.r + 0.038, -0.07]], 0.01, 2), 24 * S, BONE.body, chrome, f.clone().multiply(placed(0, 0, 0, Math.PI / 2, 0, 0)));
    const dome: [number, number][] = [];
    const n = 5 * S;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * (Math.PI / 2);
      dome.push([T.r * Math.cos(a) ** 0.85, 0.046 * Math.sin(a)]);
    }
    m.occluder = null;
    m.lathe(dome, 24 * S, BONE.body, { kind: KIND.tail, color: 0xd8262e, gloss: 0.95, param: 0 }, f.clone().multiply(placed(0, 0, 0, Math.PI / 2, 0, 0)));
    m.occluder = carBulk;
  }
  // Overriders on both bumpers.
  for (const front of [true, false]) {
    const y = front ? 0.268 : 0.3;
    const at = strike(bumper, 0.27, y, front ? 2 : -2, 0, 0, front ? -1 : 1);
    if (at) m.tube([V(0, -0.058, 0.004), V(0, -0.03, 0.022), V(0, 0.035, 0.024), V(0, 0.085, 0.006)], [0.019, 0.023, 0.023, 0.017], 10 * S, BONE.body, chrome, { matrix: placed(at.x, at.y, at.z, 0, front ? 0 : Math.PI, 0) });
  }
  // Rubber lip round each arch, on the skin's own edge.
  for (const s of [1, -1]) {
    const path: THREE.Vector3[] = [];
    const n = 18 * S;
    for (let i = 0; i <= n; i++) {
      const a = lerp(-0.42, Math.PI + 0.42, i / n);
      const y = WHEEL_Y + Math.sin(a) * (ARCH + 0.003);
      const z = s * CAR.wheelZ + Math.cos(a) * (ARCH + 0.003);
      if (y < 0.2) continue;
      const at = strike(carSkin, 2, y, z, -1, 0, 0);
      if (at) path.push(V(at.x - 0.004, y, z));
    }
    m.tube(path, 0.017, 6 * S, BONE.body, rubber);
  }
  // The running board between the wheels.
  m.tube(
    [-0.4, -0.2, 0, 0.2, 0.4].map((z) => {
      const at = strike(carSkin, 2, 0.3, z, -1, 0, 0)!;
      return V(at.x - 0.012, 0.262, z);
    }),
    0.036, 8 * S, BONE.body, { ...rubber, gloss: 0.36 },
  );
  // Mirror: a stalk and a painted cap, on its own bone (they fold like a cat's ears).
  mirror(m, S);
  m.mirrorFrom(v0, i0, (b) => MIRROR_BONE[b] ?? b, (kind, param) => (kind === KIND.eye || kind === KIND.tail ? 1 : param));

  // --- The middle --------------------------------------------------------------------------------
  // Bumpers, front and back.
  m.occluder = null;
  m.clay(bumper, { min: [-0.8, 0.17, -1.4], max: [0.8, 0.4, 1.4], cell: fine ? 0.026 : 0.036, mirror: true, occluder: (x, y, z) => Math.min(carClay(x, y, z), bumper(x, y, z)), aoReach: 0.16, keep: (_x, _y, z) => Math.abs(z) > 0.6 }, BONE.body, { kind: KIND.trim, gloss: 0.88 });
  m.occluder = carBulk;
  // The gutter: a chrome rail round the roof.
  {
    const rail: THREE.Vector3[] = [];
    const n = 44 * S;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const cz = (cabinFront(GUTTER) + cabinRear(GUTTER)) / 2;
      const at = strike(carSkin, dx * 2, GUTTER, cz + dz * 2, -dx, 0, -dz);
      if (at) rail.push(V(at.x + at.nx * 0.001, GUTTER, at.z + at.nz * 0.001));
    }
    m.tube(rail, 0.0085, 6, BONE.body, chrome, { closed: true });
  }
  wipers(m, S);
  rear(m, S);
  belly(m, S);
  aerial(m, S);
  return m;
}

const MIRROR_BONE: Record<number, number> = {
  [BONE.eyeL]: BONE.eyeR,
  [BONE.browL]: BONE.browR,
  [BONE.mirrorL]: BONE.mirrorR,
};

/** The painted peak over a headlight: a brow. In its bone's frame: the eye's centre, z out of the car. */
function peak(m: HeroMesh, S: number): void {
  // An arched blade hugging the bezel's top.
  const shape: Clay = (x, y, z) => {
    const r = Math.hypot(x, y);
    const a = Math.atan2(x, y);
    const half = 1.06;
    const wide = clamp01(1 - (Math.abs(a) / half) ** 4);
    // Radius grows and the blade thins towards its ends.
    const dr = Math.abs(r - 0.238) - lerp(0.006, 0.02, wide);
    const reach = lerp(0.0, 0.062, wide);
    const dz = Math.abs(z - 0.01 - reach / 2) - 0.035 - reach / 2;
    const side = (Math.abs(a) - half) * r;
    return smax(smax(dr, dz, 0.02), side, 0.03) * 0.9;
  };
  const mesh = meshClay(shape, { min: [-0.28, 0.04, -0.06], max: [0.28, 0.3, 0.16], cell: 0.022 / Math.sqrt(S), aoReach: 0.08 });
  m.add(mesh.position, mesh.normal, mesh.index, mesh.ao, BONE.browL, { kind: KIND.paint, gloss: 0.9 });
}

function mirror(m: HeroMesh, S: number): void {
  // In the bone's frame: the foot of the stalk on the door, y up, x out.
  const was = m.occluder;
  m.occluder = null;
  m.tube([V(-0.03, -0.012, 0.0), V(0.025, 0.004, 0.0), V(0.062, 0.03, -0.004)], [0.016, 0.013, 0.012], 7 * S, BONE.mirrorL, chrome);
  const cap: Clay = (x, y, z) => smax(egg(x - 0.115, y - 0.062, z - 0.012, 0.078, 0.062, 0.066), -(z + 0.022), 0.012);
  const mesh = meshClay(cap, { min: [0.02, -0.02, -0.06], max: [0.21, 0.14, 0.1], cell: 0.02 / Math.sqrt(S), aoReach: 0.05 });
  m.add(mesh.position, mesh.normal, mesh.index, mesh.ao, BONE.mirrorL, { kind: KIND.paint, gloss: 0.9 });
  // The glass, looking back.
  const glass: [number, number][] = [[0.052, -0.002], [0.05, 0.004], [0, 0.006]];
  m.lathe(glass, 16 * S, BONE.mirrorL, { color: 0xdfe9f2, gloss: 1, metal: 1 }, placed(0.115, 0.062, -0.022, -Math.PI / 2, 0, 0, 1.28, 1, 1));
  m.occluder = was;
}

/** Where the wipers' spindles are, and how each lies when parked (their bones start there). */
export const WIPER = [
  { x: 0.3, z: 0.49, reach: 0.42, park: 1.38 },
  { x: -0.12, z: 0.515, reach: 0.4, park: 1.42 },
] as const;

function wipers(m: HeroMesh, S: number): void {
  WIPER.forEach((w, k) => {
    // In the bone's frame: the spindle, y up the windscreen, z out of it.
    const bone = k === 0 ? BONE.wiperL : BONE.wiperR;
    m.occluder = null;
    m.lathe(rounded([[0.02, -0.02], [0.02, 0.014], [0.012, 0.024], [0, 0.026]], 0.006, 2), 10, bone, dark, placed(0, 0, 0, Math.PI / 2, 0, 0));
    m.tube([V(0, 0, 0.016), V(0, 0.08, 0.026), V(0, w.reach * 0.62, 0.024)], [0.01, 0.0075, 0.006], 5 * S, bone, dark);
    m.tube([V(0, w.reach * 0.22, 0.012), V(0, w.reach * 0.6, 0.015), V(0, w.reach, 0.01)], [0.005, 0.0085, 0.005], 5 * S, bone, rubber);
  });
  m.occluder = carBulk;
}

/** Number plate with its lamp, exhaust, boot handle, badge, rear wiper. */
function rear(m: HeroMesh, S: number): void {
  // The plate hangs from its bone: two screws, in the plate's top edge.
  const P = CAR.plate;
  const face = new THREE.BoxGeometry(2 * P.half.x, 2 * P.half.y, 0.014, 1, 1, 1);
  m.occluder = null;
  m.stock(face, BONE.plate, { kind: KIND.plate, color: 0xffffff, gloss: 0.6 }, placed(0, -P.half.y, 0));
  const frame: THREE.Vector3[] = [];
  const hx = P.half.x + 0.004;
  const hy = P.half.y + 0.004;
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const e = 0.16;
    frame.push(V(Math.sign(c) * hx * Math.abs(c) ** e, -P.half.y + Math.sign(s) * hy * Math.abs(s) ** e, 0));
  }
  m.tube(frame, 0.0085, 6, BONE.plate, { ...dark, gloss: 0.5 }, { closed: true });
  m.occluder = carBulk;
  // The boot's pull above it, with the plate's lamp underneath.
  const pull = strike(carSkin, 0, 0.7, -2, 0, 0, 1)!;
  m.tube([V(-0.085, 0, 0.002), V(-0.07, 0, 0.024), V(0, 0, 0.03), V(0.07, 0, 0.024), V(0.085, 0, 0.002)], [0.011, 0.014, 0.015, 0.014, 0.011], 8 * S, BONE.body, chrome, { matrix: placed(pull.x, pull.y, pull.z, 0.1, Math.PI, 0) });
  // Exhaust: a chrome trumpet a size too big for it.
  m.occluder = null;
  m.lathe(rounded([[0.03, 0.22], [0.036, 0.1], [0.05, 0.02], [0.062, -0.006], [0.055, -0.014], [0.044, 0.01], [0.036, 0.09]], 0.008, 2).reverse(), 18 * S, BONE.exhaust, chrome, placed(0, 0, 0, Math.PI / 2, 0, 0));
  m.lathe([[0.0375, 0.085], [0, 0.085]].reverse() as [number, number][], 14, BONE.exhaust, { color: 0x050505, gloss: 0 }, placed(0, 0, 0, Math.PI / 2, 0, 0));
  m.occluder = carBulk;
}

/** What shows when it swings overhead: a floor pan, the engine's sump, the exhaust, axles, springs. */
function belly(m: HeroMesh, S: number): void {
  const y = 0.2;
  const steel = { color: 0x8d949c, gloss: 0.62, metal: 0.85 };
  m.occluder = carBulk;
  m.aoReach = 0.1;
  // Exhaust run with a fat silencer.
  const X = CAR.exhaust;
  m.tube([V(-0.1, y - 0.01, 0.62), V(-0.24, y - 0.03, 0.5), V(-0.36, y - 0.03, 0.34), V(X.x, y - 0.03, 0.1), V(X.x, y - 0.03, -0.5), V(X.x, y, -0.8), V(X.x, X.y, -1.1)], 0.026, 8 * S, BONE.body, steel);
  m.tube([V(X.x, y - 0.032, 0.18), V(X.x, y - 0.036, 0.11), V(X.x, y - 0.036, -0.27), V(X.x, y - 0.032, -0.34)], [0.032, 0.062, 0.062, 0.03], 12 * S, BONE.body, steel);
  // Sump and gearbox.
  const sump: Clay = (x, yy, z) => smin(box(x, yy - 0.185, z - 0.62, 0.17, 0.05, 0.2, 0.045), box(x, yy - 0.19, z - 0.42, 0.08, 0.034, 0.14, 0.033), 0.05);
  m.clay(sump, { min: [-0.24, 0.1, 0.02], max: [0.24, 0.26, 0.88], cell: 0.045, mirror: true, aoReach: 0.1 }, BONE.body, { color: 0x6b7178, gloss: 0.4, metal: 0.6 });
  // Axles with a joint in the middle, and a coil at each wheel.
  for (const z of [CAR.wheelZ, -CAR.wheelZ]) {
    m.tube([V(-0.5, 0.33, z), V(-0.2, 0.25, z), V(0, 0.225, z), V(0.2, 0.25, z), V(0.5, 0.33, z)], [0.022, 0.022, 0.05, 0.022, 0.022], 7 * S, BONE.body, { color: 0x3c4148, gloss: 0.4, metal: 0.4 });
    for (const s of [1, -1]) {
      const coil: THREE.Vector3[] = [];
      for (let i = 0; i <= 26; i++) {
        const a = (i / 26) * Math.PI * 2 * 3.2;
        coil.push(V(s * 0.4 + Math.cos(a) * 0.042, 0.3 + (i / 26) * 0.2, z + Math.sin(a) * 0.042));
      }
      m.tube(coil, 0.0095, 5, BONE.body, { kind: KIND.trim, gloss: 0.6 });
    }
  }
}

/** Where the aerial's foot is. */
export const AERIAL = { x: -0.4, z: -0.6, link: 0.155 } as const;

function aerial(m: HeroMesh, S: number): void {
  m.occluder = null;
  const L = AERIAL.link;
  // Three links, one bone each, every vertex shared between the link it is on and the next.
  m.lathe(rounded([[0.026, -0.012], [0.026, 0.01], [0.013, 0.026], [0.009, 0.05]], 0.006, 2), 10 * S, BONE.aerial0, dark);
  const rod: THREE.Vector3[] = [];
  const r: number[] = [];
  for (let i = 0; i <= 9; i++) {
    rod.push(V(0, 0.02 + (i / 9) * (3 * L - 0.02), 0));
    r.push(lerp(0.0062, 0.0042, i / 9));
  }
  const share = (_x: number, y: number, _z: number, w: { a: number; b: number; t: number }) => {
    const u = y / L;
    const k = Math.min(2, Math.max(0, Math.floor(u - 0.5)));
    w.a = BONE.aerial0 + k;
    w.b = BONE.aerial0 + Math.min(2, k + 1);
    w.t = clamp01(u - 0.5 - k);
  };
  m.tube(rod, r, 5, share, { ...chrome, gloss: 0.8 });
  // A cherry on top.
  m.stock(new THREE.SphereGeometry(0.03, 10 * S, 8 * S), BONE.aerial2, { kind: KIND.trim, gloss: 0.9 }, placed(0, 3 * L + 0.02, 0));
}

/** The point on the skin the aerial stands on. */
export function aerialFoot(): { x: number; y: number; z: number; nx: number; ny: number; nz: number } {
  return strike(carSkin, AERIAL.x, 3, AERIAL.z, 0, -1, 0)!;
}
