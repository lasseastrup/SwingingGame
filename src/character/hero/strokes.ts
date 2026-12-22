/**
 * Lettering and little drawings, as strokes: the number plate, the line painted under the car, the
 * marker-pen car on the cardboard box, the neon sign in the garage.
 *
 * A stroke is a polyline. From the same strokes come a sheet of signed distances (`strokeSheet`),
 * which the hero's shader reads as decals that stay sharp at any size, and the points of a neon
 * tube (`textStrokes`). No canvas and no web font: the letters are the same on every device, and in Node.
 */
import * as THREE from 'three';

export type Stroke = readonly (readonly [number, number])[];

/** Glyphs on a grid 4 wide and 6 high, y up; strokes separated by '|'. */
const GLYPHS: Record<string, string> = {
  A: '0,0 0,4 1.2,6 2.8,6 4,4 4,0|0,2.4 4,2.4',
  B: '0,0 0,6 2.8,6 4,5.2 4,4 2.8,3.2 0,3.2|2.8,3.2 4,2.4 4,0.9 2.8,0 0,0',
  C: '4,4.8 2.9,6 1.1,6 0,4.8 0,1.2 1.1,0 2.9,0 4,1.2',
  D: '0,0 0,6 2.4,6 4,4.4 4,1.6 2.4,0 0,0',
  E: '4,6 0,6 0,0 4,0|0,3.1 3.1,3.1',
  F: '4,6 0,6 0,0|0,3 3,3',
  G: '4,4.8 2.9,6 1.1,6 0,4.8 0,1.2 1.1,0 2.9,0 4,1.2 4,2.8 2.4,2.8',
  H: '0,0 0,6|4,0 4,6|0,3.1 4,3.1',
  I: '1,0 1,6',
  J: '4,6 4,1.2 2.9,0 1.1,0 0,1.2',
  K: '0,0 0,6|4,6 0,2.4|1.5,3.7 4,0',
  L: '0,6 0,0 3.8,0',
  M: '0,0 0,6 2.2,2.8 4.4,6 4.4,0',
  N: '0,0 0,6 4,0 4,6',
  O: '1.1,0 0,1.2 0,4.8 1.1,6 2.9,6 4,4.8 4,1.2 2.9,0 1.1,0',
  P: '0,0 0,6 2.8,6 4,5 4,3.7 2.8,2.7 0,2.7',
  Q: '1.1,0 0,1.2 0,4.8 1.1,6 2.9,6 4,4.8 4,1.2 2.9,0 1.1,0|2.4,1.7 4.3,-0.4',
  R: '0,0 0,6 2.8,6 4,5 4,3.8 2.8,2.8 0,2.8|1.9,2.8 4,0',
  S: '4,4.9 2.9,6 1.1,6 0,5 0,4.1 1.1,3.2 2.9,2.9 4,2 4,1.1 2.9,0 1.1,0 0,1.1',
  T: '0,6 4.2,6|2.1,6 2.1,0',
  U: '0,6 0,1.2 1.1,0 2.9,0 4,1.2 4,6',
  V: '0,6 2.1,0 4.2,6',
  W: '0,6 1.2,0 2.6,4.2 4,0 5.2,6',
  X: '0,0 4,6|0,6 4,0',
  Y: '0,6 2.1,3 4.2,6|2.1,3 2.1,0',
  Z: '0,6 4,6 0,0 4,0',
  '0': '1.1,0 0,1.2 0,4.8 1.1,6 2.9,6 4,4.8 4,1.2 2.9,0 1.1,0',
  '1': '0.4,4.8 1.8,6 1.8,0',
  '2': '0,4.8 1.1,6 2.9,6 4,4.9 4,3.9 0,0 4,0',
  '3': '0,5 1.1,6 2.9,6 4,5 4,4.1 2.9,3.2 1.6,3.2|2.9,3.2 4,2.2 4,1.1 2.9,0 1.1,0 0,1',
  '4': '3,0 3,6 0,1.8 4.2,1.8',
  '5': '3.8,6 0.3,6 0.2,3.4 2.7,3.5 4,2.5 4,1.2 2.8,0 1.1,0 0,1',
  '6': '3.8,5.2 2.9,6 1.1,6 0,4.8 0,1.2 1.1,0 2.9,0 4,1.2 4,2.3 2.9,3.4 0,3.2',
  '7': '0,6 4,6 1.4,0',
  '8': '1.1,3.2 0,4.1 0,5 1.1,6 2.9,6 4,5 4,4.1 2.9,3.2 1.1,3.2 0,2.2 0,1.1 1.1,0 2.9,0 4,1.1 4,2.2 2.9,3.2',
  '9': '0.2,0.8 1.1,0 2.9,0 4,1.2 4,4.8 2.9,6 1.1,6 0,4.8 0,3.7 1.1,2.6 4,2.8',
  '.': '0.4,0 0.5,0.05',
  ',': '0.6,0.2 0.2,-1',
  '!': '0.5,6 0.5,2.1|0.5,0 0.5,0.1',
  '?': '0,4.8 1.1,6 2.7,6 3.8,4.9 3.8,4 1.9,2.6 1.9,2|1.9,0 1.9,0.1',
  '-': '0,3 2.6,3',
  '+': '0,3 3.4,3|1.7,1.3 1.7,4.7',
  "'": '0.4,6 0.3,4.6',
  ':': '0.4,0.8 0.4,0.9|0.4,3.9 0.4,4',
  '/': '0,-0.4 2.6,6.4',
  '&': '4,0 0.7,4.2 0.7,5.2 1.5,6 2.3,6 3,5.2 3,4.4 0,1.9 0,1 1,0 2.4,0 4,2.4',
  '(': '1.3,6.6 0.2,5 0.2,1 1.3,-0.6',
  ')': '0,6.6 1.1,5 1.1,1 0,-0.6',
  '#': '1,0 1.6,6|2.8,0 3.4,6|0,4 4.4,4|0,2 4.4,2',
  '%': '0,0 4,6|0.7,4.4 0,5 0.7,6 1.5,5.3 0.7,4.4|3.4,0 2.6,0.7 3.4,1.5 4.1,0.8 3.4,0',
};

