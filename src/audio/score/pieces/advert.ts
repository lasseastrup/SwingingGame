/**
 * "Velvet". A commercial for a car nobody has asked for: vibraphone, brushes, more strings than the
 * product deserves. The tune is the hook at the speed of money: car — with — arms.
 *
 * At 86 a bar lasts 2.79 s, so the band comes in with the lights (5.6 s after the first note), and the
 * strings go up as the camera finds the car from the front.
 */
import type { Piece } from '../types';
import { REST, again, bars, comp, comps, slide } from './write';

const SWAY = 'x--..o--x-..o-..';
const BASS_I = 'D2:5 .:1 A2?:2 D3:5 .:1 C#3?:2';
const BASS_vi = 'B1:5 .:1 F#2?:2 B2:5 .:1 A2?:2';
const BASS_IV = 'G1:5 .:1 D2?:2 G2:5 .:1 F#2?:2';
const BASS_iii = 'F#1:5 .:1 C#2?:2 F#2:3 .:1 A2?:2 F#2?:2';
const BASS_ii = 'E2:5 .:1 B1?:2 E2:5 .:1 G2?:2';
const BASS_V = 'A1:5 .:1 E2?:2 A2:3 .:1 A1?:2 C#2:2';

// Rootless, and never the major seventh under a tune that sits on the root.
const I = 'F#3 A3 B3 E4';
const IV = 'F#3 A3 B3 D4';
const vi = IV;
const high = 'A3 B3 D4 F#4';
const iii = 'E3 A3 C#4 F#4';
const ii = 'G3 B3 D4 E4';
const Vs = 'G3 B3 D4 F#4';
const V = 'G3 C#4 E4 F#4';
const DOMINANT = `${comp(Vs, 'x--..o--x-..')} ${comp(V, 'o-..')}`;

