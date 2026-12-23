/**
 * The air: what colour the sky is, what light it throws into the shade, and what is left of the sun
 * after it has come through (VISION §7: a low warm sun, a blue sky filling the shadows).
 *
 * **Why an Earth's air on a tiny planet.** A shell of air scaled to a planet 700 m across lets a sun
 * on the horizon through almost as easily as one overhead (the path is only twice as long, where the
 * Earth's is forty times), so its sunsets are grey. What a person on the ground knows as a sky is the
 * Earth's. So the sky is worked out for the Earth (single scattering plus Hillaire's estimate of the
 * rest, with ozone, which makes the blue hour blue) and laid over the planet's own horizon, which
 * falls away below the camera as it climbs. Everything is keyed by how high the sun stands at the
 * point in question: the light of golden hour, of sunset and of dusk lie side by side in one city, and
 * a moving sun changes one uniform.
 *
 * `bakeAir()` makes two small tables on the CPU (some twenty milliseconds, in the sky worker; no
 * shader, and they survive a lost WebGL context because three keeps their data):
 * - **sky**: radiance by (height above the horizon, angle round from the sun, the sun's height);
 * - **shade**: irradiance by (the normal's lean toward the sun, its lean upward, the sun's height),
 *   with the light the sunlit ground throws back up.
 * `AIR_GLSL` reads them; `airSunSine` and `airTransmittance` are the same functions for the CPU
 * (the exposure, the grade, the lamps).
 *
 * Units: radiance and irradiance are relative to the sun's own illuminance, in the renderer's
 * convention where a white surface facing a light of colour E has radiance E.
 *
 * No three.js here: the sky worker imports this.
 */

/** Table sizes: across, round, sun. */
export const SKY_SIZE = [32, 12, 32] as const;
export const SHADE_SIZE = [8, 8, 32] as const;

/**
 * How much of the horizon's fall below a camera (or a tower's top) counts toward the sun's height
 * there. All of it would be the truth on a sphere this small, and golden hour would turn to
 * afternoon at the third floor; this much lets the towers' tops keep the sun a little longer.
 */
export const AIR_DIP = 0.3;
/** How fast the air's sun sinks near the horizon against the real one (see `airSunSine`). */
const AIR_LOW = 0.42;
/** Optical depth of the air straight up for the direct sun (red, green, blue). */
export const AIR_TAU = [0.07, 0.185, 0.43] as const;
/** The sun's height (sine) at the darkest slice of the tables: 20° below the horizon. */
const SUN_LOW = 0.35;
/** The share of the tables' sun axis given to the time after sunset. */
const SUN_SPLIT = 0.3;

/** Sine of how far the horizon lies below the horizontal at `r`, for ground of radius `ground` (same units). */
export function airHorizon(r: number, ground: number): number {
  const q = Math.min(ground / r, 1);
  return Math.sqrt(1 - q * q);
}

/**
 * The sun's height above the horizon (a sine) as the air sees it, from the sine of its elevation and
 * the horizon's dip. Low suns are drawn out: on a planet where the sun sinks a degree for every
 * twelve metres walked, this is what makes golden hour a neighbourhood rather than a street corner.
 */
export function airSunSine(mu: number, horizon: number): number {
  const d = AIR_DIP * horizon;
  const s = (mu + d) / (1 + d);
  return s * (AIR_LOW + (1 - AIR_LOW) * Math.max(s, 0));
}

