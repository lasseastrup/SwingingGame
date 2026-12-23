/** The trailer's time: 30 frames a second, a beat of 14 frames (128.57 a minute), four beats to a bar. */
export const FPS = 30;
export const BEAT = 14;
export const BAR = 56;
/** Where the sections of the music begin (bars), as in the cue (tools/audio/score/cues). */
export const SECTIONS = { commercial: 0, title: 7, theme: 9, claps: 15, again: 19, moon: 23, arm: 29, silence: 37, hit: 38, chorus: 39, tag: 45, end: 47 };
export const at = (bar, beat = 0) => Math.round(bar * BAR + beat * BEAT);
