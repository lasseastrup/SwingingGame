import { Vector3 } from 'three';
import type { RoadSpline } from '../model/RoadSpline';
import type { ResolutionSettings } from '../model/RoadNetwork';
import { clamp, wrapAngle } from '../core/xz';

export interface SampleRange {
  uStart: number;
  uEnd: number;
  /** `u` values that must appear in the output (section edges, junction trims). */
  forced?: number[];
}

/**
 * Choose where to evaluate a spline for meshing.
 *
 * Resolution is expressed as a *quality target* — a maximum chord length and a
 * maximum heading change per segment — rather than a subdivision count. A plain
 * count is the wrong control: it wastes triangles on straights and still
 * facets tight curves, and it makes the cost of a long road identical to a
 * short one. With two budgets, straight runs stay at the chord limit and curves
 * densify exactly as much as their curvature demands.
 */
export function sampleSpline(
  spline: RoadSpline,
  res: ResolutionSettings,
  range: SampleRange,
): number[] {
  const uStart = clamp(Math.min(range.uStart, range.uEnd), 0, 1);
  const uEnd = clamp(Math.max(range.uStart, range.uEnd), 0, 1);
  if (uEnd - uStart < 1e-9 || spline.length < 1e-6) return [uStart, uEnd];

  const maxSeg = Math.max(0.25, res.maxSegmentLength);
  const maxAngle = Math.max(0.2, res.maxAngleDeg) * (Math.PI / 180);
  const spanMetres = spline.uToDistance(uEnd - uStart);

  // Walk a dense candidate set and keep a sample whenever either budget is
  // spent, capped so a huge network cannot stall a frame.
  //
  // The oversampling factor sets how tightly the budgets are actually met. A
  // sample can only be taken at a candidate, so the angle budget overshoots by
  // up to one candidate's worth of turn — at 6x, a 4° budget on a 30 m radius
  // curve produced 5° facets and roughly a quarter fewer samples than the
  // budget asks for. 12x halves that error, and the chord-based heading above
  // pays for it three times over.
  const OVERSAMPLE = 12;
  const steps = Math.min(8000, Math.max(8, Math.ceil((spanMetres / maxSeg) * OVERSAMPLE)));
  const du = (uEnd - uStart) / steps;

  const out: number[] = [uStart];
  const p = new Vector3();

  // Heading comes from the chord to the previous candidate rather than from
  // `tangentAt`. That is not an approximation to apologise for: the budget is
  // meant to bound the faceting between emitted chords, which is exactly what
  // the chord direction measures. It also costs one curve evaluation per
  // candidate instead of three, and this walk dominates rebuild time.
  const previous = spline.pointAt(uStart, new Vector3());
  const lastKept = previous.clone();
  let lastAngle = Number.NaN;

  for (let i = 1; i < steps; i++) {
    const u = uStart + du * i;
    spline.pointAt(u, p);

    const angle = Math.atan2(p.z - previous.z, p.x - previous.x);
    if (Number.isNaN(lastAngle)) lastAngle = angle;

    const moved = p.distanceTo(lastKept);
    const turned = Math.abs(wrapAngle(angle - lastAngle));
    if (moved >= maxSeg || turned >= maxAngle) {
      out.push(u);
      lastKept.copy(p);
      lastAngle = angle;
    }
    previous.copy(p);
  }
  out.push(uEnd);

  refineByTurn(spline, out, maxAngle);

  return range.forced?.length ? mergeForced(out, range.forced, uStart, uEnd) : out;
}

/**
 * How many times an interval may be halved to meet the heading budget.
 *
 * Five is 32 pieces, which covers the tightest bend a road can be drawn with by a wide margin: the
 * worst interval measured on a right-angle turn between knots 8 m apart overshot by a factor of two.
 * A limit at all is because this recurses on a curve the caller supplied, and a spline with a cusp in
 * it turns through a finite angle over zero distance.
 */
const REFINE_DEPTH = 5;

