/**
 * The mix (DESIGN §13.3): every sound's level, voice limit, priority and reverb send in one table,
 * the music stems' levels, the ambience levels, the master chain, and the curve from the volume
 * settings to gain. Rendered effects are normalised to −1 dBFS peak, so `gainDb` here is the
 * effect's playback peak relative to that before the bus gains: tune the balance here, nowhere else.
 *
 * Pure data and maths: tested in Node.
 */

import type { EngineId } from '../contracts/cosmetics';
import type { MusicStyle } from './composer';

/** Every one-shot effect the bank renders (DESIGN §13.1). */
export const SFX_IDS = [
  // UI first: they are rendered first, because the menu needs them first.
  'uiTap',
  'uiOpen',
  'uiClose',
  'uiBack',
  'uiToggle',
  // The arms (DESIGN §3.10: a line is now a stretchy arm; the ids keep the lines' names, which
  // tools/audio/check.mjs balances by): shooting out, the glove grabbing, snapping back, a floppy
  // miss, the pull.
  'thwip',
  'attach',
  'attachWood',
  'release',
  'fizzle',
  'zip',
  // A swing (DESIGN §3.2): the arm taking the weight, the air at the bottom of the arc.
  'strain',
  'swoop',
  // The car: the hop, a drift's chirp, its charge, the grip coming back, the mini-turbo, the horn.
  'hop',
  'driftChirp',
  'driftCharge',
  'driftRelease',
  'boostFire',
  'horn',
  // The tyres on each surface (they were footsteps: the ids stay for the same reason), landings.
  'stepGround',
  'stepRoof',
  'stepTerrain',
  'stepWater',
  'stepWall',
  'stepWood',
  'landLight',
  'landHeavy',
  'roll',
  'perch',
  // Trees: into the crown of one and out of it, a little further through it, against its trunk.
  'leafBurst',
  'leafRustle',
  'treeKnock',
  // The rest of the movement set.
  'wallrunStart',
  'wallrunEnd',
  'wallJump',
  'stumble',
  'diveStart',
  'whoosh',
  'slingFire',
  'slingLaunch',
  'splashBig',
  'splashSmall',
  // Modes.
  'ringWhoosh',
  'challengeGo',
  'fanfareGold',
  'fanfareSilver',
  'fanfareBronze',
  'fanfareDone',
] as const;

export type SfxId = (typeof SFX_IDS)[number];

/** Pitched musical cues, played from the bank's instrument samples in the music's key. */
export const MUSIC_CUE_IDS = ['chime', 'spark', 'ringChord', 'sweet'] as const;
export type MusicCueId = (typeof MUSIC_CUE_IDS)[number];

/** Ambient one-shots (birds) share a pool of their own. */
export type VoiceGroup = 'world' | 'ui' | 'ambience';

export interface SoundMix {
  /** Playback peak relative to the −1 dBFS normalised render, before bus gains (dB). */
  gainDb: number;
  /** At most this many voices of this sound at once; a new one steals the oldest. */
  maxVoices: number;
  /** 0–10: under the global voice cap, a voice is only ever stolen for one of equal or higher priority. */
  priority: number;
  /** Send to the effects reverb, 0–1. */
  verb: number;
  /** Random playback-rate spread, ± this fraction, so repeats never sound identical. */
  jitter: number;
  group: VoiceGroup;
  /** At most one every this many seconds; more are dropped (0: no limit). For sounds that would nag. */
  minGap: number;
}

const m = (gainDb: number, maxVoices: number, priority: number, verb: number, jitter = 0.04, group: VoiceGroup = 'world', minGap = 0): SoundMix => ({
  gainDb,
  maxVoices,
  priority,
  verb,
  jitter,
  group,
  minGap,
});

