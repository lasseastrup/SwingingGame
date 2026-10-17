import { ShapeUtils, Vector2, Vector3 } from 'three';
import { acrossSpans } from '../model/spans';
import type { RoadNetwork } from '../model/RoadNetwork';
import type { Arm, Junction } from '../graph/NetworkGraph';
import {
  add2,
  clamp,
  cross2,
  dist2,
  dot2,
  lerp,
  lineIntersect,
  norm2,
  polygonArea,
  right2,
  scale2,
  sub2,
  type Vec2,
} from '../core/xz';
import { GRADE_DROP, WALK_SLOPE } from '../model/Profile';
import { crossingOn } from '../graph/crossings';
import {
  armGate,
  computeCorners,
  cornerReach,
  gateApex,
  isThroughPair,
  kerbCorner,
  type Corner,
} from '../graph/corners';
import { bucket, type GeoBuckets } from './GeoBuilder';
import { approachHalf, buildCrosswalk } from './Markings';
import {
  emitIsland,
  emitRingMarkings,
  islandHole,
  ringCornerPath,
  roundaboutOutline,
} from './RoundaboutBuilder';

/**
 * Junction geometry: the paved area where arms meet, its rounded corners, the
 * kerb returns and sidewalk that wrap those corners, and the crossings.
 *
 * A tee, a wye, a crossroads and a roundabout all run through this one
 * function. They differ only in how many arms arrive, how they are spread, and
 * — for the roundabout — whether the boundary between two arms cuts the corner
 * or follows a ring with the middle punched out. Everything downstream of the
 * outline is shared, which is what keeps the pavement joining the approaches
 * identically in all four cases.
 */
export function buildJunction(
  junction: Junction,
  network: RoadNetwork,
  buckets: GeoBuckets,
  options: { markings: boolean },
): void {
  // Two arms in line is a road continuing, not a junction. Building a surface
  // there would drop a flat patch over a perfectly good stretch of road.
  if (junction.arms.length < 3) return;

  const ring = junction.roundabout;
  // A roundabout's boundary follows the ring, so the corner fillets that a
  // normal junction is built from do not apply to it.
  const corners = ring ? [] : computeCorners(junction);
  if (!ring && corners.length === 0) return;

  const outline = ring ? roundaboutOutline(junction, ring) : buildOutline(junction, corners);
  if (outline.length < 3) return;

  // <b>Built flat, then tilted.</b> A tilted junction is a plane, and every part of one — apron,
  // kerbs, footways, verge, paint — is laid exactly as on a flat junction at its height at the node
  // and then sheared onto the plane, which is affine and so keeps everything that met meeting. See
  // `GeoBuilder.shearFrom`, and `JunctionPlane` for why a junction tilts at all.
  const before = junction.slope ? new Map([...buckets].map(([key, gb]) => [key, gb.vertexCount])) : null;

  emitSurface(
    outline, junction.y, buckets, ring ? [islandHole(junction, ring)] : [], junction.center);
  const paved = bucket(buckets, 'concrete');
  const laid = paved.triangles.length / 3;
  emitCornerSidewalks(junction, corners, network, buckets);
  yieldToArms(junction, paved, laid);
  if (ring) emitIsland(junction, ring, buckets);

  if (options.markings) {
    // A roundabout gets a give-way band at each entry instead of a stop line,
    // and its crossings sit back on the approach rather than in the mouth —
    // which is both how they are built in reality and the only place they fit,
    // since the mouth narrows toward the ring.
    emitCrossings(junction, network, buckets, { stopLine: !ring });
    if (ring) emitRingMarkings(junction, ring, buckets);
  }

  if (before && junction.slope) {
    // The ground the verges fall to stays where it is, as a road's own verge does where it tips to
    // meet the plane.
    const ground = network.settings.groundY - GRADE_DROP;
    for (const [key, gb] of buckets) gb.shearFrom(before.get(key) ?? 0, junction.center, junction.slope, ground);
  }
}

// ---------------------------------------------------------------------------
// Outline
// ---------------------------------------------------------------------------

/**
 * The closed boundary of a junction's paved area: each arm's gate, joined by a
 * kerb curve around every corner.
 *
 * Exported so tests can assert the invariants that matter — that the polygon is
 * simple, encloses positive area, and that no arm's gate falls short of the
 * corner it has to reach.
 */
export function junctionOutline(junction: Junction): Vec2[] {
  return junction.roundabout
    ? roundaboutOutline(junction, junction.roundabout)
    : buildOutline(junction, computeCorners(junction));
}

/**
 * Walk the arms in heading order, emitting each arm's gate and a kerb curve
 * between consecutive gates.
 */
function buildOutline(junction: Junction, corners: Corner[]): Vec2[] {
  const arms = junction.arms;
  const n = arms.length;
  const out: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const arm = arms[i];
    const gate = armGate(arm);

    out.push(gate.left);
    out.push(gate.right);

    const nextIndex = (i + 1) % n;
    const corner = corners.find((c) => c.armA === i && c.armB === nextIndex);
    if (!corner) continue;

    const next = arms[nextIndex];
    const nextGate = armGate(next);
    const apex = gateApex(arm, next, corner.apex);
    // The same call the kerb span makes, and it has to stay the same call: the apron and the kerb
    // that wraps it are two samplings of one line, and a hairline of bare ground along the inside
    // of every corner is what they leave when they part company. See CORNER_SEGMENTS.
    for (const p of kerbCorner(
      gate.right,
      arm.gateHeading,
      nextGate.left,
      next.gateHeading,
      apex,
      corner.tangentLength,
    )) {
      out.push(p);
    }
  }

  return dedupeOutline(out);
}

/**
 * The polygon as a fan of triangles from one interior point, or null if it does not reach.
 *
 * The point is appended to the ring and indexed like any other vertex, so the caller's UV and
 * winding pass sees one flat list exactly as earcut's output gives it.
 *
 * Null when any triangle winds against the rest, which for a simple polygon means the point cannot
 * see the whole boundary — a spike on an acute fork, most likely — and a fan would cover ground
 * outside the outline.
 */
function fanFrom(ring: Vec2[], centre: Vec2): { ring: Vec2[]; triangles: number[][] } | null {
  const n = ring.length;
  if (n < 3) return null;

  const hub = n;
  const triangles: number[][] = [];
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const area = polygonArea([centre, ring[i], ring[(i + 1) % n]]);
    if (Math.abs(area) < 1e-9) continue; // the node is on this edge; the edge contributes nothing
    const which = area > 0 ? 1 : -1;
    if (sign === 0) sign = which;
    else if (which !== sign) return null;
    triangles.push([hub, i, (i + 1) % n]);
  }
  if (triangles.length < 3) return null;

  return { ring: [...ring, centre], triangles };
}

/**
 * Drop points that repeat.
 *
 * A zero-width arm or a corner whose curve collapses leaves coincident vertices
 * behind, and earcut treats those as a self-touching contour and bails on the
 * whole polygon rather than the offending point.
 */
function dedupeOutline(points: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-5 && Math.abs(last.z - p.z) < 1e-5) continue;
    out.push(p);
  }
  while (
    out.length > 1 &&
    Math.abs(out[0].x - out[out.length - 1].x) < 1e-5 &&
    Math.abs(out[0].z - out[out.length - 1].z) < 1e-5
  ) {
    out.pop();
  }
  return out;
}

// ---------------------------------------------------------------------------
// Surface
// ---------------------------------------------------------------------------

/**
 * Triangulate the junction outline.
 *
 * `ShapeUtils.triangulateShape` is three's own earcut wrapper, already in core —
 * no extra dependency for polygon triangulation.
 *
 * Winding is fixed up per triangle rather than trusted from the contour. For a
 * horizontal triangle, `(b-a) x (c-a)` points up only when the vertices run
 * *clockwise* in `(x, z)`, which is the opposite of the usual screen-space
 * intuition and easy to get backwards. Checking each triangle's signed area is
 * cheap and removes the whole class of black-underside bugs.
 */
function emitSurface(
  outline: Vec2[],
  y: number,
  buckets: GeoBuckets,
  holes: Vec2[][] = [],
  centre?: Vec2,
): void {
  // `triangulateShape` drops a ring's last point when it repeats the first, and
  // it does so to the arrays it is given. Deduping here first means the flat
  // vertex list below indexes the same points earcut saw.
  const rings = [outline, ...holes].map(dedupeOutline);

  // A fan from the node first, and earcut only if that will not do.
  //
  // <b>Earcut answers the wrong question.</b> It asks for *a* triangulation of a polygon, and any
  // valid one satisfies it — so it clips whatever ear is convex and leaves long thin ones behind.
  // Measured on an ordinary junction apron: 7 of its 30 triangles were slivers, 73.6 m² of them,
  // one with a 15.8 m edge, and the median quality was 0.038 where the footway wrapping the same
  // corner manages 0.32. On a boulevard tee it was 178 m². That is the fan of lines across every
  // junction in a wireframe, and it was reported as weird topology.
  //
  // A junction apron is star-shaped about its node — it is a blob of paving around a point, and
  // `encloses the node centre` already pins that the point is inside — so joining the node to every
  // boundary edge triangulates it with no thin ears at all. The test is exact and cheap: a simple
  // polygon is star-shaped about a point exactly when every one of those triangles winds the same
  // way, so if one of them flips the fan is wrong and earcut has it instead. A roundabout has a hole
  // in the middle and so is never star-shaped; it never gets here.
  const fan = holes.length === 0 && centre ? fanFrom(rings[0], centre) : null;

  let triangles: number[][];
  if (fan) {
    rings[0] = fan.ring;
    triangles = fan.triangles;
  } else {
    try {
      triangles = ShapeUtils.triangulateShape(
        rings[0].map((p) => new Vector2(p.x, p.z)),
        rings.slice(1).map((h) => h.map((p) => new Vector2(p.x, p.z))),
      );
    } catch {
      return; // self-intersecting outline; skip rather than emit garbage
    }
  }

  const gb = bucket(buckets, 'asphalt');
  // Earcut indexes the contour and every hole as one flat vertex list, so the
  // triangle indices have to be resolved against the same concatenation.
  const points = rings.flat();
  // The junction apron is projected from above, so UV.x is world +X and UV.y is
  // world +Z. `cross(up, +X)` is -Z, so the bitangent handedness flips to -1.
  const base = points.map((p) => gb.vertex(p.x, y, p.z, p.x, p.z, 1, 0, 0, -1));

  for (const tri of triangles) {
    const a = points[tri[0]];
    const b = points[tri[1]];
    const c = points[tri[2]];
    if (polygonArea([a, b, c]) > 0) {
      gb.triangle(base[tri[0]], base[tri[2]], base[tri[1]]);
    } else {
      gb.triangle(base[tri[0]], base[tri[1]], base[tri[2]]);
    }
  }
}

// ---------------------------------------------------------------------------
// Kerb returns and corner sidewalks
// ---------------------------------------------------------------------------

/**
 * Wrap each kerb corner in a curb face and a sidewalk.
 *
 * This is the detail that separates a road system from a set of grey ribbons:
 * without the kerb turning the corner, an intersection reads as two overlapping
 * rectangles. The sidewalk is offset *inward* — toward the block the corner
 * belongs to — which is why the corner of a real pavement is a tighter arc than
 * the kerb it follows.
 */
