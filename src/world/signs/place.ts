/**
 * The signs of the street: a board over every other shop, pictures hanging out over the pavement, upright neon, and
 * posters where there is a bit of wall. Which one goes where comes from the packs (deck.ts); the frames they hang in
 * from the building's own walls (../dressing/walls.ts).
 */
import type { DistrictId } from '../../contracts/city';
import { DISPLAYS } from '../buildings/facade';
import { FACE, KIND, type Dresser, type Rect } from '../dressing/builder';
import { onWall } from '../dressing/facades';
import type { Site } from '../dressing/site';
import { bayAt, shopsOf, storeysOf, type ShopUnit, type Storey, type Wall } from '../dressing/walls';
import { NEON_TUBES, SIGN_ATLAS, paintOf, rectOf } from './atlas';
import type { SignDecks } from './deck';
import { BLADES, SHOPS } from './jokes';

const IRON = 0x2b3338;

/** A shop's sign as laid out: the picture's own proportions, at most this high. */
const BOARD_H = 0.84;
const PICTURE_W = (SIGN_ATLAS.shops[0].w / SIGN_ATLAS.shops[0].h) * (BOARD_H - 0.08);

/** How many shops have their name up (the others have a painted board, and a picture out over the pavement). */
const NAMED: Record<DistrictId, number> = { downtown: 0.8, midtown: 0.8, oldtown: 0.75, harbour: 0.9, residential: 0.7, park: 0 };

export function signStreet(s: Site, decks: SignDecks): void {
  const { rng, near: d, b } = s;
  let tubes = 0;
  for (const w of s.walls) {
    if (w.k0 !== 0 || w.length < 3) continue;
    const storeys = storeysOf(b, w);
    const f = storeys[0];
    const free = s.reach(w, w.length / 2);
    if (free < 3) continue;
    if (f.window?.kind === 'storefront') {
      const units = shopsOf(w, s.index);
      units.forEach((u, i) => {
        const named = rng.chance(NAMED[s.district]);
        // What it is called, and the picture outside, go with what is in the window.
        const goods = DISPLAYS[u.display];
        // The window is lit until late, and so is the pavement before it.
        onWall(d, w, (u.x0 + u.x1) / 2, 0).light(0, 2.2, 1.5, 0xffd9a8, Math.min(0.42, 0.08 * (u.x1 - u.x0)));
        if (named) board(d, w, u, f, decks.shops[s.district].deal((k) => SHOPS[k].sells?.includes(goods) ?? true), rng.next());
        if (rng.chance(named ? 0.28 : 0.6)) hanging(d, w, i % 2 ? u.x1 - 0.3 : u.x0 + 0.3, f.h - 1.2, decks.blades.deal((k) => BLADES[k].sells.includes(goods)));
      });
    } else if (s.district === 'harbour' && w.edge === 0) {
      // A warehouse says what it is once, high up over its doors.
      const wide = Math.min(w.length * 0.6, 9);
      bigName(d, w, w.length / 2, f.h + 0.5, wide, decks.shops.harbour.deal());
    } else if (free > 4) posters(s, w, f, decks);
    // Upright neon at the end of a street front.
    const top = storeys.at(-1)!;
    const high = top.y + top.h;
    if ((s.district === 'midtown' || s.district === 'downtown') && tubes < 1 && w.edge === 0 && free >= 5 && high > f.h + 6 && rng.chance(s.district === 'midtown' ? 0.42 : 0.2)) {
      tubes++;
      const tall = Math.min(s.district === 'downtown' ? 7.2 : 5.6, high - f.h - 1.6);
      const x = rng.chance(0.5) ? 0.55 : w.length - 0.55;
      if (s.open(w, x - 0.4, x + 0.4, f.h + 0.9, f.h + 0.9 + tall)) upright(s.far, w, x, f.h + 0.9, tall, decks.neon.deal());
    }
  }
}

/** The board over a shop: its picture in the middle, its paint to both ends, sometimes with lamps over it. */
function board(d: Dresser, w: Wall, u: ShopUnit, f: Storey, i: number, r: number): void {
  const look = paintOf(i), s = SHOPS[i];
  const x0 = u.x0 + 0.1, x1 = u.x1 - 0.1, mid = (x0 + x1) / 2;
  const y0 = f.h - 1.16, y1 = y0 + BOARD_H, z = s.manner === 'neon' ? 0.2 : 0.13;
  onWall(d, w, 0, f.y);
  d.paint(look.back);
  d.box(x0, x1, y0, y1, 0, z, FACE.back | FACE.front);
  const half = Math.min(PICTURE_W / 2, (x1 - x0) / 2 - 0.02), h = (half * 2 * SIGN_ATLAS.shops[0].h) / SIGN_ATLAS.shops[0].w;
  const c = (y0 + y1) / 2;
  d.picture(rectOf(SIGN_ATLAS.shops[i]), 0xffffff, 0.75, s.manner === 'neon' ? KIND.neon : KIND.picture);
  d.panel(mid - half, mid + half, c - h / 2, c + h / 2, z);
  // The board round it, in its paint.
  d.paint(look.back, 0.5);
  d.panel(x0, mid - half, y0, y1, z);
  d.panel(mid + half, x1, y0, y1, z);
  d.panel(mid - half, mid + half, y0, c - h / 2, z);
  d.panel(mid - half, mid + half, c + h / 2, y1, z);
  if (s.manner === 'neon') d.light(mid, y0, 1.2, look.ink, 0.45);
  if (s.manner === 'neon' || r > 0.35) return;
  // Lamps on goosenecks: why it can be read at night.
  d.small();
  const n = x1 - x0 > 6 ? 3 : 2;
  for (let k = 0; k < n; k++) {
    const x = x0 + ((k + 0.5) / n) * (x1 - x0);
    d.paint(IRON);
    d.rod([x, y1 + 0.1, 0], [x, y1 + 0.34, 0.42], 0.022, 3);
    d.rod([x, y1 + 0.34, 0.42], [x, y1 + 0.2, 0.56], 0.05, 4, 0.13);
    d.paint(0xffdfa8, 1, KIND.bulb);
    d.quad([x - 0.08, y1 + 0.2, 0.5], [x + 0.08, y1 + 0.2, 0.5], [x + 0.08, y1 + 0.16, 0.62], [x - 0.08, y1 + 0.16, 0.62]);
  }
}

