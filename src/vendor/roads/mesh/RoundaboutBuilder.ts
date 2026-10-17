import { circulatingLanes } from '../graph/NetworkGraph';
import type { Arm, Junction, RoundaboutSizing } from '../graph/NetworkGraph';
import {
  add2,
  angleOf,
  anglePositive,
  dist2,
  dot2,
  len2,
  norm2,
  polygonArea,
  right2,
  scale2,
  sub2,
  wrapAngle,
  type Vec2,
} from '../core/xz';
import { cornerCurve, gateApex } from '../graph/corners';
import { bucket, type GeoBuckets } from './GeoBuilder';

/**
 * Roundabout geometry.
 *
 * A roundabout is built as an **ordinary junction with a hole in it**. The
 * paved outline is the same walk around the arms that every other node uses —
 * each arm's gate, joined by a kerb curve — the only difference being that the
 * curve between two arms hugs the circulating ring instead of cutting the
 * corner, and that the central island is subtracted from the middle.
 *
 * Framing it that way is what keeps the seams closed. The kerb, footway and
 * verge around the outside are emitted by the junction builder's existing
 * corner code, reading the *same* path this file hands to the outline, so the
 * roundabout's pavement joins each approach's pavement through exactly the
 * machinery that already gets a tee right. Building the rings independently —
 * the obvious approach — means every one of those joins is a fresh chance to
 * disagree with the road it meets, and the first attempt did disagree at all
 * eight of them.
 *
 * The corner between two arms is: a straight run down the approach's edge, a
 * circular fillet onto the ring, an arc of the ring across the block, then the
 * mirror of the fillet onto the next approach.
 *
 * The fillet is a true circle tangent to both, not the cubic Bezier used at
 * ordinary corners. A Bezier is the right tool when both ends are straight
 * lines whose setbacks differ, which is the case everywhere else — but here one
 * end is tangent to a *circle*, and aiming the handles at the two tangents'
 * intersection puts that control point almost on top of the endpoint. The
 * curve then overshoots and hooks back: measured 56° of turn in 15 cm, a cusp
 * with a local radius of 0.19 m, which the footway offset promptly folded
 * through. Two circles tangent to each other have an exact construction and no
 * such failure mode.
 *
 * **The ring is followed whether or not the fillet solves.** That is the one
 * thing this file may not get wrong, because failing at it does not look like a
 * bad fillet — it looks like a roundabout with a flat side. Every way the fillet
 * can fail used to fall through to an ordinary kerb corner across the block, and
 * an approach stopping short of the ring is one of those ways: the corner cut is
 * then laid straight across the circulating carriageway, leaving a chord where
 * an arc belongs and a crescent of bare ground behind it. The corner cut is now
 * reached only when the two mouths really have left no ring between them, and
 * everything else — a mouth wider than the ring, a gate skewed by a bend, a road
 * with no room to reach round at all — joins the ring by its bare tangent or, in
 * the last case, radially. See `ringEntry` and `solveCorner`.
 */

/** Samples per full circle of the ring. */
const RING_SEGMENTS = 96;
/** Largest turn between two samples on any arc here, in radians. */
const ARC_STEP = (4 * Math.PI) / 180;
/** Preferred entry kerb radius, before the mouth's own geometry limits it. */
const ENTRY_RADIUS = 10;
/** Ring that must survive between two entries before the fillets are shrunk. */
const MIN_RING_GAP = (5 * Math.PI) / 180;
/**
 * Below this much ring between two mouths, the block is a nose rather than a
 * stretch of roundabout, and gets an ordinary kerb corner instead. The chord
 * across 60° of a ring still passes well outside the island, so the corner
 * cannot cut into the middle.
 *
 * It is a cap on the corner cut, not the test for one: the corner cut is only
 * offered where the ring between the two mouths has actually run out. A wide
 * gap that failed to solve for some other reason follows the ring instead —
 * measured across 130° of a 15.5 m ring the cut passed 6.5 m from the centre,
 * which is inside the island, never mind the carriageway.
 */
const NARROW_NOSE = (60 * Math.PI) / 180;

/** The island's own kerb, which is not attached to any road profile. */
const ISLAND_CURB_WIDTH = 0.3;
const ISLAND_CURB_HEIGHT = 0.15;

// ---------------------------------------------------------------------------
// Paths — shared by the apron outline and the kerb that wraps it
// ---------------------------------------------------------------------------