function emitCornerSidewalks(
  junction: Junction,
  corners: Corner[],
  network: RoadNetwork,
  buckets: GeoBuckets,
): void {
  const concrete = bucket(buckets, 'concrete');
  const grass = bucket(buckets, 'grass');
  const gradeY = network.settings.groundY - GRADE_DROP;

  for (const span of kerbSpans(junction, corners, network.settings.resolution.maxSegmentLength)) {
    let rawA = kerbSpecFor(junction.arms[span.armA], 'right', network);
    let rawB = kerbSpecFor(junction.arms[span.armB], 'left', network);
    if (!rawA.present && !rawB.present) continue;

    // Where only one of the two roads has a footway, the corner carries that
    // road's pavement at full width all the way to the other road and ends
    // there. See `borrowed` for what the three strips each do at that end, and
    // `cornerMix` for how quickly they get there.
    const path = span.path;
    if (path.length < 2) continue;

    // <b>And nothing at all where the road stops before the corner starts.</b>
    //
    // See `cornerExists`. The strip from such a gate to the apex has junction on both sides of it,
    // so every ring measured out from it lands on the apron — and the ring's own direction reverses
    // partway along, because the normals are taken from the kerb's chord in the middle and from the
    // arms' own headings at the ends, and on this stretch those two disagree. Measured on a tee
    // with a 20 m side road: five inverted footway triangles, the worst a square metre, sitting on
    // top of the apron at the kerb's own height.
    //
    // What the corner loses is its pavement, and it is right to lose it: the junction is wider than
    // the arm is long, the apron already covers the ground, and the alternative measured above is
    // concrete facing downward. The kerb line itself is untouched, so the apron's outline — which
    // is built from the same curve — still closes exactly.
    if (!span.cornerExists) continue;

    // <b>Whether this corner got the radius it asked for.</b>
    //
    // A corner too crowded to fit its arc is fitted to less — see `cornerReach` — and at the limit
    // it is a mitre. Lofting a footway's back edge along the block needs a kerb that turns; along a
    // corner cut down to almost nothing the loft folds, because the stub curls one way while the
    // block boundary runs the other. Measured on a tee with a 30 m side road, six inverted footway
    // triangles, the worst a square metre; at 20 m the apex ends up 1.90 m *beyond* its own gate and
    // the corner's straight run points back at the junction.
    //
    // Reported as an ugly sidewalk where a road drops away, the drop incidental — a level arm of the
    // same length does exactly the same thing, and the shortness is the cause: `computeTrims` floors
    // the trim rather than trimming a road away entirely, so at 30 m the arm stops at 9.90 m against
    // a corner demanding 14.50 m and the gate lands inside the corner.
    //
    // Asked of the radius rather than of the trim, which is what the first version got wrong: those
    // short arms *are* starved, but so is every arm of the r=1 tee this loft was written for, and
    // the guard turned it off there too. Nor of the corner's shape, where two guesses went before
    // that: the ends of the two curves are co-oriented even here (it is the middle that reverses),
    // and comparing each quad against the offset's is no use because the offset is reversed too.
    // The radius is the discriminator and it is exact — the r=1 tee's apex clears both its gates by
    // 2.00 m against a 1.00 m tangent length, so nothing there was cut down.

    // Measured from each end of the kerb outward along its own gate line, which is where a
    // borrowed width runs and so where it can overshoot. See `gateRoom`.
    const last = path.length - 1;
    const roomA = gateRoom(junction, path[0], right2(junction.arms[span.armA].gateHeading));
    const roomB = gateRoom(
      junction, path[last], scale2(right2(junction.arms[span.armB].gateHeading), -1));
    // The end normals are known exactly from the arm headings, so use them
    // rather than a chord estimate. A chord to the first curve sample is a few
    // degrees off perpendicular, and multiplied by a 3 m footway that tilt puts
    // the corner's outer edge a visible step away from the straight road's.
    const normals = inwardNormals(
      path,
      right2(junction.arms[span.armA].gateHeading),
      scale2(right2(junction.arms[span.armB].gateHeading), -1),
    );

    // <b>A footway meeting a road with neither a footway nor a verge is that footway carried on,
    // at its full height, to the other road's gate.</b> There is nothing beside that road for the
    // pavement to be let down onto — see `borrowed`, which is for the road that has a verge — so it
    // is laid as though both roads had this one's footway. On a corner too tight to offset it round
    // that is `oneSidedCorner`; on one with room, the ordinary corner between two equal footways.
    const bareSpec = rawA.present ? rawB : rawA;
    const paved = rawA.present ? rawA : rawB;
    if (rawA.present !== rawB.present && !bareSpec.verge && span.blockCorner && !span.throughRoad) {
      const width = paved.curbWidth + paved.walkWidth;
      if (Math.min(...curvatureCaps(path, normals)) < width) {
        if (oneSidedCorner(junction, span, path, normals, rawA.present, paved, network, concrete)) continue;
      } else {
        rawA = { ...paved };
        rawB = { ...paved };
      }
    }
    const specA = rawA.present ? rawA : borrowed(rawA, rawB, roomA);
    const specB = rawB.present ? rawB : borrowed(rawB, rawA, roomB);

    const count = path.length;
    const caps = curvatureCaps(path, normals);

    // <b>One cap for the whole span, for the rings that have to stay concentric.</b>
    //
    // A ring offset by a distance that *varies* along the span turns further than the kerb does,
    // and past 180° it has doubled back on itself however carefully each station was capped.
    // Measured on a 1 m corner with a 2 m kerb top: the footway's inner edge turned 191° over a
    // corner turning 90°, and its two ends landed on the same point — the ring was a closed loop
    // 0.42 m across, and the footway lofted outside it folded into 17 of 64 surfaces facing down.
    // The cause is the cap itself: it is generous at the tangent point, where three nearly
    // collinear samples give a circumradius belonging to the straight run rather than to the arc,
    // and tight one station later on the arc — 2.86 m against 0.85 m, 0.39 m apart. Relaxing the
    // step out over the neighbours does not help; only a single distance does, because only a true
    // concentric offset is guaranteed to turn exactly as much as the curve it offsets.
    //
    // Applied to the kerb top and the footway's inner edge, and not to the two outer ones: those
    // are lofted along the block and have to *reach* the road they continue, which a cap taken
    // from the tightest station would stop them doing — 4 m of verge went missing at a 2 m radius
    // when this was applied to all four. What it costs is a narrower kerb top at the seam, 0.85 m
    // against the road's 2.00 m on that corner, where the two surfaces are both concrete within
    // 6 mm of each other and the boundary between two strips of it moves. It costs nothing at all
    // once the corner is big enough to carry its own assembly: at a 6 m radius the tightest cap is
    // 5.10 m against 4.00 m of kerb and footway, and every ring is where the profile put it.
    const tight = Math.min(...caps);
    const mix = cornerMix(path, rawA.present, rawB.present, specA, specB);

    // The two roads' own headings, which is what the outer edge of the whole assembly is lofted
    // along. See `skirtEdge`.
    const dirA = junction.arms[span.armA].gateHeading;
    const dirB = junction.arms[span.armB].gateHeading;

    // How much of each station belongs to the road with no pavement: one at its
    // gate, nought once the run-out is over, and nought everywhere when both
    // roads have one.
    const oneSided = rawA.present !== rawB.present;

    // Widths are interpolated between the two roads rather than clamped to the
    // narrower of them. Taking a min made the footway step abruptly wherever a
    // wide road met a narrow one — a 3.0 m boulevard pavement arriving at a
    // 2.2 m side street simply lost 0.8 m at the join. Real corners taper.
    const curbTopOffset: number[] = [];
    const walkInOffset: number[] = [];
    const walkOutOffset: number[] = [];
    const vergeOutOffset: number[] = [];
    const kerbY: number[] = [];
    const topY: number[] = [];
    const walkOuterY: number[] = [];
    const gradeRow: number[] = [];
    // What each ring would be if nothing capped it: the road's own widths, blended. See `trimCorner`.
    const rawIn: number[] = [];
    const rawOut: number[] = [];
    const rawVerge: number[] = [];

    /**
     * Whether the curvature cap took anything off the footway's outer edge.
     *
     * Noted as the offsets are worked out rather than compared afterwards, because the width it is
     * measured against is blended per station and reconstructing it here would be a second opinion
     * about the same number.
     */
    let walkPinched = false;

    for (let i = 0; i < count; i++) {
      // The verge follows the same mix as the kerb and the footway, so the outer
      // edge of the whole assembly climbs once and settles. Easing it separately
      // across the arc was tried — the thought being that a skirt wants to reach
      // whatever is beside it rather than run out — and it makes the outer edge
      // worse, bulging past both roads' where the two curves cross.
      const t = mix[i];
      const bare = oneSided ? (rawA.present ? t : 1 - t) : 0;
      const curbW = lerp(specA.curbWidth, specB.curbWidth, t);
      const walkW = lerp(specA.walkWidth, specB.walkWidth, t);
      const vergeW = lerp(specA.vergeWidth, specB.vergeWidth, t);
      const curbH = lerp(specA.curbHeight, specB.curbHeight, t);

      // All four rings are capped against folding through the kerb's centre of curvature, which
      // also keeps them ascending: min() applied to an ascending set cannot reorder it. Rings that
      // meet collapse together, and the zero-area quads are culled when emitted.
      //
      // The cap still binds on the outermost even though `skirtEdge` lofts it along the block
      // boundary rather than offsetting it, because that loft has a fallback for corners with no
      // usable boundary — a roundabout's, whose two arms' back edges meet on the far side of the
      // ring — and the fallback is an offset like any other. Uncapped, a roundabout's grass came
      // out inside out, 26 m² of it.
      // The inner two against the one cap the whole span shares, the outer two against this
      // station's own — see `tight`.
      const cap = caps[i];
      const top = Math.min(CURB_BATTER, tight);
      const inner = Math.max(top, Math.min(curbW, tight));
      const walkAt = Math.max(inner, Math.min(curbW + walkW, cap));
      const skirtAt = Math.max(walkAt, Math.min(curbW + walkW + vergeW, cap));
      if (curbW + walkW > cap + 1e-9) walkPinched = true;
      rawIn.push(curbW);
      rawOut.push(curbW + walkW);
      rawVerge.push(curbW + walkW + vergeW);
      curbTopOffset.push(top);
      walkInOffset.push(inner);
      walkOutOffset.push(walkAt);
      vergeOutOffset.push(skirtAt);
      kerbY.push(junction.y);
      topY.push(junction.y + curbH);
      // The straight road's footway falls slightly toward the kerb; without the
      // same fall here the two meet with a few centimetres of step.
      const proud = junction.y + curbH + walkW * WALK_SLOPE;

      // And at the gate of a road with no pavement there is no footway on the
      // other side to line up with — there is that road's verge, running from
      // its carriageway edge down to grade. So the footway ends *on* that slope
      // rather than proud of it: a pavement still 30 mm up when it arrives meets
      // a verge 77 mm down at the same offset, and the two surfaces leave a
      // 107 mm crack along the seam. Graded out, they meet.
      // Against the width that road's verge actually has, not against the ring
      // the corner ended up with: a tight corner caps the outer ring in, and
      // dividing by the capped figure tilts the pavement steeper than the slope
      // it is landing on — 27 mm of it, on the tighter corner of a plain tee.
      // **And only where there is a slope to land on.** `vergeW` at this end is
      // what that road's verge has left over after the borrowed pavement — see
      // `borrowed` — so it is above zero exactly when the verge is wider than
      // the pavement, which is the only case where the pavement's outer edge
      // lands inside it. A road with no verge at all, or one narrower than the
      // pavement, offers nothing: there the ratio below reaches one and takes
      // the whole drop, which put the pavement 200 mm under the road it belongs
      // to with the void beneath its outer edge. That is what a deck meeting a
      // street looked like, and a deck is exactly the profile that has neither.
      const skirt = curbW + walkW + vergeW;
      const slope = specA.verge && specB.verge && vergeW > 1e-6 && skirt > 1e-6;
      const onSlope = slope
        ? lerp(junction.y, gradeY, (curbW + walkW) / skirt)
        : proud;

      // **And never further from the road than a verge falls on level ground.**
      // That slope is not always a skirt: `gradeY` is where the ground is, so an
      // elevated road's verge is an embankment, and following one down took the
      // pavement 3.14 m below a junction 8 m up — a concrete fin standing out of
      // the corner, which is what this looked like when the clamp was missing. A
      // footway does not follow a bank down. Where the bank is deeper than a
      // skirt the pavement stays where a pavement goes and the bank starts at
      // its outer edge, which leaves the crack this grading exists to close —
      // see the test, and the note there about what would actually close it.
      const outer = clamp(onSlope, junction.y - GRADE_DROP, junction.y + GRADE_DROP);
      walkOuterY.push(bare > 0 ? lerp(proud, outer, bare) : proud);
      gradeRow.push(gradeY);
    }

    // Rings of the corner, from the kerb line inward into the block.
    const kerb = path;
    const curbTop = offsetPath(path, normals, curbTopOffset);
    const walkIn = offsetPath(path, normals, walkInOffset);

    // Each road's own back edge, taken from the profile rather than from the capped ring, because
    // the boundary rings are not offsets and so need no cap: see the note on the ends in
    // `skirtEdge`.
    const walkBackA = specA.curbWidth + specA.walkWidth;
    const walkBackB = specB.curbWidth + specB.walkWidth;
    const backA = walkBackA + specA.vergeWidth;
    const backB = walkBackB + specB.vergeWidth;

    // <b>The footway's outer edge is an offset while it can be one, and the block's boundary when
    // it cannot.</b> Concentric is right when it fits: a footway's back edge really is a tighter
    // arc than the kerb it follows, and it holds the pavement to a constant width all the way
    // round. It stops being possible when the pavement is wider than the corner's radius — an
    // offset past the centre of curvature runs backwards — and there the cap used to collapse the
    // footway onto the kerb-top ring: 0.84 m of pavement carried on a 1 m corner where the road
    // arrives with 4 m, the rest a gore, and the corner's surface showing a kerb-height under the
    // road's own. That was reported four times over.
    //
    // Lofting the back edge along the block instead carries the full width along each road and
    // pinches only at the bisector, which is what a tight corner looks like in reality — and it
    // costs nothing anywhere else, because a junction whose radius already fits its pavement takes
    // the offset exactly as before.
    const walkLofted = span.blockCorner && walkPinched && span.radiusFitted;
    const walkOut = walkLofted
      ? skirtEdge(
          path, normals, walkIn, walkOutOffset, [walkBackA, walkBackB], dirA, dirB,
          Outside.Clamp)
      : offsetPath(path, normals, walkOutOffset);
    const vergeOut = span.blockCorner
      ? skirtEdge(path, normals, walkOut, vergeOutOffset, [backA, backB], dirA, dirB)
      : offsetPath(path, normals, vergeOutOffset);

    // <b>And each ring at least as far out as the one inside it, which is no longer free.</b>
    //
    // It used to be: all four were `min(width, cap)` of an ascending set of widths, and min() cannot
    // reorder an ascending set. A ring that is lofted along the block instead of offset from the
    // kerb is not bounded by that cap, so it can overtake a ring that still is — and where the cap
    // is small they are all pinned to it while the lofted one is not. Measured on a tee whose side
    // road is too short for its corner: the cap came out at 1.19 m, which is where the verge's edge
    // sat, while the footway's had been lofted out to 4.00 m. The grass strip between them then ran
    // backwards, 6 inverted triangles at a 30 m arm and 13 at a 20 m one, the worst a square metre
    // — which is what "the sidewalk looks ugly where a road drops away" turned out to be, the drop
    // being incidental and the shortness the cause.
    //
    // Restored here rather than at each ring's own line, because the invariant is about the set and
    // the next loft added would have to remember it otherwise.
    keepAscending(path, normals, [curbTop, walkIn, walkOut, vergeOut]);

    // <b>Where the pavement is wider than the corner is round, every ring as a true offset.</b> See
    // `trimCorner`. Null wherever it does not apply, which leaves the corner exactly as before.
    const withVerge = specA.verge && specB.verge;
    const trimmed =
      span.blockCorner && count >= 3 && rawA.present && rawB.present
        ? trimCorner(path, normals, curbTop, [rawIn, rawOut], dirA, dirB, count >> 1, !withVerge)
        : null;

    // The rings the paving is laid across, outermost first: the kerb, the top of it, and the
    // footway's two edges. The verge is not among them — it is grass, its own material and its own
    // texture, so a joint where it meets the footway does not have to line up and letting its edge
    // vote on the paving's pitch would be letting the width of a lawn set the size of a slab.
    const concreteRings = [kerb, curbTop, walkIn, walkOut];

    // Each ribbon starts where the last one left off, measured out from the
    // kerb, so the four of them read as one surface running round the corner.
    const kerbFace = kerbY.map((y, i) => Math.hypot(curbTopOffset[i], topY[i] - y));
    const walkU = kerbFace.map((w, i) => w + walkInOffset[i] - curbTopOffset[i]);
    // Measured to the footway's outer edge as drawn rather than to the offset it asked for: where
    // that edge was lofted along the block it is further out than `walkOutOffset` says, and the
    // grass would start its texture short of where it starts.
    const vergeU = kerbFace.map(
      (w, i) => w + dot2(sub2(walkOut[i], path[i]), normals[i]) - curbTopOffset[i],
    );

    /**
     * Half a corner, laid to one road.
     *
     * `from` is the station at that road's gate and `to` the bisector, so the second half is
     * walked backwards — which is what puts each half's station zero on its own seam, where its
     * road's coordinates are known exactly.
     */
    const half = (from: number, to: number, map: CornerMapping, mapEnd?: CornerMapping) => {
      const order: number[] = [];
      const step = to >= from ? 1 : -1;
      const flip = step < 0;
      for (let i = from; i !== to + step; i += step) order.push(i);
      if (order.length < 2) return;

      const pick = <T>(row: T[]) => order.map((i) => row[i]);

      // How far round the corner each station is, and one distance for the whole of a material —
      // every ribbon of it is handed the same row, so a joint crossing from the kerb to the footway
      // is one straight line.
      //
      // <b>The reference is the geometric mean of the longest and shortest ring.</b> One distance
      // has to stand for a band of arcs of different length, so it is right for exactly one of them
      // and short or long for the rest — and the ratio it is wrong by is the ratio of the arcs. On a
      // corner the outermost ring is the kerb and the innermost is the footway's back edge, and the
      // radius drops by the whole width of the pavement between them: at a 3 m radius with a 2.3 m
      // assembly that is 3.0 m of kerb against 0.7 m of back edge, a ratio of four. Splitting it
      // evenly is what a geometric mean does — it is the reference that minimises the worst error
      // either way — and the arithmetic mean of the footway's own two edges, which this used to be,
      // does not: it sat at 1.7 and left the back edge advancing 2.44 m of texture per metre while
      // the kerb advanced 0.57. The mean of the extremes puts both at 2.08 and 0.48, which is the
      // root of the ratio, and no single distance per station can do better than that.
      //
      // A ring under a sixteenth of the longest has collapsed — a curvature cap biting, or two
      // rings pinned together — and is not allowed to drag the reference below a quarter of the
      // longest, which is what keeps the paving from stalling in a patch where that happens. It is
      // also why this is a mean of *lengths* rather than of positions: the midpoint of two rings
      // that double back on each other barely moves, so its own step collapses even though neither
      // ring's does.
      const distances = (rings: Vec2[][]) => {
        const along = [0];
        for (let n = 1; n < order.length; n++) {
          let longest = 0;
          let shortest = Infinity;
          for (const ring of rings) {
            const s = dist2(ring[order[n]], ring[order[n - 1]]);
            if (s > longest) longest = s;
            if (s < shortest) shortest = s;
          }
          along.push(along[n - 1] + Math.sqrt(longest * Math.max(shortest, longest / 16)));
        }
        return along;
      };

      // <b>Both coordinates cross from this road's to the other's over the whole span, not at the
      // last station.</b> Only a through road has two of them — see where the halves are chosen —
      // and its two arms are the same stretch of road either side of the junction, so they agree
      // about everything except what the road did in between: gained a turn pocket, or crossed into
      // a section of a different width. Either moves the across coordinate at the kerb, because that
      // coordinate counts from the road's own left edge and the left edge has moved.
      //
      // Switching from one to the other at the far station put the whole of that difference into the
      // last quad of the bridge. Measured on a tee whose through road pockets on one side: 3.50 m of
      // texture across a 4.29 m quad, a stretch of 1.48 on the one piece of pavement at a junction
      // that is dead straight and runs alongside the road's own paving for anyone to compare it
      // with. It was there at every radius and on every profile, which is what gave it away — a
      // corner's faults all move with its radius.
      //
      // Spread instead, which is what the road does with the same difference: a pocket opens over a
      // taper and the sweep interpolates the section along it. The two ends are still exact, so both
      // gates match the road they meet to the millimetre.
      const rowsFor = (along: number[]): CornerRows => {
        const total = along[along.length - 1];
        const u: number[] = [];
        const uSign: number[] = [];
        const v: number[] = [];
        for (let n = 0; n < order.length; n++) {
          const t = mapEnd && total > 1e-9 ? along[n] / total : 0;
          u.push(mapEnd ? lerp(map.u, mapEnd.u, t) : map.u);
          // Blended as part of the coordinate rather than picked from one end, so a through span
          // between two *different* splines — a fork shallow enough to count as one road — cannot
          // hand a ribbon a coordinate from one road and the sense it runs in from the other. Two
          // arms of the same spline always agree about the sense, being the same side of the same
          // road, and there the blend of two equal signs is that sign.
          uSign.push(mapEnd ? lerp(map.uSign, mapEnd.uSign, t) : map.uSign);
          // Each end measures the along coordinate from its own gate, one counting up and the other
          // down. Where the bridge really is the road continued they agree at every station and the
          // blend is either of them; where the road changed they part company and it splits the
          // difference.
          v.push(
            mapEnd
              ? lerp(map.v + map.vSign * along[n], mapEnd.v + mapEnd.vSign * (total - along[n]), t)
              : map.v + map.vSign * along[n],
          );
        }
        return { u, uSign, v };
      };

      const paving = rowsFor(distances(concreteRings));
      // <b>The verge measures itself.</b> Sharing a reference is how a joint stays straight across
      // a ring boundary, and there is no joint to keep straight where the concrete stops: grass is
      // its own material with its own texture, and a step in the along coordinate between the two
      // is a step between two things that look nothing alike. Letting the paving's reference carry
      // the grass instead left the verge 1.88 out at a 12 m radius, where every concrete ribbon was
      // within a tenth — the verge's own rings are three metres further round the block than the
      // ones that chose the number.
      const turf = rowsFor(distances([walkOut, vergeOut]));

      const kerbRow = pick(kerb);
      const topRow = pick(curbTop);
      const inRow = pick(walkIn);
      const outRow = pick(walkOut);
      const vergeRow = pick(vergeOut);
      const kerbYRow = pick(kerbY);
      const topYRow = pick(topY);
      const walkYRow = pick(walkOuterY);
      const gradeYRow = pick(gradeRow);

      // <b>Split only where the surface turns.</b> A through road's span is a straight bridge whose
      // stations are the road's own sampling pitch — four metres and more — and splitting a quad
      // that long across its width makes strips eight times longer than they are wide. Measured:
      // the median triangle quality of a junction's paving fell from 0.34 to 0.095, which is the
      // splinters this file has a whole test about. A bridge does have a joint of its own to answer
      // for where the road flares for a turn pocket either side of it, and that is the flare's
      // taper rather than a corner's turn — the road it continues has the same joint on its own
      // surface, and neither is what was reported here.
      const straighten = !span.throughRoad;

      ribbon(concrete, kerbRow, kerbYRow, topRow, topYRow, paving, undefined, straighten, flip);

      if (trimmed) {
        // The kerb face is unchanged: the top of the kerb never folds. Everything behind it is laid
        // between the trimmed rings instead of between stations. See `fillBand`.
        const side = from === 0 ? 0 : 1;
        const at = (station: number) => (side === 0 ? station : count - 1 - station);
        const lerpRow = (row: number[], f: number) => {
          const n = Math.floor(f);
          const t = f - n;
          return n + 1 < row.length ? lerp(row[n], row[n + 1], t) : row[row.length - 1];
        };
        const ofStations = (row: number[]) => {
          const picked = pick(row);
          return (f: number) => lerpRow(picked, f);
        };

        // <b>Laid as the road it leaves, carried straight on.</b> A trimmed corner's stations no
        // longer advance evenly — every station inside the fold has collapsed onto the mitre — so an
        // along coordinate per station smeared the paving to a tenth of its size on one side of the
        // mitre and crammed it fourfold on the other. Each half instead continues its own road's
        // mapping as a plane: across from the road's kerb line, along the road's own heading. That
        // is true to the metre everywhere, it is exactly the road's own coordinates at the gate, and
        // the two halves meet at the bisector in a diagonal joint — which is how slabs are laid round
        // a square corner, and where the ribbons have always put their joint.
        const gate = path[from];
        const acrossDir = normals[from];
        const alongDir = scale2(from === 0 ? dirA : dirB, -1);
        const base = map;
        const startU = kerbFace[from] - curbTopOffset[from];
        const sign = base.uSign < 0 ? -1 : 1;
        const tangent = { x: acrossDir.x * sign, z: acrossDir.z * sign };
        const planar = (p: Vec2) => {
          const across = dot2(sub2(p, gate), acrossDir);
          const along = dot2(sub2(p, gate), alongDir);
          return { u: base.u + base.uSign * (startU + across), v: base.v + base.vSign * along, tangent };
        };
        const ringY = (k: number) => ofStations(k <= 0 ? topY : k === 1 ? walkOuterY : gradeRow);
        const inner = order.map((i) => ({ at: curbTop[i], station: i }));
        const parts = trimmed.parts[side];
        fillBand(concrete, inner, parts[0], at, planar, ringY(-1), ringY(0));
        fillBand(concrete, parts[0], parts[1], at, planar, ringY(0), ringY(1));
        if (withVerge) {
          // The grass keeps the outer edge it always had — the block's boundary, see `skirtEdge` —
          // and starts from wherever the footway now ends.
          const verge = order.map((i) => ({ at: vergeOut[i], station: i }));
          fillBand(grass, parts[1], verge, at, planar, ringY(1), ringY(2));
        }
        return;
      }

      ribbon(concrete, topRow, topYRow, inRow, topYRow, paving, pick(kerbFace), straighten, flip);
      // <b>Not split where the footway's back edge is the block boundary rather than an offset of
      // the kerb.</b> Those two edges are not parallel and do not advance together — the lofted one
      // can turn a corner of its own between two stations, or double back where a cap has collapsed
      // the ring it was measured from — so a strip interpolated between them folds. Measured: a 1 m
      // radius carrying a 4 m assembly went from no splintered paving at all to 0.57 m² of it, on
      // exactly the corners where the pavement is wider than the radius. Those keep the
      // tessellation they had; their joints are the least of what is wrong with them, and the fix
      // is the shape, not the mapping.
      ribbon(
        concrete, inRow, topYRow, outRow, walkYRow, paving, pick(walkU),
        straighten && !walkLofted, flip);

      // The skirt, and only if both roads meeting at this corner asked for one. Either of them
      // refusing it is the interesting case: a corner is one surface running between two arms, so
      // half a skirt would be a wedge tapering into nothing rather than an edge anybody wanted.
      // `&&` rather than a blend for the same reason a width is blended and a flag is not — there
      // is no half of this decision.
      if (specA.verge && specB.verge) {
        // No turn: grass is a texture with no pattern to keep straight, and the strips a joint
        // would need are triangles nobody can tell apart from the ones they replace.
        ribbon(grass, outRow, walkYRow, vergeRow, gradeYRow, turf, pick(vergeU), false, flip);
      }
    };

    const mapA = mappingFor(junction.arms[span.armA], 'right', network);
    const mapB = mappingFor(junction.arms[span.armB], 'left', network);

    if (span.throughRoad || count < 3) {
      // A road passing straight through: no corner between the two gates, and a footway that has to
      // run unbroken past the junction. There is nothing to split — so each end takes its own road's
      // coordinates and the bridge spans between them. For the ordinary case, where the two arms are
      // the same spline, that *is* the road's own mapping continued: the two gate distances differ
      // by exactly the length of the bridge, and the two kerb coordinates by however much the road
      // flared for its turn pocket, which is the same interpolation the road makes along the taper
      // itself.
      half(0, count - 1, mapA, mapB);
    } else {
      // The bisector, shared by both halves so there is no gap between them. One row of vertices is
      // therefore emitted twice, which is the price of the joint and is exactly where a paver would
      // put one.
      const mid = count >> 1;
      half(0, mid, mapA);
      half(count - 1, mid, mapB);
    }
  }
}