function smoothstep(x: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** What the air leaves of the sun (rgb) at a sun height from `airSunSine`. */
export function airTransmittance<T extends { r: number; g: number; b: number }>(s: number, out: T): T {
  const h = Math.max(s, 0);
  const m = 1 / (h + 0.025 * Math.exp(-11 * h)) - 1;
  const set = smoothstep(s, -0.02, 0.03);
  out.r = Math.exp(-AIR_TAU[0] * m) * set;
  out.g = Math.exp(-AIR_TAU[1] * m) * set;
  out.b = Math.exp(-AIR_TAU[2] * m) * set;
  return out;
}

/** Position on the tables' sun axis (0…1) of a sun height, and the height at a position. */
export function airSunCoord(s: number): number {
  return s < 0 ? SUN_SPLIT * (1 - Math.sqrt(Math.min(1, -s / SUN_LOW))) : SUN_SPLIT + (1 - SUN_SPLIT) * Math.sqrt(Math.min(1, s));
}
export function airSunAt(c: number): number {
  if (c < SUN_SPLIT) return -SUN_LOW * (1 - c / SUN_SPLIT) ** 2;
  return ((c - SUN_SPLIT) / (1 - SUN_SPLIT)) ** 2;
}

/** Dials for the bake: 1 is the physics. */
export interface AirArt {
  /** Overall brightness of the sky against the sun (what a camera exposed for the street would show). */
  gain: number;
  /** Colourfulness of the sky and of the shade. */
  saturation: number;
  shadeSaturation: number;
  /** Brightness of the shade against the sky's: photographs of streets fill their shadows. */
  shade: number;
  /** Reflectance of the ground the sun bounces off, up into walls and overhangs. */
  ground: readonly [number, number, number];
}

export const DEFAULT_AIR: AirArt = {
  gain: 1.7,
  saturation: 1.22,
  // The sky alone would make every shadow three to six times as blue as it is red. An eye (and a
  // camera set for daylight) makes less of that: the shade is blue, not painted blue.
  shadeSaturation: 0.62,
  shade: 1.7,
  ground: [0.4, 0.34, 0.27],
};

export interface AirTables {
  /** RGBA, SKY_SIZE; x fastest. Alpha is unused (1). */
  sky: Float32Array;
  /** RGBA, SHADE_SIZE; x fastest. */
  shade: Float32Array;
  ms: number;
}

// -------------------------------------------------------------------------------------------------
// The physics: kilometres, per-kilometre coefficients (Hillaire 2020, Bruneton 2017).

const RG = 6360;
const RT = 6460;
const EYE = RG + 0.15;
const RAYLEIGH = [5.802e-3, 13.558e-3, 33.1e-3];
// A clear day's haze: half of the standard one, or the sky about the sun is white rather than gold.
const MIE = 2.0e-3;
const MIE_EXT = 2.8e-3;
const OZONE = [0.65e-3, 1.881e-3, 0.085e-3];
/** The haze's forward lobe in the table; the sharp glow round the sun is added in the shader. */
const MIE_G = 0.62;

const T_H = 24;
const T_MU = 48;

/** Transmittance to space, rgb by (height, angle above the horizon there): bilinear lookups. */
class SunTable {
  private readonly t = new Float32Array(T_H * T_MU * 3);
  /** The last lookup. */
  r = 0;
  g = 0;
  b = 0;

  constructor() {
    const steps = 28;
    for (let i = 0; i < T_H; i++) {
      const h = 100 * (i / (T_H - 1)) ** 2;
      const r = RG + Math.max(h, 0.01);
      const muH = -Math.sqrt(1 - (RG / r) ** 2);
      for (let j = 0; j < T_MU; j++) {
        const mu = muH + (1 - muH) * (j / (T_MU - 1)) ** 2;
        const far = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT));
        let o0 = 0, o1 = 0, o2 = 0;
        for (let k = 0; k < steps; k++) {
          const u = (k + 0.5) / steps;
          // Steps close up where the air is dense: near the lowest point for rays along the ground.
          const t = far * u * u;
          const dt = (far * 2 * u) / steps;
          const q = Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG;
          const dr = Math.exp(-q / 8) * dt;
          const dm = Math.exp(-q / 1.2) * dt * MIE_EXT;
          const dz = Math.max(0, 1 - Math.abs(q - 25) / 15) * dt;
          o0 += RAYLEIGH[0] * dr + dm + OZONE[0] * dz;
          o1 += RAYLEIGH[1] * dr + dm + OZONE[1] * dz;
          o2 += RAYLEIGH[2] * dr + dm + OZONE[2] * dz;
        }
        const n = (i * T_MU + j) * 3;
        // A soft edge at the horizon: the sun has a width.
        const edge = Math.min(1, (j / (T_MU - 1)) * 12);
        this.t[n] = Math.exp(-o0) * edge;
        this.t[n + 1] = Math.exp(-o1) * edge;
        this.t[n + 2] = Math.exp(-o2) * edge;
      }
    }
  }

  at(r: number, mu: number): boolean {
    const muH = -Math.sqrt(Math.max(0, 1 - (RG / r) ** 2));
    if (mu <= muH) {
      this.r = this.g = this.b = 0;
      return false;
    }
    const y = Math.min(1, Math.sqrt((mu - muH) / (1 - muH))) * (T_MU - 1);
    const x = Math.min(1, Math.sqrt(Math.max(0, r - RG) / 100)) * (T_H - 1);
    const i = Math.min(T_H - 2, x | 0), j = Math.min(T_MU - 2, y | 0);
    const fx = x - i, fy = y - j;
    const a = (i * T_MU + j) * 3, b = a + T_MU * 3;
    const w00 = (1 - fx) * (1 - fy), w01 = (1 - fx) * fy, w10 = fx * (1 - fy), w11 = fx * fy;
    const t = this.t;
    this.r = t[a] * w00 + t[a + 3] * w01 + t[b] * w10 + t[b + 3] * w11;
    this.g = t[a + 1] * w00 + t[a + 4] * w01 + t[b + 1] * w10 + t[b + 4] * w11;
    this.b = t[a + 2] * w00 + t[a + 5] * w01 + t[b + 2] * w10 + t[b + 5] * w11;
    return true;
  }
}

