/**
 * What the story, photo mode and the settings ask of the picture (VISION §7): one plain object that
 * lives on the world (`WorldRuntime.look`). Anyone may write it at any time; the renderer reads it
 * every frame and glides to it, so nothing here ever snaps unless `snap` is set.
 *
 * Owned by the orchestrator: change requests go through it.
 */
import type { PhotoFilter } from './meta';
import type { Vec3 } from './world';

export interface LookState {
  /** Local solar time at the city, 0…24, or null for the time-of-day setting's. */
  hour: number | null;
  /** 0…1 each. `wet` is the ground's shine: it outlasts the rain. */
  rain: number;
  snow: number;
  wet: number;
  fog: number;
  wind: number;

  /** The Moon's apparent size: 1 as the planet has it … 12 fills a quarter of the sky (VISION §4). */
  moonSize: number;
  /** Where it stands: a unit direction from the planet's centre, or null for astronomy's. */
  moonToward: Vec3 | null;
  /** It keeps to that however far out the camera goes; otherwise, seen from space, it stands beside the planet. */
  moonStays: boolean;
  /** Its face: 0 only craters … 1 plainly a face, and whether the eyes are open, 0…1. */
  moonFace: number;
  moonEyes: number;
  /** It has its arms (after the ending): they show in the sky. */
  moonArms: boolean;

  /** The picture. 1 = as graded for the time of day. */
  exposure: number;
  saturation: number;
  contrast: number;
  /** −1 cold … 1 warm. */
  warmth: number;
  /** 0…1. */
  vignette: number;
  grain: number;
  /** Colour fringes, for hits and boosts: written as a pulse, decays by itself. */
  fringe: number;
  /** How long the shutter stays open: 1 is a 60th of a second (a film camera's, at 30 pictures a second). */
  motionBlur: number;
  bloom: number;
  /** Depth of field: 0 off … 1 strong; `focus` metres from the camera is sharp, over about `focusRange`. */
  blur: number;
  focus: number;
  focusRange: number;
  filter: PhotoFilter;
  /** Take the new values at once this frame (a cut); the renderer clears it. */
  snap: boolean;
}

export function newLook(): LookState {
  return {
    hour: null,
    rain: 0,
    snow: 0,
    wet: 0,
    fog: 0,
    wind: 0.2,
    moonSize: 1,
    moonToward: null,
    moonStays: false,
    moonFace: 0,
    moonEyes: 0,
    moonArms: false,
    exposure: 1,
    saturation: 1,
    contrast: 1,
    warmth: 0,
    vignette: 0.2,
    grain: 0,
    fringe: 0,
    motionBlur: 0.5,
    bloom: 1,
    blur: 0,
    focus: 12,
    focusRange: 10,
    filter: 'none',
    snap: false,
  };
}
