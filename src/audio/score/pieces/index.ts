import type { Piece } from '../types';
import { advert } from './advert';
import { boss } from './boss';
import { chase } from './chase';
import { credits } from './credits';
import { errand } from './errand';
import { finale } from './finale';
import { sad } from './sad';
import { float, moon } from './sky';
import { sneak } from './sneak';
import { dialogue, garage } from './talk';

export const PIECES: Readonly<Record<string, Piece>> = { advert, dialogue, errand, chase, boss, garage, sneak, float, moon, sad, finale, credits };
