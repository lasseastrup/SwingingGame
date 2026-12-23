/**
 * Cheerful hurry. Somebody whistles the hook, everybody claps where the question mark would be. The
 * busier it gets, the more of the street joins in.
 */
import type { Piece } from '../types';
import { REST, again, bars, comp } from './write';

const D = 'A3 D4 F#4';
const G = 'B3 D4 G4';
const A = 'A3 C#4 E4';
const As = 'A3 D4 E4';
const Bm = 'B3 D4 F#4';
const Fm = 'A3 C#4 F#4';
const Em = 'B3 E4 G4';
const UP = '..x...x...x...x.';
const strums = (...c: string[]): string => bars(...c.map((x) => comp(x, UP)));

const TUNE = 'D6:2 B5 F#6:6 .:6 | A5:2 B5 D6:6 .:2 E6:2~ D6 | D6:2 B5 F#6:4 E6:2 D6 B5:4 | A5:2 B5 D6 E6:8 .:2 | F#6:3 D6:1 B5:4 F#6:3 D6:1 B5:4 | G6:3 F#6:1 D6:4 E6:2 D6 B5:4 | A5:2 B5 D6 E6 F#6 E6 D6 C#6 | D6:6 .:10';
const OOM = 'D2:3 .:5 A2:3 .:3 F#2?:2 | G2:3 .:5 D2:3 .:3 C#2?:2 | D2:3 .:5 F#2:3 .:3 G2?:2 | A2:3 .:5 E2:3 .:3 A2?:2 | B2:3 .:5 F#2:3 .:3 A2?:2 | G2:3 .:5 D2:3 .:3 G2?:2 | A2:3 .:1 A2?:2 .:2 E2:3 .:1 C#2?:2 E2?:2 | D2:3 .:5 D2:2 A2 D3:2\' .:2';
const ANSWERS = '............x.x. | ............x.x. | ................ | ............x.x. | ............x... | ............x... | ................ | ........x.x.x...';
const eighths = (...notes: string[]): string => notes.map((n) => `${n}:2`).join(' ');