/** How far a glyph reaches to the right, and the gap after it. */
const GAP = 1.75;
const parsed = new Map<string, { strokes: [number, number][][]; width: number }>();

function glyph(ch: string): { strokes: [number, number][][]; width: number } {
  let g = parsed.get(ch);
  if (!g) {
    const src = GLYPHS[ch] ?? '';
    const strokes = src === '' ? [] : src.split('|').map((s) => s.split(' ').map((p) => p.split(',').map(Number) as [number, number]));
    let width = ch === ' ' ? 1.6 : 0;
    for (const s of strokes) for (const p of s) width = Math.max(width, p[0]);
    g = { strokes, width };
    parsed.set(ch, g);
  }
  return g;
}

/**
 * The strokes of a line of capitals, `height` high, centred on the origin (or from it to the right).
 * Corners are left as they are: a thick round pen softens them, `smoothStroke` rounds them for tubes.
 */
export function textStrokes(text: string, height: number, align: 'centre' | 'left' = 'centre', gap = GAP): [number, number][][] {
  const k = height / 6;
  let x = 0;
  const out: [number, number][][] = [];
  for (const ch of text.toUpperCase()) {
    const g = glyph(ch);
    for (const s of g.strokes) out.push(s.map(([px, py]) => [(x + px) * k, py * k]));
    x += g.width + gap;
  }
  const w = (x - gap) * k;
  const dx = align === 'centre' ? -w / 2 : 0;
  const dy = align === 'centre' ? -height / 2 : 0;
  for (const s of out) for (const p of s) ((p[0] += dx), (p[1] += dy));
  return out;
}

export function textWidth(text: string, height: number, gap = GAP): number {
  let x = -gap;
  for (const ch of text.toUpperCase()) x += glyph(ch).width + gap;
  return (x * height) / 6;
}

/** Corner-cut a stroke twice, for lettering drawn with a tube rather than a round pen. */
export function smoothStroke(s: Stroke, rounds = 2): [number, number][] {
  let p = s.map((q) => [q[0], q[1]] as [number, number]);
  const first = p[0];
  const last = p[p.length - 1];
  const closed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6 && p.length > 2;
  for (let r = 0; r < rounds; r++) {
    const q: [number, number][] = closed ? [] : [p[0]];
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i];
      const b = p[i + 1];
      if (closed || i > 0) q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      if (closed || i + 2 < p.length) q.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (closed) q.push([q[0][0], q[0][1]]);
    else q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

/** A circle or an arc as a stroke (degrees, anticlockwise from the right). */
export function arc(x: number, y: number, rx: number, ry = rx, from = 0, to = 360, steps = 18): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push([x + Math.cos(a) * rx, y + Math.sin(a) * ry]);
  }
  return out;
}

export interface Drawing {
  name: string;
  /** Size in the drawing's own units; the origin is the middle. */
  width: number;
  height: number;
  strokes: readonly Stroke[];
  /** The pen's width, in the same units. */
  pen: number;
}

