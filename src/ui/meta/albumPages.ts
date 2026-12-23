/**
 * How the album is bound: which page holds what. Pages come in pairs (a spread is what lies open), so
 * the count is always even; the numbers begin on a left page, and a page that would be empty says so.
 */
export type AlbumPage =
  | { kind: 'owner' }
  | { kind: 'stickers'; from: number; to: number }
  | { kind: 'stats'; from: number; to: number }
  | { kind: 'blank'; which: number };

export function albumPages(stickers: number, stats: number, perPage: number, rows: number): AlbumPage[] {
  const pages: AlbumPage[] = [{ kind: 'owner' }];
  let blanks = 0;
  const even = () => {
    if (pages.length % 2) pages.push({ kind: 'blank', which: blanks++ });
  };
  for (let i = 0; i < stickers; i += perPage) pages.push({ kind: 'stickers', from: i, to: Math.min(stickers, i + perPage) });
  if (stats > 0) even();
  for (let i = 0; i < stats; i += rows) pages.push({ kind: 'stats', from: i, to: Math.min(stats, i + rows) });
  even();
  return pages;
}

/** Which spread (0, 1, …) shows sticker number `n`. */
export const spreadOfSticker = (n: number, perPage: number): number => Math.floor((1 + Math.floor(n / perPage)) / 2);

/** The first spread with numbers on it, or −1. */
export const spreadOfStats = (pages: readonly AlbumPage[]): number => {
  const i = pages.findIndex((p) => p.kind === 'stats');
  return i < 0 ? -1 : Math.floor(i / 2);
};

/** Nobody sticks a sticker on straight: a little lean and a little off, the same every time. */
export function stuckAt(n: number): { turn: number; x: number; y: number } {
  const a = (n * 137.5) % 360;
  return { turn: Math.round(Math.sin(a) * 60) / 10, x: Math.round(Math.cos(a * 1.7) * 30) / 100, y: Math.round(Math.sin(a * 2.3) * 24) / 100 };
}
