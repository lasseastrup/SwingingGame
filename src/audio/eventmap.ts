/**
 * What each game event sounds like (DESIGN §13.1; the hero is the car of §3.10, its lines are
 * arms): a pure map from a `GameEvent` to a few cues (an effect with its gain, pan and pitch; a
 * musical cue in the music's key; a gust in the wind; a nudge to the soundtrack). The audio system
 * plays the cues; this file only decides them, so it is tested in Node.
 *
 * Cues are written into caller-owned objects: nothing allocates per event.
 */
import type { GameEvent, GameEventType, Hand, Medal } from '../contracts/game';
import type { SurfaceKind } from '../contracts/world';
import { mapClamp, type MusicCueId, type SfxId } from './mix';

export type CueKind = 'sfx' | 'music' | 'gust' | 'musicAction';

/** What a cue asks the soundtrack to do. */
export type MusicAction = 'none' | 'accent' | 'resolve' | 'duck';

export interface Cue {
  kind: CueKind;
  /** The effect, for 'sfx'. */
  sfx: SfxId;
  /** The musical cue, for 'music': a chime, a spark arpeggio, a ring chord. */
  music: MusicCueId;
  action: MusicAction;
  /** Gain offset on top of the sound's mix level (dB). */
  gainDb: number;
  /** −1 (left) … 1 (right). */
  pan: number;
  /** Playback-rate multiplier before the sound's random jitter. */
  rate: number;
  /** Seconds after the event. */
  delay: number;
  /**
   * Cue-specific: the streak for a chime, 1 or 2 (the last one) for sparks and rings, the flow
   * level for an accent, the duck's depth in dB, a gust's strength 0–1.
   */
  value: number;
  /** Cue-specific duration (s): how long a duck holds. */
  hold: number;
}

export function newCue(): Cue {
  return { kind: 'sfx', sfx: 'uiTap', music: 'chime', action: 'none', gainDb: 0, pan: 0, rate: 1, delay: 0, value: 0, hold: 0 };
}

/** The most cues one event produces. */
export const MAX_CUES = 4;

/** Event types that make no sound of their own, and why. */
export const SILENT_EVENTS: Readonly<Partial<Record<GameEventType, string>>> = {
  diveEnd: 'the wind falls with the speed and the music reopens its filter',
  respawned: 'the views snap to the new place; nothing happened that makes a sound',
  ringMissed: 'the interface shows the miss; a sound for failing would nag on every pass',
  // The new verbs and the story (VISION §5): not scored yet.
  trickStart: 'not scored yet',
  trickTurn: 'not scored yet',
  trickEnd: 'not scored yet',
  trickBail: 'not scored yet',
  slap: 'not scored yet',
  highFive: 'not scored yet',
  propHit: 'not scored yet',
  vehicleHit: 'not scored yet',
  pickup: 'not scored yet',
  throw: 'not scored yet',
  caught: 'not scored yet',
  chain: 'not scored yet',
  chainBanked: 'not scored yet',
  chainLost: 'not scored yet',
  fame: 'not scored yet',
  sticker: 'not scored yet',
  unlock: 'not scored yet',
  missionStart: 'not scored yet',
  missionEnd: 'not scored yet',
  objective: 'the interface shows it',
  cue: 'not scored yet',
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

/**
 * Write the cues for `e` into `out` (at least `MAX_CUES` long) and return how many there are.
 */
// The cue being written: module state rather than closures, so writing cues allocates nothing.
let target: Cue[] = [];
let count = 0;

function next(): Cue {
  const c = target[count++];
  c.kind = 'sfx';
  c.action = 'none';
  c.gainDb = 0;
  c.pan = 0;
  c.rate = 1;
  c.delay = 0;
  c.value = 0;
  c.hold = 0;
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
 * Write the cues for `e` into `out` (at least `MAX_CUES` long) and return how many there are.
 */
export function cuesForEvent(e: GameEvent, out: Cue[]): number {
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
    case 'zip':
      sfx('zip', 0, handPan(e.hand, 0.4));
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
      break;
    case 'nearMiss':
      sfx('whoosh', mapClamp(e.speed, 20, 45, -6, 0) + mapClamp(e.distance, 1.5, 0.3, 0, 2));
      gust(mapClamp(e.distance, 1.5, 0.3, 0.5, 1));
      // A cartoon "meep" (its mix entry lets one through every ten seconds at most).
      sfx('horn');
      break;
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
      music('spark', e.count >= e.total ? 2 : 1);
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
    default:
      break;
  }
  return count;
}
