import { describe, expect, it } from 'vitest';
import { buttonAt, controlsLayout, STICK_TRAVEL, unit } from '../../src/ui/hud/layout';
import { INSET_PRESETS } from '../../src/ui/safeArea';
import { STICK_RADIUS } from '../../src/input';

const SCREENS: [number, number][] = [[667, 375], [844, 390], [932, 430], [1024, 768], [1280, 640], [1920, 1080]];

describe('the touch controls', () => {
  it('has a unit of 10 px on a phone and never grows as fast as the screen', () => {
    expect(unit(844, 390)).toBeCloseTo(10);
    expect(unit(667, 375)).toBeLessThan(10);
    expect(unit(1688, 780)).toBeCloseTo(15);
    expect(unit(8000, 4000)).toBe(16.4);
  });

  it('is big enough for thumbs, on the screen, and nothing overlaps', () => {
    for (const [w, h] of SCREENS) {
      for (const insets of Object.values(INSET_PRESETS)) {
        const l = controlsLayout(w, h, insets);
        for (const s of [l.stick, l.hand, l.slap]) {
          expect(s.r * 2).toBeGreaterThanOrEqual(68);
          expect(s.x - s.r).toBeGreaterThan(0);
          expect(s.x + s.r).toBeLessThan(w);
          expect(s.y + s.r).toBeLessThan(h);
        }
        expect(Math.hypot(l.hand.x - l.slap.x, l.hand.y - l.slap.y)).toBeGreaterThan(l.hand.r + l.slap.r + 8);
        expect(l.stick.x + l.stick.r).toBeLessThan(w / 2);
        expect(l.slap.x - l.slap.r).toBeGreaterThan(w / 2);
      }
    }
  });

  it('gives a touch to the nearer button, and moves the stick as far as the input layer does', () => {
    const l = controlsLayout(844, 390, INSET_PRESETS.notch);
    expect(buttonAt(l, l.hand.x + 20, l.hand.y - 90)).toBe('hand');
    expect(buttonAt(l, l.slap.x - 60, l.slap.y + 10)).toBe('slap');
    expect(STICK_TRAVEL).toBe(STICK_RADIUS);
  });
});
