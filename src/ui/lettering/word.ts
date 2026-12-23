/**
 * Big lettering: any word in the logo's hand, as SVG. A letter is its centreline stroked again and
 * again with the same round pen: a white die-cut rim, an ink outline, the extruded side, the face with
 * its gradient, a shaded lower edge and a line of light. The title cards need every letter on its own
 * (they fall one by one), headings and shouts take the whole word in one picture.
 *
 * Measures are in letter units: a capital is 100 high from the pen's centre to the pen's centre.
 * Plain strings and numbers, no DOM, so it can be tested in Node.
 */
import { GLYPHS, QUESTION, glyphFor, type Glyph } from './glyphs';

export const INK = '#0b1030';

/** How a word is painted. */
export interface LetterPaint {
  /** Face, top to bottom. */
  hi: string;
  lo: string;
  /** The extruded side, and the shade along the face's lower edge. */
  side: string;
  ink?: string;
  /** The die-cut border, when there is one. */
  rim?: string;
}

export interface LetterShape {
  /** Stroke width. */
  pen: number;
  /** White between neighbouring strokes. */
  gap: number;
  /** Ink around the face. */
  outline: number;
  /** Die-cut border around the ink; 0 for none. */
  rim: number;
  /** Depth of the extrusion, straight down. */
  depth: number;
}

/** The logo's proportions. */
export const TITLE_SHAPE: Readonly<LetterShape> = Object.freeze({ pen: 34, gap: 13, outline: 10, rim: 0, depth: 14 });
/** With the sticker's white border: words that stand on a picture. */
export const STICKER_SHAPE: Readonly<LetterShape> = Object.freeze({ pen: 34, gap: 15, outline: 9, rim: 9, depth: 12 });

export const PAINTS = Object.freeze({
  teal: { hi: '#6ffbe9', lo: '#14b8a7', side: '#08716a' },
  orange: { hi: '#ffd05c', lo: '#f58a1f', side: '#a5421a' },
  cream: { hi: '#fffdf6', lo: '#ffe9c4', side: '#c99a62' },
  coral: { hi: '#ff9d86', lo: '#f4523c', side: '#99261a' },
  mustard: { hi: '#ffe57a', lo: '#ffb91f', side: '#a8600c' },
  sky: { hi: '#a8e4ff', lo: '#3f9df2', side: '#1a4f97' },
  pink: { hi: '#ffc2dc', lo: '#ff6fa8', side: '#9d2a63' },
  white: { hi: '#ffffff', lo: '#e8ecfb', side: '#7480ad' },
} satisfies Record<string, LetterPaint>);
export type PaintName = keyof typeof PAINTS;

export interface PlacedLetter {
  ch: string;
  glyph: Glyph;
  /** Left end of the centreline, in letter units from the word's own. */
  x: number;
  /** Which word of the line it belongs to. */
  word: number;
}

export interface WordLayout {
  letters: PlacedLetter[];
  /** From the first centreline to the last. */
  width: number;
}

