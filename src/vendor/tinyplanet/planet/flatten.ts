/**
 * SWING: a flatten mask for a band round the planet's equator: Pocket Swing's city belt. The
 * terrain inside the band is set to one height; a smooth ramp blends it back into the natural
 * terrain. Plain data, so it travels to the generator worker inside ShapeParams.
 */
import { clamp, smoothstep } from '../core/math';

export interface FlattenMask {
  /** Half-width of the flat band in latitude (radians) about the planet's own equator (+Y is north). */
  halfLatitude: number;
  /** Width of the ramp from the band back to the natural terrain (radians). */
  feather: number;
  /** Terrain height of the band, in terrain units (like MeshData.data.x). */
  height: number;
}

/**
 * How much of the band's height a direction takes: 1 inside the band, 0 beyond band + feather,
 * a smoothstep between. `y` is the unit direction's y (the sine of its latitude).
 */
export function flattenWeight(y: number, m: FlattenMask): number {
  const lat = Math.abs(Math.asin(clamp(y, -1, 1)));
  if (m.feather <= 0) return lat <= m.halfLatitude ? 1 : 0;
  return 1 - smoothstep(m.halfLatitude, m.halfLatitude + m.feather, lat);
}

/** Flattened height of one sample. Exactly `m.height` inside the band, so the band is a true sphere. */
export function flattenHeight(h: number, w: number, m: FlattenMask): number {
  if (w <= 0) return h;
  if (w >= 1) return m.height;
  return h + (m.height - h) * w;
}

/** Apply the mask to a height field over unit directions; rockiness fades out with it. */
export function applyFlatten(dirs: Float32Array, V: number, heights: Float32Array, rock: Float32Array, m: FlattenMask): void {
  for (let v = 0; v < V; v++) {
    const w = flattenWeight(dirs[v * 3 + 1], m);
    if (w <= 0) continue;
    heights[v] = flattenHeight(heights[v], w, m);
    rock[v] *= 1 - w;
  }
}
