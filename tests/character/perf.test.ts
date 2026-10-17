import { describe, expect, it } from 'vitest';
import { play } from './helpers';

/**
 * The budget (PLAN §4 E): the character and its effects cost at most 1 ms of CPU per frame. This
 * times their per-frame updates (pose solve, scarf, lines, markers, trail, particles) over the
 * whole tour in Node; the browser figure (`?scene=character`, the `perf` hook) adds matrix updates
 * and the draw submission, which three does for every object anyway.
 */
describe('performance', () => {
  it('character + effects update in well under 1 ms per frame', () => {
    const times: number[] = [];
    play('tour', 40, 60, (f) => void (f.frame > 600 && times.push(f.updateMs)), true);
    times.sort((a, b) => a - b);
    const mean = times.reduce((s, x) => s + x, 0) / times.length;
    // A single frame of tens of milliseconds is the worker being descheduled (vitest runs the test
    // files in parallel) or a collection of the whole process's garbage, not the views' own work:
    // judge the budget by the 95th percentile and the mean of all but the slowest 1 %.
    const kept = times.slice(0, Math.ceil(times.length * 0.99));
    const trimmed = kept.reduce((s, x) => s + x, 0) / kept.length;
    const p95 = times[Math.floor(times.length * 0.95)];
    const max = times[times.length - 1];
    console.log(
      `character + effects update: mean ${mean.toFixed(3)} ms (${trimmed.toFixed(3)} ms without the slowest 1 %), ` +
        `p95 ${p95.toFixed(3)} ms, max ${max.toFixed(3)} ms over ${times.length} frames`,
    );
    expect(trimmed).toBeLessThan(1);
    expect(p95).toBeLessThan(1);
  }, 120000);
});