/**
 * A corner whose pavement is wider than the corner is round, laid as true offsets of its kerb.
 *
 * ## Why the rings are not capped here
 *
 * An offset of an arc of radius `r` by more than `r` passes the centre of curvature and runs
 * backwards, so the corner's rings are capped where they would — see `curvatureCaps` — and that cap
 * is a width. With the city map's 1 m corners and 4 m of kerb top and footway it is most of the
 * pavement: the kerb top came out 0.85 m wide where the road arriving has 2 m, which is a step
 * across the footway at each gate, and the back edge was pulled in toward the bisector, a notch of
 * missing pavement 0.45 m deep where the two roads' back edges should have met.
 *
 * A constant width round a corner that tight has an answer and it is not concentric: it is the two
 * straight back edges running on until they meet. Which is exactly what an offset trimmed where it
 * crosses itself is, and the road sweep already trims its own offsets that way round a bend too
 * tight for its section — see `trimSelfCrossings`. So each ring is the full offset, the loop it
 * makes past the centre cut out at the point where it crosses itself, and the bands between the
 * rings are laid as polygons rather than as quads between stations, because a trimmed ring no
 * longer has one point per station to loft between.
 *
 * ## Past a gate
 *
 * The two back edges can meet past one of the gates: a 1 m corner trims a 4 m assembly so little
 * that the block's corner is behind where one road stops. The ring is extended along each road's
 * own line beyond its gate so that crossing is found, and kept. Past the gate, what a ring encloses
 * on the block side of the road's back edge is ground nobody else paves; what it encloses inside
 * that edge is the road's own footway, which the road is already paving, and `yieldToArms` gives
 * it back. An inner ring doing this used to be refused, which left a corner tighter than its
 * pavement is wide to the ribbons, and those fold over themselves. Only with a verge behind is it
 * still refused: the grass is laid out to the verge's old edge and nothing gives that back.
 *
 * ## When it is not used
 *
 * Null when no ring folds, so a corner that has always been concentric is untouched, and null when
 * any check fails — a ring that steps backwards without crossing itself, rings that cross each other
 * or the kerb, a bisector that misses one — which leaves the corner as it always was rather than
 * guessing.
 */
interface TrimmedCorner {
  /** Per half — from arm A's gate and from arm B's — each ring from its gate to the bisector. */
  parts: [RingPoint[][], RingPoint[][]];
}

/**
 * A point of a trimmed ring and the station it stands for, fractional.
 *
 * Carried through the trim rather than looked up afterwards from the nearest point on the kerb,
 * because on a corner this tight the nearest kerb is often the other road's: the back of a 4 m
 * pavement at one gate is 3.5 m from the far kerb and 4 m from its own.
 */
interface RingPoint {
  at: Vec2;
  station: number;
  /** Where a ring that folded was cut: the mitre its two straight legs meet at. */
  mitre?: boolean;
}

function trimCorner(
  path: Vec2[],
  normals: Vec2[],
  curbTop: Vec2[],
  distances: number[][],
  dirA: Vec2,
  dirB: Vec2,
  mid: number,
  /** Whether the rings are the outside of everything, with no verge behind them. */
  outside: boolean,
): TrimmedCorner | null {
  const rings: RingPoint[][] = [];
  let folded = false;
  for (let k = 0; k < distances.length; k++) {
    const ring = trimmedRing(path, normals, distances[k], dirA, dirB, outside);
    if (!ring) return null;
    folded ||= ring.folded;
    rings.push(ring.points);
  }
  if (!folded) return null;

  // Nested: the kerb, the top of it, and each ring outside the one before, none crossing another.
  const all = [path, curbTop, ...rings.map((r) => r.map((p) => p.at))];
  for (let k = 0; k + 1 < all.length; k++) {
    for (let m = k + 1; m < all.length; m++) {
      if (polylinesCross(all[k], all[m])) return null;
    }
  }

  // Each ring split at its mitre where it folded, which is where its two roads' straight legs meet
  // and so on the line between them; and where it did not fold, where it passes the bisector's
  // station, which every ring does exactly once: the stations run in order along a trimmed ring.
  //
  // Not at the bisector's station regardless. A folded ring's stations bunch at its mitre and are
  // shared out by an average, so that station can lie metres down one leg — and where the mitre is
  // past a gate, which at a sharp corner it always is, the line from one ring's cut to the next
  // ran across the other half's pavement and the two halves paved a strip of it twice.
  const partsA: RingPoint[][] = [];
  const partsB: RingPoint[][] = [];
  for (const ring of rings) {
    const mitres = ring.flatMap((p, k) => (p.mitre ? [k] : []));
    if (mitres.length === 1) {
      const m = mitres[0];
      partsA.push(ring.slice(0, m + 1));
      partsB.push(ring.slice(m).reverse());
      continue;
    }
    let cut = -1;
    for (let j = 0; j + 1 < ring.length; j++) {
      if (ring[j].station <= mid && ring[j + 1].station >= mid) {
        cut = j;
        break;
      }
    }
    if (cut < 0) return null;
    const a = ring[cut];
    const b = ring[cut + 1];
    const span = b.station - a.station;
    const t = span > 1e-9 ? (mid - a.station) / span : 0;
    const at = { at: add2(a.at, scale2(sub2(b.at, a.at), t)), station: mid };
    partsA.push([...ring.slice(0, cut + 1), at]);
    partsB.push([...ring.slice(cut + 1).reverse(), at]);
  }
  return { parts: [partsA, partsB] };
}

/**
 * One ring of a corner as a true offset: the kerb pushed out by `distance` at every station, the
 * loop it makes past the centre of curvature removed at the point where it crosses itself.
 *
 * Extended along each road's own line past its gate before trimming, so that a crossing beyond a
 * gate is found; see `trimCorner` for which rings may keep one.
 */
function trimmedRing(
  path: Vec2[],
  normals: Vec2[],
  distance: number[],
  dirA: Vec2,
  dirB: Vec2,
  /** Whether the ring may run past a gate — see `trimCorner`. */
  mayPass: boolean,
): { points: RingPoint[]; folded: boolean } | null {
  const n = path.length;
  const offset = path.map((p, i) => add2(p, scale2(normals[i], distance[i])));
  const reach = Math.max(...distance) * 4 + 10;
  // `station` is fractional and runs in order; `kind` tells a station's own point from an extension
  // past a gate and from a crossing.
  type P = RingPoint & { kind: 'station' | 'extension' | 'crossing' };
  let pts: P[] = [
    { at: add2(offset[0], scale2(dirA, reach)), station: 0, kind: 'extension' },
    ...offset.map((at, i): P => ({ at, station: i, kind: 'station' })),
    { at: add2(offset[n - 1], scale2(dirB, reach)), station: n - 1, kind: 'extension' },
  ];

  let folded = false;
  for (let a = 0; a + 3 < pts.length; a++) {
    for (let b = pts.length - 2; b > a + 1; b--) {
      const hit = properCrossing(pts[a].at, pts[a + 1].at, pts[b].at, pts[b + 1].at);
      if (!hit) continue;
      // Opposite the middle of the stretch it cuts out: halfway between where it leaves the first
      // segment and where it joins the second.
      const sa = lerp(pts[a].station, pts[a + 1].station, hit.t);
      const sb = lerp(pts[b].station, pts[b + 1].station, hit.u);
      pts = [...pts.slice(0, a + 1), { at: hit.at, station: (sa + sb) / 2, kind: 'crossing' }, ...pts.slice(b + 1)];
      folded = true;
      break;
    }
  }

  // A ring that runs backwards without crossing itself has nowhere to be cut, and is not an offset.
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i];
    if (p.kind !== 'station' || q.kind !== 'station') continue;
    const step = sub2(q.at, p.at);
    if (dot2(step, sub2(path[q.station], path[p.station])) < -1e-9) return null;
  }

  pts = pts.slice(1, -1);
  const pastA = pts.length === 0 || pts[0].kind !== 'station' || pts[0].station !== 0;
  const pastB = pts.length === 0 || pts[pts.length - 1].kind !== 'station' || pts[pts.length - 1].station !== n - 1;
  if ((pastA || pastB) && !mayPass) return null;
  const points: RingPoint[] = pts.map((p) => ({ at: p.at, station: p.station, mitre: p.kind === 'crossing' }));
  if (pastA) points.unshift({ at: offset[0], station: 0 });
  if (pastB) points.push({ at: offset[n - 1], station: n - 1 });

  // A ring may run past a gate onto that road's own pavement, which at a sharp corner every ring
  // that reaches past the gates does. That ground is the road's, and `yieldToArms` takes it back
  // from whatever this corner lays there; refusing the ring instead, as this once did, left the
  // corner to the ribbons, which fold over themselves round a corner this tight.
  return { points, folded };
}

