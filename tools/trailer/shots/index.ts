/** Every shot of the trailer by its name. `tools/trailer/edit.mjs` puts them in order. */
import { COMMERCIAL } from './commercial';
import { FIVES } from './fives';
import { FLYING } from './flying';
import { JOY, PHONE } from './joy';
import { SKY, THERE } from './moon';
import { SCOUT } from './scout';
import type { FilmShot } from './shot';
import { TOWN } from './town';

export const SHOTS: Record<string, FilmShot> = { ...COMMERCIAL, ...FLYING, ...FIVES, ...TOWN, ...SKY, ...THERE, ...JOY, ...PHONE, ...SCOUT };
