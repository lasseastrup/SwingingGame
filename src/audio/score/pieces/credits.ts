/**
 * The song. The Announcer reads the titles once more, in time at last; the street sings the ones that
 * matter. In the middle everybody's music takes a bow: the clarinet, the Department, the Moon, the
 * commercial. Then the key goes up a tone, as it must, and since this is a car you can hear the gear.
 */
import type { Piece } from '../types';
import { THEME, THEME_AAH, THEME_ARMS, THEME_BRASS, THEME_CAR, THEME_CHORDS, THEME_HIGH, THEME_WITH } from '../theme';
import { REST, again, bars, comp, up } from './write';

const groove = (root: string, fifth: string, sixth: string, top: string, third: string): string => `${root}:3 ${root}?:1 .:2 ${fifth}:1 ${sixth}?:1 ${top}:2 .:2 ${fifth}:2 ${third}`;
const I = groove('D2', 'A2', 'B2', 'D3', 'F#2');
const vi = groove('B1', 'F#2', 'A2', 'B2', 'D2');
const IV = groove('G1', 'D2', 'E2', 'G2', 'B1');
const V = groove('A1', 'E2', 'F#2', 'A2', 'C#2');
const halves = (a: string, b: string): string => `${a}:3 ${a}?:1 .:2 ${a}:2 ${b}:3 ${b}?:1 .:2 ${b}:2`;
const BASS_THEME = bars(I, vi, IV, V, halves('D2', 'F#2'), halves('B1', 'G1'), halves('E2', 'A1'), "D2:3 D2?:1 .:4 D2:2' D2' D2:4'");

const SKANK = '..x...x...x...x.';
const guitars = bars(...['A3 D4 F#4', 'B3 D4 F#4', 'B3 D4 G4', 'A3 C#4 E4'].map((c) => comp(c, SKANK)), `${comp('A3 D4 F#4', '..x...x.')} ${comp('A3 C#4 F#4', '..x...x.')}`, `${comp('B3 D4 F#4', '..x...x.')} ${comp('B3 D4 G4', '..x...x.')}`, `${comp('B3 E4 G4', '..x...x.')} ${comp('A3 C#4 G4', '..x...x.')}`, comp('A3 D4 F#4', '..x...x.x.x.x...'));
const TICK = 'x.ox..x.o.x.x.o.';
const clavs = bars(comp('D4 F#4', TICK), comp('D4 F#4', TICK), comp('B3 D4', TICK), comp('C#4 E4', TICK), comp('D4 F#4', TICK), comp('D4 F#4', TICK), comp('B3 E4', TICK), comp('D4 F#4', 'x.ox....x.x.x...'));

const BEAT = 'x.....x.x..x....';
const CLAPS = '............x.x.';
const none = (n: number): string => again(n, '................');

