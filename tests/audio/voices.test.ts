import { describe, expect, it } from 'vitest';
import { VoicePool } from '../../src/audio/voices';

describe('voice limiting', () => {
  it('caps voices per sound by stealing the oldest of that sound', () => {
    const pool = new VoicePool(8, 8);
    const a = pool.allocate(1, 0, 0, 1, 5, 2);
    const b = pool.allocate(1, 0.1, 0.1, 1, 5, 2);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(pool.stolen).toBe(-1);
    const c = pool.allocate(1, 0.2, 0.2, 1, 5, 2);
    expect(pool.stolen).toBe(a);
    expect(c).not.toBe(a);
    expect(pool.countOf(1, 0.2)).toBe(2);
    // The stolen voice keeps its channel only for the release.
    expect(pool.sound[a]).toBe(1);
    expect(pool.countOf(1, 0.25)).toBe(2);
    expect(pool.sound[a]).toBe(-1);
  });

  it('caps all voices by stealing the oldest of the lowest priority', () => {
    const pool = new VoicePool(8, 3);
    const hi = pool.allocate(1, 0, 0, 5, 8, 4);
    const lo1 = pool.allocate(2, 0.1, 0.1, 5, 2, 4);
    const lo2 = pool.allocate(3, 0.2, 0.2, 5, 2, 4);
    expect(pool.activeCount(0.2)).toBe(3);
    const mid = pool.allocate(4, 0.3, 0.3, 5, 5, 4);
    expect(pool.stolen).toBe(lo1);
    expect(mid).toBeGreaterThanOrEqual(0);
    expect(pool.activeCount(0.3)).toBe(3);
    expect(pool.sound[hi]).toBe(1);
    expect(pool.sound[lo2]).toBe(3);
  });

  it('drops a newcomer rather than steal a more important voice', () => {
    const pool = new VoicePool(8, 2);
    pool.allocate(1, 0, 0, 5, 8, 4);
    pool.allocate(2, 0, 0, 5, 9, 4);
    expect(pool.allocate(3, 0.1, 0.1, 1, 4, 4)).toBe(-1);
    expect(pool.stolen).toBe(-1);
    expect(pool.activeCount(0.1)).toBe(2);
  });

  it('frees channels when voices end', () => {
    const pool = new VoicePool(2, 2);
    expect(pool.allocate(1, 0, 0, 0.5, 5, 4)).toBe(0);
    expect(pool.allocate(1, 0, 0, 0.5, 5, 4)).toBe(1);
    expect(pool.activeCount(0.49)).toBe(2);
    expect(pool.activeCount(0.5)).toBe(0);
    expect(pool.allocate(1, 0.6, 0.6, 0.5, 5, 4)).toBe(0);
  });

  it('never exceeds its caps under a random storm of voices', () => {
    const pool = new VoicePool(24, 16);
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    let t = 0;
    let violations = 0;
    let played = 0;
    for (let i = 0; i < 8000; i++) {
      t += rand() * 0.02;
      const sound = Math.floor(rand() * 10);
      const ch = pool.allocate(sound, t, t + rand() * 0.05, 0.05 + rand() * 1.5, Math.floor(rand() * 10), 3);
      if (pool.activeCount(t) > 16) violations++;
      for (let s = 0; s < 10; s++) if (pool.countOf(s, t) > 3) violations++;
      if (ch >= 0) {
        played++;
        if (pool.sound[ch] !== sound) violations++;
      }
    }
    expect(violations).toBe(0);
    expect(played).toBeGreaterThan(4000);
  });
});
