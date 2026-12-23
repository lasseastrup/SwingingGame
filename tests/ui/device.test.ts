import { afterEach, describe, expect, it, vi } from 'vitest';
import { likelyDevice, padInUse } from '../../src/ui/device';
import { gamepads } from '../../src/ui/dom';

afterEach(() => void vi.unstubAllGlobals());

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

  it('does without gamepads where the page around the game has forbidden them', () => {
    const there = { ...pad([], []), connected: true };
    vi.stubGlobal('navigator', { getGamepads: () => [null, there, { ...there, connected: false }] });
    expect(gamepads()).toEqual([there]);
    vi.stubGlobal('navigator', {
      getGamepads: () => {
        throw new Error('SecurityError');
      },
    });
    expect(gamepads()).toEqual([]);
    vi.stubGlobal('navigator', {});
    expect(gamepads()).toEqual([]);
  });
});