/**
 * The kerb line from one arm's right-hand gate corner, around the ring, to the
 * next arm's left-hand gate corner.
 *
 * This is the single source of truth for that boundary: the apron polygon and
 * the kerb/footway rings are both generated from these exact points, so they
 * cannot bow apart between samples the way two independent approximations of
 * the same curve do.
 */
export function ringCornerPath(
  junction: Junction,
  sizing: RoundaboutSizing,
  a: Arm,
  b: Arm,
): Vec2[] {
  const c = junction.center;
  const r = sizing.outerRadius;

  const corner = solveCorner(junction, sizing, a, b);
  if (corner.kind === 'overlap') return [a.gateRight, b.gateLeft];

  const { openGap } = corner;
  const path: Vec2[] = [a.gateRight];
  // A zero-radius join leaves its tangency point on the gate corner already
  // pushed, and a collapsed fillet leaves two samples on top of each other.
  // Either repeat is a coincident vertex in the apron contour, which earcut
  // reads as a self-touching polygon and refuses whole.
  const step = (p: Vec2) => {
    const last = path[path.length - 1];
    if (Math.abs(last.x - p.x) > 1e-6 || Math.abs(last.z - p.z) > 1e-6) path.push(p);
  };

  if (corner.kind === 'ring') {
    const { entry, exit, sweep } = corner;

    // Straight down the approach's edge, round onto the ring.
    step(entry.onEdge);
    for (const p of arcBetween(entry.centre, entry.radius, entry.onEdge, entry.onRing)) step(p);
    step(entry.onRing);

    // The ring itself, across the block between the two mouths.
    const steps = Math.max(2, Math.ceil(sweep / ARC_STEP));
    for (let i = 1; i < steps; i++) step(onCircle(c, r, entry.angle + (sweep * i) / steps));

    // The mirror image, back out onto the next approach.
    step(exit.onRing);
    for (const p of arcBetween(exit.centre, exit.radius, exit.onRing, exit.onEdge)) step(p);
    step(exit.onEdge);
  } else if (corner.kind === 'nose' && openGap < NARROW_NOSE) {
    // Two mouths almost touching leave no ring between them. The block there is
    // a narrow nose, and its boundary is an ordinary kerb corner joining the two
    // gates — the same curve every other junction uses. Running the ring through
    // instead puts a hard radial corner at each mouth, and the footway offset
    // collapses at it and opens a hole; a five-way with two arms 45° apart is
    // the case that found this.
    //
    // Only reached when the ring really has run out between the two mouths. It
    // used to be reached whenever the fillet failed to solve for any reason,
    // and an approach stopping short of the ring is one of those reasons — so a
    // roundabout with one short arm had this curve laid across its circulating
    // carriageway, which is a roundabout with a flat side and a stripe of bare
    // ground inside it.
    const apex = gateApex(a, b, midpoint(a.gateRight, b.gateLeft));
    for (const p of cornerCurve(a.gateRight, a.gateHeading, b.gateLeft, b.gateHeading, apex)) {
      step(p);
    }
  } else {
    // Either a gate stopped inside the ring — a road with no room to reach
    // round it — or the nose between two mouths is too wide to cut across. The
    // boundary follows the ring regardless, so the whole circulating
    // carriageway is paved and the island keeps a kerb all the way round; the
    // radial run out to each gate is the price of a mouth that is not where the
    // ring is.
    const from = angleOf(sub2(a.gateRight, c));
    const steps = Math.max(2, Math.ceil(openGap / ARC_STEP));
    for (let i = 0; i <= steps; i++) step(onCircle(c, r, from + (openGap * i) / steps));
  }

  step(b.gateLeft);
  return path;
}

/**
 * How the boundary between two consecutive arms resolves.
 *
 * Extracted so the kerb and the painted edge line are decided once and read the
 * same answer. Working it out twice is how the two would come to disagree about
 * where the ring starts, and a paint stripe that misses its kerb by half a metre
 * is exactly as wrong as a gap in the paving — just harder to notice.
 */
export type Corner =
  /** Two arms so nearly aligned that their mouths overlap; no ring between them. */
  | { kind: 'overlap' }
  /** A stretch of ring survives, entered and left through these fillets. */
  | { kind: 'ring'; entry: Fillet; exit: Fillet; openGap: number; sweep: number }
  /** The mouths leave too little ring between them to run an arc across. */
  | { kind: 'nose'; openGap: number }
  /** A gate stops inside the ring, so it has no tangent onto it. */
  | { kind: 'inside'; openGap: number };

