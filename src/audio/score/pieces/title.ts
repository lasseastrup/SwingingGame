/**
 * The title cards. Every one of them is the hook: CAR is D, WITH is B, and the word lands on F sharp
 * over a chord that wants to go home and is not allowed to. Then somebody in the band has the last
 * word, a different one for every title.
 *
 * The answer (A, B, D) is not given until the very last card, when the question mark has fallen off.
 *
 * The card tells us when its words land (src/ui/title/timing.ts): CAR, WITH 0.16 s later, the word
 * 0.9 s after CAR. So `lead` counts in units of 0.16 s, and its roll lasts exactly until the word.
 */
import type { Piece, Player } from '../types';
import { REST, slide } from './write';

const BRASS: Player = { i: 'brass', lufs: -18, pan: 0.2, hall: 0.34 };
const LOW: Player = { i: 'lowBrass', lufs: -18.5, pan: -0.2, hall: 0.3 };
const STRINGS: Player = { i: 'strings', lufs: -21, pan: -0.3, hall: 0.42 };
const TIMPANI: Player = { i: 'timpani', lufs: -19, hall: 0.34 };

export const titleLead: Piece = {
  bpm: 93.75,
  gain: -2,
  players: {
    brass: BRASS,
    low: LOW,
    strings: STRINGS,
    timpani: TIMPANI,
    snare: { i: 'snare', lufs: -25, pan: 0.1, hall: 0.25 },
    kick: { i: 'kick', lufs: -19, hall: 0.1 },
    crash: { i: 'crash', lufs: -26, pan: 0.3, hall: 0.3 },
    suck: { i: 'suck', lufs: -20, hall: 0.15 },
  },
  sections: [
    {
      bars: 1,
      chords: 'I/V',
      parts: {
        brass: '[F#4 A4 D5]!:0.8 .:0.2 [D4 G4 B4]!:0.9 .:14.1',
        low: '[D2 A2]!:0.8 .:0.2 [G2 D3]!:0.9 .:14.1',
        strings: '[D4 D5]!:0.8 .:0.2 [B4 G5]:0.9 .:0.1 [A4 E5]??:0.4 [A4 E5]?? [A4 E5]?? [A4 E5]? [A4 E5]? [A4 E5]? [A4 E5] [A4 E5] [A4 E5]! .:10.4',
        timpani: 'D3!:1 G2!:1 A2??:0.4 A2?? A2?? A2? A2? A2? A2 A2 A2! .:10.4',
        snare: 'Xxrrrr..........',
        kick: 'Xx..............',
        crash: 'x...............',
        suck: '.X..............',
      },
    },
  ],
  loop: -1,
};

export const titleWord: Piece = {
  bpm: 110,
  gain: -2,
  players: {
    brass: { ...BRASS, lufs: -17 },
    // The orchestra has its eyebrows up.
    ask: { i: 'brass', lufs: -21, pan: -0.15, hall: 0.36 },
    low: { ...LOW, lufs: -17.5 },
    strings: STRINGS,
    choir: { i: 'aah', lufs: -24, hall: 0.5 },
    glass: { i: 'glass', lufs: -29, hall: 0.7 },
    timpani: TIMPANI,
    kick: { i: 'kick', lufs: -17, hall: 0.1 },
    crash: { i: 'crash', lufs: -22, pan: 0.3, hall: 0.35 },
  },
  sections: [
    {
      bars: 2,
      chords: 'V V',
      parts: {
        brass: `[C#4 A4 C#5]!:9 .:7 | ${REST}`,
        ask: `F#4!:7~ G4:0.7~ A4:0.7~ B4:1.4 .:6.2 | ${REST}`,
        low: `[A1 A2 G3]!:9 .:7 | ${REST}`,
        strings: `F#5!:7~ G5:0.7~ A5:0.7~ B5:1.6 .:6 | ${REST}`,
        choir: `[A3 C#4 F#4]:9 .:7 | ${REST}`,
        glass: `F#5?:16 | F#5??:8 .:8`,
        timpani: `A2!:2 A2??:0.5 A2?? A2? A2? A2? A2 A2! .:10.5 | ${REST}`,
        kick: 'X............... | ................',
        crash: 'X............... | ................',
      },
    },
  ],
  loop: -1,
};

