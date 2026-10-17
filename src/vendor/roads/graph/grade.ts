import { clamp, lerp, smoothstep, type Vec2 } from '../core/xz';

/**
 * How a road's height meets a junction's.
 *
 * A junction surface is flat, at the average height of its arms. A spline whose
 * height differs from that average would step at the junction edge, so the
 * segment either side is eased over a blend distance — which turns the step into
 * a grade, and is what a real road does approaching an intersection.
 *
 * **Shared, for the same reason `corners.ts` is shared.** The mesh eases the
 * tarmac and the lane layer has to ease the lanes over it; computed
 * independently in the two places, they agree until one of them is touched. They
 * did not agree at all before this existed: the mesh graded and the lanes took
 * the spline's own height, so on a road climbing into a flat junction the cars
 * drove through the surface on the way in and above it on the way out, by the
 * whole difference between the spline and the junction plane.
 */

/** How far a segment eases toward a junction's height, m. */
export const ELEVATION_BLEND = 18;

/**
 * The blend distance for one stretch of road.
 *
 * Never more than half the segment from each end, or two close junctions would
 * fight over the same stretch; never more than half the spline, which is the
 * cap the mesh has always applied.
 */
export function gradeBlend(runLength: number, splineLength: number): number {
  return Math.min(ELEVATION_BLEND, runLength * 0.5, splineLength * 0.5);
}

/**
 * One height, eased toward whichever junctions this stretch of road meets.
 *
 * `startY` and `endY` are each junction's surface under the point being graded: its height for a
 * flat junction, the same at every point, and its plane carried on past the gate for a tilted one —
 * see `junctionHeightAt` — so a road already lying in that plane is eased toward itself and stays
 * where it is.
 *
 * Distances are along the spline and in the same measure the mesh uses —
 * `spline.uToDistance(u)`, which is `u` times the spline's length. Both ends can
 * apply on a short segment, and the start is applied first, because that is the
 * order the mesh applies them in and the two compose.
 */
export function gradedY(
  y: number,
  distance: number,
  startDistance: number,
  endDistance: number,
  startY: number | null,
  endY: number | null,
  blend: number,
): number {
  if (startY !== null) {
    const t = clamp((distance - startDistance) / blend, 0, 1);
    if (t < 1) y = lerp(startY, y, smoothstep(t));
  }
  if (endY !== null) {
    const t = clamp((endDistance - distance) / blend, 0, 1);
    if (t < 1) y = lerp(endY, y, smoothstep(t));
  }
  return y;
}

/**
 * How far a chorded grade may sag from the curve it approximates, m.
 *
 * Two centimetres. The grade is a smoothstep, and the mesh only samples a
 * segment finely where it *bends in plan* — a straight road climbing into a
 * junction gets frames four metres apart, and chording an S-curve over four
 * metres cuts a third of a metre off it. That was invisible while the lanes took
 * the spline's own height, because they were wrong by whole metres anyway. Once
 * the lanes follow the grade, the tarmac's own faceting is what is left, and a
 * car driving a third of a metre under the road is the same complaint again.
 */
const GRADE_SAG = 0.02;

/**
 * Extra sample positions inside the blend, so the tarmac follows its own grade.
 *
 * Spaced from the height being blended rather than fixed, which is what keeps
 * this from costing anything on the roads that do not need it. A smoothstep of
 * height `h` over a blend of `b` has |y''| at most `6h/b²`, and a chord of
 * length `s` sags by `|y''| s² / 8`, so holding the sag at `GRADE_SAG` means
 * `s = b sqrt(GRADE_SAG / (0.75 h))`. A gentle grade asks for nothing, a steep
 * one for a sample every metre or so, and a road that meets its junctions at
 * their own height asks for none at all.
 */
export function gradeSamples(
  uStart: number,
  uEnd: number,
  splineLength: number,
  startStep: number,
  endStep: number,
  blend: number,
): number[] {
  const out: number[] = [];
  if (splineLength < 1e-6 || blend < 1e-6) return out;

  for (const [step, from, inward] of [
    [startStep, uStart, 1],
    [endStep, uEnd, -1],
  ] as const) {
    if (!(Math.abs(step) > 1e-3)) continue;

    const spacing = clamp(blend * Math.sqrt(GRADE_SAG / (0.75 * Math.abs(step))), 0.5, blend);
    // Up to and including the far end of the blend, where the grade has run out.
    // Without that last one the interval straddling the boundary is as long as
    // the plan sampler left it, and the corner of the S-curve is cut there.
    for (let metres = spacing; metres <= blend + 1e-9; metres += spacing) {
      const u = from + (inward * Math.min(metres, blend)) / splineLength;
      if (u > Math.min(uStart, uEnd) && u < Math.max(uStart, uEnd)) out.push(u);
    }
  }

  return out;
}

/**
 * A junction's surface: flat at `y`, or tilted to a plane through `center` with this gradient.
 *
 * ## Why a junction can tilt
 *
 * A flat junction is right on level ground and wrong on a hill. A road running down a 10% slope
 * through a flat plate has to level off across it and make up the difference either side, and the
 * blend it has for that is short: measured on a city-style tee, ramps of 25% into and out of the
 * plate with nothing else wrong, and 29% where a side road arriving 3 m lower pulled the plate's
 * average a metre below the hill. Tilted, the plate is a plane through the road that passes through
 * it, so that road runs on at its own grade and only the roads that end there are eased onto it.
 *
 * Off by default, and per junction, because a flat plate is what every junction had before and the
 * one a level street wants: a tilt is asked for where a junction sits on a slope.
 */