/**
 * A corner where one road has a footway and the other has neither a footway nor a verge, and the
 * corner is too tight to offset that footway round.
 *
 * ## What it is
 *
 * The paved road's footway carried round the corner and on to the other road's gate, as though that
 * road had the same footway: its full width along each kerb, the two back edges running straight
 * on until they meet, and its full height throughout. It ends square at the bare road's gate — or,
 * where the paved road's own back edge runs further before it meets the bare road's kerb, which at
 * a right angle it does by however much deeper that footway is than the corner, at that back edge.
 * So a crossing over the bare road lands on pavement, and the paved road's footway is never cut
 * short of its own back edge.
 *
 * ## Why not the general corner
 *
 * The general corner borrows a footway for the bare road and drops its kerb to nothing at that
 * road's gate, so the pavement ends flush on whatever that road has instead — which is right where
 * there is a verge to grade onto, and is what it still does there. With nothing beside the road it
 * went wrong four ways at once, all of them measured on a city-style tee by `footwayAudit`. The
 * borrowed footway ran along the bare road's gate line, and that gate is nearer than the paved
 * road's back edge, so the corner stopped 0.48 m short of the pavement it continues. And the dropped
 * kerb is a height per station, and on a corner tighter than its pavement the footway's back edge
 * collapses to a point that two stations share at different heights — so the two halves of the
 * corner met in a step of up to 157 mm, with the slabs either side stretched to streaks and slopes
 * of up to 99%.
 *
 * ## How
 *
 * As one polygon in the paved road's own frame, so there is nothing per station to disagree: the
 * ground behind the top of the kerb and within a footway's width of either road's kerb line, cut to
 * the paved road's gate and to where the footway ends along the bare road. The ground past the bare
 * road's gate is no other piece's, because that road paves its carriageway and nothing beside it.
 * Split once along the edge of the kerb strip, each part is a plane — the strip flat, the footway at
 * its cross-fall — with every height and texture coordinate the paved road's own at that distance
 * from its kerb, so the gate meets the road to the millimetre and the paving's joints run on from it.
 *
 * The kerb face runs the length of the footway's road edge, from one end of it to the other.
 *
 * ## When it declines
 *
 * False where a block's corner is not convex, where the bare road climbs or falls more than half a
 * kerb before the footway ends, or where the outline comes out anything but simple. The general
 * corner lays those as it always has.
 */
function oneSidedCorner(
  junction: Junction,
  span: KerbSpan,
  path: Vec2[],
  normals: Vec2[],
  pavedFirst: boolean,
  paved: KerbSpec,
  network: RoadNetwork,
  gb: ReturnType<typeof bucket>,
): boolean {
  const n = path.length;
  if (n < 2) return false;
  const width = paved.curbWidth + paved.walkWidth;
  if (width <= CURB_BATTER + 1e-6) return false;
  const armP = junction.arms[pavedFirst ? span.armA : span.armB];
  const armQ = junction.arms[pavedFirst ? span.armB : span.armA];

  // From the paved road's gate to the bare road's, whichever way the path runs.
  const at = (i: number) => (pavedFirst ? i : n - 1 - i);
  const kerb = path.map((_, i) => path[at(i)]);
  const normal = normals.map((_, i) => normals[at(i)]);
  const top = kerb.map((p, i) => add2(p, scale2(normal[i], CURB_BATTER)));
  const hP = armP.gateHeading;
  const hQ = armQ.gateHeading;
  const nP = normal[0];
  const nQ = normal[n - 1];
  // Each road heading off along the block's side of the other: a corner of a convex block.
  if (dot2(nP, hQ) < CONVEX_BLOCK || dot2(nQ, hP) < CONVEX_BLOCK) return false;

  const gate = kerb[0];
  /** How far a point is out from the paved road's kerb line, into the block. */
  const across = (p: Vec2) => dot2(sub2(p, gate), nP);
  /** How far a point is into the junction from the paved road's gate. */
  const inward = (p: Vec2) => -dot2(sub2(p, gate), hP);

  // Where the footway ends along the bare road: at its gate, or where the paved road's back edge,
  // run on, meets that road's kerb — whichever is further.
  const run = dot2(hQ, nP);
  const past = run > 1e-9 ? Math.max(0, (width - across(top[n - 1])) / run) : 0;
  const end = kerb[n - 1];
  const short = (p: Vec2) => past - dot2(sub2(p, end), hQ);

  // The ground behind the kerb and within a footway's width of either road's kerb line: the two
  // kerb-top lines out a long way, the kerb between them, and back along the two back edges, which
  // meet at the mitre. Then cut to the paved road's gate and to where the footway ends.
  const apex = lineIntersect(top[0], hP, top[n - 1], hQ);
  const mitre = lineIntersect(add2(kerb[0], scale2(nP, width)), hP, add2(end, scale2(nQ, width)), hQ);
  if (!apex || !mitre) return false;
  const far = 4 * (width + dist2(apex, top[0]) + dist2(apex, top[n - 1]) + dist2(apex, mitre)) + 10;
  const kerbSide = [add2(top[0], scale2(hP, far)), ...top, add2(top[n - 1], scale2(hQ, far))];
  let outline = [
    ...kerbSide,
    add2(add2(end, scale2(nQ, width)), scale2(hQ, far)),
    mitre,
    add2(add2(kerb[0], scale2(nP, width)), scale2(hP, far)),
  ];
  if (!simpleOutline(outline)) return false;
  outline = keepWhere(outline, inward);
  // The bare road's gate ends what the corner borrowed for it, not the paved road's own footway:
  // kept is what is short of the one or within the other's back edge.
  const back = (p: Vec2) => width - across(p);
  outline = keepEither(
    outline, back, short,
    lineIntersect(add2(kerb[0], scale2(nP, width)), hP, add2(end, scale2(hQ, past)), nQ));
  outline = withoutRepeats(outline);
  if (outline.length < 3 || !simpleOutline(outline)) return false;

  // The bare road past its gate, which the kerb stands beside: declined if it climbs or falls by
  // more than half a kerb before the footway ends, since the pavement does not follow it. Asked of
  // the spline's own rise over that stretch rather than of its height: the road is at the junction's
  // level at its gate whatever its spline says, and is graded away from there no faster than this.
  const spline = network.splines.get(armQ.splineId);
  if (past > 0 && spline) {
    const from = spline.uToDistance(armQ.trimU);
    const to = clamp(from + armQ.dir * past, 0, spline.length);
    const rise =
      spline.pointAt(spline.distanceToU(to), new Vector3()).y -
      spline.pointAt(spline.distanceToU(from), new Vector3()).y;
    if (Math.abs(rise) > paved.curbHeight / 2) return false;
  }

  const surface = (p: Vec2) =>
    junction.y + paved.curbHeight + clamp(across(p) - paved.curbWidth, 0, paved.walkWidth) * WALK_SLOPE;
  const map = mappingFor(armP, pavedFirst ? 'right' : 'left', network);
  const kerbFace = Math.hypot(CURB_BATTER, paved.curbHeight);
  const sign = map.uSign < 0 ? -1 : 1;
  const tangent = scale2(nP, sign);
  const vertex = (p: Vec2) =>
    gb.vertex(
      p.x, surface(p), p.z,
      map.u + map.uSign * (kerbFace - CURB_BATTER + across(p)),
      map.v + map.vSign * inward(p),
      tangent.x, 0, tangent.z, 1);

  // Split where the surface creases, so each part is a plane: the edge of the kerb strip, and the
  // footway's back edge, past which what was borrowed for the bare road stays at its outer height.
  const kerbStrip = keepWhere(outline, (p) => paved.curbWidth - across(p));
  const footway = keepWhere(keepWhere(outline, (p) => across(p) - paved.curbWidth), back);
  const borrowedPart = keepWhere(outline, (p) => -back(p));
  for (const part of [kerbStrip, footway, borrowedPart]) {
    // Without the spikes a cut along a line the outline already runs on leaves: where the back
    // edges meet on that line, the part beyond it runs out along it and straight back, and a spike
    // triangulated is two triangles over each other. Measured on a curving city street: 0.04 m².
    const poly = withoutSpikes(withoutRepeats(part).map((at) => ({ at }))).map((p) => p.at);
    if (poly.length < 3 || Math.abs(polygonArea(poly)) < 1e-9) continue;
    const ids = poly.map(vertex);
    const tris = ShapeUtils.triangulateShape(poly.map((p) => new Vector2(p.x, p.z)), []);
    for (const [a, b, c] of tris) {
      const pa = poly[a];
      const pb = poly[b];
      const pc = poly[c];
      // Wound to face up, as every triangle here is.
      if ((pb.x - pa.x) * (pc.z - pa.z) - (pb.z - pa.z) * (pc.x - pa.x) > 0) gb.triangle(ids[a], ids[c], ids[b]);
      else gb.triangle(ids[a], ids[b], ids[c]);
    }
  }

  // The kerb face, from the gate to where the footway ends, measured along itself.
  const faceKerb = past > 1e-6 ? [...kerb, add2(end, scale2(hQ, past))] : kerb;
  const faceTop = past > 1e-6 ? [...top, add2(top[n - 1], scale2(hQ, past))] : top;
  const along = [0];
  for (let i = 1; i < faceKerb.length; i++) along.push(along[i - 1] + dist2(faceKerb[i], faceKerb[i - 1]));
  // Back into the path's own order, which is what the ribbon winds by.
  const inOrder = <T>(row: T[]) => (pavedFirst ? row : [...row].reverse());
  ribbon(
    gb,
    inOrder(faceKerb),
    inOrder(faceKerb.map(() => junction.y)),
    inOrder(faceTop),
    inOrder(faceTop.map(surface)),
    {
      u: faceKerb.map(() => map.u),
      uSign: faceKerb.map(() => map.uSign),
      v: inOrder(along.map((d) => map.v + map.vSign * d)),
    },
  );

  // <b>And the slab's own edge, where the road it continues has one.</b> A profile with an
  // underside hangs its pavement on a slab with a face down each back edge — see `emitUnderside` —
  // and a corner without one ends that face at the gate, which reads as a notch in the pavement's
  // edge from anywhere the edge can be seen. So every edge of the outline that is neither the kerb
  // nor the gate gets the same face, as deep as the road's.
  const depth = acrossSpans(
    network,
    armP.splineId,
    armP.trimU,
    (id) => {
      const profile = network.profile(id);
      return profile.underside ? Math.max(0, profile.undersideDepth) : 0;
    },
    (a, b, t) => lerp(a, b, t),
  );
  if (depth >= 1e-3) {
    const onKerb = (p: Vec2) => {
      for (let i = 0; i + 1 < kerbSide.length; i++) {
        const a = kerbSide[i];
        const ab = sub2(kerbSide[i + 1], a);
        const len = dot2(ab, ab);
        const t = len > 1e-12 ? clamp(dot2(sub2(p, a), ab) / len, 0, 1) : 0;
        if (dist2(p, add2(a, scale2(ab, t))) < 1e-6) return true;
      }
      return false;
    };
    // Whether a point is inside the outline, by the crossings of a ray along +x.
    const inside = (p: Vec2) => {
      let odd = false;
      for (let k = 0, j = outline.length - 1; k < outline.length; j = k++) {
        const a = outline[k];
        const b = outline[j];
        if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + ((p.z - a.z) * (b.x - a.x)) / (b.z - a.z)) odd = !odd;
      }
      return odd;
    };
    let run = 0;
    for (let k = 0; k < outline.length; k++) {
      const a = outline[k];
      const b = outline[(k + 1) % outline.length];
      const mid = scale2(add2(a, b), 0.5);
      const length = dist2(a, b);
      if (length < 1e-6 || Math.abs(inward(mid)) < 1e-6 || onKerb(mid)) continue;
      // Facing out of the outline, whichever way round it was wound.
      const side = right2(norm2(sub2(b, a)));
      const outward = inside(add2(mid, scale2(side, 1e-3))) ? scale2(side, -1) : side;
      const ya = surface(a);
      const yb = surface(b);
      const u0 = map.u + map.uSign * (kerbFace - CURB_BATTER + across(a));
      // Mapped along the edge and down the face, so the tangent is the edge's own direction.
      const tx = (b.x - a.x) / length;
      const tz = (b.z - a.z) / length;
      const t = gb.vertex(a.x, ya, a.z, run, u0, tx, 0, tz, 1);
      const tb = gb.vertex(b.x, yb, b.z, run + length, u0, tx, 0, tz, 1);
      const lb = gb.vertex(b.x, yb - depth, b.z, run + length, u0 + depth, tx, 0, tz, 1);
      const la = gb.vertex(a.x, ya - depth, a.z, run, u0 + depth, tx, 0, tz, 1);
      // Wound so its normal points the way it faces.
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const nx = -ez * -depth;
      const nz = ex * -depth;
      if (nx * outward.x + nz * outward.z > 0) gb.quad(t, tb, lb, la);
      else gb.quad(t, la, lb, tb);
      run += length;
    }
  }
  return true;
}

/** How far each road of a one-sided corner has to head along the other's block side, as a cosine. */
const CONVEX_BLOCK = 0.05;

/** The part of a polygon where `side` is at least zero, each cut point placed along its edge. */
function keepWhere(poly: Vec2[], side: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = [];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k];
    const b = poly[(k + 1) % poly.length];
    const sa = side(a);
    const sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) out.push(add2(a, scale2(sub2(b, a), sa / (sa - sb))));
  }
  return out;
}

/**
 * The part of a polygon where either of two sides is at least zero: what is left when the wedge
 * where both are negative is cut out of it. `corner` is that wedge's tip, where the two boundaries
 * meet, and goes into the outline wherever it leaves along one of them and comes back along the
 * other. A polygon that is entirely in the wedge is nothing.
 */
