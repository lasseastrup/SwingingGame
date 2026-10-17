import { Vector3 } from 'three';
import type { RoadSpline, FlatPolyline } from '../model/RoadSpline';
import {
  clamp,
  cross2,
  dist2,
  segmentIntersect,
  type Vec2,
} from '../core/xz';

/** Where a spline touches another (or itself). */
export interface Contact {
  splineA: string;
  splineB: string;
  uA: number;
  uB: number;
  point: Vec2;
  yA: number;
  yB: number;
  /** Whether each side is a spline end or a through-point. */
  endA: EndKind;
  endB: EndKind;
}

export type EndKind = 'interior' | 'start' | 'end';

export interface IntersectOptions {
  /** Endpoints within this distance of another curve count as touching it. */
  endpointTolerance: number;
  /** Contacts closer than this to each other are the same contact. */
  dedupeRadius: number;
}

export const DEFAULT_INTERSECT_OPTIONS: IntersectOptions = {
  endpointTolerance: 1.5,
  dedupeRadius: 1.5,
};

/**
 * Every place the network touches itself.
 *
 * Three passes, because the three cases need different tests:
 *  1. **Crossings** — polyline segment pairs that properly intersect, refined
 *     against the real curves.
 *  2. **Endpoint-on-curve** — a spline that *stops* on another one. A crossing
 *     test cannot find these: the curves do not cross, they abut, and floating
 *     point decides whether the last segment pokes through.
 *  3. **Endpoint-on-endpoint** — two splines that meet tip to tip.
 *
 * Overpass filtering is deliberately *not* done here. This function reports
 * geometry; `classify.ts` decides what it means.
 */
export function findContacts(
  splines: RoadSpline[],
  options: IntersectOptions = DEFAULT_INTERSECT_OPTIONS,
): Contact[] {
  const usable = splines.filter((s) => s.isValid);
  const contacts: Contact[] = [];

  const polys = new Map<string, FlatPolyline>();
  for (const s of usable) polys.set(s.id, s.flatPolyline());

  findCrossings(usable, polys, contacts);
  findEndpointContacts(usable, polys, contacts, options);

  return dedupe(contacts.map(canonical), options.dedupeRadius);
}

/**
 * Put a contact's two sides into a fixed order (lowest spline id first).
 *
 * The two detection passes discover the same tee from opposite directions — the
 * crossing pass happens to name the through road first, the endpoint pass names
 * the road that terminates. Merging those field-by-field without re-orienting
 * them copies one spline's `end` marker onto the other spline's slot, and the
 * through road is then recorded as terminating at the junction. It contributes
 * a single arm instead of two, and the tee silently degrades into a two-arm
 * link that generates no junction at all.
 */
function canonical(c: Contact): Contact {
  if (c.splineA <= c.splineB) return c;
  return {
    splineA: c.splineB,
    splineB: c.splineA,
    uA: c.uB,
    uB: c.uA,
    point: c.point,
    yA: c.yB,
    yB: c.yA,
    endA: c.endB,
    endB: c.endA,
  };
}

// ---------------------------------------------------------------------------
// Pass 1 — crossings
// ---------------------------------------------------------------------------

/**
 * Uniform grid over every polyline segment in the network.
 *
 * Brute-force pair testing is O(segments²), and a modest network is already
 * tens of thousands of segments — enough to blow the frame budget during a
 * drag. Bucketing by cell makes it effectively linear, since road segments are
 * short relative to the cell.
 */
const CELL_SIZE = 12;

interface SegRef {
  splineIndex: number;
  segIndex: number;
  /** Whether this segment reaches into more than one cell. See `tested`. */
  straddles: boolean;
}

