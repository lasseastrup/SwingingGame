/**
 * The grade: how the picture is exposed and coloured, by how high the sun stands where the camera is
 * (`airSunSine`: 0.8 high noon, 0.35 golden hour, 0.05 the sun on the horizon, −0.1 dusk, −0.3 night).
 * A colourist's keys, dissolved into one another: golden hour is warm in the light and teal-blue in the
 * shade, noon is clean and bright, dusk violet, night deep blue with the lamps' amber left alone.
 *
 * `LookState` works on top: 1 (or 0 for `warmth`) leaves the grade as it is here.
 *
 * Plain numbers, no three.js: tested in Node.
 */

export type Rgb = readonly [number, number, number];

export interface GradeKey {
  /** The sun's height this key stands for. */
  s: number;
  /** Stops of light are worked out from this: linear multiplier before the film curve. */
  exposure: number;
  /** Added in the shadows and multiplied in the lights, after the curve (display values). */
  lift: Rgb;
  gamma: Rgb;
  gain: Rgb;
  /** The two tones shadows and highlights lean toward, and how far (0…1). */
  shadow: Rgb;
  light: Rgb;
  split: number;
  saturation: number;
  contrast: number;
  /** How much of the picture's light spills into bloom. */
  bloom: number;
}

const KEYS: readonly GradeKey[] = [
  {
    s: -0.3,
    exposure: 2.5,
    lift: [0.004, 0.008, 0.02],
    gamma: [0.98, 1, 1.06],
    gain: [0.98, 0.99, 1.04],
    shadow: [0.32, 0.42, 0.72],
    light: [1, 0.86, 0.66],
    split: 0.24,
    saturation: 1.12,
    contrast: 1.04,
    bloom: 0.16,
  },
  {
    s: -0.1,
    exposure: 2.5,
    lift: [0.008, 0.006, 0.02],
    gamma: [1, 0.98, 1.06],
    gain: [1.02, 0.98, 1.04],
    shadow: [0.4, 0.38, 0.74],
    light: [1, 0.78, 0.66],
    split: 0.24,
    saturation: 1.12,
    contrast: 1.03,
    bloom: 0.14,
  },
  {
    s: 0.02,
    exposure: 2.05,
    lift: [0.01, 0.004, 0.014],
    gamma: [1.02, 0.99, 1.02],
    gain: [1.05, 0.98, 0.97],
    shadow: [0.42, 0.4, 0.68],
    light: [1, 0.74, 0.5],
    split: 0.26,
    saturation: 1.12,
    contrast: 1.05,
    bloom: 0.12,
  },
  {
    s: 0.2,
    exposure: 1.3,
    lift: [0.006, 0.003, 0.008],
    gamma: [1.02, 1, 0.99],
    gain: [1.05, 1, 0.95],
    shadow: [0.36, 0.48, 0.66],
    light: [1, 0.82, 0.54],
    split: 0.24,
    saturation: 1.1,
    contrast: 1.07,
    bloom: 0.1,
  },
  {
    s: 0.4,
    exposure: 1.0,
    lift: [0.003, 0.003, 0.006],
    gamma: [1.01, 1, 0.99],
    gain: [1.03, 1, 0.97],
    shadow: [0.38, 0.5, 0.64],
    light: [1, 0.9, 0.7],
    split: 0.18,
    saturation: 1.1,
    contrast: 1.07,
    bloom: 0.08,
  },
  {
    s: 0.8,
    exposure: 0.76,
    lift: [0.001, 0.002, 0.005],
    gamma: [1, 1, 1],
    gain: [1.015, 1, 0.985],
    shadow: [0.42, 0.52, 0.62],
    light: [1, 0.95, 0.82],
    split: 0.13,
    saturation: 1.1,
    contrast: 1.08,
    bloom: 0.07,
  },
];

/**
 * Out where there is no air (the story's visit to the Moon): silver in the light, ink in the shade, the
 * only colour home's. The exposure is the caller's: there is no sky to go by.
 */
const OUT: GradeKey = {
  s: 1,
  exposure: 1,
  lift: [0.003, 0.004, 0.012],
  gamma: [1, 1, 1.02],
  gain: [1.01, 1, 1],
  shadow: [0.3, 0.36, 0.68],
  light: [1, 0.92, 0.78],
  split: 0.22,
  saturation: 1.14,
  contrast: 1.08,
  bloom: 0.13,
};

export type Grade = { -readonly [K in keyof GradeKey]: GradeKey[K] extends Rgb ? [number, number, number] : number };

export function newGrade(): Grade {
  return { s: 0, exposure: 1, lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], shadow: [0.5, 0.5, 0.5], light: [1, 1, 1], split: 0, saturation: 1, contrast: 1, bloom: 0.1 };
}

/** The grade for a sun at height `s`; writes into `out`. */
export function gradeAt(s: number, out: Grade): Grade {
  const n = KEYS.length;
  let i = 0;
  while (i < n - 2 && s > KEYS[i + 1].s) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const x = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s)));
  const t = x * x * (3 - 2 * x);
  out.s = s;
  // Exposure in stops: halfway between 1 and 4 is 2.
  out.exposure = a.exposure * Math.pow(b.exposure / a.exposure, x);
  mix3(a.lift, b.lift, t, out.lift);
  mix3(a.gamma, b.gamma, t, out.gamma);
  mix3(a.gain, b.gain, t, out.gain);
  mix3(a.shadow, b.shadow, t, out.shadow);
  mix3(a.light, b.light, t, out.light);
  out.split = a.split + (b.split - a.split) * t;
  out.saturation = a.saturation + (b.saturation - a.saturation) * t;
  out.contrast = a.contrast + (b.contrast - a.contrast) * t;
  out.bloom = a.bloom + (b.bloom - a.bloom) * t;
  return out;
}

/** The grade out there, for a picture exposed by `exposure`; writes into `out`. */
export function gradeOut(exposure: number, out: Grade): Grade {
  out.s = OUT.s;
  out.exposure = exposure;
  for (let i = 0; i < 3; i++) {
    out.lift[i] = OUT.lift[i];
    out.gamma[i] = OUT.gamma[i];
    out.gain[i] = OUT.gain[i];
    out.shadow[i] = OUT.shadow[i];
    out.light[i] = OUT.light[i];
  }
  out.split = OUT.split;
  out.saturation = OUT.saturation;
  out.contrast = OUT.contrast;
  out.bloom = OUT.bloom;
  return out;
}

function mix3(a: Rgb, b: Rgb, t: number, out: [number, number, number]): void {
  for (let i = 0; i < 3; i++) out[i] = a[i] + (b[i] - a[i]) * t;
}