function keepEither(
  poly: Vec2[],
  one: (p: Vec2) => number,
  other: (p: Vec2) => number,
  corner: Vec2 | null,
): Vec2[] {
  const side = (p: Vec2) => Math.max(one(p), other(p));
  const first = poly.findIndex((p) => side(p) >= 0);
  if (first < 0) return [];
  const ring = [...poly.slice(first), ...poly.slice(0, first)];
  // Where an edge crosses out of the kept ground or back into it, found by halving: the side is
  // the larger of two straight lines along the edge, so it is not one straight line itself.
  const crossing = (a: Vec2, b: Vec2) => {
    let lo = 0;
    let hi = 1;
    const inside = side(a) >= 0;
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      if ((side(add2(a, scale2(sub2(b, a), mid))) >= 0) === inside) lo = mid;
      else hi = mid;
    }
    return add2(a, scale2(sub2(b, a), (lo + hi) / 2));
  };
  const along = (p: Vec2) => (Math.abs(one(p)) <= Math.abs(other(p)) ? 0 : 1);
  const out: Vec2[] = [];
  let left: number | null = null;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ring.length];
    const sa = side(a) >= 0;
    const sb = side(b) >= 0;
    if (sa) out.push(a);
    if (sa === sb) continue;
    const x = crossing(a, b);
    if (sa) {
      left = along(x);
    } else {
      if (corner && left !== null && left !== along(x)) out.push(corner);
      left = null;
    }
    out.push(x);
  }
  return out;
}

/** A closed outline without consecutive repeated points, the closing pair included. */
function withoutRepeats(poly: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of poly) if (!out.length || dist2(out[out.length - 1], p) > 1e-9) out.push(p);
  while (out.length > 1 && dist2(out[0], out[out.length - 1]) <= 1e-9) out.pop();
  return out;
}

/** Whether a closed outline has no two edges crossing, other than neighbours at the point they share. */
function simpleOutline(points: Vec2[]): boolean {
  const n = points.length;
  for (let a = 0; a < n; a++) {
    for (let b = a + 2; b < n; b++) {
      if (a === 0 && b === n - 1) continue;
      if (properCrossing(points[a], points[(a + 1) % n], points[b], points[(b + 1) % n])) return false;
    }
  }
  return true;
}

/** Where two segments cross other than at an end they share, if they do, and how far along each. */
function properCrossing(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { at: Vec2; t: number; u: number } | null {
  const r = sub2(b, a);
  const q = sub2(d, c);
  const denom = cross2(r, q);
  if (Math.abs(denom) < 1e-12) return null;
  const ac = sub2(c, a);
  const t = cross2(ac, q) / denom;
  const u = cross2(ac, r) / denom;
  const eps = 1e-9;
  if (t <= eps || t >= 1 - eps || u <= eps || u >= 1 - eps) return null;
  return { at: add2(a, scale2(r, t)), t, u };
}

function polylinesCross(a: Vec2[], b: Vec2[]): boolean {
  for (let i = 0; i + 1 < a.length; i++) {
    for (let j = 0; j + 1 < b.length; j++) {
      if (properCrossing(a[i], a[i + 1], b[j], b[j + 1])) return true;
    }
  }
  return false;
}

/**
 * One band of a trimmed corner — between two rings, from a gate to the bisector — as a polygon.
 *
 * Zipped between its two edges, adding no vertices, so every corner of the fill is a ring vertex with
 * that ring's height and coordinates: the gate end is the road's own end ring exactly, and the
 * bisector end is the same two points the other half ends on. Each triangle is wound from its own
 * signed area, as `fillStretch` does.
 */
function fillBand(
  gb: ReturnType<typeof bucket>,
  inner: RingPoint[],
  outer: RingPoint[],
  /** A station's place in this half, which runs from its own gate. */
  station: (s: number) => number,
  /** The texture coordinates and tangent at a point. See the call. */
  mapping: (at: Vec2) => { u: number; v: number; tangent: Vec2 },
  innerY: (f: number) => number,
  outerY: (f: number) => number,
): void {
  // The two edges as they are, each without repeated points.
  const clean = (pts: RingPoint[]) => {
    const out: RingPoint[] = [];
    for (const p of pts) if (!out.length || dist2(out[out.length - 1].at, p.at) > 1e-6) out.push(p);
    return out;
  };
  const inn = clean(inner);
  const out = clean(outer);
  if (inn.length < 1 || out.length < 1 || inn.length + out.length < 3) return;

  const vertex = (p: RingPoint, isOuter: boolean) => {
    const y = (isOuter ? outerY : innerY)(station(p.station));
    const { u, v, tangent } = mapping(p.at);
    return gb.vertex(p.at.x, y, p.at.z, u, v, tangent.x, 0, tangent.z, 1);
  };
  // A half whose outline crosses itself: where a ring's mitre is past a gate, the outer edge runs
  // out to it along one road's back edge and the cut comes back across that road's gate, so the
  // half is two lobes joined at a point. Whatever the zipper did with that, a triangle of it lay on
  // the other half. What is the half's own is on its own side of the cut, and the lobe past the gate
  // is the road's — `yieldToArms` takes it back — so the outline is clipped to that side and paved
  // as the polygon it then is.
  const outline = [
    ...inn.map((p) => ({ at: p.at, y: innerY(station(p.station)) })),
    ...out.map((p) => ({ at: p.at, y: outerY(station(p.station)) })).reverse(),
  ];
  if (!simpleOutline(outline.map((p) => p.at))) {
    const from = inn[inn.length - 1].at;
    const to = out[out.length - 1].at;
    const side = (q: Vec2) => (to.x - from.x) * (q.z - from.z) - (to.z - from.z) * (q.x - from.x);
    const own = Math.sign(side(inn[0].at)) || Math.sign(side(out[0].at));
    let kept: { at: Vec2; y: number }[] = [];
    for (let k = 0; k < outline.length; k++) {
      const a = outline[k];
      const b = outline[(k + 1) % outline.length];
      const sa = side(a.at) * own;
      const sb = side(b.at) * own;
      if (sa >= 0) kept.push(a);
      if ((sa >= 0) !== (sb >= 0)) {
        const t = sa / (sa - sb);
        kept.push({ at: add2(a.at, scale2(sub2(b.at, a.at), t)), y: a.y + (b.y - a.y) * t });
      }
    }
    // The cut runs out along the line to a mitre past the gate and the clip brings it straight
    // back, which leaves a spike of no width; triangulated, a spike is a sliver over its neighbour.
    kept = withoutSpikes(kept);
    if (kept.length < 3) return;
    const ids = kept.map((p) => {
      const { u, v, tangent } = mapping(p.at);
      return gb.vertex(p.at.x, p.y, p.at.z, u, v, tangent.x, 0, tangent.z, 1);
    });
    const tris = ShapeUtils.triangulateShape(kept.map((p) => new Vector2(p.at.x, p.at.z)), []);
    for (const [a, b, c] of tris) {
      const pa = kept[a].at;
      const pb = kept[b].at;
      const pc = kept[c].at;
      // Wound to face up, as every triangle here is.
      if ((pb.x - pa.x) * (pc.z - pa.z) - (pb.z - pa.z) * (pc.x - pa.x) > 0) gb.triangle(ids[a], ids[c], ids[b]);
      else gb.triangle(ids[a], ids[b], ids[c]);
    }
    return;
  }

  const ii = inn.map((p) => vertex(p, false));
  const oi = out.map((p) => vertex(p, true));

  // Zipped from the gate to the bisector: each step closes a triangle on whichever edge is behind,
  // choosing the shorter of the two diagonals, which is what keeps the strips square where the two
  // edges run together and fans them only where one edge has a corner the other does not.
  const area = (a: Vec2, b: Vec2, c: Vec2) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const put = (a: number, pa: Vec2, b: number, pb: Vec2, c: number, pc: Vec2) => {
    if (area(pa, pb, pc) > 0) gb.triangle(a, c, b);
    else gb.triangle(a, b, c);
  };
  // Squared, and with a tolerance either side of a tie that always goes to the inner edge: a tie
  // between two diagonals is common on a symmetric corner, and the two ports' positions differ by a
  // rounding error or two, which is enough to break an exact tie whichever way it likes.
  const far = (a: Vec2, b: Vec2) => (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z);
  let i = 0;
  let j = 0;
  while (i + 1 < inn.length || j + 1 < out.length) {
    const advanceInner =
      j + 1 >= out.length ||
      (i + 1 < inn.length && far(inn[i + 1].at, out[j].at) <= far(inn[i].at, out[j + 1].at) + 1e-9);
    if (advanceInner) {
      put(ii[i], inn[i].at, ii[i + 1], inn[i + 1].at, oi[j], out[j].at);
      i += 1;
    } else {
      put(ii[i], inn[i].at, oi[j + 1], out[j + 1].at, oi[j], out[j].at);
      j += 1;
    }
  }
}

/**
 * Take back whatever a corner laid on an arm's own pavement past that arm's gate.
 *
 * ## Why the corner gives way
 *
 * Past its gate an arm is swept at the width its profile says, out to its outer edge, and the
 * corners between the gates are the junction's. Where two roads meet at a right angle those are
 * different ground. Where they meet at a sharp one they are not: the two gates sit close together
 * at the nose, the corner between them is smaller than the pavement is wide, and however the
 * corner's rings are drawn they run past one gate or the other onto that road's footway. Measured
 * on a city-style tee at 40°, half a square metre of corner over the side road's pavement and the
 * main road's, which shows wherever the two surfaces differ in height by a hair.
 *
 * The arm is right and the corner is not, so the corner gives way: every triangle of it that lies
 * on the half-strip an arm paves past its gate — out to its outer edge each side — is cut back to
 * the part that does not, and nothing else changes. That leaves each patch of ground paved once.
 * Past a gate it is the arm's; the arms between them settle who has what by `clipFootways`; and
 * the corner keeps what is behind every gate and what is past one but beyond that arm's outer edge,
 * which no arm paves.
 *
 * ## How
 *
 * A triangle with no part strictly inside a half-strip is left exactly as it was, which is every
 * triangle of every corner that was already right. The rest are clipped in plan against each of
 * the half-strip's three sides in turn, keeping what is outside it, with every attribute carried
 * linearly along the edges it cuts — exact, because a flat triangle's heights, texture coordinates
 * and tangent are affine in plan. A kerb face stands vertical and has no plan to clip in; none lies
 * on an arm's pavement past its gate, and it is kept as it is.
 */
function yieldToArms(junction: Junction, gb: ReturnType<typeof bucket>, from: number): void {
  const EPS = 1e-6;
  const pos = gb.positions;
  const strips = junction.arms.map((arm) => {
    const right = right2(arm.gateHeading);
    const at = (p: Vec2) => sub2(p, arm.gateCenter);
    // Each positive inside the half-strip: past the gate, inside the right edge, inside the left.
    return [
      (p: Vec2) => dot2(at(p), arm.gateHeading),
      (p: Vec2) => arm.outRight - dot2(at(p), right),
      (p: Vec2) => arm.outLeft + dot2(at(p), right),
    ];
  });
  // Whether a triangle has nothing strictly inside any arm's half-strip, asked of its three corners
  // without building anything: for every arm, wholly behind the gate or wholly outside either edge.
  const arms = junction.arms;
  const clearOfEvery = (i0: number, i1: number, i2: number): boolean => {
    for (const arm of arms) {
      const gx = arm.gateCenter.x;
      const gz = arm.gateCenter.z;
      const hx = arm.gateHeading.x;
      const hz = arm.gateHeading.z;
      let past = false;
      for (const i of [i0, i1, i2]) {
        if ((pos[i * 3] - gx) * hx + (pos[i * 3 + 2] - gz) * hz > EPS) {
          past = true;
          break;
        }
      }
      if (!past) continue;
      let inRight = false;
      let inLeft = false;
      for (const i of [i0, i1, i2]) {
        // The arm's right is its heading turned a quarter to the right — see `right2`.
        const lateral = -(pos[i * 3] - gx) * hz + (pos[i * 3 + 2] - gz) * hx;
        if (arm.outRight - lateral > EPS) inRight = true;
        if (arm.outLeft + lateral > EPS) inLeft = true;
      }
      if (inRight && inLeft) return false;
    }
    return true;
  };

  // A corner that lays nothing on any arm's pavement is left exactly as it was laid.
  const tris = gb.triangles;
  let any = false;
  for (let t = from * 3; t < tris.length && !any; t += 3) any = !clearOfEvery(tris[t], tris[t + 1], tris[t + 2]);
  if (!any) return;
  const taken = gb.takeTriangles(from);
  const p = gb.positions;
  const uv = gb.uvs;
  const tf = gb.tangentFrames;
  type Corner = { at: Vec2; attr: number[] };
  const read = (i: number): Corner => ({
    at: { x: p[i * 3], z: p[i * 3 + 2] },
    attr: [p[i * 3], p[i * 3 + 1], p[i * 3 + 2], uv[i * 2], uv[i * 2 + 1], tf[i * 4], tf[i * 4 + 1], tf[i * 4 + 2], tf[i * 4 + 3]],
  });
  const between = (a: Corner, b: Corner, t: number): Corner => ({
    at: { x: a.at.x + (b.at.x - a.at.x) * t, z: a.at.z + (b.at.z - a.at.z) * t },
    attr: a.attr.map((v, k) => v + (b.attr[k] - v) * t),
  });
  /** The part of a polygon where `side` is at most zero, or at least zero when `keepInside`. */
  const cut = (poly: Corner[], side: (p: Vec2) => number, keepInside: boolean): Corner[] => {
    const out: Corner[] = [];
    const sign = keepInside ? 1 : -1;
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      const sa = side(a.at) * sign;
      const sb = side(b.at) * sign;
      if (sa >= 0) out.push(a);
      if ((sa >= 0) !== (sb >= 0)) out.push(between(a, b, sa / (sa - sb)));
    }
    return out;
  };

  for (let t = 0; t < taken.length; t += 3) {
    if (clearOfEvery(taken[t], taken[t + 1], taken[t + 2])) {
      gb.triangle(taken[t], taken[t + 1], taken[t + 2]);
      continue;
    }
    const ids = [taken[t], taken[t + 1], taken[t + 2]];
    const tri = ids.map(read);
    const flat = Math.abs(
      (tri[1].at.x - tri[0].at.x) * (tri[2].at.z - tri[0].at.z) -
        (tri[1].at.z - tri[0].at.z) * (tri[2].at.x - tri[0].at.x),
    );
    // What is left of this triangle, as convex pieces; still the triangle itself until a strip
    // actually reaches into it.
    let pieces: Corner[][] = [tri];
    let touched = false;
    if (flat > 1e-9) {
      for (const sides of strips) {
        const next: Corner[][] = [];
        for (const poly of pieces) {
          // Wholly outside one side, it has nothing in this strip.
          if (sides.some((side) => poly.every((c) => side(c.at) <= EPS))) {
            next.push(poly);
            continue;
          }
          touched = true;
          // Outside the first side; or inside it and outside the second; or inside both and
          // outside the third. What is inside all three is the arm's.
          let rest = poly;
          for (const side of sides) {
            const outside = cut(rest, (q) => side(q) - EPS, false);
            if (outside.length >= 3) next.push(outside);
            rest = cut(rest, (q) => side(q) - EPS, true);
            if (rest.length < 3) break;
          }
        }
        pieces = next;
      }
    }
    if (!touched) {
      gb.triangle(ids[0], ids[1], ids[2]);
      continue;
    }
    for (const poly of pieces) {
      const vs = poly.map((c) => gb.vertex(...(c.attr as [number, number, number, number, number, number, number, number, number])));
      for (let k = 2; k < vs.length; k++) gb.triangle(vs[0], vs[k - 1], vs[k]);
    }
  }
}

/**
 * Where a road's paving has got to at the gate this corner leaves from.
 *
 * <b>Both numbers come from the road rather than from the corner</b>, which is the whole point: the
 * corner used to start its own mapping at zero, so at every gate the pavement's joints jumped —
 * measured at 8.7 m across and 75.5 m along on an ordinary crossroads, which for a slab pitch of
 * half a metre is an arbitrary offset in both directions.
 *
 * The across coordinate is the section's own, recorded on the arm by the graph so that the corner
 * and the road cannot be reading different cross-sections. It counts up from the spline's left
 * edge, so which way it runs as the surface goes *outward* depends on which side of the spline this
 * corner is on — and the arm's own left and right swap again when it runs backwards along its
 * spline.
 *
 * The along coordinate is the road's distance at the gate, and it runs *back* from there as the
 * corner leaves it: the corner turns into the junction, which is the direction the road came from.
 */