/**
 * Exported so the differential corpus can record the decision itself, not only the
 * path it produces. Three of the four outcomes are unreachable through the graph —
 * it always trims an arm to `outerRadius + ROUNDABOUT_APPROACH`, so no gate is ever
 * inside the ring, and on every network measured every fillet solves — so a corpus
 * built only from real networks leaves the fallbacks untested and a port free to get
 * them wrong. Driving this from a synthesised node is what covers them.
 */
export function solveCorner(
  junction: Junction,
  sizing: RoundaboutSizing,
  a: Arm,
  b: Arm,
): Corner {
  const c = junction.center;
  const r = sizing.outerRadius;

  // Every angle here is measured *signed* against the middle of the block
  // between the two arms, rather than as a positive sweep from one gate corner
  // to the other. A positive sweep cannot tell "the mouths leave 130° of ring
  // between them" from "the mouths have crossed over by 5°" — both read as most
  // of a turn — and following the second wraps the boundary the long way round
  // the ring and knots the polygon. Against a direction that certainly lies
  // inside this block, the difference between the two is the sign.
  const mid = a.angle + anglePositive(a.angle, b.angle) / 2;
  const fromMid = (angle: number) => wrapAngle(angle - mid);
  const bearing = (p: Vec2) => fromMid(angleOf(sub2(p, c)));

  // Widest the ring arc could be: the mouths' own corners, before any fillet.
  const openGap = bearing(b.gateLeft) - bearing(a.gateRight);

  // Two arms pointing almost the same way open mouths that overlap, and the
  // gate corners cross over each other. There is no ring left between them to
  // follow, so the boundary is the straight line those two corners already make.
  if (openGap <= 1e-6) return { kind: 'overlap' };

  // Fillets eat into the ring from both ends. Shrink them until what is left is
  // still an arc — on a tight node the preferred radius simply will not fit.
  for (const scale of [1, 0.7, 0.5, 0.35, 0.25, 0.15, 0.08, 0.04]) {
    const radius = ENTRY_RADIUS * scale;
    const entry = ringEntry(c, r, a.gateRight, a.gateHeading, right2(a.gateHeading), radius, 1);
    const exit = ringEntry(
      c,
      r,
      b.gateLeft,
      b.gateHeading,
      scale2(right2(b.gateHeading), -1),
      radius,
      -1,
    );
    // A gate inside the ring has no tangent onto it, and no smaller fillet is
    // going to find one.
    if (!entry || !exit) return { kind: 'inside', openGap };

    const sweep = fromMid(exit.angle) - fromMid(entry.angle);
    if (sweep >= MIN_RING_GAP && sweep <= openGap) {
      return { kind: 'ring', entry, exit, openGap, sweep };
    }
  }

  return { kind: 'nose', openGap };
}

interface Fillet {
  /** Tangency point on the approach's edge line. */
  onEdge: Vec2;
  /** Tangency point on the ring. */
  onRing: Vec2;
  /** Angle of `onRing` about the roundabout's centre. */
  angle: number;
  centre: Vec2;
  /** Zero where the join is the bare tangent from the gate corner. */
  radius: number;
}

/**
 * Where the kerb leaves an approach's edge and meets the ring.
 *
 * The join wanted is a circle of `radius` tangent to the edge and to the outside
 * of the ring. `blockNormal` points from the road out through that edge, so the
 * fillet's centre sits `radius` beyond the edge on the block's side and
 * `R + radius` from the roundabout's centre. Those two conditions fix it: with
 * `s` the perpendicular distance from the ring's centre to the edge line, the
 * along-line offset follows from Pythagoras as `t² = (R² - s²) + 2·radius·(R - s)`.
 *
 * The radius is reduced to whatever the mouth can actually hold — `t` grows with
 * it, and the tangency point has to stay short of the gate.
 *
 * Where the edge line will not take a fillet at all, the join falls back to the
 * straight tangent from the gate corner itself, which is the same construction
 * at zero radius. That covers every way the fillet can fail but one: the edge
 * line missing the ring because the road is wider than it, the corner sitting
 * behind the ring's centre, and a gate skewed by a bend so its edge passes the
 * far side of the middle. A tangent exists from any point outside the ring, so
 * what is left is a gate *inside* it — a road with no room to reach round the
 * roundabout — and that is not a corner this can solve.
 *
 * Giving up on all of them was how a roundabout came to have a flat side. The
 * caller reads a failure here as "no ring between these two mouths" and cuts an
 * ordinary kerb corner across the block, which for an approach stopping short of
 * the ring is a straight line laid across the circulating carriageway.
 *
 * `turn` is +1 for the mouth the ring is entered from, at increasing angle about
 * the centre, and -1 for the one it is left by. It picks between the two
 * tangents the corner has.
 */