/**
 * Split any interval whose ends' tangents differ by more than the budget.
 *
 * ## Why the walk above is not enough on its own
 *
 * A sample can only be taken at a candidate, and the candidates are spaced by the *chord* budget:
 * span over `maxSegmentLength`, twelve to the metre-and-a-bit. That spacing is fine on anything
 * gently curved and much too coarse on a bend of two or three metres' radius, where one candidate is
 * seven degrees of turn — so a four-degree budget came out as seven, and the road's outer edge, ten
 * metres further out, faceted by a hundred millimetres. Reported as the outside of a corner looking
 * rough, and it was: the sampler was not honouring the number it was given.
 *
 * Raising the candidate density instead would pay for the tightest bend on every road in the scene.
 * This pays only where the budget was actually missed, which is why sampling elsewhere is unchanged —
 * a curve already meeting the budget is not touched, and neither is its recorded geometry.
 *
 * ## Measured on tangents, not chords
 *
 * The walk above compares the directions of two short chords, which is a fair estimate of the turn
 * and cheaper by two curve evaluations. Here the question is exactly "does this emitted segment turn
 * more than the budget", so it is asked of the tangents at its ends, which is what the surface's own
 * faceting follows.
 */
function refineByTurn(spline: RoadSpline, out: number[], maxAngle: number): void {
  const heading = (u: number): number => {
    const t = spline.tangentAt(u, _tangent);
    return Math.atan2(t.z, t.x);
  };

  const refined: number[] = [out[0]];
  let before = heading(out[0]);

  const split = (uA: number, aA: number, uB: number, aB: number, depth: number): void => {
    if (depth >= REFINE_DEPTH || Math.abs(wrapAngle(aB - aA)) <= maxAngle) return;
    const mid = (uA + uB) * 0.5;
    if (mid <= uA || mid >= uB) return;
    const aMid = heading(mid);
    split(uA, aA, mid, aMid, depth + 1);
    refined.push(mid);
    split(mid, aMid, uB, aB, depth + 1);
  };

  for (let i = 1; i < out.length; i++) {
    const after = heading(out[i]);
    split(out[i - 1], before, out[i], after, 0);
    refined.push(out[i]);
    before = after;
  }

  out.length = 0;
  out.push(...refined);
}

const _tangent = new Vector3();

/**
 * Fold required `u` values into a sample list.
 *
 * Section boundaries and junction trims must land exactly on a sample, or the
 * profile transition and the junction seam end up a fraction of a metre away
 * from where they were computed — which shows up as a visible crack.
 */
function mergeForced(base: number[], forced: number[], uStart: number, uEnd: number): number[] {
  const merged = [...base];
  for (const f of forced) {
    if (f > uStart + 1e-9 && f < uEnd - 1e-9) merged.push(f);
  }
  merged.sort((a, b) => a - b);

  const out: number[] = [];
  for (const u of merged) {
    if (out.length === 0 || u - out[out.length - 1] > 1e-9) out.push(u);
  }
  return out;
}


/**
 * Signed curvature at `u`, in 1/metres, measured in plan.
 *
 * Used for superelevation and for warning about corners too tight for the
 * design speed. Estimated from the heading change over a short arc rather than
 * from second derivatives, which are noisy across Bezier joins.
 */
export function curvatureAt(spline: RoadSpline, u: number): number {
  const total = spline.length;
  if (total < 1e-6) return 0;
  const arc = clamp(2 / total, 1e-5, 0.05);
  const u0 = clamp(u - arc, 0, 1);
  const u1 = clamp(u + arc, 0, 1);
  if (u1 - u0 < 1e-9) return 0;

  const t0 = spline.tangentAt(u0, _t0);
  const t1 = spline.tangentAt(u1, _t1);
  const delta = wrapAngle(Math.atan2(t1.z, t1.x) - Math.atan2(t0.z, t0.x));
  const metres = spline.uToDistance(u1 - u0);
  return metres > 1e-6 ? delta / metres : 0;
}

const _t0 = new Vector3();
const _t1 = new Vector3();
