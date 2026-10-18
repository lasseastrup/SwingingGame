/**
 * The city's outline (DESIGN §9.2): how far the flat city ground reaches from the centre in every
 * direction, and what lies beyond it, the shore or the countryside.
 *
 * The outline is a radius per direction (chart metres, `OUTLINE_SAMPLES` of them, counted from +x
 * toward +z), read off the natural terrain along rays from the centre:
 * - a blob about `OUTLINE_RADIUS` across, a little different in every direction;
 * - pulled in to the shore wherever the sea is nearer (water for `SEA_RUN` metres in a row: a lake or
 *   an inlet is filled in instead);
 * - pulled in to the foot of the hills, where the land rises `HILL_HEIGHT` above the sea;
 * - never nearer the centre than `OUTLINE_MIN`, so downtown and the Ring are whole;
 * - smoothed, so the edge has no notches where a ray happened to find a cove.
 *
 * Plain data and maths, deterministic: the planet worker flattens the terrain under it, the layout
 * keeps its roads inside it, and the ground query knows where the city's sphere ends.
 */
import { CHART_K, CITY_CENTRE, CITY_EAST, CITY_SOUTH, GROUND_RADIUS, chartToLocal } from './chart';

/** Chart metres per unit of the stereographic coordinates (n·E, n·S) / (1 + n·C). */
export const CHART_UNIT = 2 * GROUND_RADIUS * CHART_K;

/** Directions the outline is sampled in. */
export const OUTLINE_SAMPLES = 128;
/** Typical radius of the city (chart metres) before the shore and the hills cut into it. */
export const OUTLINE_RADIUS = 520;
/** The outline never comes nearer the centre than this (chart metres). */
export const OUTLINE_MIN = 330;
/** Water this long along a ray (m) is the sea; anything shorter is filled in. */
export const SEA_RUN = 60;
/** The city stops where the natural land rises this far above the sea (m). */
export const HILL_HEIGHT = 45;
/** Ramp from the city ground back to the natural terrain (chart metres): inland, and at the shore. */
export const FEATHER_INLAND = 80;
export const FEATHER_SHORE = 15;
/** The quay's edge stands this far back from where the water began (chart metres). */
export const SHORE_MARGIN = 4;

export interface CityOutline {
  /** Chart metres from the centre to the edge of the flat ground, at angle 2π·i / N from +x toward +z. */
  radius: number[];
  /** Length of the ramp beyond the edge at the same angles (chart metres). */
  feather: number[];
  /** 1 where the edge is the shore (the sea is just beyond it), 0 inland; between at a change. */
  shore: number[];
}

/** What the outline is read from: the natural terrain, in metres above the sea, at a unit direction. */
export type MetresAboveSea = (x: number, y: number, z: number) => number;

/** Index position of a chart angle among the samples, in [0, N). */
function samplePosition(angle: number): number {
  const t = (angle / (2 * Math.PI)) * OUTLINE_SAMPLES;
  const w = t % OUTLINE_SAMPLES;
  const p = w < 0 ? w + OUTLINE_SAMPLES : w;
  // A tiny negative angle wraps to exactly N in floating point.
  return p >= OUTLINE_SAMPLES ? 0 : p;
}

/** A sampled quantity at any chart angle, interpolated between its two neighbouring samples. */
export function sampleAt(values: readonly number[], angle: number): number {
  const t = samplePosition(angle);
  const i = Math.floor(t);
  const f = t - i;
  const a = values[i];
  const b = values[(i + 1) % OUTLINE_SAMPLES];
  return a + (b - a) * f;
}

/** Radius of the outline toward chart (x, z) (chart metres). */
export function outlineRadiusToward(o: CityOutline, x: number, z: number): number {
  return sampleAt(o.radius, Math.atan2(z, x));
}

/** How far chart (x, z) lies beyond the outline (chart metres): negative inside the city. */
export function beyondOutline(o: CityOutline, x: number, z: number): number {
  return Math.hypot(x, z) - sampleAt(o.radius, Math.atan2(z, x));
}

/**
 * How far the unit direction (dx, dy, dz) lies beyond the outline (chart metres): negative inside
 * the city, +Infinity on the planet's far half. Allocation-free: the ground query runs it per step.
 */
export function beyondOutlineAt(o: CityOutline, dx: number, dy: number, dz: number): number {
  const C = CITY_CENTRE;
  const nc = dx * C.x + dy * C.y + dz * C.z;
  if (nc <= 0) return Infinity;
  const k = CHART_UNIT / (1 + nc);
  const u = (dx * CITY_EAST.x + dy * CITY_EAST.y + dz * CITY_EAST.z) * k;
  const v = (dx * CITY_SOUTH.x + dy * CITY_SOUTH.y + dz * CITY_SOUTH.z) * k;
  return Math.sqrt(u * u + v * v) - sampleAt(o.radius, Math.atan2(v, u));
}

