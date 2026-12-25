/**
 * What the simulation may ask of the world (DESIGN §15.5, §15.6).
 *
 * Every position and direction here is in **planet-local metres**: origin at the planet's centre,
 * +Y through the north pole (see `world/chart.ts`). Queries write into caller-owned objects, so the
 * simulation's hot path allocates nothing.
 *
 * Owned by the orchestrator: change requests go through it (PLAN §3).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** What a surface is, for footsteps, landing, aim scoring and effects. */
export type SurfaceKind = 'ground' | 'roof' | 'wall' | 'terrain' | 'water' | 'tree' | 'prop';

/** What comes off a tree when somebody drives through it (`src/world/crowns.ts`). */
export type LeafSort = 'leaves' | 'petals' | 'needles' | 'fronds';

export interface RayHit {
  point: Vec3;
  /** Unit normal of the surface hit, facing the ray's origin side. */
  normal: Vec3;
  distance: number;
  surface: SurfaceKind;
  /** The building, prop or tree the hit belongs to; −1 for ground and terrain. */
  objectId: number;
}

export interface SphereContact {
  /** Closest point on the geometry to the sphere's centre. */
  point: Vec3;
  /** Unit vector from the geometry toward the sphere's centre: push the sphere this way. */
  normal: Vec3;
  /** How far the sphere overlaps the geometry along `normal` (≥ 0). */
  depth: number;
  surface: SurfaceKind;
  objectId: number;
}

/** The solid ground or sea straight below (or above) a point, along the planet's radius. */
export interface GroundSample {
  /** Distance of the surface from the planet's centre. */
  radius: number;
  /** Unit normal of the surface. */
  normal: Vec3;
  /** True when the surface is the sea (the hero runs across it, DESIGN §3.7). */
  water: boolean;
  surface: SurfaceKind;
}

export type AnchorKind = 'roofCorner' | 'ledge' | 'spire' | 'tree' | 'crane' | 'rim' | 'body' | 'other';

/**
 * Who owns which `objectId`s, so colliders and anchors from different producers never clash:
 * buildings use their lot id, the city's trees start at TREES, street furniture at FURNITURE, the
 * countryside's trees and props at COUNTRYSIDE, things that move (`contracts/life.ts`) at DYNAMIC; −1
 * is the ground, terrain and sea.
 */
export const OBJECT_IDS = Object.freeze({
  NONE: -1,
  BUILDINGS: 0,
  TREES: 1_000_000,
  FURNITURE: 2_000_000,
  COUNTRYSIDE: 3_000_000,
  DYNAMIC: 4_000_000,
});

/** A point worth swinging from, read off the world's data rather than found by rays (DESIGN §5). */
export interface AnchorFeature {
  position: Vec3;
  /** Unit vector pointing out of the solid at the feature (a corner's bisector, a ledge's facing). */
  normal: Vec3;
  kind: AnchorKind;
  objectId: number;
}

/** The street under a point, as `WorldQuery.streetAt` reports it. */
export interface StreetSample {
  /** Unit vector along the street at the point, horizontal: the way nearer the `along` asked with. */
  direction: Vec3;
  /** How far the point is from the street's centreline (m), positive to the left of `direction`. */
  offset: number;
  /** How far the point is from the nearest point of the centreline (m): past a street's end, more than `offset`. */
  distance: number;
  /** Half the street's kerb-to-kerb width (m). */
  halfWidth: number;
}

/**
 * The world as the simulation sees it. Implemented over a BVH of the static colliders plus
 * analytic surfaces for the city ground and the sea.
 */
export interface WorldQuery {
  /** First solid hit along a ray (buildings, props, trees, terrain, ground). `dir` is unit length. */
  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean;

  /**
   * Contacts between a sphere and the static colliders: buildings, props, trees and terrain outside
   * the city, but not the city ground or the sea (use `groundAt`). Writes up to `out.length` contacts,
   * deepest first, and returns how many.
   */
  collideSphere(center: Vec3, radius: number, out: SphereContact[]): number;

  /** The ground or sea along the radial line through `p`. */
  groundAt(p: Vec3, out: GroundSample): GroundSample;

  /** Anchor features within `radius` of `center`. Writes up to `out.length`, returns the count. */
  anchorFeaturesNear(center: Vec3, radius: number, out: AnchorFeature[]): number;

  /**
   * The street `p` is in or near (at any height): of the streets close by, the one running nearest
   * `along` (unit, horizontal), the nearer on a tie. False away from the streets. Optional: a world
   * without a street plan has none, and the swing's street steering is then off.
   */
  streetAt?(p: Vec3, along: Vec3, out: StreetSample): boolean;

  /**
   * How fast the object `objectId` moves (m/s), for what stands on it or hangs from it. False for
   * things that do not move. Optional: a static world has none.
   */
  velocityOf?(objectId: number, out: Vec3): boolean;

  /**
   * What the object `objectId` weighs to whoever drives into it, in family cars: `Infinity` for what stays
   * where it is, like everything that does not move (`DynamicBody.mass`). Optional: a static world has none.
   */
  massOf?(objectId: number): number;

  /**
   * Whether the moving object `objectId` is something for a car to stand on. What floats (a balloon, a cow) is not: it is
   * held on to from underneath. Optional: a static world has none.
   */
  carries?(objectId: number): boolean;

  /**
   * A point fixed to the moving object `objectId`: `toObject` writes the world point `p` in the object's
   * own frame as it stands at the current step, `fromObject` turns it back into the world at a later
   * one. What hangs from a blimp or stands on a bus keeps its place by these, turns included. False
   * for things that do not move, and once the object is gone.
   */
  toObject?(objectId: number, p: Vec3, out: Vec3): boolean;
  fromObject?(objectId: number, local: Vec3, out: Vec3): boolean;

  /**
   * The simulation is about to run a step with the hero at `center`; `ahead` (s) is how far the step's
   * end lies past the frame's (≤ 0 but for the odd step that runs over): where moving things are by then.
   */
  beginStep?(center: Vec3, ahead: number): void;
}

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function newRayHit(): RayHit {
  return { point: vec3(), normal: vec3(), distance: 0, surface: 'ground', objectId: -1 };
}

export function newSphereContact(): SphereContact {
  return { point: vec3(), normal: vec3(), depth: 0, surface: 'wall', objectId: -1 };
}

export function newGroundSample(): GroundSample {
  return { radius: 0, normal: vec3(0, 1, 0), water: false, surface: 'ground' };
}

export function newStreetSample(): StreetSample {
  return { direction: vec3(), offset: 0, distance: 0, halfWidth: 0 };
}

export function newAnchorFeature(): AnchorFeature {
  return { position: vec3(), normal: vec3(), kind: 'other', objectId: -1 };
}