/** A name on a warehouse wall: the shop picture as big as the wall takes. */
function bigName(d: Dresser, w: Wall, x: number, y: number, wide: number, i: number): void {
  const cell = SIGN_ATLAS.shops[i], h = (wide * cell.h) / cell.w;
  onWall(d, w, x, y);
  d.paint(paintOf(i).back);
  d.box(-wide / 2 - 0.12, wide / 2 + 0.12, -0.12, h + 0.12, 0, 0.1, FACE.back | FACE.front);
  d.paint(paintOf(i).spot);
  d.panel(-wide / 2 - 0.12, wide / 2 + 0.12, -0.12, 0, 0.1);
  d.panel(-wide / 2 - 0.12, wide / 2 + 0.12, h, h + 0.12, 0.1);
  d.picture(rectOf(cell), 0xffffff, 0.7);
  d.panel(-wide / 2, wide / 2, 0, h, 0.1);
}

/** Two pictures back to back, square to the wall: `y0` to `y0 + h`, from `z0` to `z0 + wide` out. */
function sideways(d: Dresser, x: number, y0: number, h: number, z0: number, wide: number, thick: number, r: Rect, glow: number, neon: boolean): void {
  const y1 = y0 + h, z1 = z0 + wide, t = thick / 2;
  d.picture(r, 0xffffff, glow, neon ? KIND.neon : KIND.picture);
  d.quad([x + t, y0, z1], [x + t, y0, z0], [x + t, y1, z0], [x + t, y1, z1]);
  d.quad([x - t, y0, z0], [x - t, y0, z1], [x - t, y1, z1], [x - t, y1, z0]);
}

/** A picture on an iron arm, out over the pavement. */
function hanging(d: Dresser, w: Wall, x: number, y: number, i: number): void {
  const size = 0.78, z0 = 0.3;
  onWall(d, w, x, 0).small();
  d.paint(IRON);
  d.box(-0.03, 0.03, y + 0.1, y + 0.16, 0, z0 + size + 0.1);
  d.rod([0, y - 0.28, 0], [0, y + 0.1, 0.3], 0.02, 3);
  d.box(-0.045, 0.045, y - size - 0.02, y + 0.02, z0 - 0.02, z0 + size + 0.02, FACE.left | FACE.right);
  sideways(d, 0, y - size, size, z0, size, 0.09, rectOf(SIGN_ATLAS.blades[i]), 0.55, false);
}

/** Neon on end, read from the top down. It is there at any distance: at night it is what the street looks like from afar. */
function upright(d: Dresser, w: Wall, x: number, y: number, tall: number, i: number): void {
  const cell = SIGN_ATLAS.neon[i], wide = (tall * cell.w) / cell.h;
  onWall(d, w, x, y).fold('none');
  const z0 = 0.35, t = 0.34;
  d.paint(0x15162a);
  d.box(-t / 2, t / 2, 0, tall, z0, z0 + wide, FACE.left | FACE.right);
  d.paint(IRON);
  for (const k of [0.12, 0.88]) d.box(-0.05, 0.05, tall * k - 0.05, tall * k + 0.05, 0, z0);
  sideways(d, 0, 0, tall, z0, wide, t, rectOf(cell), 1, true);
  d.light(0, tall * 0.4, 1.6, NEON_TUBES[i % NEON_TUBES.length], 0.55);
}

/** Posters between the windows of a wall, in ones and twos. */
function posters(s: Site, w: Wall, f: Storey, decks: SignDecks): void {
  const { rng, near: d } = s;
  const cell = SIGN_ATLAS.posters[0], h = 1.15, wide = (h * cell.w) / cell.h;
  const gap = f.window ? w.bay - f.window.w : 0;
  const put = (x: number) => {
    const i = decks.posters.deal();
    onWall(d, w, x, f.y + 1.25 + rng.range(-0.08, 0.1)).small();
    // Its fame: how well known the car must be before somebody pastes over it.
    d.picture(rectOf(SIGN_ATLAS.posters[i]), 0xffffff, rng.range(0.08, 0.95), KIND.advert);
    const lean = rng.range(-0.035, 0.035);
    d.quad([-wide / 2 - lean, 0, 0.03], [wide / 2 - lean, lean, 0.03], [wide / 2 + lean, h + lean, 0.03], [-wide / 2 + lean, h, 0.03]);
  };
  const often = s.district === 'residential' ? 0.05 : s.district === 'oldtown' ? 0.16 : 0.22;
  if (!w.bays) {
    if (w.length > 5 && s.open(w, 0, w.length, 0, 3)) for (let k = 0, n = rng.int(1, 4); k < n; k++) put(w.length / 2 + (k - (n - 1) / 2) * (wide + 0.14));
    return;
  }
  if (gap < wide + 0.3) return;
  for (let j = 1; j < w.bays; j++) {
    if (!rng.chance(often)) continue;
    const x = (bayAt(w, j - 1) + bayAt(w, j)) / 2;
    if (gap > 2 * wide + 0.5 && rng.chance(0.5)) {
      put(x - wide / 2 - 0.05);
      put(x + wide / 2 + 0.05);
    } else put(x);
  }
}

