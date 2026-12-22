/** Where the title's two lines go, for any words on any screen. Pure, so it can be tested on every screen at once. */
import { bleed, layoutWord, TITLE_SHAPE, type LetterShape, type WordLayout } from '../lettering/word';

export interface Line {
  text: string;
  layout: WordLayout;
  /** CSS pixels for 100 letter units: the line's font size, so its letters are laid out in em. */
  size: number;
  /** The first letter's centreline and the capital's top centreline, in px from the lockup's top left. */
  x: number;
  y: number;
}

export interface TitleLockup {
  shape: LetterShape;
  lead: Line | null;
  word: Line | null;
  /** The whole lockup's box (px), outlines included. */
  width: number;
  height: number;
}

/** Tilt of the whole lockup (degrees): it leans, as if unsure. */
export const LEAN = -5;

/** Fit the lines into `w` × `h` px of free screen. */
export function titleLockup(lead: string, word: string, w: number, h: number): TitleLockup {
  const shape = TITLE_SHAPE;
  const { side, bottom } = bleed(shape);
  const tall = (100 + side + bottom) / 100;
  const line = (text: string) => ({ text, layout: layoutWord(text, shape) });
  const a = lead ? line(lead) : null;
  const b = word ? line(word) : null;
  const wide = (l: { layout: WordLayout }) => (l.layout.width + 2 * side) / 100;

  // Leaning takes a little of both.
  const room = { w: w * 0.86, h: h * 0.7 };
  /** Beyond this the letters stop being type and become furniture. */
  const MOST = Math.max(230, h * 0.33);
  if (!a || !b) {
    const l = (b ?? a)!;
    const size = Math.min(room.w / wide(l), (room.h * 0.78) / tall, MOST);
    return { shape, lead: a ? { ...a, size, x: (side * size) / 100, y: (side * size) / 100 } : null, word: b ? { ...b, size, x: (side * size) / 100, y: (side * size) / 100 } : null, width: wide(l) * size, height: tall * size };
  }
  // The lead is about half the word's size, bigger over a long word so both stay readable.
  const TUCK = 0.2;
  const wordRow = tall;
  let ratio = Math.min(0.72, Math.max(0.46, (wide(b) * 0.62) / wide(a)));
  const total = (r: number) => wordRow + (tall - TUCK) * r;
  let size = Math.min(room.w / wide(b), room.h / total(ratio), MOST);
  // A very short word leaves the lead wider than it: shrink the lead rather than the joke.
  if (wide(a) * ratio > wide(b) * 1.12) {
    ratio = Math.max(0.4, (wide(b) * 1.12) / wide(a));
    size = Math.min(room.w / wide(b), room.h / total(ratio), MOST);
  }
  const small = size * ratio;
  const top = (tall - TUCK) * small;
  const width = Math.max(wide(b) * size, wide(a) * small);
  return {
    shape,
    lead: { ...a, size: small, x: (side * small) / 100 + size * 0.05, y: (side * small) / 100 },
    word: { ...b, size, x: (side * size) / 100, y: top + (side * size) / 100 },
    width,
    height: top + tall * size,
  };
}
