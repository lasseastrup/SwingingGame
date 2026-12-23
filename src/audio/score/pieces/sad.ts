/**
 * The drive home. One toy piano, and the hook without its last note: every time the tune is due to
 * come home, it does not. (That note is Nana's. She has it, in `finale`.)
 */
import type { Piece } from '../types';
import { REST } from './write';

export const sad: Piece = {
  bpm: 63,
  rubato: [0.32, 2],
  gain: 10,
  players: {
    right: { i: 'toyPiano', lufs: -24, pan: 0.12, hall: 0.3, loose: 14 },
    left: { i: 'toyPiano', lufs: -28.5, pan: -0.15, hall: 0.3, loose: 18 },
    // Hardly there: the inside of a car at night. Only once the tune has been round.
    air: { i: 'flautando', lufs: -37, pan: 0, hall: 0.6 },
  },
  sections: [
    {
      bars: 8,
      chords: 'I I IV IV I vi ii Vsus',
      parts: {
        right: `D5:4 B4 F#5:8 | .:8 F#5?:4 E5? | A4:4 B4 .:8 | ${REST} | D5:4 B4 F#5:6 G5?:2 | F#5?:4 E5? D5:8 | B4:4 D5? E5:6 D5?:2 | A4:4 B4 .:8`,
        left: `D4:16 | A3?:16 | G3:8 D4?:8 | .:4 G3?:12 | D4:8 A3?:8 | B3:8 F#4?:8 | G3:8 B3?:8 | A3:16`,
      },
    },
    {
      bars: 8,
      chords: 'IV iii ii V IV iii ii Vsus',
      parts: {
        right: `B4:6 C#5?:2 D5:8 | C#5:4 A4? F#4:8 | G4:6 A4?:2 B4:8 | A4:12 .:4 | D5:4 E5? F#5:4 B4?:4 | A4:8 C#5?:8 | B4:4 A4? G4:8 | E5?:4 D5? .:8`,
        left: `G3:8 D4?:8 | F#3:8 C#4?:8 | E3:8 B3?:8 | A3:8 E4?:4 C#4? | G3:8 D4?:8 | F#3:8 E4?:8 | E3:8 D4?:8 | A3:16`,
      },
    },
    {
      bars: 8,
      chords: 'I I IV IV I vi ii Vsus',
      parts: {
        right: `D5:4 B4 F#5:8 | ${REST} | A4:4 B4 .:8 | .:8 A4?:4 B4? | D5:4 B4 F#5:8 | .:4 E5?:4 D5?:8 | B4?:4 D5? E5?:8 | A4?:6 B4?:10`,
        left: `D4:16 | .:8 A3?:8 | G3:16 | D4?:16 | D4:8 A3?:8 | B3:16 | G3:16 | A3?:16`,
        air: `[A4 D5]??:16 | [A4 D5]??:16 | [B4 D5]??:16 | [B4 D5]??:16 | [A4 D5]?:16 | [F#4 D5]?:16 | [G4 D5]??:16 | [G4 D5]??:16`,
      },
    },
  ],
  loop: 0,
};
