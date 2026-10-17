/**
 * The procedural surfaces, as numbers.
 *
 * No three.js and no DOM: this file synthesises the pixels and nothing else.
 * `materials.ts` wraps the results in textures and materials, and the Unity port
 * wraps the same arithmetic in `Texture2D` — which is the reason the two halves
 * are separate files. A synthesis that can only run inside a canvas cannot be
 * compared against a port, and comparing it is the only way to know the port
 * looks the same.
 *
 * Every map is synthesised rather than fetched. That is partly robustness — the
 * project has no asset pipeline and cannot break because a CDN is unreachable —
 * and partly practical: the road surface is UV-mapped in **metres**, so a
 * texture only has to declare the size it tiles at and it lines up everywhere,
 * from a straight run to a junction apron.
 *
 * The heavy lifting for realism is geometry (kerbs, chamfers, markings as real
 * quads) rather than these maps. Their job is to break up flat colour and give
 * the lighting something to catch.
 */

import type { MaterialKey } from '../model/Profile';

export const TEX_SIZE = 512;

/** RGBA in 0..1, interleaved, before any quantisation to bytes. */
export type Rgba = [number, number, number, number];

/**
 * How a surface is finished, beyond its maps.
 *
 * `tileMetres` is the size the texture covers in world units. Because UVs carry
 * metres directly, the repeat is simply its reciprocal — the same material lines
 * up on a 3 m footpath and a 40 m junction apron with no per-mesh tuning.
 *
 * `depthOffset` exists for the markings. They sit a few millimetres above the
 * surface, which is not enough at grazing angles across a long road, so the
 * renderer is asked to bias them as well.
 */
export interface SurfaceRecipe {
  tileMetres: number;
  /** Base colour, 0..1, multiplying the albedo map where there is one. */
  tint: [number, number, number];
  /** Used where there is no roughness map. */
  roughness: number;
  metalness: number;
  hasAlbedo: boolean;
  hasNormal: boolean;
  hasRoughness: boolean;
  /** Normal-map strength, as passed to the Sobel. */
  normalStrength: number;
  depthOffset: boolean;
}

export const RECIPES: Record<MaterialKey, SurfaceRecipe> = {
  // Slab joints are baked into the concrete at a 1.5 m pitch, which is why its
  // tile is 6 m: four slabs per repeat keeps the joints on a believable spacing.
  asphalt: {
    tileMetres: 8,
    tint: [1, 1, 1],
    roughness: 1,
    metalness: 0,
    hasAlbedo: true,
    hasNormal: true,
    hasRoughness: true,
    normalStrength: 1.4,
    depthOffset: false,
  },
  concrete: {
    tileMetres: 6,
    tint: [1, 1, 1],
    roughness: 0.92,
    metalness: 0,
    hasAlbedo: true,
    hasNormal: true,
    hasRoughness: false,
    normalStrength: 1.1,
    depthOffset: false,
  },
  grass: {
    tileMetres: 4,
    tint: [1, 1, 1],
    roughness: 0.98,
    metalness: 0,
    hasAlbedo: true,
    hasNormal: false,
    hasRoughness: false,
    normalStrength: 0,
    depthOffset: false,
  },
  paintWhite: {
    tileMetres: 1,
    tint: [0xe8 / 255, 0xe8 / 255, 0xe2 / 255],
    roughness: 0.62,
    metalness: 0,
    hasAlbedo: false,
    hasNormal: false,
    hasRoughness: false,
    normalStrength: 0,
    depthOffset: true,
  },
  paintYellow: {
    tileMetres: 1,
    tint: [0xd8 / 255, 0xb1 / 255, 0x3a / 255],
    roughness: 0.62,
    metalness: 0,
    hasAlbedo: false,
    hasNormal: false,
    hasRoughness: false,
    normalStrength: 0,
    depthOffset: true,
  },
};

// ---------------------------------------------------------------------------
// The surfaces
// ---------------------------------------------------------------------------

