import { describe, expect, it } from 'vitest';
import { mix, placeSvg, STICKER_GLYPHS, stickerSvg } from '../../src/ui/art/stickers';

const balanced = (svg: string) => (svg.match(/<g[ >]/g) ?? []).length === (svg.match(/<\/g>/g) ?? []).length;

describe('the stickers', () => {
  it('has well over sixty things to put on one, each of them once', () => {
    expect(STICKER_GLYPHS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(STICKER_GLYPHS).size).toBe(STICKER_GLYPHS.length);
  });

  it('draws every one, stuck, on foil and as an empty place, with nothing broken in it', () => {
    for (const art of STICKER_GLYPHS) {
      for (const svg of [stickerSvg({ art, colour: '#ff6b57' }), stickerSvg({ art, colour: '#ff6b57', rare: true }, { shadow: '#000000' }), placeSvg({ art, colour: '#ff6b57' }, '#eee', '#ccc')]) {
        expect(svg, art).not.toMatch(/NaN|undefined|Infinity/);
        expect(svg.startsWith('<svg'), art).toBe(true);
        expect(balanced(svg), art).toBe(true);
      }
    }
  });

  it('makes a letter of what it does not know, and never markup', () => {
    const svg = stickerSvg({ art: 'A', colour: '#19c6b5' });
    expect(svg.length).toBeGreaterThan(400);
    expect(stickerSvg({ art: '<script>', colour: '"><b>' })).not.toMatch(/<script|<b>/);
  });

  it('gives two foils on one page a gradient each', () => {
    const id = (s: string) => /id="(foil\d+)"/.exec(s)![1];
    expect(id(stickerSvg({ art: 'cow', colour: '#ffffff', rare: true }))).not.toBe(id(stickerSvg({ art: 'cow', colour: '#ffffff', rare: true })));
  });

  it('mixes colours', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mix('#ff6b57', '#ffffff', 0)).toBe('#ff6b57');
  });
});
