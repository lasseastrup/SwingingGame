/**
 * Everything in the city that moves or reacts: traffic, people, loose props, the sky's traffic
 * (VISION §6), and the registry of moving solids the simulation can hit, land on and grab.
 *
 * Positions, velocities and directions are planet-local metres like everything else (see
 * `world.ts`); "up" is away from the planet's centre. Each system draws under its own `root`, which
 * goes in the world's `dynamicGroup`, and keeps its population round the hero, recycling what falls
 * behind.
 *
 * Owned by the orchestrator: change requests go through it.
 */
import type { Object3D } from 'three';
import type { GameQuality } from '../render/quality';
import type { CityLayout } from './city';
import type { GameEvent } from './game';
import type { CastId } from './story';
import type { SurfaceKind, Vec3, WorldQuery } from './world';

// ---------------------------------------------------------------------------------------------
// Moving solids

/**
 * What the hero does to a moving thing: runs into it and is stopped ('bump'), drives right through it because it gives
 * way ('crash'), lands on it, slaps it, grabs it. One that gives way may also run into them: it comes off the hero, who
 * does not feel it ('glance').
 */
export type TouchHow = 'bump' | 'crash' | 'glance' | 'land' | 'slap' | 'grab';

export type BodyKind = 'vehicle' | 'blimp' | 'balloon' | 'boat' | 'drone' | 'clamp' | 'cow' | 'person' | 'platform' | 'moon' | 'hat' | 'crate';

/**
 * A moving box the simulation knows about: the hero collides with it (`solid`), stands and drives on
 * its top, and can throw an arm at it (`grab`), in which case the line's end moves with it.
 *
 * The owner writes `position`, `velocity` and the frame once per rendered frame, before the
 * simulation steps; within the frame the simulation carries the body on along `velocity`. Teleporting
 * one is fine when nobody is near; set `velocity` to zero when you do.
 */
export interface DynamicBody {
  /** The `objectId` in ray hits, contacts and anchors: `OBJECT_IDS.DYNAMIC` + its slot. */
  readonly id: number;
  kind: BodyKind;
  /** Off: ignored by every query (parked out of the world). */
  active: boolean;
  /** Centre of the box. */
  position: Vec3;
  velocity: Vec3;
  /** Its frame, orthonormal: x right, y up, z forward. */
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  /** Half its size along right, up and forward (m). */
  half: Vec3;
  solid: boolean;
  grab: boolean;
  /**
   * What it weighs, in family cars. `Infinity`: it stays where it is, and whoever drives into it stops. Anything else
   * gives way: the hero drives on through it at hardly less than their speed, and its owner is told ('crash') and gets
   * it out of the way. Nor does it push them if it is the one that comes: its owner has it come off them ('glance').
   */
  mass: number;
  surface: SurfaceKind;
  /** The owner's own handle (a vehicle's index, say). */
  tag: number;
  /**
   * Called when the hero runs into it or through it, lands on it, slaps it or grabs it: `impulse` is the
   * push the hero gives it, as a velocity change for something of its size (m/s). In a crash it is how
   * the hero comes at it: their speed along the ground as it sees that; at a glance, what it takes to stop it.
   */
  onTouch?: (how: TouchHow, impulse: Vec3) => void;
}

/** The registry (implemented in `src/world/bodies.ts`). */
export interface BodyRegistry {
  /** A new body, inactive until its owner fills it in and sets `active`. */
  add(kind: BodyKind): DynamicBody;
  remove(body: DynamicBody): void;
  get(id: number): DynamicBody | null;
  /** Active bodies whose bounding sphere comes within `radius` of `center`. Writes up to `out.length`, returns the count. */
  near(center: Vec3, radius: number, out: DynamicBody[]): number;
}

// ---------------------------------------------------------------------------------------------
// What every living system is given and does

