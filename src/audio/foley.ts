/**
 * The mix of the workshop's sounds (`sprites.ts`): how loud each should be, how many of it at once,
 * who gives way to whom. Levels are what comes out at the default settings, in LUFS over the loudest
 * 100 ms, the same measure as the manifest's: so rendering a sound again never changes the balance.
 *
 * The yardstick: the soundtrack is about −16, somebody speaking −16. A high five is the most
 * important sound in the game and sits above both; what happens fifty times a minute sits below.
 *
 * Pure data: tested in Node.
 */
import { DEFAULT_SETTINGS } from '../contracts/game';
import { volumeToDb, type VoiceGroup } from './mix';

export interface FoleyMix {
  /** Loudness out (LUFS, loudest 100 ms) at the default settings, close by. */
  lufs: number;
  maxVoices: number;
  /** 0–10, as in `SFX_MIX`. */
  priority: number;
  /** Send to the street's reverb, 0–1. */
  verb: number;
  /** At most one every this many seconds. */
  minGap: number;
  /** ± this fraction of playback rate; sounds that are in tune ignore it. */
  jitter: number;
  group: VoiceGroup;
}

const f = (lufs: number, maxVoices: number, priority: number, verb: number, minGap = 0.04, jitter = 0.04, group: VoiceGroup = 'world'): FoleyMix => ({
  lufs,
  maxVoices,
  priority,
  verb,
  minGap,
  jitter,
  group,
});
/** Something that happens to the player rather than in a place. */
const ui = (lufs: number, maxVoices = 2, priority = 9, minGap = 0.04): FoleyMix => f(lufs, maxVoices, priority, 0, minGap, 0.015, 'ui');

