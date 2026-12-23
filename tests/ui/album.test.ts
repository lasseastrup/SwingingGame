import { describe, expect, it } from 'vitest';
import { BLANK_PAGES, OWNER, PAGE_HEADS, SMALL_ADS } from '../../src/ui/copy/album';
import { fakeAlbum } from '../../src/ui/dev/fakeStickers';
import { STICKER_GLYPHS } from '../../src/ui/art/stickers';
import { albumPages, CHART_ROWS, chaptersOf, spreadOfStats, spreadOfSticker, stuckAt, type AlbumPage } from '../../src/ui/meta/albumPages';
import { MemoryStore, Preferences } from '../../src/ui/storage';

const ranges = (pages: AlbumPage[], kind: 'stickers' | 'stats') => pages.flatMap((p) => (p.kind === kind ? Array.from({ length: p.to - p.from }, (_, i) => p.from + i) : []));

describe('how the album is bound', () => {
  it('shows every sticker and every number once, in order, whatever the counts', () => {
    for (const perPage of [6, 9]) {
      for (const stickers of [0, 1, 5, 6, 7, 30, 61, 126]) {
        for (const stats of [0, 1, 8, 9, 20]) {
          const pages = albumPages(stickers, [], stats, perPage, 8);
          expect(ranges(pages, 'stickers')).toEqual(Array.from({ length: stickers }, (_, i) => i));
          expect(ranges(pages, 'stats')).toEqual(Array.from({ length: stats }, (_, i) => i));
          expect(pages.length % 2, 'pages come in pairs').toBe(0);
          expect(pages[0].kind).toBe('owner');
          for (const p of pages) if (p.kind === 'stickers') expect(p.to - p.from).toBeLessThanOrEqual(perPage);
        }
      }
    }
  });

  it('opens at the spread a sticker is on', () => {
    const pages = albumPages(48, [], 14, 6, 8);
    for (let n = 0; n < 48; n++) {
      const at = spreadOfSticker(pages, n);
      const open = [pages[at * 2], pages[at * 2 + 1]];
      expect(open.some((p) => p.kind === 'stickers' && n >= p.from && n < p.to), String(n)).toBe(true);
    }
  });

  it('gives every chapter a page of its own to begin on, and lists them opposite the owner', () => {
    const stickers = ['a', 'a', 'a', 'a', 'a', 'a', 'a', 'b', 'c', 'c'].map((page) => ({ page }));
    const chapters = chaptersOf(stickers);
    expect(chapters).toEqual([{ name: 'a', from: 0, to: 7 }, { name: 'b', from: 7, to: 8 }, { name: 'c', from: 8, to: 10 }]);
    const pages = albumPages(stickers.length, chapters, 3, 6, 8);
    expect(pages.map((p) => p.kind)).toEqual(['owner', 'contents', 'stickers', 'stickers', 'stickers', 'stickers', 'stats', 'blank']);
    expect(ranges(pages, 'stickers')).toEqual(stickers.map((_, i) => i));
    expect(pages.flatMap((p) => (p.kind === 'stickers' && p.first ? [p.chapter] : []))).toEqual([0, 1, 2]);
    expect(spreadOfSticker(pages, 7)).toBe(2);
  });

  it('shares the numbers out evenly, and keeps room for the chart after them', () => {
    const shares = (stats: number, rows: number) => albumPages(6, [], stats, 6, rows).flatMap((p) => (p.kind === 'stats' ? [p.to - p.from] : []));
    expect(shares(16, 10)).toEqual([10, 6]);
    expect(shares(16, 13)).toEqual([8, 8]);
    expect(shares(13, 13)).toEqual([13]);
    for (let rows = 8; rows <= 14; rows++) for (let n = rows + 1; n <= 2 * rows - CHART_ROWS; n++) expect(shares(n, rows)[1], `${n} in ${rows}`).toBeLessThanOrEqual(rows - CHART_ROWS);
  });

  it('has no chapters unless every sticker says where it belongs', () => {
    expect(chaptersOf([{}, {}])).toEqual([]);
    expect(chaptersOf([{ page: 'a' }, {}])).toEqual([]);
    expect(albumPages(2, [], 0, 6, 8).map((p) => p.kind)).toEqual(['owner', 'stickers']);
  });

  it('begins the numbers on a left page', () => {
    for (const stickers of [3, 6, 12, 18, 40]) {
      const pages = albumPages(stickers, [], 5, 6, 8);
      expect(pages[spreadOfStats(pages) * 2].kind).toBe('stats');
    }
    expect(spreadOfStats(albumPages(10, [], 0, 6, 8))).toBe(-1);
  });

  it('sticks each on a little crooked, and never by much', () => {
    for (let n = 0; n < 130; n++) {
      const { turn, x, y } = stuckAt(n);
      expect(Math.abs(turn)).toBeLessThanOrEqual(6);
      expect(Math.hypot(x, y)).toBeLessThan(0.45);
      expect(stuckAt(n)).toEqual({ turn, x, y });
    }
  });

  it('has a different running head on every page, short enough to stand beside Back', () => {
    expect(new Set(PAGE_HEADS).size).toBe(PAGE_HEADS.length);
    for (const line of [...PAGE_HEADS, OWNER.figures, ...SMALL_ADS.map((a) => a.line)]) expect(line.length, line).toBeLessThanOrEqual(44);
    expect(new Set(SMALL_ADS.map((a) => a.title)).size).toBe(SMALL_ADS.length);
    expect(BLANK_PAGES.length).toBeGreaterThanOrEqual(2);
    expect(OWNER.pie.slices.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1, 5);
  });

  it('has a picture and the room for every sticker the game gives out', () => {
    const { stickers } = fakeAlbum(2);
    expect(new Set(stickers.map((s) => s.name)).size).toBe(stickers.length);
    for (const s of stickers) {
      expect(STICKER_GLYPHS, s.name).toContain(s.art);
      expect(s.name.length, s.name).toBeLessThanOrEqual(34);
      expect(s.hint.length, s.hint).toBeLessThanOrEqual(64);
    }
  });
});

describe('which stickers have been seen', () => {
  it('is remembered, and forgotten with everything else', () => {
    const store = new MemoryStore();
    const prefs = new Preferences(store);
    prefs.seeStickers(['cow', 'bus']);
    expect(new Preferences(store).hasSeenSticker('cow')).toBe(true);
    expect(new Preferences(store).hasSeenSticker('moon')).toBe(false);
    new Preferences(store).resetProgress();
    expect(new Preferences(store).hasSeenSticker('cow')).toBe(false);
  });

  it('survives rubbish in the store', () => {
    const store = new MemoryStore();
    store.setItem('pocketswing.album', '{"a":1}');
    expect(new Preferences(store).hasSeenSticker('a')).toBe(false);
  });
});
