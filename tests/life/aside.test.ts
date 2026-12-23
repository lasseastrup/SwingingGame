/** Somebody in the way of the car gets out of it, and is where the story put them again afterwards. */
import { describe, expect, it } from 'vitest';
import type { LifeFocus } from '../../src/contracts/life';
import type { CastId } from '../../src/contracts/story';
import { Aside } from '../../src/life/cast/aside';

const R = 700;
const at = { x: 0, y: R, z: 0 };
const up = { x: 0, y: 1, z: 0 };

/** A car that drives past at `speed` along x, `beside` them; how near its middle comes to theirs, and how far they are from their spot at the end. */
function pass(who: CastId, beside: number, speed: number, seconds = 6): { nearest: number; end: number; hopped: boolean } {
  const a = new Aside(who);
  const f = { position: { x: -12, y: R, z: beside }, velocity: { x: speed, y: 0, z: 0 } } as LifeFocus;
  let nearest = Infinity;
  let hopped = false;
  a.update(0, at, up, true, true, f);
  for (let t = 0; t < seconds; t += 1 / 60) {
    f.position.x += speed / 60;
    a.update(1 / 60, at, up, true, false, f);
    nearest = Math.min(nearest, Math.hypot(at.x + a.off.x - f.position.x, at.z + a.off.z - f.position.z));
    hopped ||= a.hop > 0.2;
  }
  return { nearest, end: Math.hypot(a.off.x, a.off.y, a.off.z), hopped };
}

describe('Out of the way of the car', () => {
  it('hops aside for one that would drive over them, whichever side it is on', () => {
    for (const beside of [-0.9, -0.3, 0, 0.3, 0.9]) {
      const p = pass('nana', beside, 12);
      expect(p.nearest, `beside ${beside}`).toBeGreaterThan(1.2);
      expect(p.hopped).toBe(true);
      expect(p.end).toBeLessThan(0.05);
    }
  });

  it('is in time for a fast one', () => {
    expect(pass('mayor', 0.1, 32, 4).nearest).toBeGreaterThan(1.1);
  });

  it('does not mind one that passes by, or a cow any at all', () => {
    expect(pass('pip', 2.2, 12)).toMatchObject({ end: 0, hopped: false });
    expect(pass('cow', 0, 12)).toMatchObject({ end: 0, hopped: false });
  });

  it('leaves the story alone: what is put beside somebody does not move them', () => {
    const a = new Aside('nana');
    const f = { position: { x: 0.6, y: R, z: 0 }, velocity: { x: 0, y: 0, z: 0 } } as LifeFocus;
    for (let i = 0; i < 60; i++) a.update(1 / 60, at, up, true, false, f);
    expect(Math.hypot(a.off.x, a.off.z)).toBe(0);
  });
});
