/**
 * The procedural run (DESIGN §10): stride length and cadence from speed, feet on the contact plane.
 *
 * A stride is one cycle of one leg: a stance, when the foot is planted and slides back under the
 * hip at exactly the ground speed (so it stays put in the world), and a swing, when it loops up
 * behind (the heel kick) and forward again to the next plant. The right leg runs half a cycle
 * behind the left. Cadence rises with speed; the stance is as long as a leg can reach, so at a
 * sprint the hero spends most of each step in the air, as sprinters do.
 *
 * Everything is a closed-form function of the phase, so the gait is continuous at every speed
 * and can be sampled for any frame without history.
 */
import { Vector3 } from 'three';
import { DIM } from './rig';

/** Steps per second at a ground speed (both feet; a stride is two steps). */
export function cadence(speed: number): number {
  return 1.9 + 0.22 * Math.min(Math.abs(speed), 16);
}

export interface GaitParams {
  /** Ground speed along the travel direction (m/s, ≥ 0). */
  speed: number;
  /** Extra knee lift (0 normal, 1 high-stepping on water). */
  lift: number;
}

export interface FootSample {
  /** Ankle position relative to the point on the ground under the hip: along travel, and up. */
  along: number;
  height: number;
  /** Foot pitch (rad, positive toe down). */
  pitch: number;
  /** 1 while planted. */
  planted: number;
  /** −1 (all the way back) … 1 (all the way forward): drives the opposite arm's swing. */
  swing: number;
}

/** Fraction of the stride a foot is planted at a ground speed. */
export function stanceDuty(speed: number): number {
  const v = Math.max(0.05, Math.abs(speed));
  const stride = (2 / cadence(v)) * v; // distance travelled per stride
  const maxStance = 0.84;
  return Math.min(0.62, Math.max(0.16, maxStance / stride));
}

/** Stance length (m): how far the body travels over a planted foot. */
export function stanceLength(speed: number): number {
  const v = Math.max(0.05, Math.abs(speed));
  return stanceDuty(v) * (2 / cadence(v)) * v;
}

/**
 * Sample one foot at stride phase `phase` (any real; the fractional part is used). Writes into
 * `out` and returns it.
 */
export function sampleFoot(phase: number, p: GaitParams, out: FootSample): FootSample {
  const s = phase - Math.floor(phase);
  const v = Math.abs(p.speed);
  const duty = stanceDuty(v);
  const length = stanceLength(v);
  const half = length / 2;
  // How much of a run this is (0 walking … 1 sprinting): shapes the swing loop.
  const run = Math.min(1, Math.max(0, (v - 2) / 7));
  if (s < duty) {
    const u = s / duty;
    out.along = half - u * length;
    out.planted = 1;
    // Heel down at the plant (toe up), rolling onto the ball of the foot before lift-off: the heel
    // rises about the ball, 0.13 m ahead of the ankle, which lifts the ankle with it.
    const toeOff = Math.max(0, (u - 0.6) / 0.4);
    out.pitch = -0.12 * (1 - Math.min(1, u / 0.2)) + 0.55 * toeOff * toeOff;
    out.height = 0.13 * Math.sin(Math.max(0, out.pitch));
    out.swing = out.along / Math.max(half, 1e-3);
  } else {
    const u = (s - duty) / (1 - duty);
    // A cubic Bézier from lift-off (−half, 0) to the plant (+half, 0): up and back first (the heel
    // kick), then forward with the knee driving, then down.
    const back = 0.06 + 0.22 * run;
    const h1 = 0.1 + 0.42 * run + 0.25 * p.lift;
    const h2 = 0.08 + 0.2 * run + 0.25 * p.lift;
    const fwd = 0.05 + 0.1 * run;
    const x0 = -half, x1 = -half - back, x2 = half + fwd, x3 = half;
    const y0 = 0, y1 = h1, y2 = h2, y3 = 0;
    const m = 1 - u;
    const b0 = m * m * m, b1 = 3 * m * m * u, b2 = 3 * m * u * u, b3 = u * u * u;
    out.along = b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3;
    out.height = b0 * y0 + b1 * y1 + b2 * y2 + b3 * y3;
    out.planted = 0;
    // Toe pointing down after lift-off, levelling out to land on the heel.
    out.pitch = (0.75 * run + 0.25) * Math.sin(Math.PI * Math.min(1, u * 1.25)) * (1 - u) + -0.12 * u * u;
    out.swing = out.along / Math.max(half + fwd, 1e-3);
  }
  return out;
}

/** Height of the pelvis joint above the ground while running at `speed`, before the bob. */
export function runPelvisHeight(speed: number): number {
  return DIM.pelvisHeight - 0.02 - 0.0075 * Math.min(Math.abs(speed), 14);
}

/** Pelvis bob (m, subtract from the height) at stride phase `phase`: lowest at each mid-stance. */
export function pelvisBob(phase: number, speed: number): number {
  const duty = stanceDuty(speed);
  const amp = Math.min(0.06, 0.008 + 0.0035 * Math.abs(speed));
  // Two bobs per stride, lowest when either foot is halfway through its stance.
  return amp * 0.5 * (1 + Math.cos(4 * Math.PI * (phase - duty / 2)));
}

/** The ankle's world position for a gait sample: ground point under the hip + along travel + up. */
export function footWorld(groundUnderHip: Vector3, travel: Vector3, normal: Vector3, f: FootSample, out: Vector3): Vector3 {
  return out
    .copy(groundUnderHip)
    .addScaledVector(travel, f.along)
    .addScaledVector(normal, DIM.ankleHeight + f.height);
}
