/**
 * Lit windows at dusk and night (DESIGN §9.7, §14): the night side of the planet is where windows light up,
 * as the street lamps do.
 *
 * **Which windows.** Every window has a hash in [0, 1), and every storey of a facade run an occupancy (0.55 to
 * 1.45, a hash of the storey), so some floors are busier than others. A window's light value is its hash over
 * its storey's occupancy, and where the sun has set it is lit when that value is under the share of windows lit
 * there, which grows from none at dusk to about a quarter at full night: the terminator sweeps across the city
 * with the lights coming on behind it. The same value picks the window's tint (warm, pale or, rarely, cool)
 * and brightness; a few bright ones clear the bloom threshold on the tiers that have bloom (luminance 2.2, before
 * the night's exposure boost, so the rest stay well under it), while they are small on screen.
 *
 * **The same window at every LOD.** A window is named by its building, its footprint edge, the first storey
 * of its facade run (a run of storeys with one height, as Storey's massing splits them), its storey in the
 * run and its bay along the edge. The massing's facade shader finds the bay and storey under each fragment
 * from the same numbers the geometry uses; each facade quad carries its run's 16-bit seed (`windowSeed`,
 * written by Storey's `buildLOD2` through `host.windowSeed`), and the shader hashes seed, storey and bay with
 * the same integer hash as here (`WINDOW_GLSL`). Shells and full detail tag each window pane's vertices with
 * the finished light value (`windowTag`, through `host.windowTag`). So the switch between LODs lights the
 * same windows in the same places. Where a massing's windows are smaller than a pixel, they glow with what
 * they average to instead of sparkling, along each axis on its own: a facade seen edge-on keeps its floors
 * as bands of light, each as bright as its occupancy.
 *
 * **Night.** Read per fragment from the planet's own uniforms, as the lit material exposes them
 * (`render/litMaterial.ts`): the direction from the planet's centre (`vLitWorldPos`, `uPlanetCenter`)
 * against the sun's (`uSunDir`). Without the planet's lighting (plain sandboxes) it is day unless
 * `windowUniforms.uWindowNight` forces a night amount.
 *
 * Deterministic and cheap: integer hashes, no textures, no extra draw calls, no `discard`.
 */
import type * as THREE from 'three';
import { floorH, host, tierStart, type StoreyBuilding } from '../../vendor/storey/storey.js';

