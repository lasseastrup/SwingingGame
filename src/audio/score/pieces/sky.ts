/**
 * What is up there. `float`: the city's tune with nothing under its feet, half as fast; somebody plays
 * the saw. `moon`: vast, tender, few notes; the hook found again, a note a bar.
 */
import type { Piece } from '../types';
import { REST, bars } from './write';

const wave = (...n: string[]): string => `${n[0]}?:2 ` + n.slice(1).map((x) => `${x}?`).join(' ');

export const float: Piece = {
  bpm: 110,
  gain: 4.5,
  players: {
    pads: { i: 'glass', lufs: -30.5, hall: 0.5 },
    left: { i: 'flautando', lufs: -31, pan: -0.6, hall: 0.6 },
    right: { i: 'flautando', lufs: -31, pan: 0.6, hall: 0.6 },
    harp: { i: 'harp', lufs: -25.5, pan: -0.35, hall: 0.45, echo: 0.22, loose: 9 },
    // Slurred from end to end: a saw, a theremin, a person who whistles at the sky.
    saw: { i: 'whistle', lufs: -28.5, pan: 0.15, hall: 0.55, echo: 0.3 },
    celesta: { i: 'celesta', lufs: -27, pan: 0.5, hall: 0.45, echo: 0.3 },
    bass: { i: 'upright', lufs: -26, hall: 0.12 },
    heart: { i: 'softKick', lufs: -32, hall: 0.1 },
    swirl: { i: 'brushSwirl', lufs: -39, pan: 0.2, hall: 0.4 },
    pizz: { i: 'pizz', lufs: -30, pan: -0.5, hall: 0.35, echo: 0.2, from: 0.35 },
    choir: { i: 'aah', lufs: -35, hall: 0.6, tone: 2600, from: 0.5 },
  },
  sections: [
    {
      bars: 8,
      chords: 'IV IV iii iii ii ii Vsus V',
      parts: {
        pads: '[G3 D4 F#4]:16 | [G3 D4 F#4]:16 | [F#3 C#4 E4]:16 | [F#3 C#4 E4]:16 | [E3 B3 G4]:16 | [E3 B3 G4]:16 | [G3 A3 D4]:16 | [G3 A3 C#4]:16',
        left: 'B4:16 | A4:16 | A4:16 | C#5:16 | B4:16 | B4:16 | B4:16 | C#5:16',
        right: 'D5:16 | C#5:16 | E5:16 | A4:16 | D5:16 | F#5:16 | E5:16 | G5:16',
        saw: `D6:8~ B5:8~ | F#6:12~ E6:4 | .:8 C#6?:4~ E6?:4~ | A5:12 .:4 | A5:8~ B5:8~ | D6:12~ B5:4 | .:8 E6?:4~ D6?:4~ | C#6:12 .:4`,
        harp: bars(wave('G3', 'D4', 'A4', 'B4', 'F#5', 'B4', 'A4', 'D4'), `${wave('G3', 'D4', 'A4', 'B4')} .:8`, wave('F#3', 'C#4', 'A4', 'C#5', 'E5', 'C#5', 'A4', 'C#4'), `${wave('F#3', 'C#4', 'A4', 'C#5')} .:8`, wave('E3', 'B3', 'G4', 'B4', 'F#5', 'B4', 'G4', 'B3'), `${wave('E3', 'B3', 'G4', 'B4')} .:8`, wave('A3', 'D4', 'G4', 'B4', 'E5', 'B4', 'G4', 'D4'), `${wave('A3', 'C#4', 'G4', 'B4')} .:8`),
        bass: 'G1:12 .:4 | .:16 | F#1:12 .:4 | .:16 | E1:12 .:4 | .:16 | A1:12 .:4 | .:8 A1?:4 .:4',
        heart: 'x.o............. | ................ | x.o............. | ................ | x.o............. | ................ | x.o............. | ................',
        swirl: 'o...............',
        pizz: '.:4 B4?:2 .:6 D5?:2 .:2 | .:16 | .:4 C#5?:2 .:6 A4?:2 .:2 | .:16 | .:4 B4?:2 .:6 G4?:2 .:2 | .:16 | .:4 D5?:2 .:6 B4?:2 .:2 | .:16',
      },
    },
    {
      bars: 8,
      chords: 'IV IV I I ii ii Vsus V',
      parts: {
        pads: '[G3 D4 F#4]:16 | [G3 D4 F#4]:16 | [A3 D4 E4]:16 | [A3 D4 F#4]:16 | [E3 B3 G4]:16 | [E3 B3 G4]:16 | [G3 A3 D4]:16 | [G3 A3 C#4]:16',
        left: 'B4:16 | A4:16 | A4:16 | F#4:16 | B4:16 | B4:16 | B4:16 | C#5:16',
        right: 'F#5:16 | D5:16 | E5:16 | D5:16 | D5:16 | F#5:16 | E5:16 | E5:16',
        celesta: `D6:2 B5 F#6:4 .:8 | .:8 A5?:2 B5? D6?:4 | ${REST} | .:4 A5?:2 F#5? E5? .:6 | G5:2 B5 D6:4 .:8 | .:8 F#5?:2 A5? B5?:4 | ${REST} | .:4 G5?:2 E5? C#5? .:6`,
        saw: `${REST} | ${REST} | A5:8~ F#5?:8~ | E5:12 .:4 | ${REST} | ${REST} | D6:8~ C#6:8~ | B5:4~ A5:8 .:4`,
        choir: '[G3 D4]?:16 | [G3 D4]?:16 | [A3 E4]?:16 | [A3 D4]?:16 | [G3 B3]?:16 | [G3 B3]?:16 | [A3 E4]?:16 | [A3 E4]?:16',
        harp: `${wave('G3', 'D4', 'A4', 'B4', 'F#5', 'B4', 'A4', 'D4')} | ${REST} | ${wave('D3', 'A3', 'E4', 'F#4', 'A4', 'F#4', 'E4', 'A3')} | ${REST} | ${wave('E3', 'B3', 'G4', 'B4', 'F#5', 'B4', 'G4', 'B3')} | ${REST} | ${wave('A3', 'D4', 'G4', 'B4', 'E5', 'B4', 'G4', 'D4')} | ${REST}`,
        bass: 'G1:12 .:4 | .:16 | D2:12 .:4 | .:16 | E1:12 .:4 | .:16 | A1:12 .:4 | .:8 A1?:4 .:4',
        heart: 'x.o............. | ................ | x.o............. | ................ | x.o............. | ................ | x.o............. | ................',
        swirl: 'o...............',
        pizz: `${REST} | .:4 A4?:2 .:6 B4?:2 .:2 | ${REST} | ${REST} | ${REST} | .:4 G4?:2 .:6 D5?:2 .:2 | ${REST} | ${REST}`,
      },
    },
  ],
  loop: 0,
};