export interface JunctionPlane {
  center: Vec2;
  y: number;
  /**
   * Rise per metre along x and along z, or absent for a flat junction.
   *
   * Absent rather than zero, so that a flat junction's heights are exactly the numbers they always
   * were, with no zero gradient added to them.
   */
  slope?: Vec2;
}

/** A junction's surface height at a plan point. */
export function junctionHeightAt(j: JunctionPlane, p: Vec2): number {
  if (!j.slope) return j.y;
  return j.y + j.slope.x * (p.x - j.center.x) + j.slope.z * (p.z - j.center.z);
}

/**
 * How much a junction's surface rises per metre in a direction: what a road arriving at it has to
 * tip across its width by, measured along its own right, to meet it.
 */
export function junctionCrossfall(j: JunctionPlane, right: Vec2): number {
  if (!j.slope) return 0;
  return j.slope.x * right.x + j.slope.z * right.z;
}

/**
 * One cross-slope, eased toward whichever junctions this stretch of road meets.
 *
 * The same blend as `gradedY`, applied in the same order, so a road tips exactly as far across its
 * width as its height has been drawn toward the plane: all the way at the gate, where it meets the
 * junction's edge, and none once the blend has run out. Rise per metre of lateral offset, to the
 * road's right.
 */
export function gradedCrossfall(
  distance: number,
  startDistance: number,
  endDistance: number,
  startFall: number | null,
  endFall: number | null,
  blend: number,
): number {
  let fall = 0;
  if (startFall !== null) {
    const t = clamp((distance - startDistance) / blend, 0, 1);
    if (t < 1) fall = lerp(startFall, fall, smoothstep(t));
  }
  if (endFall !== null) {
    const t = clamp((endDistance - distance) / blend, 0, 1);
    if (t < 1) fall = lerp(endFall, fall, smoothstep(t));
  }
  return fall;
}

/**
 * The plane a tilted junction lies in: fitted through the gates of the roads that pass through it.
 *
 * <b>Through the roads that pass through, not every arm.</b> A road that ends at a junction joins
 * the road it meets; it does not get a say in where that road is. Fitted to every arm alike, a side
 * road arriving 3 m below a hill pulls the plane down a metre at the node and tips it 17% across the
 * hill road toward itself, which is the dip and the ramps this exists to remove, plus a camber
 * nobody would build. Fitted to the hill road alone, the plane is that road: its height at the node
 * and its grade along it.
 *
 * <b>Level across a single road.</b> Two arms of one road are two points on a line, which says
 * nothing about the slope across it, so that is left at nothing rather than guessed — the road
 * passing through stays level across its width, and the side road is the one that tips to meet it.
 *
 * Where no road passes through — three roads meeting end to end — every arm's gate is used, since
 * none of them has a better claim than the others.
 *
 * Null where the gates say nothing at all: fewer than two, or all at one point.
 */
export function tiltedPlane(
  center: Vec2,
  gates: { at: Vec2; y: number; through: boolean }[],
): { y: number; slope: Vec2 } | null {
  const through = gates.filter((g) => g.through);
  const used = through.length >= 2 ? through : gates;
  if (used.length < 2) return null;

  const n = used.length;
  let mx = 0;
  let mz = 0;
  let my = 0;
  for (const g of used) {
    mx += g.at.x / n;
    mz += g.at.z / n;
    my += g.y / n;
  }
  let sxx = 0;
  let sxz = 0;
  let szz = 0;
  let sxy = 0;
  let szy = 0;
  for (const g of used) {
    const dx = g.at.x - mx;
    const dz = g.at.z - mz;
    const dy = g.y - my;
    sxx += dx * dx;
    sxz += dx * dz;
    szz += dz * dz;
    sxy += dx * dy;
    szy += dz * dy;
  }
  const spread = sxx + szz;
  if (spread < 1e-9) return null;

  let gx: number;
  let gz: number;
  const det = sxx * szz - sxz * sxz;
  if (det > PLANE_SPAN * spread * spread) {
    gx = (sxy * szz - szy * sxz) / det;
    gz = (szy * sxx - sxy * sxz) / det;
  } else {
    // All on one line: a gradient along it and none across. The line is the gates' own principal
    // direction, which for two gates is simply the one through both.
    const half = (sxx - szz) / 2;
    const root = Math.sqrt(half * half + sxz * sxz);
    const lambda = (sxx + szz) / 2 + root;
    let ax = sxz;
    let az = lambda - sxx;
    if (Math.abs(ax) + Math.abs(az) < 1e-12) {
      ax = sxx >= szz ? 1 : 0;
      az = sxx >= szz ? 0 : 1;
    }
    const len = Math.hypot(ax, az);
    ax /= len;
    az /= len;
    const along = (sxy * ax + szy * az) / lambda;
    gx = along * ax;
    gz = along * az;
  }
  return { y: my + gx * (center.x - mx) + gz * (center.z - mz), slope: { x: gx, z: gz } };
}

/**
 * How far from all on one line the gates have to be before the slope across them is trusted, as a
 * fraction of their spread squared. A tee's through road is two gates and exactly on a line; a
 * crossroads of two roads is four gates well off one.
 */
const PLANE_SPAN = 1e-6;
