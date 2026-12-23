import { describe, expect, it } from 'vitest';
import { DEFAULT_LOADOUT, type CosmeticSlot } from '../../src/contracts/cosmetics';
import { CATALOGUE, findItem, itemKey, knownLoadout } from '../../src/meta/catalogue';

describe('the accessories catalogue', () => {
  it('has unique keys, names and copy for everything', () => {
    const keys = CATALOGUE.map((i) => itemKey(i.slot, i.id));
    expect(new Set(keys).size).toBe(keys.length);
    const names = CATALOGUE.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
    for (const i of CATALOGUE) {
      expect(i.blurb.length, i.name).toBeGreaterThan(3);
      expect(i.blurb.length, i.name).toBeLessThan(90);
      if (i.source.by === 'bolts') expect(i.source.price).toBeGreaterThan(0);
    }
  });

  it('starts the car off in the brochure’s defaults', () => {
    for (const slot of Object.keys(DEFAULT_LOADOUT) as CosmeticSlot[]) {
      expect(findItem(slot, DEFAULT_LOADOUT[slot])?.source).toEqual({ by: 'start' });
      expect(CATALOGUE.filter((i) => i.slot === slot && i.source.by === 'start')).toHaveLength(1);
    }
  });

  it('puts unknown ids back to the default', () => {
    const l = knownLoadout({ ...DEFAULT_LOADOUT, hat: 'cone', paint: 'tartan' as never });
    expect(l).toEqual({ ...DEFAULT_LOADOUT, hat: 'cone' });
  });
});
