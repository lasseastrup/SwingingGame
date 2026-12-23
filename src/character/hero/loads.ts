/**
 * Things the car carries, in a hand or on the roof, and the box it hides under.
 *
 * A load stands on a chain of bones (`carry0` … `carry7`): the first holds it, each one after bends a
 * little further, so a tower of pizza sways like a tower and a passenger's legs trail. All of them rest
 * in one frame: the grip point at the origin, y up, z ahead. The same geometry, on a skeleton that
 * keeps still, is the thing by itself once it has left the glove (../carried.ts).
 */
import * as THREE from 'three';
import type { CarryId } from '../../contracts/story';
import { mulberry32 } from '../../core/rng';
import { type Clay, ball, capsule, egg, smax, smin, smoothstep } from '../clay';
import { DECAL } from './decals';
import { type HatBones, buildCat, buildTopHat } from './hats';
import { HeroMesh, KIND, type Look, type WeighAt, placed, rounded } from './mesh';
import { BONE, CARRY_LINKS } from './rig';

export interface LoadForm {
  build(m: HeroMesh, count: number, S: number): void;
  /** Heights at which it bends (the chain's joints after the first), for so many of it. */
  joints(count: number): readonly number[];
  /** Where in the hand it is: on the palm, through the fist, between both hands, or hanging from the grip. */
  grip: 'palm' | 'fist' | 'between' | 'hang';
  /** How it stands on the roof, when it is carried there. */
  roof?: THREE.Matrix4;
  /** Its own swinging about: rate (Hz), damping, lean per m/s² (rad), the most of it. */
  sway: readonly [number, number, number, number];
  /** At most so many are drawn. */
  most: number;
  /** It pulls upwards: leans with the wind instead of falling over. */
  floats?: boolean;
  /** Moves by itself: kicks its legs, flaps. */
  life?: 'kick' | 'flap' | 'breathe';
}

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const cloth = (color: number, param = 0): Look => ({ kind: KIND.cloth, color, param, gloss: 0.05 });
const plain = (color: number, gloss = 0.4, metal = 0): Look => ({ color, gloss, metal });
const card = (color = 0xc89a63): Look => cloth(color, 5);

const C0 = BONE.carry0;

/** The link of the chain that a height belongs to, given the joints' heights (either way up). */
function onChain(joints: readonly number[], soft = 0): WeighAt {
  return (_x, y, _z, w) => {
    let k = 0;
    const down = joints.length > 0 && joints[joints.length - 1] < 0;
    while (k < joints.length && (down ? y < joints[k] : y > joints[k])) k++;
    w.a = C0 + k;
    if (soft <= 0) return;
    // Near a joint the two links share a vertex, so cloth and rubber bend instead of cracking.
    const below = k > 0 ? Math.abs(y - joints[k - 1]) : 9;
    const above = k < joints.length ? Math.abs(joints[k] - y) : 9;
    if (below < soft && below <= above) {
      w.b = C0 + k - 1;
      w.t = 0.5 - (0.5 * below) / soft;
    } else if (above < soft) {
      w.b = C0 + k + 1;
      w.t = 0.5 - (0.5 * above) / soft;
    }
  };
}


// ---------------------------------------------------------------------------------------------

const BOX_H = 0.074;