const S_H = 8;
const S_MU = 20;

/** Light scattered more than once, taken as even in every direction, by (height, sun). */
class ManyTable {
  private readonly t = new Float32Array(S_H * S_MU * 3);
  r = 0;
  g = 0;
  b = 0;

  constructor(sun: SunTable) {
    const dirs = 24;
    const steps = 8;
    for (let i = 0; i < S_H; i++) {
      const r0 = RG + 0.05 + 60 * (i / (S_H - 1)) ** 2;
      for (let j = 0; j < S_MU; j++) {
        const muS = -0.35 + 1.35 * (j / (S_MU - 1)) ** 2;
        const sx = Math.sqrt(Math.max(0, 1 - muS * muS));
        const L = [0, 0, 0], F = [0, 0, 0];
        for (let d = 0; d < dirs; d++) {
          const z = 1 - (2 * (d + 0.5)) / dirs;
          const a = d * 2.399963;
          const s = Math.sqrt(1 - z * z);
          const dx = s * Math.cos(a), dy = z;
          const b = r0 * dy;
          const toGround = b * b - r0 * r0 + RG * RG;
          const hits = dy < 0 && toGround > 0;
          const far = hits ? -b - Math.sqrt(toGround) : -b + Math.sqrt(b * b - r0 * r0 + RT * RT);
          const T = [1, 1, 1];
          for (let k = 0; k < steps; k++) {
            const u = (k + 0.5) / steps;
            const t = far * u * u;
            const dt = (far * 2 * u) / steps;
            const px = t * dx, py = r0 + t * dy, pz2 = (t * s * Math.sin(a)) ** 2;
            const r = Math.sqrt(px * px + py * py + pz2);
            const h = r - RG;
            const dr = Math.exp(-h / 8) * dt, dm = Math.exp(-h / 1.2) * dt, dz = Math.max(0, 1 - Math.abs(h - 25) / 15) * dt;
            sun.at(r, (px * sx + py * muS) / r);
            const S = [sun.r, sun.g, sun.b];
            for (let c = 0; c < 3; c++) {
              const sc = RAYLEIGH[c] * dr + MIE * dm;
              const ext = RAYLEIGH[c] * dr + MIE_EXT * dm + OZONE[c] * dz;
              const Tm = T[c] * Math.exp(-ext * 0.5);
              L[c] += (Tm * sc * S[c]) / (4 * Math.PI);
              F[c] += Tm * sc;
              T[c] *= Math.exp(-ext);
            }
          }
          if (hits) {
            const px = far * dx, py = r0 + far * dy;
            const mu = (px * sx + py * muS) / RG;
            if (mu > 0) {
              sun.at(RG + 0.02, mu);
              L[0] += (T[0] * sun.r * mu * 0.25) / Math.PI;
              L[1] += (T[1] * sun.g * mu * 0.25) / Math.PI;
              L[2] += (T[2] * sun.b * mu * 0.25) / Math.PI;
            }
          }
        }
        const n = (i * S_MU + j) * 3;
        for (let c = 0; c < 3; c++) this.t[n + c] = L[c] / dirs / (1 - Math.min(0.95, F[c] / dirs));
      }
    }
  }

