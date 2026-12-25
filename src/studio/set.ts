/** What a set is to the studio that shows it. */
import type * as THREE from 'three';
import type { CarView } from '../character/carView';
import type { FaceMood, HeroActing, HeroGesture } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import type { Floor } from './floor';
import type { StudioLight } from './light';
import type { Exposure, Picture } from './picture';
import type { CameraRig, Dial, Shot } from './shots';

/** Where the car stands on a set, as the studio's own simulation of it. */
export interface Stance {
  /** On the floor under its middle (m, in the frame of the floor). */
  readonly at: Vec3;
  /** Which way it faces (rad about up; 0 looks at the audience). */
  yaw: number;
  /** Its own speed forward (m/s), and how hard it is trying. */
  speed: number;
  throttle: number;
  steer: number;
  /** Metres clear of the floor, and how fast that changes: falling off things. */
  air: number;
  fall: number;
}

/** What the studio lends to a set. */
export interface Backlot {
  readonly hero: CarView;
  readonly light: StudioLight;
  readonly floor: Floor;
  readonly picture: Picture;
  readonly camera: CameraRig;
  /** What the lamps are turned to (0 … 1 and over), and the room's own light. */
  readonly dim: Float32Array;
  room: number;
  readonly stance: Stance;
  /** Everything that tilts together: the floor, what stands on it, the car. */
  readonly platform: THREE.Group;
  /** What does not: the sky. */
  readonly world: THREE.Scene;
  /** The numbers anybody may set, by name. */
  dial(name: string, value?: number): Dial;
  /** The materials of things built for a set (hero/mesh.ts, `PART`), given what paints them. */
  readonly material: THREE.Material[];
  /** Seconds since the set was entered. */
  time: number;
  /** The car's own switches (surface.ts, OnSet): y draws a shine on its glass. */
  readonly onSet: THREE.Vector4;
  /** What the car is doing, when nobody else directs it (the garage). */
  readonly acting: HeroActing;
  /** What the story last told the car, when it is the story that does (or null). */
  readonly directed: Readonly<HeroActing> | null;
  /** Something on the set made a noise: for whoever makes the sounds. */
  noise(what: string, hard: number): void;
  act(gesture: HeroGesture | null, seconds: number, mood?: FaceMood, moodSeconds?: number): void;
}

export interface StageSet {
  /** What stands on the platform, and goes where it goes. */
  readonly root: THREE.Object3D;
  /** What the set hangs in the world round it while it is on (sky, dust): `enter` puts it there. */
  readonly also: readonly THREE.Object3D[];
  readonly shots: Readonly<Record<string, Shot>>;
  /** What a picture is like here, before a shot has its say. */
  readonly exposure: Readonly<Exposure>;
  /** Does the set direct the car itself (true), or does the story (false)? */
  readonly directs: boolean;
  enter(): void;
  leave(): void;
  /** A shot has been called for. */
  onShot?(name: string, seconds: number): void;
  cue(name: string): void;
  update(dt: number): void;
  dispose(): void;
}