function buildPizzas(m: HeroMesh, count: number, S: number): void {
  const rand = mulberry32(3);
  const joints = pizzaJoints(count);
  for (let i = 0; i < count; i++) {
    // The link it is on: the last joint under its middle.
    const y = (i + 0.5) * BOX_H;
    let k = 0;
    while (k < joints.length && y > joints[k]) k++;
    const bone = C0 + k;
    const at = placed((rand() - 0.5) * 0.03, i * BOX_H, (rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.24, 0);
    const paper = i % 2 ? 0xf3ead6 : 0xfaf4e4;
    const put = (g: THREE.BufferGeometry, look: Look, q: THREE.Matrix4): void => void m.stock(g, bone, look, q.premultiply(at));
    put(new THREE.BoxGeometry(0.5, BOX_H * 0.62, 0.5), card(paper), placed(0, BOX_H * 0.33, 0));
    put(new THREE.BoxGeometry(0.518, BOX_H * 0.34, 0.518), card(0xd3352a), placed(0, BOX_H * 0.8, 0));
    // A tab, and a stamp of a hand on the lid: Olive's.
    put(new THREE.BoxGeometry(0.12, BOX_H * 0.3, 0.01), card(paper), placed(0, BOX_H * 0.62, 0.262));
    if (i === count - 1) {
      m.decal(DECAL.hand, 0.3, 0.3, 0xfaf4e4, bone, at.clone().multiply(placed(0, BOX_H * 0.975, 0, -Math.PI / 2, 0, Math.PI)));
      // Steam would be nice; a receipt has to do.
      m.sheet((u, v, o) => o.set(0.17 + 0.07 * u, BOX_H * 0.98 + 0.03 * Math.sin(v * 3.1), -0.22 + 0.2 * v), 1, 4 * S, bone, plain(0xffffff, 0.2), { both: true, matrix: at });
    } else m.stock(new THREE.BoxGeometry(0.5, 0.002, 0.5), bone, card(0x8a2018), placed(0, BOX_H * 0.985, 0).premultiply(at));
  }
}
const pizzaJoints = (count: number): number[] => {
  // As many bends as there are boxes, shared out when there are more boxes than links.
  const links = Math.min(count, CARRY_LINKS);
  return Array.from({ length: links - 1 }, (_, i) => Math.round(((i + 1) * count) / links) * BOX_H);
};

const chainBones: HatBones = { base: C0, tip: C0 + 1, spin: C0 + 2 };

function buildClamp(m: HeroMesh, _count: number, S: number): void {
  const yellow = plain(0xffc414, 0.55);
  const dark = plain(0x26272d, 0.4);
  // A plate for the hub, two jaws for the tyre, a padlock for the feelings.
  m.lathe(rounded([[0, -0.03], [0.2, -0.03], [0.215, -0.012], [0.205, 0.01], [0.11, 0.05], [0, 0.058]], 0.012, 1), 22 * S, C0, yellow, placed(0, -0.24, 0.02, Math.PI / 2, 0, 0));
  for (let k = 0; k < 3; k++) m.stock(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 10), C0, dark, placed(Math.sin(k * 2.094) * 0.13, -0.24 + Math.cos(k * 2.094) * 0.13, 0.06, Math.PI / 2, 0, 0));
  const jaw = (s: number): void => {
    m.tube([v3(s * 0.12, -0.33, 0.0), v3(s * 0.25, -0.4, 0.0), v3(s * 0.33, -0.42, -0.08), v3(s * 0.33, -0.41, -0.26), v3(s * 0.26, -0.38, -0.3)], [0.036, 0.04, 0.042, 0.04, 0.03], 7 * S, C0, yellow);
    m.stock(new THREE.BoxGeometry(0.05, 0.05, 0.12), C0, dark, placed(s * 0.33, -0.41, -0.17));
  };
  jaw(1);
  jaw(-1);
  // The bar it is held by.
  m.tube([v3(0, -0.08, 0.0), v3(0, 0.02, 0), v3(0, 0.08, 0)], 0.034, 8 * S, C0, yellow);
  m.stock(new THREE.BoxGeometry(0.13, 0.11, 0.06), C0 + 1, plain(0xd01f35, 0.6), placed(0, -0.46, 0.05));
  m.stock(new THREE.TorusGeometry(0.042, 0.012, 6, 12, Math.PI), C0 + 1, plain(0xdfe3e8, 0.9, 1), placed(0, -0.405, 0.05));
  m.stock(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 8), C0 + 1, dark, placed(0, -0.455, 0.082, Math.PI / 2, 0, 0));
}