export const moon: Piece = {
  bpm: 54,
  gain: 2.5,
  players: {
    deep: { i: 'glass', lufs: -25, hall: 0.4 },
    left: { i: 'flautando', lufs: -29, pan: -0.65, hall: 0.7 },
    right: { i: 'flautando', lufs: -29, pan: 0.65, hall: 0.7 },
    harp: { i: 'harp', lufs: -28, pan: -0.3, hall: 0.6, echo: 0.2, loose: 14 },
    solo: { i: 'celesta', lufs: -24, pan: 0.05, hall: 0.6, echo: 0.35 },
    halo: { i: 'glass', lufs: -31, pan: 0.2, hall: 0.8 },
    choir: { i: 'aah', lufs: -34, hall: 0.8, tone: 1900 },
    dust: { i: 'celesta', lufs: -31, pan: 0.6, hall: 0.8, echo: 0.4 },
  },
  sections: [
    {
      bars: 8,
      chords: 'I I I vi IV IV Vsus Vsus',
      parts: {
        deep: 'D2:16 | D2:16 | D2:16 | B1:16 | G1:16 | G1:16 | A1:16 | A1:16',
        left: '[A3 E4]?:16 | [A3 F#4]?:16 | [A3 E4]:16 | [A3 D4]:16 | [B3 D4]:16 | [B3 D4]?:16 | [A3 D4]:16 | [A3 D4]?:16',
        right: `${REST} | [D4 A4]?:16 | [D4 A4]:16 | [F#4 A4]:16 | [F#4 A4]:16 | [D4 A4]?:16 | [E4 B4]:16 | [E4 G4]?:16`,
        harp: 'D3?:4 A3? E4? F#4? | .:16 | .:16 | B2?:4 F#3? D4? A4? | G2?:4 D3? B3? F#4? | .:16 | A2?:4 E3? D4? G4? | .:16',
        solo: `${REST} | ${REST} | D5:16 | B4:16 | F#5:16 | ${REST} | .:8 E5?:4 F#5?:4 | A5?:16`,
        halo: `${REST} | ${REST} | D5?:16 | B4?:16 | F#5:16 | F#5?:16 | E5?:16 | A4?:16`,
        dust: `.:10 A5?:2 E6??:4 | .:6 F#5??:2 .:8 | ${REST} | .:12 D6??:4 | ${REST} | .:6 B5??:2 D6?? .:2 A5??:4 | ${REST} | .:10 E6??:2 B5??:4`,
      },
    },
    {
      bars: 8,
      chords: 'vi iii IV I ii Vsus I I',
      parts: {
        deep: 'B1:16 | F#1:16 | G1:16 | D2:16 | E2:16 | A1:16 | D2:16 | D2?:16',
        left: '[A3 D4]:16 | [A3 C#4]:16 | [B3 D4]:16 | [A3 D4]:16 | [B3 E4]:16 | [B3 D4]:16 | [A3 E4]:16 | [A3 F#4]?:16',
        right: '[F#4 C#5]:16 | [E4 C#5]:16 | [F#4 A4]:16 | [F#4 A4]:16 | [G4 D5]:16 | [G4 E5]:16 | [F#4 A4]:16 | [D4 A4]?:16',
        choir: '[D3 F#3]??:16 | [C#3 F#3]??:16 | [D3 G3]?:16 | [D3 A3]?:16 | [E3 B3]?:16 | [E3 A3]?:16 | [D3 A3]??:16 | .:16',
        harp: `B2?:4 F#3? D4? A4? | .:16 | G2?:4 D3? B3? F#4? | .:16 | E3?:4 B3? G4? B4? | .:16 | D3?:4 A3? E4? F#4? | .:16`,
        solo: `A4:16 | B4:16 | E5:16 | D5?:8 F#5?:8 | G5:12 F#5?:4 | E5:8 B4:8 | ${REST} | ${REST}`,
        halo: `A4?:16 | B4?:16 | E5:16 | F#5?:16 | G5?:16 | E5?:16 | ${REST} | ${REST}`,
        dust: `${REST} | .:10 E6??:2 C#6??:4 | ${REST} | ${REST} | ${REST} | .:8 D6??:2 E6?? .:4 | .:6 A5?:2 F#6??:8 | .:4 D6??:4 B5?? F#6??`,
      },
    },
  ],
  loop: 0,
};
