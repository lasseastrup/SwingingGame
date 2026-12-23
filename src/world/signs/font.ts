/**
 * The city's own alphabet: capitals, figures and some points as single strokes with round ends. Sign writers
 * paint with it (paint.ts), neon tubes are bent along it, and the letters that stand on roofs are built from it
 * (letters.ts), so a sign looks the same on every device whatever typefaces it has.
 *
 * A glyph is its width and its strokes, 10 units high from the baseline up: `M` starts a stroke, `L` a straight
 * line, `Q` a curve (a control point and an end).
 */
export type Stroke = [number, number][];

const GLYPHS: Record<string, [width: number, path: string]> = {
  A: [8, 'M0 0 L4 10 L8 0 M1.5 3.6 L6.5 3.6'],
  B: [7.4, 'M0 0 L0 10 L3.6 10 Q7 10 7 7.6 Q7 5.3 3.6 5.3 L0 5.3 M3.6 5.3 Q7.4 5.3 7.4 2.6 Q7.4 0 3.6 0 L0 0'],
  C: [7.8, 'M7.8 8 Q6.7 10 4.4 10 Q0 10 0 5 Q0 0 4.4 0 Q6.7 0 7.8 2'],
  D: [8, 'M0 0 L0 10 L3 10 Q8 10 8 5 Q8 0 3 0 L0 0'],
  E: [6.2, 'M6.2 10 L0 10 L0 0 L6.2 0 M0 5.2 L5.3 5.2'],
  F: [6.2, 'M6.2 10 L0 10 L0 0 M0 5 L5.2 5'],
  G: [8.2, 'M7.9 8 Q6.8 10 4.4 10 Q0 10 0 5 Q0 0 4.4 0 Q8.2 0 8.2 4.5 L5 4.5'],
  H: [7.6, 'M0 0 L0 10 M7.6 0 L7.6 10 M0 5.1 L7.6 5.1'],
  I: [0, 'M0 0 L0 10'],
  J: [5.4, 'M5.4 10 L5.4 3 Q5.4 0 2.7 0 Q0.4 0 0 2.4'],
  K: [7.2, 'M0 0 L0 10 M6.9 10 L0 3.9 M2.4 6 L7.2 0'],
  L: [5.8, 'M0 10 L0 0 L5.8 0'],
  M: [9.6, 'M0 0 L0 10 L4.8 3 L9.6 10 L9.6 0'],
  N: [8, 'M0 0 L0 10 L8 0 L8 10'],
  O: [9, 'M4.5 10 Q9 10 9 5 Q9 0 4.5 0 Q0 0 0 5 Q0 10 4.5 10'],
  P: [7.2, 'M0 0 L0 10 L3.6 10 Q7.2 10 7.2 7.2 Q7.2 4.4 3.6 4.4 L0 4.4'],
  Q: [9, 'M4.5 10 Q9 10 9 5 Q9 0 4.5 0 Q0 0 0 5 Q0 10 4.5 10 M5.6 2.8 L8.8 -0.6'],
  R: [7.4, 'M0 0 L0 10 L3.6 10 Q7.2 10 7.2 7.2 Q7.2 4.4 3.6 4.4 L0 4.4 M3.8 4.4 L7.4 0'],
  S: [7, 'M6.7 8.3 Q5.8 10 3.5 10 Q0.3 10 0.3 7.6 Q0.3 5.5 3.6 5 Q7 4.5 7 2.5 Q7 0 3.5 0 Q1 0 0 1.9'],
  T: [7.6, 'M0 10 L7.6 10 M3.8 10 L3.8 0'],
  U: [7.8, 'M0 10 L0 3.7 Q0 0 3.9 0 Q7.8 0 7.8 3.7 L7.8 10'],
  V: [8, 'M0 10 L4 0 L8 10'],
  W: [11, 'M0 10 L2.8 0 L5.5 8.4 L8.2 0 L11 10'],
  X: [7.4, 'M0 0 L7.4 10 M0 10 L7.4 0'],
  Y: [7.6, 'M0 10 L3.8 4.8 L7.6 10 M3.8 4.8 L3.8 0'],
  Z: [7, 'M0 10 L7 10 L0 0 L7 0'],
  '0': [7.4, 'M3.7 10 Q7.4 10 7.4 5 Q7.4 0 3.7 0 Q0 0 0 5 Q0 10 3.7 10'],
  '1': [2.8, 'M0 7.9 L2.8 10 L2.8 0'],
  '2': [6.6, 'M0.1 7.6 Q0.6 10 3.3 10 Q6.4 10 6.4 7.4 Q6.4 5.6 4 3.6 L0 0 L6.6 0'],
  '3': [6.6, 'M0.2 8.2 Q1 10 3.3 10 Q6.2 10 6.2 7.6 Q6.2 5.3 3 5.3 Q6.6 5.3 6.6 2.6 Q6.6 0 3.3 0 Q0.8 0 0 2'],
  '4': [7.2, 'M5.4 0 L5.4 10 L0 3 L7.2 3'],
  '5': [6.6, 'M6 10 L1 10 L0.6 5.6 Q1.8 6.4 3.4 6.4 Q6.6 6.4 6.6 3.2 Q6.6 0 3.2 0 Q0.8 0 0 1.8'],
  '6': [7, 'M5.8 9.7 Q0 9.4 0 3.6 Q0 0 3.5 0 Q7 0 7 3.1 Q7 6.2 3.6 6.2 Q0.6 6.2 0 3.6'],
  '7': [6.6, 'M0 10 L6.6 10 L2.4 0'],
  '8': [6.8, 'M3.4 10 Q6.3 10 6.3 7.6 Q6.3 5.3 3.4 5.3 Q0.5 5.3 0.5 7.6 Q0.5 10 3.4 10 M3.4 5.3 Q6.8 5.3 6.8 2.6 Q6.8 0 3.4 0 Q0 0 0 2.6 Q0 5.3 3.4 5.3'],
  '9': [7, 'M1.2 0.3 Q7 0.6 7 6.4 Q7 10 3.5 10 Q0 10 0 6.9 Q0 3.8 3.4 3.8 Q6.4 3.8 7 6.4'],
  '.': [0, 'M0 0 L0 0.02'],
  ',': [0.4, 'M0.4 0.1 L0 -1.7'],
  "'": [0, 'M0 10 L0 7.8'],
  '"': [2.2, 'M0 10 L0 7.8 M2.2 10 L2.2 7.8'],
  '!': [0, 'M0 10 L0 3.6 M0 0 L0 0.02'],
  '?': [6, 'M0 7.8 Q0.4 10 3 10 Q6 10 6 7.4 Q6 5.7 4 4.9 Q3 4.5 3 3.3 M3 0 L3 0.02'],
  '&': [8.2, 'M8.2 0 L2 7 Q1 8.2 1.6 9.2 Q2.4 10.2 3.8 9.8 Q5.2 9.2 4.8 7.8 Q4.4 6.8 2.4 5.6 Q0 4.2 0 2.4 Q0 0 3.2 0 Q6.6 0 7.8 4'],
  '-': [3.6, 'M0 5 L3.6 5'],
  '(': [2.4, 'M2.4 11 Q0 8.5 0 5 Q0 1.5 2.4 -1'],
  ')': [2.4, 'M0 11 Q2.4 8.5 2.4 5 Q2.4 1.5 0 -1'],
  ':': [0, 'M0 1.4 L0 1.42 M0 6.4 L0 6.42'],
  '/': [4.6, 'M0 -0.6 L4.6 10.6'],
  '+': [5, 'M0 5 L5 5 M2.5 2.5 L2.5 7.5'],
  '*': [4.4, 'M2.2 10 L2.2 5.6 M0.3 8.9 L4.1 6.7 M4.1 8.9 L0.3 6.7'],
  ' ': [2.6, ''],
};