/** Aggregate: sparse bright chips over a dark bituminous base. */
export function asphaltAlbedo(x: number, y: number, rnd: number): Rgba {
  const large = fbm(x, y, 4, 12);
  const patch = fbm(x, y, 3, 3, 11);
  const chip = rnd > 0.86 ? (rnd - 0.86) * 2.6 : 0;
  const v = 0.19 + large * 0.05 + patch * 0.045 + chip;
  // Very slightly warm. A blue-leaning asphalt reads as violet once the sky's
  // image-based light hits it at a grazing angle, which is most of what you see
  // of a road.
  return [v * 1.02, v, v * 0.97, 1];
}

export function asphaltHeight(x: number, y: number, rnd: number): number {
  const large = fbm(x, y, 4, 12);
  const grain = rnd * 0.55;
  return large * 0.45 + grain;
}

export function asphaltRoughness(x: number, y: number): Rgba {
  const r = 0.82 + fbm(x, y, 3, 8, 3) * 0.16;
  return [r, r, r, 1];
}

export function concreteAlbedo(x: number, y: number, rnd: number): Rgba {
  const joint = jointMask(x, y);
  const base = 0.5 + fbm(x, y, 3, 16) * 0.07 + rnd * 0.03;
  const v = base * (1 - joint * 0.42);
  return [v, v * 0.995, v * 0.96, 1];
}

export function concreteHeight(x: number, y: number, rnd: number): number {
  const joint = jointMask(x, y);
  return fbm(x, y, 3, 16) * 0.4 + rnd * 0.25 - joint * 0.8;
}

export function grassAlbedo(x: number, y: number, rnd: number): Rgba {
  const clump = fbm(x, y, 4, 24);
  const patch = fbm(x, y, 3, 6, 21);
  const g = 0.22 + clump * 0.13 + patch * 0.08 + rnd * 0.05;
  return [g * 0.55, g, g * 0.38, 1];
}

/** Darkening mask for footway slab joints, four slabs per tile. */
export function jointMask(x: number, y: number): number {
  const gx = Math.abs(((x * 4) % 1) - 0.5);
  const gy = Math.abs(((y * 4) % 1) - 0.5);
  const edge = Math.max(gx, gy);
  return edge > 0.47 ? (edge - 0.47) / 0.03 : 0;
}

// ---------------------------------------------------------------------------
// Rasterisation
// ---------------------------------------------------------------------------

export type PixelFn = (x: number, y: number, rnd: number) => Rgba;
export type HeightFn = (x: number, y: number, rnd: number) => number;

/**
 * The seeds the two raster passes use.
 *
 * They are part of the output, not an implementation detail: the random term is
 * drawn once per pixel in raster order, so which pixel gets which draw depends
 * on the seed and on the traversal. A port that seeds differently, or walks
 * columns instead of rows, produces a different texture from the same formulae.
 */
export const COLOUR_SEED = 0x9e3779b9;
export const HEIGHT_SEED = 0x85ebca6b;

/** Float RGBA, interleaved, one entry per channel per pixel. */
export function raster(size: number, fn: PixelFn): Float64Array {
  const out = new Float64Array(size * size * 4);
  const rng = mulberry32(COLOUR_SEED);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = fn(x / size, y / size, rng());
      const i = (y * size + x) * 4;
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
    }
  }
  return out;
}

export function heightField(size: number, fn: HeightFn): Float32Array {
  // Single precision, deliberately. The height field is an intermediate that only
  // feeds the Sobel below, and doubles would be marginally cleaner — but widening
  // it would move every byte of every normal map at the same moment as the port,
  // which is precisely the change that leaves a corpus unable to tell a porting
  // mistake from an intentional one. The port stores `float[]` for the same reason.
  const data = new Float32Array(size * size);
  const rng = mulberry32(HEIGHT_SEED);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      data[y * size + x] = fn(x / size, y / size, rng());
    }
  }
  return data;
}

/**
 * Sobel a height field into a tangent-space normal map, as floats in 0..1.
 *
 * Wraps at the edges, like everything else here, so the normal map tiles with
 * the albedo it belongs to rather than growing a seam of its own.
 */
