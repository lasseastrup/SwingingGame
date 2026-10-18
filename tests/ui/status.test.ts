import { describe, expect, it } from 'vitest';
import type { ModeStatus } from '../../src/contracts/modes';
import { formatCount } from '../../src/ui/format';
import { hudInfoFromStatus, newHudInfo } from '../../src/ui/types';

describe('hudInfoFromStatus', () => {
  it('fills a challenge: clock, rings and progress, each hidden when the mode has none', () => {
    const info = newHudInfo();
    const lap: ModeStatus = { mode: 'challenge', timer: 12.5, progress: { value: 3, total: 8, label: 'gates' }, objective: null };
    hudInfoFromStatus(lap, info);
    expect([info.mode, info.time, info.ringsTotal, info.progress, info.progressTotal, info.progressLabel]).toEqual(['challenge', 12.5, 0, 3, 8, 'gates']);
    expect(info.stats.show).toBe(false);
    const rings: ModeStatus = { mode: 'challenge', timer: 3, rings: { passed: 2, total: 6 }, objective: { x: 0, y: 0, z: 0 } };
    hudInfoFromStatus(rings, info);
    expect([info.rings, info.ringsTotal, info.progressTotal, info.progressLabel]).toEqual([2, 6, 0, '']);
  });

  it("fills Free Swing's sparks and tallies, keeping the target to the app", () => {
    const info = newHudInfo();
    info.target.show = true;
    info.target.x = 40;
    const free: ModeStatus = { mode: 'free', sparks: { count: 23, total: 145 }, stats: { style: 1480, topSpeed: 38.5, longestChain: 9, laps: 1 }, objective: null };
    const out = hudInfoFromStatus(free, info);
    expect(out).toBe(info);
    expect([info.mode, info.sparks, info.sparksTotal, info.time]).toEqual(['free', 23, 145, 0]);
    expect(info.stats).toEqual({ show: true, style: 1480, topSpeed: 38.5, longestChain: 9, laps: 1 });
    expect([info.target.show, info.target.x]).toEqual([true, 40]);
  });
});

describe('formatCount', () => {
  it('groups thousands with thin spaces and never shows a broken tally', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999.9)).toBe('999');
    expect(formatCount(12480)).toBe('12 480');
    expect(formatCount(1234567)).toBe('1 234 567');
    expect(formatCount(-5)).toBe('0');
    expect(formatCount(Number.NaN)).toBe('0');
  });
});
