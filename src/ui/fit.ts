/** Setting a text as large as its box allows. Pure: the caller knows how wide words are. */

/** Width of a text at size 1. */
export type Measure = (s: string) => number;

/** Break into exactly `n` lines (or fewer, if there are not enough words) so that the longest is as short as can be. */
export function balance(text: string, n: number, width: Measure): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines = Math.min(n, words.length);
  if (lines <= 1) return [words.join(' ')];
  // best[k][i]: the first i words on k lines.
  const w = (a: number, b: number) => width(words.slice(a, b).join(' '));
  let best: number[] = [];
  const cut: number[][] = [];
  for (let i = 0; i <= words.length; i++) best[i] = i === 0 ? 0 : w(0, i);
  for (let k = 2; k <= lines; k++) {
    const next: number[] = [];
    const from: number[] = [];
    for (let i = 0; i <= words.length; i++) {
      next[i] = Infinity;
      from[i] = 0;
      for (let j = k - 1; j < i; j++) {
        const v = Math.max(best[j], w(j, i));
        if (v < next[i] - 1e-9) {
          next[i] = v;
          from[i] = j;
        }
      }
    }
    cut.push(from);
    best = next;
  }
  const out: string[] = [];
  let end = words.length;
  for (let k = cut.length - 1; k >= 0; k--) {
    const start = cut[k][end];
    out.unshift(words.slice(start, end).join(' '));
    end = start;
  }
  out.unshift(words.slice(0, end).join(' '));
  return out;
}

export interface FitOptions {
  max: number;
  min?: number;
  /** Line height as a multiple of the size. */
  leading: number;
  /** At most this many lines. */
  lines: number;
}

/** The largest size at which the text fits the box, and how it is broken there. */
export function fitText(text: string, box: { w: number; h: number }, o: FitOptions, width: Measure): { size: number; lines: string[] } {
  let best = { size: 0, lines: [text] };
  for (let n = 1; n <= o.lines; n++) {
    const lines = balance(text, n, width);
    if (lines.length < n) break;
    const longest = Math.max(1e-6, ...lines.map(width));
    const size = Math.min(o.max, box.w / longest, box.h / (lines.length * o.leading));
    if (size > best.size * 1.02) best = { size, lines };
  }
  best.size = Math.max(o.min ?? 0, best.size);
  return best;
}

let ctx: CanvasRenderingContext2D | null | undefined;
/** How wide the interface's own type is, by the browser's reckoning; a fair guess where there is none. */
export function measureType(weight: 700 | 900 = 900): Measure {
  if (ctx === undefined) ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  const c = ctx;
  if (!c) return (s) => s.length * 0.6;
  return (s) => {
    c.font = `${weight} 100px Handover, sans-serif`;
    return c.measureText(s).width / 100;
  };
}