export function normalFromHeight(height: Float32Array, size: number, strength: number): Float64Array {
  const out = new Float64Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx =
        at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1) -
        (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
      const dy =
        at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) -
        (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1));

      let nx = dx * strength;
      let ny = dy * strength;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;

      const i = (y * size + x) * 4;
      out[i] = nx * 0.5 + 0.5;
      out[i + 1] = ny * 0.5 + 0.5;
      out[i + 2] = (nz / len) * 0.5 + 0.5;
      out[i + 3] = 1;
    }
  }
  return out;
}

/** Floats to the bytes a GPU takes. Truncating, not rounding, as before. */
export function quantise(floats: Float64Array): Uint8Array {
  const out = new Uint8Array(floats.length);
  for (let i = 0; i < floats.length; i++) out[i] = clamp255(floats[i] * 255);
  return out;
}

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

// ---------------------------------------------------------------------------
// The maps, assembled
// ---------------------------------------------------------------------------

export interface Maps {
  albedo?: Float64Array;
  normal?: Float64Array;
  roughness?: Float64Array;
}

/** Every map a surface has, at `size`, as floats. */
export function mapsFor(key: MaterialKey, size = TEX_SIZE): Maps {
  switch (key) {
    case 'asphalt':
      return {
        albedo: raster(size, asphaltAlbedo),
        normal: normalFromHeight(heightField(size, asphaltHeight), size, RECIPES.asphalt.normalStrength),
        roughness: raster(size, asphaltRoughness),
      };
    case 'concrete':
      return {
        albedo: raster(size, concreteAlbedo),
        normal: normalFromHeight(heightField(size, concreteHeight), size, RECIPES.concrete.normalStrength),
      };
    case 'grass':
      return { albedo: raster(size, grassAlbedo) };
    default:
      return {};
  }
}

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, y: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/**
 * Value noise on a lattice that wraps.
 *
 * `period` is the whole reason a texture generated here tiles at all: the four
 * lattice corners are taken modulo it, so a sample at `x` and one at
 * `x + period` are the same value and the map joins itself at its edge.
 *
 * Without it every map in this file had a hard seam all the way round. On a
 * road that is invisible — the surface is eight metres of texture and you never
 * see more than one repeat across it — but a junction apron is forty metres
 * wide and mapped from above, so it showed the repeat as a grid of eight-metre
 * squares, which is what a "UV problem" on an apron turns out to be.
 */
export function valueNoise(x: number, y: number, period: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const wrap = (n: number) => ((n % period) + period) % period;
  const x0 = wrap(xi);
  const x1 = wrap(xi + 1);
  const y0 = wrap(yi);
  const y1 = wrap(yi + 1);

  const a = hash2(x0, y0);
  const b = hash2(x1, y0);
  const c = hash2(x0, y1);
  const d = hash2(x1, y1);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Fractal value noise across one texture tile.
 *
 * `x` and `y` are texture coordinates in [0, 1), and `cells` is how many
 * lattice cells the coarsest octave spans across the whole tile. Each octave
 * doubles that and wraps at its own period, so every octave — and therefore the
 * sum — repeats exactly at the tile edge. `cells` has to be a whole number for
 * that to hold, which is why the scales above are integers rather than the
 * 0.8s and 1.5s they used to be.
 *
 * `seed` shifts which part of the hash an octave lands on, for maps that would
 * otherwise be visibly the same shape. It must be a whole number too: an
 * integer shift moves the lattice without moving the period.
 *
 * `tests/geometry.test.ts` holds it to that promise. It is the kind of thing
 * that regresses silently: nothing throws when a texture stops tiling, it just
 * grows a grid on every surface wide enough to show one.
 */
export function fbm(x: number, y: number, octaves: number, cells: number, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let freq = cells;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq + seed, y * freq + seed, freq) * amp;
    freq *= 2;
    amp *= 0.5;
  }
  return sum;
}
