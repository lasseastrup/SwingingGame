import { describe, expect, it } from 'vitest';
import { CALLING, STILL_THERE } from '../../src/ui/copy/calls';
import { CAPTIONS, EARS, FILLER, pickFiller } from '../../src/ui/copy/paper';
import { balance, fitText, linesAt } from '../../src/ui/fit';
import { otherNews } from '../../src/ui/story/frontPage';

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

describe('what else there is in the paper', () => {
  /** An item's height in the column, by the same rules as the style sheet (em). */
  const height = (body: string) => 2.133 + 1.485 * linesAt(body, 14.6 / 1.16, (s) => s.length * 0.5);

  it('fills the column beside the photograph and never runs off the page', () => {
    for (const title of ['MAYOR SPEAKS SENSE AT LAST', 'CAR BEATS CAR', 'PIZZA ARRIVES HOT', 'MOON', 'DEPARTMENT CLAMPS SELF'])
      for (let high = 11; high < 20; high += 0.7) {
        const items = otherNews(title, high);
        const all = items.reduce((sum, f) => sum + height(f.body), 0) + 1.72 * (items.length - 1);
        expect(all).toBeLessThanOrEqual(high);
        expect(items.length).toBeGreaterThanOrEqual(1);
        expect(items.length).toBeLessThanOrEqual(3);
        expect(new Set(items).size).toBe(items.length);
        expect(otherNews(title, high)).toEqual(items);
      }
  });

  it('has more than one item for every headline as soon as there is room for two', () => {
    for (let i = 0; i < 60; i++) expect(otherNews(`HEADLINE NUMBER ${i}`, 14).length).toBeGreaterThanOrEqual(2);
  });
});

describe('setting type', () => {
  it('counts lines as the browser breaks them', () => {
    const one = (s: string) => s.length;
    expect(linesAt('', 10, one)).toBe(1);
    expect(linesAt('aaaa bbbb cc', 9, one)).toBe(2);
    expect(linesAt('aaaa bbbb cc', 12, one)).toBe(1);
    expect(linesAt('aaaaaaaaaaaaaaaa b', 9, one)).toBe(2);
  });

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
