/**
 * What the car wears on its eyes: lashes, eyebrows with opinions, glasses.
 *
 * Lashes and brows ride on the painted peaks over the headlights, so they act with them. Glasses you
 * can see through are not transparent: their lenses draw the eye behind them again, tinted, or bigger
 * (`KIND.lens`), which costs no sorting and no second material.
 */
import * as THREE from 'three';
import type { EyesId } from '../../contracts/cosmetics';
import { CAR } from '../carModel';
import { HeroMesh, KIND, type Look, mixHex, placed } from './mesh';
import { BONE } from './rig';

export interface EyesForm {
  build?(m: HeroMesh, S: number): void;
  /** How far the upper lids hang by themselves (0 … 1). */
  lid?: number;
  /** What is drawn instead of pupils (the shader's `art`). */
  art?: number;
  /** One eyebrow up, one lid down: money. */
  posh?: boolean;
  /** Two loose pupils rolling about. */
  googly?: boolean;
  /** They slide down the nose when it needs a proper look. */
  slides?: boolean;
}

const E = CAR.eye;
const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const plain = (color: number, gloss = 0.4, metal = 0): Look => ({ color, gloss, metal });

/** Googly pupils: how far each can roll (m). */
export const GOOGLY = { radius: 0.235, pupil: 0.125, reach: 0.092, z: 0.128 } as const;

/** Where glasses rest: between the headlights (body frame). */
export const specsRest = (): THREE.Matrix4 => placed(0, E.y, E.z);

/** An outline with a hole, given thickness: the frame of a pair of glasses. */
function rim(outer: readonly [number, number][], inner: readonly [number, number][], depth: number, bevel = 0.007): THREE.BufferGeometry {
  const s = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
  s.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y))));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 1 });
}

/** A smooth outline through a few points (closed). */
function outline(points: readonly [number, number][], n: number): [number, number][] {
  const c = new THREE.CatmullRomCurve3(points.map(([x, y]) => v3(x, y, 0)), true, 'centripetal');
  return c.getPoints(n).slice(0, n).map((p) => [p.x, p.y]);
}

const scaled = (o: readonly [number, number][], k: number, cx = 0, cy = 0): [number, number][] => o.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);

function lashes(m: HeroMesh, S: number): void {
  const steps = 5 * S;
  for (const s of [1, -1]) {
    const bone = s > 0 ? BONE.browL : BONE.browR;
    for (let i = 0; i < 8; i++) {
      // Out of the peak's front edge, fanned over the outer half, longest at the corner, all of them
      // curling up at the tips.
      const t = i / 7;
      const a = 0.16 + 1.5 * t;
      const l = 0.155 - 0.062 * t ** 1.4 - 0.035 * (1 - t) ** 6;
      const path: THREE.Vector3[] = [];
      const r: number[] = [];
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const out = 0.232 + l * (u - 0.18 * u * u);
        path.push(v3(s * Math.cos(a) * out, Math.sin(a) * out + l * 0.62 * u * u, 0.075 + 0.075 * Math.sin(u * 2.1)));
        r.push(0.0115 * (1 - u) ** 0.75 + 0.0008);
      }
      m.tube(path, r, 5 * S, bone, plain(0x14121a, 0.75), { caps: false });
    }
  }
}

function brows(m: HeroMesh, S: number): void {
  // Tufts, overlapping like shingles: standing up at the nose, lying down towards the wing.
  const wool: Look = { kind: KIND.cloth, param: 2, color: 0x4a2c1b, gloss: 0.06 };
  const n = S > 1 ? 9 : 7;
  for (const s of [1, -1]) {
    const bone = s > 0 ? BONE.browL : BONE.browR;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const lie = 1.15 - 1.32 * t;
      const dx = Math.cos(lie);
      const dy = Math.sin(lie);
      const x = -0.165 + 0.3 * t;
      const y = 0.235 + 0.05 * Math.sin(Math.PI * (0.12 + 0.76 * t));
      const z = 0.104 + 0.02 * Math.sin(Math.PI * t) + (i % 2) * 0.007;
      const fat = 0.036 - 0.013 * t;
      const at = (d: number, up: number): THREE.Vector3 => v3(s * (x + dx * d - dy * up), y + dy * d + dx * up, z);
      m.tube([at(-0.045, -0.006), at(-0.012, 0), at(0.03, 0.002), at(0.07, 0.01), at(0.102, 0.026)], [fat * 0.35, fat * 0.92, fat, fat * 0.62, 0.002], S > 1 ? 14 : 6, bone, wool, { flatten: 1 });
    }
  }
}

/** Both sides of a pair of glasses: `one` builds the left one in the eye's own frame. */
function pair(one: (at: THREE.Matrix4, s: number) => void): void {
  for (const s of [1, -1]) {
    const eye = placed(E.x, 0, 0, -0.05, 0.1, 0);
    const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
    one(s > 0 ? eye : mirror.multiply(eye), s);
  }
}

