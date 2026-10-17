import { describe, expect, it } from 'vitest';
import { STEPS_PER_BAR, Transport } from '../../src/audio/scheduler';

describe('transport', () => {
  it('runs 110 BPM sixteenths with swung off-beats', () => {
    const tr = new Transport(110, 0.54);
    tr.start(10);
    const sd = 60 / 110 / 4;
    expect(tr.stepDuration).toBeCloseTo(sd, 12);
    expect(tr.barDuration).toBeCloseTo(sd * 16, 12);
    expect(tr.timeOf(0)).toBeCloseTo(10, 12);
    expect(tr.timeOf(2)).toBeCloseTo(10 + 2 * sd, 12);
    expect(tr.timeOf(1)).toBeCloseTo(10 + 2 * sd * 0.54, 12);
    expect(tr.timeOf(STEPS_PER_BAR)).toBeCloseTo(10 + tr.barDuration, 12);
    for (let n = -40; n < 400; n++) expect(tr.timeOf(n + 1)).toBeGreaterThan(tr.timeOf(n));
  });

  it('finds the step at or after any time', () => {
    const tr = new Transport(110, 0.56);
    tr.start(3.25);
    for (let t = 2; t < 30; t += 0.0137) {
      const n = tr.stepAtOrAfter(t);
      expect(tr.timeOf(n)).toBeGreaterThanOrEqual(t - 1e-9);
      expect(tr.timeOf(n - 1)).toBeLessThan(t);
      const s = tr.stepAt(t);
      expect(tr.timeOf(s)).toBeLessThanOrEqual(t + 1e-9);
      expect(tr.timeOf(s + 1)).toBeGreaterThan(t);
    }
  });

  it('puts the next beat on a quarter note at or after a time', () => {
    const tr = new Transport();
    tr.start(1);
    for (let t = 1; t < 12; t += 0.031) {
      const b = tr.nextBeatTime(t);
      expect(b).toBeGreaterThanOrEqual(t - 1e-9);
      expect(b - t).toBeLessThan(60 / 110 + 1e-9);
      const n = tr.stepAtOrAfter(b - 1e-9);
      expect(n % 4).toBe(0);
    }
  });

  it('hands out every step once, in order, whatever the frame lengths', () => {
    const tr = new Transport(110, 0.55);
    tr.start(0.1);
    let seed = 3;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    let now = 0;
    let expected = 0;
    const lookahead = 0.3;
    for (let f = 0; f < 5000; f++) {
      now += rand() * 0.05;
      tr.beginWindow(now, lookahead, 0.1);
      expect(tr.skipTo).toBe(tr.skipFrom);
      for (let s = tr.take(); s >= 0; s = tr.take()) {
        expect(s).toBe(expected++);
        // Scheduled ahead of the clock, never further than the lookahead.
        expect(tr.timeOf(s)).toBeGreaterThanOrEqual(now - 1e-9);
        expect(tr.timeOf(s)).toBeLessThan(now + lookahead);
      }
      // Everything due within the window has been handed out.
      expect(tr.timeOf(tr.next)).toBeGreaterThanOrEqual(now + lookahead - 1e-9);
    }
    expect(expected).toBeGreaterThan(100);
  });

  it('skips steps that a hitch made too late, keeping the grid', () => {
    const tr = new Transport(110, 0.54);
    tr.start(0);
    tr.beginWindow(0, 0.25, 0.08);
    while (tr.take() >= 0);
    const before = tr.next;
    // The page stalls for two seconds.
    const now = 2.25;
    tr.beginWindow(now, 0.25, 0.08);
    expect(tr.skipFrom).toBe(before);
    expect(tr.skipTo).toBeGreaterThan(before);
    const first = tr.take();
    expect(first).toBe(tr.skipTo);
    expect(tr.timeOf(first)).toBeGreaterThanOrEqual(now - 0.08);
    // Playing resumes at the first step not yet due, and the grid has not moved.
    expect(first).toBe(tr.stepAtOrAfter(now));
    expect(tr.origin).toBe(0);
  });

  it('starts a transport at any step', () => {
    const tr = new Transport();
    tr.start(5, 32);
    expect(tr.timeOf(32)).toBeCloseTo(5, 12);
    tr.beginWindow(5, 0.1, 0.05);
    expect(tr.take()).toBe(32);
  });

  it('hands out nothing when stopped', () => {
    const tr = new Transport();
    tr.beginWindow(0, 1, 0.1);
    expect(tr.take()).toBe(-1);
  });
});
