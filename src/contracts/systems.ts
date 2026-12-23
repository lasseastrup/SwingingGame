/**
 * The interfaces the app shell drives each frame (PLAN §3). The workstreams implement them; the
 * orchestrator wires them together in M3.
 *
 * Views are added to the **game group**, whose units are metres in planet-local coordinates (the
 * same frame as the simulation, DESIGN §15.3), so a view can copy simulation positions straight
 * into its objects.
 *
 * Owned by the orchestrator: change requests go through it.
 */
import type { Object3D, PerspectiveCamera } from 'three';
import type { Loadout } from './cosmetics';
import type { GameEvent, PlayerSnapshot, Settings } from './game';
import type { HeroActing, VoicePlayer } from './story';
import type { Vec3 } from './world';

/** The procedural hero and its lines (DESIGN §10). */
export interface CharacterView {
  readonly root: Object3D;
  /**
   * Pose the hero between two consecutive simulation steps. `alpha` in [0, 1) is how far the frame
   * lies between them; `dt` is the render frame's duration (s).
   */
  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number): void;
  onEvent(e: GameEvent): void;
  /** Light the suit's trim as night falls: 0 by day … 1 at full night. */
  setNightGlow?(amount: number): void;
  /**
   * What the play layer and the story want of the body on top of the simulation (slaps, carried
   * things, gestures, the face). Read by the next `update`; the object is the caller's and reused.
   */
  act?(acting: HeroActing): void;
  /** What it wears. Cheap to call again with the same. */
  applyLoadout?(loadout: Loadout): void;
  /** Where a glove is now (planet-local metres), after `update`: for effects, carried things, slaps. */
  palm?(hand: 'left' | 'right', out: Vec3): Vec3;
  dispose(): void;
}

/** Puffs of things (VISION §6): thrown once at a place, drawn by the effects. */
export type BurstKind =
  | 'dust' | 'confetti' | 'stars' | 'hearts' | 'feathers' | 'sparks' | 'steam' | 'spray' | 'leaves' | 'smoke' | 'paper' | 'bolts'
  | 'petals' | 'pizza' | 'milk' | 'glass' | 'bubbles' | 'questions' | 'moondust' | 'fireworks' | 'splinters' | 'melon';

/** Speed lines, trails, rings, dust, spray, anchor markers (DESIGN §14). */
export interface EffectsView {
  readonly root: Object3D;
  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number, camera: PerspectiveCamera): void;
  onEvent(e: GameEvent): void;
  applySettings(s: Settings): void;
  /** Throw a burst at `position`, mostly along `direction` (unit); `scale` 1 is a car-sized one. */
  burst?(kind: BurstKind, position: Vec3, direction: Vec3, scale?: number): void;
  /** The trail it leaves (contracts/cosmetics.ts). */
  applyLoadout?(loadout: Loadout): void;
  dispose(): void;
}

/** Where the city is heard from (planet-local metres; `right` a unit vector). */
export interface AudioEars {
  position: Vec3;
  right: Vec3;
}

/** What the audio needs every frame besides events. */
export interface AudioListenerState {
  speed: number;
  /** Metres above the ground. */
  altitude: number;
  flow: number;
  flowLevel: number;
  swinging: boolean;
  falling: boolean;
  diving: boolean;
  /** 0 far from walls … 1 brushing one (for wind gusts). */
  wallProximity: number;
  /** −1 (night) … 1 (midday) where the hero is, for ambience. */
  daylight: number;
  /** What is around the hero, for ambience: street canyons, the park, the sea, the countryside. */
  surroundings: 'street' | 'park' | 'water' | 'countryside';
  /** The car (DESIGN §3.10): wheels on a surface (the engine works against the road). */
  grounded: boolean;
  /** How hard the car is driven, 0…1 (PlayerSnapshot.throttle): the engine's revs follow it. */
  throttle: number;
  /** The slide, −1…1 (PlayerSnapshot.drift): tyre squeal. */
  drift: number;
  /** The drift's charge (PlayerSnapshot.driftLevel): the sparks' crackle. */
  driftLevel: number;
  /** Boost left (s; PlayerSnapshot.boost): the engine roars. */
  boost: number;
  /** People and traffic round the hero, 0…1 each: the street's murmur and rumble. */
  crowd?: number;
  traffic?: number;
  /** The Moon's pull, 0…1 (LifeFocus.lift): the world goes hollow. */
  lift?: number;
}

/**
 * What the music is for. The story's: `advert` (velvet, then derailed), `title` (a sting under a
 * title card, back to what was playing after it), `dialogue` (thinned out), `errand` (cheerful
 * hurry), `chase`, `sneak`, `boss`, `float` (weightless), `moon` (vast and gentle), `sad` (small,
 * for the drive home), `finale`, `credits`; and `garage`.
 */
export type AudioScene =
  | 'menu' | 'play' | 'challenge' | 'pause' | 'results'
  | 'advert' | 'title' | 'dialogue' | 'errand' | 'chase' | 'sneak' | 'boss' | 'float' | 'moon' | 'sad' | 'finale' | 'credits' | 'garage';

/** Effects, ambience and the adaptive soundtrack (DESIGN §13). */
export interface AudioSystem {
  /** Resolves when the effects are synthesised (optional: sound may start before). */
  readonly ready?: Promise<void>;
  /** Call from inside a user gesture: iOS starts audio only then. */
  unlock(): Promise<void>;
  applySettings(s: Settings): void;
  setScene(scene: AudioScene): void;
  onEvent(e: GameEvent): void;
  /** `ears`: where the camera is and what is to its right (planet-local); without them everything is in the middle. */
  update(dt: number, s: AudioListenerState, ears?: AudioEars | null): void;
  /** The cast's voices (contracts/story.ts). */
  readonly voice?: VoicePlayer;
  /** The horn and the engine it has. */
  applyLoadout?(loadout: Loadout): void;
  /** Beep (or moo). */
  horn?(): void;
  /** App hidden / shown. */
  suspend(): void;
  resume(): void;
  dispose?(): void;
}
