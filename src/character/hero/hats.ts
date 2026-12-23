/**
 * Hats: whatever the catalogue puts on the roof, from a traffic cone to a cow.
 *
 * A hat stands on three bones: `base` rocks on the roof, `tip` is whatever is loose at the top of it
 * (a chef's puff, a cat's head, the fronds of a fern) and lags behind, `spin` turns or swishes (a
 * propeller, a tail). All three rest in one frame: the middle of the roof, y up, z ahead, x to the
 * car's left. Hats are made to be read from behind and above, where the player is: big, and with
 * something going on at the back.
 */
import * as THREE from 'three';
import type { HatId } from '../../contracts/cosmetics';
import { mulberry32 } from '../../core/rng';
import { type Clay, ball, capsule, egg, smax, smin, smoothstep } from '../clay';
import { DECAL } from './decals';
import { grain, HeroMesh, KIND, type Look, type LookAt, type WeighAt, mixHex, placed, rounded } from './mesh';

export interface HatBones {
  base: number;
  tip: number;
  spin: number;
}

/** What the third bone does. */
export type HatSpin = 'none' | 'wind' | 'swish' | 'peep';

export interface HatForm {
  build(m: HeroMesh, b: HatBones, S: number): void;
  /** How it rocks on the roof: rate (Hz), damping, lean per m/s² (rad), the most it leans. */
  rock: readonly [number, number, number, number];
  /** The same for the loose part at the top. */
  tip: readonly [number, number, number, number];
  /** Where the loose part and the turning part are hinged (hat frame). */
  tipAt: readonly [number, number, number];
  spinAt?: readonly [number, number, number];
  spin?: HatSpin;
  /** How far it jumps off the roof in a fall (m): 0 for things that hold on, or are screwed on. */
  hop?: number;
  /** How much its top rises and sinks with the car's own rising and falling (0 … 1). */
  rise?: number;
  /** It breathes (a cat, a cow): metres. */
  breath?: number;
}

const cloth = (color: number, param = 0): Look => ({ kind: KIND.cloth, color, param, gloss: 0.05 });
const plain = (color: number, gloss = 0.4, metal = 0): Look => ({ color, gloss, metal });
const gold = plain(0xf4b63c, 0.86, 1);
const steel = plain(0xc9d0d8, 0.7, 1);
const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** All of a part follows `a`, more and more of it `b` from height y0 to y1. */
const byHeight = (a: number, b: number, y0: number, y1: number): WeighAt => (_x, y, _z, w) => {
  w.a = a;
  w.b = b;
  w.t = smoothstep(y0, y1, y);
};

const eyeBall = (m: HeroMesh, bone: number, x: number, y: number, z: number, r: number, white: number, S: number, pupil = 0.5, look: readonly [number, number] = [0, 0]): void => {
  m.stock(new THREE.SphereGeometry(r, 10 * S, 7 * S), bone, plain(white, 0.8), placed(x, y, z));
  const d = v3(Math.sin(look[0]), Math.sin(look[1]), Math.cos(look[0])).normalize();
  m.stock(new THREE.SphereGeometry(r * pupil, 8 * S, 5 * S), bone, plain(0x111015, 0.9), placed(x + d.x * r * 0.7, y + d.y * r * 0.7, z + d.z * r * 0.7));
};

// ---------------------------------------------------------------------------------------------
// Animals

const CAT = { coat: 0x232a47, white: 0xfbf7ee, pink: 0xf08a98, eye: 0xf0b429, tie: 0xd01f35 } as const;

/** Mister Business: a dinner jacket of a cat, sitting like a loaf, in a tie. Also carried about. */
export function buildCat(m: HeroMesh, b: HatBones, S: number, at?: THREE.Matrix4): void {
  const cell = grain(0.0345, 0.0212, S);
  const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 => {
    const p = placed(x, y, z, rx, ry, rz, sx, sy, sz);
    return at ? p.premultiply(at) : p;
  };
  const body: Clay = (x, y, z) => {
    let d = egg(x, y - 0.165, z + 0.09, 0.205, 0.175, 0.3);
    d = smin(d, egg(x, y - 0.24, z - 0.13, 0.15, 0.18, 0.13), 0.09);
    // Haunches, and paws folded under his chest.
    d = smin(d, egg(Math.abs(x) - 0.15, y - 0.11, z + 0.2, 0.09, 0.12, 0.15), 0.05);
    d = smin(d, capsule(Math.abs(x), y, z, 0.075, 0.05, 0.12, 0.07, 0.045, 0.27, 0.052, 0.05), 0.02);
    return smax(d, -y, 0.02);
  };
  const fur: LookAt = (x, y, z, _nx, _ny, nz, out) => {
    out.kind = KIND.cloth;
    out.param = 2;
    out.gloss = 0.04;
    const bib = smoothstep(0.03, -0.02, Math.abs(x) - 0.02 - 0.24 * Math.max(0, y - 0.09)) * smoothstep(0.35, 0.6, nz) * smoothstep(0.05, 0.09, z);
    const paw = smoothstep(0.19, 0.22, z) * smoothstep(0.12, 0.09, y);
    out.color = mixHex(CAT.coat, CAT.white, Math.max(bib, paw));
  };
  m.clay(body, { min: [-0.3, -0.01, -0.45], max: [0.3, 0.46, 0.36], cell, mirror: true, aoReach: 0.2 }, b.base, fur, at);
  const head: Clay = (x, y, z) => {
    let d = egg(x, y - 0.47, z - 0.17, 0.155, 0.132, 0.128);
    d = smin(d, egg(Math.abs(x) - 0.05, y - 0.425, z - 0.265, 0.05, 0.04, 0.045), 0.03);
    // Ears.
    d = smin(d, capsule(Math.abs(x), y, z, 0.085, 0.55, 0.15, 0.115, 0.665, 0.14, 0.055, 0.014), 0.025);
    return d;
  };
  const face: LookAt = (x, y, z, _nx, _ny, nz, out) => {
    out.kind = KIND.cloth;
    out.param = 2;
    out.gloss = 0.04;
    const muzzle = smoothstep(0.02, -0.02, Math.hypot(x, (y - 0.42) * 1.25) - 0.078) * smoothstep(0.18, 0.22, z);
    const blaze = smoothstep(0.012, -0.012, Math.abs(x) - 0.012 - 0.3 * Math.max(0, 0.52 - y)) * smoothstep(0.55, 0.5, y) * smoothstep(0.2, 0.25, z);
    out.color = mixHex(CAT.coat, CAT.white, Math.max(muzzle, blaze));
    const inEar = y > 0.555 && nz > 0.35 && Math.abs(Math.abs(x) - 0.1) < 0.03;
    if (inEar) out.color = mixHex(out.color, CAT.pink, 0.8);
  };
  m.clay(head, { min: [-0.21, 0.31, 0], max: [0.21, 0.7, 0.36], cell: cell * 0.88, mirror: true, aoReach: 0.1 }, b.tip, face, at);
  for (const s of [-1, 1]) {
    // Half shut: he has seen better roofs.
    m.stock(new THREE.SphereGeometry(0.037, 12 * S, 8 * S), b.tip, { kind: KIND.plain, color: CAT.eye, gloss: 0.9 }, place(s * 0.068, 0.492, 0.267, 0, s * 0.35, 0, 1, 1, 0.62));
    m.stock(new THREE.SphereGeometry(0.0135, 8, 6), b.tip, plain(0x0c0b10, 0.9), place(s * 0.073, 0.488, 0.289, 0, s * 0.35, 0, 0.62, 1.7, 0.5));
    m.stock(new THREE.SphereGeometry(0.0405, 12 * S, 5 * S, 0, Math.PI * 2, 0, Math.PI * 0.48), b.tip, cloth(CAT.coat, 2), place(s * 0.068, 0.4945, 0.2665, 0.14, s * 0.35, s * 0.1, 1, 1, 0.66));
  }
  m.stock(new THREE.SphereGeometry(0.017, 8, 6), b.tip, { kind: KIND.soft, color: CAT.pink, gloss: 0.6 }, place(0, 0.452, 0.306, 0, 0, 0, 1.15, 0.8, 0.7));
  for (const s of [-1, 1]) {
    // The mouth, unimpressed; and whiskers.
    m.tube([v3(0, 0.436, 0.31), v3(s * 0.02, 0.419, 0.309), v3(s * 0.045, 0.416, 0.302)], 0.0042, 5, b.tip, plain(0x16151b, 0.2), { matrix: at });
    for (const k of [0, 1]) m.tube([v3(s * 0.085, 0.43 - k * 0.016, 0.29), v3(s * 0.2, 0.445 - k * 0.045, 0.275)], [0.0032, 0.001], 3, b.tip, plain(0xffffff, 0.3), { matrix: at, caps: false });
  }
  // The tie is why nobody asks what he does.
  const tie = cloth(CAT.tie);
  m.stock(new THREE.OctahedronGeometry(0.036, 1), b.base, tie, place(0, 0.325, 0.282, 0.35, 0, 0, 1, 0.8, 0.6));
  m.stock(new THREE.OctahedronGeometry(0.05, 1), b.base, tie, place(0, 0.226, 0.302, 0.12, 0, 0, 0.86, 1.75, 0.3));
  // The tail hangs down the back window and thinks its own thoughts.
  const t: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    t.push(v3(0.02 + 0.09 * Math.sin(u * 4.2), 0.1 + 0.05 * Math.sin(u * 2.2) - 0.42 * u * u + 0.12 * Math.max(0, u - 0.72), -0.33 - 0.36 * Math.sin(u * 1.5)));
  }
  m.tube(t, t.map((_, i) => 0.041 - 0.0008 * i), 8 * S, b.spin, (_x, _y, _z, _nx, _ny, _nz, out) => Object.assign(out, cloth(CAT.coat, 2)), { matrix: at });
  const end = t[10];
  m.stock(new THREE.SphereGeometry(0.039, 8 * S, 6 * S), b.spin, cloth(CAT.white, 2), place(end.x, end.y + 0.01, end.z + 0.004));
}

