/**
 * How the score is written down.
 *
 * Pitched parts: notes and rests in sixteenths, bars between `|`. A length stays until the next one.
 *
 *     D5:2 B4 F#5:6 .:6 | A4:2 B4 D5:12      car with arms? — a, b, D
 *     [D3 F#3 A3]:8                           a chord
 *     D5:4~ E5                                slurred: one breath, one bow
 *     D5!  D5?  D5??  D5'                     loud, soft, softer, short
 *     %                                       the bar before, again
 *
 * Drums: a character a sixteenth. `X` loud, `x`, `o` soft, `-` barely, `r` two thirty-seconds, `.` nothing.
 *
 * A part shorter than its section goes round until the section is full. Whatever does not add up to
 * whole bars is a mistake, and says so.
 */

export interface Note {
  /** When, and for how long, in sixteenths. */
  at: number;
  long: number;
  /** MIDI number; 0 for a drum. */
  midi: number;
  /** 0–1. */
  vel: number;
  /** Which note of its chord, from the bottom (for a strum). */
  nth: number;
  /** Slurred on from here: [when, to what], in order. */
  to: readonly (readonly [at: number, midi: number])[] | null;
}

const STEPS = 16;
const LETTERS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`not a note: ${name}`);
  return 12 * (Number(m[3]) + 1) + LETTERS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

const VEL = { '!': 1, '': 0.8, '?': 0.55, '??': 0.35 } as const;
const HIT: Readonly<Record<string, number>> = { X: 1, x: 0.76, o: 0.45, '-': 0.25, r: 0.6 };

const barsOf = (text: string): string[] =>
  text
    .split('|')
    .map((b) => b.trim())
    .filter((b) => b !== '');

/** Write out the repeats, and go round until there are `bars`. */
function unroll(text: string, bars: number, what: string): string[] {
  const own: string[] = [];
  for (const b of barsOf(text)) {
    if (b === '%' && !own.length) throw new Error(`${what}: nothing to repeat`);
    own.push(b === '%' ? own[own.length - 1] : b);
  }
  if (!own.length || bars % own.length) throw new Error(`${what}: ${own.length} bars do not go into ${bars}`);
  return Array.from({ length: bars }, (_, i) => own[i % own.length]);
}

export function parseNotes(text: string, bars: number, what = 'part'): Note[] {
  const out: Note[] = [];
  let slur: { note: Note; to: [number, number][]; end: number } | null = null;
  let long = 4;
  unroll(text, bars, what).forEach((bar, b) => {
    let at = 0;
    // A chord may have spaces in it.
    for (const token of bar.match(/\[[^\]]*\]\S*|\S+/g) ?? []) {
      const m = /^(\[[^\]]*\]|[A-G][#b]?-?\d|\.)([!?']*)(?::([\d./]+))?([!?']*)(~?)$/.exec(token);
      if (!m) throw new Error(`${what}, bar ${b + 1}: “${token}”`);
      if (m[3]) {
        const [n, d] = m[3].split('/').map(Number);
        long = n / (d ?? 1);
      }
      const start = b * STEPS + at;
      at += long;
      if (m[1] === '.') {
        slur = null;
        continue;
      }
      const marks = m[2] + m[4];
      const vel = VEL[marks.replace(/'/g, '') as keyof typeof VEL];
      if (vel === undefined) throw new Error(`${what}, bar ${b + 1}: “${token}”`);
      const sounding = marks.includes("'") ? Math.min(long * 0.45, 2) : long;
      const names = m[1][0] === '[' ? m[1].slice(1, -1).trim().split(/\s+/) : [m[1]];
      if (slur && names.length === 1 && Math.abs(slur.end - start) < 1e-6) {
        slur.to.push([start, midiOf(names[0])]);
        slur.note.to = slur.to;
        slur.note.long = start + sounding - slur.note.at;
        slur.end = start + long;
        if (!m[5]) slur = null;
        continue;
      }
      slur = null;
      names.forEach((n, nth) => out.push({ at: start, long: sounding, midi: midiOf(n), vel, nth, to: null }));
      if (m[5]) slur = { note: out[out.length - 1], to: [], end: start + long };
    }
    if (Math.abs(at - STEPS) > 1e-6) throw new Error(`${what}, bar ${b + 1} has ${at} sixteenths: ${bar}`);
  });
  return out;
}

export function parseHits(text: string, bars: number, what = 'drums'): Note[] {
  const out: Note[] = [];
  const hit = (at: number, vel: number): void => void out.push({ at, long: 1, midi: 0, vel, nth: 0, to: null });
  unroll(text, bars, what).forEach((bar, b) => {
    const s = bar.replace(/\s/g, '');
    if (s.length !== STEPS) throw new Error(`${what}, bar ${b + 1} has ${s.length} sixteenths: ${bar}`);
    [...s].forEach((c, i) => {
      if (c === '.') return;
      const v = HIT[c];
      if (v === undefined) throw new Error(`${what}, bar ${b + 1}: “${c}”`);
      hit(b * STEPS + i, v);
      if (c === 'r') hit(b * STEPS + i + 0.5, v * 0.85);
    });
  });
  return out;
}
