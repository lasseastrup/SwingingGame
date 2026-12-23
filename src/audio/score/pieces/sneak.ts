/**
 * On tiptoe. Plucked strings, and one clarinet whose nerves are not up to it. Its idea of the hook is
 * D, B flat, F sharp: the same shape, holding its breath. When an arm pops out it squeaks, and
 * everybody has to start again.
 */
import type { Piece } from '../types';
import { REST, again, bars } from './write';

/** Eighths, plucked: a foot, a pause, the other foot. */
const feet = (...n: string[]): string => n.map((x) => (x === '.' ? '.:4' : `${x}:2' .:2`)).join(' ');
const CREEP = 'D3:3 .:1 C#3:3 .:1 C3:3 .:1 B2:3 .:1';

export const sneak: Piece = {
  bpm: 110,
  gain: 8.5,
  players: {
    pizz: { i: 'pizz', lufs: -25, pan: -0.35, hall: 0.22, loose: 6 },
    high: { i: 'pizz', lufs: -30, pan: 0.4, hall: 0.26, loose: 6, strum: 5 },
    clarinet: { i: 'clarinet', lufs: -25.5, pan: 0.2, hall: 0.3, loose: 9 },
    bassoon: { i: 'bassoon', lufs: -26, pan: -0.15, hall: 0.2, loose: 6 },
    air: { i: 'flautando', lufs: -36, pan: 0.1, hall: 0.6 },
    block: { i: 'block', lufs: -33, pan: 0.5, hall: 0.3 },
    triangle: { i: 'triangle', lufs: -36, pan: -0.5, hall: 0.3 },
    tap: { i: 'brushTap', lufs: -31, pan: 0.1, hall: 0.2, loose: 5 },
    swirl: { i: 'brushSwirl', lufs: -40, hall: 0.1 },
  },
  sections: [
    {
      bars: 8,
      chords: 'I I I I IV IV V V',
      parts: {
        pizz: bars(feet('D3', 'A3', 'D3', 'Bb3'), feet('D3', 'A3', 'G#3', 'A3'), feet('D3', 'A3', 'D3', 'Bb3'), feet('D3', 'F3', 'F#3', '.'), feet('G3', 'D4', 'G3', 'Eb4'), feet('G3', 'D4', 'C#4', 'D4'), feet('A3', 'E4', 'A3', 'F4'), feet('A3', 'G3', 'E3', 'C#3')),
        high: `${again(3, ".:2 [D4 F#4]?:2' .:2 [D4 F#4]?:2' .:2 [D4 F#4]?:2' .:2 [D4 F#4]?:2'")} | .:2 [D4 F#4]?:2' .:2 [D4 F#4]?:2' .:8 | ${again(2, ".:2 [G4 B4]?:2' .:2 [G4 B4]?:2' .:2 [G4 B4]?:2' .:2 [G4 B4]?:2'")} | .:2 [G4 C#5]?:2' .:2 [G4 C#5]?:2' .:2 [G4 C#5]?:2' .:2 [G4 C#5]?:2' | .:2 [G4 C#5]?:2' .:2 [G4 C#5]?:2' .:8`,
        clarinet: `${REST} | .:8 D5:1~ C#5~ D5' .:5 | ${REST} | .:8 D5:2' Bb4' F#4?:4 | ${REST} | .:8 G5:1~ F#5~ G5' .:5 | ${REST} | .:8 C#5:1~ E5~ G5~ Bb5 A5?:4`,
        block: 'x...o...x...o... | % | % | x...o...x....... | x...o...x...o... | % | % | x...o...x.......',
        tap: '..-...-...-...-.',
        swirl: 'o.......o.......',
        triangle: `${'................ | '.repeat(7)}............x...`,
      },
    },
    // Lower. Slower. Somebody is looking.
    {
      bars: 8,
      chords: 'I V IV Vsus/V I V I I',
      parts: {
        bassoon: `${CREEP} | Bb2:3 .:1 A2:3 .:1 G#2:3 .:1 A2:3 .:1 | ${CREEP} | Bb2:3 .:1 G#2:3 .:1 A2:6 .:2 | ${CREEP} | Bb2:3 .:1 A2:3 .:1 G#2:3 .:1 A2:3 .:1 | ${REST} | ${REST}`,
        pizz: `.:2 F#3?:2' .:2 F#3?:2' .:2 F#3?:2' .:2 F#3?:2' | .:2 E3?:2' .:2 E3?:2' .:2 E3?:2' .:2 E3?:2' | .:2 F#3?:2' .:2 F#3?:2' .:2 F#3?:2' .:2 F#3?:2' | .:2 E3?:2' .:2 E3?:2' .:2 E3?:2' .:4 | .:2 F#3?:2' .:2 F#3?:2' .:2 F#3?:2' .:2 F#3?:2' | .:2 E3?:2' .:2 E3?:2' .:2 E3?:2' .:2 E3?:2' | D3!:2' .:14 | .:8 D3?:2' .:2 A3?:2' .:2`,
        clarinet: `${REST} | D5:2' Bb4' F#4?:5 .:7 | ${REST} | .:4 A4?:1~ Bb4?~ A4?~ Bb4?~ A4~ Bb4~ A4~ Bb4~ A4' .:3 | .:12 E5?:1~ Eb5?~ D5?:2' | ${REST} | .:10 F#5?:1' .:1 F#5?:1' .:3 | F5:3 F#5?:1' .:12`,
        air: '[A4 F#5]??:16 | [A4 E5]??:16 | [A4 F#5]??:16 | [G4 E5]??:16 | [A4 F#5]?:16 | [G4 E5]?:16 | .:16 | .:16',
        block: 'x...o...x...o... | % | % | % | % | % | ....x...o...x... | o...............',
        tap: '-..-..-...-..-.. | % | % | % | % | % | ................ | ................',
        triangle: `x............... | ${'................ | '.repeat(5)}x............... | ................`,
      },
    },
  ],
  loop: 0,
  pop: { spill: 'fumble', then: 'sneak', after: 3.8 },
};

/** The clarinet's nerves. Then nobody moves for a bar and a half. */
export const fumble: Piece = {
  bpm: 110,
  gain: 8.5,
  askew: true,
  players: {
    squeak: { i: 'squeak', lufs: -20, pan: 0.2, hall: 0.35 },
    pizz: { i: 'pizz', lufs: -22, pan: -0.35, hall: 0.25, strum: 25 },
    block: { i: 'block', lufs: -27, pan: 0.5, hall: 0.3 },
    bassoon: { i: 'bassoon', lufs: -25, pan: -0.15, hall: 0.25 },
  },
  sections: [
    {
      bars: 2,
      chords: 'I I',
      parts: {
        squeak: '.X.............. | ................',
        pizz: `.:0.5 [D3 A3 Eb4 G#4]:1' .:14.5 | ${REST}`,
        block: '...x..x.xo-..... | ................',
        // It comes out by itself.
        bassoon: `${REST} | .:5 E2?:0.5~ C#2??:0.7 .:9.8`,
      },
    },
  ],
  loop: -1,
};
