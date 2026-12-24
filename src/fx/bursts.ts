/**
 * Handfuls of things, thrown: the recipes behind `EffectsView.burst`, behind the high five, and behind
 * everything the effects do of their own accord when something is hit, landed on or let go.
 *
 * A recipe is a list of sprays; a spray is so many of one look, thrown so fast within a cone, that fall,
 * sail, bounce or burn out as such things do. `Thrower.throw` throws one at a scale: 1 is a car's worth.
 * More of it means more pieces, thrown faster and seen from further away; light grows with it, but a
 * pizza slice stays about the size of a pizza slice.
 */
import * as THREE from 'three';
import type { BurstKind } from '../contracts/systems';
import type { LeafSort, Vec3 } from '../contracts/world';
import { LOOK, POSE } from './looks';
import type { Particles } from './particles';
import { linearRgb } from './ribbon';

type Range = readonly [number, number];
export type Ink = readonly [number, number, number];

export interface Spray {
  look: number;
  pose?: number;
  /** How many at scale 1. */
  n: number;
  /** Along the way it is thrown (m/s), within `cone` of it (rad; π: every way), and straight up besides. */
  speed?: Range;
  cone?: number;
  lift?: Range;
  /** They start within a ball this large (m). */
  from?: number;
  /** Half a width (m), and how many times that it is at the end. */
  size: Range;
  grow?: number;
  life: Range;
  /** Seconds until each appears. */
  delay?: Range;
  inks: readonly Ink[];
  alpha?: number;
  own?: number;
  /** Gravity (m/s²; negative rises) and the air's hold (1/s). */
  fall?: number;
  drag?: number;
  sway?: number;
  /** It stops at the ground: 0 lies down there, more keeps that share of its speed. Left out: it goes through. */
  lands?: number;
  spin?: number;
  stretch?: number;
  /** How much of the thrower's own speed it keeps. */
  carry?: number;
  /** How its size follows the scale: 0 not at all, 1 wholly. */
  swell?: number;
  /** Laid on the ground under the place instead of at it. */
  ground?: boolean;
  /** Always this many, whatever the scale. */
  exact?: boolean;
  /** Its own colour, whatever the thrower's `tint` says. */
  bare?: boolean;
}

export type Recipe = readonly Spray[];

const ink = (hex: number, k = 1): Ink => {
  const c = linearRgb(hex);
  return [c[0] * k, c[1] * k, c[2] * k];
};
const inks = (...hexes: number[]): Ink[] => hexes.map((h) => ink(h));

export const WHITE = ink(0xffffff);
const DUST = inks(0xcdc0a8, 0xb9ab93, 0xdbd0bb);
const EARTH = inks(0x8a6a44, 0x6f5638, 0xa0835a);
const STONE = inks(0xa9a196, 0x8b8479, 0xc9c1b4);
const SOOT = inks(0x4a4a50, 0x5d5c62, 0x3a3a40);
const TYRE = inks(0xd9dadf, 0xc8c9d0);
const WATER = inks(0xd9f3ff, 0xb7e4f7, 0xf2fcff);
const SILVER = inks(0xc3cbe6, 0xe3e8f6, 0xaeb8dc);
const STEEL = inks(0x86919e, 0x6a7581, 0xc09a48);
const GOLD = inks(0xffd23f, 0xffb224, 0xffe57e);
const PARTY = inks(0xff5a4a, 0xffc23d, 0x2fc4b2, 0x4fb2ff, 0xff86b8, 0xfff3dc, 0x9b6cff);
const GREENS = inks(0x5fae3c, 0x3f8f35, 0x86c44a, 0xc9b23a);
const WOOD = inks(0xc08a4e, 0xa87038, 0xd9a968);
const MELON_RED = inks(0xf0303a, 0xff5a4e, 0xd81f33);
const HOT = [ink(0xffe2a0), ink(0xffb040), ink(0xff7a1c)];
const LOVE = inks(0xff4f7a, 0xff86a8, 0xff2f5c);