  at(r: number, mu: number): void {
    const x = Math.min(1, Math.sqrt(Math.max(0, r - RG - 0.05) / 60)) * (S_H - 1);
    const y = Math.min(1, Math.sqrt(Math.max(0, mu + 0.35) / 1.35)) * (S_MU - 1);
    const i = Math.min(S_H - 2, x | 0), j = Math.min(S_MU - 2, y | 0);
    const fx = x - i, fy = y - j;
    const a = (i * S_MU + j) * 3, b = a + S_MU * 3;
    const w00 = (1 - fx) * (1 - fy), w01 = (1 - fx) * fy, w10 = fx * (1 - fy), w11 = fx * fy;
    const t = this.t;
    this.r = t[a] * w00 + t[a + 3] * w01 + t[b] * w10 + t[b + 3] * w11;
    this.g = t[a + 1] * w00 + t[a + 4] * w01 + t[b + 1] * w10 + t[b + 4] * w11;
    this.b = t[a + 2] * w00 + t[a + 5] * w01 + t[b + 2] * w10 + t[b + 5] * w11;
  }
}

const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * What a painter does to the physics. Three colour channels make a dull, brownish dusk of what the eye
 * and film see as blue above rose above gold; the horizon under a low sun is so much brighter than the
 * rest that it can only be shown white; and the glow after sunset is a good deal dimmer than the day,
 * which is true and no use to a game. `e`: height above the horizon (a sine), `ca`: cosine of the angle
 * round from the sun, `s`: the sun's height as the air sees it.
 */
function paint(c: [number, number, number], e: number, ca: number, s: number, art: AirArt): void {
  const low = 1 - smoothstep(s, 0.08, 0.42); // the sun is low
  const dusk = 1 - smoothstep(s, -0.03, 0.06); // the sun is setting, or has set
  // What is added by hand fades as the real glow does once the sun is down.
  const ember = s < 0 ? Math.exp(s / 0.05) : 1;
  const toward = 0.5 + 0.5 * ca;
  const high = smoothstep(e, 0.02, 0.5);
  // Dusk keeps its light for longer, and is blue up high.
  const lift = 1 + 1.8 * dusk * ember;
  c[0] *= lift * (1 - 0.3 * low * high - 0.25 * dusk * high);
  c[1] *= lift * (1 + 0.04 * low * high);
  c[2] *= lift * (1 + 0.32 * low * high + 0.45 * dusk * high);
  // Bright skies are rolled off by brightness, their colour kept.
  const roll = 1 / (1 + 0.75 * luma(c[0], c[1], c[2]) * low);
  // Gold round the low sun, along the horizon and some way up; the blue behind it gives way, or the two
  // together would only be grey.
  const band = Math.exp(-((e / 0.37) ** 2));
  const gold = low * ember * band * (0.1 + 0.9 * toward ** 3);
  c[0] = c[0] * roll + 0.34 * gold;
  c[1] = c[1] * roll * (1 - 0.2 * gold) + 0.13 * gold * (1 - 0.25 * dusk);
  c[2] = c[2] * roll * (1 - 0.55 * gold) + 0.02 * gold;
  // Rose above it, and the pale belt opposite the sunset.
  const above = Math.exp(-(((e - 0.22) / 0.2) ** 2));
  const rose = (1 - smoothstep(s, 0.02, 0.2)) * ember * above * (0.35 + 0.65 * toward);
  c[0] += 0.075 * rose;
  c[1] += 0.026 * rose;
  c[2] += 0.042 * rose;
  // Nothing in the sky is pure red.
  c[1] = Math.max(c[1], 0.2 * c[0]);
  c[2] = Math.max(c[2], 0.11 * c[0]);
  // The blue hour, between the last of the glow and the night.
  const blue = smoothstep(s, -0.21, -0.07) * (1 - smoothstep(s, -0.05, 0.05));
  const deep = blue * (1.25 - 0.55 * e);
  c[0] += 0.007 * deep;
  c[1] += 0.017 * deep;
  c[2] += 0.05 * deep;
  const l = luma(c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) c[i] = Math.max(0, l + (c[i] - l) * art.saturation);
}

