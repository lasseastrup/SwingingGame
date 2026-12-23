/**
 * Everything recorded comes at 32 kHz, and a browser that plays it at 44.1 or 48 draws a straight line
 * from each sample to the next. That is a low-pass nobody asked for: 2 dB down at 8 kHz, 4 at 11, 6 at
 * 14, which is the skin of every clap and the breath of every voice. This puts it back, as far as three
 * samples can, once, when a recording is unpacked; playing it costs nothing more.
 */
const LIFT = 0.15;

/** Copy `n` samples of `x` from `from` on into `out`, times `scale`. In place when `from` is 0 and `out` is `x`. */
export function crisp(x: Float32Array | Int16Array, from: number, n: number, out: Float32Array, scale = 1): void {
  const end = x.length;
  let before = from > 0 && from <= end ? x[from - 1] : 0;
  for (let i = 0; i < n; i++) {
    const k = from + i;
    const v = k < end ? x[k] : 0;
    const next = k + 1 < end ? x[k + 1] : 0;
    out[i] = (v + LIFT * (2 * v - before - next)) * scale;
    before = v;
  }
}

/** The same for a whole loop, in place: its end is the neighbour of its beginning. */
export function crispLoop(x: Float32Array): void {
  const last = x.length - 1;
  const first = x[0];
  const end = x[last];
  crisp(x, 0, x.length, x);
  x[0] -= LIFT * end;
  x[last] -= LIFT * first;
}