/** She got on by herself. */
function buildCow(m: HeroMesh, b: HatBones, S: number): void {
  const cell = grain(0.054, 0.0332, S);
  const white = 0xfdfaf2;
  const dark = 0x2a2230;
  const pink = 0xf6a9ae;
  const patch = (x: number, y: number, z: number): number => Math.sin(x * 6.1 + 1.3) + Math.sin(z * 7.3 + 2.1 * x + 0.6) + Math.sin(y * 7.9 - z * 3.1 + 2.2);
  const hide: LookAt = (x, y, z, _nx, _ny, _nz, out) => {
    out.kind = KIND.cloth;
    out.param = 2;
    out.gloss = 0.05;
    out.color = patch(x + 0.13, y, z) > 0.62 ? dark : white;
  };
  const body: Clay = (x, y, z) => {
    const ax = Math.abs(x);
    let d = egg(x, y - 0.33, z + 0.1, 0.33, 0.31, 0.5);
    d = smin(d, egg(x, y - 0.44, z - 0.26, 0.22, 0.24, 0.22), 0.12);
    // Sat down like a cow: knees under her in front, hocks out at the back.
    d = smin(d, capsule(ax, y, z, 0.2, 0.13, 0.12, 0.2, 0.075, 0.42, 0.095, 0.068), 0.04);
    d = smin(d, egg(ax - 0.3, y - 0.16, z + 0.26, 0.13, 0.17, 0.23), 0.06);
    d = smin(d, capsule(ax, y, z, 0.37, 0.07, -0.2, 0.36, 0.06, 0.06, 0.068, 0.058), 0.03);
    return smax(d, -y, 0.03);
  };
  m.clay(body, { min: [-0.52, -0.01, -0.68], max: [0.52, 0.74, 0.54], cell, mirror: true, aoReach: 0.3 }, b.base, (x, y, z, nx, ny, nz, out) => {
    hide(x, y, z, nx, ny, nz, out);
    // Hooves.
    if (y < 0.13 && (z > 0.42 || (Math.abs(x) > 0.3 && z > 0.02 && z < 0.2))) out.color = 0x4a3a34;
  });
  const head: Clay = (x, y, z) => {
    const ax = Math.abs(x);
    let d = smin(egg(x, y - 0.8, z - 0.46, 0.15, 0.16, 0.16), capsule(x, y, z, 0, 0.6, 0.3, 0, 0.75, 0.42, 0.13, 0.12), 0.06);
    d = smin(d, egg(x, y - 0.7, z - 0.63, 0.125, 0.095, 0.115), 0.05);
    d = smin(d, capsule(ax, y, z, 0.12, 0.84, 0.42, 0.275, 0.8, 0.4, 0.045, 0.028), 0.03);
    return d;
  };
  m.clay(head, { min: [-0.34, 0.44, 0.14], max: [0.34, 1.0, 0.78], cell: cell * 0.86, mirror: true, aoReach: 0.15 }, byHeight(b.base, b.tip, 0.52, 0.64), (x, y, z, nx, ny, nz, out) => {
    hide(x, y, z, nx, ny, nz, out);
    const ax = Math.abs(x);
    out.color = ax > 0.045 - 0.1 * (y - 0.8) && z > 0.4 && y > 0.7 ? dark : white;
    if (ax > 0.16) out.color = ny < -0.1 || nz > 0.3 ? pink : dark;
    if (z > 0.6 && y < 0.79) {
      out.color = pink;
      out.kind = KIND.soft;
      out.gloss = 0.45;
    }
  });
  for (const s of [-1, 1]) {
    m.tube([v3(s * 0.08, 0.93, 0.43), v3(s * 0.15, 0.985, 0.42), v3(s * 0.165, 1.06, 0.44)], [0.03, 0.022, 0.006], 7 * S, b.tip, plain(0xeadfc6, 0.5));
    eyeBall(m, b.tip, s * 0.088, 0.845, 0.578, 0.043, 0xffffff, S, 0.6, [s * 0.35, -0.1]);
    m.stock(new THREE.SphereGeometry(0.047, 10 * S, 4 * S, 0, Math.PI * 2, 0, Math.PI * 0.42), b.tip, cloth(dark, 2), placed(s * 0.088, 0.848, 0.577, 0.35, 0, s * 0.12));
    m.stock(new THREE.SphereGeometry(0.018, 7, 5), b.tip, plain(0x8a4a55, 0.2), placed(s * 0.048, 0.715, 0.738, 0, 0, 0, 1, 0.7, 0.4));
  }
  // A mouthful of grass, a bell, and a tag that says whose she is.
  for (let k = -2; k <= 2; k++) m.tube([v3(k * 0.012, 0.655, 0.72), v3(0.03 + k * 0.03, 0.62 + 0.012 * k, 0.8)], [0.007, 0.002], 3, b.tip, plain(0x5fae3a, 0.2), { caps: false });
  m.stock(new THREE.TorusGeometry(0.185, 0.017, 6, 18 * S).rotateX(1.1), b.base, plain(0xb5442e, 0.3), placed(0, 0.56, 0.29));
  m.lathe(rounded([[0.065, 0], [0.07, 0.01], [0.055, 0.06], [0.04, 0.1], [0, 0.108]], 0.012, 1), 12 * S, b.tip, gold, placed(0, 0.395, 0.46));
  m.stock(new THREE.SphereGeometry(0.02, 8, 6), b.tip, plain(0x6a4a20, 0.6, 1), placed(0, 0.392, 0.46));
  const tail = [v3(0, 0.5, -0.56), v3(0.05, 0.42, -0.68), v3(0.08, 0.24, -0.72), v3(0.07, 0.08, -0.7)];
  m.tube(tail, 0.021, 6 * S, b.spin, cloth(white, 2));
  m.stock(new THREE.SphereGeometry(0.055, 8 * S, 7 * S), b.spin, cloth(dark, 2), placed(0.07, 0.04, -0.7, 0, 0, 0, 0.85, 1.5, 0.85));
}

