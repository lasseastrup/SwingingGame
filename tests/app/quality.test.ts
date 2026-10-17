import { describe, expect, it } from 'vitest';
import { QualityControl } from '../../src/app/quality';

describe('graphics quality at run time', () => {
  it('holds a fixed tier and its pixel ratio whatever the frame times', () => {
    const q = new QualityControl('medium');
    expect(q.quality.tier).toBe('medium');
    expect(q.adaptive).toBe(false);
    const ratio = q.pixelRatio;
    for (let i = 0; i < 600; i++) expect(q.frame(1 / 15)).toBeNull();
    expect(q.pixelRatio).toBe(ratio);
  });

  it('on Auto, steps down a tier when even the lowest resolution is too slow', () => {
    // In Node there is no device: Auto starts on High, whose pixel range here is a single value.
    const q = new QualityControl('auto');
    expect(q.adaptive).toBe(true);
    const start = q.quality.tier;
    let changed = false;
    for (let i = 0; i < 2000 && !changed; i++) changed = q.frame(1 / 20) === 'tier';
    expect(changed).toBe(true);
    expect(q.quality.tier).not.toBe(start);
  });

  it('reports a tier change when the setting moves to another tier', () => {
    const q = new QualityControl('low');
    expect(q.set('high')).toBe(true);
    expect(q.quality.tier).toBe('high');
    expect(q.set('high')).toBe(false);
  });
});