export const credits: Piece = {
  bpm: 110,
  swing: 0.53,
  gain: 1.5,
  players: {
    gary: { i: 'gary', lufs: -18, hall: 0.12 },
    car: { i: 'car', lufs: -21, pan: -0.12, hall: 0.24 },
    with: { i: 'with', lufs: -21, pan: 0.12, hall: 0.24 },
    arms: { i: 'arms', lufs: -21, hall: 0.28 },
    hey: { i: 'hey', lufs: -21, pan: 0.1, hall: 0.25 },
    choir: { i: 'aah', lufs: -28.5, hall: 0.5, pump: 2.5 },
    brass: { i: 'brass', lufs: -26.5, pan: 0.25, hall: 0.24 },
    strings: { i: 'strings', lufs: -27, pan: -0.25, hall: 0.35, pump: 2 },
    bass: { i: 'slap', lufs: -21.5, loose: 2 },
    guitar: { i: 'nylon', lufs: -29, pan: -0.5, hall: 0.1, strum: 6, loose: 4 },
    clav: { i: 'clav', lufs: -30, pan: 0.45, hall: 0.05, loose: 3 },
    rhodes: { i: 'rhodes', lufs: -29, pan: -0.3, hall: 0.2, pump: 2 },
    kick: { i: 'kick', lufs: -21.5 },
    snare: { i: 'snare', lufs: -22.5, hall: 0.1 },
    claps: { i: 'claps', lufs: -21, hall: 0.2, loose: 4 },
    hat: { i: 'hiHat', lufs: -34, pan: 0.3 },
    open: { i: 'openHat', lufs: -33, pan: 0.3 },
    tamb: { i: 'tambourine', lufs: -31, pan: -0.4 },
    crash: { i: 'crash', lufs: -26, pan: -0.2, hall: 0.2 },
    toms: { i: 'tomLow', lufs: -25, pan: 0.25, hall: 0.12 },
    tomsHigh: { i: 'tomHigh', lufs: -25, pan: -0.15, hall: 0.12 },
    rise: { i: 'rise', lufs: -26, hall: 0.2 },
    gear: { i: 'gear', lufs: -19, hall: 0.12 },
    whistle: { i: 'whistle', lufs: -27, pan: 0.15, hall: 0.3, echo: 0.14 },
    clarinet: { i: 'clarinet', lufs: -23.5, pan: 0.2, hall: 0.25 },
    celesta: { i: 'celesta', lufs: -23.5, hall: 0.45, echo: 0.25 },
    vibes: { i: 'vibes', lufs: -23.5, pan: 0.2, hall: 0.3 },
    low: { i: 'lowBrass', lufs: -26, pan: 0.35, hall: 0.2 },
  },
  sections: [
    // 0. Hands first.
    {
      bars: 4,
      chords: 'I',
      parts: {
        claps: '....x.......x... | ....x.......x.x. | ....x.......x... | ....x...x...x.x.',
        kick: 'x...x...x...x... | % | x.....x.x..x.... | x...x...x...x...',
        bass: `${REST} | ${REST} | ${I} | D2:3 D2?:1 .:2 D2:2 F2:2' F#2' G2' G#2'`,
        hey: '................ | ............x... | ................ | ............X...',
        clav: `${REST} | ${REST} | ${comp('D4 F#4', TICK)} | ${comp('D4 F#4', TICK)}`,
        snare: `${none(3)} | ........x.x.xxxx`,
        hat: '................ | x.o.x.o.x.o.x.o. | xoxoxoxoxoxoxoxo | xoxoxoxoxoxoxoxo',
        brass: `${again(3, REST)} | .:8 [G4 C#5 E5]?:8`,
      },
    },
    // 1. He has read these before.
    {
      bars: 8,
      chords: 'I IV I V vi IV Vsus/V I',
      parts: {
        gary: 'C4:16 | C#4 | D4 | D#4 | E4 | F4 | F#4 | G4',
        claps: CLAPS,
        hey: '................ | ............x... | ................ | ............x... | ................ | ............x... | ................ | ............X...',
        bass: bars(I, IV, I, V, vi, IV, halves('A1', 'A1'), I),
        guitar: bars(...['A3 D4 F#4', 'B3 D4 G4', 'A3 D4 F#4', 'A3 C#4 E4', 'B3 D4 F#4', 'B3 D4 G4'].map((c) => comp(c, SKANK)), `${comp('A3 D4 E4', '..x...x.')} ${comp('A3 C#4 E4', '..x...x.')}`, comp('A3 D4 F#4', SKANK)),
        clav: bars(...['D4 F#4', 'B3 D4', 'D4 F#4', 'C#4 E4', 'D4 F#4', 'B3 D4', 'D4 E4', 'D4 F#4'].map((c) => comp(c, TICK))),
        kick: BEAT,
        snare: '....X.......X..o | % | % | ....X.......X.oo | ....X.......X..o | % | % | ....X..oX.x.XxXx',
        hat: 'xoxoxoxoxoxoxoxo',
        open: '..............x.',
        brass: `${REST} | .:12 [G4 B4 D5]:2' [G4 B4 D5]' | ${REST} | .:12 [A4 C#5 E5]:2' [A4 C#5 E5]' | ${REST} | .:12 [G4 B4 D5]:2' [G4 B4 D5]' | [E4 A4 D5]?:8 [E4 A4 C#5]? | .:8 [F#4 A4 D5]:2' [F#4 A4 D5]' [A4 D5 F#5]:4`,
        toms: `${none(3)} | ............x.xx | ${none(4)}`,
        crash: `x............... | ${none(7)}`,
      },
    },
    // 2. Everybody.
    {
      bars: 8,
      chords: THEME_CHORDS,
      parts: {
        car: THEME_CAR,
        with: THEME_WITH,
        arms: THEME_ARMS,
        brass: THEME_BRASS,
        strings: THEME_HIGH,
        choir: THEME_AAH,
        bass: BASS_THEME,
        guitar: guitars,
        clav: clavs,
        kick: 'x...x...x...x...',
        snare: '....X.......X..o | % | % | ....X.......X.xx | ....X.......X..o | % | % | ....X...X.X.X...',
        claps: '....x.......x... | % | % | ....x.......x.x. | ....x.......x... | % | % | ........x.x.x...',
        hat: 'xoxoxoxoxoxoxoxo',
        open: '..x...x...x...x.',
        tamb: 'x.o.x.o.x.o.x.o.',
        crash: `x............... | ${none(3)} | x............... | ${none(3)}`,
      },
    },
    // 3. A bow each: nerves, the Department, the Moon, the commercial.
    {
      bars: 8,
      chords: 'I I IV V vi IV ii V',
      parts: {
        clarinet: `D5:2' Bb4' F#4:4 .:8 | .:4 D5:1~ C#5~ D5' .:1 D5:2' Bb4' F#4:4 | ${again(6, REST)}`,
        low: `${REST} | ${REST} | D3:4 F3 Bb2:8 | A2:4 G2 E3:6 .:2 | ${again(4, REST)}`,
        brass: `${REST} | ${REST} | D4:4 F4 Bb3:8 | A3:4 G3 E4:6 .:2 | ${again(4, REST)}`,
        celesta: `${again(4, REST)} | D5:4 B4 F#5:8 | .:4 A5?:2 B5? E6:8 | ${REST} | ${REST}`,
        choir: `${again(4, REST)} | [B3 F#4]:16 | [B3 D4]:16 | ${REST} | ${REST}`,
        vibes: `${again(6, REST)} | G5:3 F#5 D5:4 B4?:2 D5?:4 | E5:4 C#5:2 E5? F#5:4 A5:4`,
        rhodes: `${again(4, REST)} | [A3 B3 D4 F#4]:16 | [F#3 A3 B3 D4]:16 | ${comp('G3 B3 D4 E4', 'x--..o--x-..o-..')} | ${comp('G3 B3 C#4 F#4', 'x--..o--x-..x---')}`,
        bass: bars(I, I, "D2:4' D2' Bb1:4' F2'", "A1:4' E2' A1' C#2'", vi, IV, 'E2:5 .:1 B1?:2 E2:5 .:1 G2?:2', 'A1:5 .:1 E2?:2 A2:4 G2:2 E2'),
        kick: `${BEAT} | ${BEAT} | x...x...x...x... | % | x............... | % | x.....o.x.....o. | x.......x.x.x...`,
        claps: `${CLAPS} | ${CLAPS} | ................ | % | % | % | ....x.......x... | ....x.......x...`,
        snare: '....o..o....o..o | % | x.xxx.x.x.xxx.xx | x.xxx.x.x.xxxxxx | ................ | % | % | ............xxxx',
        hat: 'xoxoxoxoxoxoxoxo | % | ................ | % | % | % | x.o.x.o.x.o.x.o. | %',
        tamb: `${none(6)} | ..x...x...x...x. | %`,
        rise: `${none(4)} | ................ | ................ | ....x........... | ................`,
      },
    },
    // 4. Up on the roof for a moment.
    {
      bars: 8,
      chords: 'IV IV iii vi ii ii Vsus V',
      parts: {
        arms: `D5:16 | ${REST} | C#5:16 | D5:16 | ${REST} | ${REST} | .:8 B4:4 .:4 | .:8 C#5:4 .:4`,
        car: `${again(6, REST)} | A4:4 .:12 | A4:4 .:12`,
        with: `${again(6, REST)} | .:4 A4 .:8 | .:4 B4 .:8`,
        whistle: `.:8 D6?:4~ B5?:4~ | F#6:12~ E6:4 | .:8 E6?:4~ C#6?:4~ | B5:12 .:4 | .:8 E6?:4~ D6?:4~ | B5:8~ G5:8 | ${REST} | ${REST}`,
        strings: 'B4:8~ D5 | F#5:16 | E5:8~ C#5 | D5:16 | B4:8~ D5 | G5:16 | E5:8~ G5 | E5:8~ A5',
        choir: '[B3 D4]:16 | [B3 D4]:16 | [A3 C#4]:16 | [B3 D4]:16 | [G3 B3]:16 | [G3 B3 E4]:16 | [A3 D4]:16 | [A3 C#4 E4]:12 .:4',
        rhodes: '[F#3 A3 B3 D4]:8 [F#3 A3 B3 D4]? | [F#3 A3 B3 D4]:16 | [E3 A3 C#4 F#4]:8 [E3 A3 C#4 F#4]? | [F#3 A3 B3 D4]:16 | [G3 B3 D4 E4]:8 [G3 B3 D4 E4]? | [G3 B3 D4 E4]:16 | [G3 A3 D4]:16 | [G3 A3 C#4]:12 .:4',
        bass: 'G1:12 G1?:4 | G2:8 D2 | F#1:12 F#1?:4 | B1:12 B1?:4 | E2:12 E2?:4 | E2:8 G2 | A1:2 A1? A1 A1? A1 A1? A1 A1? | A1:2 A1 A1 A1 A1 A1 .:4',
        kick: 'x.......x....... | % | % | % | % | % | x...x...x...x... | x.x.x.x.xxxx....',
        snare: '........X....... | % | % | % | % | ........X...o.oo | o.o.o.o.o.o.o.o. | xxxxxxxxXXXX....',
        hat: 'x.o.x.o.x.o.x.o. | % | % | % | % | % | x.x.x.x.x.x.x.x. | ................',
        claps: `${none(6)} | ....x.......x... | ....x...x.x.....`,
        gear: `${none(7)} | ........x.......`,
        rise: `${none(6)} | .........x...... | ................`,
        crash: `x............... | ${none(7)}`,
      },
    },
    // 5. Second gear.
    {
      bars: 8,
      chords: THEME_CHORDS,
      parts: {
        car: up(2, THEME_CAR),
        with: up(2, THEME_WITH),
        arms: up(2, THEME_ARMS),
        brass: up(2, THEME_BRASS),
        strings: up(2, THEME_HIGH),
        choir: up(2, THEME_AAH),
        whistle: up(2, `${REST} | ${REST} | ${THEME.split(' | ').slice(2, 4).map((b) => up(12, b)).join(' | ')} | ${REST} | .:8 A6:2 F#6 D6:4 | E6:2~ D6~ F#6:4~ G6~ E6 | D6:12 .:4`),
        bass: up(2, BASS_THEME),
        guitar: up(2, guitars),
        clav: up(2, clavs),
        kick: 'x...x...x...x...',
        snare: '....X.......X..o | % | % | ....X.......X.xx | ....X.......X..o | % | % | ....X...X.X.X...',
        claps: '....x..x....x..x | % | % | ....x.......x.x. | ....x..x....x..x | % | % | ........x.x.x...',
        hey: `${none(2)} | ............x... | ............x... | ${none(2)} | ............x... | ............X...`,
        hat: 'xoxoxoxoxoxoxoxo',
        open: '..x...x...x...x.',
        tamb: 'xoxoxoxoxoxoxoxo',
        crash: `X............... | ${none(3)} | x............... | ${none(2)} | ............x...`,
      },
    },
    // 6. And back down, looking over the shoulder.
    {
      bars: 4,
      chords: 'ii ii V V',
      parts: {
        bass: `${up(2, I)} | E2:3 E2?:1 .:2 E2:2 G2:2' G#2' E2' B1' | ${V} | A1:3 A1?:1 .:2 A1:2 A2:2' G2' E2' C#2'`,
        guitar: bars(comp('B3 E4 G#4', SKANK), comp('B3 E4 G4', SKANK), comp('A3 D4 E4', SKANK), comp('A3 C#4 G4', SKANK)),
        clav: bars(comp('D4 G#4', TICK), comp('D4 G4', TICK), comp('D4 E4', TICK), comp('C#4 G4', TICK)),
        kick: BEAT,
        snare: '....X.......X..o | % | % | ....X..oX.x.XxXx',
        hat: 'xoxoxoxoxoxoxoxo',
        claps: `${CLAPS} | ${CLAPS} | ${CLAPS} | ....x...x...x.x.`,
        hey: '............x... | ................ | ............x... | ................',
        tomsHigh: `${none(3)} | ........x.x.....`,
        toms: `${none(3)} | ............x.xx`,
        brass: `[G#4 B4 E5]:4' .:12 | ${REST} | [G4 A4 D5]:4' .:12 | .:8 [G4 C#5 E5]:8`,
      },
    },
  ],
  loop: 1,
};