export const advert: Piece = {
  bpm: 86,
  gain: 5.7,
  players: {
    strings: { i: 'strings', lufs: -24.5, pan: -0.25, hall: 0.45, tone: 7000 },
    seconds: { i: 'strings', lufs: -29, pan: 0.35, hall: 0.45, tone: 5200 },
    air: { i: 'flautando', lufs: -30, pan: 0.1, hall: 0.6 },
    vibes: { i: 'vibes', lufs: -25.5, pan: 0.4, hall: 0.35, echo: 0.12, loose: 9 },
    rhodes: { i: 'rhodes', lufs: -31.5, pan: -0.3, hall: 0.16, strum: 7, loose: 7 },
    harp: { i: 'harp', lufs: -29, pan: -0.55, hall: 0.5, echo: 0.1 },
    horn: { i: 'brass', lufs: -33, pan: -0.45, hall: 0.55, tone: 1500 },
    choir: { i: 'aah', lufs: -35, pan: 0, hall: 0.6 },
    bass: { i: 'upright', lufs: -25, hall: 0.05, loose: 5 },
    kick: { i: 'softKick', lufs: -31, hall: 0.05 },
    swirl: { i: 'brushSwirl', lufs: -37, pan: 0.15, hall: 0.12 },
    tap: { i: 'brushTap', lufs: -31, pan: 0.12, hall: 0.18, loose: 5 },
    ride: { i: 'ride', lufs: -37, pan: 0.45, hall: 0.12 },
    stick: { i: 'stick', lufs: -35, pan: -0.2, hall: 0.3, loose: 6 },
    shaker: { i: 'shaker', lufs: -39, pan: -0.5, hall: 0.1, loose: 6 },
    rise: { i: 'rise', lufs: -31, pan: 0, hall: 0.3 },
    glass: { i: 'glass', lufs: -33, hall: 0.6 },
  },
  sections: [
    // The dark. Something expensive is in it.
    {
      bars: 2,
      chords: 'I I',
      parts: {
        glass: 'D3?:16 | [D3 A3]?:16',
        air: '.:8 A4??:8 | [A4 E5]?:16',
        vibes: '.:6 A5?:2 .:4 E5?:4 | .:2 F#5?:3 C#5?:3 .:8',
        bass: 'D2?:14 .:2 | .:10 A1?:2 B1?:2 C#2:2',
        harp: '.:16 | .:8 D4:1 F#4 A4 B4 D5 F#5 A5 B5!',
        rise: '................ | ..o.............',
      },
    },
    // The lights. The car. Beige, at last, as it was meant to be.
    {
      bars: 4,
      chords: 'I vi IV Vsus/V',
      parts: {
        strings: 'D5:8~ B4 | F#5:12~ E5:4 | A4:8~ B4 | D5:12~ E5:4',
        seconds: 'F#4:16 | D5:12~ B4:4 | F#4:16 | A4:16',
        vibes: `${REST} | .:11 C#5?:1 D5?:1 F#5:3 | ${REST} | .:8 F#5?:2 E5?:2 C#5?:2 B4:2`,
        rhodes: `${comps([I, vi, IV], SWAY)} | ${DOMINANT}`,
        harp: `.:1 D4?:1 A4 D5 F#5 .:11 | ${REST} | .:1 G3?:1 D4 G4 B4 .:11 | ${REST}`,
        bass: bars(BASS_I, BASS_vi, BASS_IV, BASS_V),
        kick: 'x.....o.x.....o.',
        swirl: 'x...o...x...o...',
        tap: '....x..-....x.-.',
        ride: 'x...o..-x...o...',
        stick: 'x..x..x...x..x..',
        shaker: 'x-o-x-o-x-o-x-o-',
        rise: '................ | ................ | ................ | -...............',
      },
    },
    // The front three-quarters, from below. Absurdly confident.
    {
      bars: 4,
      chords: 'IV iii/vi ii Vsus/V',
      parts: {
        strings: 'D5:6~ E5:2~ F#5:8 | A5:8~ F#5:8 | G5:6~ F#5:2~ E5:4~ D5:4 | E5:8~ F#5:8',
        seconds: 'B4:16 | C#5:8~ D5:8 | B4:8~ B4:4~ G4:4 | D5:8~ C#5:8',
        choir: '[G3 D4]:16 | [A3 C#4]:8 [B3 D4]:8 | [G3 B3]:16 | [A3 D4]:8 [A3 C#4]:8',
        horn: 'B3:8~ D4:8 | A3:8~ F#3:8 | G3:12~ B3:4 | D4:8~ C#4:8',
        vibes: `${REST} | ${REST} | .:8 .:2 B4?:2 D5?:2 F#5:2 | .:8 A5?:2 F#5?:2 E5?:2 C#5:2`,
        rhodes: `${comp(high, SWAY)} | ${comp(iii, 'x--..o--')} ${comp(high, 'x-..o-..')} | ${comp(ii, SWAY)} | ${comp(Vs, 'x--..o--')} ${comp(V, 'x-..o-..')}`,
        harp: '.:1 G3?:1 D4 B4 G5 .:11 | .:1 F#4?:1 A4 C#5 F#5 .:11 | .:1 E4?:1 B4 D5 G5 .:11 | .:10 E4?:1 A4 C#5 E5 F#5 A5',
        bass: `${BASS_IV} | F#1:5 .:1 C#2?:2 B1:5 .:1 D2?:2 | ${BASS_ii} | ${BASS_V}`,
        kick: 'x.....o.x.....o.',
        swirl: 'x...o...x...o...',
        tap: '....x..-....x.-.',
        ride: 'x..ox..ox..ox..o',
        stick: 'x..x..x...x..x..',
        shaker: 'x-o-x-o-x-o-x-o-',
      },
    },
    // Somebody mentions the price. The vibraphone does not flinch.
    {
      bars: 4,
      chords: 'I vi ii Vsus/V',
      parts: {
        vibes: 'D5:3 B4:3 F#5:6 .:2 E5?:1 F#5?:1 | D5:4 .:2 B4?:2 A4?:4 .:4 | G5:3 F#5:3 D5:4 .:2 B4?:2 D5?:2 | E5:6 .:2 C#5?:2 E5?:2 F#5:4',
        air: '[F#4 A4]?:16 | [F#4 D5]?:16 | [B4 D5]?:16 | [A4 D5]?:8 [A4 C#5]?:8',
        rhodes: `${comps([I, vi, ii], SWAY)} | ${comp(Vs, 'x--..o--')} ${comp(V, 'x-..o-..')}`,
        bass: bars(BASS_I, BASS_vi, BASS_ii, BASS_V),
        kick: 'x.....o.x.....o.',
        swirl: 'x...o...x...o...',
        tap: '....x..-....x.-.',
        ride: 'x...o..-x...o...',
        stick: 'x..x..x...x..x..',
        shaker: 'x-o-x-o-x-o-x-o-',
      },
    },
    // Everything goes up, the finance as well.
    {
      bars: 4,
      chords: 'IV iii ii Vsus/V',
      parts: {
        strings: 'B4:4~ D5:4~ G5:8 | A5:6~ G5:2~ F#5:8 | E5:4~ F#5:4~ G5:4~ B5:4 | A5:16',
        seconds: 'G4:8~ B4:8 | C#5:16 | B4:8~ D5:8 | D5:8~ C#5:8',
        choir: '[G3 D4]:16 | [A3 C#4]:16 | [G3 B3]:8 [B3 D4]:8 | [A3 E4]:16',
        horn: 'D4:8~ B3:8 | A3:16 | B3:8~ G3:8 | A3:16',
        rhodes: `${comps(['A3 B3 D4', iii, ii], SWAY)} | ${comp(Vs, 'x--..o--')} ${comp(V, 'x-..o-..')}`,
        harp: `.:1 G3?:1 D4 B4 G5 .:11 | ${REST} | .:1 E4?:1 B4 D5 G5 .:11 | .:8 A3:1 C#4 E4 A4 C#5 E5 A5 C#6!`,
        bass: `${BASS_IV} | ${BASS_iii} | ${BASS_ii} | ${BASS_V}`,
        kick: 'x.....o.x.....o.',
        swirl: 'x...o...x...o...',
        tap: again(3, '....x..-....x.-.') + ' | ....x..-..x.xxxx',
        ride: 'x..ox..ox..ox..o',
        stick: 'x..x..x...x..x..',
        shaker: 'x-o-x-o-x-o-x-o-',
      },
    },
  ],
  loop: 1,
  pop: { spill: 'spill', then: 'limp', after: 4.9 },
};