/** Work the tables out (pure: the same numbers every time). */
export function bakeAir(art: AirArt = DEFAULT_AIR): AirTables {
  const t0 = performance.now();
  const sun = new SunTable();
  const many = new ManyTable(sun);
  const [NX, NY, NZ] = SKY_SIZE;
  const steps = 14;
  const sky = new Float32Array(NX * NY * NZ * 4);
  const gain = Math.PI * art.gain;
  const g2 = MIE_G * MIE_G;
  // Per view height: what each step along the ray scatters toward the eye, whatever the sun does.
  const ux = new Float64Array(steps), uy = new Float64Array(steps), rr = new Float64Array(steps);
  const kR = new Float64Array(steps * 3), kM = new Float64Array(steps * 3);
  const c: [number, number, number] = [0, 0, 0];
  for (let x = 0; x < NX; x++) {
    // Height above the horizon: a sine, closer together near the horizon, where the colour is.
    const se = Math.max(0.002, (x / (NX - 1)) ** 2);
    const ce = Math.sqrt(1 - se * se);
    const far = -EYE * se + Math.sqrt(EYE * EYE * (se * se - 1) + RT * RT);
    const T = [1, 1, 1];
    for (let k = 0; k < steps; k++) {
      const u = (k + 0.5) / steps;
      const t = far * u * u;
      const dt = (far * 2 * u) / steps;
      const px = t * ce, py = EYE + t * se;
      const r = Math.sqrt(px * px + py * py);
      const h = r - RG;
      const dr = Math.exp(-h / 8) * dt, dm = Math.exp(-h / 1.2) * dt, dz = Math.max(0, 1 - Math.abs(h - 25) / 15) * dt;
      rr[k] = r;
      ux[k] = px / r;
      uy[k] = py / r;
      for (let i = 0; i < 3; i++) {
        const ext = RAYLEIGH[i] * dr + MIE_EXT * dm + OZONE[i] * dz;
        // The step's own extinction, integrated rather than sampled: few steps stay smooth.
        const w = (T[i] * (1 - Math.exp(-ext))) / Math.max(ext, 1e-9);
        kR[k * 3 + i] = w * RAYLEIGH[i] * dr;
        kM[k * 3 + i] = w * MIE * dm;
        T[i] *= Math.exp(-ext);
      }
    }
    for (let z = 0; z < NZ; z++) {
      const ss = airSunAt(z / (NZ - 1));
      const cs = Math.sqrt(1 - ss * ss);
      for (let y = 0; y < NY; y++) {
        // Round from the sun: the coordinate is the sine of half the angle.
        const ca = 1 - 2 * (y / (NY - 1)) ** 2;
        const mu = ce * cs * ca + se * ss;
        const pR = (3 / (16 * Math.PI)) * (1 + mu * mu);
        const pM = ((3 / (8 * Math.PI)) * (1 - g2) * (1 + mu * mu)) / ((2 + g2) * (1 + g2 - 2 * MIE_G * mu) ** 1.5);
        let r = 0, g = 0, b = 0;
        for (let k = 0; k < steps; k++) {
          const muS = ux[k] * cs * ca + uy[k] * ss;
          const n = k * 3;
          many.at(rr[k], muS);
          r += (kR[n] + kM[n]) * many.r;
          g += (kR[n + 1] + kM[n + 1]) * many.g;
          b += (kR[n + 2] + kM[n + 2]) * many.b;
          if (!sun.at(rr[k], muS)) continue;
          r += (kR[n] * pR + kM[n] * pM) * sun.r;
          g += (kR[n + 1] * pR + kM[n + 1] * pM) * sun.g;
          b += (kR[n + 2] * pR + kM[n + 2] * pM) * sun.b;
        }
        const o = (x + NX * (y + NY * z)) * 4;
        c[0] = r * gain;
        c[1] = g * gain;
        c[2] = b * gain;
        paint(c, se, ca, ss, art);
        sky[o] = c[0];
        sky[o + 1] = c[1];
        sky[o + 2] = c[2];
        sky[o + 3] = 1;
      }
    }
  }
  return { sky, shade: bakeShade(sky, art), ms: performance.now() - t0 };
}