/** Tenants: a mother, and two who are always hungry. */
function buildNest(m: HeroMesh, b: HatBones, S: number): void {
  const rand = mulberry32(77);
  m.lathe(rounded([[0, 0.05], [0.22, 0.045], [0.3, 0.1], [0.345, 0.2], [0.4, 0.235], [0.45, 0.19], [0.44, 0.09], [0.36, 0.0], [0.24, -0.03]], 0.05, 2).reverse(), 22 * S, b.base, { kind: KIND.cloth, param: 3, color: 0x9a6b3a, gloss: 0.1 });
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2;
    const r = 0.36 + rand() * 0.09;
    const y = 0.05 + rand() * 0.18;
    const l = 0.2 + rand() * 0.24;
    const t = a + Math.PI / 2 + (rand() - 0.5) * 0.7;
    const c = v3(Math.cos(a) * r, y, Math.sin(a) * r);
    const d = v3(Math.cos(t), (rand() - 0.4) * 0.5, Math.sin(t)).multiplyScalar(l / 2);
    m.tube([c.clone().sub(d), c.clone().addScaledVector(v3(Math.cos(a), 0.2, Math.sin(a)), 0.02), c.clone().add(d)], [0.007, 0.011, 0.005], 4, b.base, cloth([0x7c5228, 0xb98a50, 0x5f3e20, 0xcaa468][i % 4]), { caps: false });
  }
  const bird = (bone: number, x: number, y: number, z: number, k: number, turn: number, coat: number, chest: number, singing: boolean): void => {
    const at = placed(x, y, z, 0, turn, 0, k);
    const f: Clay = (px, py, pz) => {
      let d = smin(egg(px, py - 0.1, pz + 0.01, 0.1, 0.105, 0.125), ball(px, py - 0.235, pz - 0.045, 0.082), 0.05);
      // A tail to balance it, and wings folded.
      d = smin(d, capsule(px * 0.55, py, pz, 0, 0.1, -0.1, 0, 0.16, -0.24, 0.032, 0.02), 0.03);
      return smin(d, egg(Math.abs(px) - 0.09, py - 0.105, pz + 0.03, 0.028, 0.06, 0.1), 0.012);
    };
    m.clay(f, { min: [-0.16, -0.03, -0.3], max: [0.16, 0.34, 0.16], cell: grain(0.036, 0.0212, S), mirror: true, aoReach: 0.08 }, bone, (px, py, pz, _nx, _ny, nz, out) => {
      Object.assign(out, cloth(coat, 2));
      if (pz > 0 && py < 0.19 && nz > 0.2 && Math.abs(px) < 0.075) out.color = chest;
    }, at);
    const beak = plain(0xffa21f, 0.5);
    const part = (g: THREE.BufferGeometry, look: Look, q: THREE.Matrix4): void => void m.stock(g, bone, look, q.premultiply(at));
    const gape = singing ? 0.55 : 0.12;
    part(new THREE.ConeGeometry(0.032, 0.085, 6).rotateX(Math.PI / 2), beak, placed(0, 0.243, 0.142, -gape, 0, 0, 1, 0.7, 1));
    part(new THREE.ConeGeometry(0.028, 0.07, 6).rotateX(Math.PI / 2), beak, placed(0, 0.219, 0.136, gape, 0, 0, 1, 0.6, 1));
    for (const s of [-1, 1]) part(new THREE.SphereGeometry(0.0165, 8, 6), plain(0x101014, 0.9), placed(s * 0.052, 0.262, 0.104));
    // A tuft.
    for (let i = -1; i <= 1; i++) part(new THREE.ConeGeometry(0.011, 0.06, 4), cloth(coat, 2), placed(i * 0.014, 0.33, 0.03 - 0.012 * Math.abs(i), -0.4, 0, -i * 0.5));
  };
  bird(b.tip, 0, 0.1, -0.06, 1.35, 0.35, 0x2f8fd0, 0xff8a4a, false);
  bird(b.spin, 0.2, 0.09, 0.11, 0.82, 0.9, 0xffd64a, 0xffee9a, true);
  bird(b.spin, -0.21, 0.09, 0.09, 0.78, -0.6, 0xffd64a, 0xffee9a, true);
}

// ---------------------------------------------------------------------------------------------
// Hats that are hats

/** The Office: tall, and in charge. Also flies about on its own. */
export function buildTopHat(m: HeroMesh, b: HatBones, S: number, at?: THREE.Matrix4): void {
  const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => {
    const p = placed(x, y, z, rx, ry, rz);
    return at ? p.premultiply(at) : p;
  };
  const silk: Look = { color: 0x20264a, gloss: 0.56 };
  // The brim, curled up at the sides.
  const brim = (under: boolean): void => {
    m.sheet((u, v, o) => {
      const a = (under ? -u : u) * Math.PI * 2;
      const r = 0.25 + 0.23 * v;
      const curl = 0.11 * v * v * Math.sin(a) ** 2 - 0.02 * v * Math.cos(a) ** 2;
      const edge = 0.012 * Math.sqrt(Math.max(0, 1 - v ** 6));
      o.set(Math.sin(a) * r, 0.03 + curl + (under ? -edge : edge), Math.cos(a) * r * 1.04);
    }, 32 * S, 5, b.base, silk, { matrix: at });
  };
  brim(false);
  brim(true);
  m.lathe(rounded([[0.262, 0.02], [0.255, 0.1], [0.25, 0.3], [0.262, 0.5], [0.29, 0.62], [0.292, 0.645], [0.27, 0.657], [0.23, 0.64], [0, 0.634]], 0.016, 2), 30 * S, b.base, silk, at);
  m.lathe([[0.27, 0.05], [0.266, 0.052], [0.262, 0.17], [0.256, 0.172]].map(([r, h]) => [r, h] as const), 30 * S, b.base, cloth(0xd01f35), at);
  m.lathe([[0.27, 0.168], [0.2665, 0.17], [0.264, 0.186], [0.258, 0.188]].map(([r, h]) => [r + 0.002, h] as const), 30 * S, b.base, gold, at);
  // Tucked into the band, front and back, in case anybody asks.
  for (const s of [1, -1]) {
    const z = 0.292;
    m.decal(DECAL.mayor, 0.36, 0.0926, 0xf8f3e4, b.base, place(0, 0.115, s * z, 0, s > 0 ? 0 : Math.PI, 0));
    m.stock(new THREE.BoxGeometry(0.38, 0.112, 0.012), b.base, gold, place(0, 0.115, s * (z - 0.008), 0, 0, 0));
  }
}

function buildCone(m: HeroMesh, b: HatBones, S: number): void {
  const orange: Look = { color: 0xff5410, gloss: 0.42 };
  const white: Look = { color: 0xfbfbf7, gloss: 0.55 };
  const bend = byHeight(b.base, b.tip, 0.2, 0.62);
  m.stock(new THREE.BoxGeometry(0.62, 0.05, 0.62, 1, 1, 1), b.base, orange, placed(0, 0.012, 0));
  m.stock(new THREE.BoxGeometry(0.55, 0.03, 0.55), b.base, orange, placed(0, 0.05, 0));
  const r = (y: number): number => 0.225 - 0.225 * y * 1.06;
  const band = (y0: number, y1: number, look: Look, out = 0): void => void m.lathe([[r(y0) + out, y0], [r((y0 + y1) / 2) + out, (y0 + y1) / 2], [r(y1) + out, y1]], 22 * S, bend, look);
  band(0.05, 0.22, orange);
  band(0.22, 0.38, white, 0.0015);
  band(0.38, 0.5, orange);
  band(0.5, 0.6, white, 0.0015);
  band(0.6, 0.76, orange);
  m.lathe([[r(0.76), 0.76], [0.03, 0.775], [0, 0.778]], 14 * S, bend, orange);
}

