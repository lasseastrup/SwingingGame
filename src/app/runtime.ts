/**
 * The seams between the app shell and the systems it drives (PLAN M3). Each workstream's module is
 * plugged in through one of these, usually by a thin adapter in `src/app/adapters/`, so the shell
 * does not depend on any one module's internals.
 *
 * Units: poses and positions are planet-local metres, like the simulation's (DESIGN §15.3). The
 * world runtime owns the mapping from those to whatever its renderer uses.
 */
import type * as THREE from 'three';
import type { GameEvent, InputFrame, PlayerSnapshot, Settings } from '../contracts/game';
import type { WorldQuery } from '../contracts/world';

/** A camera pose in planet-local metres. */
export interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  up: THREE.Vector3;
  /** Vertical field of view in degrees. */
  fov: number;
}

/** Progress while the world is being made, for the loader. */
export type ProgressFn = (fraction: number, label: string) => void;

/** The planet and the city: everything static that is drawn and collided with. */
export interface WorldRuntime {
  readonly query: WorldQuery;
  /** Where the hero starts, and which way they face. */
  readonly spawn: { position: THREE.Vector3; heading: THREE.Vector3 };
  /** The group the hero, lines and effects go in: planet-local metres. */
  readonly gameGroup: THREE.Object3D;
  /** Put the camera at a pose given in planet-local metres. */
  applyCamera(camera: THREE.PerspectiveCamera, pose: CameraPose, mode: 'orbit' | 'street'): void;
  /** A camera pose for the menu: the planet from orbit, turning slowly. */
  orbitPose(time: number, out: CameraPose): CameraPose;
  /** Per frame: LOD, culling, streaming, lighting. */
  update(dt: number, camera: CameraPose): void;
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, dt: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** −1 at night … 1 at midday, where `p` is. */
  daylightAt(p: THREE.Vector3): number;
  applySettings(s: Settings): void;
  dispose(): void;
}

/** The movement simulation and its camera rig (workstream D). */
export interface SimRuntime {
  /** Run the fixed steps that fit into `dt` seconds of real time, applying the frame's input. */
  advance(input: InputFrame, dt: number): void;
  /** The two most recent steps and how far the frame lies between them. */
  readonly prev: PlayerSnapshot;
  readonly current: PlayerSnapshot;
  readonly alpha: number;
  /** Events from the steps run by the last `advance`. */
  readonly events: readonly GameEvent[];
  /** The camera rig's pose for this frame. */
  cameraPose(out: CameraPose): CameraPose;
  reset(position: THREE.Vector3, heading: THREE.Vector3): void;
  applySettings(s: Settings): void;
}

/** What the HUD shows besides the snapshot. */
export interface HudInfo {
  /** Free swing: sparks; challenges: time and rings. */
  mode: 'free' | 'challenge';
  sparks?: { count: number; total: number };
  timer?: number;
  rings?: { passed: number; total: number };
  /** Screen position of an off-screen objective, or null. */
  objective?: { x: number; y: number; visible: boolean } | null;
}

export type Screen = 'loader' | 'menu' | 'hud' | 'pause' | 'results' | 'settings' | 'challenges' | 'newplanet' | 'credits' | 'none';

export interface UiCallbacks {
  onPlay(): void;
  /** The HUD's pause button. */
  onPause(): void;
  onResume(): void;
  onQuit(): void;
  onRestart(): void;
  onSettingsChange(s: Settings): void;
  onNewPlanet(seed: number): void;
  onChallenge(id: string): void;
  /** The first touch or click anywhere: the moment audio may start on iOS. */
  onFirstGesture(): void;
  /** The phone turned to portrait (true) or back (false). */
  onPortrait(portrait: boolean): void;
}

/** The interface layer (workstream G), as the shell sees it. */
export interface UiRuntime {
  show(screen: Screen): void;
  loader(fraction: number, label: string): void;
  hudUpdate(s: PlayerSnapshot, info: HudInfo): void;
  onEvent(e: GameEvent): void;
  /** True for presses that belong to the interface, not the hands. */
  isUiTarget(target: EventTarget | null): boolean;
  readonly settings: Settings;
  dispose(): void;
}