/** What `burst(kind, …)` throws. */
export const BURSTS: Readonly<Record<BurstKind, Recipe>> = {
  dust: [
    { look: LOOK.puff, n: 11, speed: [0.8, 3.6], cone: 1.5, from: 0.25, size: [0.1, 0.2], grow: 3.4, life: [0.5, 1.05], inks: DUST, alpha: 0.6, drag: 3.4, fall: -0.2, carry: 0.35, swell: 0.8 },
    { look: LOOK.chunk, pose: POSE.tumbles, n: 6, speed: [2, 5.5], cone: 1, size: [0.02, 0.045], life: [0.6, 1], inks: STONE, fall: 14, drag: 0.3, lands: 0.35, spin: 12, carry: 0.5 },
  ],
  confetti: [
    { look: LOOK.confetti, pose: POSE.tumbles, n: 52, speed: [3.5, 12], cone: 0.95, from: 0.15, size: [0.045, 0.075], life: [2.2, 3.8], inks: PARTY, fall: 5, drag: 2.9, sway: 0.7, lands: 0, spin: 11, carry: 0.8, swell: 0.2 },
    { look: LOOK.twinkle, n: 6, speed: [2, 7], cone: 1.1, size: [0.12, 0.24], life: [0.35, 0.8], inks: GOLD, drag: 3, fall: 2, carry: 0.8 },
  ],
  stars: [
    { look: LOOK.star, n: 10, speed: [3, 8], cone: 2.2, from: 0.1, size: [0.09, 0.17], life: [0.7, 1.3], inks: GOLD, own: 0.85, fall: 5, drag: 2.3, spin: 7, carry: 0.85, swell: 0.75 },
    { look: LOOK.spark, n: 14, speed: [5, 12], cone: Math.PI, size: [0.028, 0.045], grow: 0.3, life: [0.25, 0.5], inks: GOLD, drag: 3, stretch: 0.03, carry: 0.85, swell: 0.75 },
    { look: LOOK.twinkle, n: 4, speed: [1, 4], cone: Math.PI, size: [0.2, 0.34], life: [0.3, 0.7], delay: [0, 0.15], inks: [WHITE, GOLD[2]], drag: 3, carry: 0.85, swell: 0.75 },
  ],
  hearts: [
    { look: LOOK.heart, n: 9, speed: [0.8, 3.2], cone: 1.3, from: 0.3, lift: [0.6, 1.6], size: [0.08, 0.17], life: [1.1, 1.9], delay: [0, 0.35], inks: LOVE, own: 0.8, fall: -0.7, drag: 1.5, sway: 0.4, spin: 3, carry: 0.9, swell: 0.7 },
    { look: LOOK.twinkle, n: 3, speed: [1, 3], cone: Math.PI, size: [0.12, 0.2], life: [0.4, 0.8], inks: [ink(0xffd0de)], drag: 2, carry: 0.9, swell: 0.7 },
  ],
  feathers: [
    { look: LOOK.feather, pose: POSE.tumbles, n: 18, speed: [2.5, 8], cone: 1.25, from: 0.25, size: [0.1, 0.17], life: [2.4, 4.4], inks: inks(0xfffaf0, 0xf3ead8, 0xffffff), fall: 3.3, drag: 3.4, sway: 1.5, lands: 0, spin: 3.4, carry: 0.5, swell: 0.25 },
    { look: LOOK.puff, n: 5, speed: [0.5, 2], cone: Math.PI, from: 0.2, size: [0.12, 0.2], grow: 3, life: [0.5, 0.9], inks: inks(0xf6f0e4), alpha: 0.4, drag: 3, carry: 0.4, swell: 0.7 },
  ],
  sparks: [
    { look: LOOK.spark, n: 26, speed: [4, 14], cone: 1.05, size: [0.018, 0.034], grow: 0.3, life: [0.25, 0.8], inks: HOT, fall: 15, drag: 0.9, lands: 0.42, stretch: 0.028, carry: 0.7, swell: 0.5 },
    { look: LOOK.glow, n: 1, size: [0.55, 0.6], grow: 0.4, life: [0.12, 0.14], inks: [HOT[0]], alpha: 0.6, carry: 0.7, swell: 0.8, exact: true },
  ],
  steam: [
    { look: LOOK.puff, n: 13, speed: [0.8, 2.6], cone: 0.6, from: 0.15, lift: [1.2, 3.2], size: [0.1, 0.18], grow: 4.6, life: [0.9, 1.7], delay: [0, 0.25], inks: inks(0xffffff, 0xf0f5fa), alpha: 0.42, fall: -1.2, drag: 1.5, sway: 0.25, carry: 0.3, swell: 0.85 },
  ],
  spray: [
    { look: LOOK.drop, n: 34, speed: [3, 10], cone: 0.75, from: 0.12, size: [0.02, 0.055], grow: 0.7, life: [0.5, 1], inks: WATER, own: 0.1, fall: 15, drag: 0.7, lands: 0, stretch: 0.022, carry: 0.4, swell: 0.5 },
    { look: LOOK.puff, n: 6, speed: [1, 4], cone: 0.9, size: [0.14, 0.24], grow: 3, life: [0.4, 0.8], inks: inks(0xeaf7ff), alpha: 0.36, drag: 3, fall: 1, carry: 0.35, swell: 0.8 },
    { look: LOOK.ring, pose: POSE.lies, n: 2, size: [0.35, 0.5], grow: 3.4, life: [0.5, 0.75], delay: [0, 0.14], inks: inks(0xe4f5ff), alpha: 0.5, swell: 0.8, ground: true, exact: true },
  ],
  leaves: [
    { look: LOOK.leaf, pose: POSE.tumbles, n: 24, speed: [2, 8], cone: 1.15, from: 0.35, size: [0.06, 0.12], life: [1.8, 3.6], inks: GREENS, fall: 4, drag: 2.9, sway: 1.1, lands: 0, spin: 6, carry: 0.5, swell: 0.25 },
  ],
  smoke: [
    { look: LOOK.puff, n: 13, speed: [0.5, 2.8], cone: 1.3, from: 0.3, lift: [0.4, 1.6], size: [0.14, 0.26], grow: 3.8, life: [1, 2.1], delay: [0, 0.2], inks: SOOT, alpha: 0.72, fall: -0.9, drag: 1.7, sway: 0.2, carry: 0.35, swell: 0.85 },
    { look: LOOK.spark, n: 5, speed: [2, 6], cone: 1.2, size: [0.016, 0.026], life: [0.4, 0.9], inks: HOT, fall: 3, drag: 1.5, stretch: 0.02, carry: 0.4 },
  ],
  paper: [
    { look: LOOK.paper, pose: POSE.tumbles, n: 15, speed: [2.5, 8.5], cone: 1.05, from: 0.2, size: [0.13, 0.19], life: [2.6, 4.6], inks: inks(0xffffff, 0xfdf2d6, 0xf4f7ff), fall: 4.2, drag: 3, sway: 1.7, lands: 0, spin: 4.5, carry: 0.5, swell: 0.2 },
  ],
  bolts: [
    { look: LOOK.nut, pose: POSE.tumbles, n: 15, speed: [3, 9], cone: 1.1, from: 0.1, size: [0.06, 0.11], life: [1.3, 2.3], inks: STEEL, fall: 16, drag: 0.15, lands: 0.45, spin: 16, carry: 0.6, swell: 0.3 },
    { look: LOOK.spark, n: 9, speed: [4, 11], cone: 1.2, size: [0.018, 0.03], grow: 0.3, life: [0.2, 0.5], inks: HOT, fall: 14, drag: 1, lands: 0.4, stretch: 0.028, carry: 0.6 },
  ],
  petals: [
    { look: LOOK.petal, pose: POSE.tumbles, n: 28, speed: [2, 7], cone: 1.2, from: 0.3, size: [0.04, 0.075], life: [2, 3.8], inks: inks(0xffa6c4, 0xffc9d8, 0xff83ab, 0xfff0f0), fall: 3.4, drag: 3.1, sway: 1.2, lands: 0, spin: 5, carry: 0.6, swell: 0.25 },
  ],
  pizza: [
    { look: LOOK.pizza, pose: POSE.tumbles, n: 8, speed: [2.5, 7], cone: 1, from: 0.15, size: [0.15, 0.2], life: [1.8, 2.8], inks: [WHITE], fall: 12, drag: 0.7, lands: 0.16, spin: 8, carry: 0.6, swell: 0.25 },
    { look: LOOK.drop, n: 12, speed: [2, 7], cone: 1.1, size: [0.02, 0.045], life: [0.5, 0.9], inks: inks(0xd8341c, 0xffc23d), fall: 14, drag: 0.6, stretch: 0.014, carry: 0.5 },
    { look: LOOK.splat, pose: POSE.lies, n: 3, from: 0.7, size: [0.16, 0.34], grow: 1.15, life: [2.6, 3.6], delay: [0.3, 0.6], inks: inks(0xc42a16, 0xe8902a), alpha: 0.9, swell: 0.5, ground: true },
  ],
  milk: [
    { look: LOOK.drop, n: 34, speed: [2.5, 9], cone: 0.9, from: 0.12, size: [0.025, 0.065], grow: 0.8, life: [0.55, 1.05], inks: inks(0xfffdf4, 0xf6f3ea), own: 0.1, fall: 15, drag: 0.6, stretch: 0.018, carry: 0.45, swell: 0.4 },
    { look: LOOK.splat, pose: POSE.lies, n: 4, from: 0.9, size: [0.22, 0.5], grow: 1.2, life: [2.8, 4], delay: [0.25, 0.6], inks: inks(0xfffdf4), alpha: 0.92, swell: 0.6, ground: true },
  ],
  glass: [
    { look: LOOK.glass, pose: POSE.tumbles, n: 26, speed: [2, 8], cone: 1.2, from: 0.2, size: [0.05, 0.12], life: [1, 1.9], inks: inks(0xcff3f2, 0xe8ffff), fall: 15, drag: 0.4, lands: 0.22, spin: 13, carry: 0.6, swell: 0.3 },
    { look: LOOK.twinkle, n: 7, speed: [1, 5], cone: 1.4, size: [0.07, 0.15], life: [0.2, 0.7], delay: [0, 0.35], inks: [WHITE], fall: 8, drag: 1, carry: 0.6 },
  ],
  bubbles: [
    { look: LOOK.bubble, n: 17, speed: [0.6, 3], cone: 1.4, from: 0.35, size: [0.05, 0.17], life: [1.4, 3.4], delay: [0, 0.4], inks: [WHITE], own: 0.1, fall: -0.7, drag: 1.7, sway: 0.7, carry: 0.6, swell: 0.4 },
  ],
  questions: [
    { look: LOOK.question, n: 7, speed: [1, 3], cone: 1.1, from: 0.35, lift: [1, 2.4], size: [0.15, 0.27], life: [1.1, 1.8], delay: [0, 0.4], inks: inks(0xffd23f, 0xff6b57, 0x6cc5ff), own: 0.75, fall: 0.1, drag: 2, sway: 0.3, spin: 4, carry: 0.85, swell: 0.6 },
  ],
  moondust: [
    { look: LOOK.puff, n: 10, speed: [0.6, 3], cone: 1.4, from: 0.3, size: [0.12, 0.24], grow: 3, life: [1, 2.2], inks: SILVER, alpha: 0.42, own: 0.3, drag: 1.8, fall: 0.15, sway: 0.2, carry: 0.5, swell: 0.85 },
    { look: LOOK.twinkle, n: 20, speed: [1, 5], cone: 1.5, from: 0.4, size: [0.05, 0.14], life: [0.6, 2], delay: [0, 0.5], inks: inks(0xdfe8ff, 0xbcd0ff, 0xffffff), drag: 1.6, fall: 0.5, sway: 0.4, carry: 0.5, swell: 0.7 },
  ],
  fireworks: [
    { look: LOOK.glow, n: 1, size: [2.4, 2.4], grow: 0.5, life: [0.24, 0.24], inks: [ink(0xfff2d0)], alpha: 0.85, swell: 0.8, exact: true },
    { look: LOOK.spark, n: 72, speed: [10.5, 13], cone: Math.PI, size: [0.05, 0.08], grow: 0.3, life: [0.9, 1.5], inks: PARTY, fall: 3.4, drag: 1.7, stretch: 0.05, swell: 0.7 },
    { look: LOOK.spark, n: 26, speed: [4, 7], cone: Math.PI, size: [0.05, 0.07], grow: 0.3, life: [0.7, 1.1], inks: GOLD, fall: 3, drag: 1.7, stretch: 0.05, swell: 0.7 },
    { look: LOOK.twinkle, n: 22, from: 3.6, size: [0.16, 0.36], life: [0.18, 0.5], delay: [0.55, 1.5], inks: [WHITE, GOLD[2]], fall: 1, swell: 0.8 },
  ],
  splinters: [
    { look: LOOK.splinter, pose: POSE.tumbles, n: 20, speed: [2.5, 9], cone: 1.15, from: 0.25, size: [0.1, 0.24], life: [1.2, 2.2], inks: WOOD, fall: 15, drag: 0.45, lands: 0.3, spin: 13, carry: 0.6, swell: 0.3 },
    { look: LOOK.puff, n: 5, speed: [0.6, 2.4], cone: 1.5, from: 0.25, size: [0.12, 0.2], grow: 3, life: [0.5, 0.9], inks: inks(0xd9c09a), alpha: 0.5, drag: 3, carry: 0.35, swell: 0.7 },
  ],
  melon: [
    { look: LOOK.melon, pose: POSE.tumbles, n: 6, speed: [2.5, 7], cone: 1.1, from: 0.15, size: [0.13, 0.19], life: [1.5, 2.5], inks: [WHITE], fall: 14, drag: 0.4, lands: 0.25, spin: 9, carry: 0.6, swell: 0.25 },
    { look: LOOK.chunk, pose: POSE.tumbles, n: 13, speed: [3, 9], cone: 1.2, size: [0.03, 0.065], life: [0.8, 1.5], inks: MELON_RED, fall: 15, drag: 0.4, lands: 0.2, spin: 10, carry: 0.6 },
    { look: LOOK.drop, n: 20, speed: [3, 10], cone: 1.25, size: [0.018, 0.045], life: [0.45, 0.9], inks: MELON_RED, fall: 15, drag: 0.6, stretch: 0.018, carry: 0.5 },
    { look: LOOK.splat, pose: POSE.lies, n: 4, from: 0.9, size: [0.2, 0.46], grow: 1.15, life: [2.8, 4], delay: [0.2, 0.5], inks: MELON_RED, alpha: 0.88, swell: 0.5, ground: true },
  ],
};

