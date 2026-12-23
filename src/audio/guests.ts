/**
 * Players of the band (`score/`) who sit in with the adaptive music. What they play is planned by the
 * composer like everything else; what it sounds like comes from the rack, as when they play a piece.
 * Until their instruments have been fetched the synthesisers are on their own, as they always were.
 */
import type { Stem } from './mix';
import type { Compiled, BandSound } from './score/types';
import type { Note } from './score/notation';

export interface Guest {
  i: BandSound;
  /** The layer they come and go with. */
  stem: Stem;
  /** Loudness of one note at full strength on the music's bus: its loudest 100 ms, in LUFS. */
  lufs: number;
  /** −1 … 1. */
  pan?: number;
  /** Nothing below this (Hz): the synthesiser has the bottom of the bass, the guest its fingers. */
  above?: number;
  /** Early or late by up to this (ms). */
  loose?: number;
  /** The notes they may be asked for (MIDI, both included). */
  range?: readonly [low: number, high: number];
}

export const GUESTS = {
  slap: { i: 'slap', stem: 'bass', lufs: -19, above: 190, loose: 1, range: [38, 56] },
  clav: { i: 'clav', stem: 'guitars', lufs: -19.5, pan: 0.45, loose: 3, range: [57, 69] },
  wah: { i: 'wah', stem: 'guitars', lufs: -19, pan: -0.5, loose: 3 },
  snare: { i: 'snare', stem: 'drumsFull', lufs: -18.5 },
  bongo: { i: 'bongo', stem: 'drumsFull', lufs: -25, pan: -0.55, loose: 3 },
  tamb: { i: 'tambourine', stem: 'drumsFull', lufs: -26.5, pan: 0.4, loose: 2 },
  brass: { i: 'brass', stem: 'horns', lufs: -17.5, pan: 0.18, loose: 4, range: [60, 81] },
  vibes: { i: 'vibes', stem: 'horns', lufs: -20, pan: -0.12, loose: 6, range: [66, 81] },
  whistle: { i: 'whistle', stem: 'horns', lufs: -22, pan: 0.08, range: [79, 91] },
  hands: { i: 'claps', stem: 'crowd', lufs: -16, loose: 5 },
  hey: { i: 'hey', stem: 'crowd', lufs: -17, pan: 0.1 },
  car: { i: 'car', stem: 'crowd', lufs: -16.5, pan: -0.12, range: [69, 74] },
  with: { i: 'with', stem: 'crowd', lufs: -16.5, pan: 0.12, range: [71, 71] },
  arms: { i: 'arms', stem: 'crowd', lufs: -16.5, range: [73, 78] },
  rise: { i: 'rise', stem: 'drumsCore', lufs: -22 },
  suck: { i: 'suck', stem: 'drumsCore', lufs: -21 },
} as const satisfies Record<string, Guest>;

export type GuestId = keyof typeof GUESTS;
export const GUEST_IDS = Object.keys(GUESTS) as GuestId[];

/**
 * A piece nobody ever plays: each guest over their whole range, so that the rack knows which takes to
 * have out for good.
 */
export const ROLL_CALL: Compiled = {
  piece: { bpm: 110, players: {}, sections: [], loop: -1 },
  steps: 0,
  loopStep: -1,
  tracks: GUEST_IDS.map((name) => {
    const { i, lufs, range = [0, 0] }: Guest = GUESTS[name];
    return { name, player: { i, lufs }, notes: Array.from({ length: range[1] - range[0] + 1 }, (_, k): Note => ({ at: 0, long: 1, midi: range[0] + k, vel: 1, nth: 0, to: null })) };
  }),
  chords: [],
  starts: [],
  packs: ['band-rhythm', 'band-lounge', 'band-brass', 'band-choir', 'band-song', 'band-small', 'band-strings'],
};