/** The last word: `at` sixteenths after the chord, over whatever is left of it. */
function lastWord(players: Piece['players'], parts: Readonly<Record<string, string>>): Piece {
  return { bpm: 110, gain: 3, players, sections: [{ bars: 1, chords: 'V', parts }], loop: -1 };
}
const SOLO: Pick<Player, 'hall' | 'pan'> = { hall: 0.3, pan: 0.15 };

const ASK = lastWord({ clarinet: { i: 'clarinet', lufs: -23, ...SOLO } }, { clarinet: '.:11 E5?:1~ G5:2.5 .:1.5' });
/** By the line the Announcer reads. */
export const LAST_WORDS: Readonly<Record<string, Piece>> = {
  any: ASK,
  // Hands. Two.
  'title.arms': lastWord({ claps: { i: 'claps', lufs: -19, hall: 0.3 } }, { claps: '...........x.x..' }),
  'title.pizza': lastWord({ guitar: { i: 'nylon', lufs: -24, ...SOLO, strum: 6 } }, { guitar: '.:10.5 [A4 C#5]??:0.5 [A4 C#5]?? [A4 C#5]? [A4 C#5]? [A4 C#5]? [A4 C#5] [C#5 E5]! .:2' }),
  'title.hat': lastWord({ whistle: { i: 'whistle', lufs: -25, ...SOLO }, block: { i: 'block', lufs: -26, pan: 0.4, hall: 0.3 } }, { whistle: '.:10.5 E6?:1~ G6~ B6:1.5~ F#6:1 .:1', block: '..............x.' }),
  // They run.
  'title.legs': lastWord({ pizz: { i: 'pizz', lufs: -22, ...SOLO } }, { pizz: ".:10 E4?:0.75' F#4?' G4' A4' B4' C#5!' .:1.5" }),
  'title.legsNo': lastWord({ block: { i: 'block', lufs: -22, pan: 0.2, hall: 0.3 } }, { block: '...........x.x..' }),
  'title.ticket': lastWord({ typing: { i: 'typeKey', lufs: -23, ...SOLO }, bell: { i: 'typeBell', lufs: -24, pan: 0.4, hall: 0.35 } }, { typing: '..........xoxx..', bell: '..............x.' }),
  'title.cow': lastWord({ low: { i: 'lowBrass', lufs: -19, pan: -0.2, hall: 0.35 } }, { low: '.:10 E2?:0.7~ G2:3~ E2:1~ D2:0.8 .:0.5' }),
  'title.disguise': lastWord({ pizz: { i: 'pizz', lufs: -23, ...SOLO } }, { pizz: ".:10 D4?:1.5' Bb3?' F#3?:1' .:2" }),
  'title.friends': lastWord({ clarinet: { i: 'clarinet', lufs: -25, ...SOLO }, bassoon: { i: 'bassoon', lufs: -25, pan: -0.25, hall: 0.3 } }, { clarinet: '.:11 E5?:1~ G5:3 .:1', bassoon: '.:11 C#3?:1~ E3:3 .:1' }),
  'title.wheels': lastWord({ bassoon: { i: 'bassoon', lufs: -22, ...SOLO } }, { bassoon: '.:11 A2?:1~ C#3:1~ E3:2 .:1' }),
  'title.moon': lastWord({ celesta: { i: 'celesta', lufs: -24, hall: 0.6, echo: 0.3 } }, { celesta: '.:10 C#6?:1.5 F#6?:1.5 B6??:3' }),
  'title.moonArms': lastWord({ celesta: { i: 'celesta', lufs: -25, hall: 0.6, echo: 0.3 }, claps: { i: 'claps', lufs: -23, hall: 0.8 } }, { celesta: '.:10 C#6?:1.5 F#6?:4.5', claps: '...........x.x..' }),
  // “Sun with sunglasses.” The advert's band is still there, and thinks it is cool.
  sun: lastWord(
    { snap: { i: 'snap', lufs: -20, hall: 0.35 }, bass: { i: 'upright', lufs: -19, hall: 0.1 }, vibes: { i: 'vibes', lufs: -24, pan: 0.35, hall: 0.5 } },
    { snap: '..........x...x.', bass: `.:10 ${slide('A2', 'E2', 3)} .:3`, vibes: '.:13 [G4 C#5 F#5]?:3' },
  ),
  // One note short of an answer.
  'title.nana': lastWord({ toy: { i: 'toyPiano', lufs: -21, hall: 0.35 } }, { toy: '.:10 A4?:2 B4?:4' }),
};