export const FOLEY = {
  // Hands.
  fiveSoft: f(-15, 4, 9, 0.16),
  five: f(-11.5, 4, 9, 0.18),
  fivePerfect: f(-9.5, 3, 10, 0.24),
  fiveRing: f(-17, 6, 8, 0.3, 0),
  slapAir: f(-25, 2, 3, 0.04, 0.09),
  slapPerson: f(-15, 3, 7, 0.12),
  slapWall: f(-18, 3, 5, 0.14),
  slapSign: f(-14, 3, 7, 0.2),
  slapCar: f(-14, 3, 7, 0.14),
  slapClamp: f(-13, 3, 8, 0.16),
  slapProp: f(-17, 3, 6, 0.1),
  trickStart: f(-24, 2, 4, 0.05),
  trickTurn: f(-19, 3, 6, 0.08),
  trickEnd: f(-14, 2, 8, 0.12),
  trickBail: f(-13, 1, 8, 0.12, 0.3),
  pickup: f(-18, 2, 7, 0.05),
  throwIt: f(-19, 2, 6, 0.06),
  caught: f(-14, 2, 8, 0.12),
  dropped: f(-16, 2, 7, 0.1),
  chainLink: f(-21, 4, 7, 0.18, 0.03),
  bank: ui(-15, 2),
  bankBig: ui(-12, 1),
  chainLost: ui(-21, 1),
  gloveGet: ui(-13),
  boltGet: ui(-17, 3, 8, 0.05),
  billboardGet: ui(-12),
  stickerPeel: ui(-15),

  // Things that get in the way.
  bin: f(-13, 3, 6, 0.16),
  cone: f(-17, 4, 5, 0.1),
  hydrant: f(-14, 1, 7, 0.1, 0.3),
  mailbox: f(-14, 2, 6, 0.14),
  newsbox: f(-14, 2, 6, 0.12),
  bench: f(-16, 2, 5, 0.12),
  cafeChair: f(-16, 4, 5, 0.12),
  cafeTable: f(-15, 3, 5, 0.12),
  parasol: f(-17, 2, 5, 0.1),
  planter: f(-14, 2, 6, 0.12),
  melon: f(-14, 5, 6, 0.08, 0.02),
  crate: f(-14, 3, 6, 0.12),
  cardboardBox: f(-18, 4, 4, 0.08),
  barrier: f(-15, 3, 5, 0.12),
  sign: f(-15, 3, 6, 0.16),
  parkingMeter: f(-15, 2, 6, 0.12),
  barrel: f(-13, 2, 6, 0.16),
  binBag: f(-18, 3, 4, 0.06),
  gnome: f(-14, 3, 7, 0.14),
  flamingo: f(-16, 3, 6, 0.08),
  lamp: f(-14, 2, 6, 0.16),
  pizzaBox: f(-19, 4, 5, 0.06),
  hat: f(-21, 3, 4, 0.05),
  mattress: f(-15, 2, 6, 0.06),
  football: f(-15, 3, 6, 0.1),
  duck: f(-14, 4, 7, 0.08),
  drum: f(-13, 3, 7, 0.14),
  letter: f(-19, 3, 5, 0.06),
  clamp: f(-15, 2, 6, 0.14),
  glove: f(-17, 2, 6, 0.06),
  balloon: f(-15, 3, 6, 0.12),
  teddy: f(-15, 2, 6, 0.06),

  // Vehicles.
  carBump: f(-14, 3, 7, 0.12, 0.08),
  bigBump: f(-12, 2, 7, 0.16, 0.1),
  smallBump: f(-16, 3, 6, 0.1, 0.08),
  softBump: f(-15, 2, 6, 0.12, 0.1),
  carCrash: f(-13, 3, 8, 0.18, 0.07),
  bigCrash: f(-12, 2, 8, 0.22, 0.09),
  carLand: f(-13, 3, 7, 0.12, 0.1),
  carGrab: f(-17, 2, 6, 0.1, 0.08),
  hornCar: f(-20, 6, 6, 0.22, 0),
  hornTiny: f(-21, 4, 6, 0.22, 0),
  hornBig: f(-18, 4, 6, 0.24, 0),
  hornBoat: f(-14, 3, 7, 0.3, 0),

  // The story, near by.
  armPop: ui(-8, 1, 10, 0.2),
  recordScratch: ui(-11, 1, 10, 0.2),
  paperShuffle: ui(-24, 1, 7, 0.2),
  lightsOn: ui(-13, 1, 9, 0.2),
  curtainFall: ui(-14, 1, 9, 0.2),
  questionAppear: ui(-14, 1, 9, 0.1),
  questionFall: ui(-15, 1, 9, 0.1),
  questionBounce: ui(-14, 2, 9, 0.06),
  moonStir: ui(-14, 1, 9, 0.5),
  moonBlink: ui(-14, 1, 9, 0.2),
  hug: f(-15, 1, 9, 0.1, 0.4),
  floatUp: ui(-15, 1, 8, 0.5),
  phoneRing: ui(-16, 1, 9, 0.5),
  phonePickUp: ui(-20, 1, 8, 0.2),
  phoneHangUp: ui(-19, 1, 8, 0.2),
  camera: f(-15, 3, 8, 0.1, 0.06),
  ticketPrint: f(-17, 2, 8, 0.1, 0.2),
  clampFly: f(-17, 3, 8, 0.1),
  clampLock: f(-12, 2, 9, 0.16),
  clampBreak: f(-11, 2, 9, 0.18),
  moo: f(-14, 2, 8, 0.2, 0.3),
  meow: f(-15, 2, 8, 0.12, 0.2),
  purr: f(-20, 1, 6, 0.05, 1),
  splatBig: f(-11, 2, 9, 0.12, 0.1),
  boingBig: f(-13, 4, 8, 0.12, 0.08),
  bellDing: f(-14, 2, 8, 0.25, 0.08),
  dingDong: f(-15, 1, 8, 0.16, 0.5),
  // Many at a time, and no two at the same moment.
  firework: f(-13, 6, 8, 0.3, 0.07, 0.12),
  timerTick: ui(-24, 1, 7, 0.1),
  timerWarn: ui(-18, 1, 9, 0.2),
  countBeep: ui(-15, 1, 9, 0.2),
  goBeep: ui(-12, 1, 10, 0.2),
  equip: ui(-17, 2, 9, 0.06),
  stampDown: ui(-13, 2, 9, 0.1),
  clapper: ui(-15, 1, 9, 0.5),
  objective: ui(-20, 1, 8, 0.5),

  // The story, everywhere.
  setCrash: ui(-8, 1, 10, 1),
  titleOne: ui(-7, 1, 10, 0.2),
  titleTwo: ui(-6, 1, 10, 0.2),
  titleOut: ui(-17, 1, 8, 0.2),
  giantFive: ui(-4, 1, 10, 1),
  giantWave: ui(-8, 1, 10, 1),
  moonWake: ui(-10, 1, 10, 2),
  success: ui(-12, 1, 10, 0.5),
  fail: ui(-14, 1, 10, 0.5),
  unlocked: ui(-13, 1, 10, 0.5),
  fameOne: ui(-12, 1, 10, 0.5),
  fameTwo: ui(-11, 1, 10, 0.5),
  fameThree: ui(-10, 1, 10, 0.5),

  // Whoever happens to be standing there: two or three of them.
  woo: f(-16.5, 3, 6, 0.2, 0.25, 0.05),
  ooh: f(-19, 2, 5, 0.2, 2.6, 0.05),
  haha: f(-19, 2, 5, 0.18, 2, 0.05),
  oww: f(-18, 2, 6, 0.18, 1.5, 0.05),
  patter: f(-21, 2, 5, 0.16, 1.2, 0.04),

  // The whole street.
  cheer: f(-14, 2, 8, 0, 0.5, 0.02),
  gasp: f(-15, 2, 8, 0, 0.5, 0.02),
  aww: f(-16, 2, 8, 0, 0.5, 0.02),
  laugh: f(-16, 2, 8, 0, 0.5, 0.02),
  clap: f(-18, 2, 8, 0, 0.5, 0.02),
  shout: f(-15, 2, 8, 0, 0.3, 0.02),
  chant: f(-13, 1, 8, 0, 1, 0),

  // What the car says.
  'horn-beep': f(-14, 2, 9, 0.16, 0.12, 0),
  'horn-clown': f(-14, 2, 9, 0.14, 0.12, 0.02),
  'horn-moo': f(-13, 2, 9, 0.2, 0.12, 0.04),
  'horn-gary': f(-14, 2, 9, 0.06, 0.12, 0),
  'horn-opera': f(-14, 2, 9, 0.1, 0.2, 0),
  'horn-duck': f(-14, 2, 9, 0.14, 0.12, 0.03),
  'horn-doorbell': f(-15, 2, 9, 0.1, 0.12, 0),
  'horn-trombone': f(-13, 2, 9, 0.18, 0.12, 0),
  'horn-crowd': f(-13, 2, 9, 0.2, 0.12, 0.02),
  'horn-meow': f(-14, 2, 9, 0.16, 0.12, 0.04),
} as const satisfies Record<string, FoleyMix>;

