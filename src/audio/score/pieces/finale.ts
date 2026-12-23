/**
 * The hug. The toy piano starts the tune it never could finish, and this time the last note is there.
 * Then the strings have it, and then everybody does.
 */
import type { Piece } from '../types';
import { REST, again, bars, comps } from './write';

/** The theme, large: car, with, arms; and an answer. */
export const THEME = 'D5:4 B4 F#5:8 | A4:4 B4 D5:8 | D5:4 B4 G5:8 | F#5:4 E5 C#5:6 .:2 | D5:4 B4 F#5:8 | A4:4 B4 D5:8 | E5:4 F#5 G5 E5 | D5:12 .:4';
export const THEME_CHORDS = 'I vi IV V I/iii vi/IV ii/V I';
export const THEME_BRASS =
  "[F#4 A4 D5]:4 [D4 F#4 B4] [A4 D5 F#5]:8 | [D4 F#4 A4]:4 [D4 F#4 B4] [F#4 B4 D5]:8 | [G4 B4 D5]:4 [D4 G4 B4] [B4 D5 G5]:8 | [A4 C#5 F#5]:4 [A4 C#5 E5] [E4 A4 C#5]:6 .:2 | [F#4 A4 D5]:4 [D4 F#4 B4] [A4 C#5 F#5]:8 | [D4 F#4 A4]:4 [D4 F#4 B4] [G4 B4 D5]:8 | [G4 B4 E5]:4 [B4 D5 F#5] [A4 E5 G5] [G4 C#5 E5] | [F#4 A4 D5]:6 .:2 [F#4 A4 D5]:2' [F#4 A4 D5]' [F#4 A4 D5]:4'";
export const THEME_HIGH = 'A5:16 | B5:8~ A5 | G5:8~ B5 | A5:12 .:4 | A5:8~ C#6 | D6:8~ B5 | B5:8~ C#6 | D6:12 .:4';
export const THEME_CAR = `D5:4 .:12 | A4:4 .:12 | ${REST} | ${REST} | D5:4 .:12 | A4:4 .:12 | ${REST} | ${REST}`;
export const THEME_WITH = `.:4 B4 .:8 | .:4 B4 .:8 | ${REST} | ${REST} | .:4 B4 .:8 | .:4 B4 .:8 | ${REST} | ${REST}`;
export const THEME_ARMS = `.:8 F#5:8 | .:8 D5:8 | ${REST} | ${REST} | .:8 F#5:8 | .:8 D5:8 | ${REST} | ${REST}`;
export const THEME_AAH = `[A3 D4]:16 | [B3 D4]:16 | [B3 D4 G4]:16 | [A3 C#4 E4]:16 | [A3 D4]:16 | [B3 D4]:16 | [B3 E4]:8 [C#4 E4] | [A3 D4 F#4]:12 .:4`;

const SONG = 'B4:4~ D5:2~ G5~ F#5:4~ E5 | C#5:4~ E5~ A5:8 | A5:6~ F#5:2~ C#5:4~ E5 | F#5:8~ D5 | G5:6~ E5:2~ B4:4~ D5 | E5:4~ F#5:2~ G5~ F#5:4~ E5 | D5:4 B4 F#5:8 | A4:4 B4 D5:8';

const D = 'A3 D4 F#4';
const G = 'G3 B3 D4';
const A = 'A3 C#4 E4';
const Bm = 'A3 B3 D4';
const Em = 'G3 B3 E4';
const HYMN = 'x---x---x---x---';