function ringEntry(
  centre: Vec2,
  ringRadius: number,
  corner: Vec2,
  heading: Vec2,
  blockNormal: Vec2,
  radius: number,
  turn: 1 | -1,
): Fillet | null {
  const offset = sub2(corner, centre);
  const away = len2(offset);
  if (away <= ringRadius + 1e-3) return null;

  const s = dot2(offset, blockNormal);
  // Leave the last quarter-metre of mouth so the kerb has somewhere to start.
  const room = dot2(offset, heading) - 0.25;
  const straight = ringRadius * ringRadius - s * s;

  if (s >= 0 && s < ringRadius - 1e-3 && room > 0 && room * room > straight) {
    const fitted = Math.min(radius, (room * room - straight) / (2 * (ringRadius - s)));
    const t = Math.sqrt(straight + 2 * fitted * (ringRadius - s));

    const foot = add2(centre, scale2(blockNormal, s));
    const onEdge = add2(foot, scale2(heading, t));
    const filletCentre = add2(onEdge, scale2(blockNormal, fitted));
    const outward = norm2(sub2(filletCentre, centre));

    return {
      onEdge,
      onRing: add2(centre, scale2(outward, ringRadius)),
      angle: angleOf(outward),
      centre: filletCentre,
      radius: fitted,
    };
  }

  // The bare tangent: it touches the ring `acos(R / d)` round from the corner's
  // own bearing, on whichever side the block is.
  const angle = angleOf(offset) + turn * Math.acos(ringRadius / away);
  return {
    onEdge: corner,
    onRing: onCircle(centre, ringRadius, angle),
    angle,
    centre: corner,
    radius: 0,
  };
}

const midpoint = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });

/** Interior samples of the short arc from `from` to `to` about `centre`. */
function arcBetween(centre: Vec2, radius: number, from: Vec2, to: Vec2): Vec2[] {
  // A join that came out as the bare tangent has no arc between its ends, and
  // sampling one about a zero-radius circle would put the whole run on its
  // centre.
  if (radius < 1e-6) return [];
  const a0 = angleOf(sub2(from, centre));
  const sweep = wrapAngle(angleOf(sub2(to, centre)) - a0);
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / ARC_STEP));
  const out: Vec2[] = [];
  for (let i = 1; i < steps; i++) out.push(onCircle(centre, radius, a0 + (sweep * i) / steps));
  return out;
}

/**
 * The closed boundary of the paved area: every arm's gate, joined by the ring
 * corners between them.
 */
export function roundaboutOutline(junction: Junction, sizing: RoundaboutSizing): Vec2[] {
  const arms = junction.arms;
  const n = arms.length;
  const out: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const a = arms[i];
    const b = arms[(i + 1) % n];
    out.push(a.gateLeft, a.gateRight);
    // Trim the shared endpoints: this arm's gate corner was just pushed, and
    // the next arm's is pushed by the next iteration.
    out.push(...ringCornerPath(junction, sizing, a, b).slice(1, -1));
  }

  return out;
}

/** The central island, as a hole to subtract from the paved area. */
export function islandHole(junction: Junction, sizing: RoundaboutSizing): Vec2[] {
  const ring: Vec2[] = [];
  for (let i = 0; i < RING_SEGMENTS; i++) {
    ring.push(onCircle(junction.center, sizing.islandRadius, (i / RING_SEGMENTS) * Math.PI * 2));
  }
  return ring;
}

// ---------------------------------------------------------------------------
// The island
// ---------------------------------------------------------------------------

/**
 * The raised centre: grass, ringed by a kerb whose face drops to the road.
 *
 * The kerb's outer edge sits exactly on `islandRadius`, which is the radius the
 * apron's hole was cut at, so the two meet without a seam.
 */
