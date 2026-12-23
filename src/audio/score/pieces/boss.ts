/**
 * The Department. A march for low brass, rubber stamp and typewriter, in triplicate. Its anthem is the
 * hook turned upside down (up a third, down a fifth): they have looked at the car and disagree.
 */
import type { Piece } from '../types';
import { REST, again, bars, comp } from './write';

const FILE_A = "D2:3 D2?:1 D2:2' .:2 F2:2' .:2 E2:2' .:2";
const FILE_B = "D2:3 D2?:1 D2:2' .:2 Bb1:4 A1:4";
const FILE_C = "G1:2' .:2 G#1:2' .:2 A1:6 .:2";

export const boss: Piece = {
  bpm: 104,
  gain: 3.5,
  players: {
    low: { i: 'lowBrass', lufs: -21.5, pan: -0.15, hall: 0.22 },
    brass: { i: 'brass', lufs: -25, pan: 0.2, hall: 0.28 },
    second: { i: 'brass', lufs: -28.5, pan: 0.4, hall: 0.28 },
    bassoon: { i: 'bassoon', lufs: -27, pan: 0.3, hall: 0.18 },
    strings: { i: 'strings', lufs: -28, pan: -0.3, hall: 0.3, from: 0.25 },
    pizz: { i: 'pizz', lufs: -28, pan: -0.5, hall: 0.2 },
    choir: { i: 'aah', lufs: -31, hall: 0.5, from: 0.45 },
    typing: { i: 'typeKey', lufs: -28, pan: 0.45, hall: 0.08, loose: 4 },
    bell: { i: 'typeBell', lufs: -29, pan: 0.5, hall: 0.2 },
    stamp: { i: 'stamp', lufs: -21, hall: 0.18 },
    timpani: { i: 'timpani', lufs: -25, pan: -0.1, hall: 0.3 },
    snare: { i: 'snare', lufs: -28, pan: 0.1, hall: 0.2, loose: 2 },
    kick: { i: 'kick', lufs: -25 },
    crash: { i: 'crash', lufs: -28, pan: -0.3, hall: 0.25 },
  },
  sections: [
    // Form 27B.
    {
      bars: 8,
      chords: 'I I I V I I I V',
      parts: {
        low: bars(FILE_A, FILE_B, FILE_A, FILE_C, FILE_A, FILE_B, FILE_A, FILE_C),
        bassoon: `${again(4, REST)} | D3:3 .:1 A2:2' .:2 F3:2' .:2 E3:2' .:2 | D3:3 .:1 F3:2' .:2 Bb3:4 A3:4 | D3:3 .:1 A2:2' .:2 F3:2' .:2 E3:2' .:2 | G3:2' .:2 G#3:2' .:2 A3:6 .:2`,
        typing: 'xooxooxoxooxoo.. | % | xoxoxooxooxoxo.. | xooxoxoxoo...... | xooxooxoxooxoo.. | % | xoxoxooxooxoxo.. | xoxoxoxoxoxo....',
        bell: '................ | ................ | ................ | ............x... | ................ | ................ | ................ | ............x...',
        stamp: '....x.......x... | % | % | ....x...x....... | ....x.......x... | % | % | ....x...x.......',
        kick: 'x.......x.......',
        snare: `${again(4, '................')} | o.oox.o.o.oox.oo | % | % | o.oox.o.x.oxoxox`,
        timpani: `${again(3, REST)} | .:8 A2:2 .:2 A2?:2 .:2 | ${again(3, REST)} | .:8 A2:2 A2? A2 A2`,
      },
    },
    // The anthem. All rise.
    {
      bars: 8,
      chords: 'I/IV ii/V I/IV V I ii V V',
      parts: {
        brass: "D5:4 F5 Bb4:8 | A4:4 G4 E4:8 | D5:4 F5 Bb5:8 | A5:4 G5:2 F5 E5:4 C#5 | F5:4 D5 A4:8 | G5:4 E5 Bb4:8 | A4:2 A4 Bb4:4 A4 G4 | A4:4' C#5' E5' A5'",
        second: "A4:4 A4 F4:8 | F4:4 E4 C#4:8 | A4:4 A4 F5:8 | F5:4 E5:2 D5 C#5:4 A4 | A4:4 A4 F4:8 | Bb4:4 G4 E4:8 | E4:2 E4 G4:4 E4 C#4 | E4:4' A4' C#5' E5'",
        low: "D2:4 .:4 Bb1:4 .:4 | G1:4 .:4 A1:4 .:4 | D2:4 .:4 Bb1:4 .:4 | A1:4 .:4 A1:4 C#2 | D2:4 .:4 F2:4 .:4 | G2:4 .:4 E2:4 .:4 | A1:4 .:4 C#2:4 .:4 | A1:4' A1' G1' A1'",
        pizz: ".:4 [A3 D4 F4]:2' .:6 [Bb3 D4 F4]:2' .:2 | .:4 [Bb3 D4 G4]:2' .:6 [A3 C#4 E4]:2' .:2 | .:4 [A3 D4 F4]:2' .:6 [Bb3 D4 F4]:2' .:2 | .:4 [A3 C#4 E4]:2' .:6 [A3 C#4 E4]:2' .:2 | .:4 [A3 D4 F4]:2' .:6 [A3 D4 F4]:2' .:2 | .:4 [G3 Bb3 D4]:2' .:6 [G3 Bb3 E4]:2' .:2 | .:4 [A3 C#4 E4]:2' .:6 [A3 C#4 G4]:2' .:2 | .:16",
        choir: '[D3 A3]:8 [D3 Bb3]:8 | [D3 G3]:8 [C#3 A3]:8 | [D3 A3]:8 [D3 Bb3]:8 | [C#3 A3]:16 | [D3 F3]:16 | [D3 G3]:8 [E3 G3]:8 | [C#3 A3]:16 | [E3 A3]:16',
        snare: 'x.oox.o.x.oox.oo',
        kick: 'x.......x.......',
        stamp: '................ | % | % | ............x... | ................ | % | % | x...x...x...x...',
        typing: `${again(3, '................')} | ....xoxoxoxo.... | ${again(3, '................')} | ................`,
        bell: `${again(3, '................')} | ..............x. | ${again(4, '................')}`,
        timpani: 'D3:4 .:4 Bb2:4 .:4 | G2:4 .:4 A2:4 .:4 | D3:4 .:4 Bb2:4 .:4 | A2:2 A2? A2 A2? A2 A2? A2 A2? | D3:4 .:12 | G2:4 .:12 | A2:4 .:12 | A2:4 A2 A2 A2',
        crash: `x............... | ${again(7, '................')}`,
      },
    },
    // The machine has a temperature.
    {
      bars: 8,
      chords: 'I I ii ii V V I V',
      parts: {
        strings: bars(comp('D4 F4 A4', 'x.x.X.x.x.x.X.x.'), comp('D4 F4 A4', 'x.x.X.x.x.x.X.x.'), comp('Eb4 G4 Bb4', 'x.x.X.x.x.x.X.x.'), comp('Eb4 G4 Bb4', 'x.x.X.x.x.x.X.x.'), comp('E4 G4 C#5', 'x.x.X.x.x.x.X.x.'), comp('F4 A4 D5', 'x.x.X.x.x.x.X.x.'), comp('G#4 B4 D5', 'x.x.X.x.X.x.X.x.'), 'A4:2 C#5 E5 A5 C#6:4 .:4'),
        low: "D2:6 .:2 D2:2' D2' Eb2:4 | D2:6 .:2 D2:2' D2' F2:4 | Eb2:6 .:2 Eb2:2' Eb2' E2:4 | Eb2:6 .:2 Eb2:2' Eb2' G2:4 | E2:6 .:2 E2:2' E2' F2:4 | F2:6 .:2 F2:2' F2' A2:4 | E2:4 .:4 E2:4 .:4 | A1:8 A1:4' .:4",
        brass: `${REST} | .:8 [A4 D5]:2' .:2 [A4 D5]:2' .:2 | ${REST} | .:8 [Bb4 Eb5]:2' .:2 [Bb4 Eb5]:2' .:2 | ${REST} | .:8 [A4 D5]:2' .:2 [A4 D5]:2' .:2 | [G#4 D5]:4 .:4 [B4 F5]:4 .:4 | [C#5 G5]:8 [C#5 A5]:4' .:4`,
        typing: 'xoxoxoxoxoxoxoxo | % | % | % | % | % | xxxxxxxxxxxxxxxx | ................',
        stamp: '....x.......x... | % | % | % | % | % | ....x...x...x... | ............X...',
        bell: `${again(7, '................')} | ........x.......`,
        kick: 'x.x.....x.x..... | % | % | % | % | % | x...x...x...x... | x.......x.......',
        snare: '....x..o....x..o | % | % | % | % | ....x..o....x.oo | oooooooooxoxxxxx | X.......X.......',
        timpani: 'D3:4 .:12 | D3:4 .:12 | Eb3:4 .:12 | Eb3:4 .:12 | E3:4 .:12 | F3:4 .:12 | E3:2 E3 E3 E3 E3 E3 E3 E3 | A2:8 A2:4 .:4',
        crash: `x............... | ${again(6, '................')} | x...............`,
      },
    },
  ],
  loop: 0,
};