export interface LifeContext {
  seed: number;
  layout: CityLayout;
  /** The static world as it looks: to put something down in, and to see by. */
  query: WorldQuery;
  /** What of it stops something, or carries it: the same without the crowns of the trees (world/physics/leafyWorld.ts). */
  solid: WorldQuery;
  bodies: BodyRegistry;
  quality: GameQuality;
  /** Tell the rest of the game (audio, effects, the chain, the story). */
  emit(e: GameEvent): void;
}

/** Where the hero and the camera are, and what the city makes of them. One object, reused. */
export interface LifeFocus {
  position: Vec3;
  velocity: Vec3;
  up: Vec3;
  heading: Vec3;
  /** |velocity| (m/s). */
  speed: number;
  /** On its wheels (street, roof, a bus). */
  supported: boolean;
  swinging: boolean;
  /** Metres above the ground straight below. */
  altitude: number;
  /** The camera's position and unit forward, for culling and for facing people to it. */
  camera: Vec3;
  cameraForward: Vec3;
  /** 0 nobody has heard of the car … 1 bigger than the Moon (VISION §5): how the city behaves. */
  fame: number;
  /** 0 day … 1 night, where the hero is. */
  night: number;
  /** The Moon's pull: 0 none … 1 loose things and people float off the ground. */
  lift: number;
  /** Seconds since the world started; steady while playing, stopped while paused. */
  time: number;
}