function findCrossings(
  splines: RoadSpline[],
  polys: Map<string, FlatPolyline>,
  out: Contact[],
): void {
  const grid = new Map<number, SegRef[]>();
  const keyOf = (cx: number, cz: number) => cx * 73856093 ^ cz * 19349663;

  for (let si = 0; si < splines.length; si++) {
    const poly = polys.get(splines[si].id)!;
    for (let i = 0; i < poly.points.length - 1; i++) {
      const a = poly.points[i];
      const b = poly.points[i + 1];
      const x0 = Math.floor(Math.min(a.x, b.x) / CELL_SIZE);
      const x1 = Math.floor(Math.max(a.x, b.x) / CELL_SIZE);
      const z0 = Math.floor(Math.min(a.z, b.z) / CELL_SIZE);
      const z1 = Math.floor(Math.max(a.z, b.z) / CELL_SIZE);
      const straddles = x1 > x0 || z1 > z0;
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const k = keyOf(cx, cz);
          let list = grid.get(k);
          if (!list) {
            list = [];
            grid.set(k, list);
          }
          list.push({ splineIndex: si, segIndex: i, straddles });
        }
      }
    }
  }

  // A segment pair can share more than one cell; remember which pairs we have
  // already tested so a long segment straddling several cells is not retested.
  //
  // Asked only about the pairs that can repeat. A pair can only be seen twice if *both* its
  // segments reach into more than one cell, since a segment confined to one cell is filed once and
  // so meets anything at most once. Every other pair is tested exactly once by construction, and
  // remembering it was the single most expensive thing in building the graph: a sixteen-by-sixteen
  // grid of roads tests 280,000 pairs, and spelling each one as a string cost 11 MB and 12 ms of
  // the 26 the graph took. Nothing about which pairs are tested, or in what order, changes — which
  // matters, because `dedupe` merges each contact into the first match it finds.
  const tested = new Set<string>();

  for (const list of grid.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const p = list[i];
        const q = list[j];

        if (p.splineIndex === q.splineIndex) {
          // Self-intersection: adjacent segments always "touch" at their shared
          // vertex, which is not a junction. Skip immediate neighbours.
          if (Math.abs(p.segIndex - q.segIndex) <= 1) continue;
        }

        if (p.straddles && q.straddles) {
          const pairKey = `${p.splineIndex}:${p.segIndex}|${q.splineIndex}:${q.segIndex}`;
          if (tested.has(pairKey)) continue;
          tested.add(pairKey);
        }

        const sa = splines[p.splineIndex];
        const sb = splines[q.splineIndex];
        const pa = polys.get(sa.id)!;
        const pb = polys.get(sb.id)!;

        const hit = segmentIntersect(
          pa.points[p.segIndex],
          pa.points[p.segIndex + 1],
          pb.points[q.segIndex],
          pb.points[q.segIndex + 1],
        );
        if (!hit) continue;

        const uA0 = pa.us[p.segIndex];
        const uA1 = pa.us[p.segIndex + 1];
        const uB0 = pb.us[q.segIndex];
        const uB1 = pb.us[q.segIndex + 1];

        const seed = {
          uA: uA0 + (uA1 - uA0) * hit.s,
          uB: uB0 + (uB1 - uB0) * hit.t,
        };
        const refined = refine(sa, sb, seed.uA, seed.uB);
        if (!refined) continue;

        out.push(makeContact(sa, sb, refined.uA, refined.uB, refined.point));
      }
    }
  }
}

/**
 * Newton refinement of a crossing.
 *
 * The polyline seed is only as good as the flattening tolerance — a couple of
 * centimetres off on a tight curve. That error would move the junction centre
 * and, with it, every arm trim, so the seed is polished against the actual
 * curves before anything downstream sees it.
 *
 * Solves `PA(uA) - PB(uB) = 0` in the plane. Since `u` is normalised arc
 * length, `dP/du` is simply the unit tangent scaled by the spline's length,
 * which makes the 2x2 Jacobian nearly free.
 */
function refine(
  a: RoadSpline,
  b: RoadSpline,
  uA0: number,
  uB0: number,
): { uA: number; uB: number; point: Vec2 } | null {
  let uA = clamp(uA0, 0, 1);
  let uB = clamp(uB0, 0, 1);
  const lenA = a.length;
  const lenB = b.length;

  for (let iter = 0; iter < 8; iter++) {
    const pa = a.pointAt(uA, _p1);
    const pb = b.pointAt(uB, _p2);
    const fx = pa.x - pb.x;
    const fz = pa.z - pb.z;
    if (Math.abs(fx) < 1e-7 && Math.abs(fz) < 1e-7) break;

    const ta = a.tangentAt(uA, _t1);
    const tb = b.tangentAt(uB, _t2);

    // J = [ ta.x*lenA, -tb.x*lenB ; ta.z*lenA, -tb.z*lenB ]
    const j00 = ta.x * lenA;
    const j01 = -tb.x * lenB;
    const j10 = ta.z * lenA;
    const j11 = -tb.z * lenB;
    const det = j00 * j11 - j01 * j10;

    // Near-parallel curves: the crossing is ill-conditioned and Newton will
    // shoot off. Keep the polyline seed, which is at least bounded.
    if (Math.abs(det) < 1e-6 * lenA * lenB) break;

    const dA = (-j11 * fx + j01 * fz) / det;
    const dB = (j10 * fx - j00 * fz) / det;

    uA = clamp(uA + dA, 0, 1);
    uB = clamp(uB + dB, 0, 1);
  }

  const pa = a.pointAt(uA, _p1);
  const pb = b.pointAt(uB, _p2);
  if (Math.hypot(pa.x - pb.x, pa.z - pb.z) > 0.5) return null; // diverged

  return { uA, uB, point: { x: (pa.x + pb.x) * 0.5, z: (pa.z + pb.z) * 0.5 } };
}

