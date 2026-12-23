/**
 * The trailer.
 *
 *   node tools/audio/score/render.mjs --cue tools/audio/score/cues/trailer.ts --wav tools/trailer/music/trailer.wav --stems
 *
 * writes the mix and beside it its stems (`trailer.drums.wav`, …), which add up to it. A few minutes.
 * `--grid tools/trailer/music/grid.json` instead of `--wav …` only says where the bar lines are.
 *
 * A commercial that cannot get to the end of its tune: it goes “car —”, and an arm comes out of the car.
 * Nobody says anything for a while. The title says the rest. From there on it is the game's own tune, by a band that has been out all
 * night; then only hands, and what they ring is the tune again; the Moon hums it to herself; and then two
 * hands meet, a bar late.
 *
 * Everything the picture decides is in EDIT. Film: 30 frames a second, a beat is 14 of them, a bar 56,
 * and every section begins on a bar line. Bars are counted from 0, beats from 1, as in the edit.
 */
import { compile, type Compiled, type Piece, type Player } from '../../../../src/audio/score/types';
import type { Note } from '../../../../src/audio/score/notation';
import { THEME_AAH, THEME_ARMS, THEME_CAR, THEME_WITH } from '../../../../src/audio/score/theme';
import { REST, again, bars, comp, comps, up } from '../../../../src/audio/score/pieces/write';
import { biggest, inhale, phone, riser, roomTone } from '../studio.mjs';

// ----------------------------------------------------------------------------------------- the edit

const BPM = 900 / 7;

/** Lengths in bars. Any of them can be longer or shorter: what is played then is said beside each. */
const EDIT = {
  /** A. The commercial, at half the speed. 2 bars and more; its last bar is always the one that breaks off. */
  commercial: 6,
  /** So many beats into that last bar. On 2, where the tune's second note would be. */
  breaksOff: 2,
  /** … and so many bars more in which there is only the room it was in. */
  air: 1,
  /** B1. CAR! WITH! ARMS! on beats 1, 2 and 3 of the first bar; then the drums. */
  title: 2,
  /** B2. The tune (2 to 8 bars; from 9 on it begins with some strutting). It stops dead on its last beat. */
  first: 6,
  /** B3. Hands and a bass: a high five on every beat. Its last beat leads on. */
  claps: 4,
  /** B4. The tune again, a semitone up and thicker; stops dead on its last beat. */
  second: 4,
  /** C. The Moon. She plays in the first two bars and in the last two; in between there is only air. */
  moon: 6,
  /** D. The way up (2 to 12 bars: longer ones begin further down). Ends dead on the bar line. */
  arm: 8,
  /** E. Zeros. */
  silence: 1,
  /** F. The hit, and what is left of it. The last beat leads on. */
  hit: 1,
  /** G. The last chorus (3 to 9 bars), a tone up; the title again on beats 1, 2 and 3 of its last bar. */
  last: 6,
  /** H. The phone, the ukulele, the kazoo. 2 bars; more of them begin with more ukulele. */
  tag: 2,
  /** What may still be ringing at the end (s). */
  tail: 2,
  /**
   * Where the picture changes: bar.beat of the film, an eighth later with a `+`. Everybody hits each of
   * them, in the harmony of the moment: `!` hard, with a breath drawn in before; `?` lightly.
   */
  cuts: '9.1! 10.1 11.1! 12.1 13.1! 14.1  19.1! 20.1 21.1! 22.1  39.1! 40.1 41.1! 42.1 43.1!',
};

// ------------------------------------------------------------------------------------- bars as cards

/** A part as so many separate bars, each with every length written out, so that they can be dealt in any order. */
function cards(text: string, n: number, drum: boolean): string[] {
  let long = '4';
  const own: string[] = [];
  for (const bar of text.split('|').map((b) => b.trim()).filter(Boolean)) {
    if (bar === '%') own.push(own[own.length - 1]);
    else if (drum) own.push(bar);
    else
      own.push(
        (bar.match(/\[[^\]]*\]\S*|\S+/g) ?? [])
          .map((token) => {
            const m = /^(\[[^\]]*\]|[A-G][#b]?-?\d|\.)([!?']*)(?::([\d./]+))?([!?']*)(~?)$/.exec(token)!;
            if (m[3]) long = m[3];
            return `${m[1]}${m[2]}${m[4]}:${long}${m[5]}`;
          })
          .join(' '),
      );
  }
  return Array.from({ length: n }, (_, i) => own[i % own.length]);
}

/** A block of music: its harmony, a chord a bar or two (`D/F#m`), and who plays what. */
interface Music {
  bars: number;
  harmony: string;
  parts: Readonly<Record<string, string>>;
}

/** Some of a block's bars, counted from one, in this order. */
function deal(m: Music, which: readonly number[], drums: ReadonlySet<string>): Music {
  const harmony = m.harmony.split(/\s+/);
  return {
    bars: which.length,
    harmony: which.map((b) => harmony[(b - 1) % harmony.length]).join(' '),
    parts: Object.fromEntries(
      Object.entries(m.parts).map(([who, text]) => {
        const all = cards(text, m.bars, drums.has(who));
        return [who, which.map((b) => all[b - 1]).join(' | ')];
      }),
    ),
  };
}