/** Everything else that is thrown, by the effects themselves. */
export const THROWS = {
  /** Under a wheel that comes down. */
  wheelDust: [
    { look: LOOK.puff, n: 4, speed: [0.9, 2.6], cone: 1.5, from: 0.12, size: [0.07, 0.12], grow: 2.3, life: [0.42, 0.75], inks: DUST, alpha: 0.5, drag: 4, fall: 0.3, carry: 0.3, swell: 0.2 },
  ],
  /** A hard one brings something of the road up with it. */
  crumbs: [
    { look: LOOK.chunk, pose: POSE.tumbles, n: 9, speed: [2, 6], cone: 1.15, from: 0.5, size: [0.018, 0.045], life: [0.6, 1.1], inks: STONE, fall: 15, drag: 0.3, lands: 0.3, spin: 13, carry: 0.6 },
  ],
  shockRing: [
    { look: LOOK.ring, pose: POSE.lies, n: 1, size: [0.7, 0.7], grow: 3.2, life: [0.42, 0.42], inks: inks(0xf3ead6), alpha: 0.42, swell: 0.7, ground: true, exact: true },
  ],
  grass: [
    { look: LOOK.leaf, pose: POSE.tumbles, n: 2, speed: [1.5, 4.5], cone: 0.9, size: [0.03, 0.06], life: [0.5, 1], inks: GREENS, fall: 9, drag: 1.6, lands: 0, spin: 9, carry: 0.45 },
  ],
  /** A rubber hand has hold of a wall. */
  smack: [
    { look: LOOK.rays, n: 1, size: [0.3, 0.3], grow: 2.4, life: [0.2, 0.2], inks: [WHITE], alpha: 0.9, exact: true },
    { look: LOOK.puff, n: 5, speed: [0.6, 2], cone: 1.4, from: 0.08, size: [0.06, 0.1], grow: 2.6, life: [0.35, 0.6], inks: DUST, alpha: 0.5, drag: 4 },
    { look: LOOK.chunk, pose: POSE.tumbles, n: 3, speed: [1, 3], cone: 1.1, size: [0.018, 0.035], life: [0.5, 0.9], inks: STONE, fall: 13, drag: 0.3, spin: 11 },
  ],
  /** A hand closes on nothing. */
  fizzle: [{ look: LOOK.puff, n: 6, speed: [0.4, 1.4], cone: Math.PI, size: [0.05, 0.07], grow: 3.2, life: [0.3, 0.42], inks: inks(0xe6e8ee), alpha: 0.5, drag: 4, carry: 0.85 }],
  /** The comic's star for anything that is hit with an open hand. */
  pow: [
    { look: LOOK.burst, n: 1, size: [0.3, 0.3], grow: 1.9, life: [0.26, 0.26], inks: inks(0xffa63d), own: 1, carry: 0.5, swell: 0.6, exact: true },
    { look: LOOK.rays, n: 1, size: [0.5, 0.5], grow: 1.9, life: [0.24, 0.24], inks: inks(0xffe9b0), alpha: 0.9, carry: 0.5, swell: 0.6, exact: true },
    { look: LOOK.star, n: 3, speed: [2.5, 5], cone: 1.4, size: [0.06, 0.1], life: [0.5, 0.8], inks: GOLD, own: 0.85, fall: 7, drag: 2, spin: 8, carry: 0.6 },
  ],
  bump: [
    { look: LOOK.spark, n: 14, speed: [3, 10], cone: 1.3, size: [0.016, 0.03], grow: 0.3, life: [0.2, 0.55], inks: HOT, fall: 14, drag: 1, lands: 0.4, stretch: 0.026, carry: 0.4 },
    { look: LOOK.puff, n: 4, speed: [0.6, 2], cone: 1.5, from: 0.2, size: [0.1, 0.16], grow: 3, life: [0.4, 0.8], inks: DUST, alpha: 0.5, drag: 3, carry: 0.3 },
  ],
  driftUp: [
    { look: LOOK.puff, n: 3, speed: [0.4, 1.6], cone: 1.4, from: 0.1, size: [0.12, 0.17], grow: 3.4, life: [0.5, 0.9], inks: TYRE, alpha: 0.42, drag: 2.4, fall: -0.4, carry: 0.25 },
  ],
  splash: [
    { look: LOOK.drop, n: 9, speed: [2, 6], cone: 0.95, size: [0.02, 0.045], grow: 0.7, life: [0.4, 0.8], inks: WATER, own: 0.1, fall: 16, drag: 0.6, stretch: 0.02, carry: 0.4 },
    { look: LOOK.puff, n: 1, speed: [0.8, 2], cone: 1, size: [0.16, 0.24], grow: 3, life: [0.45, 0.7], inks: inks(0xeaf7ff), alpha: 0.3, drag: 2.4, carry: 0.35 },
  ],
  crown: [
    { look: LOOK.drop, n: 44, speed: [4, 9], cone: 0.62, from: 0.6, size: [0.025, 0.06], grow: 0.7, life: [0.6, 1.2], inks: WATER, own: 0.1, fall: 14, drag: 0.5, stretch: 0.024, carry: 0.35, swell: 0.4 },
    { look: LOOK.puff, n: 8, speed: [1.5, 4], cone: 0.9, from: 0.5, size: [0.2, 0.32], grow: 2.8, life: [0.5, 1], inks: inks(0xeaf7ff), alpha: 0.4, drag: 2.4, carry: 0.3 },
    { look: LOOK.ring, pose: POSE.lies, n: 3, size: [0.7, 0.9], grow: 3.6, life: [0.7, 1.1], delay: [0, 0.35], inks: inks(0xe4f5ff), alpha: 0.5, ground: true, exact: true },
  ],
  /** A clean release: the air stands in a ring where it happened. */
  hoop: [{ look: LOOK.ring, pose: POSE.hoop, n: 1, size: [0.55, 0.55], grow: 5.6, life: [0.46, 0.46], inks: inks(0xfff2c4), alpha: 0.9, own: 1, exact: true, speed: [1, 1], cone: 0.001, swell: 1 }],
  glints: [{ look: LOOK.twinkle, n: 5, speed: [1, 5], cone: 1.5, from: 0.5, size: [0.12, 0.26], life: [0.3, 0.7], delay: [0, 0.18], inks: [WHITE, GOLD[2]], drag: 2, carry: 0.9 }],
  /** Now: a star at the shoulder the car hangs from. */
  now: [
    { look: LOOK.twinkle, n: 1, size: [0.62, 0.62], grow: 1.25, life: [0.34, 0.34], inks: [WHITE], carry: 1, exact: true, swell: 0.6 },
    { look: LOOK.twinkle, n: 3, speed: [1.5, 4], cone: 1.2, from: 0.15, size: [0.12, 0.2], life: [0.25, 0.5], delay: [0, 0.08], inks: [WHITE, GOLD[2]], drag: 2, carry: 0.95 },
  ],
  /** What a car that sweeps low over a street pulls up behind it: dust, always, and whatever lay about. */
  wake: [
    { look: LOOK.puff, n: 1, speed: [0.6, 2.4], cone: 1.3, from: 0.5, size: [0.16, 0.3], grow: 3.6, life: [0.55, 1.1], inks: DUST, alpha: 0.42, drag: 2.6, fall: -0.4, carry: 0.32, swell: 0.7 },
  ],
  litter: [
    { look: LOOK.leaf, pose: POSE.tumbles, n: 1, speed: [2, 6.5], cone: 0.9, from: 0.6, size: [0.05, 0.1], life: [1.4, 2.8], inks: GREENS, fall: 3.6, drag: 2.4, sway: 1.2, lands: 0, spin: 7, carry: 0.55, swell: 0.3 },
    { look: LOOK.paper, pose: POSE.tumbles, n: 1, speed: [2, 6], cone: 0.8, from: 0.6, size: [0.11, 0.17], life: [1.8, 3.2], inks: inks(0xffffff, 0xfdf2d6, 0xf4f7ff), fall: 3.6, drag: 2.6, sway: 1.6, lands: 0, spin: 5, carry: 0.55, swell: 0.25 },
  ],
  /** Birds round the head are a matter of taste. These are stars. */
  dizzy: [{ look: LOOK.star, pose: POSE.orbits, n: 5, size: [0.1, 0.12], life: [1.9, 1.9], inks: GOLD, own: 0.85, spin: 5.2, exact: true }],
  bail: [
    { look: LOOK.puff, n: 16, speed: [1, 4.5], cone: 1.5, from: 0.5, size: [0.16, 0.28], grow: 3.2, life: [0.6, 1.2], inks: DUST, alpha: 0.62, drag: 2.8, carry: 0.3 },
    { look: LOOK.nut, pose: POSE.tumbles, n: 6, speed: [3, 7], cone: 0.9, size: [0.045, 0.08], life: [1.3, 2], inks: STEEL, fall: 16, lands: 0.45, drag: 0.2, spin: 16, carry: 0.6 },
  ],
  banked: [
    { look: LOOK.heart, n: 6, speed: [2, 4.5], cone: 0.9, from: 0.4, size: [0.09, 0.16], life: [0.9, 1.5], delay: [0, 0.25], inks: LOVE, own: 0.8, fall: 0.5, drag: 1.8, sway: 0.4, spin: 4, carry: 0.92, swell: 0.4 },
    { look: LOOK.star, n: 6, speed: [2.5, 6], cone: 1, from: 0.4, size: [0.08, 0.14], life: [0.8, 1.4], delay: [0, 0.2], inks: GOLD, own: 0.85, fall: 3, drag: 1.9, spin: 7, carry: 0.92, swell: 0.4 },
  ],
  /** A melon's inside: the outside is somebody else's (src/life/props). */
  juice: [
    { look: LOOK.chunk, pose: POSE.tumbles, n: 12, speed: [3, 9], cone: 1.2, size: [0.03, 0.065], life: [0.8, 1.5], inks: MELON_RED, fall: 15, drag: 0.4, lands: 0.2, spin: 10, carry: 0.6 },
    { look: LOOK.drop, n: 22, speed: [3, 10], cone: 1.25, size: [0.018, 0.045], life: [0.45, 0.9], inks: MELON_RED, fall: 15, drag: 0.6, stretch: 0.018, carry: 0.5 },
    { look: LOOK.splat, pose: POSE.lies, n: 4, from: 0.9, size: [0.2, 0.46], grow: 1.15, life: [2.8, 4], delay: [0.2, 0.5], inks: MELON_RED, alpha: 0.88, swell: 0.5, ground: true },
  ],
  /** A raindrop meets a roof. */
  patter: [{ look: LOOK.drop, n: 2, speed: [0.7, 1.9], cone: 0.9, size: [0.008, 0.016], life: [0.16, 0.3], inks: WATER, own: 0.1, fall: 13, stretch: 0.012, carry: 1 }],
  /** What a tyre lifts off a wet road. */
  wetSpray: [
    { look: LOOK.drop, n: 2, speed: [2.5, 6], cone: 0.5, size: [0.012, 0.028], life: [0.3, 0.6], inks: WATER, own: 0.1, fall: 14, drag: 0.8, stretch: 0.02, carry: 0.45 },
    { look: LOOK.puff, n: 1, speed: [1, 3], cone: 0.6, size: [0.12, 0.18], grow: 3.6, life: [0.4, 0.8], inks: inks(0xe2edf5), alpha: 0.2, drag: 2.2, carry: 0.4 },
  ],
  /** The exhaust says so. */
  putt: [{ look: LOOK.puff, n: 1, speed: [0.5, 1.1], cone: 0.25, size: [0.035, 0.05], grow: 3.6, life: [0.5, 0.95], inks: inks(0xe4e6ec, 0xcfd2da), alpha: 0.42, drag: 1.8, fall: -0.7, carry: 0.6 }],
  coins: [
    { look: LOOK.coin, pose: POSE.tumbles, n: 11, speed: [3, 6.5], cone: 0.75, from: 0.1, size: [0.05, 0.075], life: [1.1, 1.9], inks: GOLD, fall: 15, drag: 0.2, lands: 0.45, spin: 17, carry: 0.8, swell: 0.3 },
    { look: LOOK.twinkle, n: 4, speed: [1, 4], cone: 1, size: [0.1, 0.18], life: [0.3, 0.6], delay: [0, 0.3], inks: [WHITE], drag: 2, carry: 0.8 },
  ],
  notes: [{ look: LOOK.note, n: 1, speed: [0.6, 1.8], cone: 1.2, lift: [0.8, 1.8], size: [0.1, 0.15], life: [0.8, 1.3], inks: inks(0x2a2438, 0xff5a4a, 0x2f8ee0), own: 0.4, drag: 1.4, fall: -0.4, sway: 0.4, spin: 4, carry: 0.35 }],
  fluff: [{ look: LOOK.puff, n: 7, speed: [1, 3.5], cone: 1.4, size: [0.07, 0.12], grow: 2.2, life: [0.8, 1.6], inks: inks(0xfffbf2, 0xffe6ee), alpha: 0.85, drag: 2.6, fall: 0.9, sway: 0.4, carry: 0.5 }],
  clay: [
    { look: LOOK.chunk, pose: POSE.tumbles, n: 12, speed: [2, 7], cone: 1.2, size: [0.03, 0.08], life: [0.9, 1.7], inks: inks(0xc8643a, 0xdb7d50, 0xa84e2c), fall: 15, drag: 0.35, lands: 0.28, spin: 12, carry: 0.5 },
    { look: LOOK.puff, n: 4, speed: [0.5, 2], cone: 1.4, size: [0.1, 0.15], grow: 2.8, life: [0.4, 0.8], inks: EARTH, alpha: 0.5, drag: 3, carry: 0.3 },
  ],
  card: [{ look: LOOK.confetti, pose: POSE.tumbles, n: 16, speed: [2, 7], cone: 1.2, from: 0.2, size: [0.05, 0.12], life: [1.4, 2.6], inks: inks(0xc89a64, 0xb98850, 0xdcb482), fall: 7, drag: 2.2, sway: 0.7, lands: 0, spin: 8, carry: 0.5 }],
  pinkFeathers: [{ look: LOOK.feather, pose: POSE.tumbles, n: 14, speed: [2, 7], cone: 1.2, from: 0.2, size: [0.09, 0.15], life: [2, 3.8], inks: inks(0xff7fae, 0xffa3c6, 0xff5f98), fall: 3.4, drag: 3.3, sway: 1.4, lands: 0, spin: 3.6, carry: 0.5 }],
  flash: [
    { look: LOOK.glow, n: 1, size: [1.5, 1.5], grow: 0.5, life: [0.16, 0.16], inks: [WHITE], alpha: 1, exact: true },
    { look: LOOK.twinkle, n: 1, size: [0.9, 0.9], life: [0.24, 0.24], inks: [WHITE], exact: true },
  ],
  sunny: [
    { look: LOOK.twinkle, n: 7, speed: [1.5, 5], cone: Math.PI, from: 0.2, size: [0.14, 0.3], life: [0.3, 0.75], delay: [0, 0.12], inks: GOLD, drag: 2.4, carry: 0.92 },
    { look: LOOK.spark, n: 16, speed: [3, 9], cone: Math.PI, size: [0.022, 0.036], grow: 0.3, life: [0.25, 0.6], inks: GOLD, drag: 2.6, stretch: 0.028, carry: 0.92 },
  ],
} as const satisfies Record<string, Recipe>;

