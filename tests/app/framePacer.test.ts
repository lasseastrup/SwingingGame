/**
 * Frame pacing (src/app/framePacer.ts): frames advance whole display refresh intervals whatever the
 * wobble of their timestamps, a dropped frame two, and game time keeps pace with the clock, on a
 * 60 Hz, a 120 Hz and a 30 Hz display.
 */
import { describe, expect, it } from 'vitest';
import { FramePacer } from '../../src/app/framePacer';

const MAX_DT = 0.1;

/** A seeded uniform random in [-1, 1). */
function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * Run `frames` frames of a display at `hz`, each frame's timestamp off its vsync by up to
 * `wobbleMs`; `skip(i)` drops vsyncs before frame i. Returns the dts and the clock's elapsed time.
 */
function run(hz: number, frames: number, wobbleMs: number, skip: (i: number) => number = () => 0) {
  const period = 1000 / hz;
  const rand = noise(hz * 7 + frames);
  let vsync = 1000;
  const pacer = new FramePacer(vsync, MAX_DT);
  const dts: number[] = [];
  for (let i = 0; i < frames; i++) {
    vsync += period * (1 + skip(i));
    dts.push(pacer.next(vsync + rand() * wobbleMs));
  }
  return { dts, elapsed: (vsync - 1000) / 1000, pacer };
}

describe('frame pacing', () => {
  it('gives every frame one interval at 60 Hz, and keeps pace with the clock', () => {
    const { dts, elapsed, pacer } = run(60, 600, 0.3);
    expect(pacer.interval).toBeCloseTo(1 / 60, 5);
    // After the first frames every dt is the same, to the estimate's precision.
    for (const dt of dts.slice(30)) expect(Math.abs(dt - 1 / 60)).toBeLessThan(5e-5);
    // Game time keeps pace with the clock: within an interval after ten seconds.
    expect(Math.abs(dts.reduce((a, b) => a + b, 0) - elapsed)).toBeLessThan(1 / 60);
  });

  it('evens out timestamps that wobble by two milliseconds', () => {
    const { dts, elapsed } = run(60, 1200, 2);
    const off = dts.slice(30).filter((dt) => Math.abs(dt - 1 / 60) > 1e-4).length;
    expect(off).toBeLessThan(12); // under 1 % of frames a step of 0 or 2 intervals
    expect(Math.abs(dts.reduce((a, b) => a + b, 0) - elapsed)).toBeLessThan(1 / 60);
  });

  it('keeps a dropped frame a dropped frame: two intervals', () => {
    const { dts } = run(60, 300, 0.3, (i) => (i % 50 === 25 ? 1 : 0));
    for (let i = 30; i < 300; i++) expect(dts[i]).toBeCloseTo(i % 50 === 25 ? 2 / 60 : 1 / 60, 4);
  });

  it('measures a 120 Hz display within a few frames, and a 30 Hz one', () => {
    const fast = run(120, 240, 0.3);
    expect(fast.pacer.interval).toBeCloseTo(1 / 120, 5);
    for (const dt of fast.dts.slice(30)) expect(Math.abs(dt - 1 / 120)).toBeLessThan(5e-5);
    expect(Math.abs(fast.dts.reduce((a, b) => a + b, 0) - fast.elapsed)).toBeLessThan(1 / 60);
    // Low Power Mode: every frame two 60 Hz intervals.
    const slow = run(30, 240, 0.3);
    for (const dt of slow.dts.slice(20)) expect(dt).toBeCloseTo(1 / 30, 4);
  });

  it('settles on a display that is no multiple of 60 Hz, after a slow first frame', () => {
    for (const [hz, first] of [
      [75, 0],
      [90, 2],
      [144, 7],
    ]) {
      const { dts } = run(hz, 300, 0.3, (i) => (i === 0 ? first : 0));
      for (const dt of dts.slice(60)) expect(Math.abs(dt - 1 / hz)).toBeLessThan(1e-4);
    }
  });

  it('keeps counting through a hitch in play, and starts over after a long stall', () => {
    const { dts } = run(60, 300, 0.3, (i) => (i === 150 ? 4 : i === 220 ? 11 : 0));
    expect(dts[150]).toBeCloseTo(5 / 60, 4); // a 83 ms hitch: five intervals
    expect(dts[220]).toBe(MAX_DT); // 200 ms: the longest frame
    for (let i = 30; i < 300; i++) if (i !== 150 && i !== 220) expect(dts[i]).toBeCloseTo(1 / 60, 4);
  });

  it('plays a long stall as the longest frame, and carries nothing from it', () => {
    const pacer = new FramePacer(0, MAX_DT);
    let t = 0;
    for (let i = 0; i < 60; i++) pacer.next((t += 1000 / 60));
    expect(pacer.next((t += 2500))).toBe(MAX_DT);
    expect(pacer.next((t += 1000 / 60))).toBeCloseTo(1 / 60, 4);
    // The raw time is still there for the dynamic resolution.
    pacer.next((t += 40));
    expect(pacer.raw).toBeCloseTo(0.04, 6);
  });
});