/** The light that falls on a surface from the whole sky and from the ground, by its normal. */
function bakeShade(sky: Float32Array, art: AirArt): Float32Array {
  const [NX, NY, NZ] = SHADE_SIZE;
  const [SX, SY] = SKY_SIZE;
  const out = new Float32Array(NX * NY * NZ * 4);
  const EL = 10;
  const AZ = 12;
  // Directions over the upper half, even in solid angle, and their mirror images below.
  const n = EL * AZ;
  const dir = new Float32Array(n * 3);
  const cell = new Int32Array(n);
  for (let i = 0; i < EL; i++) {
    const s = (i + 0.5) / EL;
    const c = Math.sqrt(1 - s * s);
    for (let j = 0; j < AZ; j++) {
      const a = ((j + 0.5) / AZ) * 2 * Math.PI;
      const k = i * AZ + j;
      dir[k * 3] = c * Math.cos(a);
      dir[k * 3 + 1] = s;
      dir[k * 3 + 2] = c * Math.sin(a);
      const x = Math.round(Math.sqrt(s) * (SX - 1));
      const y = Math.round(Math.sqrt(Math.max(0, 0.5 - 0.5 * Math.cos(a))) * (SY - 1));
      cell[k] = x + SX * y;
    }
  }
  // Weight of every direction (and of the whole lower half) for every normal.
  const weight = new Float32Array(NX * NY * n);
  const below = new Float32Array(NX * NY);
  for (let y = 0; y < NY; y++) {
    for (let x = 0; x < NX; x++) {
      let nx = (x / (NX - 1)) * 2 - 1;
      let ny = (y / (NY - 1)) * 2 - 1;
      const l = Math.hypot(nx, ny);
      if (l > 1) {
        nx /= l;
        ny /= l;
      }
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const m = x + NX * y;
      for (let k = 0; k < n; k++) {
        const d = dir[k * 3] * nx + dir[k * 3 + 1] * ny + dir[k * 3 + 2] * nz;
        // ∫ L cosθ dω / π over the half sphere of n directions.
        weight[m * n + k] = (Math.max(0, d) * 2) / n;
        below[m] += (Math.max(0, dir[k * 3] * nx - dir[k * 3 + 1] * ny + dir[k * 3 + 2] * nz) * 2) / n;
      }
    }
  }
  const T = { r: 0, g: 0, b: 0 };
  for (let z = 0; z < NZ; z++) {
    const s = airSunAt(z / (NZ - 1));
    const base = z * SX * SY;
    // Light on open ground: the whole sky and the sun; what it sends back up is this times its colour.
    let gr = 0, gg = 0, gb = 0;
    for (let k = 0; k < n; k++) {
      const o = (base + cell[k]) * 4;
      const w = (dir[k * 3 + 1] * 2) / n;
      gr += sky[o] * w;
      gg += sky[o + 1] * w;
      gb += sky[o + 2] * w;
    }
    airTransmittance(s, T);
    const up = Math.max(0, s);
    gr = (gr * art.shade + T.r * up) * art.ground[0];
    gg = (gg * art.shade + T.g * up) * art.ground[1];
    gb = (gb * art.shade + T.b * up) * art.ground[2];
    for (let m = 0; m < NX * NY; m++) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < n; k++) {
        const w = weight[m * n + k];
        if (w === 0) continue;
        const o = (base + cell[k]) * 4;
        r += sky[o] * w;
        g += sky[o + 1] * w;
        b += sky[o + 2] * w;
      }
      const l = luma(r, g, b);
      const q = (m + NX * NY * z) * 4;
      out[q] = Math.max(0, l + (r - l) * art.shadeSaturation) * art.shade + gr * below[m];
      out[q + 1] = Math.max(0, l + (g - l) * art.shadeSaturation) * art.shade + gg * below[m];
      out[q + 2] = Math.max(0, l + (b - l) * art.shadeSaturation) * art.shade + gb * below[m];
      out[q + 3] = 1;
    }
  }
  return out;
}