/** The integer hash both sides use (lowbias32, Chris Wellons): the same bits as `windowHash32` in GLSL. */
export function hash32(x: number): number {
  x >>>= 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

/** A facade run's window seed (16 bits): its building, its footprint edge and its first storey. */
export function windowSeed(building: number, edge: number, runBase: number): number {
  return hash32(hash32(building + 0x9e3779b9) ^ ((edge & 0xff) << 8) ^ (runBase & 0xff)) & 0xffff;
}

/** One window's hash in [0, 1): its run's seed, its storey in the run and its bay. `windowHash` in GLSL. */
export function windowHash(seed: number, storeyInRun: number, bay: number): number {
  const k = ((seed & 0xffff) << 16) | ((storeyInRun & 0xff) << 8) | (bay & 0xff);
  return (hash32(k) >>> 8) / 16777216;
}

/** A storey's occupancy, 0.55–1.45 (mean 1): bay 255 of the hash, which no real bay reaches. `windowOccupancy` in GLSL. */
export function windowOccupancy(seed: number, storeyInRun: number): number {
  return 0.55 + 0.9 * windowHash(seed, storeyInRun, 255);
}

/** A window's light value: its hash over its storey's occupancy, 0 to about 1.82. Lit while under the share. */
export function windowValue(seed: number, storeyInRun: number, bay: number): number {
  return windowHash(seed, storeyInRun, bay) / windowOccupancy(seed, storeyInRun);
}

/**
 * The first storey of the facade run storey `k` belongs to, as Storey's `buildLOD2` splits a setback tier:
 * the ground storey alone, then runs of consecutive storeys of one height.
 */
export function runBase(b: StoreyBuilding, k: number): number {
  let base = tierStart(b, k);
  for (let j = base + 1; j <= k; j++) {
    if (base === 0 || Math.abs(floorH(b, j) - floorH(b, base)) >= 1e-6) base = j;
  }
  return base;
}

/** The light tag of the window in bay `j` of edge `i` on storey `k`: 1 + its light value (0 means no window). */
export function windowTag(b: StoreyBuilding, building: number, k: number, i: number, j: number): number {
  const base = runBase(b, k);
  return 1 + windowValue(windowSeed(building, i, base), k - base, j);
}

/** Point Storey's hooks at these, before generating massings or shells. */
export function installWindowHooks(): void {
  host.windowSeed = (_b, idx, i, k0) => windowSeed(idx, i, k0);
  host.windowTag = (b, idx, k, i, j) => (j === undefined ? 0 : windowTag(b, idx, k, i, j));
}

/** Shared by every building material. `uWindowNight` < 0 follows the sun; 0–1 forces a night amount. */
export const windowUniforms: { uWindowNight: THREE.IUniform<number> } = { uWindowNight: { value: -1 } };

/**
 * GLSL for the fragment stage, after the declarations of `common` (and, with `WINDOW_SUN` defined, after the
 * planet lighting's `vLitWorldPos`, `uPlanetCenter` and `uSunDir`).
 */
export const WINDOW_GLSL = /* glsl */ `
uniform float uWindowNight;
uint windowHash32(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u;
  return x;
}
// One window's hash in [0, 1): its facade run's seed, its storey in the run, its bay (windows.ts).
float windowHash(float seed, float storey, float bay) {
  uint k = ((uint(seed + 0.5) & 0xffffu) << 16u) | ((uint(storey + 0.5) & 0xffu) << 8u) | (uint(bay + 0.5) & 0xffu);
  return float(windowHash32(k) >> 8u) / 16777216.0;
}
// A storey's occupancy, 0.55 to 1.45 (bay 255 stands for the storey).
float windowOccupancy(float seed, float storey) {
  return 0.55 + 0.9 * windowHash(seed, storey, 255.0);
}
// How far into the night this fragment is: 0 until the sun is within 2 degrees of the horizon (the facades are
// still sunlit before that), 1 once it is 9 below, where the street lamps are fully on too (roads/furniture.ts).
float windowNight() {
  float n = 0.0;
#ifdef WINDOW_SUN
  n = clamp((0.03 - dot(normalize(vLitWorldPos - uPlanetCenter), uSunDir)) / 0.18, 0.0, 1.0);
#endif
  return uWindowNight < 0.0 ? n : uWindowNight;
}
// The share of windows lit (of mean occupancy): none by day, a few at dusk, about a quarter at full night.
float windowShare(float night) {
  return 0.24 * night * night * (3.0 - 2.0 * night);
}
// How bright the lights are as night falls: 0.4 at the first, 1 by full night (share 0.24).
float windowDusk(float share) {
  return 0.4 + 0.6 * min(share / 0.24, 1.0);
}
// One window's light (linear, before tone mapping and the night's exposure boost), from its light value v and
// its size on screen px (the root of its area in pixels): on while v is under the share, with a tint (warm
// lamplight, paler, or a few cool screens) and a brightness from further digits of v. Most stay well under the
// bloom threshold (luminance 2.2, before exposure); one in sixteen is a bright one, and the pale and cool among
// those bloom a little while under about 25 pixels across: a far light's glint, not a haze round a window close
// by. The share also dims them: the first lights at dusk are faint against the afterglow.
vec3 windowLight(float v, float share, float px) {
  float on = smoothstep(v - 0.02, v + 0.02, share);
  float t = fract(v * 61.803);
  float b = fract(v * 113.27 + 0.37);
  vec3 tint = t < 0.55 ? vec3(1.0, 0.58, 0.26) : (t < 0.88 ? vec3(1.0, 0.78, 0.5) : vec3(0.6, 0.76, 1.0));
  float bright = 0.45 + 0.9 * b * b + (b > 0.94 ? 2.0 * (1.0 - smoothstep(14.0, 40.0, px)) : 0.0);
  return tint * (bright * on * windowDusk(share));
}
// The mean light of windows, lit or not, when a share of them is lit: what windows too small to tell apart add
// up to (the mean tint times the mean brightness, 0.87, the bright ones' full share included).
vec3 windowMean(float share) {
  return vec3(0.828, 0.581, 0.372) * (share * windowDusk(share));
}
`;
