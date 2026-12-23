import { describe, expect, it } from 'vitest';
import type { CosmeticSlot } from '../../src/contracts/cosmetics';
import type { GarageEntry } from '../../src/contracts/meta';
import { CATALOGUE } from '../../src/meta/catalogue';
import { drawnItems, itemArt } from '../../src/ui/art/items';
import { SLOTS, tagOf } from '../../src/ui/meta/garage';

const entry = (over: Partial<GarageEntry>, i = 1): GarageEntry => ({ item: CATALOGUE[i], owned: false, equipped: false, affordable: false, hint: null, ...over });

describe('the garage', () => {
  it('has a picture of everything in the catalogue, and of nothing else', () => {
    const slots = [...new Set(CATALOGUE.map((c) => c.slot))] as CosmeticSlot[];
    for (const slot of slots) {
      const listed = CATALOGUE.filter((c) => c.slot === slot).map((c) => c.id).sort();
      expect([...drawnItems(slot)].sort(), slot).toEqual(listed);
      for (const id of listed) expect(itemArt(slot, id).length, `${slot}:${id}`).toBeGreaterThan(0);
    }
  });

  it('has a tab for every slot', () => {
    expect(SLOTS.map((s) => s.slot).sort()).toEqual([...new Set(CATALOGUE.map((c) => c.slot))].sort());
  });

  it('says on the card how each thing is had', () => {
    const priced = CATALOGUE.find((c) => c.source.by === 'bolts')!;
    const story = CATALOGUE.find((c) => c.source.by === 'mission')!;
    expect(tagOf({ ...entry({}), item: priced }).kind).toBe('price');
    expect(tagOf({ ...entry({}), item: story }).kind).toBe('deed');
    expect(tagOf({ ...entry({ owned: true }), item: priced }).kind).toBe('own');
    expect(tagOf({ ...entry({ owned: true, equipped: true }), item: priced }).kind).toBe('on');
  });

  it('keeps every tag short enough for its pill', () => {
    for (const item of CATALOGUE) expect(tagOf({ ...entry({}), item }).text.length, item.id).toBeLessThanOrEqual(10);
  });

  it('closes every *emphasis* a joke opens, or half the line would stand upright', () => {
    for (const c of CATALOGUE) expect(c.blurb.split('*').length % 2, c.blurb).toBe(1);
  });
});
