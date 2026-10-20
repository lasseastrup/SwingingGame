/**
 * Tall views keep the width of the scene a 3:2 screen shows (world.ts `fitFov`): a phone held
 * sideways or a wide monitor keeps the rig's field of view, a 4:3 tablet or a window stood on end
 * widens it, up to a cap.
 */
import { describe, expect, it } from 'vitest';
import { fitFov } from '../../src/app/world';

const DEG = Math.PI / 180;
/** Horizontal field of view (deg) for a vertical one at an aspect. */
const across = (fov: number, aspect: number) => (2 * Math.atan(Math.tan((fov * DEG) / 2) * aspect)) / DEG;

describe('the field of view on any screen', () => {
  it('leaves wide views alone', () => {
    for (const aspect of [1.5, 16 / 9, 874 / 402, 21 / 9, 32 / 9]) expect(fitFov(62, aspect)).toBe(62);
  });

  it('widens tall views so they see what a 3:2 screen sees across', () => {
    for (const aspect of [4 / 3, 1.25, 1, 0.9]) {
      expect(across(fitFov(62, aspect), aspect)).toBeCloseTo(across(62, 1.5), 6);
    }
  });

  it('caps the widening, and survives a degenerate aspect', () => {
    expect(fitFov(62, 0.3)).toBe(100);
    expect(fitFov(62, 0)).toBe(62);
    expect(fitFov(62, Number.NaN)).toBe(62);
  });
});