/** The whole thing `semitones` higher. */
const raised = (m: Music, semitones: number, drums: ReadonlySet<string>): Music => ({
  ...m,
  harmony: m.harmony.replace(/[A-G]#?/g, (n) => up(semitones, `${n}4`).slice(0, -1)),
  parts: Object.fromEntries(Object.entries(m.parts).map(([who, text]) => [who, drums.has(who) ? text : up(semitones, text)])),
});

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// --------------------------------------------------------------------------------------------- the people

type Stem = 'drums' | 'bass' | 'band' | 'melody' | 'voices' | 'extras';
type Cast = Readonly<Record<string, Player & { in: Stem }>>;
const player = (stem: Stem, i: string, lufs: number, rest: Partial<Player> = {}): Player & { in: Stem } => ({ in: stem, i: i as Player['i'], lufs, ...rest });

/**
 * The band. Loudness is that of one note at full strength; a chord of three trumpets is twelve people.
 */
const BAND: Cast = {
  kick: player('drums', 'stompKick', -17.5),
  snare: player('drums', 'crackSnare', -19.5, { hall: 0.05 }),
  hands: player('drums', 'hands', -17, { hall: 0.12 }),
  five: player('drums', 'fives', -15.5, { hall: 0.1 }),
  feet: player('drums', 'feet', -22, { hall: 0.08 }),
  hat: player('drums', 'hiHat', -33, { pan: 0.35 }),
  open: player('drums', 'openHat', -31.5, { pan: 0.35 }),
  tamb: player('drums', 'tambourine', -29, { pan: -0.4, hall: 0.05 }),
  bongo: player('drums', 'bongo', -30, { pan: -0.6, hall: 0.06, loose: 3 }),
  high: player('drums', 'tomHigh', -22.5, { pan: -0.25, hall: 0.12 }),
  low: player('drums', 'tomLow', -21.5, { pan: 0.3, hall: 0.12 }),
  crash: player('drums', 'crashes', -25, { hall: 0.1 }),
  timpani: player('drums', 'timpani', -22, { pan: 0.1, hall: 0.2 }),
  bass: player('bass', 'bass', -18.5, { pump: 2 }),
  bari: player('band', 'bari', -23.5, { hall: 0.08 }),
  twang: player('band', 'twang', -26, { hall: 0.08 }),
  trombones: player('band', 'trombones', -24.5, { hall: 0.14, loose: 4 }),
  violins: player('band', 'violins', -26.5, { hall: 0.26, pump: 1.5 }),
  violas: player('band', 'violas', -29, { hall: 0.24, pump: 2 }),
  piano: player('band', 'piano', -28.5, { pan: -0.25, hall: 0.06, loose: 3 }),
  clav: player('band', 'clav', -29, { pan: 0.5, hall: 0.05, loose: 3 }),
  choir: player('band', 'aah', -29.5, { hall: 0.5, pump: 2.5 }),
  trumpets: player('melody', 'trumpets', -23, { hall: 0.16, loose: 3 }),
  falls: player('melody', 'trumpetsFall', -22.5, { hall: 0.18, loose: 3 }),
  shakes: player('melody', 'trumpetsShake', -22.5, { hall: 0.18, loose: 3 }),
  rips: player('melody', 'trumpetsRip', -22, { hall: 0.18, loose: 3 }),
  tops: player('melody', 'violins', -26, { hall: 0.28, pump: 1 }),
  glock: player('melody', 'glock', -31, { pan: -0.45, hall: 0.22 }),
  car: player('voices', 'car', -18.5, { pan: -0.15, hall: 0.24 }),
  with: player('voices', 'with', -18.5, { pan: 0.15, hall: 0.24 }),
  arms: player('voices', 'arms', -18, { hall: 0.28 }),
  hey: player('voices', 'hey', -20.5, { pan: 0.05, hall: 0.22 }),
};
/** Between the stems, after everybody has been to the desk (dB). */
const BALANCE: Partial<Record<Stem, number>> = { bass: 0.5, band: 1, melody: 2, voices: 1 };

const none = (n: number): string => again(n, '................');
/** Whose parts are written a character a sixteenth. */
const DRUMS: ReadonlySet<string> = new Set(['kick', 'snare', 'hands', 'feet', 'hat', 'open', 'tamb', 'bongo', 'high', 'low', 'crash', 'hey', 'ting', 'drum', 'roll']);

// ------------------------------------------------------------------------------------ A. the commercial

/**
 * Deadpan: the tune at the speed of money. Bars 1 and 2 are a piano clearing its throat, 3 to 6 “car
 * with arms” and its answer, 7 to 10 the second half (only heard if there is time), and 11 is the bar
 * that begins it all again, with everybody, and gets no further than its first note.
 */
const commercial: Music = {
  bars: 11,
  harmony: 'D G D G Em A Bm G A A D',
  parts: {
    piano: '[E5 F#5]?:8 E5?:4 A4? | [B4 D5]?:12 C#5?:4 | D5:8 B4? | F#5:12 E5?:2 F#5? | A4:8 B4? | D5:12 C#5?:4 | [D5 D6]:8 [B4 B5]? | [B4 G5]:12 F#5?:4 | [A4 F#5]:8 [G4 E5]? | [E4 C#5]:12 C#5?:4 | [D5 F#5 D6]!:8 [B4 D5 B5]!',
    left: 'D2?:4 A2? E3? F#3? | G1?:4 D2? A2? B2? | F#1?:4 D2? A2? E3? | G1?:4 D2? A2? B2? | E2?:4 B2? G3? B3? | A1?:4 E2? D3? C#3? | B1?:4 F#2? C#3? D3? | G1?:4 D2? A2? B2? | A1?:4 E2? B2? D3? | A1?:4 E2? G2? C#3? | D2!:4 A2 E3 F#3',
    first: `${REST} | ${REST} | A5??:16~ | B5??:16 | A4?:8~ B4?:8~ | D5:12~ C#5:4 | D5:8~ B4 | G5:16 | F#5:8~ E5 | C#5:16 | [D5 D6]!:8 [B4 B5]!`,
    second: `${REST} | ${REST} | [D4 F#4]??:16 | [D4 F#4]??:16 | [B3 G4]?:16 | [D4 G4]?:12 [C#4 G4]?:4 | [D4 F#4]?:16 | [D4 G4]?:16 | [D4 A4]?:16 | [C#4 G4]?:16 | [F#4 A4]!:16`,
    celli: `${REST} | ${REST} | D3??:16~ | D3??:8~ F#3?? | G3?:8~ E3? | A3?:12~ C#4?:4 | B2:8~ F#3 | B3:16 | A3:16 | G3:16 | [D3 A3]!:16`,
    basses: `${REST} | ${REST} | F#1??:16 | G1??:16 | E1?:16 | A1?:16 | B1?:16 | G1?:16 | A1?:16 | A1?:16 | D2!:16`,
    // In the last bar it runs up to a note that never comes.
    harp: `${again(5, REST)} | .:8 A4?:2 B4? E5? G5? | ${again(3, REST)} | .:8 A4?:2 C#5? E5? G5? | [D3 A3]?:2 F#4?:1 A4? D5 E5 F#5 A5 D6:8`,
    ting: 'o............... | ................ | o............... | ................ | ................ | ................ | o............... | ................ | ................ | ................ | x...............',
  },
};
const COMMERCIAL: Cast = {
  piano: player('melody', 'piano', -18.5, { hall: 0.3, loose: 7 }),
  left: player('band', 'piano', -23, { hall: 0.26, loose: 9 }),
  first: player('melody', 'violins', -22, { hall: 0.42 }),
  second: player('band', 'violas', -26, { hall: 0.4 }),
  celli: player('band', 'celli', -24, { hall: 0.36 }),
  basses: player('bass', 'basses', -27, { hall: 0.3 }),
  harp: player('band', 'harp', -31, { pan: 0.4, hall: 0.4 }),
  ting: player('drums', 'triangle', -37, { pan: 0.35, hall: 0.5 }),
};
/** Which bars, for how many before the last. */
function commercialBars(n: number): number[] {
  // One bar of clearing its throat will do, if it has to.
  if (n === 5) return [1, ...range(3, 6)];
  if (n <= 6) return range(7 - n, 6);
  if (n === 7) return [1, ...range(1, 6)];
  if (n <= 10) return range(11 - n, 10);
  return [...Array.from({ length: n - 10 }, (_, i) => ((n - 11 - i) % 2 ? 1 : 2)), ...range(1, 10)];
}

// ----------------------------------------------------------------------------------------- B. the band

/** CAR! WITH! — everybody on one note — ARMS! and there is the chord. And the drums cannot wait. */
const title: Music = {
  bars: 2,
  harmony: 'D D',
  parts: {
    kick: 'X...X...X....... | X...x...x...x.x.',
    snare: 'X...X...X....... | ....X.......XxXX',
    hands: 'X...X...X....... | ....X.......X...',
    feet: 'X...X...X....... | X.......X.......',
    crash: 'X.......X....... | ................',
    high: '................ | ............xx..',
    low: 'X...X...X....... | ..............xX',
    tamb: '................ | x.x.x.x.x.x.x.x.',
    timpani: '[D2 D3]!:4 B2! [D2 D3]!:8 | .:16',
    bass: '[D1 D2]!:3 .:1 B1!:3 .:1 [D1 D2]!:7 .:1 | .:8 A2:2 B2 C3 C#3',
    bari: 'D2!:3 .:1 B1!:3 .:1 D2!:7 .:1 | .:8 A2:2 B2 C3 C#3',
    twang: 'D3!:3 .:1 B2!:3 .:1 D3!:8 | .:8 A2:2 B2 C3 C#3',
    trombones: '[D3 D4]!:3 .:1 [B2 B3]!:3 .:1 [D3 A3 D4]!:8 | .:16',
    piano: '[D2 D3 D5 D6]!:3 .:1 [B1 B2 B4 B5]!:3 .:1 [D2 D3 A4 D5 F#5]!:8 | .:16',
    violins: '[D4 D5]!:3 .:1 [B3 B4]!:3 .:1 [A4 D5]!:8 | .:12 A4:1 B4 C#5 E5',
    violas: '[D4 D5]!:3 .:1 [B3 B4]!:3 .:1 [F#4 A4]!:8 | .:16',
    choir: `[D4 D5]!:3 .:1 [B3 B4]!:3 .:1 [D4 A4 D5]!:8 | ${REST}`,
    trumpets: '[D4 D5]!:3 .:1 [B3 B4]!:3 .:1 .:8 | .:16',
    shakes: '.:8 [A4 D5 F#5]!:8 | .:16',
    tops: '[D5 D6]!:3 .:1 [B4 B5]!:3 .:1 [F#5 F#6]!:8 | .:12 A5:1 B5 C#6 E6',
    glock: 'D6!:4 B5! F#6!:8 | .:16',
    car: `D5!:4 .:12 | ${REST}`,
    with: `.:4 B4!:4 .:8 | ${REST}`,
    arms: `.:8 F#5!:8 | ${REST}`,
  },
};

/** The blue third, the sixth, the seventh, and no intention of explaining any of them. */
const RIFF = 'D2!:3 D2:1 .:1 F2:1 F#2:2 A2:3 B2:1 C3:2 A2';
const ANSWER = 'D2!:3 D2:1 .:1 F2:1 F#2:2 A2:2 .:2 F2:2 F#2';
const strut: Music = {
  bars: 4,
  harmony: 'D7 D7 G7 A7',
  parts: {
    kick: 'X...x...X...x.x. | X...x...X...x..x | X...x...X...x.x. | X...x...X...x...',
    snare: '....X..o.o..X... | ....X..o.o..X..o | ....X..o.o..X... | ....X..o.o..Xxxx',
    hands: '....X.......X... | ....X.......X.X. | ....X.......X... | ....X.......X...',
    feet: 'X.......X.......',
    hat: 'x.oox.oox.oox.oo',
    open: '..x...x...x...x.',
    tamb: 'x.o.x.o.x.o.x.o.',
    bongo: 'x..xo.x...x.ox.x',
    high: `${none(3)} | ............X...`,
    low: `${none(3)} | .............x.X`,
    crash: `X............... | ${none(3)}`,
    bass: bars(RIFF, ANSWER, up(5, RIFF), 'A2!:3 A2:1 .:1 C3:1 C#3:2 E3:2 .:2 C3:2 C#3'),
    bari: bars(RIFF, ANSWER, up(5, RIFF), 'A2!:3 A2:1 .:1 C3:1 C#3:2 E3:2 .:2 C3:2 C#3'),
    twang: bars(up(12, RIFF), 'D3!:3 D3:1 .:1 F3:1 F#3:2 A3:2 .:2 F3:2 F#3', up(17, RIFF), 'A3!:3 A3:1 .:1 C4:1 C#4:2 E4:2 .:2 C4:2 C#4'),
    // The tune, leaning on the bar; it falls off the end of it, on purpose.
    trumpets: `[F#4 A4 D5]!:2' .:1 [D4 F#4 B4]!:2' .:11 | [D4 F#4 A4]!:2' .:1 [D4 F#4 B4]!:2' .:11 | [F4 B4 D5]!:2' .:1 [D4 G4 B4]!:2' .:11 | [G4 C#5 E5]!:2' .:1 [G4 C#5 E5]!:2' .:1 [A4 C#5 G5]!:2' [A4 D5 F#5]' [G4 C#5 E5]' A4!:1 B4! C#5! E5!`,
    falls: `.:6 [A4 C5 F#5]!:3 .:7 | ${REST} | .:6 [B4 D5 G5]!:3 .:7 | ${REST}`,
    shakes: `${REST} | .:6 [F#4 C5 D5]!:5 .:5 | ${REST} | ${REST}`,
    trombones: `.:10 [F#3 C4]:2' [F#3 C4]' [E3 B3]' | .:12 [F#3 C4]!:2' [F#3 C4]!' | .:10 [F3 B3]:2' [F3 B3]' [E3 A3]' | [C#3 G3]!:2' .:1 [C#3 G3]!:2' .:1 [C#3 G3]!:2' [D3 A3]' [E3 B3]' [G3 C#4]!:4`,
    clav: comps(['C4 F#4', 'C4 F#4', 'B3 F4', 'C#4 G4'], 'x.xx..x.xx.x..x.'),
    piano: comps(['C4 F#4 A4', 'C4 F#4 A4', 'B3 F4 G4', 'C#4 G4 A4'], '..x...x...x...x.'),
    violins: `${REST} | ${REST} | D6?:16 | E6:12 A5:1 B5 C#6 E6`,
    hey: `................ | ............X... | ................ | ................`,
  },
};
/** The tune. */
const theme: Music = {
  bars: 8,
  harmony: 'D Bm G A D/F#m Bm/G Em/A D',
  parts: {
    kick: 'X...x...X...x.x. | X...x...X...x.x. | X...x...X...x.x. | X...x...X...x... | X...x...X...x.x. | X...x...X...x.x. | X...x...X...x... | X...x...X.X.X...',
    snare: '....X.......X... | ....X..o.o..X... | ....X.......X... | ....X.......XxxX | ....X.......X... | ....X..o.o..X... | ....X...X...X.xx | ....X...X.X.X...',
    hands: '....X.......X... | % | % | % | % | % | % | ....X...X.X.X...',
    feet: 'X.......X.......',
    hat: 'x.oox.oox.oox.oo',
    open: '..x...x...x...x. | % | % | % | % | % | % | ..x...x.........',
    tamb: 'x.o.x.o.x.o.x.o.',
    bongo: 'x.x.oxx.x.x.oxxo',
    high: `${none(3)} | ............x.x. | ${none(4)}`,
    low: `${none(3)} | ...........x.x.X | ${none(4)}`,
    crash: `X............... | ${none(3)} | X............... | ${none(3)}`,
    bass: "D2!:3 D2:1 D3:2 A2 D2:3 D2:1 A2:2 C#3 | B1!:3 B1:1 B2:2 F#2 B1:3 B1:1 F#2:2 A2 | G1!:3 G1:1 G2:2 D2 G1:3 G1:1 D2:2 G#1 | A1!:3 A1:1 A2:2 E2 A1:3 A1:1 B1:2 C#2 | D2!:3 D2:1 D3:2 A2 F#2:3 F#2:1 C#3:2 A2 | B1!:3 B1:1 B2:2 F#2 G1:3 G1:1 G2:2 D2 | E2!:3 E2:1 E3:2 B2 A1:3 A1:1 A2:2 C#3 | D2!:5 .:3 D2!:2' D2!' D2!:4'",
    bari: "D2!:3 .:1 B1!:3 .:1 D2:2' .:1 D2:1' .:2 C#2:2' | B1!:3 .:1 B1!:3 .:1 B1:2' .:1 B1:1' .:2 A1:2' | G2!:3 .:1 G2!:3 .:1 G2:2' .:1 G2:1' .:2 G#2:2' | A2!:3 .:1 A2!:3 .:1 A2:2' .:1 B2:1' .:2 C#3:2' | D2!:3 .:1 D2!:3 .:1 F#2:2' .:1 F#2:1' .:2 F#2:2' | B1!:3 .:1 B1!:3 .:1 G2:2' .:1 G2:1' .:2 F#2:2' | E2!:3 .:1 E2!:3 .:1 A2!:3 .:1 A2!:3 .:1 | D2!:6 .:2 D2!:2' D2!' D2!:4'",
    trumpets: `[F#4 A4 D5]!:3 .:1 [D4 F#4 B4]!:3 .:1 [A4 D5 F#5]!:7 .:1 | [D4 F#4 A4]!:3 .:1 [D4 F#4 B4]!:3 .:9 | [G4 B4 D5]!:3 .:1 [D4 G4 B4]!:3 .:1 [B4 D5 G5]!:7 .:1 | [A4 C#5 F#5]!:3 .:1 [A4 C#5 E5]!:3 .:9 | [F#4 A4 D5]!:3 .:1 [D4 F#4 B4]!:3 .:1 [A4 C#5 F#5]!:7 .:1 | [D4 F#4 A4]!:3 .:1 [D4 F#4 B4]!:3 .:9 | [G4 B4 E5]!:3 .:1 [B4 D5 F#5]!:3 .:1 [A4 E5 G5]!:3 .:1 [G4 C#5 E5]!:3 .:1 | .:8 [F#4 A4 D5]!:2' [F#4 A4 D5]!' [A4 D5 F#5]!:4'`,
    // Whoever can, does something with the end of a note.
    shakes: `${REST} | .:8 [F#4 B4 D5]!:7 .:1 | ${REST} | ${REST} | ${REST} | .:8 [G4 B4 D5]!:7 .:1 | ${REST} | [F#4 A4 D5]!:6 .:10`,
    falls: `${REST} | ${REST} | ${REST} | .:8 [E4 A4 C#5]!:4 .:4 | ${REST} | ${REST} | ${REST} | ${REST}`,
    trombones:
      "[D3 A3]!:3 .:1 [B2 F#3]!:3 .:1 [D3 A3]!:2' .:1 [D3 A3]:1' .:2 [C#3 A3]:2' | [B2 F#3]!:3 .:1 [B2 F#3]!:3 .:1 [B2 F#3]!:2' .:1 [B2 F#3]:1' .:2 [A2 E3]:2' | [G2 D3]!:3 .:1 [G2 D3]!:3 .:1 [G2 D3]!:2' .:1 [G2 D3]:1' .:2 [G#2 D3]:2' | [A2 E3]!:3 .:1 [A2 E3]!:3 .:1 [A2 E3]!:2' .:1 [B2 F#3]:1' .:2 [C#3 G3]:2' | [D3 A3]!:3 .:1 [D3 A3]!:3 .:1 [F#2 C#3]!:2' .:1 [F#2 C#3]:1' .:2 [F#2 C#3]:2' | [B2 F#3]!:3 .:1 [B2 F#3]!:3 .:1 [G2 D3]!:2' .:1 [G2 D3]:1' .:2 [F#2 D3]:2' | [E3 B3]!:3 .:1 [E3 B3]!:3 .:1 [A2 E3]!:3 .:1 [A2 G3]!:3 .:1 | [D3 A3]!:6 .:2 [D3 A3]!:2' [D3 A3]!' [D3 A3]!:4'",
    violins: 'A5!:16 | B5:8~ A5:4 D5:1 E5 F#5 F#5 | G5!:8~ B5:8 | A5:12 E5:1 F#5 G5 G#5 | A5!:8~ C#6:8 | D6!:8~ B5:4 F#5:1 G5 A5 A#5 | B5!:8~ C#6:8 | D6!:12 .:4',
    violas: THEME_AAH,
    piano: comps(['A3 D4 F#4', 'B3 D4 F#4', 'B3 D4 G4', 'A3 C#4 E4'], 'x.x.x.x.x.x.x.x.') + ` | ${comp('A3 D4 F#4', 'x.x.x.x.')} ${comp('A3 C#4 F#4', 'x.x.x.x.')} | ${comp('B3 D4 F#4', 'x.x.x.x.')} ${comp('B3 D4 G4', 'x.x.x.x.')} | ${comp('B3 E4 G4', 'x.x.x.x.')} ${comp('C#4 E4 G4', 'x.x.x.x.')} | ${comp('A3 D4 F#4', 'x.x.x...x.x.x...')}`,
    clav: `${comps(['D4 F#4', 'D4 F#4', 'B3 D4', 'C#4 E4'], 'x.ox..x.o.x.x.o.')} | ${comps(['D4 F#4', 'B3 D4', 'B3 E4'], 'x.ox..x.o.x.x.o.')} | ${comp('D4 F#4', 'x.ox....x.x.x...')}`,
    glock: `D6:4 B5 F#6:8 | A5:4 B5 D6:8 | D6:4 B5 G6:8 | ${REST} | D6:4 B5 F#6:8 | A5:4 B5 D6:8 | ${REST} | D6:16`,
    timpani: `D3!:4 .:12 | B2:4 .:12 | G2:4 .:12 | A2:4 .:4 A2:2 A2 A2! A2! | D3!:4 .:12 | B2:4 .:12 | E3:4 .:4 A2:4 A2 | D3!:4 .:4 D3!:2 D3! D3!:4`,
    car: THEME_CAR,
    with: THEME_WITH,
    arms: THEME_ARMS,
    choir: THEME_AAH,
    hey: `${none(3)} | ............X... | ${none(3)} | ............X...`,
  },
};

/**
 * The same tune by more people: the third note is reached for from a long way down, violins play it an
 * octave above, and the choir stands up.
 */
const thick: Music = {
  ...theme,
  parts: {
    ...theme.parts,
    trumpets: `[F#4 A4 D5]!:3 .:1 [D4 F#4 B4]!:3 .:1 .:8 | [D4 F#4 A4]!:3 .:1 [D4 F#4 B4]!:3 .:9 | [G4 B4 D5]!:3 .:1 [D4 G4 B4]!:3 .:1 .:8 | [A4 C#5 F#5]!:3 .:1 [A4 C#5 E5]!:3 .:9 | [F#4 A4 D5]!:3 .:1 [D4 F#4 B4]!:3 .:1 .:8 | [D4 F#4 A4]!:3 .:1 [D4 F#4 B4]!:3 .:9 | [G4 B4 E5]!:3 .:1 [B4 D5 F#5]!:3 .:1 [A4 E5 G5]!:3 .:1 [G4 C#5 E5]!:3 .:1 | .:8 [F#4 A4 D5]!:2' [F#4 A4 D5]!' [A4 D5 F#5]!:4'`,
    rips: `.:8 [A4 D5 F#5]!:7 .:1 | ${REST} | .:8 [B4 D5 G5]!:7 .:1 | ${REST} | .:8 [A4 C#5 F#5]!:7 .:1 | ${REST} | ${REST} | ${REST}`,
    tops: up(12, "D5!:4 B4! F#5!:8 | A4!:4 B4! D5!:8 | D5!:4 B4! G5!:8 | F#5!:4 E5! C#5!:7 .:1 | D5!:4 B4! F#5!:8 | A4!:4 B4! D5!:8 | E5!:4 F#5! G5! E5! | D5!:6 .:2 D5!:2' D5!' F#5!:4'"),
    choir: "[F#4 A4 D5]!:16 | [F#4 B4 D5]!:16 | [G4 B4 D5]!:16 | [E4 A4 C#5]!:16 | [F#4 A4 D5]!:8 [F#4 A4 C#5]! | [F#4 B4 D5]!:8 [G4 B4 D5]! | [G4 B4 E5]!:8 [G4 A4 C#5]! | [F#4 A4 D5]!:7 .:1 [F#4 A4 D5]!:2' [F#4 A4 D5]!' [F#4 A4 D5]!:4'",
  },
};
/** A chorus of `n` bars, which always has the tune's end; from 9 on, some strutting before it. */
function chorus(n: number, m: Music): Music[] {
  if (n < 2 || n > 12) throw new Error(`the tune can be 2 to 12 bars long, not ${n}`);
  if (n > 8) return [deal(strut, range(13 - n, 4), DRUMS), m];
  return [deal(m, n > 6 ? range(9 - n, 8) : [...range(1, n - 2), 7, 8], DRUMS)];
}

/**
 * Hands, and a bass that has all the room it wants. There is a high five on every beat, and what stays in
 * the air after each is a note of the tune.
 */
const claps: Music = {
  bars: 4,
  harmony: 'D7 D7 G7 A7/A#7',
  parts: {
    five: 'D5!:4 B4! F#5! F#5! | A4!:4 B4! D5! D5! | D5!:4 B4! G5! G5! | F#5!:4 E5! D5! F5!',
    hands: '....X.......X... | ....X.......X.X. | ....X.......X... | ....X...x...X...',
    bass: bars(RIFF, ANSWER, up(5, RIFF), 'A2!:3 A2:1 .:1 C3:1 C#3:2 A#1!:2 A#1:1 C2 D2:2 F2'),
    hey: '................ | ............X... | ................ | ............X...',
    // The last beat belongs to whoever comes next.
    snare: `${none(3)} | ............XxXX`,
    low: `${none(3)} | ..............XX`,
    rips: `${again(3, REST)} | .:12 [G#4 D5 F5]!:3 .:1`,
    tops: `${again(3, REST)} | .:12 A#5:1 C6 D6 F6`,
  },
};
const clapping = (n: number): number[] => (n < 4 ? [1, 2, 4].slice(0, n - 1).concat(4) : [...Array.from({ length: n - 4 }, (_, i) => 1 + (i % 2)), 1, 2, 3, 4]).slice(-n);

/** The title once more, at the end of the last chorus: up to the root, and out. */
const button: Music = {
  bars: 1,
  harmony: 'D/D',
  parts: {
    kick: 'X...X...X.......',
    snare: 'X...X...X.......',
    hands: 'X...X...X.......',
    feet: 'X...X...X.......',
    low: 'X...X...X.......',
    crash: 'X...x...X.......',
    bass: "D2!:3 .:1 G1!:3 .:1 D2!:2 .:6",
    bari: "D2!:3 .:1 G2!:3 .:1 D2!:2 .:6",
    twang: "D3!:3 .:1 G3!:3 .:1 D3!:2 .:6",
    trumpets: "[D4 F#4 A4]!:3 .:1 [D4 G4 B4]!:3 .:1 [F#4 A4 D5 F#5]!:2 .:6",
    trombones: "[D3 A3]!:3 .:1 [G2 D3 G3]!:3 .:1 [D3 A3 D4]!:2 .:6",
    tops: "[A5 A6]!:3 .:1 [B5 B6]!:3 .:1 [D5 A5 D6]!:2 .:6",
    violas: '[D4 A4]!:3 .:1 [D4 G4]!:3 .:1 [F#4 A4]!:2 .:6',
    timpani: 'D3!:4 G2! D3!:8',
    glock: 'A5!:4 B5! D6!:8',
    car: 'A4!:4 .:12',
    with: '.:4 B4!:4 .:8',
    arms: '.:8 D5!:6 .:2',
    choir: "[D4 F#4 A4]!:3 .:1 [D4 G4 B4]!:3 .:1 [D4 F#4 A4 D5]!:3 .:5",
  },
};

// ------------------------------------------------------------------------------------ C. her upstairs

/** The tune by one small box with a handle; she only ever needs three notes of it. 3 to 6 are air. */
const box: Music = {
  bars: 8,
  harmony: 'G G Em Em Em Em A A',
  parts: {
    celesta: `D6:8 B5? | F#6:16 | ${REST} | ${REST} | ${REST} | ${REST} | A5:8 B5? | D6?:16`,
    comb: `D7?:8 B6?? | F#6?:16 | ${REST} | .:8 F#6??:8 | ${REST} | ${REST} | A6??:8 B6?? | D7??:16`,
    glass: '[G3 D4]?:16 | [G3 D4]?:16 | [E3 B3]?:16 | [E3 B3]?:16 | [F#3 B3]?:16 | [E3 B3]?:16 | [A3 D4]?:16 | [A3 D4]?:16',
    air: `${REST} | ${REST} | [F#4 D5]??:16 | [G4 B4]??:16 | [F#4 A4]??:16 | [G4 B4]??:16 | [G4 B4]??:16 | [E4 B4]??:16`,
    deep: 'G1??:16 | G1??:16 | E1??:16 | E2??:16 | B1??:16 | E2??:16 | A1??:16 | A1??:16',
  },
};
const MOON: Cast = {
  celesta: player('melody', 'celesta', -19, { hall: 0.55, echo: 0.2, loose: 9 }),
  // The same little hammers an octave up, hardly there: metal, a comb, a drum with pins.
  comb: player('melody', 'glock', -33.5, { pan: 0.2, hall: 0.5, loose: 14 }),
  glass: player('band', 'glass', -28, { hall: 0.7 }),
  air: player('band', 'flautando', -29, { pan: -0.25, hall: 0.8 }),
  deep: player('bass', 'basses', -29.5, { hall: 0.4 }),
};
const moonBars = (n: number): number[] => (n < 4 ? [1, 2, 3].slice(0, n) : [1, 2, ...Array.from({ length: n - 4 }, (_, i) => 3 + (i % 4)), 7, 8]);

// ------------------------------------------------------------------------------------- D. the longest arm

/**
 * The tune's three notes, again and again, each time from one step higher, and each time in less of a
 * hurry to be finished: halves, quarters, eighths, a run. The bass goes up the scale under it.
 */
const climb: Music = {
  bars: 12,
  harmony: 'Bm Bm G A Bm A D Em D G A A',
  parts: {
    basses: 'B1??:16 | B1?? | G1?? | A1?? | B1?:16 | C#2? | D2? | E2 | F#2 | G2 | A2! | A2!',
    celli: 'F#2??:16 | F#2?? | D3?? | E3?? | F#3?:8 D3? | E3? A2? | A3 F#3 | B3 G3 | D4:4 A3 F#3 A3 | D4:4 B3 G3 B3 | E4!:4 D4 A3 D4 | E4!:4 C#4 A3 C#4',
    choir: 'F#3??:16 | F#3?? | G3?? | A3?? | [F#3 B3]?:16 | [E3 A3 C#4]? | [F#3 A3 D4]? | [G3 B3 E4] | [A3 D4 F#4] | [B3 D4 G4] | [A3 D4 E4 A4]! | [A3 C#4 E4 A4]!',
    upper: `${again(7, REST)} | B4?:16 | [A4 D5] | [B4 D5] | [D5 E5]! | [C#5 E5 A5]!`,
    violins: `${again(4, REST)} | D5?:4 B4? F#5?:8 | E5?:4 C#5? A5?:8 | F#5:4 D5 A5:8 | G5:4 E5 B5:8 | A5:2 F#5 D6:4 A5:2 F#5 D6:4 | B5:2 G5 D6:4 B5:2 G5 D6:4 | E6!:8~ D6!:8 | E6!:4~ G6! A6!:8`,
    spiccato: `${again(8, REST)} | ${again(2, REST)} | D5:1 A4 E5 A4 D5 A4 E5 A4 D5! A4 E5! A4 D5! A4 E5! A4 | A4!:1 B4 C#5 D5 E5! F#5 G5 A5 A5! B5 C#6 D6 E6! F#6 G6 G#6`,
    pulse: `${again(2, "B3??:2' F#4??' D4??' F#4??' B3??' F#4??' D4??' F#4??'")} | G3??:2' D4??' B3??' D4??' G3??' D4??' B3??' D4??' | A3??:2' E4??' D4??' E4??' A3??' E4??' C#4??' E4??' | ${"B3?:2' F#4?' D4?' F#4?' B3?' F#4?' D4?' F#4?'"} | C#4?:2' A4?' E4?' A4?' C#4?' A4?' E4?' A4?' | D4?:2' A4?' F#4?' A4?' D4?' A4?' F#4?' A4?' | E4:2' B4' G4' B4' E4' B4' G4' B4' | F#4:1 A4 D5 A4 F#4 A4 D5 A4 F#4 A4 D5 A4 F#4 A4 D5 A4 | G4:1 B4 D5 B4 G4 B4 D5 B4 G4 B4 D5 B4 G4 B4 D5 B4 | A4!:1 D5 E5 D5 A4 D5 E5 D5 A4 D5 E5 D5 A4 D5 E5 D5 | A4!:1 C#5 E5 C#5 A4 C#5 E5 C#5 A4 C#5 E5 C#5 A4 C#5 E5 C#5`,
    horns: `${again(8, REST)} | [F#2 D3 A3]:16 | [G2 D3 B3]:16 | [A2 E3 A3]!:16 | [A2 E3 G3]!:16`,
    trumpets: `${again(10, REST)} | [D4 E4 A4]:16 | [C#5 E5 A5]!:16`,
    // A heart, first.
    timpani: `B2??:2 B2?? .:12 | B2??:2 B2?? .:12 | G2??:2 G2?? .:12 | A2??:2 A2?? .:12 | B2?:2 B2? .:4 B2?:2 B2? .:4 | C#3?:2 C#3? .:4 C#3?:2 C#3? .:4 | D3?:2 D3? .:4 D3?:2 D3? D3? D3? | E3:2 E3? E3? E3? E3 E3? E3? E3? | F#2!:2 F#2 F#2 F#2 F#2! F#2 F#2 F#2 | G2!:2 G2 G2 G2 G2! G2 G2 G2 | A2:1 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 A2 | A2!:1 A2! A2! A2! A2! A2! A2! A2! A2! A2! A2! A2! A2! A2! A2! A2!`,
    drum: `${none(4)} | o............... | o............... | x............... | x.......x....... | X.......X....... | X.......X....... | X...X...X...X... | X...X...X.X.X.X.`,
    hands: `${none(8)} | ....o.......o... | ....x.......x... | x...x...x...x... | X.X.X.X.X.X.X.X.`,
    roll: `${none(10)} | ----oooooooooooo | ooooxxxxxxxxXXXX`,
  },
};
const CLIMB: Cast = {
  choir: player('band', 'aah', -23.5, { pan: -0.2, hall: 0.5 }),
  upper: player('band', 'aah', -25, { pan: 0.25, hall: 0.55, cents: 6 }),
  horns: player('band', 'trombonesSwell', -24, { hall: 0.25 }),
  trumpets: player('band', 'trumpetsSwell', -25, { hall: 0.25 }),
  violins: player('melody', 'violins', -23, { hall: 0.34 }),
  spiccato: player('melody', 'spiccato', -24.5, { hall: 0.2, loose: 4 }),
  pulse: player('band', 'spiccato', -28, { hall: 0.16, pan: 0.2, loose: 4 }),
  celli: player('band', 'celli', -25.5, { hall: 0.26 }),
  basses: player('bass', 'basses', -23, { hall: 0.2 }),
  timpani: player('drums', 'timpani', -18, { pan: -0.05, hall: 0.3 }),
  drum: player('drums', 'bigDrum', -18.5, { hall: 0.12 }),
  hands: player('drums', 'hands', -22, { hall: 0.2 }),
  roll: player('drums', 'crackSnare', -24, { hall: 0.12 }),
};

// ------------------------------------------------------------------------------------------ F. the hit

/** One chord by everybody there is. */
const slam: Music = {
  bars: 1,
  harmony: 'D',
  parts: {
    trumpets: '[D5 F#5 A5]!:7 .:9',
    trombones: '[D3 A3 D4]!:7 .:9',
    bari: 'D2!:8 .:8',
    bass: 'D2!:16',
    violins: '[D5 A5 D6 F#6]!:12 .:4',
    celli: '[D2 A2 D3]!:12 .:4',
    choir: '[D3 A3 D4 F#4 A4 D5]!:12 .:4',
    arms: '[D5 F#5]!:12 .:4',
    timpani: '[D2 D3]!:16',
    drum: 'X...............',
    hands: 'X...............',
    kick: 'X...............',
    crash: 'X...............',
    glock: '[D6 F#6 A6]!:16',
  },
};
const SLAM: Cast = {
  trumpets: player('melody', 'trumpetsFall', -21, { hall: 0.4 }),
  trombones: player('band', 'trombonesFall', -20.5, { hall: 0.34 }),
  bari: player('band', 'bari', -22, { hall: 0.14 }),
  bass: player('bass', 'bass', -17.5),
  violins: player('melody', 'violins', -23, { hall: 0.5 }),
  celli: player('band', 'celli', -23, { hall: 0.4 }),
  choir: player('band', 'aah', -24, { hall: 0.7 }),
  arms: player('voices', 'arms', -20, { hall: 0.6 }),
  timpani: player('drums', 'timpani', -18, { hall: 0.4 }),
  drum: player('drums', 'bigDrum', -16, { hall: 0.2 }),
  hands: player('drums', 'hands', -15, { hall: 0.4 }),
  kick: player('drums', 'stompKick', -16),
  crash: player('drums', 'crashes', -22, { hall: 0.3 }),
  glock: player('melody', 'glock', -30, { hall: 0.5 }),
};
/** The last beat before the last chorus. */
const pickup: Music = {
  bars: 1,
  harmony: 'A7',
  parts: {
    snare: '........o...XxXX',
    high: '..........x.x...',
    low: '.............XXX',
    hands: '............X...',
    bass: '.:12 A1!:1 B1 C#2:2',
    bari: '.:12 A1!:1 B1 C#2:2',
    trombones: '.:12 [A2 E3 G3]!:2 .:2',
    rips: '.:12 [G4 C#5 E5]!:3 .:1',
    tops: '.:8 A4:1 B4 C#5 D5 E5 F#5 G5 G#5',
  },
};

// ---------------------------------------------------------------------------------------- H. the kazoo

/** In C, because that is what the telephone is in, and the only chord anybody knows on a ukulele. */
const tag: Music = {
  bars: 3,
  harmony: 'C C C',
  parts: {
    uke: '[G4 C4 E4 C5]:3 .:1 [G4 C4 E4 C5]?:3 .:1 [G4 C4 E4 C5]:2 [C5 E4 C4 G4]? .:2 [C5 E4 C4 G4]? | [G4 C4 E4 C5]?:3 .:1 [G4 C4 E4 C5]?:3 .:1 [G4 C4 E4 C5]:2 [C5 E4 C4 G4]? .:2 [C5 E4 C4 G4]? | [G4 C4 E4 C5]:2 .:2 [G4 C4 E4 C5]?:2 [G4 D4 F4 B4] [G4 C4 E4 C5]!:3 .:5',
    kazoo: `${REST} | .:8 C4:4 A3 | E4:6 .:10`,
    // Nobody told him it was over.
    last: `${REST} | ${REST} | .:11 C#4:5`,
  },
};
const TAG: Cast = {
  uke: player('band', 'uke', -24, { hall: 0.05, strum: 13, loose: 5 }),
  kazoo: player('melody', 'kazoo', -19.5, { hall: 0.05 }),
  last: player('melody', 'kazooSad', -19.5, { hall: 0.05 }),
};

// ------------------------------------------------------------------------------------- putting it together

const TONES: Readonly<Record<string, readonly number[]>> = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10] };
const PCS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** What a chord is made of: its root and all of it, as pitch classes. */
function chordOf(name: string): { root: number; tones: number[] } {
  const m = /^([A-G]#?)(.*)$/.exec(name)!;
  const root = PCS.indexOf(m[1]);
  return { root, tones: TONES[m[2]].map((t) => (root + t) % 12) };
}
const nearest = (pc: number, to: number): number => pc + 12 * Math.round((to - pc) / 12);

interface Cut {
  /** Sixteenths from the beginning of the film. */
  step: number;
  size: '' | '!' | '?';
}
/** “9.1! 11.3+ 13.4?” */
const cutsOf = (text: string): Cut[] =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .map((c) => {
      const m = /^(\d+)\.([1-4])(\+?)([!?]?)$/.exec(c);
      if (!m) throw new Error(`not a cut: ${c}`);
      return { step: Number(m[1]) * 16 + (Number(m[2]) - 1) * 4 + (m[3] ? 2 : 0), size: m[4] as Cut['size'] };
    });

/** Whoever hits when the picture changes. Never the same way twice running. */
const HITTERS: Cast = {
  drum: player('extras', 'bigDrum', -15, { hall: 0.15 }),
  kick: player('extras', 'stompKick', -18),
  crash: player('extras', 'crashes', -20, { hall: 0.14 }),
  timpani: player('extras', 'timpani', -17.5, { hall: 0.25 }),
  low: player('extras', 'trombonesFall', -19, { hall: 0.2 }),
  high: player('extras', 'trumpetsFall', -20.5, { hall: 0.22 }),
  bows: player('extras', 'spiccato', -20, { hall: 0.25 }),
  snap: player('extras', 'snap', -21, { hall: 0.2 }),
};

/** `harmony`: a chord a bar of the film, or two with a `/`. */
function hits(cuts: readonly Cut[], harmony: readonly string[]): Compiled {
  const tracks: Record<string, Note[]> = Object.fromEntries(Object.keys(HITTERS).map((k) => [k, []]));
  let top = 76;
  cuts.forEach(({ step, size }, k) => {
    const halves = harmony[Math.floor(step / 16)]?.split('/');
    if (!halves) throw new Error(`there is nothing to hit in bar ${Math.floor(step / 16)}`);
    const { root, tones } = chordOf(halves[step % 16 >= 8 && halves[1] ? 1 : 0]);
    const note = (who: string, midi: number, long: number, vel: number, nth = 0): void => void tracks[who].push({ at: step, long, midi, vel, nth, to: null });
    // The nearest chord note to where the last one was, not twice the same, and two more below it.
    const tops = tones.flatMap((pc) => [nearest(pc, 73), nearest(pc, 73) + 12, nearest(pc, 73) - 12]).filter((m) => m >= 71 && m <= 82);
    tops.sort((a, b) => Math.abs(a - top) + (a === top ? 3 : 0) - (Math.abs(b - top) + (b === top ? 3 : 0)));
    top = tops[0];
    const below = [...Array(16).keys()].map((d) => top - 1 - d).filter((m) => tones.includes(m % 12)).slice(0, 2);
    if (size === '?') {
      note('snap', 0, 1, 1);
      [top, ...below].forEach((m, n) => note('bows', m, 1, 0.9, n));
      return;
    }
    const strong = size === '!' ? 1 : 0.8;
    note('drum', 0, 1, strong);
    note('kick', 0, 1, strong);
    if (size === '!' || k % 2 === 0) note('crash', 0, 1, size === '!' ? 1 : 0.65);
    note('timpani', nearest(root, 43), 4, strong);
    note('low', nearest(root, 42), 1.5, strong);
    if (size === '!' || k % 3 !== 1) [top, ...below].forEach((m, n) => note('high', m, 1.5, strong, n));
    if (size !== '!' && k % 3 === 1) [top + 12, ...below].forEach((m, n) => note('bows', m, 1, 1, n));
  });
  const piece: Piece = { bpm: BPM, players: HITTERS, sections: [], loop: -1 };
  return { piece, steps: harmony.length * 16, loopStep: -1, tracks: Object.entries(tracks).map(([name, notes]) => ({ name, player: HITTERS[name], notes })), chords: [], starts: [], packs: [] };
}

interface Part {
  at?: number;
  ends?: number;
  piece?: Compiled;
  sound?: (r: never) => Float32Array[];
  [option: string]: unknown;
}
interface Mark {
  section: string;
  bpm: number | null;
  at: number;
  until: number;
  /** When each bar begins (s). */
  bars: number[];
  note?: string;
}

const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
const parts: Part[] = [];
export const grid: Mark[] = [];
/** The chord of every bar so far. */
const harmony: string[] = [];

/** So many bars more; returns when they begin. */
function lay(section: string, length: number, chords: string, note = ''): number {
  const first = harmony.length;
  const all = chords.split(/\s+/);
  for (let b = 0; b < length; b++) harmony.push(all[b % all.length]);
  grid.push({
    section,
    bpm: BPM,
    at: first * BAR,
    until: harmony.length * BAR,
    bars: Array.from({ length }, (_, b) => (first + b) * BAR),
    note: `bars ${first}–${harmony.length}${note && `; ${note}`}`,
  });
  return first * BAR;
}

/** One piece out of several blocks, one part of the cue for every stem that somebody of it belongs to. */
function play(name: string, at: number, list: readonly Music[], cast: Cast, o: { desk?: boolean; swing?: boolean; rubato?: readonly [number, number]; gain?: number; [option: string]: unknown } = {}): void {
  const { desk, swing, rubato, gain = 0, ...rest } = o;
  const here = Object.fromEntries(Object.entries(cast).filter(([who]) => list.some((m) => m.parts[who] !== undefined)));
  const piece = compile({ bpm: BPM, ...(swing && { swing: 0.55, swingOn: 16 }), ...(rubato && { rubato }), players: here, sections: list.map((m) => ({ bars: m.bars, chords: 'I', parts: m.parts })), loop: -1 }, name);
  for (const stem of ['drums', 'bass', 'band', 'melody', 'voices', 'extras'] as const) {
    const solo = piece.tracks.filter((t) => cast[t.name].in === stem && t.notes.length).map((t) => t.name);
    if (solo.length) parts.push({ name: `${name}: ${stem}`, group: stem, at, piece, solo, gain: gain + (desk ? (BALANCE[stem] ?? 0) : 0), ...(desk && stem !== 'bass' && { desk: stem === 'drums' ? 'drums' : 'band' }), ...rest });
  }
}
const all = (list: readonly Music[]): string => list.map((m) => Array.from({ length: m.bars }, (_, b) => m.harmony.split(/\s+/)[b % m.harmony.split(/\s+/).length]).join(' ')).join(' ');
const E = EDIT;

// A
{
  const music = deal(commercial, [...commercialBars(E.commercial - 1), 11], DRUMS);
  const at = lay('A  the commercial', E.commercial, music.harmony, `breaks off ${E.breaksOff} beats into its last bar, at ${((E.commercial - 1) * BAR + E.breaksOff * BEAT).toFixed(3)} s`);
  const off = at + (E.commercial - 1) * BAR + E.breaksOff * BEAT;
  play('the commercial', at, [music], COMMERCIAL, { rubato: [0.03, 2], until: off, out: 'cut', swell: [0, 5] });
  // A room under it from the start, so that when the music is cut there is still where it was.
  if (E.air) lay('A  … and nothing', E.air, 'D', 'room tone');
  const until = harmony.length * BAR;
  parts.push({ name: 'a room', group: 'extras', at, sound: (r) => roomTone(until - at, r), lufs: -54 });
}
// B
{
  const at = lay('B1 the title', E.title, 'D', 'CAR WITH ARMS on beats 1, 2, 3 of its first bar');
  play('the title', at, [deal(title, [1, ...Array.from({ length: E.title - 1 }, () => 2)], DRUMS)], BAND, { desk: true, swing: true });
  parts.push({ name: 'the title: a boom', group: 'extras', at, sound: (r) => biggest(r), lufs: -14 });

  const first = chorus(E.first, theme);
  play('the tune', lay('B2 the tune', E.first, all(first), 'stops dead on its last beat'), first, BAND, { desk: true, swing: true });

  const clapped = deal(claps, clapping(E.claps), DRUMS);
  play('hands and bass', lay('B3 hands and bass', E.claps, clapped.harmony, 'a high five on every beat'), [clapped], BAND, { desk: true, swing: true });

  const second = chorus(E.second, thick).map((m) => raised(m, 1, DRUMS));
  const start = lay('B4 the tune, higher', E.second, all(second), 'stops dead on its last beat');
  play('the tune, higher', start, second, BAND, { desk: true, swing: true, until: harmony.length * BAR, out: 0.6 });
}
// C
{
  const music = deal(box, moonBars(E.moon), DRUMS);
  play('the Moon', lay('C  the Moon', E.moon, music.harmony, 'three notes, air, three notes'), [music], MOON, { rubato: [0.05, 2] });
}
// D, E
{
  const music = raised(deal(climb, range(13 - E.arm, 12), DRUMS), 2, DRUMS);
  const at = lay('D  the longest arm', E.arm, music.harmony, 'dead on the bar line');
  const until = harmony.length * BAR;
  play('the arm', at, [music], CLIMB, { out: 'cut', swell: [-7, 0] });
  parts.push({ name: 'the arm: riser', group: 'extras', ends: until, sound: (r) => riser(Math.min(until - at, 9), r, { from: 59, to: 83 }), lufs: -19 });
  lay('E  SILENCE', E.silence, 'E', 'zeros');
}
// F
{
  const at = lay('F  THE HIT', E.hit, 'E', 'on its first beat; the last one leads on');
  parts.push({ name: 'the hit', group: 'extras', at, sound: (r) => biggest(r, { key: 2 }), lufs: -7 });
  play('the hit', at, [raised(slam, 2, DRUMS)], SLAM);
  play('leading on', harmony.length * BAR - BAR, [raised(pickup, 2, DRUMS)], BAND, { desk: true });
}
// G
{
  const n = Math.max(3, E.last);
  const tune = n <= 7 ? [...range(1, n - 2), 7] : range(1, 7);
  const list = [...(n > 8 ? [deal(strut, range(13 - n, 4), DRUMS)] : []), deal(thick, tune, DRUMS), button].map((m) => raised(m, 2, DRUMS));
  play('the last chorus', lay('G  the last chorus', n, all(list), 'the title again on beats 1, 2 and 3 of its last bar'), list, BAND, { desk: true, swing: true, gain: 0.5 });
}
// H
{
  const music = deal(tag, [...Array.from({ length: Math.max(0, E.tag - 2) }, () => 1), 2, 3], DRUMS);
  const at = lay('H  the kazoo', Math.max(2, E.tag), 'C', 'the phone on beats 1 and 2 of its first bar');
  for (const beat of [0, 1]) parts.push({ name: 'the phone', group: 'extras', at: at + beat * BEAT, sound: (r) => phone(0.31, r), lufs: -22 });
  play('the kazoo', at, [music], TAG);
}
// The cuts
{
  const list = cutsOf(EDIT.cuts);
  if (list.length) parts.push({ name: 'hits on the cuts', group: 'extras', at: 0, piece: hits(list, harmony) });
  for (const { step, size } of list) if (size === '!') parts.push({ name: 'a breath', group: 'extras', ends: step * (BEAT / 4), sound: (r) => inhale(0.62, r), lufs: -27 });
}
export const score = { seconds: harmony.length * BAR + EDIT.tail, parts };
