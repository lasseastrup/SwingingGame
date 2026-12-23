/**
 * What a cue for a film looks like: pieces and parts of pieces, each on the film's clock. For trying
 * the tool (`render.mjs --cue tools/audio/score/cues/example.ts --wav out.wav`).
 */
import type { Piece } from '../../../../src/audio/score/types';

const click: Piece = {
  bpm: 120,
  players: { k: { i: 'kick', lufs: -18 }, g: { i: 'glock', lufs: -24, hall: 0.3, pan: 0.3 } },
  sections: [{ bars: 1, chords: 'I', parts: { k: 'x...x...x...x...', g: 'D6:8 A6' } }],
  loop: -1,
};

export const score = {
  seconds: 12,
  parts: [
    { at: 0.5, piece: 'advert', bars: [1, 3], out: 'cut', name: 'the advert, cut dead after two bars', group: 'band' },
    { at: 6, piece: click, times: 2, name: 'four on the floor', group: 'clicks' },
    { at: 9, piece: 'titleWord', gain: -3, name: 'a slam', group: 'band' },
  ],
};