/** Leaves are as green, or as pink, as the tree they come off (`Thrower.tint`). These are the shades of whatever that is. */
const SHADES: readonly Ink[] = [[1.25, 1.25, 1.1], [2.3, 1.95, 1.2], [0.85, 0.95, 0.8], [1.6, 1.6, 0.9]];

/** What comes off a crown somebody goes into, through and out of; one leaf that comes down by itself; one that goes along with the car. */
export interface Foliage {
  in: Recipe;
  through: Recipe;
  out: Recipe;
  fall: Recipe;
  along: Recipe;
}

/** `much` of it, so large, that sails so well; `twigs` where there are any. */
function foliage(look: number, much: number, size: Range, sway: number, fall: number, twigs: number): Foliage {
  const leaf = { look, pose: POSE.tumbles, size, inks: SHADES, sway, fall, lands: 0, swell: 0.12 } as const;
  const wood: Recipe = twigs ? [{ look: LOOK.splinter, pose: POSE.tumbles, n: twigs, speed: [2, 6], cone: 1.3, from: 0.5, size: [0.05, 0.09], life: [0.9, 1.6], inks: inks(0x6b4a35, 0x8a6a44), fall: 11, drag: 0.8, lands: 0.1, spin: 13, carry: 0.35, swell: 0.2, bare: true }] : [];
  return {
    // Back out of the hole it has made, all round the car …
    in: [{ ...leaf, n: 26 * much, speed: [2, 9], cone: 1.5, from: 0.8, life: [1.5, 3], drag: 2.3, spin: 7, carry: 0.25 }, ...wood],
    // … a few at a time, left behind …
    through: [{ ...leaf, n: 5 * much, speed: [0.8, 5], cone: Math.PI, from: 1, life: [1.3, 2.7], drag: 2.3, spin: 6, carry: 0.3 }],
    // … and out with it at the other side: some for a good way, the rest only to the edge.
    out: [
      { ...leaf, n: 14 * much, speed: [1, 5.5], cone: 1.1, from: 0.9, life: [1.7, 3.4], drag: 1.3, spin: 8, carry: 0.95 },
      { ...leaf, n: 14 * much, speed: [1, 6.5], cone: 1.3, from: 1, life: [1.6, 3.2], drag: 2.3, spin: 6, carry: 0.5 },
    ],
    fall: [{ ...leaf, n: 1, speed: [0.2, 1.3], cone: Math.PI, life: [2.6, 4.6], drag: 1.6, spin: 4.5, exact: true }],
    along: [{ ...leaf, n: 1, speed: [0.5, 2.5], cone: 1.4, from: 0.55, life: [1.2, 2.4], drag: 2, spin: 8, carry: 0.6, exact: true }],
  };
}

