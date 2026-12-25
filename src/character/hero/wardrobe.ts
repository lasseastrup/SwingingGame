/**
 * What the catalogue's items are made of: every paint as uniforms, every pair of gloves, set of
 * wheels, hat and pair of eyes as a geometry in the rig's format. Geometries are built the first time
 * somebody wears them and shared by every car after that; changing clothes swaps geometries and a few
 * uniforms, never a material, so nothing is compiled when the player tries things on.
 */
import * as THREE from 'three';
import type { EyesId, GlovesId, HatId, Loadout, PaintId, WheelsId } from '../../contracts/cosmetics';
import type { CarryId } from '../../contracts/story';
import { type Slices, atOnce } from '../clay';
import { carSlices } from './body';
import { EYES } from './eyewear';
import { GLOVE_FINISH, buildHands, handsSlices } from './gloves';
import { HATS } from './hats';
import { buildBox, buildLoad } from './loads';
import { HeroMesh } from './mesh';
import { BONE } from './rig';
import type { HeroUniforms } from './shader';
import { buildWheel } from './wheels';

/** Which pattern the shader draws (hero/glsl.ts, paintAt). */
export const PATTERN = { none: 0, zebra: 1, cow: 2, leopard: 3, racing: 4, flames: 5, taxi: 6, melon: 7, galaxy: 8, cardboard: 9, moonrock: 10 } as const;

type V3 = readonly [number, number, number];

/** One noise in a paint: how fine it is along each axis, where it starts, how much there is of it, and how far the first sum carries it off. */
interface Grain {
  fine: V3;
  from: V3;
  much: number;
  adrift: number;
}

const each = (v: number | V3): V3 => (typeof v === 'number' ? [v, v, v] : v);
const noise = (fine: number | V3, from: number | V3 = 0, much = 1, adrift = 0): Grain => ({ fine: each(fine), from: each(from), much, adrift });
/** Three octaves of it. */
const cloud = (fine: number | V3, from: number | V3 = 0, adrift = 0): Grain[] =>
  [
    [1, 0, 0.55],
    [2.13, 7.1, 0.29],
    [4.31, 3.7, 0.16],
  ].map(([k, off, much]) => noise(each(fine).map((v) => v * k) as unknown as V3, each(from).map((v) => v * k + off) as unknown as V3, much, adrift * k));

/**
 * The noise each pattern is made of, in up to three sums, which the shader works out in one loop before it
 * draws (hero/glsl.ts, `paintAt`). Here and not there, because there it cost: a compiler that writes every call
 * out in full (the one behind a PC's browser) had two dozen noises to write.
 */
const GRAINS: Readonly<Partial<Record<number, readonly (readonly Grain[])[]>>> = {
  [PATTERN.zebra]: [[noise([3, 5, 5])], [noise(2.7, 4)]],
  [PATTERN.cow]: [[...cloud([2.3, 2.6, 2.1], [3.1, 0.4, 8.2]), noise(9, 0, 0.07)]],
  [PATTERN.leopard]: [[noise(6)]],
  // Along the body, across the stripe.
  [PATTERN.flames]: [[noise([5, 0.7, 0], [0, 0, 2])]],
  [PATTERN.melon]: [[noise([5, 1.2, 0], [0, 0, 1])], [noise([9, 1, 0], [0, 0, 5])]],
  // What swirls the gas, the gas, the arms.
  [PATTERN.galaxy]: [cloud(2.2 * 1.7, 3), cloud(2.2, 0, 1.3), cloud(2.2 * 1.9, 9)],
  [PATTERN.cardboard]: [[noise(14)]],
  [PATTERN.moonrock]: [cloud(9), [noise(40)]],
};

export interface PaintLook {
  /** sRGB. The base coat, the pattern's two other colours, the roof, the bumpers. */
  base: number;
  second?: number;
  third?: number;
  roof?: number;
  trim: number;
  iris?: number;
  pattern?: number;
  metal?: number;
  coat?: number;
  flakes?: number;
  trimMetal?: number;
  /** Plain black tyres. */
  blackwall?: boolean;
}

