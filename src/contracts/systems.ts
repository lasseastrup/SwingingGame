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
import type { GameEvent, PlayerSnapshot, Settings } from './game';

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
  dispose(): void;
}

/** Speed lines, trails, rings, dust, spray, anchor markers (DESIGN §14). */
export interface EffectsView {
  readonly root: Object3D;
  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number, camera: PerspectiveCamera): void;
  onEvent(e: GameEvent): void;
  applySettings(s: Settings): void;
  dispose(): void;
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
}

export type AudioScene = 'menu' | 'play' | 'challenge' | 'pause' | 'results';

/** Effects, ambience and the adaptive soundtrack (DESIGN §13). */
export interface AudioSystem {
  /** Resolves when the effects are synthesised (optional: sound may start before). */
  readonly ready?: Promise<void>;
  /** Call from inside a user gesture: iOS starts audio only then. */
  unlock(): Promise<void>;
  applySettings(s: Settings): void;
  setScene(scene: AudioScene): void;
  onEvent(e: GameEvent): void;
  update(dt: number, s: AudioListenerState): void;
  /** App hidden / shown. */
  suspend(): void;
  resume(): void;
  dispose?(): void;
}
