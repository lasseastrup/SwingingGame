import { describe, expect, it } from 'vitest';
import {
  MAX_SEED,
  centiseconds,
  formatDelta,
  formatDistance,
  formatKmh,
  formatPercent,
  formatTime,
  formatTimeShort,
  kmh,
  parseSeed,
  randomSeed,
} from '../../src/ui/format';

describe('speed', () => {
  it('converts m/s to whole km/h', () => {
    expect(kmh(10)).toBe(36);
    expect(kmh(12.5)).toBe(45);
    expect(kmh(45)).toBe(162);
    expect(formatKmh(27.9)).toBe('100');
  });

  it('never shows a negative or broken speed', () => {
    expect(kmh(-3)).toBe(0);
    expect(kmh(Number.NaN)).toBe(0);
    expect(kmh(Infinity)).toBe(0);
    expect(formatKmh(0.1)).toBe('0');
  });
});

describe('race clock', () => {
  it('formats mm:ss.cc', () => {
    expect(formatTime(0)).toBe('00:00.00');
    expect(formatTime(5.07)).toBe('00:05.07');
    expect(formatTime(83.45)).toBe('01:23.45');
    expect(formatTime(600)).toBe('10:00.00');
    expect(formatTime(6000.5)).toBe('100:00.50');
  });

  it('truncates rather than rounds, so it never shows a time not yet reached', () => {
    expect(formatTime(59.999)).toBe('00:59.99');
    expect(formatTime(0.009)).toBe('00:00.00');
  });

  it('survives floating point', () => {
    expect(centiseconds(0.29)).toBe(29);
    expect(centiseconds(1.1)).toBe(110);
    expect(formatTime(0.29)).toBe('00:00.29');
    expect(formatTime(4.35)).toBe('00:04.35');
  });

  it('shows dashes for no time and clamps negatives to zero', () => {
    expect(formatTime(Number.NaN)).toBe('--:--.--');
    expect(formatTime(Infinity)).toBe('--:--.--');
    expect(formatTime(-2)).toBe('00:00.00');
  });

  it('has a short form for medal thresholds', () => {
    expect(formatTimeShort(75)).toBe('1:15');
    expect(formatTimeShort(48.5)).toBe('0:48.5');
    expect(formatTimeShort(62.25)).toBe('1:02.25');
    expect(formatTimeShort(9)).toBe('0:09');
    expect(formatTimeShort(Number.NaN)).toBe('–');
  });

  it('formats signed differences', () => {
    expect(formatDelta(1.234)).toBe('+1.23');
    expect(formatDelta(-0.4)).toBe('−0.40');
    expect(formatDelta(0)).toBe('+0.00');
    expect(formatDelta(-0.001)).toBe('+0.00');
    expect(formatDelta(Number.NaN)).toBe('');
  });
});

describe('other labels', () => {
  it('formats percentages and distances', () => {
    expect(formatPercent(0.8)).toBe('80%');
    expect(formatPercent(1.3)).toBe('100%');
    expect(formatPercent(Number.NaN)).toBe('0%');
    expect(formatDistance(84.6)).toBe('85 m');
    expect(formatDistance(1234)).toBe('1.2 km');
    expect(formatDistance(-1)).toBe('');
  });
});

describe('seeds', () => {
  it('parses digits, ignoring separators', () => {
    expect(parseSeed('42')).toBe(42);
    expect(parseSeed(' 1 234 567 ')).toBe(1234567);
    expect(parseSeed('4,294,967,295')).toBe(MAX_SEED);
    expect(parseSeed('0')).toBe(0);
  });

  it('rejects what is not a seed', () => {
    expect(parseSeed('')).toBeNull();
    expect(parseSeed('banana')).toBeNull();
    expect(parseSeed('12a')).toBeNull();
    expect(parseSeed('4294967296')).toBeNull();
    expect(parseSeed('12345678901')).toBeNull();
  });

  it('rolls unsigned 32-bit seeds', () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.999999999999)).toBe(MAX_SEED);
    for (let i = 0; i < 50; i++) {
      const s = randomSeed();
      expect(Number.isInteger(s) && s >= 0 && s <= MAX_SEED).toBe(true);
    }
  });
});
