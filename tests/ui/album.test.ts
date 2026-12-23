import { describe, expect, it } from 'vitest';
import { STICKERS } from '../../src/meta/stickers';
import { MISSIONS } from '../../src/story/missions';
import { BLANK_PAGES, CHAPTERS, CUTTINGS, OWNER, PAGE_HEADS, SMALL_ADS, SNAPS } from '../../src/ui/copy/album';
import { fakeAlbum } from '../../src/ui/dev/fakeStickers';
import { STICKER_GLYPHS } from '../../src/ui/art/stickers';
import { GLYPHS } from '../../src/ui/lettering/glyphs';
import { albumPages, CHART_ROWS, chaptersOf, CUTTING, cuttingAt, PAPER, SNAP, snapAt, spreadOf, spreadOfStats, spreadOfSticker, stuckAt, tornPath, type AlbumPage, type Taped } from '../../src/ui/meta/albumPages';
import { cuttingHead, snapLines } from '../../src/ui/meta/scraps';
import { MemoryStore, Preferences } from '../../src/ui/storage';

const ranges = (pages: AlbumPage[], kind: 'stickers' | 'stats' | 'cuttings' | 'photos') => pages.flatMap((p) => (p.kind === kind ? Array.from({ length: p.to - p.from }, (_, i) => p.from + i) : []));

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
    expect(shares(16, 12)).toEqual([10, 6]);
    expect(shares(18, 12)).toEqual([12, 6]);
    expect(shares(18, 14)).toEqual([10, 8]);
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

  it('has the paper and the photographs behind the stickers, each once and in order', () => {
    for (const [cuttings, photos] of [[0, 0], [1, 0], [0, 1], [3, 5], [10, 24]]) {
      for (const [a, b] of [[2, 4], [3, 6]]) {
        const pages = albumPages(14, chaptersOf(Array.from({ length: 14 }, (_, i) => ({ page: i < 7 ? 'a' : 'b' }))), 5, 6, 8, { cuttings, photos, cuttingsToAPage: a, photosToAPage: b });
        const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);
        expect(ranges(pages, 'cuttings')).toEqual(upTo(cuttings));
        expect(ranges(pages, 'photos')).toEqual(upTo(photos));
        expect(pages.length % 2).toBe(0);
        const kinds = pages.map((p) => p.kind).filter((k, i, all) => k !== 'blank' && k !== all[i - 1]);
        expect(kinds).toEqual(['owner', 'contents', 'stickers', ...(cuttings ? ['cuttings'] : []), 'photos', 'stats']);
        expect(spreadOf(pages, 'cuttings') < 0).toBe(cuttings === 0);
        for (let n = 0; n < photos; n++) {
          const at = spreadOf(pages, 'photos', n) * 2;
          expect([pages[at], pages[at + 1]].some((p) => p.kind === 'photos' && n >= p.from && n < p.to)).toBe(true);
        }
      }
    }
  });

  it('tapes them on inside the page, off its corners, and one beside the other', () => {
    const box = (t: Taped, size: { w: number; h: number }) => {
      const a = (Math.abs(t.turn) * Math.PI) / 180;
      const w = size.w * Math.cos(a) + size.h * Math.sin(a);
      const h = size.w * Math.sin(a) + size.h * Math.cos(a);
      const [x, y] = [t.x + size.w / 2, t.y + size.h / 2];
      return { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 };
    };
    for (const tall of [false, true]) {
      const height = tall ? PAPER.tall : PAPER.h;
      for (let page = 0; page < 12; page++) {
        const side = page % 2 ? 'r' : 'l';
        const [a, b] = tall ? [3, 6] : [2, 4];
        const cuttings = Array.from({ length: a }, (_, i) => box(cuttingAt(i, page * a + i, side, tall), CUTTING));
        const snaps = Array.from({ length: b }, (_, i) => box(snapAt(i, page * b + i, tall), SNAP));
        for (const c of [...cuttings, ...snaps]) {
          expect(c.l).toBeGreaterThan(0.4);
          expect(c.r).toBeLessThan(PAPER.w - 0.2);
          expect(c.t).toBeGreaterThan(3.3);
          expect(c.b).toBeLessThan(height - 1.6);
        }
        // The corner by which the page is turned stays free.
        const last = cuttings[a - 1];
        if (side === 'l') expect(last.l).toBeGreaterThan(4.4);
        else expect(last.r).toBeLessThan(PAPER.w - 4.4);
        for (let i = 1; i < a; i++) expect(cuttings[i].t).toBeGreaterThan(cuttings[i - 1].b - 1.4);
        for (let i = 0; i < b; i++) {
          if (i % 2) expect(snaps[i].l).toBeGreaterThan(snaps[i - 1].r - 0.6);
          if (i > 1) expect(snaps[i].t).toBeGreaterThan(snaps[i - 2].b - 0.6);
        }
      }
    }
  });

  it('tears a different edge every time, and the same one again', () => {
    const edges = Array.from({ length: 12 }, (_, i) => tornPath(290, 142, i));
    expect(new Set(edges).size).toBe(12);
    expect(tornPath(290, 142, 3)).toBe(edges[3]);
    for (const d of edges) {
      const n = d.match(/-?[\d.]+/g)!.map(Number);
      n.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(-1);
        expect(v).toBeLessThanOrEqual((i % 2 ? 142 : 290) + 1);
      });
    }
  });

  it('knows by which stickers the chapters begin', () => {
    const ids = STICKERS.map((s) => s.id);
    const starts = Object.keys(CHAPTERS).map((id) => ids.indexOf(id));
    expect(starts[0]).toBe(0);
    for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThan(starts[i - 1]);
    for (const name of Object.values(CHAPTERS)) expect(name.length, name).toBeLessThanOrEqual(31);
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
    for (const line of [...PAGE_HEADS, ...CUTTINGS.heads, ...SNAPS.heads, OWNER.figures, ...SMALL_ADS.map((a) => a.line)]) expect(line.length, line).toBeLessThanOrEqual(44);
    expect(new Set(SMALL_ADS.map((a) => a.title)).size).toBe(SMALL_ADS.length);
    expect(BLANK_PAGES.length).toBeGreaterThanOrEqual(2);
    expect(OWNER.pie.slices.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1, 5);
  });

  it('has a picture and the room for every sticker the game gives out', () => {
    const { stickers } = fakeAlbum(2, 10, 0);
    expect(new Set(stickers.map((s) => s.name)).size).toBe(stickers.length);
    for (const s of stickers) {
      expect(STICKER_GLYPHS, s.name).toContain(s.art);
      expect(s.name.length, s.name).toBeLessThanOrEqual(34);
      expect(s.hint.length, s.hint).toBeLessThanOrEqual(64);
    }
  });
});