/** A colleague. Hanging on by both hands, regretting the canteen. */
function buildPerson(m: HeroMesh, _count: number, S: number): void {
  const joints = PERSON;
  const chain = onChain(joints, 0.07);
  const skin = plain(0xe9a878, 0.25);
  const shirt = 0x2fa39a;
  const slacks = 0x33405f;
  const body: Clay = (x, y, z) => {
    const ax = Math.abs(x);
    let d = smin(egg(x, y + 0.52, z, 0.155, 0.17, 0.115), egg(x, y + 0.71, z, 0.14, 0.15, 0.11), 0.06);
    // Sleeves up, legs down.
    d = smin(d, smin(capsule(ax, y, z, 0.13, -0.43, 0, 0.165, -0.24, 0.02, 0.055, 0.05), capsule(ax, y, z, 0.165, -0.24, 0.02, 0.08, -0.07, 0, 0.05, 0.044), 0.02), 0.03);
    d = smin(d, capsule(ax, y, z, 0.075, -0.8, 0, 0.09, -1.05, 0.01, 0.068, 0.058), 0.03);
    return smin(d, capsule(ax, y, z, 0.09, -1.05, 0.01, 0.1, -1.27, -0.01, 0.058, 0.05), 0.015);
  };
  m.clay(body, { min: [-0.26, -1.34, -0.16], max: [0.26, 0.0, 0.16], cell: 0.036 / Math.sqrt(S), mirror: true, aoReach: 0.12 }, chain, (_x, y, _z, _nx, _ny, _nz, out) => {
    Object.assign(out, cloth(y > -0.77 ? shirt : slacks));
    if (Math.abs(y + 0.77) < 0.016) out.color = 0x5a3a22;
  });
  for (const s of [-1, 1]) {
    m.stock(new THREE.SphereGeometry(0.052, 9 * S, 7 * S), C0, skin, placed(s * 0.055, -0.03, 0.012, 0, 0, s * 0.4, 1, 1.15, 0.85));
    m.stock(new THREE.SphereGeometry(0.075, 9 * S, 7 * S), C0 + 3, plain(0x3a2a22, 0.6), placed(s * 0.1, -1.31, 0.03, 0.35, 0, 0, 0.85, 0.62, 1.45));
  }
  // A big round head, eyes like dinner plates, and a tie over one shoulder.
  const N = C0 + 1;
  m.stock(new THREE.SphereGeometry(0.158, 16 * S, 12 * S), N, skin, placed(0, -0.265, 0.045, 0, 0, 0, 1, 1.04, 0.96));
  m.stock(new THREE.SphereGeometry(0.03, 7, 5), N, skin, placed(0, -0.28, 0.205));
  for (const s of [-1, 1]) {
    m.stock(new THREE.SphereGeometry(0.044, 10 * S, 7 * S), N, plain(0xffffff, 0.8), placed(s * 0.058, -0.232, 0.166));
    m.stock(new THREE.SphereGeometry(0.0155, 7, 5), N, plain(0x101014, 0.9), placed(s * 0.055, -0.236, 0.204));
    m.tube([v3(s * 0.025, -0.162, 0.19), v3(s * 0.06, -0.152, 0.183), v3(s * 0.095, -0.172, 0.165)], 0.011, 5, N, cloth(0x4a2c18));
    m.stock(new THREE.SphereGeometry(0.03, 7, 5), N, skin, placed(s * 0.155, -0.27, 0.03, 0, 0, 0, 0.6, 1, 0.9));
  }
  m.stock(new THREE.SphereGeometry(0.036, 10 * S, 7 * S), N, { kind: KIND.soft, color: 0x5a0f16, gloss: 0.4 }, placed(0, -0.345, 0.172, 0, 0, 0, 1, 1.25, 0.6));
  m.stock(new THREE.SphereGeometry(0.166, 14 * S, 7 * S, 0, Math.PI * 2, 0, Math.PI * 0.42), N, cloth(0x4a2c18, 2), placed(0, -0.258, 0.03, -0.35, 0, 0));
  for (let k = -1; k <= 1; k++) m.stock(new THREE.ConeGeometry(0.02, 0.1, 5), N, cloth(0x4a2c18), placed(k * 0.04, -0.08, -0.03, -0.6, 0, -k * 0.5));
  m.sheet((u, v, o) => o.set(0.03 + 0.1 * v + (u - 0.5) * 0.045 * (1 + v), -0.43 + 0.02 * v, 0.12 - 0.3 * v), 2, 4, N, cloth(0xe8402f), { both: true });
}
const PERSON = [-0.16, -0.62, -0.84, -1.08];

