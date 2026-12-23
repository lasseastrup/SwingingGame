/** Small helpers for writing parts down (see `../notation.ts` for the language itself). */
import { midiOf } from '../notation';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The same part, so many semitones higher. */
export const up = (semitones: number, text: string): string =>
  text.replace(/[A-G][#b]?-?\d(?![\d/])/g, (n) => {
    const m = midiOf(n) + semitones;
    return `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
  });

/** From one note down (or up) to another in one breath, semitone by semitone, in `steps` sixteenths. */
export function slide(from: string, to: string, steps: number): string {
  const [a, b] = [midiOf(from), midiOf(to)];
  const n = Math.abs(b - a) + 1;
  const long = Number((steps / n).toFixed(4));
  return Array.from({ length: n }, (_, i) => {
    const m = a + Math.sign(b - a) * i;
    const last = i === n - 1;
    return `${NAMES[m % 12]}${Math.floor(m / 12) - 1}:${last ? Number((steps - long * (n - 1)).toFixed(4)) : long}${last ? '' : '~'}`;
  }).join(' ');
}

/** Bars one after the other. */
export const bars = (...b: readonly string[]): string => b.join(' | ');

/** The same thing `n` times. */
export const again = (n: number, text: string): string => Array.from({ length: n }, () => text).join(' | ');

export const REST = '.:16';

/**
 * A chord (or a note) in a rhythm, a character a sixteenth: `X`, `x`, `o` struck loud, medium, soft;
 * `-` held on; `.` silent. `comp('D4 F#4', 'x--.x-..x---....')`.
 */
export function comp(notes: string, rhythm: string): string {
  const what = notes.includes(' ') ? `[${notes}]` : notes;
  const out: string[] = [];
  const s = rhythm.replace(/\s/g, '');
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    let n = 1;
    while (i + n < s.length && (c === '.' ? s[i + n] === '.' : s[i + n] === '-')) n++;
    out.push(c === '.' ? `.:${n}` : `${what}${c === 'X' ? '!' : c === 'o' ? '?' : ''}:${n}`);
    i += n;
  }
  return out.join(' ');
}

/** Several chords in the same rhythm, a bar each. */
export const comps = (chords: readonly string[], rhythm: string): string => bars(...chords.map((c) => comp(c, rhythm)));
