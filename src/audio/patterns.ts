/**
 * The soundtrack's raw material (DESIGN §13.2): drum grooves, bass lines, chord-stab rhythms,
 * arpeggio shapes and the lead's melodic motifs. The composer picks, varies and realises these
 * against the progression; nothing here knows about pitches in the key except as chord roles and
 * scale steps, so every pattern fits every chord.
 *
 * Grids are one bar of sixteenths written as 16-character strings.
 */

export type DrumId = 'kick' | 'snare' | 'clap' | 'hat' | 'openHat' | 'shaker' | 'rim' | 'tomHigh' | 'tomLow' | 'crash';

export const DRUM_IDS: readonly DrumId[] = ['kick', 'snare', 'clap', 'hat', 'openHat', 'shaker', 'rim', 'tomHigh', 'tomLow', 'crash'];

/** Velocity of a grid character: '.' rest, 'g' ghost, 'o' normal, 'x' accent, 'X' full. */
export function gridVelocity(ch: string): number {
  switch (ch) {
    case 'g':
      return 0.3;
    case 'o':
      return 0.62;
    case 'x':
      return 0.85;
    case 'X':
      return 1;
    default:
      return 0;
  }
}

export interface DrumGroove {
  /** Grids per drum for the core kit (kick, backbeat, eighth hats): the "swinging" layer. */
  core: Partial<Record<DrumId, readonly string[]>>;
  /** Grids for the full kit on top (ghosts, sixteenths, open hats, claps): the flow-2 layer. */
  full: Partial<Record<DrumId, readonly string[]>>;
}

/**
 * Grooves per style. Where a drum has several grids, the composer picks one per bar (kick
 * variations) or per section (the rest), so the groove breathes without wandering.
 */
export const GROOVES: Readonly<Record<'funk' | 'drive' | 'soft', DrumGroove>> = {
  funk: {
    core: {
      kick: ['x.........x.....', 'x.....o...x.....', 'x..o......x.....', 'x.......x.o.....', 'x.........x..o..'],
      snare: ['....x.......x...'],
      hat: ['x.o.x.o.x.o.x.o.', 'x.o.x.o.x.o.x.oo'],
    },
    full: {
      hat: ['.g.g.g.g.g.g.g.g'],
      snare: ['.......g.g......', '......g..g....g.', '.g.....g.....g..'],
      openHat: ['..............o.', '......o.......o.'],
      clap: ['....o.......o...'],
      shaker: ['g.o.g.o.g.o.g.o.'],
    },
  },
  drive: {
    core: {
      kick: ['x...x...x...x...', 'x...x...x...x.o.'],
      snare: ['....x.......x...'],
      hat: ['x.o.x.o.x.o.x.o.'],
    },
    full: {
      openHat: ['..o...o...o...o.'],
      hat: ['.g.g.g.g.g.g.g.g'],
      clap: ['....o.......o...'],
      shaker: ['g.o.g.o.g.o.g.o.'],
      snare: ['.......g......g.', '..........g..g..'],
    },
  },
  soft: {
    core: {
      kick: ['o.......o.......', 'o.........o.....'],
      rim: ['....o.......o...'],
      shaker: ['g.o.g.o.g.o.g.o.'],
    },
    full: {
      hat: ['..g...g...g...g.'],
    },
  },
};

/** A drum fill over the end of a bar: [step, drum, velocity]. The groove stops at `from`. */
export interface DrumFill {
  from: number;
  hits: readonly (readonly [number, DrumId, number])[];
}