/** Emergency pizza: laid over the roof while it was still warm. */
function buildPizzaHat(m: HeroMesh, b: HatBones, S: number): void {
  const R = 0.56;
  const h = (r: number, a: number): number => {
    const k = Math.max(0, r - 0.28);
    return 0.062 - 1.25 * k * k * (1 + 0.55 * Math.sin(a * 3 + 0.7)) - 0.01 * Math.sin(a * 5) * (r / R);
  };
  const rand = mulberry32(5);
  const cut = 0.42;
  const top = (from: number, to: number, bone: number, lift: number, turns: number): void => {
    const A = (u: number): number => from + (to - from) * u;
    m.sheet((u, v, o) => {
      const r = Math.max(0.001, v * (R - 0.02));
      const a = A(u);
      o.set(Math.sin(a) * r, h(r, a) + 0.026 + lift, Math.cos(a) * r);
    }, turns, 7, bone, (x, _y, z, _nx, _ny, _nz, out) => {
      const r = Math.hypot(x, z);
      out.kind = KIND.soft;
      out.gloss = 0.5;
      const melt = Math.sin(x * 31 + 1) * Math.sin(z * 27) + 0.6 * Math.sin(x * 13 - z * 17);
      out.color = mixHex(0xffcf55, 0xf5a22e, 0.5 + 0.5 * melt);
      out.color = mixHex(out.color, 0xc5371f, smoothstep(R - 0.1, R - 0.05, r + 0.012 * melt));
    });
    // The crust: a fat uneven roll all round.
    const pts: THREE.Vector3[] = [];
    const n = turns;
    for (let i = 0; i <= n; i++) {
      const a = A(i / n);
      pts.push(v3(Math.sin(a) * R, h(R, a) + 0.018 + lift, Math.cos(a) * R));
    }
    m.tube(pts, pts.map((_, i) => 0.045 + 0.007 * Math.sin(i * 2.3)), 8 * S, bone, (x, y, z, _nx, ny, _nz, out) => {
      out.kind = KIND.soft;
      out.gloss = 0.25;
      out.color = mixHex(0xe8a552, 0xa65a1c, 0.5 + 0.5 * Math.sin(x * 23) * Math.sin(z * 19 + y * 9) + 0.5 * Math.max(0, ny - 0.6));
    });
    // Underneath.
    m.sheet((u, v, o) => {
      const r = Math.max(0.001, v * (R + 0.01));
      const a = A(1 - u);
      o.set(Math.sin(a) * r, h(r, a) - 0.004 + lift, Math.cos(a) * r);
    }, Math.ceil(turns / 2), 3, bone, { kind: KIND.soft, color: 0xd39a55, gloss: 0.1 });
  };
  const dot = (a: number, r: number, bone: number, lift: number, what: number): void => {
    const y = h(r, a) + 0.03 + lift;
    const slope = (h(r + 0.01, a) - h(r - 0.01, a)) / 0.02;
    const p = placed(Math.sin(a) * r, y, Math.cos(a) * r, 0, a, 0).multiply(placed(0, 0, 0, -Math.atan(slope), 0, 0));
    if (what === 0) m.lathe(rounded([[0.066, 0], [0.069, 0.01], [0.06, 0.016], [0, 0.011]], 0.004, 1), 12 * S, bone, { kind: KIND.soft, color: 0xb92f20, gloss: 0.62 }, p);
    else if (what === 1) m.stock(new THREE.TorusGeometry(0.022, 0.012, 5, 9).rotateX(Math.PI / 2), bone, plain(0x1c1a22, 0.7), p.multiply(placed(0, 0.006, 0)));
    else m.stock(new THREE.SphereGeometry(0.045, 7, 4), bone, { kind: KIND.soft, color: 0x3f9a34, gloss: 0.4 }, p.multiply(placed(0, 0.006, 0, 0.2, rand() * 6, 0, 0.55, 0.16, 1)));
  };
  // One slice is already on its way out, at the back.
  const a0 = Math.PI - cut;
  const a1 = Math.PI + cut;
  top(a1 - Math.PI * 2, a0, b.base, 0, 36 * S);
  top(a0 + 0.035, a1 - 0.035, b.tip, 0.035, 9 * S);
  for (const [a, r] of [[0.1, 0.36], [0.85, 0.42], [1.55, 0.3], [2.3, 0.4], [-0.7, 0.38], [-1.5, 0.42], [-2.35, 0.38], [0.5, 0.17], [-1.1, 0.14]]) dot(a, r, b.base, 0, 0);
  dot(Math.PI, 0.36, b.tip, 0.035, 0);
  dot(Math.PI - 0.14, 0.22, b.tip, 0.035, 1);
  for (let i = 0; i < 7; i++) dot(-2.5 + i * 0.8 + 0.3 * rand(), 0.2 + 0.25 * rand(), b.base, 0, i % 3 === 0 ? 2 : 1);
}

function buildCrown(m: HeroMesh, b: HatBones, S: number): void {
  const tilt = placed(-0.03, 0.0, 0, 0, 0, 0.1);
  m.stock(new THREE.SphereGeometry(0.275, 18 * S, 8 * S, 0, Math.PI * 2, 0, Math.PI / 2), b.base, cloth(0x9c1430), placed(0, 0.1, 0, 0, 0, 0, 1, 0.95, 1).premultiply(tilt));
  const spikes = 8;
  const wall = (out: boolean): void => {
    m.sheet((u, v, o) => {
      const a = (out ? u : -u) * Math.PI * 2;
      const f = Math.abs(((a / (Math.PI * 2)) * spikes + 100.5) % 1 - 0.5) * 2;
      const high = 0.17 + 0.2 * (1 - f) ** 1.25;
      const y = high * v;
      const r = 0.3 + 0.075 * y / 0.37 + (out ? 0.012 : 0);
      o.set(Math.sin(a) * r, y, Math.cos(a) * r);
    }, spikes * 6, 4, b.base, gold, { matrix: tilt });
  };
  wall(true);
  wall(false);
  const jewel = [0xe0203a, 0x2a7de8, 0x23b36a];
  for (let i = 0; i < spikes; i++) {
    const a = ((i + 0.5) / spikes) * Math.PI * 2;
    m.stock(new THREE.SphereGeometry(0.031, 9 * S, 7 * S), b.base, gold, placed(Math.sin(a) * 0.387, 0.385, Math.cos(a) * 0.387).premultiply(tilt));
    const c = (i / spikes) * Math.PI * 2;
    m.stock(new THREE.OctahedronGeometry(0.043, 1), b.base, { color: jewel[i % 3], gloss: 0.96, metal: 0.35 }, placed(Math.sin(c) * 0.326, 0.095, Math.cos(c) * 0.326, 0, c, 0, 0.9, 1.1, 0.5).premultiply(tilt));
  }
  for (const [r, h] of [[0.314, 0.02], [0.333, 0.16]]) m.stock(new THREE.TorusGeometry(r, 0.014, 6, 32 * S).rotateX(Math.PI / 2), b.base, plain(0xffe2a0, 0.9, 1), placed(0, h, 0).premultiply(tilt));
}

