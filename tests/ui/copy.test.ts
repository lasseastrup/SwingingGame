import { describe, expect, it } from 'vitest';
import { CALLING, STILL_THERE } from '../../src/ui/copy/calls';
import { CAPTIONS, EARS, FILLER, pickFiller } from '../../src/ui/copy/paper';
import { balance, fitText } from '../../src/ui/fit';

/** Our own type is about this wide: good enough to know what will fit. */
const wide = (s: string) => s.length * 0.56;

const unique = (list: readonly string[]) => new Set(list.map((s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())).size === list.length;

describe('The Handover', () => {
  it('has thirty other things to say, all different and all short enough for the column', () => {
    expect(FILLER.length).toBeGreaterThanOrEqual(30);
    expect(unique(FILLER.map((f) => f.head))).toBe(true);
    expect(unique(FILLER.map((f) => f.body))).toBe(true);
    for (const f of FILLER) {
      expect(f.head.length, f.head).toBeLessThanOrEqual(18);
      expect(f.body.length, f.body).toBeLessThanOrEqual(72);
    }
    for (const c of CAPTIONS) expect(c.length, c).toBeLessThanOrEqual(64);
    for (const [a, b] of EARS) expect(Math.max(a.length, b.length)).toBeLessThanOrEqual(42);
    for (const c of [...Object.values(CALLING).map((c) => c!.about), ...STILL_THERE]) expect(c.length, c).toBeLessThanOrEqual(36);
  });

  it('never prints the same item twice on a page, and the same page twice for the same edition', () => {
    for (const title of ['CAR WITH PIZZA?', 'CAR WITH HAT?', 'CAR.'])
      for (let edition = 0; edition < 40; edition++) {
        const page = pickFiller(title, edition, 3);
        expect(new Set(page).size).toBe(3);
        expect(pickFiller(title, edition, 3)).toEqual(page);
      }
  });
});

describe('setting type', () => {
  it('breaks lines evenly', () => {
    expect(balance('one', 3, wide)).toEqual(['one']);
    expect(balance('', 2, wide)).toEqual(['']);
    const lines = balance('Mayor gives speech, hands do most of it', 2, wide);
    expect(lines).toEqual(['Mayor gives speech,', 'hands do most of it']);
    expect(balance('a bb ccc dddd eeeee ffffff', 3, wide).join(' ')).toBe('a bb ccc dddd eeeee ffffff');
  });

  it('finds the largest size that fits its box', () => {
    const box = { w: 54, h: 8 };
    for (const text of ['PIZZA ARRIVES BEFORE ORDER', 'CAR HAS ARMS, SAY ALL', 'X', 'MOON GIVEN HAND, THEN OTHER HAND, THEN CITY GIVEN A LONG QUIET THINK']) {
      const f = fitText(text, box, { max: 6, leading: 1, lines: 2 }, wide);
      expect(f.lines.join(' ')).toBe(text);
      expect(f.size).toBeGreaterThan(1.4);
      expect(f.size).toBeLessThanOrEqual(6);
      expect(Math.max(...f.lines.map(wide)) * f.size).toBeLessThanOrEqual(box.w + 1e-6);
      expect(f.lines.length * f.size).toBeLessThanOrEqual(box.h + 1e-6);
    }
  });
});