export const FOLIAGES: Readonly<Record<LeafSort, Foliage>> = {
  leaves: foliage(LOOK.leaf, 1, [0.1, 0.2], 1.1, 3.7, 3),
  petals: foliage(LOOK.petal, 1.6, [0.06, 0.12], 1.25, 3, 2),
  needles: foliage(LOOK.splinter, 1.5, [0.06, 0.11], 0.35, 6, 3),
  fronds: foliage(LOOK.leaf, 0.6, [0.2, 0.38], 1.3, 4.2, 0),
};

const d = new THREE.Vector3();
const e1 = new THREE.Vector3();
const e2 = new THREE.Vector3();
const up = new THREE.Vector3();

export class Thrower {
  /** Who throws: their speed, some of which goes with what they throw. */
  readonly velocity = new THREE.Vector3();
  /**
   * How far the ground is from the middle of the world, about here (m); NaN where nobody knows. Near the
   * hero this is what they stand on or fly over, which is what their things should land on.
   */
  ground = NaN;
  /** Straight up everywhere, on a set of the studio's and in the sandboxes: the ground is then at y = 0. */
  flat = false;
  /** Seconds before anything thrown now appears. */
  wait = 0;
  /** What the colours of the recipes are multiplied by: white, but for things that are as green as where they came from. */
  tint: Ink = WHITE;

