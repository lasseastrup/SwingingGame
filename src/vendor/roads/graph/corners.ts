import {
  add2,
  clamp,
  dist2,
  dot2,
  lineIntersect,
  norm2,
  right2,
  scale2,
  sub2,
  type Vec2,
} from '../core/xz';
import type { Arm, Junction } from './NetworkGraph';

/**
 * Junction corner geometry, shared by the graph's trim pass and the mesh
 * builder.
 *
 * These two **must** agree exactly. The graph decides how far back each arm's
 * road stops; the builder draws the kerb that fills the gap. If they compute
 * the corner even slightly differently the two disagree about where the seam
 * is, and every junction in the network gets a visible crack. Keeping the maths
 * in one place is the only way to guarantee they cannot drift apart.
 */
/**
 * How close to straight two arms must be before they count as one road running
 * through the junction rather than meeting at a corner.
 */
export const THROUGH_TOLERANCE = (12 * Math.PI) / 180;

/** True when these two arms form a road passing through, so there is no corner. */
export function isThroughPair(a: Vec2, b: Vec2): boolean {
  return Math.PI - Math.acos(clamp(dot2(a, b), -1, 1)) < THROUGH_TOLERANCE;
}

export interface Corner {
  /** Index of the arm on the low-heading side of this corner. */
  armA: number;
  armB: number;
  /** Where the two facing road edges would meet if extended. */
  apex: Vec2;
  /** Interior angle of the unpaved block at the apex, in radians. */
  blockAngle: number;
  /** Setback from the apex at which the kerb must start turning. */
  tangentLength: number;
}

/**
 * Find the kerb corners of a junction.
 *
 * Arms are sorted by heading and increasing heading turns to the driver's
 * right, so the corner between consecutive arms is bounded by the first arm's
 * **right** edge and the next arm's **left** edge.
 *
 * The setback is `r / tan(psi/2)`, not `r`. Those coincide only at a right
 * angle, and the difference is what makes acute junctions work: a 30° fork
 * needs its edges pulled back nearly four times the corner radius before an arc
 * of that radius fits between them. Using `r` directly is the classic reason
 * wye junctions come out pinched.
 */
export function computeCorners(junction: Junction): Corner[] {
  const arms = junction.arms;
  const n = arms.length;
  if (n < 3) return [];

  const out: Corner[] = [];

  for (let i = 0; i < n; i++) {
    const ai = i;
    const bi = (i + 1) % n;
    const a = arms[ai];
    const b = arms[bi];

    const pa = add2(junction.center, scale2(right2(a.heading), a.carRight));
    const pb = add2(junction.center, scale2(right2(b.heading), -b.carLeft));
    const apex = lineIntersect(pa, a.heading, pb, b.heading);

    // Parallel facing edges mean no corner exists here — the through road of a
    // tee. Correctly contributes no setback, so the road runs straight through.
    if (!apex) continue;

    const blockAngle = Math.acos(clamp(dot2(a.heading, b.heading), -1, 1));
    // Two arms close to opposite are a road running *through*, not a corner.
    // Their facing edges are near-parallel, so the apex flies off toward
    // infinity and the fillet degenerates. Rejecting a band around straight
    // rather than only the exact case also keeps a slightly skewed through road
    // from demanding a huge setback for a corner that does not really exist.
    if (blockAngle < 1e-3 || Math.PI - blockAngle < THROUGH_TOLERANCE) continue;

    const tangentLength = clamp(
      junction.cornerRadius / Math.max(Math.tan(blockAngle * 0.5), 1e-3),
      0,
      junction.cornerRadius * 6,
    );

    out.push({ armA: ai, armB: bi, apex, blockAngle, tangentLength });
  }

  return out;
}

/** Minimum setback each arm needs, indexed to match `junction.arms`. */
export function cornerDemands(junction: Junction, corners: Corner[]): number[] {
  const demand = new Array<number>(junction.arms.length).fill(0);

  for (const c of corners) {
    const a = junction.arms[c.armA];
    const b = junction.arms[c.armB];
    const offset = sub2(c.apex, junction.center);
    const da = dot2(offset, a.heading) + c.tangentLength;
    const db = dot2(offset, b.heading) + c.tangentLength;
    if (da > demand[c.armA]) demand[c.armA] = da;
    if (db > demand[c.armB]) demand[c.armB] = db;
  }

  return demand;
}

/**
 * Where an arm's swept road stops.
 *
 * Read straight off the arm, which resolved it against the spline at `trimU`.
 * Recomputing it here as `center + heading * trim` would reintroduce the
 * straight-line approximation the arm exists to avoid.
 */
export function armGate(arm: Arm): { left: Vec2; right: Vec2 } {
  return { left: arm.gateLeft, right: arm.gateRight };
}

/**
 * Where the two road edges meeting at a corner would cross, using the gates'
 * own headings rather than the node's.
 *
 * The apex on `Corner` was computed before trimming, from lines through the
 * node, and is only used to size the setback. For drawing the kerb the curve
 * has to be tangent to the edges *as built*, which on a bend are a couple of
 * degrees off the node's estimate.
 */
