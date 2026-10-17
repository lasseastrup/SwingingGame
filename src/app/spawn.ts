/**
 * Where the hero starts (DESIGN §12.1: "Play dives the camera from orbit to the hero on a
 * rooftop"): a flat roof downtown near the equator, facing east along the avenues, where the aim
 * assist offers both hands an anchor (so the first press is a swing, not a fizzle) and nothing
 * blocks the view ahead or the chase camera's place behind. Found by casting rays at the finished
 * world, so it stands on whatever the buildings workstream built: points on a 6 m grid, nearest
 * the wanted spot first. Engine-free and deterministic per world.
 */
import type { CityLayout, DistrictId, Point2 } from '../contracts/city';
import { STAND_HEIGHT, newPlayerSnapshot, type Hand } from '../contracts/game';
import type { Vec3, WorldQuery } from '../contracts/world';
import { newRayHit } from '../contracts/world';
import { AimAssist, tuningFor, type AimState } from '../sim/index';
import { CIRCUMFERENCE, GROUND_RADIUS, chartToLocal, frameAt, newFrame, wrapX } from '../world/chart';

/**
 * Chart x the start is looked for near: downtown, west of the Needle, which then stands ahead.
 * The time-of-day setting is about this longitude (DESIGN §9.7).
 */
export const START_X = 220;
/** Roofs between these heights (m): high enough for a dive, low enough for anchors round about. */
const ROOF_MIN = 30;
const ROOF_MAX = 110;
/** Grid spacing (m), how far east and west of the wanted spot to look, and how far from the equator. */
const STEP = 6;
const REACH_X = 360;
const REACH_Z = 138;
/** A roof counts as flat if probes this far apart (m) all land on it at one height. */
const PROBE = 3;
/** Nothing in the way for this far ahead (m), nor in the chase camera's place behind. */
const VIEW_AHEAD = 30;
const VIEW_BEHIND = 9;

export interface Spawn {
  /** Centre of mass, standing on the roof (planet-local metres). */
  position: Vec3;
  /** East along the avenues. */
  heading: Vec3;
  /** Chart position of the spot (m). */
  x: number;
  z: number;
  district: DistrictId | null;
  /** Height of the roof above the city ground (m); 0 for the fallback on the avenue. */
  roofHeight: number;
  /** Whether both hands have an anchor there (false only for fallbacks). */
  anchored: boolean;
}

/**
 * The start near chart x `nearX`: downtown's, or with `anyDistrict` whichever district is there.
 * Falls back to an anchored roof with a blocked view, then any flat roof, then the avenue.
 */
export function findSpawn(query: WorldQuery, layout: CityLayout, nearX = START_X, anyDistrict = false): Spawn {
  const aim = new AimAssist(query, tuningFor('standard'));
  let anchored: Spawn | null = null;
  let flat: Spawn | null = null;
  for (let i = 0; i <= (2 * REACH_X) / STEP; i++) {
    const x = nearX + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * STEP;
    const district = districtAt(layout, x);
    if (!anyDistrict && district !== 'downtown') continue;
    for (let j = 0; j <= (2 * REACH_Z) / STEP; j++) {
      const z = (j % 2 ? 1 : -1) * Math.ceil(j / 2) * STEP;
      const roof = probeRoof(query, x, z);
      if (!roof || roof.height < ROOF_MIN || roof.height > ROOF_MAX) continue;
      if (!flatAround(query, x, z, roof.height)) continue;
      const spawn = standOn(roof.point, x, z, district, roof.height);
      flat ??= spawn;
      if (!anchorsForBoth(aim, spawn)) continue;
      spawn.anchored = true;
      anchored ??= spawn;
      if (clearView(query, spawn)) return spawn;
    }
  }
  const best = anchored ?? flat;
  if (best) return best;
  // No roof at all (an empty world): on the central avenue.
  return standOn(chartToLocal(nearX, 0, 0, { x: 0, y: 0, z: 0 }), nearX, 0, districtAt(layout, nearX), 0);
}

/** The district at chart x. */
export function districtAt(layout: CityLayout, x: number): DistrictId | null {
  const wx = wrapX(x);
  for (const d of layout.districts) {
    let dx = wx - d.x0;
    if (dx < 0) dx += CIRCUMFERENCE;
    if (dx < d.x1 - d.x0) return d.id;
  }
  return null;
}