export const PAINTS: Readonly<Record<PaintId, PaintLook>> = {
  classic: { base: 0xff9500, roof: 0xfff0d0, trim: 0xc01c30, flakes: 0.55 },
  beige: { base: 0xc9b48e, roof: 0xd3c19d, trim: 0x9d8a6a, iris: 0xa4b0a8, coat: 0.45, blackwall: true },
  cherry: { base: 0xb80f22, roof: 0xf8efe0, trim: 0xf2e6d2, flakes: 0.9 },
  mint: { base: 0x79d9bd, roof: 0xfcfdf6, trim: 0x1f8f88, flakes: 0.3 },
  midnight: { base: 0x101a4a, roof: 0x0b1030, trim: 0xb9c2dc, trimMetal: 1, iris: 0xf0b429, flakes: 1 },
  bubblegum: { base: 0xff79bb, roof: 0xfff2f8, trim: 0xd92f86, flakes: 0.35 },
  taxi: { base: 0xffbf00, second: 0x151417, roof: 0xffbf00, trim: 0x1a191d, pattern: PATTERN.taxi },
  zebra: { base: 0xf6f3ec, second: 0x131216, roof: 0xf6f3ec, trim: 0x18171b, pattern: PATTERN.zebra },
  cow: { base: 0xfaf6ee, second: 0x2b1a14, roof: 0xfaf6ee, trim: 0xf19aa6, pattern: PATTERN.cow },
  leopard: { base: 0xe6a84e, second: 0x231107, third: 0xb06a24, roof: 0xe6a84e, trim: 0x2c160a, iris: 0x4aa84a, pattern: PATTERN.leopard },
  racing: { base: 0x0d5a3a, second: 0xf6efdc, roof: 0x0d5a3a, trim: 0xe8c04a, trimMetal: 0.6, pattern: PATTERN.racing, flakes: 0.5 },
  flames: { base: 0x17161b, second: 0xff8d1c, third: 0xd9260f, roof: 0x17161b, trim: 0xe8eaee, trimMetal: 1, iris: 0xe8641c, pattern: PATTERN.flames, flakes: 0.7 },
  melon: { base: 0x58b344, second: 0x0f4d20, third: 0xe6303e, roof: 0xe6303e, trim: 0xe6303e, pattern: PATTERN.melon },
  chrome: { base: 0xe9ecf1, roof: 0xe9ecf1, trim: 0xf6f7f9, metal: 1, coat: 0, trimMetal: 1 },
  gold: { base: 0xf2ae34, roof: 0xf6c052, trim: 0xffe9b0, metal: 1, coat: 0.25, trimMetal: 1 },
  galaxy: { base: 0x120a36, second: 0x6a1fa8, third: 0x1e9fd0, roof: 0x120a36, trim: 0x8f6bff, trimMetal: 0.5, iris: 0xb06bff, pattern: PATTERN.galaxy },
  cardboard: { base: 0xb98955, second: 0xd6b787, roof: 0xb98955, trim: 0x96683a, pattern: PATTERN.cardboard, coat: 0, blackwall: true },
  moonrock: { base: 0xb9b6b0, roof: 0xb9b6b0, trim: 0x8d8c96, iris: 0x8fa4ff, pattern: PATTERN.moonrock, coat: 0 },
};

export function dressPaint(u: HeroUniforms, id: PaintId): void {
  const p = PAINTS[id] ?? PAINTS.classic;
  const c = u.uPaint.value;
  c[0].set(p.base);
  c[1].set(p.second ?? 0x1a1a1e);
  c[2].set(p.third ?? p.trim);
  c[3].set(p.roof ?? p.base);
  u.uTrim.value.set(p.trim);
  u.uIris.value.set(p.iris ?? 0x0fa3b8);
  const pattern = (u.uPattern.value = p.pattern ?? PATTERN.none);
  const sums = GRAINS[pattern] ?? [];
  let k = 0;
  const ends = [0, 1, 2].map((i) => {
    for (const { fine, from, much, adrift } of sums[i] ?? []) {
      u.uGrain.value[2 * k].set(...fine, adrift);
      u.uGrain.value[2 * k++ + 1].set(...from, much);
    }
    return k;
  });
  u.uGrains.value.set(ends[0], ends[1], ends[2]);
  u.uFinish.value.set(p.metal ?? 0, p.coat ?? 1, p.flakes ?? 0, p.trimMetal ?? 0);
  u.uMisc.value.y = p.blackwall ? 0 : 1;
}