// ---------------------------------------------------------------------------
// Pass 2 — endpoints
// ---------------------------------------------------------------------------

function findEndpointContacts(
  splines: RoadSpline[],
  polys: Map<string, FlatPolyline>,
  out: Contact[],
  options: IntersectOptions,
): void {
  const tol = options.endpointTolerance;

  for (const a of splines) {
    const pa = polys.get(a.id)!;
    for (const which of [0, 1] as const) {
      const idx = which === 0 ? 0 : pa.points.length - 1;
      const tip = pa.points[idx];

      for (const b of splines) {
        if (b.id === a.id) continue;

        const pb = polys.get(b.id)!;
        if (
          tip.x < pb.minX - tol ||
          tip.x > pb.maxX + tol ||
          tip.z < pb.minZ - tol ||
          tip.z > pb.maxZ + tol
        ) {
          continue;
        }

        const near = b.closestU(tip);
        if (near.distance > tol) continue;

        // An endpoint landing on another spline's endpoint is a merge, not a
        // tee. Both are still one contact; the graph reads `endA`/`endB` to
        // work out how many arms it produces.
        out.push(makeContact(a, b, which === 0 ? 0 : 1, near.u, tip));
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

/** How close to 0 or 1 counts as being at the tip of a spline. */
const END_U_TOLERANCE = 1e-3;

function endKind(u: number): EndKind {
  if (u <= END_U_TOLERANCE) return 'start';
  if (u >= 1 - END_U_TOLERANCE) return 'end';
  return 'interior';
}

function makeContact(
  a: RoadSpline,
  b: RoadSpline,
  uA: number,
  uB: number,
  point: Vec2,
): Contact {
  return {
    splineA: a.id,
    splineB: b.id,
    uA,
    uB,
    point,
    yA: a.pointAt(uA, _p1).y,
    yB: b.pointAt(uB, _p2).y,
    endA: endKind(uA),
    endB: endKind(uB),
  };
}

/**
 * Collapse duplicate reports of the same contact.
 *
 * Two curves that graze each other produce a burst of near-identical hits, and
 * an endpoint sitting on another spline is reported by both the endpoint pass
 * and (usually) the crossing pass too. Deduping on position alone would wrongly
 * fuse two genuinely distinct junctions that happen to be close, so the same
 * spline pair must also agree on position.
 *
 * Inputs must already be in canonical order — see `canonical`.
 */
function dedupe(contacts: Contact[], radius: number): Contact[] {
  const out: Contact[] = [];

  for (const c of contacts) {
    const key = pairKey(c);
    let merged = false;
    for (const seen of out) {
      if (pairKey(seen) !== key) continue;
      if (dist2(seen.point, c.point) > radius) continue;

      // Prefer whichever report recognised a terminating end: it tells the
      // graph to build one arm rather than two. Take its `u` as well, which is
      // exactly 0 or 1 rather than a projection onto the curve.
      if (seen.endA === 'interior' && c.endA !== 'interior') {
        seen.endA = c.endA;
        seen.uA = c.uA;
      }
      if (seen.endB === 'interior' && c.endB !== 'interior') {
        seen.endB = c.endB;
        seen.uB = c.uB;
      }
      merged = true;
      break;
    }
    if (!merged) out.push(c);
  }

  return out;
}

const pairKey = (c: Contact): string =>
  c.splineA < c.splineB ? `${c.splineA}|${c.splineB}` : `${c.splineB}|${c.splineA}`;

/**
 * Crossing angle in radians, used to reject grazing contacts that would
 * otherwise generate a degenerate junction.
 */
export function crossingAngle(a: RoadSpline, b: RoadSpline, uA: number, uB: number): number {
  const ta = a.tangentAt(uA, _t1);
  const tb = b.tangentAt(uB, _t2);
  const s = Math.abs(cross2({ x: ta.x, z: ta.z }, { x: tb.x, z: tb.z }));
  const c = Math.abs(ta.x * tb.x + ta.z * tb.z);
  return Math.atan2(s, c);
}

const _p1 = new Vector3();
const _p2 = new Vector3();
const _t1 = new Vector3();
const _t2 = new Vector3();