export function emitIsland(
  junction: Junction,
  sizing: RoundaboutSizing,
  buckets: GeoBuckets,
): void {
  const { islandRadius } = sizing;
  const y = junction.y;
  const top = y + ISLAND_CURB_HEIGHT;
  const grassRadius = Math.max(0.5, islandRadius - ISLAND_CURB_WIDTH);

  const grass = bucket(buckets, 'grass');
  const concrete = bucket(buckets, 'concrete');

  // Grass disc as a fan from the centre.
  const centre = grass.vertex(
    junction.center.x,
    top,
    junction.center.z,
    junction.center.x,
    junction.center.z,
    1,
    0,
    0,
    -1,
  );
  const rim: number[] = [];
  for (let i = 0; i < RING_SEGMENTS; i++) {
    const p = onCircle(junction.center, grassRadius, (i / RING_SEGMENTS) * Math.PI * 2);
    rim.push(grass.vertex(p.x, top, p.z, p.x, p.z, 1, 0, 0, -1));
  }
  for (let i = 0; i < RING_SEGMENTS; i++) {
    // Decreasing angle around the centre gives an upward normal.
    grass.triangle(centre, rim[(i + 1) % RING_SEGMENTS], rim[i]);
  }

  // Kerb top, then its face dropping to the carriageway.
  annulus(concrete, junction.center, grassRadius, top, islandRadius, top);
  annulus(concrete, junction.center, islandRadius, top, islandRadius, y);
}

// ---------------------------------------------------------------------------
// Markings
// ---------------------------------------------------------------------------

/** Everything painted on a roundabout. */
export function emitRingMarkings(
  junction: Junction,
  sizing: RoundaboutSizing,
  buckets: GeoBuckets,
): void {
  const gb = bucket(buckets, 'paintWhite');
  const y = junction.y + PAINT_LIFT;

  emitLaneLines(gb, junction, sizing, y);
  emitEdgeLine(gb, junction, sizing, y);
  emitGiveWayLines(gb, junction, y);
}

/** Painted line width, matching the roads'. */
const LINE_WIDTH = 0.12;
const PAINT_LIFT = 0.012;
/** Lane-line dashes on the ring. Shorter than a road's, as the lane is short. */
const DASH_LENGTH = 1.6;
const DASH_GAP = 1.6;
/** Clear of the kerb by about the width of the line itself. */
const EDGE_LINE_INSET = 0.25;

/**
 * Concentric dashed lines dividing the circulating carriageway into lanes.
 *
 * How many lanes there are is the number stored on the node, read through
 * `circulatingLanes` — the same call the lane graph makes, because a ring whose
 * stripes say two lanes while its lanes say one is a roundabout with traffic
 * driving along the dashed line. It was derived from the ring's width once. A
 * single-lane ring correctly gets none of these.
 */
function emitLaneLines(
  gb: ReturnType<typeof bucket>,
  junction: Junction,
  sizing: RoundaboutSizing,
  y: number,
): void {
  const width = sizing.outerRadius - sizing.islandRadius;
  const lanes = circulatingLanes(sizing);

  for (let i = 1; i < lanes; i++) {
    const radius = sizing.islandRadius + (width * i) / lanes;
    // A full circle, uninterrupted: a lane boundary runs right through each
    // mouth, since traffic already on the ring keeps its lane past an entry.
    const period = DASH_LENGTH + DASH_GAP;
    const count = Math.max(6, Math.round((Math.PI * 2 * radius) / period));
    const step = (Math.PI * 2) / count;
    const dash = step * (DASH_LENGTH / period);

    for (let k = 0; k < count; k++) {
      paintArc(gb, junction.center, radius, LINE_WIDTH / 2, k * step, dash, y);
    }
  }
}

/**
 * A solid line along the outer edge of the circulating carriageway.
 *
 * Interrupted at every mouth, which is what separates the ring from the aprons
 * traffic enters across — a continuous circle here would read as a wall. The
 * arcs come from the same corner solution the kerb is built from, so the paint
 * cannot end up somewhere the kerb is not.
 */
function emitEdgeLine(
  gb: ReturnType<typeof bucket>,
  junction: Junction,
  sizing: RoundaboutSizing,
  y: number,
): void {
  const radius = sizing.outerRadius - EDGE_LINE_INSET;
  const arms = junction.arms;

  for (let i = 0; i < arms.length; i++) {
    const corner = solveCorner(junction, sizing, arms[i], arms[(i + 1) % arms.length]);
    if (corner.kind !== 'ring') continue;
    paintArc(gb, junction.center, radius, LINE_WIDTH / 2, corner.entry.angle, corner.sweep, y);
  }
}

/** How deep the give-way dashes are, measured back along the approach. */
const GIVE_WAY_DEPTH = 0.6;
/** Give-way dash and gap across the mouth, in metres. */
const GIVE_WAY_DASH = 0.6;
const GIVE_WAY_GAP = 0.6;