function buildPropeller(m: HeroMesh, b: HatBones, S: number): void {
  const panels = [0xe8273a, 0xffc81e, 0x1f7be0, 0xe8273a, 0xffc81e, 0x1f7be0];
  const dome: [number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    dome.push([0.37 * Math.cos(a), 0.05 + 0.27 * Math.sin(a)]);
  }
  panels.forEach((c, k) => m.lathe(dome, 5 * S, b.base, cloth(c), undefined, (k * Math.PI) / 3, ((k + 1) * Math.PI) / 3));
  m.lathe(rounded([[0.36, 0], [0.388, 0.005], [0.39, 0.055], [0.366, 0.065]], 0.01, 1), 28 * S, b.base, cloth(0xfaf5e8));
  // A peak, so it is a hat as well as an aircraft.
  m.sheet((u, v, o) => {
    const a = (u - 0.5) * 2.1;
    const r = 0.37 + 0.2 * v * Math.cos(a * 0.75);
    o.set(Math.sin(a) * r, 0.045 - 0.05 * v * v, Math.cos(a) * r);
  }, 12 * S, 3, b.base, cloth(0x1f7be0), { both: true });
  m.stock(new THREE.CylinderGeometry(0.016, 0.02, 0.14, 8 * S), b.base, steel, placed(0, 0.375, 0));
  m.stock(new THREE.SphereGeometry(0.036, 10 * S, 7 * S), b.spin, plain(0xe8273a, 0.8), placed(0, 0.455, 0));
  for (const s of [-1, 1]) {
    m.sheet((u, v, o) => {
      const x = 0.03 + 0.42 * v;
      const w = 0.075 * Math.sin(Math.PI * Math.min(1, 0.16 + v * 0.8)) ** 0.7;
      const t = 0.55 - 0.3 * v;
      const c = (u - 0.5) * 2 * w;
      o.set(s * x, 0.455 + c * Math.sin(t), s * c * Math.cos(t));
    }, 4, 7 * S, b.spin, plain(s > 0 ? 0xffc81e : 0x35c26a, 0.7), { both: true });
  }
}

function buildChef(m: HeroMesh, b: HatBones, S: number): void {
  const white = cloth(0xfffdf7);
  m.lathe(rounded([[0.27, 0], [0.292, 0.004], [0.284, 0.2], [0.262, 0.22]], 0.014, 2), 26 * S, b.base, white);
  // Pleats, going up into a cloud.
  const puff: Clay = (x, y, z) => {
    const a = Math.atan2(x, z);
    const r = Math.hypot(x, z);
    let d = egg(x, y - 0.42, z, 0.375, 0.215, 0.375);
    for (let k = 0; k < 7; k++) {
      const q = (k / 7) * Math.PI * 2 + 0.3;
      d = smin(d, ball(x - Math.sin(q) * 0.28, y - 0.46 - 0.03 * Math.sin(k * 2.4), z - Math.cos(q) * 0.28, 0.155), 0.045);
    }
    d = smin(d, egg(x - 0.05, y - 0.6, z + 0.04, 0.2, 0.09, 0.2), 0.08);
    d = smin(d, Math.max(r - 0.272, Math.abs(y - 0.24) - 0.06), 0.05);
    return d + 0.006 * Math.sin(a * 14) * smoothstep(0.42, 0.25, y);
  };
  m.clay(puff, { min: [-0.5, 0.17, -0.5], max: [0.5, 0.74, 0.5], cell: grain(0.056, 0.0354, S), aoReach: 0.12 }, byHeight(b.base, b.tip, 0.2, 0.4), white);
}

function buildCowboy(m: HeroMesh, b: HatBones, S: number): void {
  const felt = cloth(0xa0652f);
  const crown: Clay = (x, y, z) => {
    const k = 1 - 0.3 * smoothstep(0, 0.36, y);
    let d = egg(x / (0.92 * k), Math.max(0, y - 0.1), z / (1.12 * k), 0.29, 0.3, 0.29);
    // Pinched along the top and at the front.
    d = smax(d, -capsule(x, y, z, 0, 0.47, -0.4, 0, 0.42, 0.3, 0.07, 0.09), 0.08);
    d = smax(d, -egg(Math.abs(x) - 0.235, y - 0.33, z - 0.23, 0.1, 0.12, 0.13), 0.06);
    return smax(d, -y, 0.01) * 0.9;
  };
  m.clay(crown, { min: [-0.34, -0.01, -0.42], max: [0.34, 0.46, 0.42], cell: 0.044 / Math.sqrt(S), mirror: true, aoReach: 0.12 }, b.base, felt);
  const brim = (under: boolean): void => {
    m.sheet((u, v, o) => {
      const a = (under ? -u : u) * Math.PI * 2;
      const s = Math.sin(a);
      const c = Math.cos(a);
      const r = 0.25 + 0.33 * v;
      const e = 0.013 * Math.sqrt(Math.max(0, 1 - v ** 8));
      o.set(s * r * (0.96 - 0.14 * v * s * s), 0.025 + 0.27 * v ** 1.7 * Math.abs(s) ** 2.6 - 0.075 * v * v * c * c + (under ? -e : e), c * r * 1.18);
    }, 36 * S, 6, b.base, felt);
  };
  brim(false);
  brim(true);
  m.sheet((u, v, o) => {
    const a = u * Math.PI * 2;
    o.set(Math.sin(a) * 0.275 * 0.97, 0.03 + 0.055 * v, Math.cos(a) * 0.334 * 0.985);
  }, 28 * S, 1, b.base, plain(0x3a2112, 0.5));
  // A sheriff's star, front and back: it is the back that gets seen.
  for (const s of [1, -1]) {
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = i % 2 ? 0.045 : 0.1;
      if (i === 0) star.moveTo(0, r);
      else star.lineTo(Math.sin(a) * r, Math.cos(a) * r);
    }
    m.stock(new THREE.ExtrudeGeometry(star, { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 }), b.base, gold, placed(0, 0.17, s * 0.335, s > 0 ? -0.12 : 0.12, s > 0 ? 0 : Math.PI, 0));
  }
}

function buildBeret(m: HeroMesh, b: HatBones, S: number): void {
  const felt = cloth(0xc81f38);
  const f: Clay = (x, y, z) => {
    // Slumped to one side, as if it had just thought of something.
    const t = -0.24;
    const px = (x + 0.09) * Math.cos(t) - (y - 0.14) * Math.sin(t);
    const py = (x + 0.09) * Math.sin(t) + (y - 0.14) * Math.cos(t);
    let d = egg(px, py, z + 0.02, 0.47, 0.125, 0.44);
    d += 0.01 * Math.sin(px * 13 + 1) * Math.sin(z * 11);
    d = smin(d, Math.max(Math.hypot(x, z * 0.96) - 0.3, Math.abs(y - 0.03) - 0.045), 0.05);
    return d;
  };
  m.clay(f, { min: [-0.68, -0.12, -0.56], max: [0.48, 0.4, 0.54], cell: 0.05 / Math.sqrt(S), aoReach: 0.12 }, b.base, felt);
  m.tube([v3(-0.12, 0.25, -0.02), v3(-0.125, 0.31, -0.02), v3(-0.15, 0.345, -0.03)], [0.02, 0.015, 0.012], 6, b.tip, felt);
}