function sunglasses(m: HeroMesh, S: number): void {
  const n = 22 * S;
  const shape = outline([[-0.225, 0.13], [0, 0.15], [0.25, 0.165], [0.235, 0.02], [0.16, -0.15], [0, -0.17], [-0.15, -0.15], [-0.215, -0.02]], n);
  const black = plain(0x0b0b10, 0.88);
  pair((at) => {
    m.stock(rim(shape, scaled(shape, 0.82, 0.005, -0.005), 0.03), BONE.specs, black, at.clone().multiply(placed(0, 0, 0.105)));
    // Dark glass with a sunset in it.
    m.sheet((u, v, o) => {
      const k = Math.min(n - 1, Math.floor(u * n + 1e-6));
      const a = shape[k];
      const b = shape[(k + 1) % n];
      const t = u * n - k;
      const x = (a[0] + (b[0] - a[0]) * t) * 0.85 * (1 - v);
      const y = (a[1] + (b[1] - a[1]) * t) * 0.85 * (1 - v);
      o.set(x, y, 0.118 + 0.03 * (1 - (x * x + y * y) / 0.06));
    }, n, 3, BONE.specs, (_x, y, _z, _nx, _ny, _nz, out) => {
      out.color = mixHex(0x7a3d58, 0x1b1a26, (y + 0.13) / 0.2);
      out.gloss = 0.96;
      out.metal = 0.72;
    }, { matrix: at, flip: true });
    // An arm, back along the wing.
    m.tube([v3(0.24, 0.12, 0.1), v3(0.285, 0.125, 0.06), v3(0.275, 0.12, -0.1), v3(0.25, 0.1, -0.36)], [0.022, 0.024, 0.02, 0.014], 6 * S, BONE.specs, black, { flatten: 1.6, matrix: at });
  });
  m.tube([v3(-0.25, 0.1, 0.16), v3(-0.12, 0.14, 0.185), v3(0.12, 0.14, 0.185), v3(0.25, 0.1, 0.16)], 0.021, 7 * S, BONE.specs, black);
}

function lensDisc(m: HeroMesh, r: number, z: number, S: number, s: number, tint: number, big: boolean, sy = 1): void {
  // In the eye's own frame, on its bone: the shader draws the eye there as if seen through it.
  m.lathe([[0, 0.022], [r * 0.5, 0.017], [r * 0.85, 0.006], [r, 0]].map(([a, b]) => [a, b] as const).reverse(), 22 * S, s > 0 ? BONE.eyeL : BONE.eyeR, { kind: KIND.lens, color: tint, param: (s > 0 ? 0 : 1) + (big ? 2 : 0) }, placed(0, 0, z, Math.PI / 2, 0, 0, 1, 1, sy));
}

function monocle(m: HeroMesh, S: number): void {
  const gold = plain(0xf4b63c, 0.88, 1);
  m.stock(new THREE.TorusGeometry(0.202, 0.017, 7 * S, 30 * S), BONE.eyeL, gold, placed(0, 0, 0.1));
  lensDisc(m, 0.194, 0.098, S, 1, 0xf4fbff, false);
  // The chain goes back to a waistcoat it does not have.
  const a = v3(0.2, -0.03, 0.1);
  const b = v3(0.2, -0.12, -0.42);
  for (let i = 0; i <= 13; i++) {
    const t = i / 13;
    const p = a.clone().lerp(b, t);
    p.y -= 0.3 * 4 * t * (1 - t) * 0.72;
    p.x += 0.075 * Math.sin(Math.PI * t);
    m.stock(new THREE.TorusGeometry(0.0165, 0.0052, 4, 7), BONE.eyeL, gold, placed(p.x, p.y, p.z, 0, i % 2 ? Math.PI / 2 : 0.3, 0.6));
  }
}

function googly(m: HeroMesh, S: number): void {
  const G = GOOGLY;
  for (const s of [1, -1]) {
    const bone = s > 0 ? BONE.eyeL : BONE.eyeR;
    m.lathe([[G.radius + 0.012, 0.0], [G.radius + 0.014, 0.03], [G.radius, 0.05], [G.radius * 0.8, 0.052], [0, 0.052]], 28 * S, bone, { color: 0xffffff, gloss: 0.7 }, placed(0, 0, 0.066, Math.PI / 2, 0, 0));
    m.lathe([[G.radius + 0.017, 0.016], [G.radius + 0.022, 0.024], [G.radius + 0.017, 0.034]], 28 * S, bone, plain(0x111116, 0.7), placed(0, 0, 0.066, Math.PI / 2, 0, 0));
    // The pupil has a bone of its own, and no idea.
    m.lathe([[G.pupil, 0], [G.pupil, 0.008], [G.pupil * 0.9, 0.013], [0, 0.015]], 22 * S, s > 0 ? BONE.specs : BONE.spare, plain(0x0c0b10, 0.93), placed(0, 0, 0, Math.PI / 2, 0, 0));
  }
}