function buildIceCream(m: HeroMesh, count: number, S: number): void {
  // A wafer with a crossed pattern, as many scoops as the hero had pockets for, and a flake.
  m.lathe(rounded([[0.012, -0.27], [0.022, -0.27], [0.115, 0.03], [0.128, 0.035], [0.128, 0.062], [0.1, 0.06], [0, 0.05]], 0.006, 1), 16 * S, C0, cloth(0xe2a355, 4));
  const flavours = [0xff9ec4, 0xfff1d6, 0x7a4a2c, 0x9be3c0, 0xffd76a, 0xc99be8];
  let y = 0.105;
  for (let i = 0; i < count; i++) {
    const r = 0.128 - 0.006 * i;
    const f: Clay = (x, yy, z) => {
      const a = Math.atan2(x, z);
      let d = ball(x, yy, z, r);
      // A skirt where it was pressed down.
      d = smin(d, Math.hypot(Math.hypot(x, z) - r * 0.93, (yy + r * 0.42) * 1.2) - 0.022 - 0.008 * Math.sin(a * 5 + i), 0.02);
      return smax(d, -(yy + r * 0.62), 0.01);
    };
    m.clay(f, { min: [-0.17, -0.12, -0.17], max: [0.17, 0.16, 0.17], cell: 0.033 / Math.sqrt(S), aoReach: 0.05 }, C0 + Math.min(CARRY_LINKS - 1, i + 1), { kind: KIND.soft, color: flavours[i % flavours.length], gloss: 0.4 }, placed(0, y, 0));
    y += r * 1.28;
  }
  const top = C0 + Math.min(CARRY_LINKS - 1, count);
  m.stock(new THREE.CylinderGeometry(0.02, 0.018, 0.2, 7), top, cloth(0x5a3018, 5), placed(0.055, y + 0.02, -0.02, 0.1, 0, -0.5));
  m.stock(new THREE.SphereGeometry(0.032, 9, 7), top, { kind: KIND.soft, color: 0xc8102a, gloss: 0.8 }, placed(-0.02, y - 0.012, 0.02));
}
const coneJoints = (n: number): number[] => Array.from({ length: Math.min(n, CARRY_LINKS - 1) }, (_, i) => 0.055 + 0.155 * i);

function buildBalloons(m: HeroMesh, count: number, S: number): void {
  const colors = [0xe8203a, 0xffc21c, 0x1f8fe0, 0x37c46b, 0xff6fb0];
  const joints = BALLOON;
  const at = [[0, 1.34, 0], [0.26, 1.16, 0.08], [-0.25, 1.12, 0.05], [0.05, 1.08, -0.27], [-0.04, 1.02, 0.3]];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = at[i % at.length];
    const skin: Look = { kind: KIND.soft, color: colors[i % colors.length], gloss: 0.9 };
    const lean = placed(x, y, z, z * 0.5, 0, -x * 0.5);
    m.lathe([[0.012, -0.275], [0.03, -0.262], [0.012, -0.246], [0.06, -0.205], [0.15, -0.11], [0.207, 0.02], [0.2, 0.12], [0.14, 0.205], [0.06, 0.24], [0, 0.246]], 16 * S, C0 + 3, skin, lean, 0, 2 * Math.PI, 0);
    const foot = v3(0, -0.27, 0).applyMatrix4(lean);
    m.tube([v3(0, 0, 0), v3(x * 0.1, foot.y * 0.35, z * 0.1), v3(x * 0.5, foot.y * 0.7, z * 0.5), foot], 0.0055, 4, onChain(joints, 0.12), plain(0xf4f1ea, 0.3), { caps: false });
  }
  m.tube([v3(0, 0.02, 0), v3(0.01, -0.1, 0.02), v3(-0.02, -0.22, 0)], 0.0055, 4, C0, plain(0xf4f1ea, 0.3));
}
const BALLOON = [0.28, 0.55, 0.82];