/**
 * The give-way line across each entry.
 *
 * Broken rather than solid: a roundabout entry yields, it does not stop, and an
 * unbroken bar across the mouth reads as a stop line. Laid out across the gate
 * so it spans exactly the carriageway the approach arrives with.
 */
function emitGiveWayLines(gb: ReturnType<typeof bucket>, junction: Junction, y: number): void {
  for (const arm of junction.arms) {
    const back = scale2(arm.gateHeading, GIVE_WAY_DEPTH);
    const span = dist2(arm.gateLeft, arm.gateRight);
    if (span < 1e-3) continue;

    const period = GIVE_WAY_DASH + GIVE_WAY_GAP;
    const count = Math.max(2, Math.floor(span / period));
    // Centre the pattern in the mouth rather than letting it run off one side.
    const used = count * period - GIVE_WAY_GAP;
    const start = (span - used) / 2;

    for (let i = 0; i < count; i++) {
      const t0 = (start + i * period) / span;
      const t1 = (start + i * period + GIVE_WAY_DASH) / span;
      const a = lerp2(arm.gateLeft, arm.gateRight, t0);
      const b = lerp2(arm.gateLeft, arm.gateRight, t1);
      // Painted on the junction's side of the gate, so it reads as the entry
      // line onto the ring rather than as marking on the open road.
      emitFacingUp(
        gb,
        [a, b, { x: b.x - back.x, z: b.z - back.z }, { x: a.x - back.x, z: a.z - back.z }],
        y,
      );
    }
  }
}

/** A painted band following an arc, `halfWidth` either side of `radius`. */
function paintArc(
  gb: ReturnType<typeof bucket>,
  centre: Vec2,
  radius: number,
  halfWidth: number,
  from: number,
  sweep: number,
  y: number,
): void {
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / ARC_STEP));

  let prevInner = -1;
  let prevOuter = -1;
  for (let i = 0; i <= steps; i++) {
    const angle = from + (sweep * i) / steps;
    const pi = onCircle(centre, radius - halfWidth, angle);
    const po = onCircle(centre, radius + halfWidth, angle);
    const a = gb.vertex(pi.x, y, pi.z, pi.x, pi.z, 1, 0, 0, -1);
    const b = gb.vertex(po.x, y, po.z, po.x, po.z, 1, 0, 0, -1);
    if (i > 0) gb.quad(prevInner, a, b, prevOuter);
    prevInner = a;
    prevOuter = b;
  }
}

const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
});

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

const onCircle = (centre: Vec2, radius: number, angle: number): Vec2 => ({
  x: centre.x + Math.cos(angle) * radius,
  z: centre.z + Math.sin(angle) * radius,
});

/**
 * Emit a flat convex polygon as a fan, wound so it faces up.
 *
 * The winding is chosen from the signed area rather than assumed. For a
 * horizontal triangle `(b-a) x (c-a)` points up only when the vertices run
 * *clockwise* in `(x, z)`, which is the opposite of the usual intuition and is
 * how the first version of every painted band in this file ended up invisible.
 */
function emitFacingUp(gb: ReturnType<typeof bucket>, ring: Vec2[], y: number): void {
  const order = polygonArea(ring) > 0 ? [...ring].reverse() : ring;
  const idx = order.map((p) => gb.vertex(p.x, y, p.z, p.x, p.z, 1, 0, 0, -1));
  for (let i = 2; i < idx.length; i++) gb.triangle(idx[0], idx[i - 1], idx[i]);
}

/** A closed band between two radii, each at its own height. */
function annulus(
  gb: ReturnType<typeof bucket>,
  centre: Vec2,
  innerR: number,
  innerY: number,
  outerR: number,
  outerY: number,
): void {
  let prevInner = -1;
  let prevOuter = -1;

  for (let i = 0; i <= RING_SEGMENTS; i++) {
    const angle = (i / RING_SEGMENTS) * Math.PI * 2;
    const pi = onCircle(centre, innerR, angle);
    const po = onCircle(centre, outerR, angle);

    const a = gb.vertex(pi.x, innerY, pi.z, pi.x, pi.z, 1, 0, 0, -1);
    const b = gb.vertex(po.x, outerY, po.z, po.x, po.z, 1, 0, 0, -1);
    // Inner-then-outer at increasing angle. Reverse this and the band turns
    // inside out and vanishes behind backface culling.
    if (i > 0) gb.quad(prevInner, a, b, prevOuter);
    prevInner = a;
    prevOuter = b;
  }
}
