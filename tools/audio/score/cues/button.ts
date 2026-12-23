/**
 * The trailer's last note, and it is wrong. Somebody ordered a beige one.
 *
 *   node tools/audio/score/render.mjs --cue tools/audio/score/cues/button.ts --wav tools/trailer/music/button.wav
 *
 * A cue of its own, so that it can be laid where the car changes colour (frame 2740, 91.333 s) however
 * the end is cut: the strum is on the first sample of the file, at the level of the rest of the music.
 *
 * It is in the game's key, because what the car puts on there has a chime of its own, an F sharp and an A.
 * And it is over within half a second, which is as long as Nana takes to remember when it was coming.
 */
import { compile, type Player } from '../../../../src/audio/score/types';

const BPM = 900 / 7;

const button = compile(
  {
    bpm: BPM,
    players: {
      uke: { i: 'uke', lufs: -20, hall: 0.05, strum: 9 } as unknown as Player,
      // A semitone too high; he hears it, and it sinks past the right one to a semitone too low.
      kazoo: { i: 'kazooSad', lufs: -12, hall: 0.05 } as unknown as Player,
    },
    sections: [{ bars: 1, chords: 'I', parts: { uke: '[A4 D4 F#4 D5]!:2 .:14', kazoo: 'D#4:4 .:12' } }],
    loop: -1,
  },
  'the button',
);

export const score = { seconds: 2, parts: [{ name: 'the button', group: 'melody', at: 0, piece: button }] };
