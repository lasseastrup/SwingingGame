/**
 * What goes into which file. A pack is one MP3 holding many sounds end to end; the game fetches and
 * decodes a pack at a time, so a pack is what is needed together.
 *
 * `from` names the files its recipes are in (a change there renders them again). `quality` is LAME's (lower is better), `channels` 1 for whatever has a place in the world.
 */
import { brassy, choir, glassy, lounge, rhythm, section, small as wooden, song } from './sounds/band.mjs';
import { crowd, outside } from './sounds/crowd.mjs';
import { hands } from './sounds/hands.mjs';
import { engines, horns } from './sounds/horns.mjs';
import { pavement } from './sounds/pavement.mjs';
import { sky } from './sounds/sky.mjs';
import { big, story } from './sounds/story.mjs';
import { things, vehicles } from './sounds/things.mjs';

// The Moon opens her eyes in stereo.
const { moonWake, ...small } = story;

export const PACKS = {
  hands: { from: ['hands'], sounds: hands, channels: 1, quality: 3 },
  things: { from: ['things'], sounds: { ...things, ...vehicles }, channels: 1, quality: 4 },
  story: { from: ['story', 'horns', 'crowd', 'things'], sounds: { ...small, meow: horns.meow }, channels: 1, quality: 4 },
  big: { from: ['story'], sounds: { ...big, moonWake }, channels: 2, quality: 4 },
  crowd: { from: ['crowd'], sounds: crowd, channels: 2, quality: 5 },
  street: { from: ['crowd'], sounds: outside, channels: 1, quality: 5 },
  people: { from: ['pavement', 'crowd'], sounds: pavement, channels: 1, quality: 4 },
  sky: { from: ['sky'], sounds: sky, channels: 1, quality: 4 },
  // The band: what a piece of the score needs together (src/audio/score).
  'band-lounge': { from: ['band'], sounds: lounge, channels: 1, quality: 3 },
  'band-strings': { from: ['band'], sounds: section, channels: 1, quality: 3 },
  'band-small': { from: ['band'], sounds: wooden, channels: 1, quality: 3 },
  'band-glass': { from: ['band'], sounds: glassy, channels: 1, quality: 3 },
  'band-brass': { from: ['band'], sounds: brassy, channels: 1, quality: 3 },
  'band-rhythm': { from: ['band'], sounds: rhythm, channels: 1, quality: 3 },
  'band-choir': { from: ['band', 'crowd'], sounds: choir, channels: 1, quality: 3 },
  'band-song': { from: ['band', 'crowd'], sounds: song, channels: 1, quality: 3 },
  // One file each: a car has one horn and one engine.
  ...Object.fromEntries(Object.entries(horns).map(([id, s]) => [`horn-${id}`, { from: ['horns', 'crowd', 'story', 'things'], sounds: { [`horn-${id}`]: s }, channels: 1, quality: 4 }])),
  ...Object.fromEntries(Object.entries(engines).map(([id, s]) => [`engine-${id}`, { from: ['horns'], sounds: { [`engine-${id}`]: s }, channels: 1, quality: 3 }])),
};

/**
 * How many dB of its peaks a sound gives up to be dense: a clap is all peak and no body, and what the
 * ear calls loud is body. Doing it here, once and well, leaves the game's limiter nothing to do.
 */
export const PUSH = {
  fiveSoft: 5, five: 8.5, fivePerfect: 10,
  slapPerson: 5, slapWall: 3, slapSign: 4, slapCar: 5, slapClamp: 4, slapProp: 3, trickBail: 3, caught: 3, dropped: 3,
  bin: 5, cone: 5, mailbox: 4, newsbox: 5, bench: 3, cafeChair: 3, cafeTable: 3, planter: 4, melon: 3, crate: 6, cardboardBox: 4, barrier: 5,
  sign: 3, parkingMeter: 3, barrel: 5, football: 5, drum: 4, clamp: 3, balloon: 5, pizzaBox: 3, mattress: 3,
  carBump: 5, bigBump: 6, smallBump: 3, softBump: 3, carCrash: 5, bigCrash: 6, carLand: 5, carGrab: 2,
  armPop: 5, questionBounce: 6, camera: 6, clampLock: 5, clampBreak: 5, splatBig: 5, stampDown: 5, clapper: 4, timerWarn: 3,
  setCrash: 6, titleOne: 4, titleTwo: 4, giantFive: 3, giantWave: 2, fameOne: 3, fameTwo: 5, fameThree: 6, success: 2,
  billboardGet: 6, stickerPeel: 4, bank: 2, bankBig: 2, firework: 4,
};

// One name, one sound: the game asks for them by name alone.
const taken = new Map();
for (const [pack, { sounds }] of Object.entries(PACKS))
  for (const id of Object.keys(sounds)) {
    if (taken.has(id)) throw new Error(`two sounds are called ${id}: in ${taken.get(id)} and in ${pack}`);
    taken.set(id, pack);
  }