export const SFX_MIX: Readonly<Record<SfxId | MusicCueId, SoundMix>> = {
  // Levels set from measurement (tools/audio/check.mjs): each effect's loudest 100 ms through the
  // whole chain at the default settings, against the soundtrack at about −16 LUFS. Targets: the
  // lines and impacts −18…−14 LUFS, the snap and the fizzle −27…−24, feet −27, UI −25, the
  // fanfares −13 over a music duck; the car's: the arm out about −17, the hop and the boost −20,
  // the arm's snap and the drift's chirp −26…−23, the tyres' texture −33. Gains above 0 dB are
  // fine: the pipeline is floating point and the master limiter keeps the output under −1 dBTP.
  uiTap: m(-7.5, 3, 9, 0, 0.02, 'ui'),
  uiOpen: m(-12.5, 2, 9, 0, 0.02, 'ui'),
  uiClose: m(-11.5, 2, 9, 0, 0.02, 'ui'),
  uiBack: m(-8, 2, 9, 0, 0.02, 'ui'),
  uiToggle: m(-10.5, 2, 9, 0, 0.02, 'ui'),

  thwip: m(-5, 4, 6, 0.12),
  attach: m(-3.5, 3, 6, 0.1),
  attachWood: m(-3, 3, 6, 0.1),
  release: m(-13.5, 3, 4, 0.08),
  fizzle: m(-12.5, 2, 5, 0),
  zip: m(-3, 3, 6, 0.12),
  strain: m(-12.5, 2, 4, 0.05, 0.05, 'world', 0.4),
  swoop: m(-6, 2, 5, 0.05, 0.05, 'world', 0.4),

  hop: m(-3, 2, 6, 0.08),
  driftChirp: m(-10, 2, 5, 0.06),
  driftCharge: m(-6, 2, 7, 0.15, 0),
  driftRelease: m(-10, 2, 4, 0.05),
  boostFire: m(-3, 2, 7, 0.1, 0.03),
  // A near miss honks, but never twice in ten seconds: a joke told once.
  horn: m(-8, 1, 5, 0.12, 0.01, 'world', 10),

  // The tyres come four to six times a second and overlap: each sits a little under the old feet.
  stepGround: m(-11, 3, 2, 0.05, 0.05),
  stepRoof: m(-9, 3, 2, 0.05, 0.05),
  stepTerrain: m(-9, 3, 2, 0.03, 0.05),
  stepWater: m(-14, 3, 2, 0.05, 0.05),
  stepWall: m(-12, 3, 2, 0.06, 0.05),
  stepWood: m(-12, 3, 2, 0.06, 0.05),
  landLight: m(-7.5, 2, 5, 0.08),
  landHeavy: m(-1.5, 2, 7, 0.1, 0.03),
  roll: m(-3.5, 1, 6, 0.06, 0.03),
  perch: m(-7.5, 1, 5, 0.06),

  // A row of trees is one long rustle, not a list of them: they come thick, and each gives way to the next.
  leafBurst: m(-7, 2, 4, 0.06, 0.08, 'world', 0.1),
  leafRustle: m(-12, 3, 2, 0.04, 0.09, 'world', 0.05),
  treeKnock: m(-4, 2, 5, 0.08, 0.05, 'world', 0.2),

  wallrunStart: m(-5, 2, 5, 0.08),
  wallrunEnd: m(-8, 2, 4, 0.08),
  wallJump: m(-4, 2, 6, 0.1),
  stumble: m(-4.5, 1, 6, 0.08, 0.03),
  diveStart: m(-7, 1, 5, 0.06, 0.03),
  whoosh: m(-3.5, 2, 6, 0.06, 0.05),
  slingFire: m(-5, 1, 7, 0.1, 0.02),
  slingLaunch: m(-3.5, 1, 8, 0.12, 0.02),
  splashBig: m(-1, 2, 6, 0.08, 0.04),
  splashSmall: m(-6.5, 2, 4, 0.06, 0.05),

  ringWhoosh: m(-5.5, 2, 7, 0.12, 0.03),
  challengeGo: m(-3.5, 1, 9, 0.15, 0),
  fanfareGold: m(-2, 1, 10, 0.2, 0),
  fanfareSilver: m(-1.5, 1, 10, 0.2, 0),
  fanfareBronze: m(-2, 1, 10, 0.2, 0),
  fanfareDone: m(-7, 1, 10, 0.2, 0),

  chime: m(-8, 6, 8, 0.3, 0),
  spark: m(-12, 10, 6, 0.25, 0),
  ringChord: m(-12, 8, 7, 0.25, 0),
  sweet: m(-18, 2, 6, 0.35, 0),
};

/** The soundtrack's layers (DESIGN §13.2). */
export const STEMS = ['pads', 'keys', 'bass', 'drumsCore', 'drumsFull', 'arp', 'lead', 'guitars', 'horns', 'crowd'] as const;
export type Stem = (typeof STEMS)[number];

export interface StemMix {
  /** Stem fader at full layer intensity (dB). */
  gainDb: number;
  /** Send to the music reverb, 0–1. */
  verb: number;
}

export const STEM_MIX: Readonly<Record<Stem, StemMix>> = {
  // Set from solo renders of each stem at flow level 3 (default music volume): drums core −21
  // LUFS, bass and lead −22, pads −25, keys and arpeggio −26, full drums −27; together about −15.
  pads: { gainDb: -11, verb: 0.35 },
  keys: { gainDb: -18, verb: 0.25 },
  bass: { gainDb: -12, verb: 0.03 },
  drumsCore: { gainDb: -4.5, verb: 0.08 },
  drumsFull: { gainDb: -4.5, verb: 0.1 },
  arp: { gainDb: -11, verb: 0.3 },
  lead: { gainDb: -9, verb: 0.28 },
  // The band's own (`guests.ts`, where each has a level): clavinet and wah; whoever has the tune when
  // the synthesiser has not, and the brass; hands and voices.
  guitars: { gainDb: 0, verb: 0.07 },
  horns: { gainDb: 0, verb: 0.24 },
  crowd: { gainDb: 0, verb: 0.24 },
};

/**
 * The whole of the adaptive music in each of its styles (dB). Measured in the game (`tools/audio/levels.mjs
 * scenes`): −20 LUFS in the menu and −18.5 on the results, where nothing else is going on; −16.5 when
 * swinging at flow 2, and a little louder in a challenge.
 */
