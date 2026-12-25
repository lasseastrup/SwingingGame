/**
 * What each game event sounds like (DESIGN §13.1, VISION §5; the hero is the car of §3.10, its lines
 * are arms): a pure map from a `GameEvent` to a few cues (an effect with its gain, pan and pitch; a
 * musical cue in the music's key; a gust in the wind; a nudge to the soundtrack). The audio system
 * plays the cues; this file only decides them, so it is tested in Node.
 *
 * Some things are told twice (a slap on a van is a `slap` and a `vehicleHit`): both name the same
 * sound, and the sound's own minimum gap lets one through.
 *
 * Cues are written into caller-owned objects: nothing allocates per event.
 */
import type { CueId, GameEvent, GameEventType, Hand, Medal, SlapHit } from '../contracts/game';
import type { VehicleKind } from '../contracts/life';
import type { LeafSort, SurfaceKind, Vec3 } from '../contracts/world';
import { RING_ROOTS, ladderNote, ringTake, type FoleyId } from './foley';
import { mapClamp, type MusicCueId, type SfxId } from './mix';

/**
 * `sfx` an effect of the synthesised bank, `foley` one from the workshop's packs, `music` notes in the
 * music's key, `honk` somebody else's horn as a chord of that key, `horn` the hero's own, `gust` the
 * wind, `hush` everything but this moment goes quiet, `musicAction` a nudge to the soundtrack.
 */
export type CueKind = 'sfx' | 'foley' | 'music' | 'honk' | 'horn' | 'gust' | 'hush' | 'musicAction';

/**
 * What a cue asks the soundtrack to do. `derail`: the band falls apart. `cut`: the needle is off the
 * record. `slam`, `answer`, `titleOut`: a title's words land, its question mark hits the ground, it
 * leaves. `five`, `cheer`: the finale holds its breath, and everybody jumps up.
 */
export type MusicAction = 'none' | 'accent' | 'resolve' | 'duck' | 'derail' | 'cut' | 'slam' | 'answer' | 'titleOut' | 'five' | 'cheer';

/** Whose horn, for `honk`. */
export const HONK = { car: 0, tiny: 1, big: 2, boat: 3, icecream: 4 } as const;

export interface Cue {
  kind: CueKind;
  /** The effect, for 'sfx'. */
  sfx: SfxId;
  /** The effect, for 'foley', and which take of it (−1: any but the last one heard). */
  foley: FoleyId;
  take: number;
  /** The musical cue, for 'music': a chime, a spark arpeggio, a ring chord, the note that says "now". */
  music: MusicCueId;
  action: MusicAction;
  /** Gain offset on top of the sound's mix level (dB). */
  gainDb: number;
  /** −1 (left) … 1 (right). */
  pan: number;
  /** Where it is, when that matters (the event's own object: read it now, do not keep it). */
  position: Vec3 | null;
  /** Playback-rate multiplier before the sound's random jitter. */
  rate: number;
  /** Seconds after the event. */
  delay: number;
  /**
   * Cue-specific: the streak for a chime, 1 or 2 (the last one) for sparks and rings, the flow
   * level for an accent, the depth of a duck or a hush in dB, a gust's or a slam's strength 0–1,
   * whose horn.
   */
  value: number;
  /** Cue-specific duration (s): how long a duck or a hush holds. */
  hold: number;
  /** For 'foley': heard through a hush, which is there to make room for it. */
  clear: boolean;
}

export function newCue(): Cue {
  return { kind: 'sfx', sfx: 'uiTap', foley: 'five', take: -1, music: 'chime', action: 'none', gainDb: 0, pan: 0, position: null, rate: 1, delay: 0, value: 0, hold: 0, clear: false };
}

/** The most cues one event produces. */
export const MAX_CUES = 6;

