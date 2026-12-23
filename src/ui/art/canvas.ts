/**
 * The interface's drawings and lettering on a canvas: the same parts as `ink.ts` and the same letters as
 * `lettering/word.ts`, for the pictures that are not on the page (the city map, the frames round a
 * photograph). Everything is drawn at once, without waiting for an image to load.
 */
import { layoutWord, strokesOf, STICKER_SHAPE, PAINTS, bleed, type LetterPaint, type LetterShape } from '../lettering/word';
import { INK, type DrawOptions, type Part, type Shape } from './ink';

export type Ctx = CanvasRenderingContext2D;

const paths = new Map<string, Path2D>();
/** A path from its data, once. */
export function pathOf(d: string): Path2D {
  let p = paths.get(d);
  if (!p) {
    // A drawing or two is all that is ever wanted at a time.
    if (paths.size > 600) paths.clear();
    paths.set(d, (p = new Path2D(d)));
  }
  return p;
}

/** The transforms `ink.ts` writes: translate, rotate (degrees) and scale, in a row. */
function apply(ctx: Ctx, at: string): void {
  for (const m of at.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)) {
    const [a, b] = m[2].split(/[\s,]+/).map(Number);
    if (m[1] === 'translate') ctx.translate(a, b ?? 0);
    else if (m[1] === 'rotate') ctx.rotate((a * Math.PI) / 180);
    else ctx.scale(a, b ?? a);
  }
}

function put(ctx: Ctx, s: Shape, colour: string, extra: number): void {
  const p = pathOf(s.d);
  if (s.pen + extra > 0) {
    ctx.lineWidth = s.pen + extra;
    ctx.strokeStyle = colour;
    ctx.stroke(p);
  }
  if (s.pen === 0) {
    ctx.fillStyle = colour;
    ctx.fill(p);
  }
}

/** A drawing in its own 100 units, as `ink.ts` would have it. */
export function paint(ctx: Ctx, parts: readonly Part[], o: DrawOptions = {}): void {
  const ink = o.ink ?? 5;
  const rim = o.rim ?? 0;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  const shell = (colour: string, extra: number) => {
    for (const p of parts) {
      if (p.ink <= 0) continue;
      ctx.save();
      if (p.at) apply(ctx, p.at);
      for (const s of p.shapes) put(ctx, s, colour, (2 * (ink * p.ink + extra)) / (p.zoom ?? 1));
      ctx.restore();
    }
  };
  if (rim > 0) shell(o.rimColour ?? '#ffffff', rim);
  if (o.flat) shell(o.flat, 0);
  else {
    for (const p of parts) {
      ctx.save();
      if (p.at) apply(ctx, p.at);
      if (p.ink > 0) for (const s of p.shapes) put(ctx, s, INK, (2 * ink * p.ink) / Math.sqrt(p.zoom ?? 1));
      if (p.within) ctx.clip(pathOf(p.within));
      for (const s of p.shapes) put(ctx, s, s.fill, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}

export interface Placing extends DrawOptions {
  /** Degrees. */
  turn?: number;
  flip?: boolean;
}

/** A drawing `size` wide with its middle at (x, y). */
export function paintAt(ctx: Ctx, parts: readonly Part[], x: number, y: number, size: number, o: Placing = {}): void {
  ctx.save();
  ctx.translate(x, y);
  if (o.turn) ctx.rotate((o.turn * Math.PI) / 180);
  ctx.scale(((o.flip ? -1 : 1) * size) / 100, size / 100);
  ctx.translate(-50, -50);
  paint(ctx, parts, o);
  ctx.restore();
}

export interface WordPlacing {
  paint?: LetterPaint;
  shape?: LetterShape;
  /** Degrees every other letter leans. */
  jitter?: number;
  /** Degrees for the whole word. */
  turn?: number;
  align?: 'left' | 'center' | 'right';
  /** The word is made smaller to be no wider than this. */
  maxWidth?: number;
}

/** How wide a word is, capitals `height` high, with everything round the letters. */
export function wordWidth(text: string, height: number, shape: LetterShape = STICKER_SHAPE): number {
  return ((layoutWord(text, shape).width + 2 * bleed(shape).side) * height) / 100;
}

/** A word in the big lettering, its capitals `height` high, their middle at `y`. Returns the height it got. */
export function paintWord(ctx: Ctx, text: string, x: number, y: number, height: number, o: WordPlacing = {}): number {
  const shape = o.shape ?? STICKER_SHAPE;
  const colours = o.paint ?? PAINTS.coral;
  const { letters, width } = layoutWord(text, shape);
  const full = width + 2 * bleed(shape).side;
  const k = Math.min(height / 100, o.maxWidth ? o.maxWidth / full : Infinity);
  const align = o.align ?? 'center';
  ctx.save();
  ctx.translate(x, y);
  if (o.turn) ctx.rotate((o.turn * Math.PI) / 180);
  ctx.scale(k, k);
  ctx.translate(align === 'center' ? -width / 2 : align === 'left' ? bleed(shape).side : -width - bleed(shape).side, -50);
  ctx.lineCap = ctx.lineJoin = 'round';
  // Every stroke of every letter below the next stroke: a neighbour's outline never cuts into a face.
  for (const s of strokesOf(shape, colours)) {
    let colour: string | CanvasGradient = s.colour;
    if (s.colour === 'face') {
      colour = ctx.createLinearGradient(0, -12, 0, 112);
      colour.addColorStop(0.1, colours.hi);
      colour.addColorStop(0.95, colours.lo);
    }
    ctx.strokeStyle = colour;
    ctx.globalAlpha = s.alpha;
    ctx.lineWidth = s.width;
    letters.forEach((l, i) => {
      ctx.save();
      ctx.translate(l.x + s.x, (o.jitter ? 2.2 * Math.sin(i * 1.9 + 0.6) : 0) + s.y);
      if (o.jitter) {
        ctx.translate(l.glyph.w / 2, 50);
        ctx.rotate((o.jitter * (i % 2 ? 1 : -1) * (0.6 + 0.4 * Math.sin(i * 2.4)) * Math.PI) / 180);
        ctx.translate(-l.glyph.w / 2, -50);
      }
      ctx.stroke(pathOf(l.glyph.d));
      ctx.restore();
    });
  }
  ctx.restore();
  return k * 100;
}

/** The interface's typeface at a size, for `ctx.font`. */
export const face = (px: number, weight: 700 | 900 = 900): string => `${weight} ${px.toFixed(2)}px Handover, "Arial Rounded MT Bold", system-ui, sans-serif`;