function buildViking(m: HeroMesh, b: HatBones, S: number): void {
  const R = 0.375;
  const H = 0.4;
  const dome: [number, number][] = [[R + 0.02, 0.0]];
  for (let i = 0; i <= 7; i++) {
    const a = (i / 7) * (Math.PI / 2);
    dome.push([R * Math.cos(a), 0.05 + H * Math.sin(a)]);
  }
  m.lathe(dome, 24 * S, b.base, steel);
  m.lathe(rounded([[R + 0.012, 0.0], [R + 0.036, 0.004], [R + 0.034, 0.075], [R + 0.004, 0.082]], 0.01, 1), 28 * S, b.base, gold);
  // Bands over the top, and rivets.
  for (const t of [0, Math.PI / 2]) {
    m.sheet((u, v, o) => {
      const a = (v - 0.5) * Math.PI;
      const w = (u - 0.5) * 0.085;
      o.set(Math.sin(a) * (R + 0.012), 0.055 + (H + 0.012) * Math.cos(a), w).applyAxisAngle(v3(0, 1, 0), t);
    }, 1, 18 * S, b.base, gold);
  }
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    m.stock(new THREE.SphereGeometry(0.017, 6, 4), b.base, plain(0xffe2a0, 0.9, 1), placed(Math.sin(a) * (R + 0.035), 0.04, Math.cos(a) * (R + 0.035)));
  }
  for (const s of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    const rad: number[] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      pts.push(v3(s * (0.34 + 0.3 * Math.sin(u * 1.75)), 0.17 + 0.42 * u * u + 0.05 * u, 0.02 - 0.05 * u));
      rad.push(0.088 * (1 - u) ** 0.8 + 0.006);
    }
    m.tube(pts, rad, 10 * S, b.base, (_x, y, _z, _nx, _ny, _nz, out) => {
      out.color = mixHex(0xf6ead0, 0x5a4230, smoothstep(0.42, 0.62, y));
      out.gloss = 0.55;
    });
    m.lathe(rounded([[0.09, -0.02], [0.108, 0], [0.1, 0.035], [0.085, 0.045]], 0.01, 1), 14 * S, b.base, gold, placed(s * 0.345, 0.17, 0.02, 0, 0, -s * Math.PI / 2 + s * 0.12));
    // Plaits, from the gift shop.
    const hair = cloth(0xffcf4a, 1);
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      m.stock(new THREE.SphereGeometry(0.058 - 0.005 * i, 8 * S, 6 * S), byHeight(b.base, b.tip, 0.05, -0.1), hair, placed(s * (0.25 + 0.035 * u), -0.0 - 0.085 * i, -0.36 - 0.075 * Math.sin(u * 2.2), 0, 0, i % 2 ? 0.3 : -0.3, 1, 0.85, 0.9));
    }
    m.stock(new THREE.TorusGeometry(0.034, 0.013, 5, 10).rotateX(Math.PI / 2), b.tip, cloth(0xd01f35), placed(s * 0.29, -0.468, -0.405));
    m.stock(new THREE.SphereGeometry(0.04, 7, 5), b.tip, hair, placed(s * 0.292, -0.515, -0.4, 0, 0, 0, 0.8, 1.3, 0.8));
  }
}

function buildParty(m: HeroMesh, b: HatBones, S: number): void {
  const bend = byHeight(b.base, b.tip, 0.15, 0.75);
  const colors = [0x25b7d3, 0xff4fa0, 0xffd13a, 0x7a4fe0, 0xff7a2a, 0x37c46b, 0xff4fa0];
  const H = 0.78;
  const n = colors.length;
  for (let i = 0; i < n; i++) {
    const y0 = (i / n) * H;
    const y1 = ((i + 1) / n) * H;
    m.lathe([[0.25 * (1 - y0 / H) + 0.004, y0], [0.25 * (1 - y1 / H) + 0.004, y1]], 20 * S, bend, plain(colors[i], 0.55));
  }
  // Paper fringe round the foot, and a pompom.
  m.sheet((u, v, o) => {
    const a = u * Math.PI * 2;
    const k = u * 44 * 1;
    const f = Math.abs((k % 1) - 0.5) * 2;
    const r = 0.25 + 0.07 * v;
    o.set(Math.sin(a) * r, 0.012 + 0.03 * v * f - 0.025 * v, Math.cos(a) * r);
  }, 44, 1, b.base, cloth(0xfff6e0), { both: true });
  const rand = mulberry32(9);
  for (let i = 0; i < 26; i++) {
    const d = v3(rand() - 0.5, rand() - 0.35, rand() - 0.5).normalize();
    m.stock(new THREE.ConeGeometry(0.017, 0.09, 4), b.tip, cloth([0xff4fa0, 0xffd13a, 0x25b7d3][i % 3]), new THREE.Matrix4().compose(v3(0, H + 0.03, 0).addScaledVector(d, 0.05), new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d), v3(1, 1, 1)));
  }
  m.stock(new THREE.SphereGeometry(0.045, 8, 6), b.tip, cloth(0xffd13a, 2), placed(0, H + 0.03, 0));
}

function buildSiren(m: HeroMesh, b: HatBones, S: number): void {
  m.stock(new THREE.BoxGeometry(0.86, 0.05, 0.2), b.base, plain(0x1a1b20, 0.5), placed(0, 0.045, 0));
  for (const s of [-1, 1]) {
    m.stock(new THREE.CylinderGeometry(0.032, 0.045, 0.04, 8 * S), b.base, plain(0x1a1b20, 0.4), placed(s * 0.3, 0.01, 0));
    const hue = s > 0 ? 0xff1a24 : 0x1f56ff;
    const light: Look = { kind: KIND.light, color: hue, gloss: 0.8, param: s > 0 ? 0 : 128 };
    m.lathe(rounded([[0.125, 0], [0.13, 0.03], [0.118, 0.15], [0.085, 0.2], [0, 0.212]], 0.03, 2), 18 * S, b.base, light, placed(s * 0.27, 0.07, 0));
    m.lathe(rounded([[0.13, -0.005], [0.145, 0], [0.143, 0.025], [0.126, 0.03]], 0.006, 1), 18 * S, b.base, plain(0xf0f2f5, 0.92, 1), placed(s * 0.27, 0.065, 0));
    // The mirror that goes round behind it.
    m.stock(new THREE.BoxGeometry(0.02, 0.09, 0.012), b.base, plain(0xffffff, 0.9, 1), placed(s * 0.27, 0.3, 0));
  }
  // A horn in the middle, for feelings.
  m.lathe(rounded([[0.03, 0], [0.036, 0.08], [0.06, 0.13], [0.105, 0.165], [0.112, 0.172], [0.1, 0.172], [0.05, 0.13], [0, 0.12]], 0.01, 1), 16 * S, b.base, plain(0xf0f2f5, 0.92, 1), placed(0, 0.13, -0.06, Math.PI / 2, 0, 0));
  m.lathe(rounded([[0.03, 0], [0.036, 0.08], [0.06, 0.13], [0.105, 0.165], [0.112, 0.172], [0.1, 0.172], [0.05, 0.13], [0, 0.12]], 0.01, 1), 16 * S, b.base, plain(0xf0f2f5, 0.92, 1), placed(0, 0.13, 0.06, -Math.PI / 2, 0, 0));
}

function buildHalo(m: HeroMesh, b: HatBones, S: number): void {
  const wire = plain(0xb9bec8, 0.7, 1);
  // Held up by a coat hanger, like every halo in every school play.
  m.tube([v3(0, 0, -0.3), v3(0, 0.12, -0.34), v3(0, 0.3, -0.35), v3(0, 0.46, -0.33)], 0.0095, 5, byHeight(b.base, b.tip, 0.1, 0.44), wire);
  m.lathe([[0.05, 0], [0.045, 0.014], [0, 0.018]], 10, b.base, wire, placed(0, -0.012, -0.3));
  m.stock(new THREE.TorusGeometry(0.335, 0.04, 10 * S, 34 * S).rotateX(Math.PI / 2 - 0.1), b.tip, { kind: KIND.light, color: 0xffd764, gloss: 0.42, param: 255 }, placed(0, 0.49, 0));
  // Small wings, on elastic.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const l = 0.34 - i * 0.055;
      m.stock(new THREE.SphereGeometry(1, 8 * S, 6 * S), byHeight(b.base, b.tip, 0.9, 1), cloth(0xfffdf6, 2), placed(s * (0.27 + 0.42 * l), 0.09 + 0.05 * i, -0.16 - 0.05 * i, 0, s * 0.45, s * (0.52 - 0.24 * i), l * 0.52, 0.045, 0.07));
    }
  }
}