/** Fills for the last bar of a section (big) and of its first phrase (small). */
export const FILLS: Readonly<{ big: readonly DrumFill[]; small: readonly DrumFill[] }> = {
  big: [
    {
      from: 8,
      hits: [
        [8, 'snare', 0.5],
        [10, 'snare', 0.6],
        [12, 'tomHigh', 0.85],
        [13, 'tomHigh', 0.65],
        [14, 'tomLow', 0.9],
        [15, 'tomLow', 0.7],
      ],
    },
    {
      from: 10,
      hits: [
        [10, 'snare', 0.55],
        [11, 'snare', 0.4],
        [12, 'snare', 0.7],
        [13, 'snare', 0.55],
        [14, 'snare', 0.85],
        [15, 'snare', 1],
      ],
    },
    {
      from: 12,
      hits: [
        [12, 'tomHigh', 0.85],
        [13, 'tomHigh', 0.7],
        [14, 'tomLow', 0.9],
        [15, 'snare', 0.95],
      ],
    },
    // Everybody stops, except for two hands.
    {
      from: 8,
      hits: [
        [8, 'kick', 1],
        [8, 'snare', 0.9],
        [12, 'clap', 1],
        [14, 'clap', 1],
        [15, 'snare', 0.5],
      ],
    },
    {
      from: 10,
      hits: [
        [10, 'tomHigh', 0.8],
        [11, 'tomHigh', 0.55],
        [12, 'tomLow', 0.85],
        [13, 'tomHigh', 0.65],
        [14, 'tomLow', 0.9],
        [15, 'snare', 1],
      ],
    },
    {
      from: 12,
      hits: [
        [12, 'snare', 0.9],
        [13, 'kick', 0.8],
        [14, 'snare', 0.95],
        [15, 'snare', 0.6],
      ],
    },
    {
      from: 6,
      hits: [
        [6, 'snare', 0.85],
        [8, 'tomHigh', 0.8],
        [9, 'snare', 0.4],
        [10, 'tomHigh', 0.8],
        [12, 'tomLow', 0.9],
        [13, 'snare', 0.45],
        [14, 'tomLow', 0.95],
        [15, 'kick', 0.8],
      ],
    },
  ],
  small: [
    { from: 14, hits: [[14, 'snare', 0.5], [15, 'snare', 0.75]] },
    { from: 13, hits: [[13, 'snare', 0.35], [14, 'openHat', 0.6], [15, 'snare', 0.6]] },
    { from: 12, hits: [[12, 'snare', 0.9], [14, 'kick', 0.8], [15, 'snare', 0.45]] },
    { from: 12, hits: [[12, 'snare', 0.85], [13, 'tomHigh', 0.6], [14, 'tomLow', 0.75]] },
  ],
};

/** The break, bar by bar: the floor goes, a pulse comes back, doubles, rolls, and stops for a breath. */
export const BREAK: Readonly<Partial<Record<DrumId, readonly string[]>>> = {
  kick: ['x...............', 'x.........o.....', 'x...............', 'x.......o.o.....', 'x...x...x...x...', 'x...x...x...x...', 'x.x.x.x.x.x.x.x.', 'x...x...x.......'],
  hat: ['................', '..o...o...o...o.', '..o...o...o...o.', '..o...o...o...oo', '..x...x...x...x.', '..x...x...x...x.', 'x.x.x.x.x.x.x.x.', '................'],
  snare: ['................', '................', '................', '............g.go', '................', '............g.g.', 'g.g.g.g.o.o.o.o.', 'gggoooooooxxxxX.'],
};
/** … and the bass under it. */
export const BREAK_BASS: readonly string[] = ['R...............', 'R...............', 'R...............', 'R.......r.r.....', 'r...r...r...r...', 'r...r...r...r...', 'r.r.r.r.r.r.r.r.', 'r.r.r.r.r.......'];

/**
 * Bass lines by chord role: 'R' root (long), 'r' root (short), 'O'/'o' octave, '5' fifth,
 * '7' seventh, 'a' approach (a scale step into the next chord's root), 'g' ghost (muted root).
 */
export const BASS: Readonly<Record<'calm' | 'funk' | 'drive' | 'results', readonly string[]>> = {
  calm: ['R.......5.......', 'R...........R...', 'R.......R...5...'],
  funk: ['R..r..or..R.5.oa', 'R.....r.R..r.o..', 'R..g..o.r.r.5.o.', 'R...r..ro..r.5.a', 'R.....or..R.7.oa'],
  drive: ['r.r.o.r.r.r.o.ra', 'r.r.o.r.r.o.r.o.', 'r.ror.r.r.ror.ra'],
  results: ['R...............', 'R.......5.......'],
};

/** Chord stabs: 'x' accented short stab, 'o' softer stab, 'L' long chord. */
export const KEYS: Readonly<Record<'calm' | 'funk' | 'drive' | 'results', readonly string[]>> = {
  calm: ['L...............'],
  funk: ['..x...x...x...x.', '..x..o....x..o..', '...x..x....x..x.', '..x...o...x..ox.'],
  drive: ['..x...x...x...x.', '..x...x..x..x...'],
  results: ['L.......L.......', 'L...............'],
};

/** The clavinet: two notes of the chord, `x` struck, `o` brushed. Each goes with every bass line. */
export const CLAV: Readonly<Record<'funk' | 'lift' | 'drive', readonly string[]>> = {
  funk: ['x.ox..x.o.x.x.o.', 'xo.x..ox..xo.x..', '..xo..x.o.xo..x.', 'x..xo.x...xox.o.', '..x.xo..x.x.xo.o'],
  lift: ['..x...x...x...x.', '..x..ox...x..ox.'],
  drive: ['x.xox.xox.xox.xo', 'xoxoxoxoxoxoxoxo'],
};
/** The guitar that says wacka. */
export const WAH: Readonly<Record<'funk' | 'lift' | 'drive' | 'break', readonly string[]>> = {
  funk: ['x.o.x.oox.o.x.oo', '....x.oo....x.oo', 'x.oox.o.x.oox.oo'],
  lift: ['..o...o...o...oo'],
  drive: ['x.oox.oox.oox.oo'],
  break: ['....x.oo....x.oo'],
};

