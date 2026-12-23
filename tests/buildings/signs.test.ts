/** The city's signs: what they say, where they are on their atlas, and how they are dealt out. */
import { describe, expect, it } from 'vitest';
import { DISPLAYS, type Display } from '../../src/world/buildings/facade';
import { Rng } from '../../src/core/rng';
import { ATLAS_UNITS, PAD, SIGN_ATLAS, rectOf, type Cell } from '../../src/world/signs/atlas';
import { plainText } from '../../src/world/signs/board';
import { Deck, SignDecks, shuffled } from '../../src/world/signs/deck';
import { writable, writeLine } from '../../src/world/signs/font';
import { ADVERTS, BLADES, FAME_ADVERTS, FAME_NEWS, FAME_POSTERS, MURALS, NEEDLE_WORDS, NEON, NEWS, PLAQUES, POSTERS, ROOF_LETTERS, SHOPS } from '../../src/world/signs/jokes';
import { allWritable } from '../../src/world/signs/paint';

const repeated = (list: readonly string[]) => list.filter((s, i) => list.indexOf(s) !== i);

describe('what the signs say', () => {
  it('is a hundred and twenty shops and more, no two the same', () => {
    const all = SHOPS.map((s) => `${s.name}|${s.line ?? ''}`);
    expect(all.length).toBeGreaterThanOrEqual(120);
    expect(repeated(all)).toEqual([]);
    // The same name twice is a joke only where the second says so.
    expect(repeated(SHOPS.map((s) => s.name)).length).toBeLessThanOrEqual(3);
  });

  it('never repeats a billboard, a poster, a neon, a rooftop or the news', () => {
    const heads = [...ADVERTS, ...FAME_ADVERTS].map((a) => `${a.head.join(' ')}|${a.small ?? ''}`);
    expect(repeated(heads)).toEqual([]);
    expect(repeated([...POSTERS, ...FAME_POSTERS].map((p) => p.lines.join(' ')))).toEqual([]);
    for (const list of [NEON, ROOF_LETTERS, NEEDLE_WORDS, NEWS, FAME_NEWS, PLAQUES.map((p) => p.head)]) expect(repeated(list)).toEqual([]);
  });

  it('is short', () => {
    for (const s of SHOPS) {
      // One of them did not quite fit. That is the joke.
      if (s.trick !== 'cut') expect(s.name.length, s.name).toBeLessThanOrEqual(25);
      expect(s.line?.length ?? 0, s.line).toBeLessThanOrEqual(34);
    }
    for (const a of [...ADVERTS, ...FAME_ADVERTS]) for (const h of [...a.head, a.small ?? '']) expect(h.length, h).toBeLessThanOrEqual(26);
    for (const p of [...POSTERS, ...FAME_POSTERS]) for (const l of p.lines) expect(l.length, l).toBeLessThanOrEqual(14);
    for (const n of NEON) expect(n.length, n).toBeLessThanOrEqual(8);
  });

  it('can be written in the city’s own letters', () => {
    expect(allWritable()).toEqual([]);
    expect([...ROOF_LETTERS, ...NEEDLE_WORDS, ...NEWS, ...FAME_NEWS].filter((t) => !writable(t))).toEqual([]);
    // A headline may come with anything in it: what the screens cannot write, they leave out or put plainly.
    expect(writable(plainText('“Car” – élan, naïve… 100 % ☃'.toUpperCase()))).toBe(true);
  });

  it('takes more room the more it says', () => {
    expect(writeLine('HAT', 1).width).toBeGreaterThan(8);
    expect(writeLine('HATS', 1).width).toBeGreaterThan(writeLine('HAT', 1).width);
    expect(writeLine('', 1).strokes).toHaveLength(0);
  });

  it('has a sign for every window display, over the door and hanging out', () => {
    const known = new Set<string>(DISPLAYS);
    for (const s of [...SHOPS, ...BLADES]) for (const d of s.sells ?? []) expect(known.has(d), d).toBe(true);
    for (const d of DISPLAYS as readonly Display[]) {
      expect(SHOPS.filter((s) => s.sells?.includes(d)).length, d).toBeGreaterThanOrEqual(3);
      expect(BLADES.filter((b) => b.sells.includes(d)).length, d).toBeGreaterThanOrEqual(1);
    }
  });

  it('changes over to the car one for one', () => {
    expect(FAME_ADVERTS.length).toBe(ADVERTS.length);
    expect(FAME_POSTERS.length).toBe(POSTERS.length);
  });
});

