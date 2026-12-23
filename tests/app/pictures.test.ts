/** The pictures that are kept: each front page with its own, and the player's newest photographs. */
import { describe, expect, it } from 'vitest';
import { MOST_PHOTOS, Pictures, type Drawer } from '../../src/app/pictures';

const jpeg = (text: string) => new Blob([text], { type: 'image/jpeg' });

function drawer(): Drawer & { kept: Map<string, Blob> } {
  const kept = new Map<string, Blob>();
  return {
    kept,
    all: async () => [...kept],
    put: async (k, b) => void kept.set(k, b),
    remove: async (k) => void kept.delete(k),
  };
}
const PIZZA = { id: 'pizza', chapter: 2, headline: 'Pizza', subhead: 'Hot' };
const HAT = { id: 'hat', chapter: 3, headline: 'Hat', subhead: 'Tall' };

describe('Pictures', () => {
  it('prints a front page with its own picture, and without one when nobody took any', async () => {
    const p = new Pictures(drawer());
    await p.keep('front:pizza', jpeg('a'));
    const [pizza, hat] = p.clippings([PIZZA, HAT]);
    expect(pizza).toMatchObject({ ...PIZZA, picture: expect.stringMatching(/^blob:/) });
    expect(hat.picture).toBeNull();
  });

  it('are there the next time', async () => {
    const d = drawer();
    await new Pictures(d).keep('front:pizza', jpeg('a'));
    const later = new Pictures(d);
    expect(later.clippings([PIZZA])[0].picture).toBeNull();
    await later.load();
    expect(later.clippings([PIZZA])[0].picture).toMatch(/^blob:/);
  });

  it('replace the one before, and photographs come newest first', async () => {
    const d = drawer();
    const p = new Pictures(d);
    await p.keep('front:pizza', jpeg('a'));
    const before = p.clippings([PIZZA])[0].picture;
    await p.keep('front:pizza', jpeg('b'));
    expect(p.clippings([PIZZA])[0].picture).not.toBe(before);
    expect(d.kept.size).toBe(1);
    for (const t of [100, 300, 200]) await p.keep(`photo:${t}`, jpeg(String(t)));
    expect(p.photos().map((x) => x.at)).toEqual([300, 200, 100]);
    await p.forget('photo:300');
    expect(p.photos().map((x) => x.at)).toEqual([200, 100]);
    expect(d.kept.has('photo:300')).toBe(false);
    expect(MOST_PHOTOS).toBeGreaterThan(5);
  });

  it('do without a database, or with one that is broken', async () => {
    const none = new Pictures(null);
    await none.load();
    await none.keep('front:hat', jpeg('a'));
    expect(none.clippings([HAT])[0].picture).toMatch(/^blob:/);
    const broken = new Pictures({ all: () => Promise.reject(new Error('full')), put: () => Promise.reject(new Error('full')), remove: () => Promise.reject(new Error('full')) });
    await broken.load();
    await broken.keep('front:hat', jpeg('a'));
    await broken.forget('front:hat');
    expect(broken.clippings([HAT])[0].picture).toBeNull();
  });
});
