/**
 * The "POCKET SWING" title, drawn as monoline lettering: each letter is a centreline stroked with a
 * thick round pen, so the logo needs no font, looks the same on every device, and stays crisp at
 * any pixel ratio. The outline and the 3D extrusion are the same paths stroked wider and offset.
 */

/** Pen width in letter units; the centrelines span 0–100 vertically. */
const PEN = 34;
/** Space between neighbouring strokes, in letter units. */
const GAP = 13;

interface Glyph {
  /** Centreline width (the stroke adds PEN/2 on each side). */
  w: number;
  /** Path data in a 0–w × 0–100 box. */
  d: (x: number) => string;
  /** Optical spacing tweaks: negative pulls neighbours in (round letters). */
  left?: number;
  right?: number;
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();

function ellipseArc(cx: number, cy: number, rx: number, ry: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
}

const GLYPHS: Record<string, Glyph> = {
  P: { w: 50, d: (x) => `M${x},100V0H${x + 22}A28 28 0 0 1 ${x + 22},56H${x}` },
  O: {
    w: 74,
    left: -4,
    right: -4,
    d: (x) => `M${x + 37},0A37 50 0 1 1 ${x + 37},100A37 50 0 1 1 ${x + 37},0Z`,
  },
  C: {
    w: 64,
    left: -4,
    d: (x) => {
      const [x0, y0] = ellipseArc(x + 37, 50, 37, 50, -48);
      const [x1, y1] = ellipseArc(x + 37, 50, 37, 50, 48);
      return `M${f(x0)},${f(y0)}A37 50 0 1 0 ${f(x1)},${f(y1)}`;
    },
  },
  K: { w: 52, d: (x) => `M${x},0V100M${x + 50},0L${x + 6},52L${x + 52},100` },
  E: { w: 46, d: (x) => `M${x + 46},0H${x}V100H${x + 46}M${x},50H${x + 38}` },
  T: { w: 62, left: -3, right: -3, d: (x) => `M${x},0H${x + 62}M${x + 31},0V100` },
  S: {
    w: 56,
    d: (x) => {
      const [sx, sy] = ellipseArc(x + 28, 25, 28, 25, -28);
      const [ex, ey] = ellipseArc(x + 28, 75, 28, 25, 152);
      return `M${f(sx)},${f(sy)}A28 25 0 1 0 ${x + 28},50A28 25 0 1 1 ${f(ex)},${f(ey)}`;
    },
  },
  W: { w: 96, left: -3, right: -3, d: (x) => `M${x},0L${x + 22},100L${x + 48},26L${x + 74},100L${x + 96},0` },
  I: { w: 0, d: (x) => `M${x},0V100` },
  N: { w: 58, d: (x) => `M${x},100V0L${x + 58},100V0` },
  G: {
    w: 74,
    left: -4,
    d: (x) => {
      const [x0, y0] = ellipseArc(x + 37, 50, 37, 50, -48);
      return `M${f(x0)},${f(y0)}A37 50 0 1 0 ${x + 74},50H${x + 44}`;
    },
  },
};

/** Path data for a word set on the baseline at (0, 0)–(width, 100), and its width. */
export function wordPath(word: string): { d: string; width: number } {
  let x = 0;
  let d = '';
  for (let i = 0; i < word.length; i++) {
    const g = GLYPHS[word[i]];
    if (!g) throw new Error(`logo: no glyph for ${word[i]}`);
    if (i > 0) x += PEN + GAP + (g.left ?? 0);
    d += g.d(x);
    x += g.w;
    if (i < word.length - 1) x += g.right ?? 0;
  }
  return { d, width: x };
}

export interface LogoOptions {
  /** Two lines ("POCKET" over a bigger "SWING"), or one. Default true. */
  stacked?: boolean;
  /** Accessible name. */
  title?: string;
}

/**
 * The title as an SVG string. It scales to its box (`width: 100%`), so size it with CSS. Unique
 * gradient ids per call, so several logos can share a page.
 */
let logoCount = 0;
export function logoSvg(o: LogoOptions = {}): string {
  const id = `pslogo${logoCount++}`;
  const top = wordPath('POCKET');
  const bottom = wordPath('SWING');
  const pad = PEN / 2 + 14; // room for the outline
  const extrude = 13;
  // "POCKET" sits small and wide above a big "SWING"; both start at the same left edge.
  const topScale = 0.5;
  const lineGap = 38;
  const topH = 100 * topScale;
  const width = Math.max(top.width * topScale, bottom.width) + 2 * pad;
  const height = topH + lineGap + 100 + 2 * pad + extrude + PEN * topScale;
  const topY = pad;
  const bottomY = pad + topH + lineGap + PEN * topScale;
  const outline = PEN + 22;

  const layer = (d: string, scale: number, tx: number, ty: number, attrs: string) =>
    `<path d="${d}" transform="translate(${f(tx)} ${f(ty)}) scale(${scale})" ${attrs}/>`;

  // Stroke widths are in the word's own units, so they scale with it; so do the offsets.
  const word = (w: { d: string }, scale: number, ty: number, fill: string, side: string) => {
    const e = extrude * Math.sqrt(scale);
    return [
      layer(w.d, scale, pad, ty + e, `stroke="#0a0f24" stroke-width="${f(outline)}"`),
      layer(w.d, scale, pad, ty, `stroke="#0a0f24" stroke-width="${f(outline)}"`),
      layer(w.d, scale, pad, ty + e, `stroke="${side}" stroke-width="${f(PEN)}"`),
      layer(w.d, scale, pad, ty + e * 0.5, `stroke="${side}" stroke-width="${f(PEN)}"`),
      layer(w.d, scale, pad, ty, `stroke="${fill}" stroke-width="${f(PEN)}"`),
      layer(w.d, scale, pad - 2 * scale, ty - 5 * scale, `stroke="#ffffff" stroke-opacity="0.3" stroke-width="${f(PEN * 0.2)}"`),
    ].join('');
  };

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(width)} ${f(height)}" role="img" aria-label="${o.title ?? 'Pocket Swing'}">` +
    `<defs>` +
    `<linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5ff2df"/><stop offset="1" stop-color="#16bfae"/></linearGradient>` +
    `<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a7c"/><stop offset="1" stop-color="#ff5a45"/></linearGradient>` +
    `</defs>` +
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    word(top, topScale, topY, `url(#${id}a)`, '#0b7f78') +
    word(bottom, 1, bottomY, `url(#${id}b)`, '#b8321f') +
    `</g></svg>`
  );
}