function cinema(m: HeroMesh): void {
  // Folded out of card, one eye red and one eye blue, and too small for a car.
  const card: Look = { kind: KIND.cloth, color: 0xfbf8ef, gloss: 0.12 };
  const w = 0.235;
  const h = 0.172;
  const corner = (x: number, y: number, r: number, n = 3): [number, number][] => {
    const out: [number, number][] = [];
    for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= n; i++) out.push([sx * (x - r) + r * Math.cos((a0 + i / n) * Math.PI / 2), sy * (y - r) + r * Math.sin((a0 + i / n) * Math.PI / 2)]);
    return out;
  };
  pair((at, s) => {
    m.stock(rim(corner(w, h, 0.045), corner(0.178, 0.112, 0.03), 0.016, 0), BONE.specs, card, at.clone().multiply(placed(0, 0, 0.1)));
    m.stock(new THREE.BoxGeometry(0.012, 0.11, 0.5), BONE.specs, card, at.clone().multiply(placed(w + 0.022, 0.05, -0.14, 0, 0.12, 0)));
    const p: [number, number][] = [[-0.18, -0.114], [0.18, -0.114], [0.18, 0.114], [-0.18, 0.114]];
    m.add(p.flatMap(([x, y]) => [x, y, 0.105]), p.flatMap(() => [0, 0, 1]), [0, 1, 2, 0, 2, 3], null, s > 0 ? BONE.eyeL : BONE.eyeR, { kind: KIND.lens, color: s > 0 ? 0x4fe0ff : 0xff4a40, param: s > 0 ? 0 : 1 });
  });
  m.stock(new THREE.BoxGeometry(0.46, 0.13, 0.016), BONE.specs, card, placed(0, 0.075, 0.133));
}

function reading(m: HeroMesh, S: number): void {
  const n = S > 1 ? 48 : 17;
  const frame = plain(0xb65fc9, 0.75);
  // Upswept at the corners, as was the fashion, and is.
  const shape = outline([[-0.2, 0.1], [-0.06, 0.17], [0.12, 0.185], [0.285, 0.245], [0.235, 0.06], [0.16, -0.14], [0, -0.2], [-0.15, -0.15], [-0.215, -0.02]], n);
  const hole = outline([[-0.168, 0.09], [0, 0.155], [0.165, 0.1], [0.17, -0.02], [0.12, -0.13], [0, -0.17], [-0.125, -0.12], [-0.18, 0]], n);
  pair((at, s) => {
    m.stock(rim(shape, hole, 0.028, 0.008), BONE.specs, frame, at.clone().multiply(placed(0, 0, 0.1)));
    lensDisc(m, 0.188, 0.098, S, s, 0xfdf6ff, true, 0.93);
    for (const [x, y] of [[0.222, 0.19], [0.196, 0.15], [0.245, 0.215]]) m.stock(new THREE.SphereGeometry(0.0105, 6, 5), BONE.specs, plain(0xffffff, 0.9, 0.4), at.clone().multiply(placed(x, y, 0.142)));
    m.tube([v3(0.262, 0.19, 0.1), v3(0.29, 0.19, 0.04), v3(0.275, 0.16, -0.12), v3(0.25, 0.12, -0.36)], 0.015, 6 * S, BONE.specs, frame, { matrix: at });
    // Pearls, so they cannot be lost. They were on her head.
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      m.stock(new THREE.SphereGeometry(0.0165, 3 + 3 * S, 2 + 2 * S), BONE.specs, plain(0xfff6ea, 0.85), at.clone().multiply(placed(0.25 + 0.075 * Math.sin(Math.PI * t), 0.12 - 0.09 * t - 0.92 * t * (1 - t), -0.36 - 0.5 * t)));
    }
  });
  m.tube([v3(-0.25, 0.02, 0.15), v3(-0.12, 0.075, 0.185), v3(0.12, 0.075, 0.185), v3(0.25, 0.02, 0.15)], 0.016, 6 * S, BONE.specs, frame);
}

export const EYES: Readonly<Record<EyesId, EyesForm>> = {
  standard: {},
  sleepy: { lid: 0.55 },
  lashes: { build: lashes },
  brows: { build: brows },
  sunglasses: { build: sunglasses, slides: true },
  monocle: { build: monocle, posh: true },
  googly: { build: googly, googly: true },
  cinema: { build: cinema },
  hearts: { art: 1 },
  reading: { build: reading, slides: false },
};