/** “Car with arms.” The question mark has landed somewhere below, and the title stands up straight. */
export const titleResolve: Piece = {
  bpm: 100,
  gain: -2,
  players: {
    toy: { i: 'toyPiano', lufs: -19, hall: 0.35 },
    celesta: { i: 'celesta', lufs: -24, pan: 0.35, hall: 0.5 },
    strings: { ...STRINGS, lufs: -20 },
    seconds: { i: 'strings', lufs: -24, pan: 0.35, hall: 0.42, tone: 6000 },
    brass: { i: 'brass', lufs: -24, pan: 0.2, hall: 0.4, tone: 3500 },
    low: { ...LOW, lufs: -23 },
    choir: { i: 'aah', lufs: -22, hall: 0.55 },
    harp: { i: 'harp', lufs: -23, pan: -0.5, hall: 0.5 },
    bass: { i: 'upright', lufs: -21, hall: 0.06 },
    timpani: { i: 'timpani', lufs: -23, hall: 0.4 },
    swell: { i: 'suck', lufs: -31, hall: 0.4 },
  },
  sections: [
    {
      bars: 2,
      chords: 'Vsus/I I',
      parts: {
        toy: `A4:2 B4 D5!:12 | ${REST}`,
        celesta: 'A5?:2 B5? D6:12 | .:4 A5??:2 B5?? D6??:8',
        strings: 'A4:2~ B4~ D5:12 | [D5 F#5]:9 .:7',
        seconds: '.:4 [F#4 A4]:12 | [F#4 A4]:9 .:7',
        brass: '.:4 [D4 F#4 A4]?:12 | [D4 F#4 A4]?:8 .:8',
        low: '.:4 [D2 A2]?:12 | [D2 A2]?:8 .:8',
        choir: '.:4 [D3 A3 D4 F#4]:12 | [D3 A3 D4 F#4]?:8 .:8',
        harp: `.:4 D3:0.5 A3 D4 F#4 A4 D5 F#5 A5 D6:8 | ${REST}`,
        bass: '.:2 A1?:2 D2:12 | .:2 D2??:6 .:8',
        timpani: `.:3 A2?:1 D3:12 | ${REST}`,
        swell: `x............... | ................`,
      },
    },
  ],
  loop: -1,
};

/** “A car.” That is all it says here. */
export const titleCar: Piece = {
  bpm: 63,
  gain: 4,
  players: { toy: { i: 'toyPiano', lufs: -25, hall: 0.45 } },
  sections: [{ bars: 1, chords: 'I', parts: { toy: 'D5:5 D4??:11' } }],
  loop: -1,
};

/** “The end.” The answer once more, quietly, for whoever is still there. */
export const titleEnd: Piece = {
  bpm: 92,
  gain: 1,
  players: {
    celesta: { i: 'celesta', lufs: -23, pan: 0.2, hall: 0.5 },
    strings: { i: 'strings', lufs: -26, pan: -0.2, hall: 0.5, tone: 5000 },
    choir: { i: 'aah', lufs: -31, hall: 0.6 },
    harp: { i: 'harp', lufs: -26, pan: -0.4, hall: 0.5 },
    bass: { i: 'upright', lufs: -25, hall: 0.08 },
  },
  sections: [
    {
      bars: 2,
      chords: 'I I',
      parts: {
        celesta: 'A5?:2 B5? D6:12 | .:8 D6??:8',
        strings: '.:4 [D4 A4 D5 F#5]:12 | [D4 A4 D5 F#5]?:6 .:10',
        choir: '.:4 [D3 A3 F#4]:12 | [D3 A3 F#4]?:6 .:10',
        harp: '.:4 D3:0.5 A3 D4 F#4 A4 D5 F#5 A5:8.5 | .:16',
        bass: '.:4 D2:12 | .:16',
      },
    },
  ],
  loop: -1,
};