export const errand: Piece = {
  bpm: 110,
  swing: 0.54,
  gain: 6,
  players: {
    whistle: { i: 'whistle', lufs: -27, pan: 0.1, hall: 0.3, echo: 0.16, loose: 8 },
    clarinet: { i: 'clarinet', lufs: -26, pan: 0.35, hall: 0.3, loose: 6 },
    guitar: { i: 'nylon', lufs: -29, pan: -0.4, hall: 0.12, strum: 8, loose: 5 },
    pizz: { i: 'pizz', lufs: -29, pan: -0.55, hall: 0.22, loose: 5 },
    glock: { i: 'glock', lufs: -33, pan: 0.5, hall: 0.35, echo: 0.1 },
    bassoon: { i: 'bassoon', lufs: -27, pan: 0.25, hall: 0.2 },
    bass: { i: 'upright', lufs: -23, hall: 0.04, loose: 4 },
    claps: { i: 'claps', lufs: -23, pan: 0, hall: 0.25, loose: 4 },
    kick: { i: 'kick', lufs: -26, loose: 2 },
    tap: { i: 'brushTap', lufs: -29, pan: 0.1, hall: 0.15, loose: 4 },
    snare: { i: 'snare', lufs: -26, pan: 0.05, hall: 0.12, from: 0.45, loose: 2 },
    shaker: { i: 'shaker', lufs: -35, pan: 0.45, loose: 4 },
    hat: { i: 'hiHat', lufs: -37, pan: -0.3, from: 0.35 },
    tamb: { i: 'tambourine', lufs: -33, pan: 0.5, hall: 0.12, from: 0.55 },
    strings: { i: 'strings', lufs: -31, pan: -0.2, hall: 0.4, from: 0.5, tone: 6500 },
    brass: { i: 'brass', lufs: -29, pan: 0.25, hall: 0.25, from: 0.65 },
  },
  sections: [
    {
      bars: 8,
      chords: 'I IV I V vi IV Vsus/V I',
      parts: {
        whistle: TUNE,
        guitar: `${strums(D, G, D, A, Bm, G)} | ${comp(As, '..x...x.')} ${comp(A, '..x...x.')} | ${comp(D, '..x...x.x.x.x...')}`,
        bass: OOM,
        claps: ANSWERS,
        kick: 'x.......x.......',
        tap: '....x.......x..-',
        snare: '....x.......x..-',
        hat: '..x...x...x...x.',
        shaker: 'o.x.o.x.o.x.o.x.',
        tamb: '....x.......x...',
        strings: `${again(4, REST)} | D5?:16 | D5?:8~ B4 | E5?:8~ G5 | F#5?:8 .:8`,
      },
    },
    {
      bars: 8,
      chords: 'IV V iii vi ii V I I',
      parts: {
        clarinet: 'B4:4~ D5:2~ G5~ F#5:4~ E5 | C#5:4~ E5~ A5:6 .:2 | A5:3~ F#5:1~ C#5:4~ E5~ F#5 | D5:6~ B4:2~ D5:4~ F#5 | G5:3~ E5:1~ B4:4~ D5~ E5 | C#5:2~ D5~ E5~ G5~ F#5:4~ E5 | D5:2 B4 F#5:6 .:6 | A4:2 B4 D5:6 .:6',
        whistle: `${again(6, REST)} | .:8 D6?:2 B5? F#6?:4 | .:8 A5?:2 B5? D6?:4`,
        pizz: bars(
          eighths('G3', 'B3', 'D4', 'B3', 'G3', 'B3', 'D4', 'B3'),
          eighths('A3', 'C#4', 'E4', 'C#4', 'A3', 'C#4', 'E4', 'C#4'),
          eighths('F#3', 'A3', 'C#4', 'A3', 'F#3', 'A3', 'C#4', 'A3'),
          eighths('B3', 'D4', 'F#4', 'D4', 'B3', 'D4', 'F#4', 'D4'),
          eighths('E3', 'G3', 'B3', 'G3', 'E3', 'G3', 'B3', 'G3'),
          eighths('A3', 'C#4', 'E4', 'C#4', 'A3', 'C#4', 'E4', 'G4'),
          `D3:2 F#3 A3 F#3 D3 .:6`,
          `D3:2 F#3 A3 F#3 D3 .:6`,
        ),
        guitar: strums(G, A, Fm, Bm, Em, A, D, D),
        bass: 'G2:3 .:5 D2:3 .:3 G2?:2 | A2:3 .:5 E2:3 .:3 A2?:2 | F#2:3 .:5 C#2:3 .:3 F#2?:2 | B2:3 .:5 F#2:3 .:3 B2?:2 | E2:3 .:5 B1:3 .:3 E2?:2 | A2:3 .:5 E2:3 .:3 C#2?:2 | D2:3 .:5 A2:3 .:5 | D2:3 .:5 A2:2 F#2 D2 .:2',
        claps: '................ | % | % | % | % | % | ............x.x. | ............x.x.',
        kick: 'x.......x.......',
        tap: '....x.......x..-',
        snare: '....x.......x..-',
        hat: '..x...x...x...x.',
        shaker: 'o.x.o.x.o.x.o.x.',
        tamb: '....x.......x...',
        strings: 'D5?:16 | C#5?:8~ E5 | C#5?:16 | D5?:16 | B4?:8~ D5 | C#5?:8~ E5 | F#5?:16 | D5?:16',
        brass: `${again(6, REST)} | .:10 [F#4 A4 D5]:2' .:2 [F#4 A4 D5]:2' | .:10 [F#4 A4 D5]:2' .:2 [F#4 A4 D5]:2'`,
      },
    },
    // Everybody but the feet stops to think.
    {
      bars: 8,
      chords: 'I I IV IV I I Vsus V',
      parts: {
        bass: 'D2:2 .:2 D2?:2 F#2 A2 .:2 B2 A2 | % | G2:2 .:2 G2?:2 B2 D3 .:2 B2 G2? | % | D2:2 .:2 D2?:2 F#2 A2 .:2 B2 A2 | % | A2:2 .:2 A2?:2 D3 E3 .:2 D3 A2? | A2:2 .:2 A2?:2 C#3 E3 .:2 G2 E2',
        glock: `D6:2 B5 F#6:4 .:8 | .:8 A5?:2 B5? D6?:4 | D6:2 B5 F#6:4 .:8 | ${REST} | D6:2 B5 F#6:4 .:8 | .:8 A5?:2 B5? D6?:4 | ${REST} | ${REST}`,
        bassoon: `${REST} | .:8 .:2 D3:2' A2:2' D2:2' | ${REST} | .:8 .:2 G3:2' D3:2' G2:2' | ${REST} | .:8 .:2 D3:2' A2:2' D2:2' | ${REST} | ${REST}`,
        guitar: bars(...[D, D, G, G, D, D].map((c) => comp(c, 'o.....o...o.....')), comp(As, '..x...x...x...x.'), comp(A, 'x.x.x.x.x.x.x.x.')),
        claps: '....x.......x.x. | ....x.......x... | ....x.......x.x. | ....x.......x... | ....x.......x.x. | ....x.......x... | ....x.......x... | ....x...x...x.x.',
        kick: 'x.........x.....',
        tap: '-.-.-.-.-.-.-.-.',
        snare: '................ | % | % | % | % | % | ........-.-.---- | -.-.o.o.oooox.x.',
        shaker: 'x-o-x-o-x-o-x-o-',
        whistle: `${again(7, REST)} | A5?:2~ B5?~ C#6?~ D6?~ E6?~ F#6?~ G6~ A6`,
        brass: `${again(7, REST)} | .:8 [E4 G4 C#5]?:8`,
      },
    },
    {
      bars: 8,
      chords: 'I IV I V vi IV Vsus/V I',
      parts: {
        whistle: TUNE,
        glock: `.:16 | ${REST} | D6?:2 B5? F#6?:4 .:8 | ${REST} | F#6?:3 D6?:1 B5?:4 F#6?:3 D6?:1 B5?:4 | ${REST} | ${REST} | D6?:4 .:12`,
        guitar: `${strums(D, G, D, A, Bm, G)} | ${comp(As, '..x...x.')} ${comp(A, '..x...x.')} | ${comp(D, '..x...x.x.x.x...')}`,
        pizz: `${REST} | ${REST} | ${REST} | ${REST} | ${eighths('B3', 'D4', 'F#4', 'D4', 'B3', 'D4', 'F#4', 'D4')} | ${eighths('G3', 'B3', 'D4', 'B3', 'G3', 'B3', 'D4', 'B3')} | ${REST} | ${REST}`,
        bass: OOM,
        claps: ANSWERS,
        kick: 'x.......x.o.....',
        tap: '....x.......x..-',
        snare: '....x.......x..-',
        hat: '..x...x...x...x.',
        shaker: 'x-o-x-o-x-o-x-o-',
        tamb: '..o.x.o...o.x.o.',
        strings: 'A5?:8~ F#5 | G5?:8~ B5 | A5?:16 | E5?:8~ C#5 | D5?:16 | D5?:8~ B4 | E5?:8~ G5 | F#5?:8 .:8',
        brass: `.:10 [F#4 A4 D5]:2' .:4 | .:10 [G4 B4 D5]:2' .:4 | .:10 [F#4 A4 D5]:2' .:4 | [E4 A4 C#5]:6 .:10 | .:10 [F#4 B4 D5]:2' .:4 | .:10 [G4 B4 D5]:2' .:4 | [E4 A4 D5]:6 .:2 [E4 A4 C#5]:6 .:2 | .:8 [F#4 A4 D5]:2' [F#4 A4 D5]:2' [F#4 A4 D5]:4'`,
      },
    },
  ],
  loop: 0,
};