// -------------------------------------------------------------------------------------------------
// On the GPU (the textures themselves: sky/textures.ts)

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const scale3 = (s: readonly number[]): string => `vec3(${s.map((n) => f((n - 1) / n)).join(', ')})`;
const bias3 = (s: readonly number[]): string => `vec3(${s.map((n) => f(0.5 / n)).join(', ')})`;

/**
 * The air for shaders. Needs `uSunDir` and `uSunColor` declared; `up` is the direction away from the
 * planet's centre, `horizon` comes from `airHorizon(distance from the centre)`.
 *
 * - `skyAt(dir, up, e, mu, s)`: the clear sky (no sun disc, no clouds) toward a unit direction, e =
 *   skyHeight(dir, up, horizon) (`skyRadiance` in `shaders/light.ts` works the rest out);
 * - `skyShade(n, up, mu, s)`: the sky's and the ground's light on a surface (mu = dot(up, uSunDir),
 *   s = airSunSine(mu, horizon));
 * - `airTransmittance(s)`: the colour the air leaves of the sun;
 * - `sunGlow(dir, e, s)`: the bright haze round the sun, e = skyHeight(dir, up, horizon); `sunHaze`: the
 *   broad part of it alone.
 */
export const AIR_GLSL = /* glsl */ `
#ifndef AIR_GLSL
#define AIR_GLSL
uniform highp sampler3D uAirSky;
uniform highp sampler3D uAirShade;
// The ground's radius in world units: the horizon is measured from it.
uniform float uAirGround;
// The night's own sky (linear rgb): straight up, and along the horizon.
uniform vec3 uNightUp;
uniform vec3 uNightLow;
// x: how overcast (0…1): the sun goes, the sky greys.
uniform float uOvercast;

float airHorizon(float r) {
  float q = min(uAirGround / r, 1.0);
  return sqrt(1.0 - q * q);
}
float airSunSine(float mu, float horizon) {
  float d = ${f(AIR_DIP)} * horizon;
  float s = (mu + d) / (1.0 + d);
  return s * (${f(AIR_LOW)} + ${f(1 - AIR_LOW)} * max(s, 0.0));
}
vec3 airTransmittance(float s) {
  float h = max(s, 0.0);
  float m = 1.0 / (h + 0.025 * exp(-11.0 * h)) - 1.0;
  return exp(-vec3(${AIR_TAU.map(f).join(', ')}) * m) * smoothstep(-0.02, 0.03, s);
}
float airSunCoord(float s) {
  return s < 0.0 ? ${f(SUN_SPLIT)} * (1.0 - sqrt(min(1.0, s * ${f(-1 / SUN_LOW)}))) : ${f(SUN_SPLIT)} + ${f(1 - SUN_SPLIT)} * sqrt(min(1.0, s));
}
// How high a direction points above the horizon, 0…1 (a sine, stretched so straight up stays up).
float skyHeight(vec3 dir, vec3 up, float horizon) {
  return clamp((dot(dir, up) + horizon) / (1.0 + horizon), 0.0, 1.0);
}
vec3 skyAt(vec3 dir, vec3 up, float e, float mu, float s) {
  vec3 view = dir - up * dot(dir, up);
  vec3 sun = uSunDir - up * mu;
  float aside = dot(view, sun) / max(sqrt(dot(view, view) * dot(sun, sun)), 1e-5);
  float root = sqrt(e);
  vec3 c = vec3(root, sqrt(max(0.5 - 0.5 * aside, 0.0)), airSunCoord(s));
  vec3 day = texture(uAirSky, c * ${scale3(SKY_SIZE)} + ${bias3(SKY_SIZE)}).rgb * uSunColor;
  // Cloud from edge to edge: the light of the whole sky, evened out, a little brighter overhead.
  vec3 grey = vec3(dot(texture(uAirShade, vec3(0.5, 0.9, c.z)).rgb * uSunColor, vec3(0.3, 0.5, 0.2)));
  day = mix(day, grey * vec3(0.93, 0.98, 1.05) * (0.85 + 0.2 * e), uOvercast);
  return day + mix(uNightLow, uNightUp, root);
}
vec3 skyShade(vec3 n, vec3 up, float mu, float s) {
  float ny = dot(n, up);
  float nx = (dot(n, uSunDir) - ny * mu) / sqrt(max(1.0 - mu * mu, 0.02));
  vec3 c = vec3(clamp(vec2(nx, ny) * 0.5 + 0.5, 0.0, 1.0), airSunCoord(s));
  vec3 day = texture(uAirShade, c * ${scale3(SHADE_SIZE)} + ${bias3(SHADE_SIZE)}).rgb * uSunColor;
  if (uOvercast > 0.0) {
    // Under a closed sky the shade is grey, and comes from above.
    vec3 all = texture(uAirShade, vec3(0.5, 0.9, c.z)).rgb * uSunColor;
    day = mix(day, vec3(0.94, 0.99, 1.05) * (dot(all, vec3(0.3, 0.5, 0.2)) * (0.92 + 0.36 * ny)), uOvercast * 0.9);
  }
  return day + mix(uNightLow, uNightUp, 0.5 + 0.5 * ny) * 1.6;
}
// The broad glow the haze between us and a tower takes from the sun behind it.
vec3 sunHaze(vec3 dir, float e, float s) {
  float wide = 0.19 / pow(1.72 - 1.44 * dot(dir, uSunDir), 1.5);
  return uSunColor * airTransmittance(max(e, s)) * (0.05 * wide) * (1.0 - uOvercast) * smoothstep(-0.1, 0.03, s);
}
// That, and the fire close round the disc.
vec3 sunGlow(vec3 dir, float e, float s) {
  float close = 0.0199 / pow(1.98015 - 1.98 * dot(dir, uSunDir), 1.5);
  return sunHaze(dir, e, s) + uSunColor * airTransmittance(max(e, s)) * min(0.012 * close, 9.0) * (1.0 - uOvercast) * smoothstep(-0.1, 0.03, s);
}
#endif
`;

/** Where the air above the camera gives out as it climbs, metres over the ground: from, to. */
export const AIR_TOP: readonly [number, number] = [170, 620];

/**
 * What is left of the sky in a direction from high up, for whoever draws it (after LIGHT_GLSL). Straight
 * up it goes first, and the stars come out by day; a band of it along the horizon, where one looks through
 * the thick of it, stays longest.
 */
export const AIR_LEFT_GLSL = /* glsl */ `
// x: of the air overhead, 1 down among the houses … 0; y: of the band along the horizon, 0 out in space.
uniform vec2 uAirOver;
float airLeft(vec3 q, float r, vec3 dir) {
  float b = dot(q, dir);
  // The lowest a ray comes on its way.
  float low = b < 0.0 ? sqrt(max(r * r - b * b, 0.0)) : r;
  return (1.0 - smoothstep(${f(AIR_TOP[0])} * uMetre, ${f(AIR_TOP[1])} * uMetre, low - uAirGround)) * uAirOver.y;
}
`;
