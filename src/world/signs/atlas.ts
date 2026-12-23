/**
 * Where everything is on the signs' atlas, in units of 1/2048 of its side: pure arithmetic, so the geometry (built
 * in a worker, or in Node) knows its texture coordinates whether or not anything has been drawn yet (paint.ts).
 *
 * The car's fame changes what the billboards say by moving their texture coordinates down by one number: the adverts
 * for the famous car lie a fixed step under the ordinary ones, and so do the posters' and the murals'.
 */
import { ADVERTS, BLADES, FAME_ADVERTS, FAME_POSTERS, MURALS, NEON, PLAQUES, POSTERS, SHOPS } from './jokes';
import type { Rect } from '../dressing/builder';

export const ATLAS_UNITS = 2048;
/** Colour runs this far over every cell's edge, so smaller mip levels do not mix in the neighbours. */
export const PAD = 4;

/** A cell's picture without its padding, in units: x, y, width, height. */
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Textures for parts that are not signs: each fills its cell. */
export const PATTERNS = [
  'slats', 'grille', 'planks', 'ladder', 'lattice', 'dentil', 'solar', 'chess', 'container', 'crate', 'hatch', 'shingle',
  'door', 'doorGlass', 'doorShed', 'hopscotch', 'skylight', 'deck', 'quilt', 'shirt', 'number', 'poolTiles', 'gauge', 'books',
] as const;
/** More of them, in the room left under the big ones. */
export const MORE_PATTERNS = ['brick', 'stone', 'picket', 'mat'] as const;
export type Pattern = (typeof PATTERNS)[number] | (typeof MORE_PATTERNS)[number];
export const BIG_PATTERNS = ['helipad', 'court', 'target', 'green'] as const;
export type BigPattern = (typeof BIG_PATTERNS)[number];

const SHOP = { w: 256, h: 44, across: 8 };
const ADVERT = { w: 292, h: 148, across: 7 };
const POSTER = { w: 100, h: 136 };
const SMALL = 68;
const TUBE = { w: 52, h: 212 };
const MURAL = { w: 250, h: 216 };
const PLAQUE = { w: 128, h: 68 };
/** The squares' plaques are low ones: four of them fit at the end of the shops' last row. */
const LOW_PLAQUE = { w: 128, h: SHOP.h, n: 4 };
const BIG = 132;

const grid = (n: number, x: number, y: number, w: number, h: number, across: number): Cell[] =>
  Array.from({ length: n }, (_, i) => ({ x: x + (i % across) * w + PAD, y: y + Math.floor(i / across) * h + PAD, w: w - 2 * PAD, h: h - 2 * PAD }));

export interface SignAtlas {
  shops: Cell[];
  adverts: Cell[];
  fameAdverts: Cell[];
  posters: Cell[];
  famePosters: Cell[];
  blades: Cell[];
  patterns: Record<Pattern, Cell>;
  neon: Cell[];
  murals: Cell[];
  fameMurals: Cell[];
  big: Record<BigPattern, Cell>;
  /** What is cut in the statue's plinth, before there is a statue and after; then the plates by the squares' other pieces. */
  plaques: Cell[];
  /** The adverts' grid, in 0…1: where it begins, a cell's pitch; and how far down (v) each kind's famous twin is. */
  board: { x: number; y: number; w: number; h: number };
  shift: { advert: number; poster: number; mural: number };
  /** v below which posters begin, and murals: what tells the shader which shift is whose. */
  posterTop: number;
  muralTop: number;
}

export function layoutAtlas(): SignAtlas {
  const U = ATLAS_UNITS;
  const shops = grid(SHOPS.length, 0, 0, SHOP.w, SHOP.h, SHOP.across);
  const y1 = Math.ceil(SHOPS.length / SHOP.across) * SHOP.h;
  const rows = Math.ceil(ADVERTS.length / ADVERT.across);
  const adverts = grid(ADVERTS.length, 0, y1, ADVERT.w, ADVERT.h, ADVERT.across);
  const fameAdverts = grid(FAME_ADVERTS.length, 0, y1 + rows * ADVERT.h, ADVERT.w, ADVERT.h, ADVERT.across);
  const y2 = y1 + 2 * rows * ADVERT.h;
  const posters = grid(POSTERS.length, 0, y2, POSTER.w, POSTER.h, 64);
  const famePosters = grid(FAME_POSTERS.length, 0, y2 + POSTER.h, POSTER.w, POSTER.h, 64);
  const x2 = POSTERS.length * POSTER.w;
  const small = Math.floor((U - x2) / SMALL);
  const blades = grid(BLADES.length, x2, y2, SMALL, SMALL, small);
  const tiles = grid(PATTERNS.length, x2, y2 + Math.ceil(BLADES.length / small) * SMALL, SMALL, SMALL, small);
  const y3 = y2 + 2 * POSTER.h;
  const neon = grid(NEON.length, 0, y3, TUBE.w, TUBE.h, 64);
  const x3 = NEON.length * TUBE.w;
  // Murals beside the neon, their famous twins one row down; the big patterns under the neon.
  const murals = grid(4, x3, y3, MURAL.w, MURAL.h, 4).concat(grid(MURALS.length - 4, 0, y3 + TUBE.h, MURAL.w, MURAL.h, 4));
  const fameMurals = grid(4, x3, y3 + MURAL.h, MURAL.w, MURAL.h, 4);
  const bx = (MURALS.length - 4) * MURAL.w, by = y3 + TUBE.h;
  const big = grid(BIG_PATTERNS.length, bx, by, BIG, BIG, 4);
  const cut = PLAQUES.length - LOW_PLAQUE.n;
  const plaques = grid(cut, bx, by + BIG, PLAQUE.w, PLAQUE.h, 4).concat(grid(LOW_PLAQUE.n, U - LOW_PLAQUE.n * LOW_PLAQUE.w, y1 - SHOP.h, LOW_PLAQUE.w, LOW_PLAQUE.h, LOW_PLAQUE.n));
  const more = grid(MORE_PATTERNS.length, bx + cut * PLAQUE.w, by + BIG, SMALL, SMALL, 8);
  const cells = { shops, adverts, fameAdverts, posters, famePosters, blades, neon, murals, fameMurals, plaques };
  for (const [name, list] of Object.entries({ ...cells, tiles, big, more })) {
    for (const c of list) if (c.x + c.w + PAD > U || c.y + c.h + PAD > U) throw new Error(`signs: ${name} run off the atlas (${c.x + c.w}, ${c.y + c.h})`);
  }
  return {
    ...cells,
    patterns: Object.fromEntries([...PATTERNS.map((p, i) => [p, tiles[i]]), ...MORE_PATTERNS.map((p, i) => [p, more[i]])]) as Record<Pattern, Cell>,
    big: Object.fromEntries(BIG_PATTERNS.map((p, i) => [p, big[i]])) as Record<BigPattern, Cell>,
    board: { x: 0, y: y1 / U, w: ADVERT.w / U, h: ADVERT.h / U },
    shift: { advert: (rows * ADVERT.h) / U, poster: POSTER.h / U, mural: MURAL.h / U },
    posterTop: y2 / U,
    muralTop: y3 / U,
  };
}