export type FoleyId = keyof typeof FOLEY;
export const FOLEY_IDS = Object.keys(FOLEY) as FoleyId[];

/** Loops, played by the ambience and the car rather than as one-shots. */
export const FOLEY_LOOPS = ['murmur', 'engine-mouth', 'engine-kazoo', 'engine-purr', 'engine-sewing', 'engine-spaceship'] as const;

/** The packs every game needs, in the order they are fetched. Horns and engines come with the loadout. */
export const FOLEY_PACKS = ['hands', 'things', 'people', 'story', 'big', 'crowd', 'street', 'sky'] as const;

const SETTING = volumeToDb(DEFAULT_SETTINGS.sfxVolume);

/** Gain (dB) that brings a take as loud as `loud` to its level in the mix. */
export function foleyGainDb(id: FoleyId, loud: number): number {
  return FOLEY[id].lufs - loud - SETTING;
}

/**
 * Pitched foley climbs the major pentatonic of the soundtrack's key, which agrees with every chord
 * it uses: D5 for the first in a row, a step per link, turning about at the top.
 */
const LADDER: readonly number[] = [74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98];
export function ladderNote(step: number): number {
  const top = LADDER.length - 1;
  const s = Math.max(0, Math.round(step));
  if (s <= top) return LADDER[s];
  // Past the top it trills between the last three, so a very long chain still moves.
  return LADDER[top - ((s - top) % 3)];
}

/** What the three takes of `fiveRing` and of `chainLink` were tuned to. */
export const RING_ROOTS: readonly number[] = [74, 81, 86];

/** The take of either nearest to a note. */
export function ringTake(midi: number): number {
  let best = 0;
  for (let i = 1; i < RING_ROOTS.length; i++) if (Math.abs(RING_ROOTS[i] - midi) < Math.abs(RING_ROOTS[best] - midi)) best = i;
  return best;
}
