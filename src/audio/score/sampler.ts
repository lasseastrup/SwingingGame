/** Which recording plays a note, and how fast: shared by the game's band and the tool that renders it for study. */
import { SPRITES } from '../sprites';
import type { Note } from './notation';
import type { BandSound } from './types';

/** Seconds a note takes to go once it is let go. Whatever is struck or plucked is let ring, more or less. */
const RELEASE: Partial<Record<BandSound, number>> = {
  strings: 0.3, flautando: 0.9, glass: 1.1, aah: 0.4, brass: 0.09, lowBrass: 0.11, clarinet: 0.07, bassoon: 0.07, whistle: 0.09,
  upright: 0.12, slap: 0.06, clav: 0.05, rhodes: 0.35, nylon: 0.25, pizz: 0.3, vibes: 1.2, toyPiano: 0.9, celesta: 1.2, harp: 1.4, glock: 1.2, timpani: 1,
  car: 0.12, with: 0.12, arms: 0.2,
};

export const releaseOf = (i: BandSound): number => RELEASE[i] ?? 0;

/** The take whose root is nearest. */
export function takeFor(i: BandSound, midi: number): number {
  const roots = SPRITES.sounds[i]?.[3];
  if (!roots) return 0;
  let best = 0;
  for (let k = 1; k < roots.length; k++) if (Math.abs(roots[k] - midi) < Math.abs(roots[best] - midi)) best = k;
  return best;
}

/** The take for a note and wherever it slides to: the one nearest the middle of the way. */
export function takeForNote(i: BandSound, n: Note): number {
  if (!n.to) return takeFor(i, n.midi);
  let lo = n.midi;
  let hi = n.midi;
  for (const [, m] of n.to) (lo = Math.min(lo, m)), (hi = Math.max(hi, m));
  return takeFor(i, (lo + hi) / 2);
}

/** Playback rate that turns a take's root into `midi`, `cents` out of tune. */
export function rateFor(i: BandSound, take: number, midi: number, cents = 0): number {
  const root = SPRITES.sounds[i]?.[3]?.[take];
  return root === undefined ? 1 : Math.pow(2, (midi - root + cents / 100) / 12);
}

/** Gain that makes a note of this strength as loud as the player is asked to be. Every take is levelled. */
export function gainFor(i: BandSound, take: number, lufs: number, vel: number): number {
  const loud = SPRITES.sounds[i]?.[1][take]?.[2] ?? -20;
  return Math.pow(10, (lufs - loud) / 20) * Math.pow(vel, 1.6);
}