function buildFlag(m: HeroMesh, _count: number, S: number): void {
  m.stock(new THREE.CylinderGeometry(0.017, 0.02, 1.5, 9), C0, plain(0xe6e9ee, 0.8, 1), placed(0, 0.5, 0));
  m.stock(new THREE.SphereGeometry(0.036, 10, 8), C0, plain(0xf4b63c, 0.9, 1), placed(0, 1.27, 0));
  // The cloth hangs back from the pole on links of its own, so that it can wave.
  const w = 0.66;
  const back: WeighAt = (_x, _y, z, o) => {
    const t = (-z / w) * 4;
    const k = Math.min(3, Math.floor(t));
    o.a = C0 + 1 + Math.min(k, 3);
    o.b = C0 + 1 + Math.min(k + 1, 3);
    o.t = smoothstep(0.35, 1, t - k);
  };
  for (const s of [1, -1]) {
    m.sheet((u, v, o) => o.set(s * 0.003, 0.76 + 0.44 * (s > 0 ? v : v), -0.018 - (s > 0 ? 1 - u : u) * w), 9 * S, 3, back, cloth(0xff7a1a));
    m.decal(DECAL.hand, 0.34, 0.34, 0xff7a1a, back, placed(s * 0.0045, 0.98, -0.018 - w * 0.5, 0, (s * Math.PI) / 2, 0), 0xffffff);
  }
}

function buildParcel(m: HeroMesh, _count: number): void {
  m.stock(new THREE.BoxGeometry(0.52, 0.4, 0.42), C0, card(), placed(0, 0, 0));
  const tape = plain(0xe6cf9a, 0.6);
  m.stock(new THREE.BoxGeometry(0.075, 0.404, 0.424), C0, tape, placed(0, 0, 0));
  m.stock(new THREE.BoxGeometry(0.524, 0.004, 0.06), C0, tape, placed(0, 0.2, 0));
  for (const s of [1, -1]) m.decal(DECAL.parcel, 0.4, 0.251, 0xf6eed8, C0, placed(0.02 * s, -0.01, s * 0.2135, 0, s > 0 ? 0 : Math.PI, s * 0.04));
}

function buildSign(m: HeroMesh, _count: number): void {
  m.stock(new THREE.BoxGeometry(0.045, 1.1, 0.03), C0, { kind: KIND.disc, param: 4, color: 0xc08a4c, gloss: 0.2 }, placed(0, 0.3, 0));
  m.stock(new THREE.BoxGeometry(0.72, 0.5, 0.022), C0, card(0xd9b27a), placed(0, 0.86, 0.02));
  for (const s of [1, -1]) m.decal(DECAL.sign, 0.68, 0.459, 0xfff8e8, C0, placed(0, 0.86, 0.02 + s * 0.0125, 0, s > 0 ? 0 : Math.PI, 0));
}

