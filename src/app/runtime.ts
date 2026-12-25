/**
 * The seams between the app shell and the systems it drives (PLAN M3). The shell (`GameApp.ts`)
 * knows the systems only through these; `index.ts` plugs the workstreams' modules in.
 *
 * Units: poses and positions are planet-local metres, like the simulation's (DESIGN §15.3). The
 * world runtime owns the mapping from those to whatever its renderer uses.
 */
import type * as THREE from 'three';
import type { CityLayout } from '../contracts/city';
import type { LookState } from '../contracts/look';
import type { ControlScheme, GameEvent, Hand, InputFrame, PlayerSnapshot, Settings } from '../contracts/game';
import type { AudioListenerState } from '../contracts/systems';
import type { Vec3, WorldQuery } from '../contracts/world';
import type { GameQuality } from '../render/quality';
import type { BodyTouch } from '../sim/index';
import type { CityContent } from '../world/content/types';
import type { Crowns } from '../world/crowns';
import type { CitySigns } from '../world/signs/index';
import type { StudioSet } from '../story/host';

/** A camera pose in planet-local metres. */
export interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  up: THREE.Vector3;
  /** Vertical field of view in degrees. */
  fov: number;
  /**
   * How far the image is shifted sideways, as a fraction of the viewport's width (positive moves
   * what is looked at to the right): the menu frames the planet beside its column. 0 in play.
   */
  shift: number;
}

/** Progress while the world is being made, for the loader: 0–1 overall, and the current stage. */
export type ProgressFn = (fraction: number, label: string) => void;

/** The part of the screen the menu leaves for the planet, in CSS pixels. */
export interface OrbitFrame {
  width: number;
  height: number;
  /** Where the free space starts from the left (the menu column's right edge plus a margin). */
  left: number;
}

/** What the hero needs from a finished world: the queries, where to start, and the modes' content. */
export interface PlayableWorld {
  /** What is in a car's way. */
  query: WorldQuery;
  /**
   * The same world as it looks, with the crowns of the city's trees, which stop nobody: for whatever is put
   * somewhere, and for whoever looks (world/physics/leafyWorld.ts).
   */
  leafy: WorldQuery;
  /** Those crowns, and the countryside's, as leaves to be driven through. */
  crowns: Crowns;
  /** The city's layout (chart metres): its streets, lots and districts, for the harness and tools. */
  layout: CityLayout;
  /** Free Swing's start: a downtown roof facing the city's centre, with an anchor for each hand. */
  spawn: { position: Vec3; heading: Vec3 };
  /** Sparks, courses and the tutorial's spots for this planet (workstream H). */
  content: CityContent;
  /** Where the lamp posts stand (chart metres): nothing hits them, but they do stand in front of people. */
  poles: readonly { readonly x: number; readonly z: number }[];
  /** A roof near chart (x, z), in whatever district is there, facing the centre (the harness's `teleportNear`). */
  spawnNear(chartX: number, chartZ: number): { position: Vec3; heading: Vec3 };
}

/**
 * The planet and the city: everything static that is drawn and collided with. It is usable as soon
 * as the planet exists (the menu shows it from orbit); the city fills in behind it, and `playable`
 * resolves once the hero can play in it (DESIGN §15.4).
 */
export interface WorldRuntime {
  readonly seed: number;
  /** Static things (the city) in planet-local metres; they cast into both shadow maps. */
  readonly gameGroup: THREE.Object3D;
  /**
   * Things that move (the hero, lines, effects), in the same frame as `gameGroup`. They are never
   * drawn into the planet-wide shadow map, which is drawn once; meshes with `castShadow` set cast
   * into the near cascade round the hero.
   */
  readonly dynamicGroup: THREE.Object3D;
  readonly playable: Promise<PlayableWorld>;
  /** What the story and photo mode ask of the picture: write it, the renderer follows (contracts/look.ts). */
  readonly look: LookState;
  /**
   * The next frame drawn, as a picture of its own (`width` × `height` pixels, cropped to that shape):
   * for the billboards and the front page (VISION §6). Resolves after that frame.
   */
  photograph(width: number, height: number): Promise<HTMLCanvasElement>;
  /** Put the camera at a pose given in planet-local metres. */
  applyCamera(camera: THREE.PerspectiveCamera, pose: CameraPose, mode: 'orbit' | 'street'): void;
  /** The menu's camera: the planet from orbit, turning slowly, framed in `frame`. */
  orbitPose(time: number, frame: OrbitFrame, out: CameraPose): CameraPose;
  /**
   * Per frame, after the camera is placed: LOD, culling, streaming, shadows. `focus` is the hero's
   * position (planet-local metres) for the near shadow cascade, or null from orbit.
   */
  update(dt: number, camera: THREE.PerspectiveCamera, pose: CameraPose, focus: Vec3 | null): void;
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, dt: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** −1 at night … 1 at midday, where `p` is. */
  daylightAt(p: Vec3): number;
  /** Which way the sun is (unit, planet-local). */
  sunward?(out: Vec3): Vec3;
  /**
   * Play goes on round another centre (planet-local metres), or at home again (null): `dynamicGroup`
   * is drawn there, and every position given to this interface is reckoned from it until then.
   */
  visit?(centre: Vec3 | null): void;
  /** Something went through the crown of the city's tree number `tree` this way, or hit its trunk; `strength` 0…1. */
  stir?(tree: number, way: Vec3, strength: number): void;
  /** The billboards, the video screens and what they say; null until the city is dressed. */
  readonly signs?: CitySigns | null;
  /** What is around `p`, for the ambience. */
  surroundingsAt(p: Vec3): AudioListenerState['surroundings'];
  applySettings(s: Settings): void;
  setQuality(q: GameQuality): void;
  /**
   * Compile the shader programs the world draws with ahead of their first draw; resolves when the graphics
   * driver has finished them (if it goes away over that: when it is back, and has finished them after all).
   * `absent`: what is drawn in it as well, but is somewhere else just now (`StudioRuntime.double`).
   */
  precompile(camera: THREE.Camera, progress?: (done: number) => void, absent?: THREE.Object3D | null): Promise<void>;
  /** The graphics card is gone (DESIGN §15.8). Before the first frame after that `precompile` has to come again. */
  onContextLost(): void;
  /** Load timings and the latest frame's numbers, for the harness. */
  stats(): Record<string, unknown>;
  /** Draw calls and triangles of the last main pass (what is on screen), kept up to date by `render`. */
  readonly mainPass: { readonly mainCalls: number; readonly mainTriangles: number };
  dispose(): void;
}