/** Event types that make no sound of their own, and why. */
export const SILENT_EVENTS: Readonly<Partial<Record<GameEventType, string>>> = {
  diveEnd: 'the wind falls with the speed and the music reopens its filter',
  respawned: 'the views snap to the new place; nothing happened that makes a sound',
};

/**
 * The drift's charge pings higher per level, staying in the music's key: A, then B, then D (its
 * second note E, F♯, A). Playback rates on the A6 render.
 */
export const CHARGE_RATE: readonly number[] = [1, 1, Math.pow(2, 2 / 12), Math.pow(2, 5 / 12)];

/** Hand → pan for the lines (DESIGN §13.1: a line is panned to its hand's side). */
export function handPan(hand: Hand, amount: number): number {
  return hand === 'left' ? -amount : amount;
}

/** Needles are thinner than leaves and sound it; a palm has few leaves, and they are the size of a door. */
const LEAF_RATE: Readonly<Record<LeafSort, number>> = { leaves: 1, petals: 1.08, needles: 1.22, fronds: 0.76 };

const FOOTSTEP: Readonly<Record<SurfaceKind, SfxId>> = {
  ground: 'stepGround',
  roof: 'stepRoof',
  wall: 'stepWall',
  terrain: 'stepTerrain',
  water: 'stepWater',
  tree: 'stepWood',
  prop: 'stepWood',
};

const FANFARE: Readonly<Record<Medal, SfxId>> = { gold: 'fanfareGold', silver: 'fanfareSilver', bronze: 'fanfareBronze' };

/** Fanfare lengths (s), for how long the music ducks under them. */
export const FANFARE_HOLD: Readonly<Record<'gold' | 'silver' | 'bronze' | 'none', number>> = {
  gold: 2.6,
  silver: 2.0,
  bronze: 1.4,
  none: 1.4,
};

/** What a slap sounds like by what it met. A hand's is its `highFive`. */
const SLAP: Readonly<Record<Exclude<SlapHit, 'hand'>, FoleyId>> = {
  air: 'slapAir',
  person: 'slapPerson',
  prop: 'slapProp',
  vehicle: 'slapCar',
  wall: 'slapWall',
  clamp: 'slapClamp',
  sign: 'slapSign',
};

/** What bumping into one sounds like, and its horn (−1: it has none). */
const VEHICLE: Readonly<Record<VehicleKind, readonly [bump: FoleyId, crash: FoleyId, honk: number]>> = {
  hatchback: ['carBump', 'carCrash', HONK.car],
  sedan: ['carBump', 'carCrash', HONK.car],
  taxi: ['carBump', 'carCrash', HONK.car],
  van: ['carBump', 'carCrash', HONK.car],
  pickup: ['carBump', 'carCrash', HONK.car],
  pizza: ['smallBump', 'carCrash', HONK.tiny],
  icecream: ['carBump', 'carCrash', HONK.icecream],
  hotdog: ['carBump', 'carCrash', HONK.car],
  limo: ['carBump', 'bigCrash', HONK.car],
  dnv: ['carBump', 'carCrash', HONK.car],
  scooter: ['smallBump', 'smallBump', HONK.tiny],
  bus: ['bigBump', 'bigCrash', HONK.big],
  truck: ['bigBump', 'bigCrash', HONK.big],
  garbage: ['bigBump', 'bigCrash', HONK.big],
  tractor: ['bigBump', 'bigCrash', HONK.big],
  boat: ['softBump', 'softBump', HONK.boat],
  blimp: ['softBump', 'softBump', HONK.boat],
  balloon: ['softBump', 'softBump', -1],
};

