/**
 * How the album is bound: which page holds what. Pages come in pairs (a spread is what lies open), so
 * the count is always even. Stickers that say which page of the album they belong to make chapters: each
 * begins on a page of its own, and the list of them faces the owner's page. The numbers begin on a left
 * page, and a page that would be empty says so.
 */
export type AlbumPage =
  | { kind: 'owner' }
  | { kind: 'contents' }
  | { kind: 'stickers'; from: number; to: number; /** Which chapter, or −1; and whether it begins here. */ chapter: number; first: boolean }
  | { kind: 'stats'; from: number; to: number }
  | { kind: 'blank'; which: number };

export interface Chapter {
  name: string;
  from: number;
  to: number;
}

/** Runs of stickers with the same `page`; none when the stickers do not say. */
export function chaptersOf(stickers: readonly { page?: string }[]): Chapter[] {
  const out: Chapter[] = [];
  stickers.forEach((s, i) => {
    const last = out[out.length - 1];
    if (s.page === undefined) return;
    if (last && last.name === s.page && last.to === i) last.to = i + 1;
    else out.push({ name: s.page, from: i, to: i + 1 });
  });
  // All of them or it is no use: a sticker without a page would be on none.
  return out.reduce((n, c) => n + c.to - c.from, 0) === stickers.length ? out : [];
}

/** How many rows of numbers the chart after them takes up. */
export const CHART_ROWS = 4;

export function albumPages(stickers: number, chapters: readonly Chapter[], stats: number, perPage: number, rows: number): AlbumPage[] {
  const pages: AlbumPage[] = [{ kind: 'owner' }];
  if (chapters.length) pages.push({ kind: 'contents' });
  let blanks = 0;
  const even = () => {
    if (pages.length % 2) pages.push({ kind: 'blank', which: blanks++ });
  };
  const runs = chapters.length ? chapters : [{ name: '', from: 0, to: stickers }];
  runs.forEach((c, n) => {
    for (let i = c.from; i < c.to; i += perPage) pages.push({ kind: 'stickers', from: i, to: Math.min(c.to, i + perPage), chapter: chapters.length ? n : -1, first: i === c.from });
  });
  if (stats > 0) even();
  for (let i = 0; i < stats; ) {
    const left = stats - i;
    // The last two pages share evenly, but for the room that the second one needs for its chart.
    const n = left > rows && left <= 2 * rows ? Math.min(rows, Math.max(Math.ceil(left / 2), left - (rows - CHART_ROWS))) : Math.min(left, rows);
    pages.push({ kind: 'stats', from: i, to: i + n });
    i += n;
  }
  even();
  return pages;
}

const spreadWhere = (pages: readonly AlbumPage[], is: (p: AlbumPage) => boolean): number => {
  const i = pages.findIndex(is);
  return i < 0 ? -1 : Math.floor(i / 2);
};

/** Which spread (0, 1, …) shows sticker number `n`. */
export const spreadOfSticker = (pages: readonly AlbumPage[], n: number): number => spreadWhere(pages, (p) => p.kind === 'stickers' && n >= p.from && n < p.to);

/** The first spread with numbers on it, or −1. */
export const spreadOfStats = (pages: readonly AlbumPage[]): number => spreadWhere(pages, (p) => p.kind === 'stats');

/** Nobody sticks a sticker on straight: a little lean and a little off, the same every time. */
export function stuckAt(n: number): { turn: number; x: number; y: number } {
  const a = (n * 137.5) % 360;
  return { turn: Math.round(Math.sin(a) * 60) / 10, x: Math.round(Math.cos(a * 1.7) * 30) / 100, y: Math.round(Math.sin(a * 2.3) * 24) / 100 };
}
