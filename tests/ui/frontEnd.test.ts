import { describe, expect, it } from 'vitest';
import { FINE, FINISHED_FINE, MENU_FINE } from '../../src/ui/copy/fine';
import { TIPS } from '../../src/ui/copy/tips';
import type { Edges } from '../../src/ui/dom';
import { nearest } from '../../src/ui/nav';
import { roadPlace } from '../../src/ui/screens/results';

describe('the small print', () => {
  const lists: [string, readonly string[], number][] = [
    ['tips', TIPS, 78],
    ['the menu', MENU_FINE, 66],
    ['the finished menu', FINISHED_FINE, 66],
    ['the pages', Object.values(FINE), 78],
  ];

  it('has sixty tips', () => {
    expect(TIPS.length).toBeGreaterThanOrEqual(60);
  });

  it.each(lists)('is never the same joke twice: %s', (_name, list) => {
    expect(new Set(list.map((t) => t.toLowerCase())).size).toBe(list.length);
  });

  it.each(lists)('fits on its line: %s', (_name, list, most) => {
    for (const t of list) {
      expect(t.length, t).toBeLessThanOrEqual(most);
      expect(t.trim()).toBe(t);
      expect(t, 'the asterisk is added by whoever prints it').not.toMatch(/^\*/);
    }
  });

  it('is shown in an order that comes round to every tip', () => {
    // The loader steps by 23.
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    expect(gcd(TIPS.length, 23)).toBe(1);
  });
});

describe('moving the focus', () => {
  const box = (x: number, y: number, w = 40, h = 20): Edges => ({ x0: x, y0: y, x1: x + w, y1: y + h });

  it('goes to the neighbour on the same line before a closer one off it', () => {
    const list = [box(100, 0), box(50, 60), box(0, 100)];
    expect(nearest(box(0, 0), list, 'right')).toBe(0);
    expect(nearest(box(0, 0), list, 'down')).toBe(2);
  });

  it('crosses from a row of small things to a wide one', () => {
    const wide = box(0, 0, 300, 60);
    const row = [box(0, 100), box(60, 100), box(120, 100), box(180, 100)];
    for (const from of row) expect(nearest(from, [wide], 'up')).toBe(0);
  });

  it('stays where it is at the edge', () => {
    expect(nearest(box(0, 0), [box(100, 0)], 'left')).toBe(-1);
    expect(nearest(box(0, 0), [], 'right')).toBe(-1);
  });
});

describe('the road past the medals', () => {
  const times = { gold: 55, silver: 68, bronze: 85 };

  it('goes further the faster it went', () => {
    const at = [200, 90, 85, 76, 68, 60, 55, 50, 30].map((t) => roadPlace(t, times));
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThanOrEqual(at[i - 1]);
    expect(Math.min(...at)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...at)).toBeLessThanOrEqual(1);
  });

  it('stands at a medal for its exact time', () => {
    const [b, s, g] = [times.bronze, times.silver, times.gold].map((t) => roadPlace(t, times));
    expect(b).toBeLessThan(s);
    expect(s).toBeLessThan(g);
    expect(roadPlace(times.bronze + 0.01, times)).toBeLessThan(b);
  });
});