export function gateApex(a: Arm, b: Arm, fallback: Vec2): Vec2 {
  return lineIntersect(a.gateRight, a.gateHeading, b.gateLeft, b.gateHeading) ?? fallback;
}

/** Handle scale that makes a symmetric cubic Bezier approximate a circular arc. */
const BEZIER_ARC_K = 0.5523;

/**
 * How finely a kerb corner is sampled.
 *
 * Every consumer must use this same value. The junction apron and the kerb that
 * wraps it are two polygonal approximations of the *same* Bezier: sampled at
 * different rates they agree only at the shared endpoints and bow apart in
 * between, leaving a hairline of bare ground along the inside of every corner.
 */
export const CORNER_SEGMENTS = 12;

// SWING: the ceiling for kerb arcs alone, 6 rather than CORNER_SEGMENTS: low-poly kerb corners, about
// 1.3 m a segment at the game's 5 m radius, which halves every junction's corner triangles. Lanes
// (`cornerCurve`) keep CORNER_SEGMENTS, so the traffic layer's geometry and checksums are unchanged.
export const KERB_SEGMENTS = 6;

/**
 * Kerb curve from `p1` (leaving along `-d1`) to `p2` (arriving along `d2`),
 * bending around `apex`.
 *
 * A cubic Bezier rather than a circular arc, deliberately. A circle tangent to
 * two lines must touch them at equal distances from the apex — but each arm was
 * trimmed to the largest demand of *its own* two corners, so their setbacks
 * generally differ. A circle would leave a notch at whichever corner was not
 * the binding constraint. Handles aimed at the apex give exact tangency at
 * whatever distance each edge happens to sit, and for the symmetric case the
 * result is within a fraction of a percent of a true arc.
 */
export function cornerCurve(
  p1: Vec2,
  d1: Vec2,
  p2: Vec2,
  d2: Vec2,
  apex: Vec2,
  segments = CORNER_SEGMENTS,
): Vec2[] {
  // Handles are clamped against the chord as well as the apex distance. On a
  // shallow corner the apex sits far away, and a handle scaled purely from it
  // would overshoot the far gate by tens of metres and fold the kerb back on
  // itself.
  const chord = dist2(p1, p2);
  const limit = chord * 0.6;
  const h1 = Math.min(dist2(p1, apex) * BEZIER_ARC_K, limit);
  const h2 = Math.min(dist2(p2, apex) * BEZIER_ARC_K, limit);
  const c1 = add2(p1, scale2(d1, -h1));
  const c2 = add2(p2, scale2(d2, -h2));

  const pts: Vec2[] = [];
  for (let i = 1; i < segments; i++) {
    pts.push(cubicBezier2(p1, c1, c2, p2, i / segments));
  }
  return pts;
}

/**
 * How far back from the apex a corner's arc actually begins.
 *
 * The radius a junction is given is a request, not a promise. Both tangent points have to lie
 * between the apex and their own gate, so where a gate sits nearer the apex than the tangent length
 * asks — an acute fork, two junctions crowding each other, or an arm too short for `computeTrims`
 * to pull back as far as the corner wanted — the arc is fitted to the room there is instead. At the
 * limit the reach is nothing and the corner is a mitre.
 *
 * Read on its own as well as inside `kerbCorner`, because a corner that did not get its radius is
 * shaped differently enough that a caller may want to know. See `emitCornerSidewalks`, which
 * declines to loft a footway along a corner this has cut down.
 */
export function cornerReach(p1: Vec2, p2: Vec2, apex: Vec2, tangentLength: number): number {
  return Math.min(tangentLength, dist2(p1, apex), dist2(p2, apex));
}

/**
 * The kerb from `p1` to `p2` as a real corner: straight along each road's edge, then an arc of the
 * junction's own radius between the tangent points.
 *
 * ## Why not the Bezier
 *
 * `cornerCurve` bends the whole way from gate to gate, and its note gives the reason: a circle
 * tangent to two lines touches them at equal distances from the apex, while each arm is trimmed to
 * the largest demand of *its own* two corners, so their setbacks generally differ — and a circle
 * placed at the shorter setback would leave a notch on the longer arm.
 *
 * **The notch is only there if you refuse to draw the straight bit.** A real kerb runs straight
 * along the carriageway edge until the corner starts, turns through the arc, and runs straight
 * again; the asymmetry lands in the two straight runs, which are different lengths, and nothing is
 * notched. Drawing them is what this adds.
 *
 * ## What it was costing
 *
 * A Bezier from gate to gate does not honour the radius it was given. Measured on a right-angle
 * tee with `cornerRadius` 6: the curve passed 3.49 m from the apex where a tangent arc of that
 * radius passes 2.49 m — a metre flatter than asked, bulging that much further into the block. The
 * setting was nearly inert, too: sweeping it 6 → 3 → 1 m moved the kerb's closest approach only
 * 3.49 → 2.21 → 0.85 m, because the curve is governed by where the gates are and not by the radius.
 *
 * That metre is why a footway with a straight back has nowhere to go at a corner. With the arc it
 * is the radius that decides, which is what somebody setting a radius is entitled to.
 *
 * ## Where the arc has to give way
 *
 * The tangent points must lie between the apex and each gate. Where a gate is nearer the apex than
 * the tangent length — an acute fork, two junctions crowding each other — the radius is reduced
 * until they fit rather than letting the arc run off the end of the road. At the limit the corner
 * becomes the apex itself, which is a mitre, and that is the honest answer for a corner with no
 * room in it.
 */