  constructor(
    private readonly particles: Particles,
    private readonly rand: () => number,
  ) {}

  /** Straight up at a place. */
  upAt(at: Vec3, out: THREE.Vector3): THREE.Vector3 {
    if (this.flat) return out.set(0, 1, 0);
    out.set(at.x, at.y, at.z);
    return out.lengthSq() > 1e-6 ? out.normalize() : out.set(0, 1, 0);
  }

  /** Metres from a place down to the ground, or −1 where nobody knows. */
  above(at: Vec3): number {
    const h = this.flat ? at.y : Math.hypot(at.x, at.y, at.z) - this.ground;
    // (A place a little under the ground is on it.)
    return h > -1.5 && h < 90 ? Math.max(h, 0.01) : -1;
  }

  throw(recipe: Recipe, at: Vec3, dir: Vec3, scale = 1): void {
    const { particles, rand, velocity, tint } = this;
    const s = Number.isFinite(scale) ? Math.min(8, Math.max(0.05, scale)) : 1;
    const many = s < 1 ? s ** 0.7 : Math.min(3, s ** 0.75);
    const fast = s < 1 ? s ** 0.5 : s ** 0.7;
    this.upAt(at, up);
    d.set(dir.x, dir.y, dir.z);
    if (!(d.lengthSq() > 1e-8)) d.copy(up);
    d.normalize();
    // Two directions square to it.
    e1.set(0, 1, 0);
    if (Math.abs(d.y) > 0.9) e1.set(1, 0, 0);
    e1.crossVectors(d, e1).normalize();
    e2.crossVectors(d, e1);
    const high = this.above(at);
    for (const sp of recipe) {
      if (sp.ground && high < 0) continue;
      const n = sp.exact ? sp.n : Math.max(1, Math.round(sp.n * many));
      const size = s ** (sp.swell ?? 0.3);
      const cos0 = 1 - Math.cos(sp.cone ?? 0);
      for (let i = 0; i < n; i++) {
        const p = particles.fresh();
        const [i0, i1, i2] = sp.inks[Math.min(sp.inks.length - 1, Math.floor(rand() * sp.inks.length))];
        const speed = between(sp.speed, rand(), 0) * fast;
        const c = 1 - rand() * cos0;
        const q = Math.sqrt(Math.max(0, 1 - c * c));
        const a = rand() * 2 * Math.PI;
        const u = q * Math.cos(a);
        const w = q * Math.sin(a);
        const lift = between(sp.lift, rand(), 0) * fast;
        const carry = sp.carry ?? 0;
        p.vx = (d.x * c + e1.x * u + e2.x * w) * speed + up.x * lift + velocity.x * carry;
        p.vy = (d.y * c + e1.y * u + e2.y * w) * speed + up.y * lift + velocity.y * carry;
        p.vz = (d.z * c + e1.z * u + e2.z * w) * speed + up.z * lift + velocity.z * carry;
        p.delay = this.wait + between(sp.delay, rand(), 0);
        // (Whoever threw it has gone on by the time it appears.)
        const on = p.delay * carry;
        p.x = at.x + velocity.x * on;
        p.y = at.y + velocity.y * on;
        p.z = at.z + velocity.z * on;
        if (sp.ground) {
          p.x -= up.x * high;
          p.y -= up.y * high;
          p.z -= up.z * high;
        }
        if (sp.from) {
          // Anywhere in the ball; on the ground, anywhere in the disc.
          const r = sp.from * Math.sqrt(rand()) * Math.max(1, size);
          const b = rand() * 2 * Math.PI;
          const h = sp.ground ? 0 : (rand() - 0.5) * r;
          tangent(up, ta, tb);
          p.x += (ta.x * Math.cos(b) + tb.x * Math.sin(b)) * r + up.x * h;
          p.y += (ta.y * Math.cos(b) + tb.y * Math.sin(b)) * r + up.y * h;
          p.z += (ta.z * Math.cos(b) + tb.z * Math.sin(b)) * r + up.z * h;
        }
        p.size0 = between(sp.size, rand(), 0.1) * size;
        p.size1 = p.size0 * (sp.grow ?? 1);
        p.life = between(sp.life, rand(), 1);
        p.r = sp.bare ? i0 : i0 * tint[0];
        p.g = sp.bare ? i1 : i1 * tint[1];
        p.b = sp.bare ? i2 : i2 * tint[2];
        p.a = sp.alpha ?? 1;
        p.gravity = sp.fall ?? 0;
        p.drag = sp.drag ?? 0;
        p.stretch = sp.stretch ?? 0;
        p.look = sp.look;
        p.pose = sp.pose ?? POSE.faces;
        p.spin = (sp.spin ?? 0) * (0.5 + rand() * 0.8) * (rand() < 0.5 ? -1 : 1);
        p.own = sp.own ?? 0;
        p.sway = sp.sway ?? 0;
        if (sp.lands !== undefined && high >= 0) {
          p.floor = high;
          p.bounce = sp.lands;
        }
        // A large cloud may fill more of the view than what a tyre leaves.
        p.large = sp.look === LOOK.puff && s > 1.3;
        p.always = sp.exact === true;
        particles.spawn(p);
      }
    }
  }