function buildKnitting(m: HeroMesh, _count: number, S: number): void {
  const steel = plain(0xe0a0c8, 0.85, 0.6);
  for (const s of [-1, 1]) {
    m.tube([v3(s * 0.33, -0.12, -0.02), v3(-s * 0.12, 0.16, 0.05)], [0.011, 0.007], 6, C0, steel);
    m.stock(new THREE.SphereGeometry(0.026, 8, 6), C0, plain(0xffffff, 0.8), placed(s * 0.335, -0.123, -0.02));
  }
  // It is a sleeve. It has been a sleeve all along.
  const joints = KNIT;
  const n = 9;
  for (let i = 0; i < n; i++) {
    const y0 = 0.06 - i * 0.075;
    const f = (u: number, v: number, o: THREE.Vector3, k: number): void => {
      const a = k * u * Math.PI * 2;
      o.set(Math.sin(a) * 0.12, y0 - 0.0755 * v, 0.03 + Math.cos(a) * 0.028);
    };
    m.sheet((u, v, o) => f(u, v, o, -1), 14 * S, 1, onChain(joints, 0.05), cloth(i % 2 ? 0xd2433f : 0xf3e3c4, 1));
  }
  m.stock(new THREE.SphereGeometry(0.105, 14 * S, 10 * S), C0 + 3, cloth(0xd2433f, 1), placed(0.02, -0.75, 0.03));
}
const KNIT = [-0.08, -0.3, -0.5];

function buildFlowers(m: HeroMesh, _count: number, S: number): void {
  const wrap = cloth(0xfff4e4, 5);
  m.lathe([[0.03, -0.24], [0.045, -0.1], [0.085, 0.06], [0.19, 0.26], [0.2, 0.27]], 16 * S, C0, wrap, undefined, 0, 2 * Math.PI, -1);
  m.lathe([[0.2, 0.27], [0.19, 0.258], [0.08, 0.06], [0.02, 0.0]], 16 * S, C0, cloth(0xf3dfc6, 5), undefined, 0, 2 * Math.PI, -1);
  const rand = mulberry32(41);
  const petals = [0xff5f8f, 0xffc73a, 0xffffff, 0xa86be0, 0xff7a3a, 0xff5f8f, 0xfff0a0];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = 0.05 + 0.14 * Math.sqrt(i / 9);
    const at = v3(Math.sin(a) * r, 0.34 + 0.09 * (1 - r / 0.2) + 0.03 * rand(), Math.cos(a) * r);
    const turn = placed(at.x, at.y, at.z, Math.cos(a) * r * 3, 0, -Math.sin(a) * r * 3);
    const bone = C0 + 1;
    const color = petals[i % petals.length];
    for (let k = 0; k < 6; k++) {
      const q = (k / 6) * Math.PI * 2;
      m.stock(new THREE.SphereGeometry(0.036, 6, 4), bone, { kind: KIND.soft, color, gloss: 0.3 }, placed(Math.sin(q) * 0.042, 0, Math.cos(q) * 0.042, Math.cos(q) * 0.35, 0, -Math.sin(q) * 0.35, 1, 0.45, 1).premultiply(turn));
    }
    m.stock(new THREE.SphereGeometry(0.026, 8, 6), bone, cloth(color === 0xffc73a ? 0x7a3a18 : 0xffc024, 2), placed(0, 0.014, 0, 0, 0, 0, 1, 0.7, 1).premultiply(turn));
    m.tube([v3(at.x * 0.3, 0.08, at.z * 0.3), at], 0.008, 4, bone, plain(0x3f8f3a, 0.3), { caps: false });
  }
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + 0.4;
    m.stock(new THREE.SphereGeometry(0.07, 6, 4), C0 + 1, { kind: KIND.soft, color: 0x4fae4a, gloss: 0.3 }, placed(Math.sin(a) * 0.18, 0.31, Math.cos(a) * 0.18, Math.cos(a) * 0.9, a, 0, 0.5, 0.18, 1.1));
  }
  m.stock(new THREE.TorusGeometry(0.056, 0.016, 5, 12).rotateX(Math.PI / 2), C0, cloth(0xe8203a), placed(0, -0.03, 0));
  for (const s of [-1, 1]) m.stock(new THREE.SphereGeometry(0.04, 7, 5), C0, cloth(0xe8203a), placed(s * 0.05, -0.03, 0.06, 0, 0, s * 0.4, 1.2, 0.7, 0.5));
}