export const STYLE_DB: Readonly<Record<MusicStyle, number>> = { menu: 2, play: -1, challenge: -1.5, results: 3 };

/**
 * The car's continuous layers (`car.ts`), at their loudest (dB): the engine at full load, the
 * boost's roar, a full slide's scrub and squeal, purple sparks. Measured alone through the mix
 * (the bench's `carStats`): the engine flat out about −24 LUFS, 8 dB under the soundtrack; idling
 * −30; boosting −20; a full slide's tyres −26; purple sparks −32 (a crackle, peaky).
 */
export const CAR_MIX = {
  engine: -10,
  roar: -11,
  scrub: -15,
  squeal: -14,
  sparks: -11,
};

/**
 * The engines of the catalogue, instead of the petrol one: one loop each (`tools/audio/foley`), its
 * playback rate from idle to the redline, how far below the petrol engine it sits (dB), and how much
 * brighter its filter is than petrol's.
 */
export const ENGINE_LOOPS: Readonly<Record<Exclude<EngineId, 'petrol'>, { from: number; to: number; gainDb: number; open: number }>> = {
  mouth: { from: 0.72, to: 1.75, gainDb: 2, open: 3 },
  kazoo: { from: 0.7, to: 2, gainDb: -1, open: 2.5 },
  purr: { from: 0.8, to: 1.7, gainDb: 5, open: 4 },
  sewing: { from: 0.5, to: 2.1, gainDb: 6, open: 5 },
  spaceship: { from: 0.55, to: 2, gainDb: -4, open: 3 },
};

/** Continuous layers, at their loudest (dB). */
export const AMBIENCE_MIX = {
  wind: -8,
  highWind: -10,
  cityHum: -22,
  traffic: -23,
  crickets: -31,
  birds: -22,
  /** A pavement full of people; and the wind singing at the Moon's full pull. */
  murmur: -19,
  hollow: 4,
};

/**
 * The master chain: a gentle glue compressor and a fast limiter, both DynamicsCompressorNodes. The
 * Web Audio compressor adds its own make-up gain, (1 / full-range gain)^0.6, so `inputDb` and
 * `outputDb` trim round it. Measured (a sine into the master, see the sandbox's `masterCurve`):
 * unity gain up to −12 dBFS, −6 dBFS in comes out at −6.5, 0 dBFS at −3, and nothing gets past
 * about −2.2 dBFS; the analysis checks real renders stay under −1 dBTP.
 */
export const MASTER = {
  inputDb: -6,
  glue: { threshold: -16, knee: 8, ratio: 2, attack: 0.008, release: 0.25 },
  limiter: { threshold: -5, knee: 0, ratio: 20, attack: 0.001, release: 0.08 },
  outputDb: -0.5,
};

/** Pause: the music is ducked and muffled, the world dimmed and muffled; UI sounds stay clear. */
export const PAUSE = { musicDb: -10, musicCutoff: 700, worldDb: -9, worldCutoff: 900 };

/**
 * While somebody speaks: how far the music, the ambience and the effects step back (dB), how deep the
 * dip in the music is where words live, and how that comes and goes (time constants, s). `hold` keeps
 * everything down over the gap between two lines, so a conversation does not pump.
 */
export interface SpeechDuck {
  musicDb: number;
  wordsDb: number;
  ambienceDb: number;
  worldDb: number;
  attack: number;
  hold: number;
  release: number;
}
export const SPEECH_DUCK: SpeechDuck = { musicDb: -6, wordsDb: -5, ambienceDb: -6, worldDb: -2.5, attack: 0.06, hold: 0.45, release: 0.4 };
/** On a title card the Announcer and the orchestra are one thing: it only leaves his words alone. */
export const TITLE_DUCK: SpeechDuck = { ...SPEECH_DUCK, musicDb: -2.5, wordsDb: -6, hold: 0.1, release: 0.25 };

// ---------------------------------------------------------------------------------------------
// Gain maths

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

/**
 * A volume setting (0–1) to gain. The curve is 40·log10(v) dB: half volume is −12 dB, a tenth is
 * −40 dB, so the slider feels even across its travel; 0 is silence.
 */
export function volumeToGain(volume: number): number {
  const v = volume > 1 ? 1 : volume;
  return v > 0 ? v * v : 0;
}

/** The same curve in dB (−Infinity at 0). */
export function volumeToDb(volume: number): number {
  return gainToDb(volumeToGain(volume));
}

/** `a` → `b` as `x` goes `x0` → `x1`, clamped at both ends. */
export function mapClamp(x: number, x0: number, x1: number, a: number, b: number): number {
  let t = (x - x0) / (x1 - x0);
  if (!(t > 0)) t = 0;
  else if (t > 1) t = 1;
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  let t = (x - e0) / (e1 - e0);
  if (!(t > 0)) t = 0;
  else if (t > 1) t = 1;
  return t * t * (3 - 2 * t);
}
