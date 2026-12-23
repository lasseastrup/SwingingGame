import { describe, expect, it } from 'vitest';
import { newProgress } from '../../src/contracts/game';
import { factsOf, newStickers, STICKERS, stickerView } from '../../src/meta/stickers';
import { MISSIONS } from '../../src/story/missions';
import { STICKER_GLYPHS } from '../../src/ui/art/stickers';

describe('The sticker album', () => {
  it('has a picture and an id of its own for every sticker', () => {
    expect(STICKERS.length).toBeGreaterThan(95);
    expect(new Set(STICKERS.map((s) => s.id)).size).toBe(STICKERS.length);
    expect(new Set(STICKERS.map((s) => s.name)).size).toBe(STICKERS.length);
    for (const s of STICKERS) expect(STICKER_GLYPHS, s.id).toContain(s.art);
  });

  it('has one for every mission', () => {
    for (const m of MISSIONS) {
      const p = newProgress();
      p.story.done.push(m.id);
      expect(newStickers(p, 0).length, m.id).toBe(1);
    }
  });

  it('gives a new car nothing, and each sticker once', () => {
    const p = newProgress();
    expect(newStickers(p, 0)).toEqual([]);
    p.stats.fives = 12;
    expect(newStickers(p, 0).map((s) => s.id)).toEqual(['five', 'fiveTen']);
    expect(newStickers(p, 0)).toEqual([]);
  });

  it('can all be earned', () => {
    const p = newProgress();
    const stats = new Proxy({} as Record<string, number>, { get: () => 1e9 });
    p.stats = stats;
    p.story.opened = true;
    p.story.done = MISSIONS.map((m) => m.id);
    p.medals = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`c${i}`, 'gold' as const]));
    const many = Array.from({ length: 150 }, (_, i) => i);
    p.gloves = { 1: many };
    p.sparks = { 1: many };
    p.owned = ['gloves:gold', ...many.map(String)];
    p.loadout = { paint: 'gold', gloves: 'gold', hat: 'cone', eyes: 'googly', wheels: 'gold', trail: 'pizza', horn: 'moo', engine: 'kazoo' };
    // Except for keeping one’s hands to oneself, with everything swung there was to swing.
    p.stats = new Proxy({} as Record<string, number>, { get: (_t, k) => (k === 'swung' ? 1e6 : 1e9) });
    expect(newStickers(p, 8).length).toBe(STICKERS.length);
  });

  it('keeps a secret until it is out', () => {
    const p = newProgress();
    const cat = STICKERS.find((s) => s.id === 'cat')!;
    expect(stickerView(cat, p, factsOf(p, 0))).toMatchObject({ name: '???', hint: cat.riddle, earned: false });
    p.stats['five.cat'] = 1;
    newStickers(p, 0);
    expect(stickerView(cat, p, factsOf(p, 0))).toMatchObject({ name: cat.name, hint: cat.hint, earned: true, progress: 1 });
  });
});
