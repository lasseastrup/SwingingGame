/**
 * Handwriting: the big letters again, but in one stroke of a felt pen and by somebody in a hurry. The
 * page gets it as SVG; the frames of a photograph write the same hand on a canvas (`photo/frames.ts`).
 */
import { layoutWord } from './word';

/** A steady number in 0 … 1 for each `i`. */
export const noise = (i: number, salt = 0): number => {
  const v = Math.sin(i * 12.9898 + salt * 78.233 + 1) * 43758.5453;
  return v - Math.floor(v);
};

/** How far the hand leans: x per y. */
export const LEAN = 0.16;

export interface Stroke {
  d: string;
  /** The letter's middle, in letter units (capitals are 100 high), its turn (rad) and its size. */
  x: number;
  y: number;
  turn: number;
  scale: number;
  /** Width of its centreline. */
  w: number;
}

/** Every letter of a line in its place. `hand` 0 is print, 1 is somebody in a hurry. */
export function written(text: string, pen: number, hand = 1): { strokes: Stroke[]; width: number } {
  const { letters, width } = layoutWord(text.toUpperCase(), { pen, gap: 20, outline: 0, rim: 0, depth: 0 });
  return {
    width,
    strokes: letters.map((l, i) => ({
      d: l.glyph.d,
      x: l.x + l.glyph.w / 2,
      y: 50 + (noise(i, 2) - 0.5) * 11 * hand,
      turn: (noise(i, 5) - 0.5) * 0.13 * hand,
      scale: 1 + (noise(i, 9) - 0.5) * 0.12 * hand,
      w: l.glyph.w,
    })),
  };
}

export interface HandArt {
  svg: string;
  /** Width over height of the picture. */
  aspect: number;
}

/** A line of handwriting in the colour of the text round it. */
export function handwriting(text: string, o: { pen?: number; hand?: number } = {}): HandArt {
  const pen = o.pen ?? 12;
  const { strokes, width } = written(text, pen, o.hand ?? 1);
  const pad = pen / 2 + 8;
  const w = width + 2 * pad + LEAN * 100;
  const h = 100 + 2 * pad;
  const n = (v: number) => v.toFixed(1);
  const body = strokes.map((s) => `<path transform="translate(${n(s.x)} ${n(s.y)}) rotate(${n((s.turn * 180) / Math.PI)}) scale(${s.scale.toFixed(3)}) translate(${n(-s.w / 2)} -50)" d="${s.d}"/>`).join('');
  return {
    svg: `<svg viewBox="0 0 ${n(w)} ${n(h)}" aria-hidden="true"><g transform="matrix(1 0 ${-LEAN} 1 ${n(pad + LEAN * 100)} ${n(pad)})" fill="none" stroke="currentColor" stroke-width="${pen}" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`,
    aspect: w / h,
  };
}