/** The atlas's layout: the same everywhere, so worked out once. */
export const SIGN_ATLAS: SignAtlas = layoutAtlas();

/** A cell as texture coordinates, half a texel (of the smallest atlas) in from its edge. */
export function rectOf(c: Cell): Rect {
  const U = ATLAS_UNITS, e = 0.6;
  return [(c.x + e) / U, (c.y + e) / U, (c.x + c.w - e) / U, (c.y + c.h - e) / U];
}

/** Part of a cell, in fractions of it (x right, y down). */
export function part(c: Cell, x0: number, y0: number, x1: number, y1: number): Rect {
  return rectOf({ x: c.x + c.w * x0, y: c.y + c.h * y0, w: c.w * (x1 - x0), h: c.h * (y1 - y0) });
}

/** A shop sign's paint: its board, its letters and its accent. Same for the painter and for the board's own sides. */
export interface SignPaint {
  back: string;
  ink: string;
  spot: string;
}

const DEEP = ['#1c5a5c', '#7c2430', '#22315f', '#24513a', '#51294f', '#2c3440', '#a8453a'];
const PALE = ['#f7ead0', '#f6dfd2', '#e4ecdc', '#dfe9ee', '#f3e3ea', '#efe4c4'];
const INKS = ['#22315f', '#8c2733', '#1f5b46', '#5a2c57', '#2f2a2c'];
const TUBES = ['#ff5f9a', '#4fe3e0', '#7dffb0', '#ff7a5c', '#b48cff', '#fff0d0'];
/** The tubes of the upright neons, in turn: what they are painted in, and what they throw on the street. */
export const NEON_TUBES = ['#ff5f9a', '#4fe3e0', '#7dffb0', '#ff6f52', '#b48cff', '#ffe9c4'] as const;
const CANDY = ['#e86f66', '#3f9f99', '#d77fa1', '#5b8fc4', '#8f74b8', '#79a65b'];

export function paintOf(i: number): SignPaint {
  const s = SHOPS[i];
  const p = <T>(list: readonly T[], k: number): T => list[(i * k + (i >> 2)) % list.length];
  switch (s.manner) {
    case 'cream':
      return { back: p(PALE, 1), ink: p(INKS, 3), spot: p(CANDY, 1) };
    case 'neon':
      return { back: '#191a30', ink: p(TUBES, 1), spot: p(TUBES, 5) };
    case 'gilt':
      return { back: p(['#1d2a26', '#1f2440', '#3a1c24', '#232323'], 1), ink: '#dcb667', spot: '#f3dfa6' };
    case 'slab':
      return { back: p(['#2f6f77', '#b5473c', '#39527f', '#5f6d4a', '#6b4b3a'], 1), ink: '#fff3dc', spot: '#f0c9a0' };
    case 'script':
      return { back: p(['#f3c6bd', '#c4dcd0', '#f2e2c0', '#cfd9ec', '#8f3140', '#1f5a5a'], 1), ink: p(['#7c2430', '#1c5a5c', '#7c4a24', '#2b3768', '#ffe9d2', '#ffe9d2'], 1), spot: '#ffffff' };
    case 'round':
      return { back: p(CANDY, 1), ink: '#ffffff', spot: p(DEEP, 1) };
    case 'stripe':
      return { back: '#fbf1e0', ink: p(['#b5323c', '#1f7a78', '#33508c'], 1), spot: p(['#e88a80', '#8ccbc4', '#a3b9dc'], 1) };
    case 'stencil':
      return { back: p(['#d8cfbd', '#3a5a63', '#8c4637', '#4d5b4a'], 1), ink: p(['#2b3236', '#efe6d3', '#f2e3cb', '#efe6d3'], 1), spot: '#c4b69c' };
    default:
      return { back: p(DEEP, 1), ink: '#fdf0d8', spot: p(['#e8b98a', '#9fd3cb', '#f0a99c'], 1) };
  }
}
