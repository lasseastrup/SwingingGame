/**
 * Signs as big as walls: the video screens downtown with the news running under them, and the murals on walls
 * without windows. Both are seen from across the city, so they are chosen for the whole city at once.
 */
import { Rng } from '../../core/rng';
import { FACE, KIND, type Dresser } from '../dressing/builder';
import { onWall } from '../dressing/facades';
import type { Site } from '../dressing/site';
import { storeysOf, type Wall } from '../dressing/walls';
import { SIGN_ATLAS, rectOf } from './atlas';
import { MURALS } from './jokes';

/** How many screens there are at most, and the widest, m. */
const SCREENS = 9;
const WIDEST = 15;
const FRAME = 0x14161f;

export interface WallPanel {
  site: Site;
  wall: Wall;
  /** The middle of the face, m along the wall and above its ground floor; its size; how far it stands out. */
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

/** The screens: on downtown's most looked-at walls, one to a building, not two in a row. */
export function placeScreens(sites: readonly Site[], rng: Rng): WallPanel[] {
  const all: (WallPanel & { score: number })[] = [];
  for (const s of sites) {
    if (s.district !== 'downtown' && s.district !== 'midtown') continue;
    for (const w of s.walls) {
      if (w.k0 !== 0 || w.length < 12) continue;
      const f = storeysOf(s.b, w), roof = f.at(-1)!.y + f.at(-1)!.h;
      const wide = Math.min(WIDEST, w.length - 2.4), h = wide / 2, y = f[0].h + 1.9 + h / 2;
      if (roof < y + h / 2 + 1.5) continue;
      const view = s.reach(w, w.length / 2);
      if (view < 11) continue;
      const [cx, cz] = s.chart(w.at[0], w.at[2]);
      const score = view * 0.3 + wide - Math.hypot(cx, cz) * 0.05 + (s.district === 'downtown' ? 8 : 0) + (w.edge === 0 ? 3 : 0) + rng.range(0, 6);
      all.push({ site: s, wall: w, x: w.length / 2, y, w: wide, h, z: 0.5, score });
    }
  }
  all.sort((a, b) => b.score - a.score);
  const out: WallPanel[] = [];
  const at = (p: WallPanel) => p.site.chart(p.wall.at[0] + p.wall.right[0] * p.x, p.wall.at[2] + p.wall.right[1] * p.x);
  for (const p of all) {
    if (out.length >= SCREENS) break;
    const [x, z] = at(p);
    if (out.some((q) => q.site === p.site || Math.hypot(at(q)[0] - x, at(q)[1] - z) < 46)) continue;
    out.push(p);
  }
  return out;
}

/** One screen, in its bezel, with the news under it. `turn` is its place in the programme, 0…1. */
export function buildScreen(d: Dresser, p: WallPanel, turn: number): void {
  const w = p.w / 2, h = p.h / 2, e = 0.24, strip = 1.05;
  onWall(d, p.wall, p.x, p.y).fold('none');
  d.paint(FRAME);
  d.box(-w - e, w + e, -h - e - strip - 0.12, h + e, 0, p.z, FACE.back | FACE.front);
  // The bezel, round both.
  const z = p.z, foot = -h - e - strip - 0.12;
  d.panel(-w - e, w + e, h, h + e, z);
  d.panel(-w - e, -w, foot, h, z);
  d.panel(w, w + e, foot, h, z);
  d.panel(-w, w, -h - e, -h, z);
  d.panel(-w, w, foot, foot + 0.12, z);
  d.paint(0xffffff, turn, KIND.screen);
  d.panel(-w, w, -h, h, z);
  // Whatever is on, the street below has its light: bluish, on the whole.
  for (const x of [-w * 0.5, w * 0.5]) d.light(x, -h * 0.4, 3.5, 0xb9d6ff, 0.42);
  d.paint(0xffffff, p.w / 64, KIND.ticker);
  d.panel(-w, w, foot + 0.12, foot + 0.12 + strip, z);
}

/** Murals on walls without windows that have a view; every picture once before any twice. */
export function placeMurals(sites: readonly Site[]): (WallPanel & { mural: number })[] {
  const out: (WallPanel & { mural: number })[] = [];
  const cell = SIGN_ATLAS.murals[0], shape = cell.w / cell.h;
  for (const s of sites) {
    for (const w of s.walls) {
      if (w.bays || w.k0 !== 0 || w.length < 7) continue;
      const f = storeysOf(s.b, w), top = f.at(-1)!.y + f.at(-1)!.h;
      if (top < 7 || s.reach(w, w.length / 2) < 4) continue;
      const wide = Math.min(w.length - 0.8, (top - 1.4) * shape, 16), h = wide / shape;
      out.push({ site: s, wall: w, x: w.length / 2, y: 0.7 + h / 2 + Math.min(1.6, (top - h - 1.4) * 0.4), w: wide, h, z: 0.07, mural: out.length % MURALS.length });
      break;
    }
  }
  return out;
}

/** Paint on a wall: a little proud of it, so the two never fight. `fame`: when the famous twin is painted over it. */
export function buildMural(d: Dresser, p: WallPanel & { mural: number }, fame: number): void {
  const w = p.w / 2, h = p.h / 2;
  onWall(d, p.wall, p.x, p.y).fold('none');
  const twin = p.mural < SIGN_ATLAS.fameMurals.length;
  d.picture(rectOf(SIGN_ATLAS.murals[p.mural]), 0xffffff, twin ? fame : 0.2, twin ? KIND.advert : KIND.picture);
  d.panel(-w, w, -h, h, p.z);
  d.paint(0xe6dcc6);
  d.box(-w, w, -h, h, 0, p.z, FACE.back | FACE.front);
}