/** The story's moments that are one sound and nothing else; the rest are written out in `cue`. */
const MOMENT: Readonly<Partial<Record<CueId, FoleyId>>> = {
  paperShuffle: 'paperShuffle',
  lightsOn: 'lightsOn',
  curtainFall: 'curtainFall',
  questionFall: 'questionFall',
  questionAppear: 'questionAppear',
  moonStir: 'moonStir',
  moonBlink: 'moonBlink',
  hug: 'hug',
  float: 'floatUp',
  crowdGasp: 'gasp',
  crowdAww: 'aww',
  crowdLaugh: 'laugh',
  crowdClap: 'clap',
  crowdChant: 'chant',
  phoneRing: 'phoneRing',
  phonePickUp: 'phonePickUp',
  phoneHangUp: 'phoneHangUp',
  camera: 'camera',
  ticketPrint: 'ticketPrint',
  clampFly: 'clampFly',
  clampLock: 'clampLock',
  clampBreak: 'clampBreak',
  moo: 'moo',
  meow: 'meow',
  purr: 'purr',
  splat: 'splatBig',
  boing: 'boingBig',
  bell: 'bellDing',
  doorbell: 'dingDong',
  firework: 'firework',
  timerTick: 'timerTick',
  timerWarn: 'timerWarn',
  countdown: 'countBeep',
  go: 'goBeep',
  cash: 'bank',
  equip: 'equip',
  stamp: 'stampDown',
};

/** The same from two or three people, when it is only whoever happened to be standing there. */
const FEW: Readonly<Partial<Record<CueId, FoleyId>>> = {
  crowdCheer: 'woo',
  crowdGasp: 'ooh',
  crowdLaugh: 'haha',
  crowdAww: 'oww',
  crowdClap: 'patter',
};

/** After the giant high five: silence, then the wave (s). */
export const GIANT_SILENCE = 1.15;
/** After somebody's hand, when the story looks at it from close by: time stands still for about this long (s). */
export const HAND_SILENCE = 0.7;

// The cue being written: module state rather than closures, so writing cues allocates nothing.
let target: Cue[] = [];
let count = 0;

function next(): Cue {
  const c = target[count++];
  c.kind = 'sfx';
  c.action = 'none';
  c.take = -1;
  c.gainDb = 0;
  c.pan = 0;
  c.position = null;
  c.rate = 1;
  c.delay = 0;
  c.value = 0;
  c.hold = 0;
  c.clear = false;
  return c;
}

function sfx(id: SfxId, gainDb = 0, pan = 0, rate = 1): Cue {
  const c = next();
  c.sfx = id;
  c.gainDb = gainDb;
  c.pan = pan;
  c.rate = rate;
  return c;
}

function foley(id: FoleyId, position: Vec3 | null = null, gainDb = 0, rate = 1, delay = 0): Cue {
  const c = next();
  c.kind = 'foley';
  c.foley = id;
  c.position = position;
  c.gainDb = gainDb;
  c.rate = rate;
  c.delay = delay;
  return c;
}

/** One of the pitched ones, at a note of the ladder. */
function tuned(id: 'fiveRing' | 'chainLink', midi: number, position: Vec3 | null, gainDb: number, delay = 0): Cue {
  const take = ringTake(midi);
  const c = foley(id, position, gainDb, Math.pow(2, (midi - RING_ROOTS[take]) / 12), delay);
  c.take = take;
  return c;
}

function honk(whose: number, position: Vec3 | null, gainDb = 0, delay = 0): Cue {
  const c = next();
  c.kind = 'honk';
  c.value = whose;
  c.position = position;
  c.gainDb = gainDb;
  c.delay = delay;
  return c;
}

function music(id: MusicCueId, value: number, gainDb = 0): Cue {
  const c = next();
  c.kind = 'music';
  c.music = id;
  c.value = value;
  c.gainDb = gainDb;
  return c;
}

function action(a: MusicAction, value: number, hold = 0): Cue {
  const c = next();
  c.kind = 'musicAction';
  c.action = a;
  c.value = value;
  c.hold = hold;
  return c;
}

function gust(strength: number): Cue {
  const c = next();
  c.kind = 'gust';
  c.value = strength;
  return c;
}

