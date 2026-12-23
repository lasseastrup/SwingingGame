import { compile, type Compiled, type Piece } from '../types';
import { advert, limp, spill } from './advert';
import { boss } from './boss';
import { chase } from './chase';
import { credits } from './credits';
import { errand } from './errand';
import { finale } from './finale';
import { sad } from './sad';
import { float, moon } from './sky';
import { fumble, sneak } from './sneak';
import { dialogue, garage } from './talk';
import { LAST_WORDS, titleCar, titleEnd, titleLead, titleResolve, titleWord } from './title';

const PIECES_BY_NAME = {
  advert, spill, limp, dialogue, errand, chase, boss, garage, sneak, fumble, float, moon, sad, finale, credits,
  titleLead, titleWord, titleResolve, titleCar, titleEnd,
} as const;

/** The last words have names of their own: `last.title.cow`, and `last.any` for a title nobody thought of. */
export const PIECES: Readonly<Record<string, Piece>> = {
  ...PIECES_BY_NAME,
  ...Object.fromEntries(Object.entries(LAST_WORDS).map(([line, p]) => [`last.${line}`, p])),
};
export type PieceName = keyof typeof PIECES_BY_NAME;

const compiled = new Map<string, Compiled>();

/** A piece, ready to be played. Worked out once, when it is first asked for: a millisecond or two. */
export function pieceOf(name: string): Compiled {
  let c = compiled.get(name);
  if (!c) compiled.set(name, (c = compile(PIECES[name], name)));
  return c;
}