const one = (): number[] => [];

/** Lying along the roof, hands at the front, legs over the back window. */
const FLAT_OUT = placed(0, 0.17, 0.42, Math.PI / 2 - 0.09, 0, 0);

export const LOADS: Readonly<Record<Exclude<CarryId, 'arm'>, LoadForm>> = {
  pizza: { build: buildPizzas, joints: pizzaJoints, grip: 'palm', roof: placed(0, -0.015, 0), sway: [2.4, 0.3, 0.004, 0.12], most: 16 },
  cat: { build: (m, _n, S) => buildCat(m, chainBones, S), joints: () => [0.34, 0.1], grip: 'palm', roof: placed(0, -0.02, 0), sway: [2.6, 0.4, 0.012, 0.35], most: 1, life: 'breathe' },
  // By the brim.
  hat: { build: (m, _n, S) => buildTopHat(m, chainBones, S, placed(0, -0.06, 0.1, 0, 0, 0)), joints: one, grip: 'hang', roof: placed(0, 0.02, -0.1), sway: [3, 0.2, 0.02, 0.5], most: 1 },
  clamp: { build: buildClamp, joints: () => [-0.38], grip: 'hang', roof: placed(0, 0.06, -0.24, -Math.PI / 2, 0, 0), sway: [1.7, 0.14, 0.03, 0.8], most: 1 },
  person: { build: buildPerson, joints: () => PERSON, grip: 'hang', roof: FLAT_OUT, sway: [1.2, 0.18, 0.03, 0.9], most: 1, life: 'kick' },
  icecream: { build: buildIceCream, joints: coneJoints, grip: 'fist', sway: [3.4, 0.16, 0.012, 0.32], most: 6 },
  balloon: { build: buildBalloons, joints: () => BALLOON, grip: 'fist', sway: [0.7, 0.35, 0.05, 1.2], most: 5, floats: true },
  flag: { build: buildFlag, joints: one, grip: 'fist', sway: [3, 0.2, 0.012, 0.3], most: 1, life: 'flap' },
  box: { build: (m, n) => buildParcel(m, n), joints: one, grip: 'between', roof: placed(0, 0.19, 0), sway: [3, 0.3, 0.004, 0.1], most: 1 },
  sign: { build: (m, n) => buildSign(m, n), joints: one, grip: 'fist', sway: [2.6, 0.2, 0.012, 0.3], most: 1 },
  knitting: { build: buildKnitting, joints: () => KNIT, grip: 'between', sway: [1.6, 0.2, 0.03, 0.7], most: 1 },
  flowers: { build: buildFlowers, joints: () => [0.2], grip: 'fist', sway: [2.8, 0.2, 0.012, 0.3], most: 1 },
};

/** The flag's links bend sideways about the pole, further back each time: where they are hinged (z). */
export const FLAG_LINKS: readonly number[] = [-0.018, -0.018 - 0.165, -0.018 - 0.33, -0.018 - 0.495];

export const loadCount = (id: Exclude<CarryId, 'arm'>, count: number): number => Math.min(LOADS[id].most, Math.max(1, Math.round(Number.isFinite(count) ? count : 1)));

export function buildLoad(id: Exclude<CarryId, 'arm'>, count: number, fine = false): THREE.BufferGeometry {
  const m = new HeroMesh(fine);
  LOADS[id].build(m, loadCount(id, count), fine ? 2 : 1);
  return m.build(`load-${id}-${count}`);
}

// ---------------------------------------------------------------------------------------------
// The disguise

/** Half the box's size and its middle (car frame). */
export const BOX = { x: 0.8, y: 0.71, z: 1.36, cy: 0.88, cz: 0.05 } as const;

