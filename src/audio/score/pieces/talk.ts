/**
 * Under a conversation: the band sits back, somebody snaps their fingers. The tempo is the city's own
 * (110), so that people can start and stop talking without the music minding. And the same band on the
 * radio of a garage, on a day when nobody is in a hurry.
 */
import type { Piece } from '../types';
import { REST, bars, comp } from './write';

const I = 'F#3 A3 B3 E4';
const ii = 'G3 B3 D4 F#4';
const V = 'G3 B3 C#4 F#4';
const vi = 'A3 B3 D4 F#4';
const IV = 'F#3 A3 B3 D4';
const iii = 'E3 A3 C#4 F#4';
const A = '..x-......o-....';
const B = '....x-....o-....';

export const dialogue: Piece = {
  bpm: 110,
  swing: 0.6,
  swingOn: 8,
  gain: 5.3,
  players: {
    bass: { i: 'upright', lufs: -25.5, hall: 0.05, loose: 6 },
    rhodes: { i: 'rhodes', lufs: -31.5, pan: -0.25, hall: 0.18, strum: 6, loose: 8 },
    vibes: { i: 'vibes', lufs: -29, pan: 0.4, hall: 0.3, echo: 0.2, loose: 8 },
    snap: { i: 'snap', lufs: -33, pan: 0.2, hall: 0.25, loose: 6 },
    tap: { i: 'brushTap', lufs: -29, pan: -0.1, hall: 0.15, loose: 6 },
    swirl: { i: 'brushSwirl', lufs: -36, pan: 0.1, hall: 0.1 },
    pizz: { i: 'pizz', lufs: -31, pan: -0.45, hall: 0.25, loose: 7 },
  },
  sections: [
    {
      bars: 8,
      chords: 'I I ii V I vi ii V',
      parts: {
        bass: 'D2:5 .:3 A2?:3 .:5 | D2:5 .:3 A2?:3 .:3 D2?:2 | E2:5 .:3 B2?:3 .:5 | A2:5 .:3 E2?:3 .:3 C#2?:2 | D2:5 .:3 A2?:3 .:3 C#3?:2 | B2:5 .:3 F#2?:3 .:3 D2?:2 | E2:5 .:3 G2?:3 .:3 G#2?:2 | A2:5 .:3 A2?:2 G2?:2 E2?:2 C#2?:2',
        rhodes: bars(comp(I, A), comp(I, B), comp(ii, A), comp(V, B), comp(I, A), comp(vi, B), comp(ii, A), comp(V, B)),
        vibes: `${REST} | ${REST} | ${REST} | .:4 A4?:2 B4?:2 D5?:6 .:2 | ${REST} | ${REST} | ${REST} | .:8 D5?:2 B4?:2 F#5?:4`,
        snap: '....x.......x...',
        tap: '........-.....-.',
        swirl: 'o.......o.......',
      },
    },
    {
      bars: 8,
      chords: 'IV iii ii V I vi ii/V I',
      parts: {
        bass: 'G2:5 .:3 D2?:3 .:3 G2?:2 | F#2:5 .:3 C#2?:3 .:3 F#2?:2 | E2:5 .:3 B2?:3 .:3 E2?:2 | A2:5 .:3 E2?:3 .:3 A2?:2 | D2:5 .:3 A2?:3 .:3 C#3?:2 | B2:5 .:3 F#2?:3 .:3 F#2?:2 | E2:5 .:3 A2:5 .:1 C#2?:2 | D2:8 .:8',
        rhodes: bars(comp(IV, A), comp(iii, B), comp(ii, A), comp(V, B), comp(I, A), comp(vi, B), `${comp(ii, 'x---....')} ${comp(V, 'x---....')}`, comp(I, 'x-------........')),
        pizz: `.:8 B3?:2 D4?:2 G4?:2 .:2 | ${REST} | .:8 G3?:2 B3?:2 E4?:2 .:2 | ${REST} | ${REST} | .:8 B3?:2 D4?:2 F#4?:2 .:2 | ${REST} | ${REST}`,
        vibes: `${REST} | ${REST} | ${REST} | .:4 E5?:2 C#5?:2 B4?:6 .:2 | ${REST} | ${REST} | ${REST} | .:4 A4?:2 B4?:2 D5?:8`,
        snap: '....x.......x... | % | % | % | % | % | % | ....x...........',
        tap: '........-.....-.',
        swirl: 'o.......o.......',
      },
    },
  ],
  loop: 0,
};

