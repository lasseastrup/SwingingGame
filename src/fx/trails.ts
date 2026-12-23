/**
 * What the car leaves behind it because it has been paid to (`contracts/cosmetics.ts`: `TrailId`), and
 * what comes off wheels that are not, strictly speaking, wheels.
 */
import type { TrailId, WheelsId } from '../contracts/cosmetics';
import type { Recipe } from './bursts';
import { LOOK, POSE } from './looks';
import { linearRgb } from './ribbon';

const ink = (...hexes: number[]) => hexes.map((h) => linearRgb(h));
const GOLD = ink(0xffd23f, 0xffb224, 0xffe57e);

export interface Trail {
  /** So many of these for every metre driven, flown or swung. */
  each: readonly { recipe: Recipe; perMetre: number }[];
}

export const TRAILS: Readonly<Record<TrailId, Trail | null>> = {
  none: null,
  // (The bands are a ribbon: glow.ts.)
  rainbow: { each: [{ recipe: [{ look: LOOK.twinkle, n: 1, speed: [0.3, 1.5], cone: 3, from: 0.5, size: [0.09, 0.2], life: [0.4, 0.9], inks: ink(0xffffff, 0xfff0a0), drag: 1.5, carry: 0.1 }], perMetre: 0.3 }] },
  bubbles: { each: [{ recipe: [{ look: LOOK.bubble, n: 1, speed: [0.3, 1.5], cone: 1.5, from: 0.5, size: [0.045, 0.15], life: [1.2, 2.8], inks: ink(0xffffff), own: 0.1, fall: -0.6, drag: 1.6, sway: 0.7, carry: 0.14 }], perMetre: 1.1 }] },
  petals: { each: [{ recipe: [{ look: LOOK.petal, pose: POSE.tumbles, n: 1, speed: [0.4, 2], cone: 1.4, from: 0.5, size: [0.055, 0.095], life: [1.5, 2.8], inks: ink(0xffa6c4, 0xffc9d8, 0xff83ab, 0xfff0f0), fall: 3, drag: 3, sway: 1.1, lands: 0, spin: 5, carry: 0.14 }], perMetre: 2.4 }] },
  // The Department's shredder: their paper, in strips.
  confetti: { each: [{ recipe: [{ look: LOOK.confetti, pose: POSE.tumbles, n: 1, speed: [0.5, 2.4], cone: 1.4, from: 0.45, size: [0.05, 0.09], life: [1.5, 2.8], inks: ink(0xfffaf0, 0xfdf0d2, 0xf2f4fa, 0xe5533f, 0x9fc4e8), fall: 4, drag: 3, sway: 0.9, lands: 0, spin: 10, carry: 0.16 }], perMetre: 2.6 }] },
  stars: {
    each: [
      { recipe: [{ look: LOOK.star, n: 1, speed: [0.3, 1.6], cone: 1.6, from: 0.45, size: [0.06, 0.12], life: [0.7, 1.4], inks: GOLD, own: 0.85, fall: 1.4, drag: 1.6, sway: 0.2, spin: 5, carry: 0.14 }], perMetre: 0.95 },
      { recipe: [{ look: LOOK.twinkle, n: 1, speed: [0.2, 1], cone: 3, from: 0.6, size: [0.07, 0.16], life: [0.35, 0.8], inks: ink(0xffffff, 0xfff0a0), drag: 1.5, carry: 0.1 }], perMetre: 0.5 },
    ],
  },
  pizza: {
    each: [
      { recipe: [{ look: LOOK.pizza, pose: POSE.tumbles, n: 1, speed: [0.8, 2.6], cone: 1.1, from: 0.3, lift: [1, 2.6], size: [0.11, 0.15], life: [1.2, 2], inks: ink(0xffffff), fall: 11, drag: 0.8, lands: 0.16, spin: 8, carry: 0.2 }], perMetre: 0.45 },
      { recipe: [{ look: LOOK.confetti, pose: POSE.tumbles, n: 1, speed: [0.5, 2], cone: 1.3, from: 0.4, size: [0.018, 0.035], life: [0.8, 1.4], inks: ink(0x3f8f35, 0xc42a16, 0xffd25a, 0x2a2420), fall: 9, drag: 1.2, lands: 0, spin: 9, carry: 0.16 }], perMetre: 1.1 },
    ],
  },
  question: { each: [{ recipe: [{ look: LOOK.question, n: 1, speed: [0.3, 1.3], cone: 1.4, from: 0.45, lift: [0.3, 1.2], size: [0.1, 0.19], life: [0.9, 1.7], inks: ink(0xffd23f, 0xff6b57, 0x6cc5ff, 0xfff3dc), own: 0.75, drag: 1.6, sway: 0.3, spin: 4, carry: 0.14 }], perMetre: 0.7 }] },
  moondust: {
    each: [
      { recipe: [{ look: LOOK.puff, n: 1, speed: [0.2, 1], cone: 2, from: 0.35, size: [0.09, 0.16], grow: 3, life: [0.7, 1.4], inks: ink(0xc3cbe6, 0xe3e8f6), alpha: 0.3, own: 0.35, drag: 1.6, carry: 0.12 }], perMetre: 0.7 },
      { recipe: [{ look: LOOK.twinkle, n: 1, speed: [0.2, 1.3], cone: 3, from: 0.6, size: [0.045, 0.12], life: [0.5, 1.5], inks: ink(0xdfe8ff, 0xbcd0ff, 0xffffff), fall: 0.4, drag: 1.4, sway: 0.4, carry: 0.1 }], perMetre: 1.3 },
    ],
  },
};