function buildUmbrella(m: HeroMesh, b: HatBones, S: number): void {
  // (A short stick: from the chase camera a tall one hangs exactly where the road is going.)
  const R = 0.68;
  const n = 8;
  const top = 0.76;
  const at = (a: number, v: number, o: THREE.Vector3): void => {
    const f = Math.abs(((a / (Math.PI * 2)) * n + 100.5) % 1 - 0.5) * 2;
    // Tight along the ribs, scooped out between them.
    const r = R * Math.sin(v * 1.36) / Math.sin(1.36) * (1 - 0.075 * (1 - f) * v * v);
    o.set(Math.sin(a) * r, top - 0.36 * (1 - Math.cos(v * 1.36)) / (1 - Math.cos(1.36)) + 0.03 * (1 - f) * v * v * v, Math.cos(a) * r);
  };
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2;
    const a1 = ((k + 1) / n) * Math.PI * 2;
    m.sheet((u, v, o) => at(a0 + (a1 - a0) * u, 0.001 + 0.999 * v, o), 4 * S, 6 * S, b.tip, { kind: KIND.cloth, color: k % 2 ? 0xfbf6ea : 0x1f9ed8, gloss: 0.2 }, { both: true });
    const p = v3(0, 0, 0);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      at(a0, 0.12 + 0.88 * (i / 4), p);
      pts.push(p.clone().setY(p.y - 0.012));
    }
    m.tube(pts, 0.006, 4, b.tip, steel, { caps: false });
    at(a0, 1, p);
    m.stock(new THREE.SphereGeometry(0.014, 6, 5), b.tip, steel, placed(p.x, p.y, p.z));
  }
  m.stock(new THREE.CylinderGeometry(0.013, 0.013, top, 7), byHeight(b.base, b.tip, 0, 0.55), steel, placed(0, top / 2 + 0.01, 0));
  m.stock(new THREE.ConeGeometry(0.02, 0.09, 8), b.tip, steel, placed(0, top + 0.04, 0));
  // Strapped to a sandbag, because it says rain.
  m.stock(new THREE.SphereGeometry(0.16, 12 * S, 8 * S), b.base, cloth(0xc9a56a, 5), placed(0, 0.05, 0, 0, 0, 0, 1.25, 0.5, 1));
}

function buildPlant(m: HeroMesh, b: HatBones, S: number): void {
  const clay = plain(0xc4623a, 0.2);
  m.lathe(rounded([[0.19, -0.01], [0.2, 0], [0.252, 0.24], [0.285, 0.245], [0.29, 0.32], [0.262, 0.33], [0.25, 0.29], [0, 0.29]], 0.012, 1), 22 * S, b.base, (_x, y, _z, _nx, _ny, _nz, out) => {
    Object.assign(out, clay);
    if (y > 0.28 && y < 0.3) out.color = 0x3a2418;
  });
  for (const s of [1, -1]) {
    m.decal(DECAL.fernanda, 0.26, 0.076, 0xfbf4e2, b.base, placed(0, 0.125, s * 0.262, s * -0.21, s > 0 ? 0 : Math.PI, 0));
  }
  const rand = mulberry32(31);
  const n = 17;
  for (let k = 0; k < n; k++) {
    const a = k * 2.399 + 0.3 * rand();
    const inner = k / n;
    const l = 0.46 + 0.2 * rand() + 0.12 * inner;
    const up = 0.35 + 0.75 * inner;
    const green = mixHex(0x2f8a3c, 0x9ad04c, rand() * 0.6 + 0.35 * inner);
    const mid = (t: number, o: THREE.Vector3): THREE.Vector3 => o.set(0, 0.29 + l * (up * t * 1.5 - (0.75 + 0.6 * up) * t * t), 0.03 + l * t * (1.05 - 0.35 * inner));
    const turn = placed(0, 0, 0, 0, a, 0);
    const weigh = byHeight(b.base, b.tip, 0.25, 0.72);
    const p: number[] = [];
    const nn: number[] = [];
    const idx: number[] = [];
    const o = v3(0, 0, 0);
    const o2 = v3(0, 0, 0);
    const leaves = 8;
    for (let i = 0; i < leaves; i++) {
      const t0 = 0.12 + (0.86 * i) / leaves;
      const t1 = t0 + (0.86 / leaves) * 0.9;
      const w = 0.135 * Math.sin(Math.PI * Math.min(0.97, 0.2 + 0.72 * t0)) ** 0.9;
      mid(t0, o);
      mid(t1, o2);
      for (const s of [-1, 1]) {
        const base = p.length / 3;
        // A leaflet: root, root further on, tip out and forward, hanging a little.
        p.push(0, o.y, o.z, 0, o2.y, o2.z, s * w, (o.y + o2.y) / 2 + 0.012 - 0.3 * w, o2.z + 0.35 * w);
        for (let q = 0; q < 3; q++) nn.push(-s * 0.25, 0.94, -0.2);
        if (s > 0) idx.push(base, base + 2, base + 1);
        else idx.push(base, base + 1, base + 2);
        p.push(0, o.y, o.z, 0, o2.y, o2.z, s * w, (o.y + o2.y) / 2 + 0.012 - 0.3 * w, o2.z + 0.35 * w);
        for (let q = 0; q < 3; q++) nn.push(s * 0.25, -0.94, 0.2);
        if (s > 0) idx.push(base + 3, base + 4, base + 5);
        else idx.push(base + 3, base + 5, base + 4);
      }
    }
    m.add(p, nn, idx, null, weigh, { kind: KIND.soft, color: green, gloss: 0.25 }, turn);
    const stem: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) stem.push(mid(i / 4, v3(0, 0, 0)));
    m.tube(stem, [0.01, 0.009, 0.007, 0.005, 0.002], 4, weigh, plain(mixHex(green, 0x2c5c22, 0.5), 0.3), { matrix: turn, caps: false });
  }
}

function buildWig(m: HeroMesh, b: HatBones, S: number): void {
  const strand: LookAt = (x, y, z, _nx, _ny, _nz, out) => {
    out.kind = KIND.cloth;
    out.param = 0;
    out.gloss = 0.34;
    const a = Math.atan2(x, z);
    const s = Math.sin(a * 13 + y * 9) * 0.5 + 0.5;
    out.color = mixHex(0xffd873, 0xe39a2c, s * 0.75);
  };
  const f: Clay = (x, y, z) => {
    const ax = Math.abs(x);
    // Hugging the roof, then up and up, waved, with a roll all round the bottom.
    let d = egg(x, y - 0.12, z, 0.53, 0.2, 0.52);
    d = smin(d, egg(x, y - 0.44, z + 0.03, 0.4, 0.33, 0.38), 0.12);
    d = smin(d, egg(x, y - 0.73, z + 0.06, 0.29, 0.22, 0.27), 0.08);
    d = smin(d, capsule(ax, y, z, 0.5, 0.05, 0.28, 0.5, 0.05, -0.34, 0.105, 0.105), 0.03);
    d = smin(d, capsule(x, y, z, -0.36, 0.02, -0.5, 0.36, 0.02, -0.5, 0.12, 0.12), 0.03);
    // The quiff.
    d = smin(d, capsule(x, y, z, -0.22, 0.27, 0.42, 0.24, 0.33, 0.4, 0.14, 0.1), 0.04);
    return d + 0.011 * Math.sin(Math.atan2(x, z) * 13 + y * 9) * smoothstep(0, 0.2, y);
  };
  m.clay(f, { min: [-0.66, -0.13, -0.68], max: [0.66, 1.0, 0.62], cell: grain(0.077, 0.0467, S), aoReach: 0.25 }, byHeight(b.base, b.tip, 0.3, 0.8), strand);
  // Ribbon, bow at the back.
  const pink = cloth(0xff4f9a);
  m.sheet((u, v, o) => {
    const a = u * Math.PI * 2;
    o.set(Math.sin(a) * 0.4, 0.53 + 0.07 * v, -0.04 + Math.cos(a) * 0.38);
  }, 24 * S, 1, b.tip, pink);
  for (const s of [-1, 1]) {
    m.stock(new THREE.SphereGeometry(0.11, 9 * S, 7 * S), b.tip, pink, placed(s * 0.11, 0.58, -0.46, 0, 0, s * 0.3, 1.2, 0.75, 0.42));
    m.sheet((u, v, o) => o.set(s * (0.03 + 0.1 * v + (u - 0.5) * (0.05 + 0.07 * v)), 0.55 - 0.3 * v, -0.47 - 0.03 * Math.sin(v * 3)), 1, 4, b.tip, pink, { both: true });
  }
  m.stock(new THREE.SphereGeometry(0.045, 8, 6), b.tip, pink, placed(0, 0.575, -0.48));
}

