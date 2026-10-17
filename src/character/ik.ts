/**
 * Two-bone inverse kinematics (DESIGN §10): an arm or a leg reaching for a point.
 *
 * Analytic: the law of cosines gives the angle at the root joint, and a pole direction picks the
 * plane the limb bends in (the knee points along the pole; the elbow is pushed toward it). Targets
 * out of reach degrade gracefully: the limb points straight at them, fully extended, and a target
 * inside the root folds the limb as far as it goes. Nothing here can produce a NaN, whatever the
 * input, which the fuzz tests rely on.
 */
import { Vector3 } from 'three';

const t = new Vector3();
const p = new Vector3();

export interface TwoBoneOptions {
  /**
   * Soft IK: start easing the reach from this fraction of the full length (e.g. 0.97), so a limb
   * straightens smoothly instead of snapping when its target slides out of reach. 1 turns it off.
   */
  soft?: number;
}

/**
 * Solve a two-bone chain rooted at `root` with bone lengths `l1` and `l2` reaching for `target`.
 * Writes the middle joint (elbow, knee) and end joint (wrist, ankle) positions and returns how far
 * the end ended up from the target (0 when it was reached).
 */
export function solveTwoBone(
  root: Vector3,
  target: Vector3,
  pole: Vector3,
  l1: number,
  l2: number,
  outMid: Vector3,
  outEnd: Vector3,
  options?: TwoBoneOptions,
): number {
  t.subVectors(target, root);
  let d = t.length();
  if (!(d > 1e-7) || !Number.isFinite(d)) {
    // No direction to reach in: point along the pole, or straight down if that is degenerate too.
    t.copy(pole);
    if (!(t.lengthSq() > 1e-12) || !Number.isFinite(t.x + t.y + t.z)) t.set(0, -1, 0);
    d = 0;
  }
  t.normalize();

  const full = l1 + l2;
  const min = Math.abs(l1 - l2) + 1e-4;
  let reach = Math.min(Math.max(d, min), full - 1e-5);
  const soft = options?.soft ?? 1;
  if (soft < 1) {
    const ds = soft * full;
    if (reach > ds) {
      const span = full - 1e-5 - ds;
      reach = ds + span * (1 - Math.exp(-(reach - ds) / span));
    }
  }

  // The bend direction: the pole made perpendicular to the reach line. If the pole lies along the
  // line, any perpendicular will do; pick one stably from the axis least aligned with the line.
  p.copy(pole);
  if (!Number.isFinite(p.x + p.y + p.z)) p.set(0, 0, 1);
  p.addScaledVector(t, -p.dot(t));
  if (p.lengthSq() < 1e-10) {
    const ax = Math.abs(t.x), ay = Math.abs(t.y), az = Math.abs(t.z);
    if (ax <= ay && ax <= az) p.set(1, 0, 0);
    else if (ay <= az) p.set(0, 1, 0);
    else p.set(0, 0, 1);
    p.addScaledVector(t, -p.dot(t));
  }
  p.normalize();

  const cosA = Math.min(1, Math.max(-1, (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  outMid.copy(root).addScaledVector(t, l1 * cosA).addScaledVector(p, l1 * sinA);
  outEnd.copy(root).addScaledVector(t, reach);
  return Math.abs(d - reach);
}
