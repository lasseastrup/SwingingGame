/**
 * Signs that stand on roofs: billboards on their frames, and names in letters. Built like everything else up there
 * (../dressing/things.ts), in a frame that faces the street.
 */
import { FACE, KIND } from '../dressing/builder';
import { PATTERN } from '../dressing/facades';
import type { Kit } from '../dressing/things';
import { ROOF_LETTERS } from './jokes';
import { lettersWidth, standLetters } from './letters';

/** A billboard's face, m, and how far over the roof it begins: a car drives under it. */
export const BOARD_W = 12;
export const BOARD_H = 5.9;
export const BOARD_Y = 3;

const IRON = 0x39444a;
/** Colours of letters on roofs, by name; all of them neon at night. */
const LETTERS = [0xf7e9d0, 0xd2574c, 0x3aa39b, 0xf3d9a8, 0xe98b7c, 0xf2e6cf, 0xe9a0b4, 0xffe3ae];

export function billboard(k: Kit): void {
  const { far: d, near } = k, w = BOARD_W / 2, y0 = BOARD_Y, y1 = y0 + BOARD_H, z = 0.45;
  // The paper: its paint says which advert it is, how famous the car must be for its twin, and whether it takes photographs.
  const from = d.count;
  d.paint((k.which << 16) | (Math.round(Math.min(1, k.fame) * 255) << 8) | Math.round(k.photo * 255), 0, KIND.board);
  d.panel(-w, w, y0, y1, z);
  d.picture(PATTERN.planks, 0x8f7f6c);
  for (let i = 0; i < 3; i++) {
    const a = w - (i * 2 * w) / 3, b = a - (2 * w) / 3;
    d.quad([a, y0, z - 0.12], [b, y0, z - 0.12], [b, y1, z - 0.12], [a, y1, z - 0.12]);
  }
  k.panel(0, (y0 + y1) / 2, z, BOARD_W, BOARD_H, from, d.count);
  // Its frame, and the legs it stands on.
  d.paint(0xefe6d2);
  const e = 0.22;
  d.box(-w - e, w + e, y0 - e, y0, z - 0.2, z + 0.1, 0);
  d.box(-w - e, w + e, y1, y1 + e, z - 0.2, z + 0.1, 0);
  d.box(-w - e, -w, y0, y1, z - 0.2, z + 0.1, FACE.top | FACE.bottom);
  d.box(w, w + e, y0, y1, z - 0.2, z + 0.1, FACE.top | FACE.bottom);
  d.paint(IRON);
  for (const x of [-w * 0.8, -w * 0.27, w * 0.27, w * 0.8]) {
    d.rod([x, 0, z - 0.25], [x, y1, z - 0.25], 0.11, 4);
    d.rod([x, 0, z - 2.1], [x, y0 + BOARD_H * 0.62, z - 0.3], 0.08, 4);
    k.solid(x - 0.16, x + 0.16, 0, y0, z - 0.42, z - 0.1);
  }
  // A gangway for whoever pastes them, and lamps over the edge of it.
  d.box(-w, w, y0 - 0.55, y0 - 0.45, z, z + 0.75, 0);
  near.paint(IRON);
  near.box(-w, w, y0 + 0.35, y0 + 0.4, z + 0.7, z + 0.75, 0);
  // What the lamps spill, and the paper sends back, onto the roof before it.
  for (const x of [-w * 0.5, w * 0.5]) d.light(x, 2.6, z + 1.6, 0xffe6bd, 0.5);
  for (const x of [-w * 0.67, 0, w * 0.67]) {
    d.rod([x, y0 - 0.5, z + 0.7], [x, y0 - 0.62, z + 1.5], 0.04, 3);
    d.box(x - 0.3, x + 0.3, y0 - 0.72, y0 - 0.55, z + 1.35, z + 1.6, FACE.top);
    d.paint(0xffe6bd, 1, KIND.bulb);
    d.quad([x - 0.26, y0 - 0.55, z + 1.58], [x + 0.26, y0 - 0.55, z + 1.58], [x + 0.26, y0 - 0.55, z + 1.38], [x - 0.26, y0 - 0.55, z + 1.38]);
    d.paint(IRON);
  }
}

export function roofLetters(k: Kit): void {
  const { far: d } = k, text = ROOF_LETTERS[k.which % ROOF_LETTERS.length], y = 1.15;
  // As large as the room it was given (../dressing/roofs.ts leaves 0.8 m over).
  const w = (k.wide - 0.8) / 2, size = (2 * w) / lettersWidth(text, 1);
  const colour = LETTERS[k.which % LETTERS.length];
  standLetters(d, text, y, 0.2, size, 0.34, colour, 1);
  for (let i = 0, n = Math.max(2, Math.round(w / 2.2)); i < n; i++) d.light(-w + (2 * w * (i + 0.5)) / n, 2.0, 0.5, colour, 0.55);
  d.paint(IRON);
  d.box(-w - 0.2, w + 0.2, y - 0.2, y - 0.06, -0.2, 0.2, 0);
  d.box(-w - 0.2, w + 0.2, y + size * 0.55, y + size * 0.55 + 0.1, -0.3, -0.2, 0);
  for (let i = 0, n = Math.max(2, Math.round(w / 1.6)); i <= n; i++) {
    const x = -w + (2 * w * i) / n;
    d.rod([x, 0, -0.1], [x, y - 0.1, -0.1], 0.06, 4);
    d.rod([x, 0, -1.1], [x, y + size * 0.58, -0.25], 0.05, 3);
  }
  k.solid(-w, w, y - 0.2, y + size, -0.3, 0.25);
}