/**
 * Write the cues for `e` into `out` (at least `MAX_CUES` long) and return how many there are. `few`: if
 * it is a crowd, it is a small one.
 */
export function cuesForEvent(e: GameEvent, out: Cue[], few = false): number {
  target = out;
  count = 0;
  switch (e.type) {
    case 'lineFired':
      sfx('thwip', 0, handPan(e.hand, 0.55));
      break;
    case 'lineAttached':
      sfx(e.surface === 'tree' || e.surface === 'prop' ? 'attachWood' : 'attach', 0, handPan(e.hand, 0.35));
      break;
    case 'lineFizzled':
      sfx('fizzle', 0, handPan(e.hand, 0.5));
      break;
    case 'lineReleased':
      sfx('release', mapClamp(e.quality, 0, 1, -4, 0), handPan(e.hand, 0.3));
      if (e.perfect) music('chime', Math.max(1, e.streak));
      break;
    case 'swingLow': {
      // As much air as there is speed, and more of it near the road, which throws it back.
      const near = mapClamp(e.altitude, 14, 4, 0, 2.5);
      sfx('swoop', mapClamp(e.speed, 13, 36, -16, -2) + near, handPan(e.hand, -0.12), mapClamp(e.speed, 14, 38, 0.86, 1.14));
      sfx('strain', mapClamp(e.speed, 13, 36, -9, 0), handPan(e.hand, 0.35), mapClamp(e.speed, 14, 38, 0.92, 1.1));
      gust(mapClamp(e.speed, 15, 38, 0.1, 0.6));
      break;
    }
    case 'swingSweet':
      // The question a perfect release answers.
      music('sweet', 1);
      break;
    case 'zip':
      sfx('zip', 0, handPan(e.hand, 0.4));
      break;
    case 'haul':
      // A zip with a house on the other end: the arm takes the strain, and up it goes.
      sfx('zip', 2, handPan(e.hand, 0.3), 0.84);
      sfx('strain', 0, handPan(e.hand, 0.3), 0.92);
      gust(0.5);
      break;
    case 'perched':
      sfx('perch');
      break;
    case 'slingshotFired':
      sfx('slingFire');
      break;
    case 'slingshotLaunched':
      sfx('slingLaunch', mapClamp(e.speed, 15, 45, -6, 0));
      gust(mapClamp(e.speed, 15, 45, 0.4, 1));
      action('duck', -4, 0.5);
      break;
    case 'landed':
      if (e.surface === 'water') {
        sfx(e.impact >= 9 ? 'splashBig' : 'splashSmall', mapClamp(e.impact, 2, 20, -6, 0));
      } else if (e.roll) {
        sfx('roll');
        sfx('landHeavy', mapClamp(e.impact, 9, 30, -9, -3), 0, mapClamp(e.impact, 9, 30, 1.02, 0.9));
      } else if (e.impact >= 9) {
        sfx('landHeavy', mapClamp(e.impact, 9, 25, -5, 0), 0, mapClamp(e.impact, 9, 25, 1.02, 0.9));
      } else {
        sfx('landLight', mapClamp(e.impact, 1, 9, -10, 0));
      }
      break;
    case 'footstep':
      // The car has no feet: the simulation's steps are the tyres' texture on each surface, a
      // little brighter and busier with speed.
      sfx(FOOTSTEP[e.surface], mapClamp(e.speed, 2, 21, -10, 0), handPan(e.foot, 0.1), mapClamp(e.speed, 2, 21, 0.94, 1.06));
      // Up a wall it goes hand over hand, and a glove pats on at every step.
      if (e.climb) sfx('attach', -11, handPan(e.foot, 0.3), 1.12);
      break;
    case 'wallrunStart':
      sfx('wallrunStart');
      break;
    case 'wallrunEnd':
      sfx('wallrunEnd');
      break;
    case 'wallJump':
      sfx('wallJump', 0, handPan(e.hand, 0.3));
      break;
    case 'stumble':
      sfx('stumble');
      break;
    case 'diveStart':
      sfx('diveStart');
      break;
    case 'diveEnd':
      break;
    case 'leap':
      sfx('hop');
      break;
    case 'driftStart':
      // The tail swings out to the outside of the turn, where the tyres let go.
      sfx('driftChirp', 0, handPan(e.side, -0.25));
      break;
    case 'driftLevel':
      if (e.level > 0) sfx('driftCharge', mapClamp(e.level, 1, 3, -3, 0), 0, CHARGE_RATE[e.level]);
      break;
    case 'driftEnd':
      sfx('driftRelease', e.level > 0 ? 0 : -5);
      break;
    case 'boost': {
      const level = e.level > 0 ? e.level : 1;
      sfx('boostFire', mapClamp(level, 1, 3, -4, 0), 0, mapClamp(level, 1, 3, 1.04, 0.94));
      gust(mapClamp(level, 1, 3, 0.35, 0.8));
      break;
    }
    case 'respawned':
      break;
    case 'ringMissed':
      // Once for each ring, and no more than the interface's own "never mind".
      sfx('uiBack', 2);
      break;
    case 'nearMiss':
      sfx('whoosh', mapClamp(e.speed, 20, 45, -6, 0) + mapClamp(e.distance, 1.5, 0.3, 0, 2));
      gust(mapClamp(e.distance, 1.5, 0.3, 0.5, 1));
      // The hero leans on the horn (its mix entry lets that through every ten seconds at most).
      sfx('horn').kind = 'horn';
      break;
    case 'leaves': {
      const rate = LEAF_RATE[e.sort];
      if (e.what === 'in') sfx('leafBurst', mapClamp(e.strength, 0.12, 0.9, -13, 0), 0, rate * mapClamp(e.strength, 0.1, 1, 0.93, 1.06));
      else if (e.what === 'out') sfx('leafBurst', mapClamp(e.strength, 0.12, 0.9, -17, -5), 0, rate * 1.12);
      else if (e.what === 'knock') sfx('treeKnock', mapClamp(e.strength, 0.2, 1, -9, 0), 0, mapClamp(e.strength, 0.2, 1, 1.06, 0.97));
      else sfx('leafRustle', e.what === 'hold' ? -2 : mapClamp(e.strength, 0.1, 0.9, -8, 0), 0, rate);
      break;
    }
    case 'waterEnter':
      sfx('splashBig');
      break;
    case 'waterExit':
      sfx('splashSmall');
      break;
    case 'flowLevel':
      if (e.level > e.previous) action('accent', e.level);
      break;
    case 'collect':
      if (e.kind === 'bolt') foley('boltGet');
      else if (e.kind === 'glove') foley('gloveGet');
      else if (e.kind === 'billboard') foley('billboardGet');
      if (e.kind === 'spark' || e.count >= e.total) music('spark', e.count >= e.total ? 2 : 1).delay = e.kind === 'spark' ? 0 : 0.35;
      break;
    case 'ringPassed': {
      const last = e.index >= e.total - 1;
      sfx('ringWhoosh');
      music('ringChord', last ? 2 : 1);
      if (last) action('resolve', 1);
      break;
    }
    case 'challengeStart':
      sfx('challengeGo');
      action('duck', -6, 0.6);
      break;
    case 'challengeEnd':
      sfx(e.medal ? FANFARE[e.medal] : 'fanfareDone');
      action('duck', -10, FANFARE_HOLD[e.medal ?? 'none']);
      if (e.best) music('spark', 2, -3).delay = FANFARE_HOLD[e.medal ?? 'none'] * 0.8;
      break;
    case 'ui':
      switch (e.action) {
        case 'tap':
          sfx('uiTap');
          break;
        case 'open':
          sfx('uiOpen');
          break;
        case 'close':
          sfx('uiClose');
          break;
        case 'back':
          sfx('uiBack');
          break;
        case 'toggle':
          sfx('uiToggle');
          break;
      }
      break;
    case 'trickStart':
      foley('trickStart');
      break;
    case 'trickTurn':
      // Every turn whirrs a little higher and louder: it is winding up.
      foley('trickTurn', null, mapClamp(e.turns, 1, 5, -2, 2), mapClamp(e.turns, 1, 6, 1, 1.35));
      break;
    case 'trickEnd':
      foley('trickEnd', null, mapClamp(e.turns, 1, 4, -3, 1));
      break;
    case 'trickBail':
      foley('trickBail');
      break;
    case 'slap':
      if (e.hit !== 'hand') foley(SLAP[e.hit], e.position).pan = handPan(e.hand, 0.3);
      break;
    case 'highFive': {
      const perfect = e.quality >= 0.8;
      const note = ladderNote(e.chain - 1);
      foley(perfect ? 'fivePerfect' : e.quality >= 0.4 || e.who ? 'five' : 'fiveSoft', e.position).pan = handPan(e.hand, 0.25);
      tuned('fiveRing', note, e.position, mapClamp(e.quality, 0, 1, -6, 0), 0.004);
      if (perfect) tuned('fiveRing', note + 12 <= 98 ? note + 12 : note, e.position, -8, 0.05);
      // Every fifth in a row the street shouts, every tenth it cheers.
      if (e.chain > 0 && e.chain % 10 === 0) foley('cheer', null, 0, 1, 0.12);
      else if (e.chain > 0 && e.chain % 5 === 0) foley('shout', null, 0, 1, 0.14);
      break;
    }
    case 'propHit':
      foley(e.prop, e.position, mapClamp(e.speed, 1.5, 15, -10, 1), mapClamp(e.speed, 2, 20, 0.96, 1.05));
      if (e.slapped) foley('slapProp', e.position);
      break;
    case 'vehicleHit': {
      const [bump, crash, whose] = VEHICLE[e.vehicle];
      if (e.how === 'slap') {
        foley('slapCar', e.position);
        if (whose >= 0) honk(whose, e.position, 0, 0.07);
      } else if (e.how === 'grab') foley('carGrab', e.position);
      // (What it has to say about that it says itself, from up there: src/life/traffic.)
      else if (e.how === 'crash') foley(crash, e.position, mapClamp(e.speed, 3, 18, -9, 1), mapClamp(e.speed, 3, 26, 1.06, 0.97));
      else {
        foley(e.how === 'land' ? 'carLand' : bump, e.position, mapClamp(e.speed, 2, 18, -10, 1), mapClamp(e.speed, 2, 24, 1.03, 0.95));
        // A real knock gets an opinion.
        if (whose >= 0 && e.speed > 7) honk(whose, e.position, -3, 0.32);
      }
      break;
    }
    case 'vehicleDown':
      foley('carLand', e.position, mapClamp(e.speed, 2.5, 9, -11, 0), VEHICLE[e.vehicle][1] === 'bigCrash' ? 0.8 : 1);
      break;
    case 'pickup':
      foley('pickup', e.position);
      if (e.item === 'cat') foley('meow', e.position, -3, 1, 0.08);
      break;
    case 'throw':
      foley('throwIt', e.position);
      if (e.item === 'cat') foley('meow', e.position, 0, 1.12, 0.05);
      break;
    case 'caught':
      if (e.good) foley('caught', e.position);
      else if (e.item === 'pizza' || e.item === 'icecream') foley('splatBig', e.position, -3);
      else foley('dropped', e.position);
      break;
    case 'chain':
      tuned('chainLink', ladderNote(e.links - 1), null, mapClamp(e.links, 1, 10, -4, 2), 0.02);
      break;
    case 'chainBanked':
      if (e.links >= 8 || e.multiplier >= 5) {
        foley('bankBig');
        action('accent', 3);
      } else foley('bank', null, mapClamp(e.links, 1, 8, -5, 0));
      break;
    case 'chainLost':
      foley('chainLost');
      break;
    case 'fame': {
      const size = e.level >= 6 ? 2 : e.level >= 3 ? 1 : 0;
      foley(FAME[size]);
      action('duck', -11, FAME_HOLD[size]);
      break;
    }
    case 'sticker':
      foley('stickerPeel');
      break;
    case 'unlock':
      foley('unlocked');
      action('duck', -9, 1.7);
      break;
    case 'missionStart':
      foley('clapper');
      break;
    case 'missionEnd':
      foley('success');
      action('duck', -11, 1.8);
      break;
    case 'objective':
      foley('objective');
      break;
    case 'cue':
      moment(e.cue, e.position ?? null, e.strength ?? 1, few);
      break;
    default:
      break;
  }
  return count;
}