/** The studio (`src/studio/`): while it is active it is updated and drawn instead of the world. */
export interface StudioRuntime extends StudioSet {
  readonly active: boolean;
  /** Which set it is on. */
  readonly current: 'advert' | 'garage' | null;
  update(dt: number): void;
  render(renderer: THREE.WebGLRenderer): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /**
   * Make a set ready in the background: once a frame, with the milliseconds there are to spare, until it
   * says that nothing is left. Entering it is then a cut and not a wait of a second or two.
   */
  warm(renderer: THREE.WebGLRenderer, set: 'advert' | 'garage', ms?: number): boolean;
  /** The same as fast as it goes, for a moment when nobody is looking; resolves when they can be entered without a wait. */
  precompile(renderer: THREE.WebGLRenderer, sets: readonly ('advert' | 'garage')[], progress?: (done: number) => void): Promise<void>;
  /** The graphics card is gone: no set can be entered without a wait any more, nor the one drawn that is on. */
  onContextLost(): void;
  /** While the car is on a set: a stand-in for it as the city draws it, to compile that with (`WorldRuntime.precompile`). */
  double(): THREE.Object3D | null;
}

/** The movement simulation and its camera rig (workstream D). */
export interface SimRuntime {
  /**
   * Play: run the fixed steps for `dt` seconds of game time, applying the frame's input (whose
   * events are stamped on the `performance.now()` clock; `nowMs` is that clock now), then move the
   * camera rig.
   */
  advance(input: InputFrame, dt: number, nowMs: number): void;
  /** No steps (the dive, pause): only the camera rig eases, by `dt`. */
  idle(dt: number): void;
  /** Stand on what is right under the wheels, as the first step would have it. */
  putDown(): void;
  /** The two most recent steps and how far the frame lies between them. */
  readonly prev: PlayerSnapshot;
  readonly current: PlayerSnapshot;
  readonly alpha: number;
  /** Events from the steps run by the last `advance`. */
  readonly events: readonly GameEvent[];
  /** Seconds of game time played. */
  readonly time: number;
  /** The camera rig's pose for this frame. */
  cameraPose(out: CameraPose): CameraPose;
  /** Back to the spawn, at rest, with the camera snapped behind the hero. */
  reset(): void;
  /** Put the hero somewhere else at rest (planet-local metres), camera snapped: harness and tools. */
  teleport(position: Vec3, heading: Vec3): void;
  applySettings(s: Settings): void;
  /** Two hands, or the stick and the action button (DESIGN §2.4). */
  setControls(c: ControlScheme): void;
  /** How strong gravity is from now on, 1 the planet's own. */
  setGravity(scale: number): void;
  /** The next ring of a course, or null: what the stick means when it points about that way. */
  setThrough(ring: { center: Vec3; normal: Vec3; radius: number } | null): void;
  /** The places HAND goes to, of those the story has marked, the first `count` of them; `offers`: nobody has to go there now. */
  setGoals(at: readonly Vec3[], count: number, offers: boolean): void;
  /** And every place that shows a marker: what a thumb means that is at it. */
  setMarks(at: readonly Vec3[], count: number, offers: boolean): void;

  // What the play layer and the story do to the hero (VISION §4, §5).
  /** Which arms there are to throw: one may be carrying something, or be gone. */
  setArms(left: boolean, right: boolean): void;
  /** Whether SLAP in free air is a trick; off, it is a slap everywhere (with a tower of pizza to throw). */
  setTricks(on: boolean): void;
  /** The fastest the stick may drive (m/s); Infinity: the car's own top speed. */
  setSpeedLimit(metresPerSecond: number): void;
  /** A push from outside (m/s, added): a hydrant's jet, a mattress. */
  push(dv: Vec3): void;
  /** Hold on to a moving body at `point`, to be pulled along for as long as SLAP is held. */
  tow(hand: Hand, bodyId: number, point: Vec3): boolean;
  addFlow(amount: number): void;
  /** SLAP is held; how many of its presses so far were slaps (in free air they are tricks). */
  readonly slapHeld: boolean;
  readonly slaps: number;
  readonly towed: boolean;
  /** The moving bodies met during the last `advance`: the first `touchCount` of the pool. */
  readonly touches: readonly BodyTouch[];
  readonly touchCount: number;
  /** Look round the hero (rad to the left, down), eased; (0, 0) goes back to the chase. */
  look(yaw: number, pitch: number): void;
  /** The chase camera's distance as a share of its own, eased. */
  zoom(share: number): void;
  /** Widen the view (deg) and shake it (0..1) for a moment. */
  punch(fov: number, trauma: number): void;
}
