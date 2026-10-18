/**
 * SWING: a flatten mask for Pocket Swing's city: the terrain inside the city's outline is set to one
 * height, and a smooth ramp blends it back into the natural terrain. The outline is a radius per
 * direction round the city's centre, measured in the game's stereographic chart. Plain data, so it
 * travels to the generator worker inside ShapeParams.
 */
import { smoothstep } from '../core/math';

export interface FlattenMask {
  /** The city's centre, and the chart's east and south there (planet-local unit vectors). */
  centre: [number, number, number];
  east: [number, number, number];
  south: [number, number, number];
  /** Chart metres per unit of the stereographic coordinates (n·E, n·S) / (1 + n·C). */
  unit: number;
  /** Radius of the outline (chart metres) at N equally spaced angles from east toward south. */
  radius: number[];
  /** Length of the ramp beyond the outline (chart metres), at the same angles. */
  feather: number[];
  /** Terrain height inside the outline, in terrain units (like MeshData.data.x). */
  height: number;
}

/**
 * How far a unit direction lies beyond the outline, in chart metres: negative inside, +Infinity on
 * the planet's far half from the city.
 */
export function outlineDistance(x: number, y: number, z: number, m: FlattenMask): number {
  const [cx, cy, cz] = m.centre;
  const nc = x * cx + y * cy + z * cz;
  if (nc <= 0) return Infinity;
  const k = m.unit / (1 + nc);
  const u = (x * m.east[0] + y * m.east[1] + z * m.east[2]) * k;
  const v = (x * m.south[0] + y * m.south[1] + z * m.south[2]) * k;
  return Math.hypot(u, v) - sampleRing(m.radius, Math.atan2(v, u));
}

/** How much of the city's height a unit direction takes: 1 inside, 0 beyond the ramp, a smoothstep between. */
export function flattenWeight(x: number, y: number, z: number, m: FlattenMask): number {
  const d = outlineDistance(x, y, z, m);
  if (d <= 0) return 1;
  if (d === Infinity) return 0;
  const [cx, cy, cz] = m.centre;
  const k = m.unit / (1 + x * cx + y * cy + z * cz);
  const u = (x * m.east[0] + y * m.east[1] + z * m.east[2]) * k;
  const v = (x * m.south[0] + y * m.south[1] + z * m.south[2]) * k;
  const f = sampleRing(m.feather, Math.atan2(v, u));
  return 1 - smoothstep(0, f, d);
}

/** Flattened height of one sample. Exactly `m.height` inside, so the city's ground is a true sphere. */
export function flattenHeight(h: number, w: number, m: FlattenMask): number {
  if (w <= 0) return h;
  if (w >= 1) return m.height;
  return h + (m.height - h) * w;
}

/** Apply the mask to a height field over unit directions; rockiness fades out with it. */
export function applyFlatten(dirs: Float32Array, V: number, heights: Float32Array, rock: Float32Array, m: FlattenMask): void {
  for (let v = 0; v < V; v++) {
    const w = flattenWeight(dirs[v * 3], dirs[v * 3 + 1], dirs[v * 3 + 2], m);
    if (w <= 0) continue;
    heights[v] = flattenHeight(heights[v], w, m);
    rock[v] *= 1 - w;
  }
}

/** A value sampled at N equally spaced angles, linearly interpolated at any angle. */
function sampleRing(values: readonly number[], angle: number): number {
  const n = values.length;
  let t = (angle / (2 * Math.PI)) * n;
  t %= n;
  if (t < 0) t += n;
  // A tiny negative angle wraps to exactly n in floating point.
  if (t >= n) t = 0;
  const i = Math.floor(t);
  const f = t - i;
  const a = values[i];
  const b = values[(i + 1) % n];
  return a + (b - a) * f;
}