const LAZY = 'x-.....o-..x-...';

export const garage: Piece = {
  bpm: 82,
  swing: 0.6,
  swingOn: 16,
  gain: 7,
  players: {
    bass: { i: 'upright', lufs: -24, radio: true, loose: 12 },
    rhodes: { i: 'rhodes', lufs: -27, radio: true, strum: 10, loose: 12 },
    guitar: { i: 'nylon', lufs: -23.5, radio: true, loose: 16, hall: 0.05 },
    tap: { i: 'brushTap', lufs: -30, radio: true, loose: 8 },
    swirl: { i: 'brushSwirl', lufs: -34, radio: true },
    kick: { i: 'softKick', lufs: -30, radio: true },
    // Not on the radio: somebody under a car, who knows the tune.
    whistle: { i: 'whistle', lufs: -35, pan: 0.45, hall: 0.5, echo: 0.1, loose: 22 },
  },
  sections: [
    {
      bars: 8,
      chords: 'I vi ii V I vi ii V',
      parts: {
        bass: 'D2:5 .:1 A2?:2 F#2:4 A2?:2 C#3?:2 | B2:5 .:1 F#2?:2 D2:4 F#2?:2 D2?:2 | E2:5 .:1 B2?:2 G2:4 B2?:2 G#2?:2 | A2:5 .:1 E2?:2 G2:4 E2?:2 C#2?:2',
        rhodes: `${comp(I, LAZY)} | ${comp(vi, LAZY)} | ${comp(ii, LAZY)} | ${comp(V, LAZY)}`,
        guitar: `.:2 D4:2 B3:2 F#4:8 .:2 | .:4 F#4?:1 E4?:1 D4:4 .:6 | .:2 A3:2 B3:2 D4:6 E4?:2 D4?:2 | C#4:4 .:2 B3?:2 A3:6 .:2 | .:2 D4:2 B3:2 F#4:4 A4:6 | F#4:3 E4:1 D4:4 .:2 B3?:2 D4?:4 | G4:3 F#4:1 E4:2 D4:2 B3:6 .:2 | A3:2 B3:2 C#4:2 E4:8 .:2`,
        tap: '....x..-....x..o',
        swirl: 'o...-...o...-...',
        kick: 'x......o..x.....',
      },
    },
    {
      bars: 8,
      chords: 'IV iii ii V IV iii ii/V I',
      parts: {
        bass: 'G2:5 .:1 D2?:2 B1:4 D2?:2 G2?:2 | F#2:5 .:1 C#2?:2 A1:4 C#2?:2 F#2?:2 | E2:5 .:1 B1?:2 G2:4 F#2?:2 E2?:2 | A2:5 .:1 E2?:2 C#2:4 E2?:2 A2?:2 | G2:5 .:1 D2?:2 B1:4 D2?:2 G2?:2 | F#2:5 .:1 A2?:2 C#3:4 A2?:2 F#2?:2 | E2:5 .:1 G2?:2 A2:4 G2?:2 E2?:2 | D2:8 .:2 A1?:2 B1?:2 C#2?:2',
        rhodes: `${comp(IV, LAZY)} | ${comp(iii, LAZY)} | ${comp(ii, LAZY)} | ${comp(V, LAZY)} | ${comp(IV, LAZY)} | ${comp(iii, LAZY)} | ${comp(ii, 'x-.....o')} ${comp(V, 'x-.x-...')} | ${comp(I, 'x-------..o-....')}`,
        guitar: `B3:3 D4:3 G4:6 .:4 | ${REST} | .:4 G4?:2 F#4?:2 E4:4 B3:4 | ${REST} | B3:3 D4:3 G4:4 A4?:2 G4?:4 | F#4:6 E4?:2 C#4:6 .:2 | ${REST} | .:2 A3:2 B3:2 D4:10`,
        whistle: `${REST} | .:2 A5?:3~ F#5?:1~ C#5?:4 .:6 | ${REST} | .:2 G5?:2~ F#5?:2~ E5?:6 .:4 | ${REST} | ${REST} | .:4 D5?:2 B4?:2 F#5?:8 | ${REST}`,
        tap: '....x..-....x..o',
        swirl: 'o...-...o...-...',
        kick: 'x......o..x.....',
      },
    },
  ],
  loop: 0,
};
