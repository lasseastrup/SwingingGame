import { describe, expect, it } from 'vitest';
import { likelyDevice, padInUse } from '../../src/ui/device';

const pad = (pressed: number[], axes: number[], mapping: GamepadMappingType = 'standard') => ({
  mapping,
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 })),
});

describe('what the player is holding', () => {
  it('starts with keys only where there is no touch screen', () => {
    expect(likelyDevice(0, false)).toBe('keys');
    expect(likelyDevice(5, true)).toBe('touch');
    // A laptop that can also be touched.
    expect(likelyDevice(10, false)).toBe('touch');
    expect(likelyDevice(0, true)).toBe('touch');
  });

  it('knows a gamepad in use from one lying on the sofa', () => {
    expect(padInUse(pad([], [0.02, -0.04, 0, 0]))).toBe(false);
    expect(padInUse(pad([0], [0, 0, 0, 0]))).toBe(true);
    expect(padInUse(pad([], [0, 0, 0, -0.8]))).toBe(true);
    // Triggers that rest at the end of an axis, and pads with a layout of their own.
    expect(padInUse(pad([], [0, 0, 0, 0, -1, -1]))).toBe(false);
    expect(padInUse(pad([], [0, -1, 0, 0], ''))).toBe(false);
    expect(padInUse(pad([3], [0, -1, 0, 0], ''))).toBe(true);
  });
});
