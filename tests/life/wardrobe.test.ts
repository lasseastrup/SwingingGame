/** Hair, hats and things to carry: at the end of the street they are half the rings, and must still be recognised. */
import { describe, expect, it } from 'vitest';
import { figureGeometry, personGeometry } from '../../src/life/cast/puppet/person';
import { Shape } from '../../src/life/cast/puppet/shape';
import { HAIR, HATS, PROPS, SLOT_GRID } from '../../src/life/cast/puppet/wardrobe';

const FAR = 0.62;
/** What may be missed, being thinner than a pixel there: a balloon's string, a sign's stick, one flower of three. */
const MISSED = new Set(['balloon', 'sign', 'flowers']);

/** How far a shape reaches each way: −x, x, −y, y, −z, z. */
function reach(s: Shape): number[] {
  const { pos } = s.bake(16);
  const out = [0, 0, 0, 0, 0, 0].map((_, i) => (i % 2 ? -Infinity : Infinity));
  for (let i = 0; i < pos.length; i++) {
    const a = (i % 3) * 2;
    out[a] = Math.min(out[a], pos[i]);
    out[a + 1] = Math.max(out[a + 1], pos[i]);
  }
  return out;
}

describe('The wardrobe', () => {
  it('keeps the outline of every style in the distance', () => {
    for (const [slot, styles] of [['hair', HAIR], ['hat', HATS], ['prop', PROPS]] as const) {
      const [, rings] = SLOT_GRID[slot][2];
      for (const [name, make] of Object.entries(styles)) {
        const whole = new Shape(FAR);
        make(whole, false);
        const thin = new Shape(FAR);
        make(thin, false);
        thin.thin(rings);
        expect(thin.rings.length, `${slot} ${name}`).toBeLessThanOrEqual(rings);
        if (MISSED.has(name)) continue;
        const a = reach(whole), b = reach(thin);
        for (let i = 0; i < 6; i++) expect(Math.abs(a[i] - b[i]), `${slot} ${name}, side ${i}`).toBeLessThan(0.045);
      }
    }
  });

  it('dresses a figure in about half of what somebody across the street is made of', () => {
    const triangles = (g: { index: { count: number } | null }) => g.index!.count / 3;
    expect(triangles(figureGeometry(1))).toBeLessThan(0.6 * triangles(personGeometry(false, 1)));
  });
});
