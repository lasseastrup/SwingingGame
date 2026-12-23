/**
 * The game's alphabet (`ui/lettering/glyphs.ts`: centrelines, drawn by a thick round pen) as lines to
 * bend a tube along, so that a letter one drives through is in the same hand as the title it is from.
 */
import { glyphFor } from '../../ui/lettering/glyphs';

/** A line on the glyph's grid (x to the right, y down from a capital's top), or a loop. */
export interface Stroke {
  points: [number, number][];
  closed: boolean;
}

/** How finely curves are cut (radians), and how sharp a turn has to be for the pen to be put down anew. */
const CUT = 0.24;
const CORNER = 0.5;

/** The strokes of path data in the glyphs' own small dialect: M L H V A C Q Z, all absolute. */
export function strokes(d: string): Stroke[] {
  const words = d.match(/[MLHVACQZ]|-?\d*\.?\d+/g) ?? [];
  const lines: { points: [number, number][]; closed: boolean }[] = [];
  let line: [number, number][] = [];
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  const num = (): number => Number(words[i++]);
  const to = (px: number, py: number): void => {
    if (Math.hypot(px - x, py - y) > 1e-6) line.push([px, py]);
    x = px;
    y = py;
  };
  while (i < words.length) {
    if (/[A-Z]/.test(words[i])) cmd = words[i++];
    if (cmd === 'M') {
      x = num();
      y = num();
      line = [[x, y]];
      lines.push({ points: line, closed: false });
      cmd = 'L';
    } else if (cmd === 'L') to(num(), num());
    else if (cmd === 'H') to(num(), y);
    else if (cmd === 'V') to(x, num());
    else if (cmd === 'A') arc(num(), num(), num(), num(), num(), num(), num());
    else if (cmd === 'Q' || cmd === 'C') {
      const p = [x, y, num(), num(), num(), num()];
      if (cmd === 'C') p.push(num(), num());
      const n = 8;
      for (let k = 1; k <= n; k++) to(...bezier(p, k / n));
    } else if (cmd === 'Z') {
      const [sx, sy] = line[0];
      if (Math.hypot(sx - x, sy - y) > 1e-6) line.push([sx, sy]);
      lines[lines.length - 1].closed = true;
      x = sx;
      y = sy;
    } else throw new Error(`no such command in a glyph: ${cmd}`);
  }
  return lines.flatMap(cut);

  /** SVG's arc by its ends, walked in steps of `CUT`. */
  function arc(rx: number, ry: number, _tilt: number, large: number, sweep: number, ex: number, ey: number): void {
    const dx = (x - ex) / 2 / rx;
    const dy = (y - ey) / 2 / ry;
    const l2 = dx * dx + dy * dy;
    // Radii that are too small for their ends grow until they reach.
    const grow = l2 > 1 ? Math.sqrt(l2) : 1;
    const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / Math.max(l2, 1e-9) - 1));
    const cx = l2 > 1 ? 0 : k * dy;
    const cy = l2 > 1 ? 0 : -k * dx;
    const a0 = Math.atan2((dy - cy) / grow, (dx - cx) / grow);
    let a1 = Math.atan2((-dy - cy) / grow, (-dx - cx) / grow);
    if (sweep && a1 < a0) a1 += Math.PI * 2;
    if (!sweep && a1 > a0) a1 -= Math.PI * 2;
    const mx = (x + ex) / 2 + cx * rx;
    const my = (y + ey) / 2 + cy * ry;
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / CUT));
    for (let j = 1; j < n; j++) {
      const a = a0 + ((a1 - a0) * j) / n;
      to(mx + Math.cos(a) * rx * grow, my + Math.sin(a) * ry * grow);
    }
    to(ex, ey);
  }
}

function bezier(p: readonly number[], t: number): [number, number] {
  let q = [...p];
  while (q.length > 2) q = q.slice(0, -2).map((v, i) => v + (q[i + 2] - v) * t);
  return [q[0], q[1]];
}

/** At every corner a new stroke begins: a tube bent round a sharp one would pinch. */
function cut(l: { points: [number, number][]; closed: boolean }): Stroke[] {
  const p = l.points;
  const turn = (a: readonly number[], b: readonly number[], c: readonly number[]): number => {
    const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
  };
  const loop = l.closed || Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.6;
  const smoothLoop = loop && p.length > 5 && turn(p[p.length - 2], p[0], p[1]) < CORNER;
  const out: Stroke[] = [];
  let now: [number, number][] = [p[0]];
  for (let i = 1; i < p.length; i++) {
    now.push(p[i]);
    if (i < p.length - 1 && turn(p[i - 1], p[i], p[i + 1]) > CORNER) {
      out.push({ points: now, closed: false });
      now = [p[i]];
    }
  }
  if (out.length === 0 && smoothLoop) return [{ points: now.slice(0, -1), closed: true }];
  out.push({ points: now, closed: false });
  return out;
}

/** A character's strokes and the width of its centreline, or null for one the game cannot write. */
export function written(ch: string): { strokes: Stroke[]; w: number } | null {
  const g = glyphFor(ch);
  return g && { strokes: strokes(g.d), w: g.w };
}
