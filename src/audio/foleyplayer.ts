/**
 * Plays the workshop's sounds: which take, how loud, from where. Levels come from `foley.ts`, the
 * audio from `sprites.ts`, the voices from the same limited channels as the synthesised effects.
 *
 * A sound with a position is panned and falls off with distance from the listener, who is the camera
 * (`AudioEars`, given to the audio system's `update`). Over the menu and on a set there are no ears
 * (null): then everything is heard in the middle and close by, except what the city goes on doing.
 */
import type { AudioEars } from '../contracts/systems';
import type { Vec3 } from '../contracts/world';
import { Rng } from '../core/rng';
import { FOLEY, FOLEY_IDS, RING_ROOTS, foleyGainDb, ringTake, type FoleyId, type FoleyMix } from './foley';
import { dbToGain } from './mix';
import type { SfxPlayer } from './sfxplayer';
import type { SpriteBank } from './sprites';
import { isChordTone, type Chord } from './theory';

/** Inside this distance (m) nothing gets quieter: the camera is up to ten from the car, whose arms are long. */
const NEAR = 13;
/** Every further this-many metres halve the pressure again, roughly. */
const FALL = 15;
/** Quieter than this (LUFS out) is under everything else there is, and not worth a voice. */
const LOST = -44;
/** What the story needs heard is never further down than this, wherever its cameras are. */
const STORY_FLOOR = -10;
/** Who lives in the city, and is not there when the player is not. */
const CITIZENS: ReadonlySet<FoleyId> = new Set(['woo', 'ooh', 'haha', 'oww', 'patter', 'cheer', 'gasp', 'aww', 'laugh', 'clap', 'shout', 'chant']);
/** Sounds that share the front of the stage: a second one waits for the first to have been heard (s). */
const JINGLES: ReadonlySet<FoleyId> = new Set(['success', 'fail', 'unlocked', 'fameOne', 'fameTwo', 'fameThree', 'billboardGet', 'gloveGet', 'stickerPeel']);
const JINGLE_GAP = 1.1;
/** What bounces again within `CLIMB_GAP` seconds bounces higher: a step up the pentatonic each time (semitones). */
const CLIMBS: ReadonlySet<FoleyId> = new Set(['boingBig']);
const CLIMB_GAP = 1.1;
const CLIMB: readonly number[] = [0, 2, 4, 7, 9, 12, 14, 16, 19];
/** Voice-pool numbers: after the synthesised effects'. */
const FIRST_INDEX = 100;
const INDEX = Object.fromEntries(FOLEY_IDS.map((id, i) => [id, i])) as Record<FoleyId, number>;

/** Somebody else's horn: the sound, the note it was made at, the range its chord is taken from, how many notes. */
const HONKS: readonly { id: FoleyId; root: number; lo: number; hi: number; notes: number }[] = [
  { id: 'hornCar', root: 69, lo: 64, hi: 74, notes: 2 },
  { id: 'hornTiny', root: 74, lo: 73, hi: 81, notes: 1 },
  { id: 'hornBig', root: 50, lo: 47, hi: 58, notes: 2 },
  { id: 'hornBoat', root: 38, lo: 36, hi: 47, notes: 2 },
];
const ICE_CREAM = 4;
/** The song's hook, for a van with a music box in it: MIDI note, sixteenth. */
const JINGLE: readonly (readonly [number, number])[] = [
  [86, 0],
  [83, 2],
  [90, 4],
  [81, 8],
  [83, 10],
  [86, 12],
];