describe('what is taped in', () => {
  it('has a line of its own for every photograph, which stays when there are more', () => {
    const photos = Array.from({ length: 24 }, (_, i) => ({ id: String(i), picture: '', at: 1_790_000_000_000 - i * 7_345_000 }));
    const lines = snapLines(photos);
    expect(new Set(lines).size).toBe(24);
    expect(snapLines(photos.slice(5))).toEqual(lines.slice(5));
    const twins = photos.map((p) => ({ ...p, at: 5000 }));
    expect(new Set(snapLines(twins)).size).toBe(24);
  });

  it('writes nothing that the pen cannot, or that does not fit under a picture', () => {
    expect(new Set(SNAPS.lines).size).toBe(SNAPS.lines.length);
    expect(SNAPS.lines.length).toBeGreaterThanOrEqual(24);
    for (const line of [...SNAPS.lines, SNAPS.none.title, CUTTINGS.room]) for (const ch of line.toUpperCase()) if (ch !== ' ') expect(GLYPHS, `${ch} in “${line}”`).toHaveProperty([ch]);
    for (const line of SNAPS.lines) expect(line.length, line).toBeLessThanOrEqual(22);
  });

  it('has room on a cutting for every headline there is', () => {
    for (const m of MISSIONS) {
      const { size, lines, h } = cuttingHead(m.front.headline, m.front.subhead);
      expect(size, m.front.headline).toBeGreaterThan(1.3);
      expect(size * 0.98 * lines.length, m.front.headline).toBeLessThanOrEqual(h + 0.01);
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
