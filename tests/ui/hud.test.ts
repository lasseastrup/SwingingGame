import { describe, expect, it } from 'vitest';
import { chainHeat, chainScale } from '../../src/ui/hud/chain';
import { needleAngle } from '../../src/ui/hud/cluster';
import { countdown } from '../../src/ui/hud/objective';
import { promptParts, twoLines } from '../../src/ui/hud/prompt';

describe('the speedometer', () => {
  it('runs evenly to its last number and then ever slower into the question mark', () => {
    expect(needleAngle(0)).toBe(-126);
    expect(needleAngle(-5)).toBe(-126);
    expect(needleAngle(200)).toBeCloseTo(100);
    expect(needleAngle(100)).toBeCloseTo((needleAngle(0) + needleAngle(200)) / 2);
    let last = needleAngle(0);
    for (let v = 5; v < 900; v += 5) {
      const a = needleAngle(v);
      expect(a).toBeGreaterThan(last - 1e-9);
      expect(a).toBeLessThanOrEqual(126);
      last = a;
    }
  });
});

describe('the chain', () => {
  it('grows and heats up with links and variety, and stays between the card and the cluster', () => {
    expect(chainScale(1)).toBeCloseTo(0.84);
    expect(chainScale(500)).toBeLessThanOrEqual(1.22);
    let scale = 0;
    let heat = 0;
    for (let links = 1; links < 40; links++) {
      const s = chainScale(links);
      const t = chainHeat(links, 1 + Math.floor(links / 2));
      expect(s).toBeGreaterThan(scale);
      expect(t).toBeGreaterThanOrEqual(heat);
      scale = s;
      heat = t;
    }
    expect(heat).toBe(4);
    expect(chainHeat(1, 1)).toBe(0);
  });
});

describe('the card and the hints', () => {
  it('counts down in whole seconds, never showing nought before it is', () => {
    expect(countdown(62.2)).toBe('1:03');
    expect(countdown(60)).toBe('1:00');
    expect(countdown(9.01)).toBe('10');
    expect(countdown(0.02)).toBe('1');
    expect(countdown(0)).toBe('0');
    expect(countdown(-3)).toBe('0');
  });

  it('finds the controls in a sentence', () => {
    expect(promptParts('Hold HAND to grab')).toEqual([{ text: 'Hold ' }, { text: 'HAND', control: 'hand' }, { text: ' to grab' }]);
    expect(promptParts('SLAP it')).toEqual([{ text: 'SLAP', control: 'slap' }, { text: ' it' }]);
    expect(promptParts('Handle with care')).toEqual([{ text: 'Handle with care' }]);
  });

  it('breaks a long hint near its middle, and leaves a short one alone', () => {
    expect(twoLines('High five')).toBe('High five');
    expect(twoLines('SLAP to throw it to them')).toBe('SLAP to throw\nit to them');
    expect(twoLines('Incomprehensibilities')).toBe('Incomprehensibilities');
  });
});