const FAME = ['fameOne', 'fameTwo', 'fameThree'] as const;
const FAME_HOLD = [1.7, 2.8, 3.7] as const;

function moment(id: CueId, position: Vec3 | null, strength: number, few: boolean): void {
  const some = few ? FEW[id] : undefined;
  if (some) {
    foley(some, position, mapClamp(strength, 0, 1, -8, 0));
    return;
  }
  const gain = mapClamp(strength, 0, 1, -14, 0);
  const one = MOMENT[id];
  if (one) {
    foley(one, position, gain);
    return;
  }
  switch (id) {
    case 'armPop':
      foley('armPop', null, gain);
      action('derail', 0);
      break;
    case 'recordScratch':
      foley('recordScratch', null, gain);
      action('cut', 0);
      break;
    case 'setCrash':
      foley('setCrash', null, gain);
      action('duck', -14, 4);
      break;
    case 'titleSlam':
      // The card calls each of its landings: CAR WITH at a little over half, the word at full
      // strength. A card with nothing to prove only sets its word down.
      if (strength <= 0.3) foley('titleOne', null, -15);
      else if (strength < 0.59) foley('titleOne', null, -1);
      else foley('titleTwo', null, mapClamp(strength, 0.6, 1, -2, 0));
      action('slam', strength);
      break;
    case 'titleOut':
      foley('titleOut', null, gain);
      action('titleOut', 0);
      break;
    case 'questionBounce':
      foley('questionBounce', null, gain);
      action('answer', 0);
      break;
    case 'moonWake':
      foley('moonWake', null, gain);
      action('duck', -12, 4.5);
      break;
    case 'giantFive': {
      // The Moon's: the biggest sound in the game; then nothing at all; then what it did to the air.
      // Anybody else's is as big as a hand can be, and leaves only its own ring, while time stands still.
      const moon = strength >= 0.95;
      foley('giantFive', null, moon ? 0 : mapClamp(strength, 0.4, 0.9, -7, -3));
      const h = next();
      h.kind = 'hush';
      h.value = moon ? -70 : -30;
      h.hold = moon ? GIANT_SILENCE : HAND_SILENCE;
      if (moon) foley('giantWave', null, 0, 1, GIANT_SILENCE);
      else {
        tuned('fiveRing', 86, null, -1, 0.03).clear = true;
        tuned('fiveRing', 93, null, -4, 0.12).clear = true;
      }
      action('five', 0);
      break;
    }
    case 'gust':
      gust(mapClamp(strength, 0, 1, 0, 1));
      sfx('whoosh', mapClamp(strength, 0, 1, -10, 0));
      break;
    case 'crowdCheer':
      foley('cheer', position, gain);
      foley('clap', position, gain, 1, 0.25);
      action('cheer', 0);
      break;
    case 'honk':
      honk(HONK.car, position, gain);
      break;
    case 'success':
    case 'fail':
      foley(id, null, gain);
      action('duck', -11, 1.8);
      break;
    default:
      break;
  }
}