function buildTinfoil(m: HeroMesh, b: HatBones, S: number): void {
  const rand = mulberry32(12);
  // Creased: every facet on its own, none of them quite in line.
  const g = new THREE.CylinderGeometry(0.035, 0.4, 0.5, 13 * S, 6 * S, true);
  const p = g.getAttribute('position');
  const jig = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let j = jig.get(key);
    if (!j) {
      const k = y > 0.24 ? 0.01 : 0.055;
      j = [(rand() - 0.5) * k, (rand() - 0.5) * k * 0.9, (rand() - 0.5) * k];
      jig.set(key, j);
    }
    const h = (y + 0.25) / 0.5;
    const bulge = 1 + 0.42 * Math.sin(Math.PI * Math.min(1, h * 1.02)) * (1 - 0.4 * h);
    p.setXYZ(i, x * bulge + j[0], h * 0.52 + j[1], z * bulge + j[2]);
  }
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  // (Not all metal: it is crumpled too finely to mirror anything but its own whiteness.)
  const foil = plain(0xf4f3f0, 0.68, 0.7);
  m.stock(flat, b.base, foil);
  // A brim pinched out of the same sheet, and an aerial for good measure.
  const rim = new THREE.TorusGeometry(0.405, 0.035, 5, 22 * S).rotateX(Math.PI / 2);
  const q = rim.getAttribute('position');
  for (let i = 0; i < q.count; i++) q.setXYZ(i, q.getX(i) * (1 + 0.05 * Math.sin(i * 7.1)), q.getY(i) * 0.6 + 0.02, q.getZ(i) * (1 + 0.05 * Math.sin(i * 4.3)));
  const rf = rim.toNonIndexed();
  rf.computeVertexNormals();
  m.stock(rf, b.base, foil);
  const wire = plain(0x3a3d46, 0.6, 1);
  m.tube([v3(0, 0.5, 0), v3(0.01, 0.62, 0), v3(-0.02, 0.76, 0.01)], 0.007, 5, b.tip, wire);
  m.stock(new THREE.SphereGeometry(0.026, 8, 6), b.tip, plain(0xe8273a, 0.8), placed(-0.02, 0.775, 0.01));
  for (const r of [0.06, 0.1]) m.stock(new THREE.TorusGeometry(r, 0.0055, 4, 14, Math.PI), b.tip, wire, placed(0.0, 0.62, 0, 0, 0.4, 0));
}

// ---------------------------------------------------------------------------------------------

export const HATS: Readonly<Record<Exclude<HatId, 'none'>, HatForm>> = {
  mayor: { build: buildTopHat, rock: [3.2, 0.22, 0.012, 0.32], tip: [4, 0.3, 0, 0], tipAt: [0, 0.6, 0], hop: 0.13 },
  cone: { build: buildCone, rock: [4.5, 0.2, 0.006, 0.12], tip: [3.6, 0.14, 0.022, 0.6], tipAt: [0, 0.2, 0], hop: 0.08 },
  cat: { build: (m, b, S) => buildCat(m, b, S), rock: [3.4, 0.5, 0.005, 0.1], tip: [2.6, 0.45, 0.014, 0.4], tipAt: [0, 0.34, 0.12], spinAt: [0.02, 0.1, -0.32], spin: 'swish', breath: 0.012 },
  pizza: { build: buildPizzaHat, rock: [4.2, 0.3, 0.005, 0.1], tip: [3, 0.16, 0.03, 0.6], tipAt: [0, 0.06, -0.12], hop: 0.09 },
  crown: { build: buildCrown, rock: [3.4, 0.2, 0.011, 0.26], tip: [4, 0.3, 0, 0], tipAt: [0, 0.3, 0], hop: 0.12 },
  propeller: { build: buildPropeller, rock: [4, 0.25, 0.007, 0.16], tip: [4, 0.3, 0, 0], tipAt: [0, 0.3, 0], spinAt: [0, 0, 0], spin: 'wind', hop: 0.05 },
  chef: { build: buildChef, rock: [3.2, 0.24, 0.008, 0.2], tip: [2.2, 0.16, 0.024, 0.55], tipAt: [0, 0.2, 0], hop: 0.05, rise: 1 },
  cowboy: { build: buildCowboy, rock: [3, 0.2, 0.011, 0.26], tip: [4, 0.3, 0, 0], tipAt: [0, 0.3, 0], hop: 0.14 },
  beret: { build: buildBeret, rock: [3.6, 0.28, 0.009, 0.2], tip: [5, 0.12, 0.03, 0.6], tipAt: [-0.12, 0.25, -0.02], hop: 0.05 },
  viking: { build: buildViking, rock: [3.6, 0.24, 0.007, 0.18], tip: [2.1, 0.14, 0.03, 0.8], tipAt: [0, 0.02, -0.36], hop: 0.09 },
  party: { build: buildParty, rock: [4, 0.2, 0.01, 0.24], tip: [4.4, 0.12, 0.02, 0.5], tipAt: [0, 0.15, 0], hop: 0.12 },
  nest: { build: buildNest, rock: [3.6, 0.28, 0.006, 0.14], tip: [3, 0.25, 0.012, 0.3], tipAt: [0, 0.1, -0.06], spinAt: [0, 0.08, 0.1], spin: 'peep', hop: 0.05 },
  siren: { build: buildSiren, rock: [6, 0.3, 0, 0], tip: [4, 0.3, 0, 0], tipAt: [0, 0, 0] },
  halo: { build: buildHalo, rock: [5, 0.25, 0.003, 0.08], tip: [1.9, 0.1, 0.02, 0.5], tipAt: [0, 0.1, -0.34], rise: 0.35 },
  umbrella: { build: buildUmbrella, rock: [3, 0.22, 0.006, 0.14], tip: [1.9, 0.14, 0.02, 0.45], tipAt: [0, 0.1, 0], rise: 0.25 },
  plant: { build: buildPlant, rock: [3.4, 0.24, 0.006, 0.14], tip: [2, 0.12, 0.028, 0.6], tipAt: [0, 0.3, 0], hop: 0.05, rise: 0.3 },
  wig: { build: buildWig, rock: [3.6, 0.3, 0.006, 0.14], tip: [2, 0.12, 0.022, 0.5], tipAt: [0, 0.25, 0], hop: 0.07, rise: 0.45 },
  tinfoil: { build: buildTinfoil, rock: [3.8, 0.24, 0.009, 0.2], tip: [6, 0.08, 0.02, 0.5], tipAt: [0, 0.5, 0], hop: 0.1 },
  cow: { build: buildCow, rock: [2.4, 0.4, 0.006, 0.12], tip: [1.7, 0.35, 0.02, 0.4], tipAt: [0, 0.56, 0.3], spinAt: [0, 0.5, -0.56], spin: 'swish', breath: 0.012 },
};
