/**
 * The mix (DESIGN §13.3): every sound's level, voice limit, priority and reverb send in one table,
 * the music stems' levels, the ambience levels, the master chain, and the curve from the volume
 * settings to gain. Rendered effects are normalised to −1 dBFS peak, so `gainDb` here is the
 * effect's playback peak relative to that before the bus gains: tune the balance here, nowhere else.
 *
 * Pure data and maths: tested in Node.
 */

/** Every one-shot effect the bank renders (DESIGN §13.1). */
export const SFX_IDS = [
  // UI first: they are rendered first, because the menu needs them first.
  'uiTap',
  'uiOpen',
  'uiClose',
  'uiBack',
  'uiToggle',
  // Lines.
  'thwip',
  'attach',
  'attachWood',
  'release',
  'fizzle',
  'zip',
  // Feet and landings.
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
export const MUSIC_CUE_IDS = ['chime', 'spark', 'ringChord'] as const;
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
}

const m = (gainDb: number, maxVoices: number, priority: number, verb: number, jitter = 0.04, group: VoiceGroup = 'world'): SoundMix => ({
  gainDb,
  maxVoices,
  priority,
  verb,
  jitter,
  group,
});

export const SFX_MIX: Readonly<Record<SfxId | MusicCueId, SoundMix>> = {
  uiTap: m(-19, 3, 9, 0, 0.02, 'ui'),
  uiOpen: m(-18, 2, 9, 0, 0.02, 'ui'),
  uiClose: m(-18, 2, 9, 0, 0.02, 'ui'),
  uiBack: m(-19, 2, 9, 0, 0.02, 'ui'),
  uiToggle: m(-19, 2, 9, 0, 0.02, 'ui'),

  thwip: m(-10, 4, 6, 0.12),
  attach: m(-10, 3, 6, 0.1),
  attachWood: m(-10, 3, 6, 0.1),
  release: m(-17, 3, 4, 0.08),
  fizzle: m(-16, 2, 5, 0),
  zip: m(-11, 3, 6, 0.12),

  stepGround: m(-21, 3, 2, 0.05, 0.05),
  stepRoof: m(-21, 3, 2, 0.05, 0.05),
  stepTerrain: m(-21, 3, 2, 0.03, 0.05),
  stepWater: m(-19, 3, 2, 0.05, 0.05),
  stepWall: m(-20, 3, 2, 0.06, 0.05),
  stepWood: m(-20, 3, 2, 0.06, 0.05),
  landLight: m(-13, 2, 5, 0.08),
  landHeavy: m(-6, 2, 7, 0.1, 0.03),
  roll: m(-10, 1, 6, 0.06, 0.03),
  perch: m(-15, 1, 5, 0.06),

  wallrunStart: m(-14, 2, 5, 0.08),
  wallrunEnd: m(-16, 2, 4, 0.08),
  wallJump: m(-11, 2, 6, 0.1),
  stumble: m(-9, 1, 6, 0.08, 0.03),
  diveStart: m(-14, 1, 5, 0.06, 0.03),
  whoosh: m(-9, 2, 6, 0.06, 0.05),
  slingFire: m(-9, 1, 7, 0.1, 0.02),
  slingLaunch: m(-5, 1, 8, 0.12, 0.02),
  splashBig: m(-8, 2, 6, 0.08, 0.04),
  splashSmall: m(-14, 2, 4, 0.06, 0.05),

  ringWhoosh: m(-11, 2, 7, 0.12, 0.03),
  challengeGo: m(-8, 1, 9, 0.15, 0),
  fanfareGold: m(-5, 1, 10, 0.2, 0),
  fanfareSilver: m(-5, 1, 10, 0.2, 0),
  fanfareBronze: m(-5, 1, 10, 0.2, 0),
  fanfareDone: m(-7, 1, 10, 0.2, 0),

  chime: m(-10, 6, 8, 0.3, 0),
  spark: m(-13, 10, 6, 0.25, 0),
  ringChord: m(-14, 8, 7, 0.25, 0),
};

/** The soundtrack's layers (DESIGN §13.2). */
export const STEMS = ['pads', 'keys', 'bass', 'drumsCore', 'drumsFull', 'arp', 'lead'] as const;
export type Stem = (typeof STEMS)[number];

export interface StemMix {
  /** Stem fader at full layer intensity (dB). */
  gainDb: number;
  /** Send to the music reverb, 0–1. */
  verb: number;
}

export const STEM_MIX: Readonly<Record<Stem, StemMix>> = {
  pads: { gainDb: -14, verb: 0.35 },
  keys: { gainDb: -15, verb: 0.25 },
  bass: { gainDb: -9, verb: 0.03 },
  drumsCore: { gainDb: -8, verb: 0.08 },
  drumsFull: { gainDb: -14, verb: 0.1 },
  arp: { gainDb: -18, verb: 0.3 },
  lead: { gainDb: -14, verb: 0.28 },
};

/** Continuous layers, at their loudest (dB). */
export const AMBIENCE_MIX = {
  wind: -10,
  highWind: -18,
  cityHum: -26,
  traffic: -27,
  crickets: -33,
  birds: -24,
};

/**
 * The master chain: a gentle glue compressor and a fast limiter, both DynamicsCompressorNodes. The
 * Web Audio compressor adds its own make-up gain, (1 / full-range gain)^0.6, so `inputDb` and
 * `outputDb` trim round it; the analysis in the sandbox checks the result stays below −1 dBFS.
 */
export const MASTER = {
  inputDb: -3,
  glue: { threshold: -16, knee: 8, ratio: 2.5, attack: 0.008, release: 0.25 },
  limiter: { threshold: -6, knee: 0, ratio: 20, attack: 0.001, release: 0.08 },
  outputDb: -3.2,
};

/** Pause: the music is ducked and muffled, the world dimmed and muffled; UI sounds stay clear. */
export const PAUSE = { musicDb: -10, musicCutoff: 700, worldDb: -9, worldCutoff: 900 };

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