function mappingFor(arm: Arm, side: 'left' | 'right', network: RoadNetwork): CornerMapping {
  const spline = network.splines.get(arm.splineId);
  const onSplineRight = (side === 'right') === (arm.dir === 1);
  return {
    u: side === 'right' ? arm.kerbURight : arm.kerbULeft,
    uSign: onSplineRight ? 1 : -1,
    v: spline ? spline.uToDistance(arm.trimU) : 0,
    vSign: -arm.dir,
  };
}

/** How far the top of the kerb leans back from its base, matching the profile. */
const CURB_BATTER = 0.02;

interface KerbSpan {
  armA: number;
  armB: number;
  /** Kerb line from arm A's right-hand gate corner to arm B's left-hand one. */
  path: Vec2[];
  /**
   * Whether this span is a road running straight through rather than a corner.
   *
   * Recorded rather than inferred from the station count, which is what it used to be: the bridge
   * had two stations and nothing else did, so "two stations" stood in for "through road". It stopped
   * standing in for it the moment the bridge was subdivided — see `kerbSpans` — and a through road
   * mapped as a corner would be split at a bisector it does not have.
   */
  throughRoad: boolean;
  /**
   * Whether this span turns the corner of a block bounded by the two roads' own back edges, so
   * the outer edge of its assembly can be lofted along that boundary. See `skirtEdge`.
   *
   * True only of an ordinary kerb corner. A roundabout's span runs round the ring, and the two
   * arms' back edges meet somewhere on the far side of it — following that would carry the grass
   * across the circulating carriageway. A through road's span is a straight bridge between two
   * gates whose headings differ by up to `THROUGH_TOLERANCE`, and a mitre of two lines that nearly
   * coincide lands far enough away to kink the verge along a road that has no corner at all.
   * Both take the concentric offset, which is what they had before there was a choice.
   */
  blockCorner: boolean;
  /**
   * Whether the corner's arc got the radius it was given, rather than being fitted to less.
   *
   * True of everything that is not a corner at all, which have no radius to be denied.
   * See `cornerReach`, and `emitCornerSidewalks` for what turns on it.
   */
  radiusFitted: boolean;
  /**
   * Whether the corner exists at all: whether its apex is on the junction's side of both gates.
   *
   * The apex is where the two roads' facing edges cross, and it is fixed by how wide those roads
   * are — half of one plus half of the other. An arm has to be trimmed back past it before there
   * is any corner to turn, and `computeTrims` will not trim a short road that far: it floors the
   * trim at a third of the road's length rather than trimming the road away. Where that floor
   * binds hard enough the road stops *before* the corner starts, and then there is no ground for a
   * corner footway to sit on — the strip from the gate to the apex has junction on both sides of
   * it. Measured on a tee with a 20 m side road: the apex 1.90 m beyond a gate at 6.60 m, against
   * a corner asking to be trimmed to 14.50 m.
   *
   * False only for that. See `emitCornerSidewalks`, and `buildOutline`, which paves the strip.
   */
  cornerExists: boolean;
}

/**
 * The kerb line along every gap between neighbouring arms.
 *
 * Crucially this walks **all** adjacent pairs, not just the pairs that produced
 * a corner. A tee has three arms but only two corners: the third pair is the
 * through road, whose facing edges are parallel, so `computeCorners` correctly
 * reports nothing there. Driving the footway off the corner list alone left
 * that side of the junction with no pavement at all — the main road's far
 * footway simply stopped at one gate and resumed at the other. That gap is
 * spanned here with a straight kerb instead.
 */
function kerbSpans(junction: Junction, corners: Corner[], pitch: number): KerbSpan[] {
  const arms = junction.arms;
  const n = arms.length;
  const out: KerbSpan[] = [];

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = arms[i];
    const b = arms[j];
    const gateA = armGate(a);
    const gateB = armGate(b);
    const corner = corners.find((c) => c.armA === i && c.armB === j);

    if (junction.roundabout) {
      // The very same points the apron's outline was built from, so the kerb
      // sits exactly on the edge of the paving rather than near it.
      out.push({
        armA: i,
        armB: j,
        path: ringCornerPath(junction, junction.roundabout, a, b),
        throughRoad: false,
        blockCorner: false,
        radiusFitted: true,
        cornerExists: true,
      });
    } else if (corner) {
      const apex = gateApex(a, b, corner.apex);
      out.push({
        armA: i,
        armB: j,
        path: [
          gateA.right,
          ...kerbCorner(
            gateA.right,
            a.gateHeading,
            gateB.left,
            b.gateHeading,
            apex,
            corner.tangentLength,
          ),
          gateB.left,
        ],
        throughRoad: false,
        blockCorner: true,
        radiusFitted:
          cornerReach(gateA.right, gateB.left, apex, corner.tangentLength) >
          corner.tangentLength - 1e-6,
        cornerExists:
          dot2(sub2(apex, gateA.right), a.gateHeading) < 1e-6 &&
          dot2(sub2(apex, gateB.left), b.gateHeading) < 1e-6,
      });
    } else if (isThroughPair(a.heading, b.heading)) {
      // A road passing straight through: bridge the two gates so the footway runs unbroken past the
      // junction, as it does in reality.
      //
      // <b>Sampled along the way rather than spanning it in one step.</b> Two stations made the
      // bridge two triangles across the whole junction — measured on a plain tee, 25.7 m long and
      // 0.28 m wide at the kerb strip, 3.6 m² of one triangle — which is most of the wrong-looking
      // wireframe at every junction in a network. Nothing about the surface changes: the bridge is
      // a straight line between two gates and subdividing a straight line moves no point, so the
      // apron's own outline still meets it exactly.
      out.push({
        armA: i,
        armB: j,
        path: straightSpan(gateA.right, gateB.left, pitch),
        throughRoad: true,
        blockCorner: false,
        radiusFitted: true,
        cornerExists: true,
      });
    }
  }

  return out;
}

interface KerbSpec {
  present: boolean;
  curbWidth: number;
  curbHeight: number;
  walkWidth: number;
  vergeWidth: number;
  /** Whether this road's profile asks for a grass skirt at all. See `Profile.verge`. */
  verge: boolean;
}

/**
 * The footway on one side of an arm.
 *
 * An arm's left and right swap relative to its spline when it points backwards
 * along it, so the profile flag has to be chosen through `dir` rather than read
 * directly.
 */
/**
 * What the corner should be at the gate of a road that has no pavement of its own.
 *
 * Three answers, because the three strips want different things there. This
 * replaced a function that simply zeroed all three, which ended the pavement in
 * a spike — see `cornerMix` for how that looked and why shortening it was not
 * enough.
 *
 * **The kerb and the footway are borrowed** from the road that has them, so the
 * corner holds its width to the end and the pavement reaches the road it meets.
 * That is the shape, and the reason for the other two.
 *
 * **The kerb height goes to nothing**, so the kerb ramps down and the pavement
 * is flush where it arrives. That is a dropped kerb, which is what is built at
 * this transition — and it is also what keeps the mesh closed, because borrowing
 * the height would end the pavement in a 150 mm face with nothing behind it.
 *
 * **The verge gives up what the footway took**, so the outer edge of the whole
 * assembly stays where that road put it and the two skirts meet without a step.
 * Where its verge is narrower than the borrowed footway there is nothing left to
 * give and a step is unavoidable: a pavement that is there beats an edge that
 * lines up.
 *
 * ## And no wider than the junction has room for
 *
 * A borrowed footway runs out along the bare road's gate line, which is fine while it lands on
 * that road's own verge and wrong the moment it passes the *next* arm's gate line: past there the
 * ground belongs to that arm's own sweep, and a footway laid over it is one pavement visibly under
 * another. Reported from a screenshot, and it needs no unusual shape — a 4 m footway with a 3 m
 * corner radius is enough. Measured on a perpendicular tee: 0.31 m² of overlap with a 0.35 m step
 * at 4 m and r=3, 1.31 m² at 5 m and r=3, 2.31 m² at 5 m and r=2. The overshoot is exactly
 * `curbWidth + sidewalkWidth` less the room the junction leaves, so it appears whenever the
 * pavement is wider than the corner is deep.
 *
 * `room` is that distance, and the cap only ever shortens a **borrowed** width. A real footway is
 * never trimmed: the corner has to meet that road's own cross-section exactly or the seam cracks,
 * which is what `the junction is as wide as the road it meets` pins. A borrowed one has no
 * cross-section to meet — the road it arrives at has no pavement — so it is ours to fit, and
 * fitting it is what "hold the width" can honestly mean where the width does not fit.
 */
function borrowed(bare: KerbSpec, paved: KerbSpec, room: number): KerbSpec {
  const curbWidth = Math.min(paved.curbWidth, room);
  const walkWidth = Math.max(0, Math.min(paved.walkWidth, room - curbWidth));
  return {
    ...bare,
    curbWidth,
    walkWidth,
    curbHeight: 0,
    vergeWidth: Math.max(0, bare.vergeWidth - curbWidth - walkWidth),
  };
}

/**
 * How far a corner may reach along one arm's gate line before it is on another arm's ground.
 *
 * The gates divide the network: inside them is the junction's, outside is the road's own swept
 * section. A ring offset along a gate line travels *across* the other arms' gate lines, so the
 * first one it meets is where the junction stops being the thing that owns that ground.
 *
 * The arm's own gate line is skipped for free rather than by name: the ray runs along it, so the
 * two are parallel and there is no crossing to find. An arm whose gate line the ray never reaches
 * — behind it, or parallel — imposes no limit, which is why the default is unbounded and a tee's
 * third arm usually contributes nothing.
 */
function gateRoom(junction: Junction, from: Vec2, along: Vec2): number {
  let room = Infinity;
  for (const arm of junction.arms) {
    const across = right2(arm.gateHeading);
    const det = along.x * across.z - along.z * across.x;
    if (Math.abs(det) < 1e-9) continue;
    const t =
      ((arm.gateCenter.x - from.x) * across.z - (arm.gateCenter.z - from.z) * across.x) / det;
    if (t > 1e-6 && t < room) room = t;
  }
  return room;
}

/**
 * How much of arm B's cross-section each station of the corner takes, against arm A's.
 *
 * **Two roads with pavements ease into each other across the whole corner**, at
 * the station's own place in the path. A 3.0 m boulevard pavement meeting a
 * 2.2 m side street loses its 0.8 m gradually rather than at the join, which is
 * what a real corner does.
 *
 * **Where one of them has no pavement it is a run-out over the last few metres
 * instead**, and that difference is the whole of this function. What runs out is
 * no longer the width — `borrowed` holds that to the end, because a pavement
 * that thins as it approaches a junction reads as the street losing its pavement
 * there, which is what this looked like when the width was what tapered. What
 * runs out is the kerb height and the verge: the kerb ramps down to flush over
 * these last metres, and the verge widens back out to whatever the pavement is
 * not taking.
 *
 * Spread over the whole arc, which is what a plain easing does, both of those
 * are wrong in the same way: the kerb would be half height through the middle of
 * the corner and the pavement would sag with it.
 */
function cornerMix(
  path: Vec2[],
  presentA: boolean,
  presentB: boolean,
  specA: KerbSpec,
  specB: KerbSpec,
): number[] {
  const count = path.length;
  const mix = new Array<number>(count).fill(0);

  if (presentA === presentB) {
    for (let i = 0; i < count; i++) mix[i] = count === 1 ? 0 : i / (count - 1);
    return mix;
  }

  // As long as the pavement is wide, so it reads the same at any road's scale —
  // a fixed metre would be abrupt on a boulevard and most of the corner on a
  // lane. Measured in metres along the kerb rather than in stations, because a
  // station is however finely the corner happened to be sampled.
  //
  // **And never longer than the corner it is in.** The far end has to arrive at
  // the road it meets exactly, whatever the run-out would have liked: a span
  // shorter than the ramp — a roundabout entry between two kerbs, which is where
  // this was caught — would otherwise end part way up it and leave the
  // difference as a hole. Clamped, such a corner gets the plain easing across
  // the whole of itself, which is the best available answer when there is no
  // room for anything better.
  const paved = presentA ? specA : specB;
  let total = 0;
  for (let i = 1; i < count; i++) {
    total += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  }
  const runOut = Math.min(
    total > 1e-9 ? total : Infinity,
    Math.max(1e-6, paved.curbWidth + paved.walkWidth),
  );

  // Walked from the bare gate, which is the end the run-out belongs to.
  const bareFirst = !presentA;
  let along = 0;
  for (let n = 0; n < count; n++) {
    const i = bareFirst ? n : count - 1 - n;
    if (n > 0) {
      const last = path[bareFirst ? i - 1 : i + 1];
      along += Math.hypot(path[i].x - last.x, path[i].z - last.z);
    }

    // The mix runs from A to B, so a bare A rises away from the first station
    // and a bare B falls toward the last one.
    const up = clamp(along / runOut, 0, 1);
    mix[i] = bareFirst ? up : 1 - up;
  }
  return mix;
}

function kerbSpecFor(arm: Arm, side: 'left' | 'right', network: RoadNetwork): KerbSpec {
  // At the gate rather than at the node, and blended across a boundary the same way the sweep
  // blends it. The corner's job is to continue the pavement the swept road ends with, so it has to
  // be asking the same question at the same place — see `resolveArmWidths`, which reads the
  // carriageway half of this.
  const splineRight = (side === 'right') === (arm.dir === 1);
  return acrossSpans(
    network,
    arm.splineId,
    arm.trimU,
    (id) => {
      const profile = network.profile(id);
      return {
        present: splineRight ? profile.sidewalkRight : profile.sidewalkLeft,
        curbWidth: profile.curbWidth,
        curbHeight: profile.curbHeight,
        walkWidth: profile.sidewalkWidth,
        vergeWidth: profile.vergeWidth,
        verge: profile.verge,
      };
    },
    blendKerbSpec,
  );
}

/**
 * Ease one footway into another across a section boundary.
 *
 * The widths lerp. The two flags do not: they are unions, because that is what the cross-section
 * blend does with the same question — it keeps whichever side has more strips, so a footway or a
 * verge present on either side survives the blend and narrows to nothing instead of vanishing at
 * the boundary. Taking the *current* side's flag would drop a pavement the road still has.
 */
function blendKerbSpec(previous: KerbSpec, current: KerbSpec, t: number): KerbSpec {
  return {
    present: previous.present || current.present,
    curbWidth: lerp(previous.curbWidth, current.curbWidth, t),
    curbHeight: lerp(previous.curbHeight, current.curbHeight, t),
    walkWidth: lerp(previous.walkWidth, current.walkWidth, t),
    vergeWidth: lerp(previous.vergeWidth, current.vergeWidth, t),
    verge: previous.verge || current.verge,
  };
}

