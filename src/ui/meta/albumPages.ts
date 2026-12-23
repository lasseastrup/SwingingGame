/**
 * How the album is bound: which page holds what. Pages come in pairs (a spread is what lies open), so
 * the count is always even. Stickers that say which page of the album they belong to make chapters: each
 * begins on a page of its own, and the list of them faces the owner's page. Behind the stickers come the
 * scraps, front pages out of the paper and the player's own photographs, and then the numbers, which
 * begin on a left page. A page that would be empty says so.
 */
export type AlbumPage =
  | { kind: 'owner' }
  | { kind: 'contents' }
  | { kind: 'stickers'; from: number; to: number; /** Which chapter, or −1; and whether it begins here. */ chapter: number; first: boolean }
  | { kind: 'cuttings'; from: number; to: number }
  /** Without any there is still a page, which waits for the first. */
  | { kind: 'photos'; from: number; to: number }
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
export const CHART_ROWS = 6;

/** What there is to bind in behind the stickers, and how much of it goes on a page. */
export interface Scrapbook {
  cuttings: number;
  photos: number;
  cuttingsToAPage: number;
  photosToAPage: number;
}

export function albumPages(stickers: number, chapters: readonly Chapter[], stats: number, perPage: number, rows: number, scraps?: Scrapbook): AlbumPage[] {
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
  if (scraps) {
    for (let i = 0; i < scraps.cuttings; i += scraps.cuttingsToAPage) pages.push({ kind: 'cuttings', from: i, to: Math.min(scraps.cuttings, i + scraps.cuttingsToAPage) });
    for (let i = 0; i === 0 || i < scraps.photos; i += scraps.photosToAPage) pages.push({ kind: 'photos', from: i, to: Math.min(scraps.photos, i + scraps.photosToAPage) });
  }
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

/** Which spread (0, 1, …) shows number `n` of something, or the first page of it; −1 when none does. */
export function spreadOf(pages: readonly AlbumPage[], kind: 'stickers' | 'cuttings' | 'photos' | 'stats', n?: number): number {
  const i = pages.findIndex((p) => p.kind === kind && (n === undefined || (n >= p.from && n < p.to)));
  return i < 0 ? -1 : Math.floor(i / 2);
}

export const spreadOfSticker = (pages: readonly AlbumPage[], n: number): number => spreadOf(pages, 'stickers', n);

/** The first spread with numbers on it, or −1. */
export const spreadOfStats = (pages: readonly AlbumPage[]): number => spreadOf(pages, 'stats');

/** Nobody sticks a sticker on straight: a little lean and a little off, the same every time. */
export function stuckAt(n: number): { turn: number; x: number; y: number } {
  const a = (n * 137.5) % 360;
  return { turn: Math.round(Math.sin(a) * 60) / 10, x: Math.round(Math.cos(a * 1.7) * 30) / 100, y: Math.round(Math.sin(a * 2.3) * 24) / 100 };
}

/** The page inside its board, a phone's and a tablet's (em); and the sizes of what is taped onto it. */
export const PAPER = { w: 36.1, h: 34.6, tall: 48.4 };
export const CUTTING = { w: 29, h: 14.2 };
export const SNAP = { w: 15.8, h: 12.2 };

export interface Taped {
  /** From the page's top left (em). */
  x: number;
  y: number;
  /** Degrees. */
  turn: number;
}

/**
 * Where cutting `i` of a page goes: one under the other, now to the left and now to the right, so that the
 * last one leaves the corner alone by which the page is turned.
 */
export function cuttingAt(i: number, n: number, side: 'l' | 'r', tall: boolean): Taped {
  const last = (tall ? 3 : 2) - 1;
  const right = ((last - i) % 2 === 0) === (side === 'l');
  return { x: right ? 5.5 : 1.6, y: 4.3 + i * 13.7, turn: (right ? 1 : -1) * (0.8 + Math.abs(stuckAt(n).turn) * 0.12) };
}

/** Where photograph `i` of a page goes: two in a row, none of them straight. */
export function snapAt(i: number, n: number, tall: boolean): Taped {
  const col = i % 2;
  const row = i >> 1;
  const s = stuckAt(n + 2);
  return { x: 1.7 + col * 17 + s.x * 1.4, y: 5.3 + row * (tall ? 13.7 : 13.2) + s.y * 1.4 + (col ? 0.3 : -0.1), turn: s.turn * 0.62 };
}

/**
 * The outline of something torn out of a paper, `w` by `h`: down one side and up the other in short
 * steps, never quite on the line. `inset` moves all of it inwards (the print ends before the paper does).
 */
export function tornPath(w: number, h: number, seed: number, inset = 0): string {
  const at = (i: number, salt: number) => {
    const v = Math.sin((i + 1) * 12.9898 + (salt + seed * 7) * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const points: [number, number][] = [];
  const side = (length: number, salt: number, put: (along: number, off: number) => [number, number]) => {
    const n = Math.round(length / 7);
    for (let i = 0; i < n; i++) {
      // A slow drift, the fibres, and the inner edge's own mind.
      const drift = 2.1 * Math.sin((i / n) * 7 + salt + seed);
      const off = 2.4 + drift + at(i, salt) * 3.1 + (inset ? inset + at(i, salt + 4) * inset * 1.5 : 0);
      points.push(put(((i + 0.2 + at(i, salt + 8) * 0.6) / n) * length, off));
    }
  };
  side(w, 0, (t, d) => [t, d]);
  side(h, 1, (t, d) => [w - d, t]);
  side(w, 2, (t, d) => [w - t, h - d]);
  side(h, 3, (t, d) => [d, h - t]);
  return `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
}
