/**
 * What goes into which file. A pack is one MP3 holding many sounds end to end; the game fetches and
 * decodes a pack at a time, so a pack is what is needed together.
 *
 * `from` names the files its recipes are in (a change there renders them again). `quality` is LAME's (lower is better), `channels` 1 for whatever has a place in the world.
 */
import { crowd, outside } from './sounds/crowd.mjs';
import { hands } from './sounds/hands.mjs';
import { engines, horns } from './sounds/horns.mjs';
import { big, story } from './sounds/story.mjs';
import { things, vehicles } from './sounds/things.mjs';

// The Moon opens her eyes in stereo.
const { moonWake, ...small } = story;

export const PACKS = {
  hands: { from: ['hands'], sounds: hands, channels: 1, quality: 3 },
  things: { from: ['things'], sounds: { ...things, ...vehicles }, channels: 1, quality: 4 },
  story: { from: ['story'], sounds: small, channels: 1, quality: 4 },
  big: { from: ['story'], sounds: { ...big, moonWake }, channels: 2, quality: 4 },
  crowd: { from: ['crowd'], sounds: crowd, channels: 2, quality: 5 },
  street: { from: ['crowd'], sounds: outside, channels: 1, quality: 5 },
  // One file each: a car has one horn and one engine.
  ...Object.fromEntries(Object.entries(horns).map(([id, s]) => [`horn-${id}`, { from: ['horns', 'crowd', 'story', 'things'], sounds: { [`horn-${id}`]: s }, channels: 1, quality: 4 }])),
  ...Object.fromEntries(Object.entries(engines).map(([id, s]) => [`engine-${id}`, { from: ['horns'], sounds: { [`engine-${id}`]: s }, channels: 1, quality: 3 }])),
};