/** What a drift takes off the wheels, so many a second: donuts moult, records play. */
export const SHEDS: Readonly<Partial<Record<WheelsId, { recipe: Recipe; rate: number }>>> = {
  cheese: { rate: 16, recipe: [{ look: LOOK.chunk, pose: POSE.tumbles, n: 1, speed: [1.5, 5], cone: 1, size: [0.02, 0.045], life: [0.6, 1.2], inks: ink(0xffc93c, 0xffdc70), fall: 14, drag: 0.4, lands: 0.25, spin: 10, carry: 0.45 }] },
  donut: { rate: 26, recipe: [{ look: LOOK.confetti, pose: POSE.tumbles, n: 1, speed: [1.5, 5.5], cone: 1.1, size: [0.018, 0.028], life: [0.6, 1.2], inks: ink(0xff5a4a, 0x4fb2ff, 0xffe03a, 0xffffff, 0x6bd15a, 0xff86b8), fall: 13, drag: 0.6, lands: 0.3, spin: 14, carry: 0.45 }] },
  cookie: { rate: 18, recipe: [{ look: LOOK.chunk, pose: POSE.tumbles, n: 1, speed: [1.5, 5], cone: 1, size: [0.018, 0.045], life: [0.6, 1.2], inks: ink(0xc98d4e, 0xa86c34, 0x3a2116), fall: 14, drag: 0.4, lands: 0.25, spin: 10, carry: 0.45 }] },
  melon: { rate: 24, recipe: [{ look: LOOK.drop, n: 1, speed: [2, 6], cone: 1, size: [0.018, 0.04], life: [0.4, 0.8], inks: ink(0xf0303a, 0xff5a4e), fall: 15, drag: 0.5, stretch: 0.018, carry: 0.45 }] },
  vinyl: { rate: 7, recipe: [{ look: LOOK.note, n: 1, speed: [0.5, 1.6], cone: 1.2, lift: [0.9, 2], size: [0.1, 0.16], life: [0.8, 1.4], inks: ink(0x2a2438, 0xff5a4a, 0x2f8ee0), own: 0.4, fall: -0.4, drag: 1.4, sway: 0.4, spin: 4, carry: 0.4 }] },
  wagon: { rate: 9, recipe: [{ look: LOOK.splinter, pose: POSE.tumbles, n: 1, speed: [1.5, 5], cone: 1, size: [0.04, 0.09], life: [0.6, 1.2], inks: ink(0xc08a4e, 0xa87038), fall: 14, drag: 0.4, lands: 0.3, spin: 11, carry: 0.45 }] },
  gold: { rate: 12, recipe: [{ look: LOOK.twinkle, n: 1, speed: [0.5, 2.5], cone: 1.4, from: 0.15, size: [0.07, 0.15], life: [0.25, 0.6], inks: GOLD, drag: 1.5, carry: 0.6 }] },
};
