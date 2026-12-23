import { describe, expect, it } from 'vitest';
import { titleLockup } from '../../src/ui/title/layout';
import { TITLE, titleTiming } from '../../src/ui/title/timing';
import { TITLE_WORD_AT } from '../../src/contracts/story';
import { findGag, GAG_WORDS } from '../../src/ui/title/gags';
import { layoutWord } from '../../src/ui/lettering/word';
import { glyphFor } from '../../src/ui/lettering/glyphs';
import { sample } from '../../src/ui/motion';

const WORDS = ['ARMS?', 'PIZZA?', 'HAT?', 'LEGS?', 'LEGS.', 'TICKET?', 'COW?', 'DISGUISE?', 'FRIENDS?', 'WHEELS?', 'MOON?', 'CAR.', 'A VERY LONG AFTERNOON?'];
const SCREENS: [number, number][] = [[667, 375], [844 - 94, 390], [932 - 118, 430], [1024, 768], [1280, 640], [1920, 1080]];

describe('title cards', () => {
  it('fits every title on every screen, large enough to read', () => {
    for (const [w, h] of SCREENS) {
      for (const word of WORDS) {
        const l = titleLockup('CAR WITH', word, w, h);
        expect(l.width, `${word} at ${w}×${h}`).toBeLessThanOrEqual(w * 0.9);
        expect(l.height, `${word} at ${w}×${h}`).toBeLessThanOrEqual(h * 0.76);
        expect(l.word!.size).toBeGreaterThan(24);
        // The two lines never swap importance, and never collide.
        expect(l.lead!.size).toBeLessThan(l.word!.size);
        expect(l.word!.y - l.word!.size * 0.3).toBeGreaterThan(l.lead!.y);
      }
    }
  });

  it('stands alone with only one line', () => {
    const quiet = titleLockup('', 'CAR.', 750, 390);
    expect(quiet.lead).toBeNull();
    expect(quiet.word!.size).toBeGreaterThan(80);
  });

  it('lands at the same moments whatever the word, so a voice can be cut to it', () => {
    expect(TITLE.word).toBe(TITLE_WORD_AT);
    for (const word of ['HAT?', 'DISGUISE?', 'LEGS.']) {
      const t = titleTiming({ lead: 'CAR WITH', word, seconds: 4 });
      expect(t.lead).toBe(TITLE.lead);
      expect(t.word).toBe(TITLE.word);
      expect(t.mark).toBeGreaterThan(t.word);
      expect(t.out).toBeGreaterThan(t.word + 1);
      expect(t.end).toBe(4);
    }
    // A short card keeps the order of things.
    const short = titleTiming({ lead: 'CAR WITH', word: 'HAT?', seconds: 1.8 });
    expect(short.lead!).toBeLessThan(short.word);
    expect(short.word).toBeLessThan(short.out);
  });

  it('drops the question mark in order, however little time it is given', () => {
    for (const seconds of [6, 7.5, 9, 12]) {
      const d = titleTiming({ lead: 'CAR WITH', word: 'ARMS?', seconds, dropQuestion: 3 }).drop!;
      const order = [d.loose, d.slip, d.gone, d.thud, d.stop, d.proud];
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(d.loose).toBe(3);
      expect(d.stop).toBeLessThan(seconds);
    }
    expect(titleTiming({ lead: 'CAR WITH', word: 'ARMS.', seconds: 6, dropQuestion: 3 }).drop).toBeNull();
  });

  it('has a gag for every mission, and none for a sentence that is sure of itself', () => {
    for (const w of GAG_WORDS) expect(findGag(w), w).not.toBeNull();
    expect(findGag('CAR.')).toBeNull();
    expect(findGag('SOUP?')).toBeNull();
  });
});

describe('lettering', () => {
  it('can set everything the game says', () => {
    const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?\'"’‘“”-–—:;…·&%×+/()#@£°éñü→←↑↓';
    for (const ch of all) expect(glyphFor(ch), ch).not.toBeNull();
  });

  it('sets letters left to right, and spaces between words', () => {
    const { letters, width } = layoutWord('CAR WITH');
    expect(letters.map((l) => l.ch).join('')).toBe('CARWITH');
    expect(letters.map((l) => l.word)).toEqual([0, 0, 0, 1, 1, 1, 1]);
    for (let i = 1; i < letters.length; i++) expect(letters[i].x).toBeGreaterThan(letters[i - 1].x);
    expect(width).toBeCloseTo(letters[6].x + letters[6].glyph.w);
    expect(layoutWord('A☃B').letters).toHaveLength(2);
  });
});

describe('baked motion', () => {
  it('keeps the ends exactly and leaves out what lies on a straight line', () => {
    const { frames, duration } = sample((t, p) => void (p.x = t), 2);
    expect(duration).toBe(2000);
    expect(frames).toHaveLength(2);
    expect(frames[0].offset).toBe(0);
    expect(frames[1].offset).toBe(1);
    expect(frames[1].transform).toContain('translate(2em');
  });

  it('keeps a jump sharp', () => {
    const { frames } = sample((t, p) => void (p.o = t < 1 ? 0 : 1), 2);
    const before = frames.filter((f) => f.opacity === 0);
    const after = frames.filter((f) => f.opacity === 1);
    expect(after[0].offset - before[before.length - 1].offset).toBeLessThan(0.02);
  });
});
