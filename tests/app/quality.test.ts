import { describe, expect, it } from 'vitest';
import { QualityControl } from '../../src/app/quality';
import { gameQuality, type QualityTier } from '../../src/render/quality';
import { pixelRatioFor, pixelRatiosFor } from '../../src/render/renderer';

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

  it('goes a tier lower where the graphics card has let go, and stays there until the player says otherwise', () => {
    const q = new QualityControl('auto');
    expect(q.quality.tier).toBe('high');
    expect(q.ease()).toBe(true);
    expect([q.quality.tier, q.most, q.level]).toEqual(['medium', 'medium', 'auto']);
    // However quick the frames are, nothing takes it up again.
    for (let i = 0; i < 6000; i++) expect(q.frame(1 / 144)).not.toBe('tier');
    // Again, and again.
    q.ease();
    expect(q.quality.tier).toBe('low');
    expect(q.ease()).toBe(false);
    expect(q.quality.tier).toBe('low');
    q.free();
    expect(q.set('ultra')).toBe(true);
    expect([q.quality.tier, q.most]).toEqual(['ultra', null]);
  });

  it('holds a chosen tier down as well, but never up', () => {
    const q = new QualityControl('ultra');
    q.ease();
    expect([q.quality.tier, q.level]).toEqual(['high', 'ultra']);
    q.set('low');
    expect(q.quality.tier).toBe('low');
  });

  it('draws a phone and an ordinary monitor pixel for pixel, and a huge one with as many as the tier may have', () => {
    const TIERS: QualityTier[] = ['low', 'medium', 'high', 'ultra'];
    // (CSS pixels, and how many of the screen's there are to one, a side.)
    const phones = [[852, 393, 3], [956, 440, 3], [667, 375, 2], [1180, 820, 2]];
    for (const tier of TIERS) {
      const q = gameQuality(tier);
      for (const [width, height, dpr] of phones) expect(pixelRatiosFor(q, { width, height }, dpr)).toEqual({ min: Math.min(q.minPixelRatio, pixelRatioFor(q, dpr)), max: pixelRatioFor(q, dpr) });
      for (const [width, height, dpr] of [[2560, 1440, 1.5], [3840, 2160, 1], [2560, 1440, 2], [7680, 4320, 1]]) {
        const { min, max } = pixelRatiosFor(q, { width, height }, dpr);
        expect(width * height * max * max, `${tier} on ${width} × ${height}`).toBeLessThanOrEqual(q.maxPixels * 1.001);
        // Auto has as far to go down as on a smaller screen.
        expect(min / max).toBeCloseTo(Math.min(1, q.minPixelRatio / pixelRatioFor(q, dpr)), 6);
      }
    }
    expect(pixelRatiosFor(gameQuality('low'), { width: 1920, height: 1080 }, 1).max).toBe(1);
    expect(pixelRatiosFor(gameQuality('medium'), { width: 2560, height: 1440 }, 1).max).toBe(1);
    expect(pixelRatiosFor(gameQuality('high'), { width: 3440, height: 1440 }, 1).max).toBe(1);
    expect(pixelRatiosFor(gameQuality('ultra'), { width: 2560, height: 1440 }, 1.5).max).toBe(1.5);
  });

  it('follows the window: as sharp as may be stays that', () => {
    const q = new QualityControl('auto');
    expect(q.fit(1280, 720)).toBe(1);
    const small = q.fit(3840, 2160);
    expect(small).toBeCloseTo(Math.sqrt(5.2e6 / (3840 * 2160)), 6);
    expect(q.range.max).toBe(small);
    expect(q.fit(1920, 1080)).toBe(1);
    // A fixed tier has one ratio for one size.
    const fixed = new QualityControl('low');
    expect(fixed.fit(844, 390)).toBe(1);
    expect(fixed.fit(3840, 2160)).toBeCloseTo(Math.sqrt(2.1e6 / (3840 * 2160)), 6);
    expect(fixed.range.min).toBe(fixed.range.max);
  });

  it('and Auto forgets nothing over it on a screen where that changes nothing', () => {
    const still = new QualityControl('auto'), turned = new QualityControl('auto');
    for (const q of [still, turned]) {
      // (On Medium, where there is some way down even in here.)
      q.ease();
      q.fit(844, 390);
    }
    const seen = new Set<number>();
    for (let i = 0; i < 6000; i++) {
      // A little too slow at first, quick enough once the picture is smaller; and one of them is turned about all the time.
      const dt = still.pixelRatio > 0.85 && i < 3000 ? 1 / 45 : 1 / 60;
      if (i % 97 === 0) turned.fit(i % 2 ? 844 : 390, i % 2 ? 390 : 844);
      expect(turned.frame(dt)).toBe(still.frame(dt));
      expect(turned.pixelRatio).toBe(still.pixelRatio);
      seen.add(still.pixelRatio);
    }
    expect(seen.size).toBeGreaterThan(2);
  });
});
