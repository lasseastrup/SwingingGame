/** What colour a loose thing is and what is written on it: decided once, from its place in the town. */
import { Color } from 'three';
import type { PropKind } from '../../contracts/life';
import { LOOK } from '../kit/toyBatch';
import { LABEL, ROADWORK_SIGNS, SIGNS, SLATES } from './art';
import { PROPS } from './specs';

/** sRGB. The town's own palette; the hero's orange belongs to the hero. */
const COATS: Partial<Record<PropKind, readonly number[]>> = {
  bin: [0x3f7f78, 0x3f7f78, 0x4d7f5e, 0x35577d],
  hydrant: [0xc8443f, 0xc8443f, 0xe0705c],
  mailbox: [0x3f6fa3, 0x2f8f8a, 0xc8443f],
  newsbox: [0xe0705c, 0x2f8f8a, 0x86b3d9, 0x6e4d80],
  bench: [0x37504a, 0x3b3a42],
  cafeChair: [0x2f9c95, 0xe0705c, 0xf3ead2, 0x9db384],
  cafeTable: [0xf3ead2, 0xefe4c6],
  parasol: [0xe0705c, 0x2f9c95, 0x9db384, 0x86b3d9, 0xe59aa9],
  planter: [0xe59aa9, 0xf6f3ec, 0xd8574a, 0xb9a6d3, 0xf0b7a6],
  parkingMeter: [0x5a6f86, 0x4d7f5e, 0x7a5a78],
  barrel: [0x35577d, 0xa8453c, 0x4d7f5e, 0x2f8f8a],
  gnome: [0x3f6fa3, 0x4d7f5e, 0x6e4d80, 0x2f8f8a, 0xa8453c],
  lamp: [0xe59aa9, 0x9db384, 0xe0705c, 0xb9a6d3],
  hat: [0x2f2d3a, 0x6b4a3c, 0x54497d],
  mattress: [0x86b3d9, 0xe59aa9],
  drum: [0x3f6fa3, 0x2f8f8a, 0xb8324c],
  balloon: [0xd8574a, 0x2f9c95, 0x86b3d9, 0xe59aa9, 0xb9a6d3, 0xf3ead2],
};

const colour = new Color();

/** Writes the look at float offset `k`. `turn` counts up along the street, so neighbours differ. */
export function dress(look: Float32Array, k: number, kind: number, version: number, turn: number, works = false): void {
  const name = PROPS[kind].kind;
  const coats = COATS[name];
  colour.setHex(coats ? coats[(turn + (turn >> 3)) % coats.length] : 0xffffff);
  look[k + LOOK.paint] = colour.r;
  look[k + LOOK.paint + 1] = colour.g;
  look[k + LOOK.paint + 2] = colour.b;
  look[k + LOOK.livery] = name !== 'sign' ? -1 : version === 1 ? SIGNS.length + (turn % SLATES.length) : works ? ROADWORK_SIGNS[turn % ROADWORK_SIGNS.length] : turn % 10;
  const label = (LABEL as Partial<Record<PropKind, readonly [number, number]>>)[name];
  look[k + LOOK.plate] = label ? label[0] + ((turn * 5 + (turn >> 3)) % label[1]) : -1;
  look[k + LOOK.window] = 1;
  look[k + LOOK.turn] = 0;
  look[k + LOOK.beacon] = 0;
}

/** Paints one instance plainly. */
export function tint(look: Float32Array, k: number, hex: number): void {
  colour.setHex(hex);
  look[k + LOOK.paint] = colour.r;
  look[k + LOOK.paint + 1] = colour.g;
  look[k + LOOK.paint + 2] = colour.b;
  look[k + LOOK.livery] = look[k + LOOK.plate] = -1;
}