/**
 * The outer edge of the whole assembly: the boundary of the block, matched to the corner's stations
 * by how far along each of them is.
 *
 * ## Why this one is not an offset
 *
 * Every other ring in a corner is the kerb pushed sideways, which is right for the ones that belong
 * to the kerb. This one is the boundary of the block — where the verge gives way to whatever is
 * behind it — and a block boundary is straight: along the back of one road's verge, round a corner,
 * along the back of the other's.
 *
 * ## And it cannot be an offset
 *
 * A ring offset from an arc of radius `r` by more than `r` has crossed the centre of curvature and
 * runs backwards. With a 6 m corner radius and 0.3 + 2.0 + 4.0 m of kerb, footway and verge, the
 * outer ring wants 6.3 m and so reverses by about 40 mm a station — every quad in the skirt inside
 * out, which is what `faces every corner surface upward` reported the moment the kerb started
 * turning the radius it was given.
 *
 * Ray-casting the boundary instead does not help, and that was the second attempt: past the centre
 * the rays themselves cross, so the boundary comes out in the wrong order however straight it is.
 * The station has to be matched to the boundary by *length along* rather than by direction — which
 * is what a loft between two curves of different shape has to do, and it cannot reverse because
 * both sides advance together.
 *
 * ## Which is also what closes the gore beside the gate
 *
 * `reach` is each road's own back edge, straight off its profile, not the capped ring the rest of
 * the corner uses. It can be, because the ends of a boundary are not offsets either — and it has
 * to be. The cap is carried onto the endpoints so the offsets narrow smoothly rather than stepping
 * at the first interior sample, and on a tight corner that pulled the outermost ring in from where
 * the road put it: 2.17 m on the tighter corner of a plain tee, 4 m on a 2 m radius, which is the
 * whole verge. `curvatureCaps` records that as unfixable by either choice of endpoint, and it was,
 * while the ring was an offset. It is not a claim about this one.
 *
 * ## Where the block corner is not the junction's business
 *
 * The block's corner is only inside the junction while the junction is bigger than the assembly is
 * wide. A 2 m corner radius trims the arms barely 7 m back, and 6.3 m of kerb, footway and verge
 * puts the block's corner 3.3 m *behind* both gates — on the roads' own ground, where their own
 * swept verges already meet each other. There is nothing between the ends for the corner to fill
 * and the capped offset is the right answer, so that is what it falls back to: lofting to a corner
 * out there instead draws the corner over the two roads and leaves a matching sliver of hole just
 * inside the gate, 0.8 m of it measured at a 2 m radius.
 */
function skirtEdge(
  path: Vec2[],
  normals: Vec2[],
  inner: Vec2[],
  offsets: number[],
  reach: [number, number],
  dirA: Vec2,
  dirB: Vec2,
  outside = Outside.GiveUp,
): Vec2[] {
  const last = path.length - 1;
  const fallback = () => offsetPath(path, normals, offsets);
  if (last < 1) return fallback();

  const pA = add2(path[0], scale2(normals[0], reach[0]));
  const pB = add2(path[last], scale2(normals[last], reach[1]));
  let mitre = lineIntersect(pA, dirA, pB, dirB);

  if (mitre === null) return fallback();

  // <b>What to do when the block's corner is on a road's own ground.</b>
  //
  // The two gates bound what this junction may pave; past one of them the road's own sweep owns the
  // ground and has already covered it. The block's corner lands out there whenever the assembly is
  // wider than the corner is long — 4 m past both gates on a 1 m corner with a 2 m kerb top and a
  // 2 m footway — and lofting to it draws the corner over the two roads: 17 of 64 footway surfaces
  // facing down, the worst 1.64 m².
  //
  // The two rings want different answers, and measuring both is the only way to tell. See
  // <see cref="Outside"/>.
  if (!insideBothGates(mitre, path[0], dirA, path[last], dirB)) {
    if (outside === Outside.GiveUp) return fallback();

    // <b>Held inside rather than replaced outright.</b> A mitre a hair past a gate moves a hair; one
    // four metres past lands on the corner of the two gate lines, which is the far point of the only
    // ground the corner has left. Substituting that corner regardless was the first version, and it
    // is right only at the extreme: on a road meeting another at an angle the mitre passes the gate
    // by 0.43 m, and jumping the whole way in left 0.68 m² of enclosed hole in the corner.
    const held = insideGates(mitre, path[0], dirA, path[last], dirB);
    if (held === null) return fallback();
    mitre = held;
  }

  // Cumulative length along the kerb, which is what each station is matched by.
  const along: number[] = [0];
  for (let i = 1; i <= last; i++) along.push(along[i - 1] + dist2(path[i], path[i - 1]));
  const total = along[last];
  if (total < 1e-9) return fallback();

  const corners = [pA, mitre, pB];
  const legs: number[] = [0];
  for (let i = 1; i < corners.length; i++) legs.push(legs[i - 1] + dist2(corners[i], corners[i - 1]));
  const span = legs[legs.length - 1];
  if (corners.length < 2) return fallback();

  const out: Vec2[] = [];
  for (let i = 0; i <= last; i++) {
    // A boundary clipped down to one point is a fan, and `want` is zero at every station.
    const want = span < 1e-9 ? 0 : (along[i] / total) * span;
    let leg = 1;
    while (leg < legs.length - 1 && legs[leg] < want) leg++;
    const run = legs[leg] - legs[leg - 1];
    const t = run < 1e-9 ? 0 : clamp((want - legs[leg - 1]) / run, 0, 1);
    const at = add2(corners[leg - 1], scale2(sub2(corners[leg], corners[leg - 1]), t));
    // Never inside the footway it sits behind: a verge of no width is a collapsed strip, which is
    // culled, and one of negative width is inside out.
    out.push(dot2(sub2(at, inner[i]), normals[i]) < 0 ? inner[i] : at);
  }

  return out;
}

/**
 * What a ring does when the block's corner falls outside the ground the junction owns.
 *
 * `Clamp` — hold it inside. A mitre a hair past a gate moves a hair; one four metres past lands on
 * the corner of the two gate lines, which is the far point of the only ground the corner has left.
 * Reaching that point is what covers the wedge, and stopping short of it left a hole. This is what
 * the footway wants.
 *
 * `GiveUp` — take the concentric offset instead, which is what the verge wants. Its back edge
 * belongs three metres further out than the footway's, so the corner it mitres to is further out
 * again and the two are not interchangeable: clamping the verge in as well put a 7.94 m² triangle
 * of grass across the carriageway on a tee with a 30 m arm, and 712 m² of downward-facing grass
 * over a sweep of radii, angles and arm lengths — against 40 m² of concrete on the same sweep.
 */
const enum Outside {
  GiveUp,
  Clamp,
}

/**
 * Whether a point is on the ground between two gates rather than on a road's own.
 *
 * A gate heading points out of the junction, so a positive projection past either gate puts the
 * point on that road's swept section, which has already covered it.
 */
function insideBothGates(
  at: Vec2,
  gateA: Vec2,
  dirA: Vec2,
  gateB: Vec2,
  dirB: Vec2,
): boolean {
  return (
    dot2(sub2(at, gateA), dirA) <= GATE_SLACK && dot2(sub2(at, gateB), dirB) <= GATE_SLACK
  );
}

/**
 * How far past a gate a point may be and still count as on it, in metres.
 *
 * <b>Not a fudge; the boundary is a common case.</b> A tee whose two roads share a profile puts the
 * block's corner exactly on a gate line — the mitre of the two back edges lands where one of them
 * meets the gate — and "past it or not" is then decided by whether the arm's heading came off the
 * spline as exactly axial. Measured on a plain tee with a 2 m kerb top, a 2 m footway and a 6 m
 * radius: 2e-14 m past, and the verge gave up over it and left 1.10 m² of enclosed hole. A
 * micrometre is eight orders of magnitude above that noise and four below anything a road is drawn
 * to.
 */
const GATE_SLACK = 1e-6;

/**
 * A point moved onto the ground between two gates, or null if there is no such point.
 *
 * Past one gate it is dropped onto that gate's line; past both, it goes to where the two lines
 * cross. The exact crossing rather than one projection after another: alternating projections
 * converge on it only in the limit, and for two gates meeting at an acute angle they converge
 * slowly. There are two lines and one intersection.
 */
function insideGates(at: Vec2, gateA: Vec2, dirA: Vec2, gateB: Vec2, dirB: Vec2): Vec2 | null {
  const pastA = dot2(sub2(at, gateA), dirA);
  const pastB = dot2(sub2(at, gateB), dirB);

  if (pastA > GATE_SLACK && pastB > GATE_SLACK) {
    // The gate lines themselves, which run across their arms: `right2` of each heading.
    return lineIntersect(gateA, right2(dirA), gateB, right2(dirB));
  }

  if (pastA > GATE_SLACK) return sub2(at, scale2(dirA, pastA));
  if (pastB > GATE_SLACK) return sub2(at, scale2(dirB, pastB));
  return at;
}

/**
 * Push each ring out until it is no nearer the kerb than the one inside it.
 *
 * Along each station's own normal, which is the direction the rings are measured in, so a ring that
 * is already clear of the one inside it is left exactly where it was — the ordinary case, and the
 * reason this can run unconditionally.
 */
function keepAscending(path: Vec2[], normals: Vec2[], rings: Vec2[][]): void {
  for (let i = 0; i < path.length; i++) {
    let inner = 0;
    for (const ring of rings) {
      const at = dot2(sub2(ring[i], path[i]), normals[i]);
      if (at < inner) ring[i] = add2(path[i], scale2(normals[i], inner));
      else inner = at;
    }
  }
}

/**
 * A straight run from `from` to `to`, sampled at about `pitch` metres.
 *
 * The pitch is the network's own segment length, because this bridges a gap in a road and the
 * footway either side of it is sampled at exactly that. Bounded above so a single enormous junction
 * cannot flood the mesh, and below at one segment so the ends are always the two gates and nothing
 * else.
 */
function straightSpan(from: Vec2, to: Vec2, pitch: number): Vec2[] {
  const steps = clamp(Math.round(dist2(from, to) / Math.max(pitch, 0.5)), 1, 64);
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    out.push(add2(from, scale2(sub2(to, from), i / steps)));
  }
  return out;
}

/**
 * Unit normals pointing into the block the corner wraps.
 *
 * The curve runs from one arm's right edge to the next arm's left edge, so the
 * block is always on its left — a consequence of arms being sorted by heading
 * and heading increasing toward the driver's right.
 *
 * Interior normals come from the chord through each point's neighbours, which
 * is fine mid-curve. The **ends** must be supplied: there the chord runs to the
 * first curve sample, which is already a few degrees off the road's tangent,
 * and multiplying that tilt by the footway width slides the corner's outer edge
 * along the road far enough to leave a visible jog against the straight
 * pavement it is supposed to meet.
 */
export function inwardNormals(path: Vec2[], startNormal?: Vec2, endNormal?: Vec2): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < path.length; i++) {
    const prev = path[Math.max(0, i - 1)];
    const next = path[Math.min(path.length - 1, i + 1)];
    const tangent = norm2(sub2(next, prev));
    const r = right2(tangent);
    out.push({ x: -r.x, z: -r.z });
  }
  if (startNormal) out[0] = startNormal;
  if (endNormal) out[out.length - 1] = endNormal;
  return out;
}

/** Offset each point of a path along its normal by a per-point distance. */
function offsetPath(path: Vec2[], normals: Vec2[], distance: number[]): Vec2[] {
  return path.map((p, i) => add2(p, scale2(normals[i], distance[i])));
}

/** Keep offset rings clear of the centre of curvature by this fraction. */
export const SAFE_OFFSET_FRACTION = 0.85;

/**
 * The largest offset each point may take before the offset curve folds through
 * its own centre of curvature and turns inside out.
 *
 * Offsetting a polyline inward is only well behaved while the distance stays
 * below the local radius. Past it the ring inverts, and because these rings are
 * swept into quads the inversion shows up as a bow-tie — a grass wedge spiking
 * straight across the carriageway and over the crossings. A 6 m kerb radius
 * with a 0.3 m kerb, 3 m footway and 4 m verge asks for 7.3 m of inward offset,
 * so this is the normal case at a junction, not an edge case.
 *
 * Points where the curve bends *away* from the offset direction are unbounded:
 * that offset expands the arc and can never fold.
 */
function curvatureCaps(path: Vec2[], normals: Vec2[]): number[] {
  const caps = new Array<number>(path.length).fill(Infinity);

  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1];
    const b = path[i];
    const c = path[i + 1];

    const area = Math.abs(cross2(sub2(b, a), sub2(c, a))) * 0.5;
    if (area < 1e-9) continue; // locally straight — no limit

    // Circumradius of the three samples approximates the local radius.
    const radius = (dist2(a, b) * dist2(b, c) * dist2(c, a)) / (4 * area);

    // The two chords from b sum toward the concave side, which is where the
    // centre of curvature lies.
    const toCentre = norm2(add2(sub2(a, b), sub2(c, b)));
    if (dot2(normals[i], toCentre) <= 0) continue;

    caps[i] = radius * SAFE_OFFSET_FRACTION;
  }

  // Carry the limit onto the endpoints so the ring narrows smoothly into the
  // straight road rather than stepping at the first interior sample.
  //
  // **This is why a thin wedge can open along a gate**, and taking it out is not the fix. An
  // endpoint sits on its road's gate line, where the corner's rings ought to be that road's
  // cross-section — so carrying an interior limit onto it pulls them in from where the road put
  // them, by 2.17 m on the tighter corner of a plain tee, and the corner's verge goes missing over
  // a few square metres beside the seam. But leaving the endpoint at the road's offset does not
  // close that: the ring then has to dive 2.17 m inward over the 0.95 m to the next station, and a
  // quad whose outer edge runs backwards faster than its inner edge runs forwards is inside out.
  // `faces every corner surface upward` catches it immediately.
  //
  // The dive is real and neither choice avoids it: an assembly 6.3 m wide cannot turn a corner
  // whose curve has a 4.85 m radius where it leaves the road. Closing the wedge needs either a
  // corner curve that does not turn its sharpest at the gate, or a gore filled between the road's
  // section and the first ring the corner can carry — both bigger than this note.
  if (caps.length > 1) {
    caps[0] = Math.min(caps[0], caps[1]);
    caps[caps.length - 1] = Math.min(caps[caps.length - 1], caps[caps.length - 2]);
  }
  return caps;
}

/**
 * How a corner continues one road's paving.
 *
 * A corner runs between two arms and cannot continue both: the two roads are different splines
 * with unrelated distances along them, so a single mapping across the corner would have to
 * interpolate between, say, 75 m and 104 m over six metres of pavement and would compress thirty
 * metres of texture into it. So each half of a corner is laid to its own road, and they meet at the
 * bisector — which is what a paver does, and where a real corner has its cut line.
 */
interface CornerMapping {
  /** The road's across-surface coordinate at the kerb line where this half starts. */
  u: number;
  /** Which way that coordinate runs as the surface goes outward from the kerb. */
  uSign: number;
  /** The road's along-road coordinate at the gate where this half starts. */
  v: number;
  /** Which way it runs as the corner leaves that gate. */
  vSign: number;
}

/**
 * A half corner's texture coordinates, one entry per station.
 *
 * Resolved before any ribbon is emitted, because a through road's two ends belong to two arms and
 * the crossing from one to the other is spread over the whole span — see where these are built.
 * A corner has one road at both ends, and every row of it is that road's own number repeated.
 */
interface CornerRows {
  /** The road's across coordinate at the kerb line, at each station. */
  u: number[];
  /** Which way that coordinate runs as the surface goes outward, at each station. */
  uSign: number[];
  /** The along coordinate at each station, shared by every ribbon of the half. */
  v: number[];
}

/**
 * Quad strip between two paths, each with its own per-point height.
 *
 * Mapped along and across itself rather than projected from above, which is what a paving slab
 * needs: they are laid to the kerb, so their joints run with it and square to it. Taking the UV
 * from world X and Z instead laid the whole city's footways to one compass grid, so a corner's
 * slabs sat at whatever angle the street happened to make with north, and a footway following a
 * bend had its joints slide across it. On the straight runs the sweep already maps this way; this
 * is the same rule carried round the corners.
 *
 * Both axes stay in metres, so the joint pitch matches the roads either side. `u0` is each
 * station's distance out from the kerb line, so the four ribbons a corner is made of — kerb face,
 * kerb top, footway, verge — continue one mapping outwards instead of each restarting at zero.
 *
 * The width is measured in three dimensions, not two. A kerb face is 150 mm tall and leans back by
 * 20, so measured in plan it is 20 mm wide and its texture would be squeezed by a factor of seven;
 * the sweep measures across the cross-section the same way, for the same reason.
 *
 * ## Each edge is measured along itself
 *
 * The two edges of a ribbon round a corner are arcs of different length — the outer one is longer
 * by the width times the angle turned. One distance shared between them therefore has to be wrong
 * for one of them, and it was: the inner edge's length was used for both, so the outer edge's
 * paving was stretched by the ratio of the radii, a third longer on a six-metre corner. Measuring
 * each edge along its own path makes both true to the metre and the slabs come out wedge-shaped,
 * which is what a slab laid round a curve is.
 *
 * It also makes the four ribbons agree with each other. Each shares an edge with the next, and
 * with one distance per station that shared edge got the kerb's arc length in one ribbon and the
 * footway's in the other — so the joints stepped sideways at every ring boundary.
 */
