/**
 * What the app hands the story: the city and everybody in it, the picture, the sound, the interface.
 * The story never reaches past this, so a mission runs the same in the game and in a Node test.
 */
import type { SimRuntime } from '../app/runtime';
import type { Loadout } from '../contracts/cosmetics';
import type { ControlScheme, GameEvent, StoryProgress } from '../contracts/game';
import type { BodyRegistry, CrowdSystem, PropSystem, SkyLifeSystem, TrafficSystem } from '../contracts/life';
import type { LookState } from '../contracts/look';
import type { CastSystem, StoryUI, VoicePlayer } from '../contracts/story';
import type { AudioScene, BurstKind } from '../contracts/systems';
import type { Vec3, WorldQuery } from '../contracts/world';
import type { Play } from '../play/index';
import type { View } from './camera';
import type { PieceMaker } from './pieces';
import type { Places } from './places';

export type StorySim = Pick<
  SimRuntime,
  | 'prev' | 'current' | 'alpha' | 'teleport' | 'cameraPose' | 'setGravity' | 'setArms' | 'setSpeedLimit' | 'push' | 'addFlow'
  | 'look' | 'zoom' | 'punch' | 'slapHeld' | 'slaps'
>;

/** The advert's set and the garage (`src/studio/`): a stage of its own, away from the city. */
export interface StudioSet {
  enter(set: 'advert' | 'garage'): void;
  leave(): void;
  /** To one of its framings, at once or over `seconds`. */
  shot(name: string, seconds?: number): void;
  set(param: string, value: number, seconds?: number): void;
  cue(name: string): void;
}

/**
 * Another world to play on for a while (the Moon: `world/roundWorld.ts`). Everything that moves is
 * then reckoned from its centre instead of the planet's, and drawn there; the city stays where it is,
 * small, in the sky.
 */
export interface Elsewhere {
  query: WorldQuery;
  /** Its centre, in planet-local metres. */
  centre: Vec3;
}

export interface StoryHost {
  readonly sim: StorySim;
  readonly play: Play;
  readonly places: Places;
  /** What stops a car, or anything else that flies about. */
  readonly query: WorldQuery;
  /** The same as it looks, with the crowns of the trees: what is in a camera's way. */
  readonly leafy: WorldQuery;
  readonly bodies: BodyRegistry;
  readonly traffic: TrafficSystem;
  readonly crowd: CrowdSystem;
  readonly props: PropSystem;
  readonly sky: SkyLifeSystem;
  readonly cast: CastSystem;
  readonly pieces: PieceMaker;
  readonly look: LookState;
  readonly ui: StoryUI;
  readonly voice: VoicePlayer;
  readonly progress: StoryProgress;
  /** What has been counted so far (`meta/career.ts`): "fives", "prop.bin". */
  stat(what: string): number;
  /** Tell everybody: sound, effects, the interface, the play layer, and the story itself. */
  emit(e: GameEvent): void;
  music(scene: AudioScene): void;
  burst(kind: BurstKind, at: Vec3, direction: Vec3, scale?: number): void;
  horn(): void;
  /** Something the car puts on for the story, over what it wears; null takes it all off again. */
  wear(outfit: Partial<Loadout> | null): void;
  /** The next frame drawn, as a picture; null where nothing is drawn. */
  photograph(width: number, height: number): Promise<HTMLCanvasElement | null>;
  /** The controls for now, or null: whichever the player has chosen. */
  controls(c: ControlScheme | null): void;
  /** A scene is on: aids to play (markers, sparks) are out of the picture. */
  staging(on: boolean): void;
  /** The advert's set; null where there is none. */
  readonly studio: StudioSet | null;
  /** Play goes on somewhere else (the Moon), or back home (null). The hero is placed there by the caller (`Stage.visit`). */
  elsewhere(place: Elsewhere | null): void;
  /** Which way the sun is (unit, from the planet). */
  sunward(out: Vec3): Vec3;
  /** Where a point is on the screen (CSS pixels), after the camera is placed. */
  project(p: Vec3, out: { x: number; y: number; behind: boolean }): void;
  /** The view's size (CSS pixels). */
  readonly screen: { width: number; height: number };
}

export type { View };