export const finale: Piece = {
  bpm: 92,
  gain: 2,
  players: {
    toy: { i: 'toyPiano', lufs: -21, pan: 0.05, hall: 0.35, loose: 10 },
    toyLeft: { i: 'toyPiano', lufs: -27, pan: -0.15, hall: 0.35, loose: 12 },
    air: { i: 'flautando', lufs: -30, pan: 0.2, hall: 0.6 },
    harp: { i: 'harp', lufs: -27, pan: -0.5, hall: 0.45, loose: 8 },
    glass: { i: 'glass', lufs: -31, hall: 0.6 },
    strings: { i: 'strings', lufs: -23.5, pan: -0.25, hall: 0.42 },
    seconds: { i: 'strings', lufs: -27.5, pan: 0.3, hall: 0.42, tone: 6000 },
    brass: { i: 'brass', lufs: -27, pan: 0.25, hall: 0.35 },
    low: { i: 'lowBrass', lufs: -28.5, pan: 0.4, hall: 0.3 },
    choir: { i: 'aah', lufs: -28, hall: 0.55 },
    car: { i: 'car', lufs: -23, pan: -0.1, hall: 0.3 },
    with: { i: 'with', lufs: -23, pan: 0.1, hall: 0.3 },
    arms: { i: 'arms', lufs: -23, pan: 0, hall: 0.35 },
    rhodes: { i: 'rhodes', lufs: -29.5, pan: -0.35, hall: 0.15, strum: 6, loose: 6 },
    glock: { i: 'glock', lufs: -31, pan: 0.5, hall: 0.4 },
    bass: { i: 'upright', lufs: -22, hall: 0.05 },
    timpani: { i: 'timpani', lufs: -26, pan: -0.1, hall: 0.35 },
    kick: { i: 'kick', lufs: -23.5, hall: 0.03 },
    snare: { i: 'snare', lufs: -23.5, hall: 0.16 },
    hat: { i: 'hiHat', lufs: -36, pan: 0.3 },
    tamb: { i: 'tambourine', lufs: -31, pan: 0.45, hall: 0.12 },
    claps: { i: 'claps', lufs: -24, hall: 0.28, loose: 4 },
    crash: { i: 'crash', lufs: -26, pan: -0.25, hall: 0.25 },
    rise: { i: 'rise', lufs: -27, hall: 0.25 },
    swirl: { i: 'brushSwirl', lufs: -36, pan: 0.15, hall: 0.12 },
    whistle: { i: 'whistle', lufs: -28, pan: 0.15, hall: 0.35, echo: 0.12 },
    clarinet: { i: 'clarinet', lufs: -28, pan: 0.35, hall: 0.3 },
  },
  sections: [
    {
      bars: 4,
      chords: 'I IV vi Vsus/I',
      parts: {
        toy: 'D5:4 B4 F#5:8 | A4:4 B4 D5:8 | D5:4 B4 F#5:6 E5?:2 | A4:4 B4 D5!:8',
        toyLeft: 'D4:8 A3?:8 | G3:8 B3?:8 | B3:8 F#3?:8 | A3:8 D4:8',
        air: `${REST} | [B3 D4]?:16 | [D4 F#4]:16 | [D4 G4]:8 [D4 F#4]`,
        glass: `${REST} | [G3 D4]??:16 | [B3 F#4]?:16 | [A3 E4]?:8 [D3 A3]`,
        harp: `${REST} | ${REST} | .:8 B3?:2 F#4? A4? D5? | A3?:2 E4? G4? D5? D4? A4? D5? F#5?`,
        swirl: '................ | ................ | o.......o....... | o...o...o...o...',
      },
    },
    {
      bars: 4,
      chords: 'IV iii/vi ii/IV Vsus/V',
      parts: {
        strings: 'G5:4 F#5 D5:8 | E5:4 F#5:2 D5 B4:8 | G5:4 A5 B5 A5 | A5:12 .:4',
        seconds: 'D5:8~ B4 | C#5:4 A4 F#4:8 | B4:4 C#5 D5 D5 | D5:8~ C#5:4 .:4',
        choir: '[G3 D4]?:16 | [A3 C#4]?:8 [B3 D4]? | [G3 B3]:8 [B3 D4] | [A3 D4]:8 [A3 C#4]',
        rhodes: `${comps([G, A], HYMN)} | [G3 B3 E4]:4 [G3 B3 E4] [G3 B3 D4] [G3 B3 D4] | [A3 D4 E4]:4 [A3 D4 E4] [A3 C#4 E4] [A3 C#4 E4]`,
        harp: 'G3?:2 D4? B4? D5? .:8 | F#3?:2 C#4? A4? C#5? .:8 | E3?:2 B3? G4? B4? .:8 | .:8 A3:1 C#4 E4 A4 C#5 E5 G5 A5',
        toy: '.:8 D5?:4 B4? | F#5?:8 .:8 | .:16 | .:16',
        bass: 'G2:6 .:2 D2:4 G2?:4 | F#2:8 B2:8 | E2:8 G2:8 | A2:6 A2?:2 A2:4 C#3?:2 E3?',
        kick: '................ | ................ | x.......x....... | x.......x.x.....',
        snare: '................ | ................ | ....o.......o... | ....o...oooxxxxX',
        swirl: 'o...o...o...o... | % | % | ................',
        timpani: `${REST} | ${REST} | ${REST} | .:8 A2?:1 A2? A2? A2? A2 A2 A2 A2`,
        rise: '................ | ................ | ..x............. | ................',
        low: `${REST} | ${REST} | ${REST} | A2?:16`,
      },
    },
    {
      bars: 8,
      chords: THEME_CHORDS,
      parts: {
        strings: THEME_HIGH,
        seconds: THEME,
        brass: THEME_BRASS,
        low: 'D2:12 A2:4 | B2:12 F#2:4 | G2:12 D2:4 | A2:12 E2:4 | D2:8 F#2 | B2:8 G2 | E2:8 A2 | D2:6 .:2 D2:2\' D2\' D2:4\'',
        choir: THEME_AAH,
        car: THEME_CAR,
        with: THEME_WITH,
        arms: THEME_ARMS,
        glock: `D6:4 B5 F#6:8 | A5:4 B5 D6:8 | ${REST} | ${REST} | D6:4 B5 F#6:8 | A5:4 B5 D6:8 | ${REST} | ${REST}`,
        rhodes: bars(...[D, Bm, G, A].map((c) => comps([c], 'x---x---x---x---')), '[A3 D4 F#4]:4 [A3 D4 F#4] [A3 C#4 F#4] [A3 C#4 F#4]', '[A3 B3 D4]:4 [A3 B3 D4] [G3 B3 D4] [G3 B3 D4]', '[G3 B3 E4]:4 [G3 B3 E4] [G3 C#4 E4] [G3 C#4 E4]', '[A3 D4 F#4]:12 .:4'),
        bass: 'D2:6 D2?:2 D2:4 F#2?:2 A2? | B2:6 B2?:2 F#2:4 A2?:4 | G2:6 G2?:2 D2:4 G2?:4 | A2:6 A2?:2 E2:4 C#2?:4 | D2:6 D2?:2 F#2:6 F#2?:2 | B2:6 B2?:2 G2:6 G2?:2 | E2:6 E2?:2 A2:6 A2?:2 | D2:6 D2?:2 A2:4 D2:4',
        kick: 'x.....x.x.x.....',
        snare: '....X.......X... | % | % | ....X.......X.oo | ....X.......X... | % | % | ....X...X.X.X...',
        hat: 'x.o.x.o.x.o.x.o.',
        tamb: 'o.x.o.x.o.x.o.x.',
        claps: '....x.......x... | % | % | % | % | % | % | ........x.x.x...',
        crash: `x............... | ${again(3, '................')} | x............... | ${again(3, '................')}`,
        timpani: `D3:4 .:12 | ${REST} | G2:4 .:12 | A2:4 .:8 A2:2 A2 | D3:4 .:12 | ${REST} | .:8 A2:4 A2 | D3:4 .:4 D3:2 D3 D3:4`,
      },
    },
    {
      bars: 8,
      chords: 'IV V iii vi ii V I Vsus/I',
      parts: {
        strings: SONG,
        whistle: `${again(6, REST)} | .:8 D6?:2 B5? F#6?:4 | .:8 A5?:2 B5? D6?:4`,
        clarinet: 'G4:8~ B4 | A4:8~ C#5 | C#5:8~ A4 | B4:8~ F#4 | B4:8~ G4 | G4:8~ C#5 | D5:4 B4 F#5:8 | A4:4 B4 D5:8',
        choir: '[G3 D4]:16 | [A3 E4]:16 | [A3 C#4]:16 | [B3 D4]:16 | [G3 B3 E4]:16 | [A3 C#4 E4]:16 | [A3 D4]:16 | [A3 D4]:16',
        brass: `[G4 B4]?:16 | [A4 C#5]?:16 | [F#4 A4]?:16 | [F#4 B4]?:16 | [E4 G4]?:16 | [E4 G4]?:8 [G4 C#5] | [F#4 A4 D5]:4 [D4 F#4 B4] [A4 D5 F#5]:8 | [D4 G4 A4]:4 [D4 G4 B4] [F#4 A4 D5]:8`,
        low: 'G2:16 | A2:16 | F#2:16 | B2:16 | E2:16 | A2:16 | D2:16 | A2:8 D2',
        car: `${again(6, REST)} | D5:4 .:12 | A4:4 .:12`,
        with: `${again(6, REST)} | .:4 B4 .:8 | .:4 B4 .:8`,
        arms: `${again(6, REST)} | .:8 F#5 | .:8 D5`,
        rhodes: `${comps([G, A, 'A3 C#4 F#4', Bm, Em, A, D], HYMN)} | [A3 D4 E4]:4 [A3 D4 E4] [A3 D4 F#4]:8`,
        harp: `G3?:2 D4? B4? D5? .:8 | A3?:2 E4? A4? C#5? .:8 | F#3?:2 C#4? A4? C#5? .:8 | B3?:2 F#4? B4? D5? .:8 | E3?:2 B3? G4? B4? .:8 | .:8 A3:1 C#4 E4 A4 C#5 E5 G5 A5 | ${REST} | ${REST}`,
        bass: 'G2:6 G2?:2 D2:4 G2?:4 | A2:6 A2?:2 E2:4 A2?:4 | F#2:6 F#2?:2 C#2:4 F#2?:4 | B2:6 B2?:2 F#2:4 B2?:4 | E2:6 E2?:2 B2:4 E2?:4 | A2:6 A2?:2 E2:4 C#2?:4 | D2:6 D2?:2 A2:4 F#2?:4 | A2:6 A2?:2 D2:8',
        kick: 'x.....x.x.x.....',
        snare: '....X.......X... | % | % | % | % | ....X.......Xxxx | ....X.......X... | ....X.......X.xx',
        hat: 'x.o.x.o.x.o.x.o.',
        tamb: 'o.x.o.x.o.x.o.x.',
        claps: '................ | % | % | % | % | % | ............x.x. | ............x.x.',
        crash: `x............... | ${again(7, '................')}`,
        timpani: `G2:4 .:12 | A2:4 .:12 | ${REST} | ${REST} | ${REST} | .:8 A2?:1 A2? A2? A2? A2 A2 A2 A2 | D3:4 .:12 | A2:4 .:4 D3:4 .:4`,
      },
    },
  ],
  loop: 2,
};