export function kerbCorner(
  p1: Vec2,
  d1: Vec2,
  p2: Vec2,
  d2: Vec2,
  apex: Vec2,
  tangentLength: number,
  segments?: number,
): Vec2[] {
  const toP1 = sub2(p1, apex);
  const toP2 = sub2(p2, apex);
  const outA = dist2(p1, apex);
  const outB = dist2(p2, apex);
  if (outA < 1e-6 || outB < 1e-6) {
    return cornerCurve(p1, d1, p2, d2, apex, segments ?? CORNER_SEGMENTS);
  }

  // Fitted between the apex and the nearer gate, so neither straight run ever runs backwards.
  const reach = cornerReach(p1, p2, apex, tangentLength);
  if (reach < 1e-6) return [apex];

  const eA = norm2(toP1);
  const eB = norm2(toP2);
  const tA = add2(apex, scale2(eA, reach));
  const tB = add2(apex, scale2(eB, reach));

  // The centre is where the two edge normals at the tangent points cross. Taken that way rather
  // than off the bisector and the half-angle, because it needs no angle and no sign: two lines,
  // one intersection.
  const nA = { x: -eA.z, z: eA.x };
  const nB = { x: -eB.z, z: eB.x };
  const det = nA.x * nB.z - nA.z * nB.x;
  if (Math.abs(det) < 1e-9) {
    return cornerCurve(p1, d1, p2, d2, apex, segments ?? CORNER_SEGMENTS);
  }
  const k = ((tB.x - tA.x) * nB.z - (tB.z - tA.z) * nB.x) / det;
  const centre = add2(tA, scale2(nA, k));
  const radius = dist2(centre, tA);

  const from = Math.atan2(tA.z - centre.z, tA.x - centre.x);
  const to = Math.atan2(tB.z - centre.z, tB.x - centre.x);
  // The short way round, which is the side the apex is on: the apex sits outside the circle, so the
  // arc facing it subtends the corner's turn and the other one goes the long way about the block.
  let sweep = to - from;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  while (sweep < -Math.PI) sweep += 2 * Math.PI;

  // Sampled by how long the arc is, not by a fixed count — see `cornerSegments`.
  const steps = segments ?? cornerSegments(radius * Math.abs(sweep));

  const pts: Vec2[] = [];
  if (dist2(tA, p1) > 1e-6) pts.push(tA);
  for (let i = 1; i < steps; i++) {
    const at = from + sweep * (i / steps);
    pts.push({ x: centre.x + Math.cos(at) * radius, z: centre.z + Math.sin(at) * radius });
  }
  if (dist2(tB, p2) > 1e-6) pts.push(tB);
  return pts;
}

/**
 * How many segments an arc of this length wants.
 *
 * <b>A fixed count is a fixed angle, and a fixed angle is not a fixed anything on the ground.</b>
 * Twelve segments spread over a quarter circle put the stations 1.83 m apart at a 14 m radius and
 * 0.13 m apart at a 1 m one — and the corner's paving is swept between those stations and its own
 * outer edge, so at the tight end every quad came out a tenth of a metre long and metres wide.
 * Measured on a corner carrying a 4 m assembly on a 1 m radius: 45 of its 112 walkable triangles
 * were slivers, median quality 0.024 where an ordinary junction's is 0.3.
 *
 * So the count comes off the arc's length. `CORNER_SEGMENTS` stays as the ceiling, which is what
 * every junction of an ordinary size already used, so nothing about those moves.
 *
 * <b>Both the apron and the kerb have to agree</b>, and they do so by construction rather than by
 * both remembering to: this is derived from the arc, and the arc is derived from the two gates and
 * the setback, which are the same inputs at both call sites. See `CORNER_SEGMENTS`.
 */
export function cornerSegments(arcLength: number): number {
  // Half a metre, which is about a paving slab and comfortably finer than anything a camera on the
  // pavement resolves. Three at the floor: two would make the arc a single chord and lose the
  // corner altogether.
  return clamp(Math.ceil(arcLength / 0.5), 3, KERB_SEGMENTS); // SWING: was CORNER_SEGMENTS
}

function cubicBezier2(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    z: a * p0.z + b * p1.z + c * p2.z + d * p3.z,
  };
}