/** Whether every character of a text can be written in this alphabet. */
export function writable(text: string): boolean {
  return [...text].every((c) => c in GLYPHS);
}

const strokes = new Map<string, Stroke[]>();
/** A glyph's strokes with its curves as short straight lines (`steps` to a curve). */
function strokesOf(c: string, steps: number): Stroke[] {
  const key = c + steps;
  let out = strokes.get(key);
  if (out) return out;
  out = [];
  const path = (GLYPHS[c] ?? GLYPHS['?'])[1];
  for (const [, op, args] of path.matchAll(/([MLQ])([^MLQ]*)/g)) {
    const n = args.trim().split(/\s+/).map(Number);
    if (op === 'M') out.push([[n[0], n[1]]]);
    else {
      const s = out[out.length - 1];
      const [x0, y0] = s[s.length - 1];
      if (op === 'L') s.push([n[0], n[1]]);
      else
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), d = t * t;
          s.push([a * x0 + b * n[0] + d * n[2], a * y0 + b * n[1] + d * n[3]]);
        }
    }
  }
  strokes.set(key, out);
  return out;
}

/** Between two letters, beyond their own strokes' width (units). */
const GAP = 1.5;

export interface Line {
  /** Every stroke of the text, x from 0, y up from the baseline, in units of a tenth of the capitals' height. */
  strokes: Stroke[];
  width: number;
}

/** A line of text, for strokes `weight` units thick. */
export function writeLine(text: string, weight: number, steps = 5): Line {
  const out: Stroke[] = [];
  let x = weight / 2;
  for (const c of text) {
    const g = GLYPHS[c] ?? GLYPHS['?'];
    for (const s of strokesOf(c, steps)) out.push(s.map(([a, b]) => [a + x, b] as [number, number]));
    x += g[0] + weight + GAP;
  }
  return { strokes: out, width: Math.max(0, x - GAP - weight / 2) };
}