/** Set a line of text. Unknown characters are dropped: a title never shows a box. */
export function layoutWord(text: string, shape: LetterShape = TITLE_SHAPE): WordLayout {
  const letters: PlacedLetter[] = [];
  let x = 0;
  let word = 0;
  let before: Glyph | null = null;
  for (const ch of text) {
    const glyph = glyphFor(ch);
    if (!glyph) continue;
    if (before) x += shape.pen + shape.gap + (before.r ?? 0) + (glyph.l ?? 0);
    if (ch === ' ') word++;
    else letters.push({ ch, glyph, x, word });
    x += glyph.w;
    before = glyph;
  }
  return { letters, width: Math.max(0, x) };
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();

/** How far the painting reaches beyond the centreline, on every side and below. */
export function bleed(shape: LetterShape): { side: number; bottom: number } {
  const side = shape.pen / 2 + shape.outline + shape.rim + 1;
  return { side, bottom: side + shape.depth };
}

let ids = 0;

/** One stroke of the pen along a letter: where it is moved to, how wide, in what colour. */
export interface PenStroke {
  x: number;
  y: number;
  width: number;
  /** `face` is the gradient from `hi` to `lo`. */
  colour: string | 'face';
  alpha: number;
}

/** The strokes that make a letter, back to front: SVG draws them here, a canvas in `art/canvas.ts`. */
export function strokesOf(shape: LetterShape, paint: LetterPaint): PenStroke[] {
  const { pen, outline, rim, depth } = shape;
  const ink = paint.ink ?? INK;
  const s = (y: number, colour: string, width: number, alpha = 1, x = 0): PenStroke => ({ x, y, width, colour, alpha });
  const out: PenStroke[] = [];
  if (rim > 0) {
    const w = pen + 2 * (outline + rim);
    const c = paint.rim ?? '#ffffff';
    out.push(s(depth, c, w), s(depth / 2, c, w), s(0, c, w));
  }
  const w = pen + 2 * outline;
  out.push(s(depth, ink, w), s(depth / 2, ink, w), s(0, ink, w));
  // The side, in two steps so a deep one has no gaps where strokes end.
  out.push(s(depth, paint.side, pen), s(depth * 0.5, paint.side, pen));
  // A lower edge in shade, the face a hair above it, and the light along its upper left.
  out.push(s(0, paint.lo, pen), s(0, '#000000', pen, 0.13), s(-pen * 0.055, 'face', pen * 0.89), s(-pen * 0.17, '#ffffff', pen * 0.17, 0.42, -pen * 0.07));
  return out;
}

/** The same as SVG paths. `fill` is the gradient's id. */
function layers(d: string, shape: LetterShape, paint: LetterPaint, fill: string): string {
  return strokesOf(shape, paint)
    .map((s) => {
      const at = s.x || s.y ? ` transform="translate(${s.x ? f(s.x) : 0} ${f(s.y)})"` : '';
      return `<path d="${d}"${at} stroke="${s.colour === 'face' ? `url(#${fill})` : s.colour}"${s.alpha < 1 ? ` stroke-opacity="${s.alpha}"` : ''} stroke-width="${f(s.width)}"/>`;
    })
    .join('');
}

function gradient(id: string, paint: LetterPaint): string {
  // In the letter's own units: a box-relative gradient is undefined on an upright stroke, which has no width.
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="-12" x2="0" y2="112"><stop offset="0.1" stop-color="${paint.hi}"/><stop offset="0.95" stop-color="${paint.lo}"/></linearGradient>`;
}

export interface LetterSprite {
  /** An `<svg>` that fills its box. */
  svg: string;
  /** Its box relative to the letter's centreline origin, in letter units. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One letter as its own picture, with room for all its layers. `d` replaces the glyph's strokes (half a question mark). */
export function letterSprite(glyph: Glyph, shape: LetterShape, paint: LetterPaint, d = glyph.d): LetterSprite {
  const { side, bottom } = bleed(shape);
  const id = `lt${ids++}`;
  const x = -side;
  const y = -side - 4;
  const w = glyph.w + 2 * side;
  const h = 104 + side + bottom;
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}" aria-hidden="true"><defs>${gradient(id, paint)}</defs>` +
      `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${layers(d, shape, paint, id)}</g></svg>`,
    x,
    y,
    w,
    h,
  };
}

/** A question mark in two pictures: the hook, and the dot it is going to leave behind. */
export function questionParts(shape: LetterShape, paint: LetterPaint): { hook: LetterSprite; dot: LetterSprite } {
  const g = GLYPHS['?'];
  return { hook: letterSprite(g, shape, paint, QUESTION.hook), dot: letterSprite(g, shape, paint, QUESTION.dot) };
}

export interface WordArt {
  svg: string;
  /** The picture's size in letter units. */
  width: number;
  height: number;
}

export interface WordArtOptions {
  shape?: LetterShape;
  paint?: LetterPaint;
  /** Degrees every other letter leans, for a hand-set look. */
  jitter?: number;
  /** Accessible name; the word itself by default. */
  title?: string;
}

/** A whole word as one picture: headings, shouts, labels. */
export function wordArt(text: string, o: WordArtOptions = {}): WordArt {
  const shape = o.shape ?? TITLE_SHAPE;
  const paint = o.paint ?? PAINTS.teal;
  const { letters, width } = layoutWord(text, shape);
  const { side, bottom } = bleed(shape);
  const extra = o.jitter ? 4 : 0;
  const id = `lt${ids++}`;
  const w = width + 2 * (side + extra);
  const h = 100 + side + bottom + 2 * extra;
  // Every layer of every letter below the next layer: neighbours' outlines never cut into a face.
  const one = (d: string) => layers(d, shape, paint, id).split(/(?=<path)/);
  const stacks = letters.map((l, i) => {
    const lean = o.jitter ? o.jitter * (i % 2 ? 1 : -1) * (0.6 + 0.4 * Math.sin(i * 2.4)) : 0;
    const dy = o.jitter ? 2.2 * Math.sin(i * 1.9 + 0.6) : 0;
    const at = `translate(${f(l.x)} ${f(dy)})${lean ? ` rotate(${f(lean)} ${f(l.glyph.w / 2)} 50)` : ''}`;
    return one(l.glyph.d).map((p) => `<g transform="${at}">${p}</g>`);
  });
  let body = '';
  const depth = stacks[0]?.length ?? 0;
  for (let k = 0; k < depth; k++) for (const s of stacks) body += s[k];
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(-side - extra)} ${f(-side - extra)} ${f(w)} ${f(h)}" role="img" aria-label="${escapeAttr(o.title ?? text)}">` +
      `<defs>${gradient(id, paint)}</defs><g fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`,
    width: w,
    height: h,
  };
}

function escapeAttr(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}