export interface StrokeSheet {
  texture: THREE.DataTexture;
  /** Where each drawing is: u0, v0, u1 − u0, v1 − v0. */
  rects: [number, number, number, number][];
  index: Record<string, number>;
}

/** Texels of margin round a drawing: the distances reach this far past its edge. */
const MARGIN = 6;
/** The distance (texels) that the byte's half range stands for. */
export const SHEET_RANGE = 6;

/**
 * Pack drawings into one sheet of signed distances: 0.5 on the pen's edge, more inside. The sheet
 * is `size` wide; drawings are laid in rows, tallest first, `texels` high each (by name, or 40).
 */
export function strokeSheet(drawings: readonly Drawing[], size: number, texels: (d: Drawing) => number): StrokeSheet {
  const order = drawings.map((d, i) => ({ d, i, h: texels(d) })).sort((a, b) => b.h - a.h);
  const rects: [number, number, number, number][] = drawings.map(() => [0, 0, 0, 0]);
  const index: Record<string, number> = {};
  drawings.forEach((d, i) => (index[d.name] = i));
  const boxes: { d: Drawing; x: number; y: number; w: number; h: number; k: number }[] = [];
  let x = 0;
  let y = 0;
  let row = 0;
  for (const { d, i, h } of order) {
    const k = h / d.height;
    const w = Math.ceil(d.width * k);
    const bw = w + 2 * MARGIN;
    const bh = h + 2 * MARGIN;
    if (x + bw > size) {
      x = 0;
      y += row;
      row = 0;
    }
    boxes.push({ d, x: x + MARGIN, y: y + MARGIN, w, h, k });
    rects[i] = [x + MARGIN, y + MARGIN, w, h];
    x += bw;
    row = Math.max(row, bh);
  }
  let height = 1;
  while (height < y + row) height *= 2;
  const dist = new Float32Array(size * height).fill(1e6);
  for (const b of boxes) {
    const pen = (b.d.pen * b.k) / 2;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    for (const s of b.d.strokes) {
      for (let i = 0; i + 1 < s.length; i++) {
        const ax = cx + s[i][0] * b.k;
        const ay = cy + s[i][1] * b.k;
        const bx = cx + s[i + 1][0] * b.k;
        const by = cy + s[i + 1][1] * b.k;
        const r = pen + SHEET_RANGE + 1;
        const x0 = Math.max(b.x - MARGIN, Math.floor(Math.min(ax, bx) - r));
        const x1 = Math.min(b.x + b.w + MARGIN - 1, Math.ceil(Math.max(ax, bx) + r));
        const y0 = Math.max(b.y - MARGIN, Math.floor(Math.min(ay, by) - r));
        const y1 = Math.min(b.y + b.h + MARGIN - 1, Math.ceil(Math.max(ay, by) + r));
        const dx = bx - ax;
        const dy = by - ay;
        const l2 = dx * dx + dy * dy || 1e-9;
        for (let ty = y0; ty <= y1; ty++) {
          for (let tx = x0; tx <= x1; tx++) {
            const px = tx + 0.5 - ax;
            const py = ty + 0.5 - ay;
            const t = Math.min(1, Math.max(0, (px * dx + py * dy) / l2));
            const d = Math.hypot(px - dx * t, py - dy * t) - pen;
            const q = tx + size * ty;
            if (d < dist[q]) dist[q] = d;
          }
        }
      }
    }
  }
  const data = new Uint8Array(size * height);
  for (let i = 0; i < data.length; i++) data[i] = Math.round(255 * Math.min(1, Math.max(0, 0.5 - dist[i] / (2 * SHEET_RANGE))));
  const texture = new THREE.DataTexture(data, size, height, THREE.RedFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, rects: rects.map(([rx, ry, rw, rh]) => [rx / size, ry / height, rw / size, rh / height]), index };
}

/** Several lines of text as one drawing's strokes, `size` high each, `leading` apart, centred. */
export function lines(text: readonly string[], size: number, leading: number): [number, number][][] {
  const out: [number, number][][] = [];
  const top = ((text.length - 1) * leading) / 2;
  text.forEach((t, i) => {
    for (const s of textStrokes(t, size)) out.push(s.map(([x, y]) => [x, y + top - i * leading]));
  });
  return out;
}

/** Move and scale strokes. */
export function shifted(strokes: readonly Stroke[], x: number, y: number, k = 1): [number, number][][] {
  return strokes.map((s) => s.map(([px, py]) => [px * k + x, py * k + y]));
}