function ribbon(
  gb: ReturnType<typeof bucket>,
  inner: Vec2[],
  innerY: number[],
  outer: Vec2[],
  outerY: number[],
  /**
   * The across and along coordinates at each station.
   *
   * <b>One along coordinate per station, shared by both edges of every ribbon, and that is the
   * point.</b> A line of constant V is a joint across the paving, and it can only run square to the
   * kerb if both ends of it sit at the same station. Measuring each edge along its own arc — which
   * is what makes each edge true to the metre — puts the two ends of that joint at different
   * stations, and every cross joint comes out sheared. A slab laid round a curve is a wedge: its
   * joints are radial and its outer end is longer, and the way to get that is one distance per
   * station rather than one per edge.
   *
   * It is the whole of a material's, not each ribbon's, for the same reason at a different scale:
   * the kerb strip and the footway strip share an edge, and a ribbon that measured its own inner arc
   * gave that shared edge the kerb's distance in one and the footway's in the other, so joints
   * stepped sideways at every ring boundary. Where the material changes there is no joint to keep
   * straight, so the verge gets its own — see where these are built.
   */
  rows: CornerRows,
  u0?: number[],
  /**
   * Whether this ribbon's cross joints have to come out straight, which is what splitting it across
   * its width buys. False for a surface with no pattern to keep straight, and for one whose two
   * edges are not offsets of a single path — see the calls, and `strips`.
   */
  straighten = false,
  /**
   * Whether these stations run against the path's own direction.
   *
   * A quad's winding is what decides which way its surface faces, and it is taken from the order
   * the stations arrive in. The second half of a corner is walked from its own gate back towards
   * the bisector, which is backwards along the path — so without this every reversed half faced the
   * ground. Caught by the roundabout's "faces every horizontal surface upward", which is the only
   * test in either language that looks; the differential corpus had both ports agreeing about
   * inside-out geometry, because both were.
   */
  flip = false,
): void {
  // <b>Split across its width until a joint across it comes out straight.</b>
  //
  // A line of constant V is a joint across the paving and it should be a straight radial line. The
  // mesh says so at every station — both ends of a station's edge carry the same V — but between
  // two stations the surface is a quad split into two triangles, and a straight line in the texture
  // is straight in *each* triangle rather than across the pair. In the triangle on one side of the
  // diagonal the joint runs parallel to the radius at one station; in the other, parallel to the
  // radius at the other. Those differ by exactly the turn between the two, so the joint arrives at
  // the middle of the pavement, bends by that angle, and leaves again — which reads as two joints
  // that do not line up, and is what was reported.
  //
  // It is a corner's fault and not a road's because it scales with the turn per station: a 50 m bend
  // stepping a metre at a time turns 1.1° and the kink is 13 mm, while a 6 m kerb radius over twelve
  // stations turns 7.5° and puts the middle of a 2.6 m joint 85 mm off the line between its ends.
  // Measured at 5.5 to 11.8 cm across the profiles and radii in the test.
  //
  // Subdividing across the width is the cure, and it is free of everything else: the strips are
  // linear interpolations of two rings whose surface between them was already a straight line, so
  // the geometry is identical to the millimetre and only the tessellation changes. One 85 mm bow
  // becomes five 17 mm ones, which is a sawtooth nobody can see. Subdividing *along* the arc instead
  // would cost the same triangles and move the corner's outline, which is load-bearing for the holes
  // and folds it took four rounds to close.
  // <b>How far from a rectangle its worst quad is</b>, which is the whole of what makes a joint
  // bend: the difference between what the two edges advance over one station. On an arc that is the
  // width times the turn, and on a taper it is how much the ribbon widened — one number covers both,
  // and it is why this is measured here rather than handed down from the kerb's own turn. A straight
  // ribbon of constant width reads zero and is left alone, which is every road.
  let mismatch = 0;
  for (let i = 1; i < inner.length; i++) {
    const along = Math.hypot(
      inner[i].x - inner[i - 1].x,
      innerY[i] - innerY[i - 1],
      inner[i].z - inner[i - 1].z,
    );
    const across = Math.hypot(
      outer[i].x - outer[i - 1].x,
      outerY[i] - outerY[i - 1],
      outer[i].z - outer[i - 1].z,
    );
    mismatch = Math.max(mismatch, Math.abs(along - across));
  }
  // <b>Rows that cross are laid as the strip's outline instead.</b> Where one edge stands still or
  // runs backwards while the other runs on — a footway whose back edge is the block's corner, lofted
  // along a boundary that barely moves while the kerb turns — consecutive rows cross, every quad
  // between them is a bowtie, and its two triangles lie over the next quad's: half a square metre of
  // footway laid twice at a corner whose side road has no pavement. The strip itself is still one
  // simple shape, its two edges and the rows at its ends, so it is laid as that, from the very same
  // vertices.
  //
  // And where the back edge runs back past the strip's first row — the block's corner lies behind
  // the gate it leaves from — the outline crosses that row too. All of the strip that is its own
  // lies between its two end rows, and what is past the first is the road's own footway, which
  // `yieldToArms` would take back anyway, so the outline is cut to between them first.
  let crossing = false;
  for (let i = 1; i < inner.length && !crossing; i++) {
    crossing = properCrossing(inner[i - 1], outer[i - 1], inner[i], outer[i]) !== null;
  }
  const n = inner.length;
  const asOutline = crossing && n >= 3;
  const spans = straighten && !asOutline ? strips(mismatch) : 1;
  const innerIds: number[] = [];
  const outerIds: number[] = [];

  let prev: number[] = [];

  for (let i = 0; i < inner.length; i++) {
    // Across the strip, in metres of surface travelled.
    const ax = outer[i].x - inner[i].x;
    const ay = outerY[i] - innerY[i];
    const az = outer[i].z - inner[i].z;
    const width = Math.hypot(ax, ay, az);
    const out = u0?.[i] ?? 0;

    // The texture tangent is the direction in which U *increases*, which is outward only on the
    // halves whose seam is on their road's right. The road's own coordinate counts up from the
    // spline's left edge, so on the other half U counts down as the surface goes outward and the
    // tangent points the other way.
    //
    // This is not a UV fault and no amount of looking at UVs finds it: the coordinates were right
    // and the frame the renderer lights them through was mirrored, on exactly half of every corner,
    // with the change falling at the bisector. A mirrored tangent turns a normal map inside out —
    // grooves light as ridges — so one side of a street looked wrong and the other did not, and the
    // seam between them sat in the middle of the turn.
    //
    // One tangent for the whole station: every strip of it lies on the same straight line across
    // the surface, so they share a direction.
    const uSign = rows.uSign[i];
    const sign = width > 1e-9 && uSign < 0 ? -1 : 1;
    const tx = width > 1e-9 ? (ax / width) * sign : 1;
    const ty = width > 1e-9 ? (ay / width) * sign : 0;
    const tz = width > 1e-9 ? (az / width) * sign : 0;

    const here: number[] = [];
    for (let k = 0; k <= spans; k++) {
      const t = k / spans;
      here.push(
        gb.vertex(
          inner[i].x + ax * t,
          innerY[i] + ay * t,
          inner[i].z + az * t,
          rows.u[i] + uSign * (out + width * t),
          rows.v[i],
          tx,
          ty,
          tz,
          1,
        ),
      );
    }

    innerIds.push(here[0]);
    outerIds.push(here[spans]);
    if (i > 0 && !asOutline) {
      for (let k = 0; k < spans; k++) {
        if (flip) gb.quad(here[k], prev[k], prev[k + 1], here[k + 1]);
        else gb.quad(prev[k], here[k], here[k + 1], prev[k + 1]);
      }
    }
    prev = here;
  }

  if (asOutline) {
    let outline: { at: Vec2; id: number }[] = [
      ...inner.map((at, i) => ({ at, id: innerIds[i] })),
      ...outer.map((at, i) => ({ at, id: outerIds[i] })).reverse(),
    ];
    // Cut to the side of each end row its own next station is on.
    for (const [a, b, toward] of [
      [inner[0], outer[0], inner[1]],
      [inner[n - 1], outer[n - 1], inner[n - 2]],
    ] as const) {
      const side = (q: Vec2) => (b.x - a.x) * (q.z - a.z) - (b.z - a.z) * (q.x - a.x);
      const own = Math.sign(side(toward));
      if (own === 0) continue;
      const kept: { at: Vec2; id: number }[] = [];
      for (let k = 0; k < outline.length; k++) {
        const p = outline[k];
        const q = outline[(k + 1) % outline.length];
        // Points on the row itself are kept: the row is the strip's own edge.
        const sp = side(p.at) * own;
        const sq = side(q.at) * own;
        if (sp >= -1e-9) kept.push(p);
        if ((sp >= -1e-9) !== (sq >= -1e-9) && Math.abs(sp - sq) > 1e-12) {
          const t = sp / (sp - sq);
          kept.push({ at: add2(p.at, scale2(sub2(q.at, p.at), t)), id: vertexBetween(gb, p.id, q.id, t) });
        }
      }
      outline = kept;
    }
    outline = withoutSpikes(outline);
    if (outline.length < 3 || !simpleOutline(outline.map((q) => q.at))) {
      // Not one simple shape even then: laid station to station as it always was, which is a
      // surface with a fold in it rather than a hole.
      for (let i = 1; i < n; i++) {
        if (flip) gb.quad(innerIds[i], innerIds[i - 1], outerIds[i - 1], outerIds[i]);
        else gb.quad(innerIds[i - 1], innerIds[i], outerIds[i], outerIds[i - 1]);
      }
    } else {
      const tris = ShapeUtils.triangulateShape(outline.map((q) => new Vector2(q.at.x, q.at.z)), []);
      for (const [a, b, c] of tris) {
        const pa = outline[a].at;
        const pb = outline[b].at;
        const pc = outline[c].at;
        // Wound to face up, as every quad of a ribbon is.
        if ((pb.x - pa.x) * (pc.z - pa.z) - (pb.z - pa.z) * (pc.x - pa.x) > 0) {
          gb.triangle(outline[a].id, outline[c].id, outline[b].id);
        } else {
          gb.triangle(outline[a].id, outline[b].id, outline[c].id);
        }
      }
    }
  }
}

/** A vertex this far from one to another, with every attribute carried along with it. */
function vertexBetween(gb: ReturnType<typeof bucket>, a: number, b: number, t: number): number {
  const p = gb.positions;
  const uv = gb.uvs;
  const tf = gb.tangentFrames;
  const at = (arr: readonly number[], stride: number, k: number) =>
    arr[a * stride + k] + (arr[b * stride + k] - arr[a * stride + k]) * t;
  return gb.vertex(at(p, 3, 0), at(p, 3, 1), at(p, 3, 2), at(uv, 2, 0), at(uv, 2, 1), at(tf, 4, 0), at(tf, 4, 1), at(tf, 4, 2), at(tf, 4, 3));
}

/** An outline with no repeated points and no spike of no width running out and straight back. */
function withoutSpikes<T extends { at: Vec2 }>(points: T[]): T[] {
  const kept = points.slice();
  for (let k = 0; kept.length >= 3 && k < kept.length; ) {
    const a = kept[(k + kept.length - 1) % kept.length].at;
    const b = kept[k].at;
    const c = kept[(k + 1) % kept.length].at;
    const ab = sub2(b, a);
    const bc = sub2(c, b);
    const turn = ab.x * bc.z - ab.z * bc.x;
    const back = Math.abs(turn) <= 1e-7 * Math.hypot(ab.x, ab.z) * Math.hypot(bc.x, bc.z) && dot2(ab, bc) <= 0;
    if (dist2(a, b) <= 1e-9 || back) {
      kept.splice(k, 1);
      k = Math.max(0, k - 1);
    } else {
      k += 1;
    }
  }
  return kept;
}

/**
 * How far a joint across the paving may stray from the straight line between its ends, m.
 *
 * Twenty millimetres over a pavement two or three metres wide is under a per cent, which is below
 * what anyone picks out of a slab pattern; the eighty-five it replaces is six per cent of a slab and
 * was reported from a screenshot.
 */
const JOINT_TOLERANCE = 0.02;

/**
 * The most strips one ribbon is worth splitting into.
 *
 * The count needed grows with the turn per station, which grows without bound as a corner tightens —
 * a 1 m radius turns 22° a station — and a corner that tight has bigger problems than its paving.
 * Eight holds the bow under 30 mm there and costs nothing at the radii anyone builds, where four or
 * five is the answer.
 */
const MAX_STRIPS = 8;

/**
 * Strips to split a ribbon into, from how far its worst quad is from a rectangle.
 *
 * The sag in the middle of a joint is about a quarter of that mismatch — two straight segments
 * meeting where the diagonal crosses — so dividing the width divides the sag. Sized off the worst
 * quad, because every station gets the same count: a ribbon whose strips changed part-way along
 * would have a crack where the count changed.
 */
function strips(mismatch: number): number {
  if (mismatch <= 0) return 1;
  return clamp(Math.ceil(mismatch / (4 * JOINT_TOLERANCE)), 1, MAX_STRIPS);
}

// ---------------------------------------------------------------------------
// Crossings
// ---------------------------------------------------------------------------

function emitCrossings(
  junction: Junction,
  network: RoadNetwork,
  buckets: GeoBuckets,
  options: { stopLine: boolean },
): void {
  const { crosswalks } = network.settings.junction;
  const stopLines = network.settings.junction.stopLines && options.stopLine;
  if (!crosswalks && !stopLines) return;

  for (const arm of junction.arms) {
    // The bars follow the arm's own switch; the stop line does not. A stop line
    // is where the traffic waits, which is a fact about the signal and not about
    // whether anybody walks over the road there — taking the crossing off an arm
    // must not leave its drivers with nothing to stop at.
    const bars = crosswalks && arm.crossing;
    // Except on the major road of a priority junction, where there is nothing to
    // wait for and nothing is painted. That is not a saving of a few triangles:
    // a line across a trunk road is the one thing on the ground that says stop,
    // and a driver on a road that yields to nothing must not be given one. The
    // minor arm keeps its line, which is what it gives way at.
    const line = stopLines && !arm.priority;
    if (!bars && !line) continue;

    // Where the crossing goes is `crossings.ts`'s answer, not this file's: the
    // walk network is baked from the same call, and paint that disagrees with
    // where pedestrians step out is two derivations of one fact.
    const at = crossingOn(junction, arm);

    _origin.set(at.centre.x, at.y, at.centre.z);
    _forward.set(at.inward.x, 0, at.inward.z);
    _right.set(at.across.x, 0, at.across.z);

    buildCrosswalk(_origin, _forward, _right, at.toRight, at.toLeft, buckets, {
      bars,
      // Only the lanes coming in. The other half of the arm is traffic leaving
      // the junction, and a line across it would be telling them to stop on
      // their way out.
      stopLine: line
        ? approachHalf(at.toLeft, at.toRight, network.settings.drivingSide)
        : undefined,
      y: at.y,
    });
  }
}

const _origin = new Vector3();
const _forward = new Vector3();
const _right = new Vector3();