/** Chart point on the outline at an angle, moved `inset` metres toward the centre. */
export function outlinePoint(o: CityOutline, angle: number, inset = 0): [number, number] {
  const r = sampleAt(o.radius, angle) - inset;
  return [r * Math.cos(angle), r * Math.sin(angle)];
}

/**
 * Read the outline off the natural terrain. `above` gives metres above the sea at a unit direction;
 * `seed` makes the blob's own shape.
 */
export function computeCityOutline(above: MetresAboveSea, seed: number): CityOutline {
  const N = OUTLINE_SAMPLES;
  const blob = blobRadii(seed);
  const raw: number[] = new Array(N);
  const shoreRaw: number[] = new Array(N);
  const p = { x: 0, y: 0, z: 0 };
  const at = (r: number, c: number, s: number): number => {
    chartToLocal(r * c, 0, r * s, p);
    return above(p.x / GROUND_RADIUS, p.y / GROUND_RADIUS, p.z / GROUND_RADIUS);
  };
  const STEP = 8;
  const REACH = OUTLINE_RADIUS * 1.4;
  for (let i = 0; i < N; i++) {
    const a = (2 * Math.PI * i) / N;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Walk out until the sea (a long enough run of water) or a hill; refine the start of either.
    let sea = Infinity;
    let hill = Infinity;
    let wetFrom = -1;
    let lastDry = 0;
    for (let r = 0; r <= REACH; r += STEP) {
      const m = at(r, c, s);
      if (m < 0.5) {
        if (wetFrom < 0) wetFrom = r;
        if (r - wetFrom + STEP >= SEA_RUN) {
          sea = refine(lastDry, wetFrom, (q) => at(q, c, s) < 0.5);
          break;
        }
      } else {
        wetFrom = -1;
        lastDry = r;
        if (m > HILL_HEIGHT && r >= OUTLINE_MIN) {
          hill = refine(r - STEP, r, (q) => at(q, c, s) > HILL_HEIGHT);
          break;
        }
      }
    }
    const shore = sea - SHORE_MARGIN;
    raw[i] = Math.max(OUTLINE_MIN, Math.min(blob[i], shore, hill));
    shoreRaw[i] = shore <= Math.min(blob[i], hill) + 1 ? 1 : 0;
  }
  const radius = smooth(raw, 4).map((r) => Math.max(OUTLINE_MIN, r));
  const shore = smooth(shoreRaw, 3);
  const feather = shore.map((k) => FEATHER_INLAND + (FEATHER_SHORE - FEATHER_INLAND) * k);
  return { radius, feather, shore };
}

/** The blob before the terrain has its say: a sum of a few slow waves round the circle. */
function blobRadii(seed: number): number[] {
  // A small integer hash per wave keeps this free of any generator state.
  const waves = [
    { k: 2, amp: 0.07 },
    { k: 3, amp: 0.05 },
    { k: 4, amp: 0.035 },
    { k: 5, amp: 0.025 },
  ].map((w, j) => ({ ...w, phase: hash01(seed, j) * 2 * Math.PI }));
  const out: number[] = [];
  for (let i = 0; i < OUTLINE_SAMPLES; i++) {
    const a = (2 * Math.PI * i) / OUTLINE_SAMPLES;
    let f = 1;
    for (const w of waves) f += w.amp * Math.cos(w.k * a + w.phase);
    out.push(OUTLINE_RADIUS * f);
  }
  return out;
}

/** The first r in (lo, hi] where `hit` holds, to a metre, given it does not at lo and does at hi. */
function refine(lo: number, hi: number, hit: (r: number) => boolean): number {
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (hit(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Circular Gaussian smoothing with a deviation of `sigma` samples. */
function smooth(values: readonly number[], sigma: number): number[] {
  const N = values.length;
  const reach = Math.ceil(sigma * 3);
  const weights: number[] = [];
  for (let d = -reach; d <= reach; d++) weights.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
  const total = weights.reduce((a, b) => a + b, 0);
  return values.map((_, i) => {
    let sum = 0;
    for (let d = -reach; d <= reach; d++) sum += values[(((i + d) % N) + N) % N] * weights[d + reach];
    return sum / total;
  });
}

function hash01(seed: number, j: number): number {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(j + 1, 0xc2b2ae35)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
