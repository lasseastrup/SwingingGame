/** What a piece of the score is made of. The pieces themselves are in `pieces/`. */
import { CHORDS, type Chord } from '../theory';
import { SPRITES } from '../sprites';
import { parseHits, parseNotes, type Note } from './notation';

/** The band's instruments: the sounds of the `band-` packs (tools/audio/foley/sounds/band.mjs). */
export type BandSound =
  | 'upright' | 'rhodes' | 'vibes' | 'nylon' | 'brushTap' | 'brushSwirl' | 'ride' | 'softKick' | 'stick' | 'shaker' | 'snap' | 'claps'
  | 'strings' | 'flautando' | 'harp' | 'rise'
  /** A cymbal backwards: 0.74 s, and it stops dead. */
  | 'suck'
  | 'pizz' | 'clarinet' | 'bassoon' | 'whistle' | 'block' | 'triangle' | 'squeak'
  | 'toyPiano' | 'celesta' | 'glass' | 'glock'
  | 'brass' | 'lowBrass' | 'timpani' | 'typeKey' | 'typeBell' | 'stamp'
  | 'kick' | 'snare' | 'hiHat' | 'openHat' | 'tomHigh' | 'tomLow' | 'crash' | 'bongo' | 'tambourine' | 'slap' | 'clav' | 'wah'
  | 'aah' | 'car' | 'with' | 'arms'
  /** The Announcer's titles, cut to the beat at 110: C4 is "Car. With. Pizza?", and so on up. */
  | 'gary' | 'hey' | 'gear';

/** One player: what they play, where they sit, how loud. */
export interface Player {
  i: BandSound;
  /** Loudness of one note at full strength: its loudest 100 ms, in LUFS. */
  lufs: number;
  /** −1 … 1. */
  pan?: number;
  /** Into the hall, and into the echo (gains). */
  hall?: number;
  echo?: number;
  /** Joins in from this intensity on (0–1); `until`: and leaves after that one. */
  from?: number;
  until?: number;
  /** Early or late by up to this (ms). */
  loose?: number;
  /** Between the notes of a chord, lowest first (ms). */
  strum?: number;
  /** How far it steps back for every kick drum (dB). */
  pump?: number;
  /** Highs off above this (Hz). */
  tone?: number;
  /** Heard out of a small loudspeaker. */
  radio?: boolean;
  /** Out of tune by this much, all the way through (cents). */
  cents?: number;
  /** Seconds a note takes to go once let go (default by instrument). */
  release?: number;
}

export interface Section {
  bars: number;
  /** A chord a bar, or two with a `/`: degrees of D major (theory.ts). For whatever has to be in tune with the music. */
  chords: string;
  parts: Readonly<Record<string, string>>;
}

export interface Piece {
  bpm: number;
  /** Where the second of two eighths (or sixteenths) falls: 0.5 straight, 0.667 a triplet. */
  swing?: number;
  swingOn?: 8 | 16;
  /** Breathing: late by up to so many seconds in the middle of every so many bars. */
  rubato?: readonly [seconds: number, bars: number];
  /** Level of the whole band (dB). */
  gain?: number;
  players: Readonly<Record<string, Player>>;
  /** In playing order. */
  sections: readonly Section[];
  /** Which section follows the last. −1: none. */
  loop: number;
  /**
   * What happens to it when an arm pops: everything sags, `spill` is what falling over sounds like, and
   * `after` seconds later the show goes on with `then`.
   */
  pop?: Readonly<{ spill: string; then: string; after: number }>;
  /** Some of the notes are meant to be wrong. */
  askew?: boolean;
}

export interface Track {
  name: string;
  player: Player;
  notes: readonly Note[];
}

/** A piece written out from beginning to end. */
export interface Compiled {
  piece: Piece;
  /** Length, and where it goes on after that (sixteenths; −1: nowhere). */
  steps: number;
  loopStep: number;
  tracks: readonly Track[];
  /** Two a bar. */
  chords: readonly Chord[];
  /** Where each section starts. */
  starts: readonly number[];
  packs: readonly string[];
}

export function compile(piece: Piece, what = 'piece'): Compiled {
  const names = Object.keys(piece.players);
  const notes = new Map<string, Note[]>(names.map((n) => [n, []]));
  const chords: Chord[] = [];
  const starts: number[] = [];
  let step = 0;
  piece.sections.forEach((s, k) => {
    starts.push(step);
    for (const [name, text] of Object.entries(s.parts)) {
      const own = notes.get(name);
      if (!own) throw new Error(`${what}, section ${k}: nobody is called ${name}`);
      const parse = isDrum(piece.players[name].i) ? parseHits : parseNotes;
      for (const n of parse(text, s.bars, `${what}, section ${k}, ${name}`)) own.push({ ...n, at: n.at + step, to: n.to && n.to.map(([at, midi]) => [at + step, midi] as const) });
    }
    const bars = s.chords.trim().split(/\s+/);
    if (s.bars % bars.length) throw new Error(`${what}, section ${k}: ${bars.length} chords do not go into ${s.bars}`);
    for (let b = 0; b < s.bars; b++) {
      const [a, z = a] = bars[b % bars.length].split('/');
      for (const c of [a, z]) {
        const chord = CHORDS[c as keyof typeof CHORDS];
        if (!chord) throw new Error(`${what}, section ${k}: ${c}`);
        chords.push(chord);
      }
    }
    step += s.bars * 16;
  });
  const tracks = names.map((name) => ({ name, player: piece.players[name], notes: notes.get(name)!.sort((a, b) => a.at - b.at) }));
  return {
    piece,
    steps: step,
    loopStep: piece.loop < 0 ? -1 : starts[piece.loop],
    tracks,
    chords,
    starts,
    packs: [...new Set(names.map((n) => SPRITES.sounds[piece.players[n].i]?.[0] ?? '?'))],
  };
}

export const isDrum = (i: BandSound): boolean => !SPRITES.sounds[i]?.[3];

/** Seconds from the start of the piece to a step of it: tempo, swing and breath. Steps may be fractions. */
export function secondsAt(p: Piece, step: number): number {
  const sixteenth = 15 / p.bpm;
  const ratio = p.swing ?? 0.5;
  let s = step;
  if (ratio !== 0.5) {
    const pair = p.swingOn === 8 ? 4 : 2;
    const whole = Math.floor(step / pair) * pair;
    const u = (step - whole) / pair;
    s = whole + pair * (u < 0.5 ? u * 2 * ratio : ratio + (u - 0.5) * 2 * (1 - ratio));
  }
  let t = s * sixteenth;
  if (p.rubato) t += p.rubato[0] * (0.5 - 0.5 * Math.cos((2 * Math.PI * step) / (p.rubato[1] * 16)));
  return t;
}
