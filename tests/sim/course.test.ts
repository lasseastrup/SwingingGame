import { describe, expect, it } from 'vitest';
import { CourseTracker, courseFromChart } from '../../src/sim/bots';
import { chartToLocal } from '../../src/world/chart';

/** A 200 m square loop round the chart's origin, run clockwise from its north-west corner. */
const SQUARE: [number, number][] = [
  [-100, -100],
  [100, -100],
  [100, 100],
  [-100, 100],
];

/** Chart points every metre along the square's sides, `laps` times round. */
function walk(laps: number): [number, number][] {
  const out: [number, number][] = [];
  for (let lap = 0; lap < laps; lap++) {
    for (let i = 0; i < SQUARE.length; i++) {
      const [x0, z0] = SQUARE[i];
      const [x1, z1] = SQUARE[(i + 1) % SQUARE.length];
      for (let k = 0; k < 200; k++) out.push([x0 + ((x1 - x0) * k) / 200, z0 + ((z1 - z0) * k) / 200]);
    }
  }
  return out;
}

describe('the course tracker', () => {
  const course = courseFromChart('square', SQUARE);
  const at = (x: number, z: number) => chartToLocal(x, 10, z, { x: 0, y: 0, z: 0 });

  it('counts laps as they are run, never more', () => {
    const t = new CourseTracker(course);
    let prev = 0;
    for (const [x, z] of walk(2)) {
      t.update(at(x, z));
      expect(t.progress).toBeGreaterThanOrEqual(prev);
      prev = t.progress;
    }
    // Back at the start after two laps, give or take the last metre.
    t.update(at(-100, -100));
    expect(t.laps).toBeGreaterThan(1.99);
    expect(t.laps).toBeLessThan(2.01);
  });

  it('holds still at the end of the closing side, and when the hero steps back', () => {
    const t = new CourseTracker(course);
    for (const [x, z] of walk(1)) t.update(at(x, z));
    // Standing just outside the start corner for a while, at the very end of the closing side and
    // before the start of the first.
    for (let i = 0; i < 300; i++) t.update(at(-100.6, -100.3));
    expect(t.laps).toBeLessThan(1.01);
    // A few metres back along the closing side, then on round.
    for (let z = -96; z <= -100; z -= 0.5) t.update(at(-100, z));
    for (let x = -100; x <= -50; x += 1) t.update(at(x, -100));
    expect(t.laps).toBeGreaterThan(1.02);
    expect(t.laps).toBeLessThan(1.1);
  });
});
