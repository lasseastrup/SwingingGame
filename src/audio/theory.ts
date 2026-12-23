/**
 * Music theory for the soundtrack and the musical effects (DESIGN §13): one key, its scale, the
 * diatonic chords, the progression bank every section of the soundtrack draws from, chord voicing
 * with smooth voice leading, and the pitches the perfect-release chime may use over each chord.
 *
 * Everything is diatonic to one major scale, so any two layers and any chime agree. The only
 * dissonance left is the "avoid note": a scale note a semitone above a chord tone, which forms a
 * minor ninth against it. Avoid notes are left out of the chime ladder and kept off strong beats
 * and long notes in the melody.
 *
 * Pure maths, no Web Audio: tested in Node.
 */

/** Semitones of the major scale above its tonic. */
export const MAJOR_STEPS: readonly number[] = [0, 2, 4, 5, 7, 9, 11];

/**
 * The soundtrack's key: D major. Its modes give the funk vamps (E Dorian on ii), the "royal road"
 * lift (IV–V–iii–vi) and the heroic cadence (IV–V–I) without leaving the key signature.
 */
export const KEY_TONIC_PC = 2;
/** D4: the tonic in the middle of the range. */
export const KEY_TONIC_MIDI = 62;

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Pitch class (0 = C) of a MIDI note. */
export function pc(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function noteName(midi: number): string {
  return NAMES[pc(midi)] + String(Math.floor(midi / 12) - 1);
}

/** Pitch classes of the key's scale, tonic first. */
export const SCALE_PCS: readonly number[] = MAJOR_STEPS.map((s) => (KEY_TONIC_PC + s) % 12);

/** Scale degree (0–6) of each pitch class, or −1 for a pitch class outside the key. */
const DEGREE_OF_PC = new Int8Array(12).fill(-1);
SCALE_PCS.forEach((p, d) => (DEGREE_OF_PC[p] = d));

export function inKey(midi: number): boolean {
  return DEGREE_OF_PC[pc(midi)] >= 0;
}

/** Scale degree 0–6 of an in-key note, or −1. */
export function degreeOf(midi: number): number {
  return DEGREE_OF_PC[pc(midi)];
}

/**
 * Absolute scale index of an in-key note: seven per octave, so adding n moves n scale steps. A note
 * outside the key counts as the in-key note just below it.
 */
export function scaleIndex(midi: number): number {
  let m = midi;
  while (DEGREE_OF_PC[pc(m)] < 0) m--;
  const rel = m - KEY_TONIC_PC;
  return Math.floor(rel / 12) * 7 + DEGREE_OF_PC[pc(m)];
}

/** The note at an absolute scale index (inverse of `scaleIndex`). */
export function midiOfIndex(index: number): number {
  const oct = Math.floor(index / 7);
  return KEY_TONIC_PC + oct * 12 + MAJOR_STEPS[index - oct * 7];
}

/** The in-key note `steps` scale steps above (or below, when negative) `midi`. */
export function scaleStep(midi: number, steps: number): number {
  return midiOfIndex(scaleIndex(midi) + steps);
}

/** MIDI note of scale degree `degree` counted from `tonicMidi` (7 is the tonic an octave up). */
export function degreeToMidi(degree: number, tonicMidi = KEY_TONIC_MIDI): number {
  return midiOfIndex(scaleIndex(tonicMidi) + degree);
}

// ---------------------------------------------------------------------------------------------
// Chords

export interface Chord {
  /** Display name, e.g. "Em9". */
  readonly name: string;
  /** Root's scale degree, 0–6. */
  readonly degree: number;
  /** Root pitch class. */
  readonly root: number;
  /**
   * Chord tones as pitch classes, root first: root, third (the fourth when suspended), fifth,
   * seventh (or sixth), then the ninth when the chord has one.
   */
  readonly tones: readonly number[];
  /** The four-note core (root, third or fourth, fifth, seventh or sixth): what avoid notes clash with. */
  readonly core: readonly number[];
  /** Scale pitch classes that may sound over the chord for any length: the scale minus avoid notes. */
  readonly available: readonly number[];
  /**
   * The perfect-release chime's ladder over this chord: ascending MIDI notes from the lowest chord
   * tone at or above `CHIME_LOW`, then every available note up to `CHIME_HIGH`.
   */
  readonly ladder: readonly number[];
}

export interface ChordOptions {
  /** Add the ninth (only where it is a whole step above the root, so never a minor ninth). */
  ninth?: boolean;
  /** Replace the third with the fourth. */
  sus4?: boolean;
  /** A sixth instead of the seventh. */
  sixth?: boolean;
}

/** Lowest and highest note of the chime ladder: E5 to E7, bright over the music on a phone. */
export const CHIME_LOW = 76;
export const CHIME_HIGH = 100;

const scalePc = (i: number): number => SCALE_PCS[((i % 7) + 7) % 7];
const interval = (from: number, to: number): number => (to - from + 12) % 12;

/** A chord stacked in thirds on scale degree `degree`, so all of its notes are in the key. */
export function diatonicChord(degree: number, opts: ChordOptions = {}): Chord {
  const root = scalePc(degree);
  const third = opts.sus4 ? scalePc(degree + 3) : scalePc(degree + 2);
  const fifth = scalePc(degree + 4);
  const top = opts.sixth ? scalePc(degree + 5) : scalePc(degree + 6);
  const core = [root, third, fifth, top];
  const tones = [...core];
  if (opts.ninth) {
    const ninth = scalePc(degree + 1);
    if (interval(root, ninth) !== 2) throw new Error(`no natural ninth on degree ${degree}`);
    tones.push(ninth);
  }
  const available = SCALE_PCS.filter((p) => {
    if (tones.includes(p)) return true;
    // The third against a suspended fourth is a clash too, whatever its interval.
    if (opts.sus4 && p === scalePc(degree + 2)) return false;
    return !core.includes((p + 11) % 12);
  });
  const ladder = buildLadder(core, available);
  return { name: chordName(root, third, fifth, top, opts), degree, root, tones, core, available, ladder };
}

function buildLadder(core: readonly number[], available: readonly number[]): number[] {
  let start = CHIME_LOW;
  while (!core.includes(pc(start))) start++;
  const out: number[] = [];
  for (let m = start; m <= CHIME_HIGH; m++) if (available.includes(pc(m))) out.push(m);
  return out;
}

function chordName(root: number, third: number, fifth: number, top: number, opts: ChordOptions): string {
  const r = NAMES[root];
  const t = interval(root, third);
  const f = interval(root, fifth);
  const s = interval(root, top);
  if (opts.sus4) return `${r}${s === 10 ? '7' : ''}sus4`;
  if (opts.sixth) return `${r}${t === 3 ? 'm' : ''}6`;
  const minor = t === 3;
  if (f === 6) return `${r}m7b5`;
  const n = opts.ninth ? '9' : '7';
  if (minor) return `${r}m${n}`;
  return s === 11 ? `${r}maj${n}` : `${r}${n}`;
}

/** The chords the soundtrack uses, by their roman numeral in D major. */
export const CHORDS = {
  I: diatonicChord(0, { ninth: true }), // Dmaj9
  ii: diatonicChord(1, { ninth: true }), // Em9
  iii: diatonicChord(2), // F#m7
  IV: diatonicChord(3, { ninth: true }), // Gmaj9
  V: diatonicChord(4, { ninth: true }), // A9
  Vsus: diatonicChord(4, { sus4: true }), // A7sus4
  vi: diatonicChord(5, { ninth: true }), // Bm9
  I6: diatonicChord(0, { sixth: true }), // D6
} as const;

export type ChordName = keyof typeof CHORDS;

/** The tonic, where the soundtrack resolves. */
export const TONIC: Chord = CHORDS.I;

// ---------------------------------------------------------------------------------------------
// Progression bank

/** What a section of the soundtrack is for; each draws its progressions from its own list. */
export type SectionKind = 'menu' | 'groove' | 'lift' | 'hook' | 'break' | 'heroic' | 'drive' | 'resolve' | 'results';

/**
 * Sections that are written out: the song itself, and the break that takes everything away and
 * builds it up again. Their two phrases are the two progressions of their list, in order.
 */
export const WRITTEN: ReadonlySet<SectionKind> = new Set(['hook', 'break']);

/** Chords per half bar: a progression is four bars, eight slots. */
export const SLOTS_PER_PHRASE = 8;

const P = (s: string): Chord[] => {
  const names = s.trim().split(/\s+/) as ChordName[];
  if (names.length !== SLOTS_PER_PHRASE) throw new Error(`progression needs ${SLOTS_PER_PHRASE} slots: ${s}`);
  return names.map((n) => CHORDS[n]);
};

/**
 * Four-bar progressions per section kind, two slots per bar. Every chord is diatonic, so any
 * progression can follow any other.
 */
export const PROGRESSIONS: Readonly<Record<SectionKind, readonly (readonly Chord[])[]>> = {
  // Dreamy and slow-moving for the menu: IV–iii–ii–I, I–vi–IV–V.
  menu: [P('IV IV iii iii ii ii I I'), P('I I vi vi IV IV Vsus V')],
  // The funk vamp on ii (E Dorian), and two neighbours.
  groove: [P('ii ii V V ii ii V V'), P('ii ii ii ii IV IV V V'), P('vi vi ii ii vi vi V V')],
  // The lift: the royal road IV–V–iii–vi and a turnaround version.
  lift: [P('IV IV V V iii iii vi vi'), P('IV IV V V iii vi ii V')],
  // The song (its tune is `THEME` of the score): a statement, and the one that gets home.
  hook: [P('I I vi vi IV IV V V'), P('I iii vi IV ii V I I')],
  // The floor drops out, and comes back up.
  break: [P('IV IV vi vi IV IV vi vi'), P('ii ii ii ii Vsus Vsus V V')],
  // Heroic cadences that land on the tonic.
  heroic: [P('IV IV V V I I I I'), P('vi vi IV IV Vsus V I I')],
  // The challenge's driving minor loop (vi–IV–I–V) and variants.
  drive: [P('vi vi IV IV I I V V'), P('vi vi vi vi IV IV V V'), P('ii ii IV IV vi vi V V')],
  // After the last ring: a suspension that resolves and rings out on the tonic.
  resolve: [P('Vsus V I I I I I I')],
  // Calm results screen.
  results: [P('I I IV IV I I IV IV'), P('I I iii iii IV IV I I')],
};

// ---------------------------------------------------------------------------------------------
// Chimes

/**
 * The perfect-release chime's pitch (DESIGN §3.4, §13.1): the first perfect in a row starts on the
 * lowest chord tone of the ladder; each further one takes the next available note above the
 * previous chime, so a streak climbs one step of the current chord's scale at a time, even when
 * the chord changes under it. At the top of the ladder it stays there.
 *
 * @param streak perfect releases in a row, this one included (1 for the first)
 * @param last the previous chime's MIDI note, or −1
 */
export function nextChimeMidi(chord: Chord, streak: number, last: number): number {
  const ladder = chord.ladder;
  if (streak <= 1 || last < 0) return ladder[0];
  for (let i = 0; i < ladder.length; i++) if (ladder[i] > last) return ladder[i];
  return ladder[ladder.length - 1];
}

/**
 * A softer note under a chime so it sounds as a chord: the highest core chord tone at least a
 * minor third below `midi`.
 */
export function chimeHarmony(chord: Chord, midi: number): number {
  for (let m = midi - 3; m > midi - 12; m--) if (chord.core.includes(pc(m))) return m;
  return midi - 12;
}

// ---------------------------------------------------------------------------------------------
// Voicing

/**
 * Every way to voice `chord` as `count` notes in [low, high], each ascending. With more tones than
 * voices the root is left out (the bass has it). Adjacent voices a semitone apart are left out too:
 * they muddy a pad. Computed once per chord and range; `pickVoicing` chooses among them.
 */
export function voicingCandidates(chord: Chord, count: number, low: number, high: number): number[][] {
  const pcs = chord.tones.length > count ? chord.tones.slice(1, 1 + count) : chord.tones.slice(0, count);
  const cands = pcs.map((p) => {
    const list: number[] = [];
    for (let m = low; m <= high; m++) if (pc(m) === p) list.push(m);
    return list;
  });
  const out: number[][] = [];
  const pick: number[] = new Array(pcs.length).fill(0);
  const walk = (i: number): void => {
    if (i === pcs.length) {
      const notes = pick.slice().sort((a, b) => a - b);
      for (let k = 1; k < notes.length; k++) if (notes[k] - notes[k - 1] < 2) return;
      out.push(notes);
      return;
    }
    for (const m of cands[i]) {
      pick[i] = m;
      walk(i + 1);
    }
  };
  walk(0);
  if (out.length === 0) out.push(cands.map((c) => c[0]).sort((a, b) => a - b));
  return out;
}

/**
 * Choose the candidate that moves least from `prev` (ascending, same length), or with no previous
 * voicing the one closest to `centre`; spans over 14 semitones are penalised. Writes into `out`
 * and allocates nothing.
 */
export function pickVoicing(cands: readonly (readonly number[])[], prev: readonly number[] | null, centre: number, out: number[]): number[] {
  let best = 0;
  let bestScore = Infinity;
  for (let c = 0; c < cands.length; c++) {
    const notes = cands[c];
    let score = 0;
    if (prev && prev.length === notes.length) for (let k = 0; k < notes.length; k++) score += Math.abs(notes[k] - prev[k]);
    else for (let k = 0; k < notes.length; k++) score += Math.abs(notes[k] - centre) * 0.5;
    const span = notes[notes.length - 1] - notes[0];
    if (span > 14) score += (span - 14) * 2;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  const chosen = cands[best];
  out.length = chosen.length;
  for (let k = 0; k < chosen.length; k++) out[k] = chosen[k];
  return out;
}

/**
 * Voice `chord` as `count` notes in [low, high], moving as little as possible from `prev` (the
 * previous voicing, ascending). Writes ascending notes into `out`.
 */
export function voiceChord(
  chord: Chord,
  count: number,
  low: number,
  high: number,
  prev: readonly number[] | null,
  out: number[],
): number[] {
  return pickVoicing(voicingCandidates(chord, count, low, high), prev, (low + high) / 2, out);
}

/** The chord's root in [low, low + 11]. */
export function rootIn(chord: Chord, low: number): number {
  let m = low;
  while (pc(m) !== chord.root) m++;
  return m;
}

/** Ascending notes in [low, high] whose pitch class is a chord tone (ninth included). */
export function chordNotesIn(chord: Chord, low: number, high: number, out: number[] = []): number[] {
  out.length = 0;
  for (let m = low; m <= high; m++) if (chord.tones.includes(pc(m))) out.push(m);
  return out;
}

/** Is `midi` a chord tone (ninth included)? */
export function isChordTone(chord: Chord, midi: number): boolean {
  return chord.tones.includes(pc(midi));
}

/** Is `midi` an avoid note over `chord` (in key but not available)? */
export function isAvoid(chord: Chord, midi: number): boolean {
  return inKey(midi) && !chord.available.includes(pc(midi));
}
