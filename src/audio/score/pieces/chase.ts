/**
 * A chase, as television used to have them: slap bass, a guitar that says wacka, bongos, and a brass
 * section that has seen worse. In the middle eight it turns out to be about the car: the hook, large.
 */
import type { Piece } from '../types';
import { REST, again, bars, comp } from './write';

const RIFF_A = 'D2:2 .:1 D2:1 .:2 C3:1 D3:1 .:2 A2:1 C3:1 .:1 G2:1 A2:1 C3:1';
const RIFF_B = 'D2:2 .:1 D2:1 .:2 C3:1 D3:1 .:2 D3:1 C3:1 A2:1 G2:1 F2:1 F#2:1';
const LICK = 'D5:1 .:1 D5:1 F5:1 F#5:2 A4:2 C5:2 A4:2 D5:2\' .:2';
/** Disco: the root, and itself an octave up. */
const pumping = (low: string, high: string): string => again(1, Array.from({ length: 4 }, () => `${low}:2 ${high}?:1 .:1`).join(' '));
const run = (...n: string[]): string => `${n.map((x) => `${x}?:1`).join(' ')} ${n.map((x) => `${x}?:1`).join(' ')}`;

export const chase: Piece = {
  bpm: 126,
  gain: 4.7,
  players: {
    bass: { i: 'slap', lufs: -22.5, loose: 2 },
    brass: { i: 'brass', lufs: -25, pan: 0.2, hall: 0.22, loose: 4 },
    low: { i: 'lowBrass', lufs: -28, pan: 0.35, hall: 0.2 },
    strings: { i: 'strings', lufs: -27.5, pan: -0.25, hall: 0.35, from: 0.3 },
    clav: { i: 'clav', lufs: -29, pan: -0.45, hall: 0.05, loose: 3 },
    wah: { i: 'wah', lufs: -29, pan: 0.5, hall: 0.08, loose: 3 },
    kick: { i: 'kick', lufs: -22.5 },
    snare: { i: 'snare', lufs: -22.5, hall: 0.1 },
    hat: { i: 'hiHat', lufs: -33, pan: 0.3 },
    open: { i: 'openHat', lufs: -32, pan: 0.3 },
    bongo: { i: 'bongo', lufs: -30, pan: -0.55, hall: 0.12, from: 0.25, loose: 3 },
    tamb: { i: 'tambourine', lufs: -32, pan: -0.35, from: 0.5 },
    claps: { i: 'claps', lufs: -25.5, hall: 0.2 },
    crash: { i: 'crash', lufs: -27, pan: -0.2, hall: 0.2 },
    toms: { i: 'tomLow', lufs: -26, pan: 0.25, hall: 0.15 },
    tomsHigh: { i: 'tomHigh', lufs: -26, pan: -0.15, hall: 0.15 },
  },
  sections: [
    {
      bars: 8,
      chords: 'I',
      parts: {
        bass: bars(RIFF_A, RIFF_B, RIFF_A, RIFF_B, RIFF_A, RIFF_B, RIFF_A, "D2:2' D2' F2' G2' G#2' A2' C3' C#3'"),
        clav: bars(...Array.from({ length: 4 }, () => `${comp('C4 F#4', 'x.ox..x.o.x.x.o.')} | ${comp('C4 E4', 'x.ox..x.o.xo..x.')}`)),
        wah: 'x.o.x.oox.o.x.oo',
        brass: `${REST} | .:6 [F#4 C5 E5]!:2' .:2 [F#4 C5 E5]:2' .:4 | ${REST} | ${LICK} | ${REST} | .:6 [F#4 C5 E5]!:2' .:2 [F#4 C5 E5]:2' .:4 | ${REST} | [F#4 C5 E5]:2' .:2 [G4 C#5 F5]:2' .:2 [G#4 D5 F#5]:2' .:2 [A4 C#5 G5]:4`,
        low: `${REST} | ${REST} | ${REST} | ${REST} | D2:4' .:12 | ${REST} | D2:4' .:8 C2:4 | D2:4' F2:4' G#2:4' A2:4`,
        strings: `${again(4, REST)} | .:8 D5:1 E5 F#5 G5 A5 B5 C6 D6 | D6!:4' .:12 | .:8 A4:1 B4 C5 D5 E5 F#5 G5 A5 | A5:1 B5 A5 B5 A5 B5 A5 B5 C6 B5 C6 B5 C6 B5 C#6 E6`,
        kick: 'x..x..x...x..x..',
        snare: '....X..o.o..X..o | % | % | ....X..o.o..X.xx | ....X..o.o..X..o | % | % | ....X..oX.x.Xxxx',
        hat: 'xoxoxoxoxoxoxoxo',
        open: '................ | ..............x.',
        bongo: 'x.xxo.x.x.xxo.xx',
        tamb: '..x...x...x...x.',
        crash: `x............... | ${again(7, '................')}`,
        toms: `${again(7, '................')} | ..............xx`,
      },
    },
    // It is only the car. It is late.
    {
      bars: 8,
      chords: 'IV V vi IV ii V IV Vsus/V',
      parts: {
        brass: 'D5:4 B4 F#5:8 | A4:4 B4 D5 C#5 | D5:4 B4 F#5:6 E5:2 | D5:4 E5 G5:8 | G5:6 F#5:2 E5:4 B4 | C#5:4 E5 A5:8 | G5:4 F#5:2 E5 D5:4 B4 | D5:8 C#5:6 .:2',
        low: 'G2:8 B2:8 | A2:8 E2:8 | B2:8 F#2:8 | G2:8 D2:8 | E2:8 G2:8 | A2:8 C#3:8 | G2:8 B2:8 | A2:8 A2:6 .:2',
        strings: bars(run('G4', 'B4', 'D5', 'G5', 'D5', 'B4', 'G4', 'B4'), run('A4', 'C#5', 'E5', 'A5', 'E5', 'C#5', 'A4', 'C#5'), run('B4', 'D5', 'F#5', 'B5', 'F#5', 'D5', 'B4', 'D5'), run('G4', 'B4', 'D5', 'G5', 'D5', 'B4', 'G4', 'B4'), run('E4', 'G4', 'B4', 'E5', 'B4', 'G4', 'E4', 'G4'), run('A4', 'C#5', 'E5', 'A5', 'E5', 'C#5', 'A4', 'C#5'), run('G4', 'B4', 'D5', 'G5', 'D5', 'B4', 'G4', 'B4'), 'A4:1 B4 C#5 D5 E5 F#5 G5 A5 B5 A5 G5 F#5 E5 D5 C#5 B4'),
        bass: bars(pumping('G2', 'G3'), pumping('A2', 'A3'), pumping('B2', 'B3'), pumping('G2', 'G3'), pumping('E2', 'E3'), pumping('A2', 'A3'), pumping('G2', 'G3'), 'A2:2 A3?:1 .:1 A2:2 A3?:1 .:1 A2:2 G2 F#2 E2'),
        clav: bars(comp('B3 D4', '..x...x...x...x.'), comp('C#4 E4', '..x...x...x...x.'), comp('D4 F#4', '..x...x...x...x.'), comp('B3 D4', '..x...x...x...x.'), comp('G3 B3', '..x...x...x...x.'), comp('C#4 E4', '..x...x...x...x.'), comp('B3 D4', '..x...x...x...x.'), comp('C#4 E4', '..x...x...x...x.')),
        kick: 'x...x...x...x...',
        snare: '....X.......X..o | % | % | ....X.......X.xx | ....X.......X..o | % | % | ....X.x.x.x.XxXx',
        open: '..x...x...x...x.',
        hat: 'x.o.x.o.x.o.x.o.',
        bongo: 'x.xxo.x.x.xxo.xx',
        tamb: 'x.x.x.x.x.x.x.x.',
        claps: '................ | ............x.x. | ................ | ................ | ................ | ................ | ................ | ................',
        crash: `x............... | ${again(3, '................')} | x............... | ${again(3, '................')}`,
      },
    },
    // Round the corner on two wheels.
    {
      bars: 8,
      chords: 'I I IV IV Vsus Vsus V V',
      parts: {
        bass: `${RIFF_A} | ${RIFF_B} | G2:2 .:1 G2:1 .:2 F3:1 G3:1 .:2 D3:1 F3:1 .:1 C3:1 D3:1 F3:1 | G2:2 .:1 G2:1 .:2 F3:1 G3:1 .:2 D3:1 C3:1 B2:1 A2:1 G2:1 G#2:1 | A2:1 A2? A2? A2? A2 A2? A2? A2? A2 A2? A2? A2? A2 A2? A2? A2? | % | A2:1 A2? A3 A2? A2 A2? G3 A2? A2 A2? E3 A2? A2 A2? C#3 A2? | A2:2' .:2 A2:2' .:2 A2:2' A2:2' C3:2' C#3:2'`,
        brass: `D5:2 B4 F#5:4 .:8 | ${REST} | G5:2 E5 B5:4 .:8 | ${REST} | [D4 G4 B4]?:16 | [E4 G4 D5]?:16 | [E4 A4 C#5]:16 | [E4 G4 C#5]:2' .:2 [E4 G4 C#5]:2' .:2 [G4 C#5 E5]:2' [G4 C#5 E5]:2' [A4 E5 G5]:4`,
        low: `D2:4' .:12 | ${REST} | G2:4' .:12 | ${REST} | A1:16 | A1:16 | A1:8 C#2:8 | A1:2' .:2 A1:2' .:2 A1:2' A1:2' A1:4`,
        strings: `.:8 A4:2 B4 D5:4 | ${REST} | .:8 D5:2 E5 G5:4 | ${REST} | E5:1 F#5 E5 F#5 E5 F#5 E5 F#5 E5 F#5 E5 F#5 E5 F#5 E5 F#5 | G5:1 A5 G5 A5 G5 A5 G5 A5 G5 A5 G5 A5 G5 A5 G5 A5 | A5:1 B5 A5 B5 A5 B5 A5 B5 A5 B5 A5 B5 A5 B5 A5 B5 | C#6:8 E6:6 .:2`,
        clav: `${comp('C4 F#4', 'x.ox..x.o.x.x.o.')} | ${comp('C4 E4', 'x.ox..x.o.xo..x.')} | ${comp('B3 F4', 'x.ox..x.o.x.x.o.')} | ${comp('B3 F4', 'x.ox..x.o.xo..x.')} | ${again(4, comp('G3 D4', 'o.o.o.o.o.o.o.o.'))}`,
        wah: 'x.o.x.oox.o.x.oo | % | % | % | o.o.o.o.o.o.o.o. | % | x.x.x.x.x.x.x.x. | ................',
        kick: 'x..x..x...x..x.. | % | % | % | x...x...x...x... | % | x.x.x.x.x.x.x.x. | x...x...x.x.x...',
        snare: `....X..o.o..X..o | % | % | ....X..oX..xX.xx | -.-.-.-.-.-.-.-. | -.-.-.-.o.o.o.o. | o.o.o.o.oooooooo | X...X...X.X.Xxxx`,
        hat: 'xoxoxoxoxoxoxoxo | % | % | % | x...x...x...x... | % | x.x.x.x.x.x.x.x. | ................',
        bongo: 'x.xxo.x.x.xxo.xx',
        toms: `${again(3, '................')} | ............x.xx | ${again(4, '................')}`,
        tomsHigh: `${again(3, '................')} | ........x.xx.... | ${again(4, '................')}`,
        claps: `${again(4, '................')} | ....x.......x... | % | ....x...x...x.x. | X...X...X.X.X...`,
        tamb: '..x...x...x...x.',
        crash: `x............... | ${again(7, '................')}`,
      },
    },
  ],
  loop: 0,
};
