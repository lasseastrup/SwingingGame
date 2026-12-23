/**
 * Which soundtrack layers play when (DESIGN §13.2):
 *
 * | Situation            | Layers                         |
 * | -------------------- | ------------------------------ |
 * | Menu                 | pads and a soft arpeggio       |
 * | Driving about, slow  | pads, bass                     |
 * | Swinging, or driving | + drums (and chord stabs)      |
 * | near top speed       |                                |
 * | Flow level 2         | + full drums and arpeggio      |
 * | Flow level 3         | + lead melody                  |
 * | Challenge            | the driving variant, drums on  |
 * | Results              | a calm groove                  |
 *
 * The band's guests (guests.ts) have three layers of their own. Guitars come and go with the drums. The
 * horns and the crowd are always welcome: the composer knows when they have something to say, and says
 * it with fewer of them when little is going on.
 *
 * Pause keeps the layers of the scene it paused (the mix ducks and muffles them instead). A layer
 * comes in as soon as it is wanted but leaves only after it has been unwanted for a few seconds, so
 * the arrangement does not flicker when flow hovers at a threshold or between two swings.
 *
 * Pure logic on typed arrays: tested in Node, allocation-free per frame.
 */
import type { AudioListenerState, AudioScene } from '../contracts/systems';
import { STEMS, type Stem } from './mix';

const INDEX = Object.fromEntries(STEMS.map((s, i) => [s, i])) as Record<Stem, number>;

/** Seconds a layer stays after it stops being wanted. */
const HOLD: Readonly<Record<Stem, number>> = {
  pads: 0,
  keys: 2,
  bass: 2,
  drumsCore: 3,
  drumsFull: 3,
  arp: 3,
  lead: 4,
  guitars: 3,
  horns: 4,
  crowd: 4,
};

/** "Swinging" lasts this long after the last line lets go, so the drums ride over the gaps. */
export const SWING_MEMORY = 3.5;

/**
 * Faster than this (m/s), or boosting, also counts as active. The car's top speed is about 21 m/s:
 * a threshold at it would bring the drums in and out with every bump and turn, so it sits a little
 * under, where only real pace reaches.
 */
export const ACTIVE_SPEED = 17;

/**
 * The layers the situation asks for, 0–1 per stem in `STEMS` order, written into `out`; returns the
 * composer's energy (0 idle … 4 flow level 3).
 */
export function desiredLayers(scene: AudioScene, s: AudioListenerState, swingingRecently: boolean, out: Float32Array): number {
  out.fill(0);
  switch (scene) {
    case 'menu':
      out[INDEX.pads] = 1;
      out[INDEX.arp] = 1;
      out[INDEX.horns] = 1;
      out[INDEX.crowd] = 1;
      return 0;
    case 'results':
      out[INDEX.pads] = 1;
      out[INDEX.keys] = 0.7;
      out[INDEX.bass] = 0.8;
      out[INDEX.arp] = 0.8;
      out[INDEX.drumsCore] = 0.6;
      out[INDEX.horns] = 1;
      return 1;
    default: {
      const challenge = scene === 'challenge';
      const active = swingingRecently || s.speed > ACTIVE_SPEED || s.boost > 0;
      const flow = s.flowLevel;
      out[INDEX.pads] = 1;
      out[INDEX.bass] = 1;
      out[INDEX.keys] = active || challenge ? 0.85 : 0.5;
      out[INDEX.drumsCore] = active || challenge ? 1 : 0;
      out[INDEX.drumsFull] = flow >= 2 ? 1 : 0;
      out[INDEX.arp] = flow >= 2 ? 1 : challenge ? 0.6 : 0;
      out[INDEX.lead] = flow >= 3 ? 1 : 0;
      out[INDEX.guitars] = active || challenge ? 1 : 0;
      out[INDEX.horns] = 1;
      out[INDEX.crowd] = 1;
      return (challenge ? 2 : active ? 2 : 1) + (flow >= 2 ? 1 : 0) + (flow >= 3 ? 1 : 0);
    }
  }
}

export class Intensity {
  /** Layer targets, 0–1 per stem in `STEMS` order. */
  readonly targets = new Float32Array(STEMS.length);
  energy = 0;
  private readonly desired = new Float32Array(STEMS.length);
  private readonly lowSince = new Float64Array(STEMS.length).fill(-1);
  private lastSwing = -Infinity;
  private lastScene: AudioScene | null = null;

  /**
   * Update the targets for the scene and the listener state at `clock` (s). `scene` is the scene
   * the music follows (for pause, the scene underneath). Returns true when a target changed.
   */
  update(scene: AudioScene, s: AudioListenerState, clock: number): boolean {
    if (s.swinging) this.lastSwing = clock;
    const swingingRecently = clock - this.lastSwing < SWING_MEMORY;
    this.energy = desiredLayers(scene, s, swingingRecently, this.desired);
    // A new scene takes effect at once: no holding the old scene's layers.
    const immediate = scene !== this.lastScene;
    this.lastScene = scene;
    let changed = false;
    for (let i = 0; i < STEMS.length; i++) {
      const want = this.desired[i];
      const have = this.targets[i];
      if (want >= have || immediate) {
        this.lowSince[i] = -1;
        if (want !== have) {
          this.targets[i] = want;
          changed = true;
        }
        continue;
      }
      if (this.lowSince[i] < 0) this.lowSince[i] = clock;
      if (clock - this.lowSince[i] >= HOLD[STEMS[i]]) {
        this.targets[i] = want;
        this.lowSince[i] = -1;
        changed = true;
      }
    }
    return changed;
  }
}