/** What the brass has to say at the end of a phrase: `x` short, `L` held to the next. */
export const HITS: readonly string[] = ['......x.x...x...', '..x.x.......x.x.', '........x.xx.x..', '....x..x..L.....', 'x..x..x.........', '..........x.L...'];

/** Bongos and tambourine, when it is busy. */
export const HAND_DRUMS = { bongo: ['x.xxo.x.x.xxo.xx', 'x..xo.x...x.ox.x', 'xo.xo.x.x.x.oxxo'], tamb: ['..x...x...x...x.', 'x.x.x.x.x.x.x.x.'] } as const;

/** Two hands, the answer to everything: beat four, and after it. */
export const CLAP_CLAP: readonly number[] = [12, 14];

/**
 * Arpeggio shapes: indices into the chord's notes over two octaves, one per sixteenth. The soft
 * shape (menu) plays eighths.
 */
export const ARP: Readonly<Record<'full' | 'soft', readonly (readonly number[])[]>> = {
  full: [
    [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7],
    [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7, 6, 4, 5, 3],
    [0, 4, 1, 5, 2, 6, 3, 7, 0, 4, 1, 5, 2, 6, 3, 7],
    [0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 6, 7, 6, 5],
  ],
  soft: [
    [0, 1, 2, 3, 4, 3, 2, 1],
    [0, 2, 1, 3, 2, 4, 3, 1],
  ],
};

// ---------------------------------------------------------------------------------------------
// Melodic motifs

/** One note of a motif: onset and length in sixteenths, a step in the scale from the previous note. */
export interface MotifNote {
  on: number;
  dur: number;
  step: number;
  /** Must land on a chord tone of the chord under it. */
  chord: boolean;
}

export interface Motif {
  name: string;
  notes: readonly MotifNote[];
}

/** Motif length: two bars. */
export const MOTIF_STEPS = 32;

/**
 * Parse "on:dur:step[c] …" ('|' marks bar lines for reading and is ignored). `step` is in scale
 * steps from the previous note; 'c' asks for a chord tone.
 */
export function parseMotif(name: string, s: string): Motif {
  const notes: MotifNote[] = [];
  for (const tok of s.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const m = /^(\d+):(\d+):([+-]?\d+)(c?)$/.exec(tok);
    if (!m) throw new Error(`bad motif token ${tok} in ${name}`);
    notes.push({ on: Number(m[1]), dur: Number(m[2]), step: Number(m[3]), chord: m[4] === 'c' });
  }
  return { name, notes };
}

/**
 * Calls: two-bar statements that open a phrase. Written for a synth-funk lead with a heroic lift:
 * the 3+3+2 tresillo, syncopated pushes over the bar line, rising leaps that fall back by step,
 * and space to answer into.
 */
export const CALLS: readonly Motif[] = [
  parseMotif('hero rise', '0:3:0c 3:3:+1 6:2:+1 8:6:+2c 14:2:-1 | 16:4:+1c 20:2:-1 22:2:-1 24:6:-1c'),
  parseMotif('funk hook', '0:2:0c 2:1:0 3:3:+2 6:2:-1 8:2:0c 10:4:+1 14:2:-2 | 16:2:0c 18:1:0 19:3:+2 22:2:-1 24:4:-1c'),
  parseMotif('leap and fall', '0:4:0c 4:2:+3 6:2:+1 8:6:0c 14:2:-1 | 16:2:-1 18:2:-1 20:6:-1c'),
  parseMotif('pickup run', '2:1:0 3:1:+1 4:4:+1c 8:2:+1 10:2:+1 12:4:-1c | 16:6:+2c 22:2:-1 24:8:-2c'),
  parseMotif('call and echo', '0:2:0c 2:2:+1 4:4:+2c | 16:2:+1 18:2:+1 20:4:+1c'),
  parseMotif('push', '0:3:0c 3:3:-1 6:4:+2 10:4:+1 14:6:+1c | 20:2:-1 22:2:-1 24:6:-2c'),
];

/** Responses: two bars that answer a call and come to rest on a long chord tone. */
export const RESPONSES: readonly Motif[] = [
  parseMotif('settle', '0:2:+1 2:2:-1 4:4:-1c 8:2:+1 10:2:-1 12:4:-1 | 16:12:-1c'),
  parseMotif('step down home', '0:3:0c 3:3:-1 6:2:-1 8:6:-1c 14:2:+1 | 16:12:-1c'),
  parseMotif('answer up', '0:2:-1 2:2:+1 4:4:+1c 8:4:+1 12:4:+1 | 16:12:+1c'),
  parseMotif('syncopated close', '0:2:0c 2:2:+1 4:2:-1 6:4:-1 10:6:-1c | 16:3:+1 19:9:-1c'),
];
