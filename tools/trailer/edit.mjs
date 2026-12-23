/**
 * The edit. Everything is said in frames of the film (30 a second; a beat of the music is 14, a bar 56),
 * so that a cut is on a beat because it is written there and not because somebody nudged it.
 */
import { at, BEAT, END } from './grid.mjs';

const HALF = 2 * BEAT;

/** Which shot is on screen from which frame on; `from` is the first frame of the shot that is used. */
export const CUT = [
  // A. A car. (The title is in there.)
  { at: 0, shot: 'open' },
  // B. With arms.
  { at: at(10), shot: 'over' },
  { at: at(11), shot: 'dive' },
  { at: at(12), shot: 'blimp' },
  { at: at(13), shot: 'neon' },
  { at: at(14), shot: 'splat' },
  // Five, on every beat: the palms meet six frames in.
  ...['five-pip', 'five-woman', 'five-olive', 'word-pizza', 'five-hatman', 'five-cat', 'five-mayor', 'word-hat', 'five-perigee', 'five-nana', 'five-legs', 'word-legs', 'five-bo', 'five-norm', 'five-cow', 'word-cow'].map((shot, i) => ({
    at: at(15, i) - 6,
    shot,
  })),
  // What else it can do.
  ...['pizza', 'speech', 'race', 'clamp', 'cow', 'disguise', 'outfits', 'stops'].map((shot, i) => ({ at: at(19) + i * HALF, shot })),
  // C. The Moon.
  { at: at(23), shot: 'floats' },
  { at: at(24, 2), shot: 'wakes' },
  { at: at(25, 3), shot: 'perigee' },
  { at: 1478, shot: 'me' },
  { at: at(27, 2), shot: 'foot' },
  // D. The longest arm.
  { at: at(29), shot: 'up' },
  { at: at(30), shot: 'down' },
  { at: at(30, 2), shot: 'reach' },
  { at: at(31), shot: 'glove' },
  { at: at(32), shot: 'longest' },
  { at: at(33, 2), shot: 'nose' },
  { at: at(35), shot: 'palm' },
  // E. Nothing at all to be heard.
  { at: at(37), shot: 'touch' },
  // F.
  { at: at(38), shot: 'boom' },
  { at: at(38, 2), shot: 'beams' },
  // G. Joy.
  { at: at(39), shot: 'bike' },
  ...['catch', 'hug', 'dance', 'fireworks', 'wool', 'moonwave'].map((shot, i) => ({ at: at(40) + i * HALF, shot })),
  { at: END.photo, shot: 'everybody' },
  // H. The phone.
  { at: END.phone, shot: 'phone' },
];

/** Where it ends. */
export const LENGTH = END.out;

/**
 * Words: a recorded line of the game, the frame on which it is heard, and which of its seconds are used
 * (`src/audio/voiceManifest.json` knows when each word of a line begins).
 */
export const WORDS = [
  { line: 'advert.introducing', at: 10 },
  { line: 'advert.zero', at: at(1, 2) },
  // "It has seen … a hill." The end of a longer line, and out just before the arm.
  { line: 'advert.stops', at: at(5, 2) - 74, from: 3.4 },
  { line: 'advert.anArm', at: at(5, 2) + 18 },
  // The title, a word to a beat.
  { line: 'title.arms', at: at(7), from: 0.03, to: 1.0 },
  { line: 'title.arms', at: at(7, 1), from: 1.63, to: 1.92 },
  { line: 'title.arms', at: at(7, 2), from: 1.93 },
  { line: 'title.pizza', at: at(15, 3), from: 1.5 },
  { line: 'title.hat', at: at(16, 3), from: 0.52 },
  { line: 'title.legsNo', at: at(17, 3), from: 0.48 },
  { line: 'title.cow', at: at(18, 3), from: 0.67 },
  // "It isn't falling. Look at it. It's looking at" … "you."
  { line: 'friends.atYou', at: at(24, 2) },
  // A man with a page in his hand. "Good luck."
  { line: 'climb.goodLuck', at: at(28, 1), from: 4.83 },
  { line: 'climb.longest', at: at(32) + 6 },
  // "It's …" "you."
  { line: 'moon.itsYou', at: at(33, 3) },
  { line: 'title.final', at: END.card + 9, from: 0.02, to: 0.76 },
  { line: 'title.final', at: END.card + 9 + BEAT, from: 0.77, to: 0.99 },
  { line: 'title.final', at: END.card + 9 + 2 * BEAT, from: 1.0 },
  { line: 'armsCall.myCar', at: END.phone + 6 },
  { line: 'armsCall.beige', at: END.phone + 128 },
];

/** How loud the shots' own sound is under it all (dB), where it is not as loud as the rest. */
export const SOUND = {
  usual: -5,
  open: 0,
  ...Object.fromEntries(['five-pip', 'five-woman', 'five-olive', 'five-hatman', 'five-cat', 'five-mayor', 'five-perigee', 'five-nana', 'five-legs', 'five-bo', 'five-norm', 'five-cow'].map((s) => [s, -9])),
  everybody: 0,
  phone: 0,
  touch: 0,
  boom: 0,
};