const HANDS: readonly Hand[] = ['left', 'right'];
const OFFSETS: readonly [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const hit = newRayHit();
const origin = { x: 0, y: 0, z: 0 };
const dir = { x: 0, y: 0, z: 0 };
const frame = newFrame();

/** The roof straight below chart (x, z), if the first thing a ray from high above meets is one. */
function probeRoof(query: WorldQuery, x: number, z: number): { point: Vec3; height: number } | null {
  chartToLocal(x, 400, z, origin);
  frameAt(x, z, frame);
  dir.x = -frame.up.x;
  dir.y = -frame.up.y;
  dir.z = -frame.up.z;
  if (!query.raycast(origin, dir, 420, hit)) return null;
  if (hit.surface !== 'roof') return null;
  const n = hit.normal;
  if (n.x * frame.up.x + n.y * frame.up.y + n.z * frame.up.z < 0.97) return null;
  const r = Math.hypot(hit.point.x, hit.point.y, hit.point.z);
  return { point: { x: hit.point.x, y: hit.point.y, z: hit.point.z }, height: r - GROUND_RADIUS };
}

/** Probes round a point all on one roof at one height. */
function flatAround(query: WorldQuery, x: number, z: number, height: number): boolean {
  for (const [dx, dz] of OFFSETS) {
    const p = probeRoof(query, x + dx * PROBE, z + dz * PROBE);
    if (!p || Math.abs(p.height - height) > 0.3) return false;
  }
  return true;
}

/** Whether the aim assist offers both hands an anchor to a hero standing at the spot. */
function anchorsForBoth(aim: AimAssist, s: Spawn): boolean {
  const r = Math.hypot(s.position.x, s.position.y, s.position.z);
  const state: AimState = {
    position: s.position,
    velocity: { x: 0, y: 0, z: 0 },
    up: { x: s.position.x / r, y: s.position.y / r, z: s.position.z / r },
    heading: s.heading,
    altitude: s.roofHeight + STAND_HEIGHT,
    pairWith: null,
  };
  for (const hand of HANDS) {
    const target = newPlayerSnapshot().targetLeft;
    aim.update(hand, state, target);
    if (!target.valid) return false;
  }
  return true;
}

/** Open air ahead of the hero (a little upward) and where the chase camera will be behind them. */
function clearView(query: WorldQuery, s: Spawn): boolean {
  const r = Math.hypot(s.position.x, s.position.y, s.position.z);
  const ux = s.position.x / r, uy = s.position.y / r, uz = s.position.z / r;
  origin.x = s.position.x + ux * 1.5;
  origin.y = s.position.y + uy * 1.5;
  origin.z = s.position.z + uz * 1.5;
  const h = s.heading;
  const lift = Math.tan((5 * Math.PI) / 180);
  for (const [sign, reach, k] of [
    [1, VIEW_AHEAD, lift],
    [-1, VIEW_BEHIND, 0],
  ] as const) {
    const dx = h.x * sign + ux * k, dy = h.y * sign + uy * k, dz = h.z * sign + uz * k;
    const l = Math.hypot(dx, dy, dz);
    dir.x = dx / l;
    dir.y = dy / l;
    dir.z = dz / l;
    if (query.raycast(origin, dir, reach, hit)) return false;
  }
  return true;
}

function standOn(point: Vec3, x: number, z: number, district: DistrictId | null, height: number): Spawn {
  const f = frameAt(x, z, newFrame());
  const lift = STAND_HEIGHT + 0.02;
  return {
    position: { x: point.x + f.up.x * lift, y: point.y + f.up.y * lift, z: point.z + f.up.z * lift },
    heading: { x: f.east.x, y: f.east.y, z: f.east.z },
    x,
    z,
    district,
    roofHeight: height,
    anchored: false,
  };
}

/** The centroid of a polygon's area (chart metres). */
export function areaCentroid(outline: readonly Point2[]): Point2 {
  let a = 0;
  let cx = 0;
  let cz = 0;
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[(i + 1) % n];
    const cross = x0 * z1 - x1 * z0;
    a += cross;
    cx += (x0 + x1) * cross;
    cz += (z0 + z1) * cross;
  }
  if (Math.abs(a) < 1e-9) return [outline[0][0], outline[0][1]];
  return [cx / (3 * a), cz / (3 * a)];
}