export interface LifeSystem {
  readonly root: Object3D;
  /** Once per rendered frame of play, before the simulation steps. */
  update(dt: number, focus: LifeFocus): void;
  onEvent(e: GameEvent): void;
  setQuality(q: GameQuality): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------------------------
// Traffic

export type VehicleKind =
  | 'hatchback' | 'sedan' | 'taxi' | 'van' | 'pickup' | 'bus' | 'truck' | 'pizza' | 'icecream' | 'garbage' | 'limo'
  | 'hotdog' | 'tractor' | 'dnv' | 'scooter' | 'boat' | 'blimp' | 'balloon';

export interface TrafficSystem extends LifeSystem {
  /** Share of the full traffic, 0…1 (missions thin it out). */
  setDensity(density: number): void;
  /** Keep moving traffic away from a place for a while (a set-piece, a mission giver). */
  clear(center: Vec3, radius: number, seconds: number): void;
  /**
   * No vehicle of the town's own within `radius` of the line from `a` to `b`, from this moment until the
   * returned function is called, and none parked there until nobody is looking. For the cut into a shot,
   * which hides them going.
   */
  vacate?(a: Vec3, b: Vec3, radius: number): () => void;
  /** Everything that has been knocked out of its place and is on its way through the street, for whoever stands there. */
  hurtling?(each: (at: Readonly<Vec3>, velocity: Readonly<Vec3>) => void): void;
  /** How much is driving about within `radius` of a point, 0 nothing … 1 as much as there ever is: for the street's rumble. */
  busy?(center: Vec3, radius: number): number;
  /** Push a vehicle (by its body's id) with a velocity change `impulse` at `point`; it rocks, spins and recovers. */
  push(bodyId: number, impulse: Vec3, point: Vec3): void;
  /** Its horn; louder traffic round it may join in. */
  honk(bodyId: number): void;
  /**
   * A vehicle of its own for the story, not part of the traffic: placed and moved by the caller
   * through its body, drawn by the traffic. `release` gives it back.
   */
  hire(kind: VehicleKind): DynamicBody | null;
  release(body: DynamicBody): void;
}

// ---------------------------------------------------------------------------------------------
// People

/** A raised hand asking for a high five. */
export interface HandTarget {
  /** The person's id, stable while they are on screen. */
  id: number;
  /** The palm. */
  position: Vec3;
  /** Set when it is one of the cast. */
  who: CastId | null;
}

/** What a gathered group of people is doing. */
export type CrowdMood = 'watch' | 'cheer' | 'handsUp' | 'panic' | 'dance' | 'queue' | 'film' | 'shy' | 'float';

export interface CrowdGroup {
  mood: CrowdMood;
  /** The point they are interested in; they turn to it. */
  focus: Vec3;
  /** People in it now. */
  readonly count: number;
  /** Let them go back to their day. */
  disperse(): void;
}

export interface CrowdSystem extends LifeSystem {
  setDensity(density: number): void;
  /** Raised hands within `radius` of `center`, nearest first. Writes up to `out.length`, returns the count. */
  hands(center: Vec3, radius: number, out: HandTarget[]): number;
  /** The hand `id` was met at speed `speed` (m/s) from direction `dir` (unit): spin, hop, delight. */
  highFive(id: number, dir: Vec3, speed: number): void;
  /** Somebody is about to be driven into: they jump aside. Returns how many did. */
  dodge(center: Vec3, velocity: Vec3, radius: number): number;
  /** People within `radius` react for `seconds`. */
  react(center: Vec3, radius: number, mood: CrowdMood, seconds: number): void;
  /**
   * People for a scene: `count` of them on the ground within `radius` of `center` (an arc or ring
   * when `inner` is set, a line along `along` when that is), turned to `focus`.
   */
  gather(o: { center: Vec3; count: number; radius: number; inner?: number; along?: Vec3; focus: Vec3; mood: CrowdMood }): CrowdGroup;
  /** Nobody of the crowd is seen standing there, as in `TrafficSystem.vacate`. */
  vacate?(a: Vec3, b: Vec3, radius: number): () => void;
  /** How many people are about within `radius` of a point, 0 nobody … 1 a full pavement: for their murmur. */
  busy?(center: Vec3, radius: number): number;
}

// ---------------------------------------------------------------------------------------------
// Loose things

export type PropKind =
  | 'bin' | 'cone' | 'hydrant' | 'mailbox' | 'newsbox' | 'bench' | 'cafeChair' | 'cafeTable' | 'parasol' | 'planter' | 'melon'
  | 'crate' | 'cardboardBox' | 'barrier' | 'sign' | 'parkingMeter' | 'barrel' | 'binBag' | 'gnome' | 'flamingo' | 'lamp'
  | 'pizzaBox' | 'hat' | 'mattress' | 'football' | 'duck' | 'drum' | 'letter' | 'clamp' | 'glove' | 'balloon' | 'teddy';

export interface PropHit {
  kind: PropKind;
  position: Vec3;
  /** How fast it leaves (m/s). */
  speed: number;
}

export interface PropSystem extends LifeSystem {
  /**
   * A moving sphere (the car's body, a slapping hand) meets loose things: every one it overlaps is
   * sent flying. Writes up to `out.length` hits, returns the count. The system emits `propHit` itself.
   */
  strike(center: Vec3, radius: number, velocity: Vec3, slapped: boolean, out: PropHit[]): number;
  /** The loose thing nearest `center` within `radius` that a hand could slap; its position in `out`. False if none. */
  nearest(center: Vec3, radius: number, out: Vec3): boolean;
  /** Nothing stands or lies about there, as in `TrafficSystem.vacate`. */
  vacate?(a: Vec3, b: Vec3, radius: number): () => void;
  /** One more loose thing for the story: returns a handle, or −1 when the pool is full. */
  spawn(kind: PropKind, position: Vec3, velocity: Vec3): number;
  /** Where a spawned one is now. False once it is gone. */
  where(handle: number, out: Vec3): boolean;
  remove(handle: number): void;
}

// ---------------------------------------------------------------------------------------------
// The sky's traffic

export interface SkyLifeSystem extends LifeSystem {
  /** The blimp's running text, up to ~60 characters; it goes back to its own material after a while. */
  blimpText(text: string, seconds?: number): void;
  /** The blimp's body (kind 'blimp'), for missions that end on it. */
  readonly blimp: DynamicBody;
}