describe('the atlas', () => {
  const lists: Record<string, readonly Cell[]> = {
    shops: SIGN_ATLAS.shops, adverts: SIGN_ATLAS.adverts, fameAdverts: SIGN_ATLAS.fameAdverts, posters: SIGN_ATLAS.posters, famePosters: SIGN_ATLAS.famePosters,
    blades: SIGN_ATLAS.blades, neon: SIGN_ATLAS.neon, murals: SIGN_ATLAS.murals, fameMurals: SIGN_ATLAS.fameMurals, plaques: SIGN_ATLAS.plaques,
    patterns: Object.values(SIGN_ATLAS.patterns), big: Object.values(SIGN_ATLAS.big),
  };
  const cells = Object.entries(lists).flatMap(([name, list]) => list.map((c, i) => ({ name: `${name} ${i}`, ...c })));

  it('has room for all of it, and nothing on anything else', () => {
    expect(SIGN_ATLAS.shops).toHaveLength(SHOPS.length);
    expect(SIGN_ATLAS.plaques).toHaveLength(PLAQUES.length);
    expect(SIGN_ATLAS.murals).toHaveLength(MURALS.length);
    const clash: string[] = [];
    cells.forEach((a, i) => {
      if (a.x < PAD || a.y < PAD || a.x + a.w + PAD > ATLAS_UNITS || a.y + a.h + PAD > ATLAS_UNITS) clash.push(`${a.name} is off the edge`);
      for (const b of cells.slice(i + 1)) {
        // Every cell with the paint that runs over its edge.
        if (a.x + a.w + 2 * PAD > b.x && b.x + b.w + 2 * PAD > a.x && a.y + a.h + 2 * PAD > b.y && b.y + b.h + 2 * PAD > a.y) clash.push(`${a.name} on ${b.name}`);
      }
    });
    expect(clash).toEqual([]);
  });

  it('keeps every famous twin one step under its original', () => {
    const { shift, board } = SIGN_ATLAS;
    const twins = [
      [SIGN_ATLAS.adverts, SIGN_ATLAS.fameAdverts, shift.advert], [SIGN_ATLAS.posters, SIGN_ATLAS.famePosters, shift.poster], [SIGN_ATLAS.murals.slice(0, 4), SIGN_ATLAS.fameMurals, shift.mural],
    ] as const;
    for (const [plain, famous, step] of twins) {
      famous.forEach((f, i) => {
        const a = rectOf(plain[i]), b = rectOf(f);
        expect(b[0]).toBeCloseTo(a[0], 9);
        expect(b[1] - a[1]).toBeCloseTo(step, 9);
        expect(b[3] - b[1]).toBeCloseTo(a[3] - a[1], 9);
      });
    }
    // What the shader finds a photograph's place on a billboard by.
    SIGN_ATLAS.adverts.forEach((c) => {
      const u = c.x / ATLAS_UNITS / board.w, v = (c.y / ATLAS_UNITS - board.y) / board.h;
      expect(u % 1).toBeCloseTo(PAD / ATLAS_UNITS / board.w, 6);
      expect(v % 1).toBeCloseTo(PAD / ATLAS_UNITS / board.h, 6);
    });
  });
});

describe('the decks', () => {
  it('tell every joke before they repeat one', () => {
    const deck = new Deck(shuffled(12, new Rng(3)));
    const first = Array.from({ length: 12 }, () => deck.deal());
    expect(new Set(first).size).toBe(12);
    expect(Array.from({ length: 12 }, () => deck.deal())).toEqual(first);
  });

  it('look for a card that will do, and lose none', () => {
    const deck = new Deck(shuffled(20, new Rng(4)));
    for (let i = 0; i < 40; i++) expect(deck.deal((c) => c % 3 === 0) % 3).toBe(0);
    expect(deck.size).toBe(20);
    // Nothing will do: the next one, then.
    expect(deck.deal(() => false)).toBeGreaterThanOrEqual(0);
    expect(new Set(Array.from({ length: 20 }, () => deck.deal())).size).toBe(20);
  });

  it('put a hat over hats and a warehouse on the quay', () => {
    const decks = new SignDecks(5150);
    for (const display of DISPLAYS as readonly Display[]) {
      const s = SHOPS[decks.shops.midtown.deal((i) => !!SHOPS[i].sells?.includes(display))];
      expect(s.sells, s.name).toContain(display);
    }
    const quay = Array.from({ length: 6 }, () => SHOPS[decks.shops.harbour.deal()]);
    expect(quay.every((s) => s.at?.includes('harbour'))).toBe(true);
    for (let i = 0; i < 130; i++) {
      const s = SHOPS[decks.shops.oldtown.deal()];
      expect(!s.at || s.at.includes('oldtown'), s.name).toBe(true);
    }
  });
});