  /** The stars that go round a dizzy head, `radius` out and `height` over the middle of the hero. */
  crown(recipe: Recipe, radius: number, height: number): void {
    for (const sp of recipe) {
      for (let i = 0; i < sp.n; i++) {
        const p = this.particles.fresh();
        const [r, g, b] = sp.inks[i % sp.inks.length];
        p.x = radius;
        p.y = height;
        p.size0 = p.size1 = between(sp.size, this.rand(), 0.1);
        p.life = between(sp.life, this.rand(), 1);
        p.r = r;
        p.g = g;
        p.b = b;
        p.look = sp.look;
        p.pose = POSE.orbits;
        p.spin = sp.spin ?? 0;
        p.own = sp.own ?? 0;
        p.always = true;
        p.seed = (i + 0.02) / sp.n;
        this.particles.spawn(p);
      }
    }
  }
}

const ta = new THREE.Vector3();
const tb = new THREE.Vector3();

function between(r: Range | undefined, t: number, or: number): number {
  return r ? r[0] + (r[1] - r[0]) * t : or;
}

/** Two unit vectors spanning the plane with normal `n`. */
export function tangent(n: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): void {
  a.set(1, 0, 0).addScaledVector(n, -n.x);
  if (a.lengthSq() < 1e-6) a.set(0, 1, 0).addScaledVector(n, -n.y);
  a.normalize();
  b.crossVectors(n, a);
}