const color = new THREE.Color();

export function dressGloves(u: HeroUniforms, id: GlovesId): void {
  const g = GLOVE_FINISH[id] ?? GLOVE_FINISH.white;
  u.uGlove.value.set(g.weave, g.gloss, g.coat, g.metal);
  color.set(g.arm);
  u.uArm.value.set(color.r, color.g, color.b, g.glow ?? 0);
  const stripes = g.sleeve ?? [];
  for (let i = 0; i < 6; i++) u.uSleeve.value[i].set(stripes[i % Math.max(1, stripes.length)] ?? 0);
  u.uKnit.value.set(Math.min(6, stripes.length), g.heart ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------
// Geometries, each built once

const cache = new Map<string, THREE.BufferGeometry>();

function once(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = build();
    cache.set(key, g);
  }
  return g;
}

/** The car without its wheels. `fine` is for the studio's closeups. */
export const bodyGeometry = (fine = false): THREE.BufferGeometry => atOnce(bodySlices(fine));

function* bodySlices(fine: boolean): Slices<THREE.BufferGeometry> {
  const key = `body${fine}`;
  if (!cache.has(key)) {
    const m = yield* carSlices(fine);
    yield;
    once(key, () => m.build('hero-body'));
    yield;
  }
  return cache.get(key)!;
}

/** All that a car dressed like this needs for its closeup, a few milliseconds at a time. */
export function* closeupSlices(l: Readonly<Loadout>): Slices<void> {
  yield* bodySlices(true);
  wheelsGeometry(l.wheels, true);
  yield;
  const hands = `hands-${l.gloves}true`;
  if (!cache.has(hands)) {
    const made = yield* handsSlices(l.gloves, true);
    once(hands, () => made);
  }
  yield;
  hatGeometry(l.hat, true);
  yield;
  eyesGeometry(l.eyes, true);
  yield;
}

export function wheelsGeometry(id: WheelsId, fine = false): THREE.BufferGeometry {
  return once(`wheels-${id}${fine}`, () => {
    const m = new HeroMesh(fine);
    for (const b of [BONE.wheelFL, BONE.wheelFR, BONE.wheelRL, BONE.wheelRR]) buildWheel(m, id, b, fine);
    return m.build(`hero-wheels-${id}`);
  });
}

export function handsGeometry(id: GlovesId, fine = false): THREE.BufferGeometry {
  return once(`hands-${id}${fine}`, () => buildHands(id, fine));
}

/** Nothing, in the rig's format: what a mesh holds while there is nothing to show. */
export function emptyGeometry(): THREE.BufferGeometry {
  return once('nothing', () => {
    const m = new HeroMesh();
    m.add([0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0, 0, 1, 0, 0, 1, 0], [0, 1, 2], null, BONE.chassis, {});
    return m.build('nothing');
  });
}

export function hatGeometry(id: HatId, fine = false): THREE.BufferGeometry {
  if (id === 'none' || !HATS[id]) return emptyGeometry();
  return once(`hat-${id}${fine}`, () => {
    const m = new HeroMesh(fine);
    HATS[id].build(m, { base: BONE.hat, tip: BONE.hatTip, spin: BONE.hatSpin }, fine ? 2 : 1);
    return m.build(`hero-hat-${id}`);
  });
}

export function eyesGeometry(id: EyesId, fine = false): THREE.BufferGeometry {
  const build = EYES[id]?.build;
  if (!build) return emptyGeometry();
  return once(`eyes-${id}${fine}`, () => {
    const m = new HeroMesh(fine);
    build(m, fine ? 2 : 1);
    return m.build(`hero-eyes-${id}`);
  });
}

export function loadGeometry(id: Exclude<CarryId, 'arm'>, count: number, fine = false): THREE.BufferGeometry {
  return once(`load-${id}-${count}${fine}`, () => buildLoad(id, count, fine));
}

export function boxGeometry(): THREE.BufferGeometry {
  return once('box', buildBox);
}