export class FoleyPlayer {
  private readonly lastTake = new Int8Array(FOLEY_IDS.length).fill(-1);
  private readonly lastAt = new Float64Array(FOLEY_IDS.length).fill(-Infinity);
  private lastJingle = -Infinity;
  /** How many of what climbs there have been in a row. */
  private row = 0;
  private readonly rng: Rng;
  private hearing = false;
  /** Told that there is no city to be in just now, which is not the same as not having been told. */
  private away = false;
  private readonly at = { x: 0, y: 0, z: 0 };
  private readonly right = { x: 1, y: 0, z: 0 };
  private readonly spot = { pan: 0, gainDb: 0 };

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly world: SfxPlayer,
    private readonly ui: SfxPlayer,
    private readonly sprites: SpriteBank,
    seed: number,
  ) {
    this.rng = new Rng(seed ^ 0xf01e7);
  }

  /** Where the listener is this frame; null when that is nowhere in the city. */
  hear(e: AudioEars | null | undefined): void {
    this.hearing = !!e;
    this.away = e === null;
    if (!e) return;
    this.at.x = e.position.x;
    this.at.y = e.position.y;
    this.at.z = e.position.z;
    this.right.x = e.right.x;
    this.right.y = e.right.y;
    this.right.z = e.right.z;
  }

  /**
   * Play a sound at audio time `now` + `delay`. Returns whether it got a voice.
   *
   * @param take which variation, −1 for any but the last one heard
   * @param gainDb on top of its level in the mix
   * @param pan −1…1 on top of what its position gives
   * @param clear past the hush that silences the rest of the world
   */
  play(id: FoleyId, now: number, gainDb = 0, pan = 0, position: Vec3 | null = null, rate = 1, delay = 0, take = -1, clear = false): boolean {
    const mix = FOLEY[id];
    const i = INDEX[id];
    if (this.away && position && CITIZENS.has(id)) return false;
    let when = now + delay;
    // Two reports of the same slap arrive in the same frame.
    if (when - this.lastAt[i] < mix.minGap && when >= this.lastAt[i]) return false;
    const n = this.sprites.takes(id);
    let t = take;
    if (t < 0) {
      t = n > 1 ? Math.floor(this.rng.next() * (n - 1)) : 0;
      if (n > 1 && t >= this.lastTake[i]) t++;
      if (t >= n) t = 0;
    }
    const spot = this.place(position, mix);
    if (position && mix.lufs + gainDb + spot.gainDb < LOST) return false;
    const buf = this.sprites.buffer(this.ctx, id, t);
    if (!buf) return false;
    if (JINGLES.has(id)) {
      if (when < this.lastJingle + JINGLE_GAP && this.lastJingle - when < 6) when = this.lastJingle + JINGLE_GAP;
      this.lastJingle = when;
    }
    let r = this.sprites.inTune(id) ? rate : rate * (1 + (this.rng.next() * 2 - 1) * mix.jitter);
    if (CLIMBS.has(id)) {
      this.row = when - this.lastAt[i] < CLIMB_GAP ? Math.min(this.row + 1, CLIMB.length - 1) : 0;
      r *= Math.pow(2, CLIMB[this.row] / 12);
    }
    this.lastAt[i] = when;
    this.lastTake[i] = t;
    const level = foleyGainDb(id, this.sprites.loudness(id, t)) + gainDb + spot.gainDb;
    // Far away is mostly echo.
    const verb = Math.min(0.6, mix.verb * (1 - spot.gainDb / 12));
    const player = clear || mix.group === 'ui' ? this.ui : this.world;
    return player.play(FIRST_INDEX + i, buf, now, when, dbToGain(level), pan * (position && this.hearing ? 0.4 : 1) + spot.pan, r, verb, mix.priority, mix.maxVoices);
  }

  /** Somebody else's horn, on notes of the chord the music is on: a street full of them is in tune. */
  honk(whose: number, chord: Chord, now: number, gainDb = 0, position: Vec3 | null = null, delay = 0): void {
    if (this.away && position) return;
    if (whose === ICE_CREAM) {
      if (now - this.lastAt[INDEX.hornTiny] < 2.5) return;
      this.lastAt[INDEX.hornTiny] = now;
      for (const [midi, s] of JINGLE) {
        const take = ringTake(midi);
        this.play('chainLink', now, gainDb + 5, 0, position, Math.pow(2, (midi - RING_ROOTS[take]) / 12), delay + s * 0.085, take);
      }
      return;
    }
    const h = HONKS[whose] ?? HONKS[0];
    // No two cars quite alike: which of the chord's notes, and how long the driver leans on it.
    const from = h.lo + this.rng.int(0, 3);
    let left = h.notes;
    for (let m = from; m <= h.hi + 3 && left > 0; m++) {
      if (!isChordTone(chord, m)) continue;
      left--;
      this.play(h.id, now, gainDb, 0, position, Math.pow(2, (m - h.root) / 12), delay + (h.notes - left - 1) * 0.004, 0);
    }
  }

  /** Forget what was playing when (the audio clock was replaced). */
  reset(): void {
    this.lastAt.fill(-Infinity);
    this.lastJingle = -Infinity;
    this.row = 0;
  }

  private place(p: Vec3 | null, mix: FoleyMix): { pan: number; gainDb: number } {
    const s = this.spot;
    s.pan = 0;
    s.gainDb = 0;
    if (!p || !this.hearing) return s;
    const x = p.x - this.at.x;
    const y = p.y - this.at.y;
    const z = p.z - this.at.z;
    const d = Math.sqrt(x * x + y * y + z * z);
    if (d < 0.01) return s;
    // Never hard left: both ears hear everything in the open. And what is close is wide.
    s.pan = ((x * this.right.x + y * this.right.y + z * this.right.z) / Math.max(d, 4)) * 0.75;
    // What happens to the player rather than in a place has a side and no distance: the Moon blinks from afar.
    if (mix.group === 'ui') return s;
    if (d > NEAR) s.gainDb = -20 * Math.log10(1 + (d - NEAR) / FALL) * 1.15;
    if (mix.priority >= 8 && s.gainDb < STORY_FLOOR) s.gainDb = STORY_FLOOR;
    return s;
  }
}