/** A car, drawn on a box, on a car. */
export function buildBox(): THREE.BufferGeometry {
  const m = new HeroMesh();
  const b = BONE.disguise;
  const { x, y, z, cy, cz } = BOX;
  const n = 6;
  const kraft = 0xc79a62;
  // Five walls, each a little buckled; nothing underneath.
  const wall = (at: THREE.Matrix4, w: number, h: number, seed: number, tone: number): void => {
    m.sheet((u, v, o) => o.set((u - 0.5) * w, (v - 0.5) * h, 0.012 * Math.sin(u * 5 + seed) * Math.sin(v * 4 + seed * 2)), n, n, b, card(tone), { both: true, matrix: at });
  };
  wall(placed(0, cy, cz + z), 2 * x, 2 * y, 1, kraft);
  wall(placed(0, cy, cz - z, 0, Math.PI, 0), 2 * x, 2 * y, 2, kraft);
  wall(placed(x, cy, cz, 0, Math.PI / 2, 0), 2 * z, 2 * y, 3, 0xc29459);
  wall(placed(-x, cy, cz, 0, -Math.PI / 2, 0), 2 * z, 2 * y, 4, 0xc29459);
  wall(placed(0, cy + y, cz, -Math.PI / 2, 0, 0), 2 * x, 2 * z, 5, 0xd0a56e);
  // Drawn by somebody who has seen one car.
  m.decal(DECAL.boxface, 2 * x * 0.94, 2 * x * 0.94 * 0.72, kraft, b, placed(0, cy + 0.02, cz + z + 0.017));
  m.decal(DECAL.boxback, 2 * x * 0.92, 2 * x * 0.92 * 0.72, kraft, b, placed(0, cy + 0.02, cz - z - 0.017, 0, Math.PI, 0));
  for (const s of [1, -1]) m.decal(DECAL.boxside, 2 * z * 0.93, 2 * z * 0.93 * (3.8 / 9), 0xc29459, b, placed(s * (x + 0.017), cy, cz, 0, (s * Math.PI) / 2, 0));
  // Tape across the top and down both ends, flaps that will not lie flat, and holes for the hands.
  const tape = plain(0xe9d6a6, 0.6);
  m.stock(new THREE.BoxGeometry(0.11, 0.008, 2 * z + 0.05), b, tape, placed(0, cy + y + 0.014, cz));
  for (const s of [1, -1]) {
    m.stock(new THREE.BoxGeometry(0.11, 0.2, 0.008), b, tape, placed(0, cy + y - 0.09, cz + s * (z + 0.014)));
    m.sheet((u, v, o) => o.set(s * (0.06 + 0.7 * v), cy + y + 0.02 + 0.035 * Math.sin(v * 2.4) + 0.05 * v * v, cz - z * 0.96 + u * 2 * z * 0.96), 2, 4, b, card(0xd0a56e), { both: true });
    m.lathe([[0.115, 0], [0.108, 0.006], [0, 0.007]], 14, b, plain(0x1a1310, 0.05), placed(s * (x + 0.006), 0.86, 0.1, 0, 0, (-s * Math.PI) / 2, 1, 1, 1.25));
  }
  // Slits, with somebody behind them.
  for (const s of [1, -1]) {
    const p = [-0.13, -0.05, 0.13, -0.05, 0.13, 0.05, -0.13, 0.05];
    const at = placed(0, 0, 0.225, 0.05, 0, 0);
    m.add([0, 1, 2, 3].flatMap((i) => [p[i * 2], p[i * 2 + 1], 0]), [0, 1, 2, 3].flatMap(() => [0, 0, 1]), [0, 1, 2, 0, 2, 3], null, s > 0 ? BONE.eyeL : BONE.eyeR, { kind: KIND.lens, color: 0xc8bfae, param: s > 0 ? 0 : 1 }, at);
  }
  return m.build('disguise');
}
