/**
 * How everything in the interface is drawn: flat colour inside one ink outline, like a sticker. A
 * drawing is a list of *parts*, painted back to front; the shapes of one part share their outline (a
 * glove's fingers and palm are one silhouette), and a mark has none (a pupil, a stitch).
 *
 * From the same list come the finished picture, its white die-cut border, and its flat silhouette for
 * the empty places in the album. Strings only, no DOM.
 */
export const INK = '#0b1030';

export interface Shape {
  /** SVG path data. */
  d: string;
  fill: string;
  /** Pen width: more than 0 draws the path as a round line this thick instead of filling it. */
  pen: number;
}

export interface Part {
  shapes: Shape[];
  /** Outline width as a multiple of the drawing's own; 0 for marks. */
  ink: number;
  /** Path data these marks keep inside of: a pattern on a surface. */
  within?: string;
}

/** A filled shape. */
export const area = (d: string, fill: string): Shape => ({ d, fill, pen: 0 });
/** A line drawn with a fat round pen: fingers, limbs, hoses. */
export const tube = (d: string, pen: number, fill: string): Shape => ({ d, fill, pen });
/** Shapes under one outline. */
export const part = (...shapes: Shape[]): Part => ({ shapes, ink: 1 });
/** The same with a finer outline, for small things. */
export const fine = (...shapes: Shape[]): Part => ({ shapes, ink: 0.62 });
/** Details without an outline. */
export const marks = (...shapes: Shape[]): Part => ({ shapes, ink: 0 });

/** A pattern on the surface `d`. */
export const inside = (d: string, ...shapes: Shape[]): Part => ({ shapes, ink: 0, within: d });

const n = (v: number) => (Math.round(v * 100) / 100).toString();

export const disc = (x: number, y: number, r: number): string => oval(x, y, r, r);
export const oval = (x: number, y: number, rx: number, ry: number): string =>
  `M${n(x - rx)} ${n(y)}A${n(rx)} ${n(ry)} 0 1 1 ${n(x + rx)} ${n(y)}A${n(rx)} ${n(ry)} 0 1 1 ${n(x - rx)} ${n(y)}Z`;
export const box = (x: number, y: number, w: number, h: number, r = 0): string => {
  r = Math.min(r, w / 2, h / 2);
  if (r <= 0) return `M${n(x)} ${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`;
  const a = (dx: number, dy: number) => `a${n(r)} ${n(r)} 0 0 1 ${n(dx)} ${n(dy)}`;
  return `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}${a(r, r)}v${n(h - 2 * r)}${a(-r, r)}h${n(2 * r - w)}${a(-r, -r)}v${n(2 * r - h)}${a(r, -r)}Z`;
};
export const poly = (...p: number[]): string => {
  let d = '';
  for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? 'L' : 'M'}${n(p[i])} ${n(p[i + 1])}`;
  return `${d}Z`;
};
/** A star with `points` tips; `turn` in degrees, 0 with a tip up. */
export const star = (x: number, y: number, R: number, r: number, points = 5, turn = 0): string => {
  const p: number[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = ((turn - 90 + (i * 180) / points) * Math.PI) / 180;
    const q = i % 2 ? r : R;
    p.push(x + q * Math.cos(a), y + q * Math.sin(a));
  }
  return poly(...p);
};

export interface DrawOptions {
  /** Outline width (default 5 in a 100-unit drawing). */
  ink?: number;
  /** White die-cut border around everything; 0 for none. */
  rim?: number;
  rimColour?: string;
  /** Draw only the silhouette, in this colour. */
  flat?: string;
}

const stroke = (s: Shape, colour: string, extra: number): string =>
  s.pen + extra > 0
    ? `<path d="${s.d}" fill="${s.pen > 0 ? 'none' : colour}" stroke="${colour}" stroke-width="${n(s.pen + extra)}"/>`
    : `<path d="${s.d}" fill="${colour}"/>`;

/** Clip paths need names, and the same picture may be on the page twice. */
let clips = 0;

/** The drawing as SVG markup (a `<g>`), ready for an `<svg>` of the caller's choosing. */
export function draw(parts: readonly Part[], o: DrawOptions = {}): string {
  const ink = o.ink ?? 5;
  const rim = o.rim ?? 0;
  let out = '<g stroke-linecap="round" stroke-linejoin="round">';
  if (rim > 0) {
    const colour = o.rimColour ?? '#ffffff';
    for (const p of parts) if (p.ink > 0) for (const s of p.shapes) out += stroke(s, colour, 2 * (ink * p.ink + rim));
  }
  if (o.flat) {
    for (const p of parts) if (p.ink > 0) for (const s of p.shapes) out += stroke(s, o.flat, 2 * ink * p.ink);
    return `${out}</g>`;
  }
  for (const p of parts) {
    if (p.ink > 0) for (const s of p.shapes) out += stroke(s, INK, 2 * ink * p.ink);
    if (p.within) out += `<clipPath id="ink${++clips}"><path d="${p.within}"/></clipPath><g clip-path="url(#ink${clips})">`;
    for (const s of p.shapes) out += stroke(s, s.fill, 0);
    if (p.within) out += '</g>';
  }
  return `${out}</g>`;
}

export interface Affine {
  x?: number;
  y?: number;
  /** Degrees. */
  turn?: number;
  scale?: number;
  flip?: boolean;
}

/** Markup moved, turned (about its own `cx`, `cy`), scaled or mirrored. */
export function placed(markup: string, a: Affine, cx = 50, cy = 50): string {
  const s = a.scale ?? 1;
  const t = [`translate(${n((a.x ?? 0) + cx)} ${n((a.y ?? 0) + cy)})`];
  if (a.turn) t.push(`rotate(${n(a.turn)})`);
  if (s !== 1 || a.flip) t.push(`scale(${n(a.flip ? -s : s)} ${n(s)})`);
  t.push(`translate(${n(-cx)} ${n(-cy)})`);
  return `<g transform="${t.join('')}">${markup}</g>`;
}

export const svg = (markup: string, viewBox = '0 0 100 100', attrs = 'aria-hidden="true"'): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" ${attrs}>${markup}</svg>`;