/**
 * An arm has come out of the car. The strings slide off their chair, a stick goes on the floor and
 * bounces, somebody's elbow is on the piano. The vibraphone has its eyes closed and plays three more
 * notes, in time, the last of them alone in the room.
 */
export const spill: Piece = {
  bpm: 120,
  gain: 5.7,
  askew: true,
  players: {
    strings: { i: 'strings', lufs: -24, pan: -0.25, hall: 0.4, tone: 7000 },
    horn: { i: 'brass', lufs: -26, pan: -0.45, hall: 0.4, tone: 2600 },
    bass: { i: 'upright', lufs: -22, hall: 0.05 },
    rhodes: { i: 'rhodes', lufs: -25, pan: -0.3, hall: 0.2, strum: 14 },
    stick: { i: 'stick', lufs: -23, pan: 0.3, hall: 0.3 },
    crash: { i: 'crash', lufs: -31, pan: 0.45, hall: 0.25 },
    kick: { i: 'softKick', lufs: -25, hall: 0.05 },
    vibes: { i: 'vibes', lufs: -23.5, pan: 0.4, hall: 0.4, echo: 0.12 },
  },
  sections: [
    {
      bars: 2,
      chords: 'I I',
      parts: {
        strings: `${slide('A5', 'C#5', 7)} .:9 | ${REST}`,
        horn: `.:1 ${slide('D4', 'G3', 7)} .:8 | ${REST}`,
        bass: `.:1 ${slide('D3', 'E2', 6)} .:9 | ${REST}`,
        rhodes: `.:3 [E4 F4 G4 Bb4]:5 .:8 | ${REST}`,
        stick: '..X...x..x.xor-. | ..........o.....',
        crash: '....o........... | ................',
        kick: '....x.....o..... | ................',
        vibes: '.:4 D5:5.5 B4:5.5 .:1 | F#5?:10 .:6',
      },
    },
  ],
  loop: -1,
};

/**
 * “Keep reading.” So they keep playing: slower, those who are still there, in nearly the same key. The
 * vibraphone finds its wrong notes one at a time and puts them right.
 */
export const limp: Piece = {
  bpm: 74,
  gain: 6.7,
  askew: true,
  players: {
    bass: { i: 'upright', lufs: -25, hall: 0.05, loose: 34, cents: -18 },
    rhodes: { i: 'rhodes', lufs: -30, pan: -0.3, hall: 0.16, strum: 22, loose: 30, cents: -24 },
    vibes: { i: 'vibes', lufs: -24.5, pan: 0.4, hall: 0.35, loose: 24, cents: 12 },
    violin: { i: 'strings', lufs: -31, pan: -0.15, hall: 0.4, loose: 40, cents: -36, tone: 5200 },
    tap: { i: 'brushTap', lufs: -31, pan: 0.12, hall: 0.18, loose: 45 },
    swirl: { i: 'brushSwirl', lufs: -37, pan: 0.15, hall: 0.12, loose: 30 },
  },
  sections: [
    {
      bars: 4,
      chords: 'I vi IV V',
      parts: {
        bass: 'D2:5 .:3 A2?:4 .:4 | C2?:1~ B1:5 .:2 F#2?:3 .:5 | G2:4 .:4 F2?:1 F#2?:1 G2?:3 .:3 | A2:4 .:5 G#2?:1 A2?:2 .:4',
        rhodes: '.:2 [F#3 A3 B3 E4]?:5 .:9 | .:2 [F#3 A3 B3 D4]?:4 .:4 [F#3 A3 B3 D4]??:4 .:2 | .:2 [F#3 A3 Bb3 D4]?:1 [F#3 A3 B3 D4]?:5 .:8 | .:3 [G3 C#4 E4]?:5 .:8',
        vibes: 'D5:3 B4:3 F5:1.5 F#5:5 .:3.5 | .:5 E5?:2 D5?:4 .:5 | A4:3 C5:1.5 B4:3.5 D5?:6 .:2 | .:7 E5?:3 Eb5??:2 E5?:4',
        violin: `${REST} | .:8 F#5?:8 | D5?:7~ Eb5:2~ D5?:5 .:2 | ${REST}`,
        tap: '....x......-x... | ....x........x.. | .....x.....-x... | ....x......o....',
        swirl: 'o.......o....... | o.......o....... | o............... | o.......o.......',
      },
    },
  ],
  loop: 0,
};
