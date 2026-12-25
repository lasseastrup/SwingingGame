/**
 * What becomes of painted pictures when the graphics card goes (src/render/canvases.ts), with three.js and a card on
 * paper. What a browser's own graphics process takes with it when it dies is looked at in a browser: `KILL=pictures`
 * with tools/scripts/lost.mjs.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Atlas } from '../../src/life/kit/atlas';
import { PaintedTexture, noteWipe, upright, wipes } from '../../src/render/canvases';
import { paperCard, type PaperCard } from './paperCard';

/** A canvas, as far as three.js looks at one. */
const canvas = (width: number) => ({ width, height: width }) as HTMLCanvasElement;
const size = (width: number) => ({ width, height: width });

let card: PaperCard;
beforeEach(() => {
  // (three says it in the log when a card goes and comes.)
  vi.spyOn(console, 'log').mockImplementation(() => {});
  card = paperCard();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** As the game hears of it: told when it goes, and when it is back. */
function away(meanwhile = () => {}): void {
  card.lose();
  noteWipe();
  meanwhile();
  card.restore();
  noteWipe();
}

describe('a painted texture', () => {
  it('is handed over once, as it was given, and let go of', () => {
    const paint = vi.fn(() => canvas(7));
    const t = new PaintedTexture('signs', paint);
    card.renderer.initTexture(t);
    expect(card.pictures).toEqual([]);
    const given = canvas(64);
    t.give(given);
    card.renderer.initTexture(t);
    card.renderer.initTexture(t);
    expect(card.pictures).toEqual([size(64)]);
    expect(given.width).toBe(0);
    expect(paint).not.toHaveBeenCalled();
  });

  it('is painted once more for a card that has been away', () => {
    const t = new PaintedTexture('signs', () => canvas(7));
    t.give(canvas(64));
    card.renderer.initTexture(t);
    for (let i = 1; i < 3; i++) {
      away();
      card.renderer.initTexture(t);
      card.renderer.initTexture(t);
      expect(card.pictures).toEqual([size(64), ...Array.from({ length: i }, () => size(7))]);
    }
  });

  it('is not taken as it was given if the card went after it was begun, whenever that was', () => {
    const late = new PaintedTexture('given before', () => canvas(7));
    late.give(canvas(64));
    const since = wipes();
    const meanwhile = new PaintedTexture('given in between', () => canvas(8));
    away(() => meanwhile.give(canvas(64)));
    const after = new PaintedTexture('begun before, given after', () => canvas(9));
    after.give(canvas(64), since);
    for (const t of [late, meanwhile, after]) card.renderer.initTexture(t);
    expect(card.pictures).toEqual([size(7), size(8), size(9)]);
  });

  it('closes a bitmap, and gives back what nobody came for', () => {
    const bitmap = { ...size(64), close: vi.fn() };
    const t = new PaintedTexture('signs', () => canvas(7));
    t.give(bitmap);
    card.renderer.initTexture(t);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    const second = canvas(64);
    t.give(second);
    t.dispose();
    expect(second.width).toBe(0);
  });
});

describe('an atlas', () => {
  /** A page whose canvases are all brush and no paint. */
  const page = () => {
    const brush: Record<string, unknown> = {};
    for (const f of ['scale', 'save', 'restore', 'beginPath', 'rect', 'clip', 'translate']) brush[f] = () => {};
    vi.stubGlobal('document', {
      createElement: () => {
        const c = { width: 0, height: 0, getContext: () => ({ ...brush, canvas: c }) };
        return c;
      },
    });
  };
  const atlas = () => {
    const painted: string[] = [];
    const a = new Atlas(64, 'liveries', function* (at) {
      for (const what of ['taxi', 'bus', 'van']) {
        at.paint(0, 0, 8, 8, () => void painted.push(what));
        yield;
      }
    });
    return { a, painted };
  };

  it('is painted piece by piece, and all at once for a card that has lost it', () => {
    page();
    const { a, painted } = atlas();
    for (const _ of a.make()) card.renderer.initTexture(a.texture);
    // Nothing of it goes to the card before it is finished.
    expect(card.pictures).toEqual([]);
    card.renderer.initTexture(a.texture);
    expect(card.pictures).toEqual([size(64)]);
    expect(painted).toEqual(['taxi', 'bus', 'van']);
    away();
    card.renderer.initTexture(a.texture);
    expect(card.pictures).toEqual([size(64), size(64)]);
    expect(painted).toEqual(['taxi', 'bus', 'van', 'taxi', 'bus', 'van']);
  });

  it('has nothing missing if the card went while it was being painted', () => {
    page();
    const { a, painted } = atlas();
    let n = 0;
    for (const _ of a.make()) if (++n === 2) away();
    card.renderer.initTexture(a.texture);
    expect(painted).toEqual(['taxi', 'bus', 'van', 'taxi', 'bus', 'van']);
    expect(card.pictures).toEqual([size(64)]);
  });
});

it('nobody hands the card a canvas in any other way', () => {
  const src = join(import.meta.dirname, '../../src');
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.[jt]s$/.test(f) && !/^(sandbox|ui.dev)/.test(f));
  expect(files.length).toBeGreaterThan(300);
  expect(files.filter((f) => /\bCanvasTexture\b/.test(readFileSync(join(src, f), 'utf8')))).toEqual([]);
});

it('the rows of a picture that is read back are put the right way up', () => {
  const rows = Uint8Array.from({ length: 2 * 3 * 4 }, (_, i) => i);
  expect([...upright(rows, 2, 3)]).toEqual([...rows.slice(16), ...rows.slice(8, 16), ...rows.slice(0, 8)]);
});
