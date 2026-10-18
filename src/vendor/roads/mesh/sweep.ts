import { ShapeUtils, Vector2, Vector3 } from 'three';
import {
  EDGE_SLOT_LEFT,
  EDGE_SLOT_RIGHT,
  GRADE_DROP,
  type CrossSection,
  type SectionStrip,
} from '../model/Profile';
import { bucket, type GeoBuckets } from './GeoBuilder';
import { localToWorld, type Frame } from './frames';
import { wrapAngle } from '../core/xz';

export interface SweepOptions {
  groundY: number;
  /** Extra offset applied along the frame's up axis; used for overlay passes. */
  lift?: number;
  /** How round the outside of a corner is; see `squareOff`. Defaults to fully round. */
  bendRoundness?: number;
  /**
   * Sweep the way it was done before slots that carry nothing were left out — every strip on its
   * own, over every station that carries it, collapsed or not. The surface is the same either way;
   * this is what the tests compare it against.
   */
  keepEverySlot?: boolean;
}

/**
 * Sweep a per-frame cross-section along a run of frames into the shared
 * material buckets.
 *
 * Each strip is emitted as its own vertex run. That costs a little duplication
 * along strip boundaries and buys two things: hard normals exactly where the
 * road needs them (the curb lip, every material change) and smooth normals
 * everywhere along the direction of travel, without any explicit smoothing
 * groups.
 *
 * Strips that only exist for the fixed slot layout — the twelve across a
 * carriageway, on a road that is one plane across — are merged into one first,
 * wherever doing so leaves the surface where it was. See `widen`.
 *
 * ## A strip is emitted over the frames that carry it, not over all of them
 *
 * Almost every feature that can be switched off is expressed by *collapsing* a
 * strip — the vertices coincide, this notices, and nothing is emitted — which is
 * what lets two sections blend as a straight per-vertex lerp. The verge is the
 * exception: its outer vertex sits on the ground rather than at a height above
 * the road, so narrowing it to nothing leaves the skirt standing up as a
 * vertical curtain rather than removing it, and switching it off has to drop its
 * strips from the list instead.
 *
 * Two sections of one road can therefore disagree about which strips exist, and
 * this used to read the list once from the first frame and apply it to the whole
 * length: a verge on the first half put grass down the entire road, and a verge
 * on the second half put none anywhere.
 *
 * So the list swept is the union across the frames, and each strip is emitted
 * over each unbroken stretch of frames that carries it. A strip present
 * throughout — which is every strip of every road whose sections agree — is one
 * run exactly as before, so this adds no seam where there was none, and the union
 * for that case is the first frame's own list in its own order, so the vertices
 * come out numbered identically. That last part is what the corpus checks: every
 * recorded buffer in every corpus was unchanged by this, which for a stage
 * compared vertex by vertex and index by index is the strongest statement
 * available that nothing but the disagreeing case moved.
 */
export function sweep(
  frames: Frame[],
  sections: CrossSection[],
  buckets: GeoBuckets,
  opts: SweepOptions,
): void {
  if (frames.length < 2 || sections.length !== frames.length) return;

  // Grade sits a fixed step below the road's reference height so the grass
  // plane can never surface through a cambered carriageway.
  const groundRef = { y: opts.groundY - GRADE_DROP };
  const lift = opts.lift ?? 0;

  const laid = layOut(frames, sections, groundRef, lift, opts.bendRoundness ?? 1);

  // Stations that carry nothing are left out first, along the road as the slots are across it.
  // See `straightStations`.
  if (!opts.keepEverySlot) {
    const keep = straightStations(
      [
        ...laid.points,
        // The soffit, which hangs from the edges by a depth of its own.
        laid.points[EDGE_SLOT_LEFT].map((p, i) => new Vector3(p.x, p.y - sections[i].underside, p.z)),
      ],
      frames.map((f) => f.distance),
      sections[0].verts.map((_, slot) => sections.map((sec) => sec.verts[slot].uv)),
      (i) =>
        !sameStrips(sections[i].strips, sections[Math.max(0, i - 1)].strips) ||
        !sameStrips(sections[i].strips, sections[Math.min(sections.length - 1, i + 1)].strips) ||
        laid.trimmed.some(
          (moved) => moved !== NONE && (moved[i] || moved[i - 1] || moved[i + 1]),
        ),
    );
    if (keep.some((k) => !k)) {
      frames = frames.filter((_, i) => keep[i]);
      sections = sections.filter((_, i) => keep[i]);
      laid.points = laid.points.map((curve) => curve.filter((_, i) => keep[i]));
      laid.trimmed = laid.trimmed.map((moved) => (moved === NONE ? NONE : moved.filter((_, i) => keep[i])));
    }
  }

  const strips = stripsAcross(sections);
  // Stretches already paved as part of a wider strip to their left, keyed by strip and first
  // frame. See `widen`.
  const absorbed = new Set<number>();

  for (let k = 0; k < strips.length; k++) {
    const strip = strips[k];
    const carriesAt = carrier(sections, strip);

    let at = 0;
    while (at < frames.length) {
      if (!carriesAt(at)) {
        at += 1;
        continue;
      }

      let last = at;
      while (last + 1 < frames.length && carriesAt(last + 1)) last += 1;

      // One frame is a line, not a surface, and a stretch collapsed for its whole length is
      // the feature being switched off the ordinary way.
      if (last > at && !absorbed.has(k * frames.length + at)) {
        const pieces = opts.keepEverySlot
          ? [[strip.a, strip.b]]
          : widen(strips, k, sections, laid, at, last, absorbed);
        for (const through of pieces) {
          const piece = { a: through[0], b: through[through.length - 1], mat: strip.mat };
          if (isStripCollapsed(sections, piece.a, piece.b, at, last)) continue;
          if (opts.keepEverySlot) emitStrip(frames, sections, laid, piece, at, last, buckets);
          else if (through.length === 2) emitOpen(frames, sections, laid, piece, at, last, buckets);
          else emitMerged(frames, sections, laid, through, strip.mat, at, last, buckets);
        }
      }

      at = last + 1;
    }
  }

  emitUnderside(frames, sections, laid, buckets);
}

/**
 * Which stations of a run carry anything: false for one that lies, within a millimetre, where the
 * straight run between the stations either side of it would put it.
 *
 * ## Why
 *
 * A spline is sampled by a length budget as well as a turning one, so a straight road still has a
 * station every few metres, and every one of them is a row of vertices across the whole section.
 * Where the road is straight and its grade and camber change evenly, those rows are points on the
 * straight lines between their neighbours and the quads either side of them are one quad cut in
 * two. A city of curves has few such stretches; a grid of straight streets is mostly them.
 *
 * ## What is checked
 *
 * Every curve — each slot's laid-out point, and the soffit under the edges — and every scalar —
 * each slot's across-surface U — at every station in between must be where interpolating by
 * distance along the road would put it, within a millimetre. Interpolating by distance rather
 * than by position is what makes the texture's V, which is that distance, come out right too.
 * A run is never longer than `MAX_STATION_RUN`, and `forced` names stations that stay whatever
 * they hold: the two ends, which links and junctions are built against, and any where the
 * section's strips change or a tight bend was trimmed.
 */
export function straightStations(
  curves: Vector3[][],
  distance: number[],
  scalars: number[][],
  forced: (i: number) => boolean,
  tolerance = STATION_TOLERANCE,
): boolean[] {
  const n = distance.length;
  const keep: boolean[] = new Array(n).fill(false);
  if (n === 0) return keep;
  keep[0] = true;
  keep[n - 1] = true;

  const between = (k: number, j: number, m: number): boolean => {
    const span = distance[j] - distance[k];
    if (span < 1e-9) return false;
    const t = (distance[m] - distance[k]) / span;
    for (const c of curves) {
      const a = c[k];
      const b = c[j];
      const p = c[m];
      const dx = a.x + (b.x - a.x) * t - p.x;
      const dy = a.y + (b.y - a.y) * t - p.y;
      const dz = a.z + (b.z - a.z) * t - p.z;
      if (dx * dx + dy * dy + dz * dz > tolerance * tolerance) return false;
    }
    for (const sc of scalars) {
      if (Math.abs(sc[k] + (sc[j] - sc[k]) * t - sc[m]) > tolerance) return false;
    }
    return true;
  };

  let anchor = 0;
  let j = 1;
  while (j < n - 1) {
    if (forced(j)) {
      keep[j] = true;
      anchor = j;
      j += 1;
      continue;
    }
    // Can the run from the anchor reach the station after this one, carrying every station between?
    const next = j + 1;
    let fits = distance[next] - distance[anchor] <= MAX_STATION_RUN;
    for (let m = anchor + 1; m < next && fits; m++) fits = between(anchor, next, m);
    if (fits) {
      j = next;
      continue;
    }
    keep[j] = true;
    anchor = j;
    j += 1;
  }
  return keep;
}

/** How far off its neighbours' straight line a station may sit and still be left out: a millimetre. */
const STATION_TOLERANCE = 1e-3;

/**
 * The longest a run between two kept stations may be, in metres.
 *
 * A straight road could otherwise be one quad end to end, and a triangle a few hundred metres long
 * and a few wide is a sliver to everything downstream — culling, shadows, the precision of whatever
 * interpolates across it. Fifty metres keeps a grid street to two or three rows.
 */
// SWING: 5 m, not 50: the game cuts the paving into a 2.5 m grid before bending it onto the 700 m
// sphere (a 50 m chord would sag 45 cm); quads two cells long grid cleanly, and the fan the sweep lays
// over a road's end station stays as short as one step.
let MAX_STATION_RUN = 5;

/**
 * SWING: set the longest station run (metres) for the builds that follow, returning the previous
 * one: the game's coarse build of its roads for distant views runs longer stations.
 */
export function setMaxStationRun(metres: number): number {
  const previous = MAX_STATION_RUN;
  MAX_STATION_RUN = metres;
  return previous;
}

/**
 * Close the road off underneath, turning the swept ribbon into a slab.
 *
 * ## What it is for
 *
 * A road that is not lying on the ground — a bridge deck, a flyover, a road over a void in a level
 * built around it — is a surface with no thickness, and from below it is either invisible or inside
 * out. So `underside` on the profile hangs a soffit under the paved width and closes the two sides.
 *
 * ## Hung from the laid-out edges, not from the section
 *
 * The width comes from where the outermost paved slots *ended up*, which is what makes a slab follow
 * a corner: those points have already been trimmed where the offsets folded and pulled about by the
 * roundness setting, so the soffit is the same outline as the surface above it rather than a second
 * guess at it. Constant thickness, straight down, so the sides come out exactly as tall as the number
 * somebody typed.
 *
 * ## Three ribbons, and their facings
 *
 * The soffit faces down and the two fascias face out, which is the opposite of everything else here
 * and the reason each is wound deliberately rather than by copying the loop above. Getting one
 * backwards is invisible from the top and obvious from underneath, which is the worst way round for a
 * mistake to be — so `facesEverySlabSurfaceOutward` checks all three.
 *
 * A stretch under a millimetre thick is not emitted: a blend from a slab to a plain road passes
 * through every thickness on its way to zero, and a soffit a hair under the surface is worse than no
 * soffit at all.
 */
function emitUnderside(
  frames: Frame[],
  sections: CrossSection[],
  laid: Laid,
  buckets: GeoBuckets,
): void {
  const left = laid.points[EDGE_SLOT_LEFT];
  const right = laid.points[EDGE_SLOT_RIGHT];

  let at = 0;
  while (at < frames.length) {
    if (sections[at].underside < 1e-3) {
      at += 1;
      continue;
    }
    let last = at;
    while (last + 1 < frames.length && sections[last + 1].underside >= 1e-3) last += 1;
    if (last > at) slab(frames, sections, left, right, at, last, buckets);
    at = last + 1;
  }
}

/** One unbroken run of slab: a soffit and the two sides of it. */
function slab(
  frames: Frame[],
  sections: CrossSection[],
  left: Vector3[],
  right: Vector3[],
  from: number,
  to: number,
  buckets: GeoBuckets,
): void {
  const gb = bucket(buckets, 'concrete');
  const down = (p: Vector3, i: number): Vector3 =>
    new Vector3(p.x, p.y - sections[i].underside, p.z);

  // The soffit, wound the other way round from a road surface so it faces the ground rather than
  // the sky. U carries on across from the top edge's own mapping, so a texture does not restart.
  let prevA = -1;
  let prevB = -1;
  for (let i = from; i <= to; i++) {
    const a = down(left[i], i);
    const b = down(right[i], i);
    const ia = gb.vertex(a.x, a.y, a.z, sections[i].verts[EDGE_SLOT_LEFT].uv, frames[i].distance);
    const ib = gb.vertex(b.x, b.y, b.z, sections[i].verts[EDGE_SLOT_RIGHT].uv, frames[i].distance);
    if (i > from) gb.quad(prevB, prevA, ia, ib);
    prevA = ia;
    prevB = ib;
  }

  // The two sides. Each is a vertical ribbon between the top edge and the soffit's, and the winding
  // is mirrored between them because "outward" is opposite on the two sides of a road.
  fascia(frames, sections, left, from, to, true, gb, down);
  fascia(frames, sections, right, from, to, false, gb, down);
}

/** One side of the slab, top edge down to soffit edge, facing away from the road. */
function fascia(
  frames: Frame[],
  sections: CrossSection[],
  edge: Vector3[],
  from: number,
  to: number,
  isLeft: boolean,
  gb: ReturnType<typeof bucket>,
  down: (p: Vector3, i: number) => Vector3,
): void {
  let prevTop = -1;
  let prevLow = -1;
  for (let i = from; i <= to; i++) {
    const top = edge[i];
    const low = down(top, i);
    // V along the road as everywhere else; U is the fall down the face, from the top edge's own
    // across-surface coordinate, so the fascia continues the section's mapping over the edge.
    const uv = sections[i].verts[isLeft ? EDGE_SLOT_LEFT : EDGE_SLOT_RIGHT].uv;
    const it = gb.vertex(top.x, top.y, top.z, uv, frames[i].distance);
    const il = gb.vertex(low.x, low.y, low.z, uv + sections[i].underside, frames[i].distance);
    if (i > from) {
      if (isLeft) gb.quad(prevLow, prevTop, it, il);
      else gb.quad(prevTop, prevLow, il, it);
    }
    prevTop = it;
    prevLow = il;
  }
}

/**
 * Where every vertex of every station actually goes, with a bend too tight for the cross-section
 * trimmed rather than swept.
 *
 * ## The problem this solves
 *
 * A vertex at lateral offset d, swept round a bend of radius r on the inside, traces a curve of
 * radius r − d. Past d = r that curve runs backwards: the surface folds through itself. Measured on
 * a right-angle turn with 8 m between the corner knots, the fold left 64 m² of ground covered twice.
 *
 * ## Why it is trimmed rather than narrowed
 *
 * Pulling the offsets in until they fit — which is what this did before — trades the fold for a
 * taper: the limit has to relax gradually or the surface creases, so the pavement is visibly
 * narrowing for fifteen metres of otherwise straight road either side of the bend. That taper is
 * what a bend like this looks wrong *as*, and no rate removes it, because a lateral offset on a
 * station's own normal cannot express the answer. The answer is the same one a 2D offset gives: the
 * curve stops where it meets itself, and the two straight parts join at a mitre. That point does not
 * lie on any station's normal — projecting it back onto one folds the surface again, 16 reversals on
 * the same corner — so it is stored as a world position here instead.
 *
 * So each slot's offset curve is trimmed at its own self-intersection, which leaves the stations
 * inside the fold sharing one point in plan. Every slot keeps its own y: on a graded road the mitre
 * spans a few centimetres of fall, and collapsing that too would open a crack against the quads
 * either side.
 *
 * ## The hole trimming leaves, and who fills it
 *
 * Two slots either side of a strip trim to *different* points, so lofting station to station leaves
 * the wedge between those two points unpaved — a notch in the pavement exactly at the corner. That
 * is why `emitStrip` fills a trimmed stretch as a polygon rather than as quads.
 *
 * ## Cost
 *
 * Nothing folds on any road in the corpus, and the common case has to stay cheap: a slot is only
 * scanned for crossings when it reaches further than the tightest bend the road makes, which is
 * one comparison per slot against a pair of numbers walked out once for the whole road — see
 * `bendsOf`.
 */
function layOut(
  frames: Frame[],
  sections: CrossSection[],
  groundRef: { y: number },
  lift: number,
  roundness: number,
): Laid {
  const slots = sections[0].verts.length;
  const points: Vector3[][] = new Array(slots);
  const trimmed: boolean[][] = new Array(slots);
  const corners = roundness >= 1 ? [] : cornerSpans(frames, sections);
  const bends = bendsOf(frames);

  for (let slot = 0; slot < slots; slot++) {
    const curve: Vector3[] = new Array(frames.length);
    let reachRight = 0;
    let reachLeft = 0;
    for (let i = 0; i < frames.length; i++) {
      const v = sections[i].verts[slot];
      curve[i] = localToWorld(
        frames[i],
        v.l,
        v.h + lift,
        new Vector3(),
        v.ground ? groundRef : undefined,
      );
      if (v.l > reachRight) reachRight = v.l;
      if (-v.l > reachLeft) reachLeft = -v.l;
    }
    points[slot] = curve;
    trimmed[slot] = bends.canFold(reachRight, reachLeft)
      ? trimSelfCrossings(curve, frames)
      : NONE;
    squareOff(curve, frames, sections[0].verts[slot].l, corners, roundness, trimmed[slot]);
  }

  return { points, trimmed };
}

/** Per-station world positions of every slot, and which of them a trim moved. */
interface Laid {
  points: Vector3[][];
  trimmed: boolean[][];
}

/** Shared by every slot that cannot fold, which is nearly all of them. */
export const NONE: boolean[] = [];

/** The tightest bend each way along a run of frames, and the fold test that reads it. */
export interface Bends {
  /**
   * Whether an offset reaching this far either side could turn inside out anywhere.
   *
   * A hair under one rather than one exactly: the radius is a step's own turn over its own run,
   * which on a coarsely sampled bend reads a little looser than the curve is.
   */
  canFold(reachRight: number, reachLeft: number): boolean;
}

/**
 * The tightest bend each way along a run of frames.
 *
 * ## Why this is one call and not one per slot
 *
 * Whether an offset can fold is a comparison between how far it reaches and how tightly the road
 * turns, and the second half of that is the same for all twenty-one slots. Asked per slot — which it
 * was — the walk over every step, with two `atan2` apiece, ran twenty-one times per road and ran in
 * full even on a dead straight one, because "no turn here" is only known after looking. On a
 * sixteen-by-sixteen grid of straight roads that was two thirds of the entire sweep: 255 ms of 340.
 * Worked out once and asked as one comparison per slot, the same sweep is 88 ms.
 *
 * The radius kept is the *tightest* anywhere on the run and the reach compared against it is the
 * *widest* anywhere on the slot, so this says "somewhere on this road something might fold" rather
 * than "it folds at station 12". That is deliberately more willing to say yes than the per-station
 * question was: saying yes costs a scan for crossings that finds none, and saying no wrongly would
 * leave a fold in the mesh.
 */
export function bendsOf(frames: Frame[]): Bends {
  let right = Infinity;
  let left = Infinity;

  for (let i = 1; i < frames.length; i++) {
    const before = frames[i - 1];
    const after = frames[i];
    let turn =
      Math.atan2(after.tangent.z, after.tangent.x) - Math.atan2(before.tangent.z, before.tangent.x);
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const run = after.distance - before.distance;
    if (run <= 1e-6 || Math.abs(turn) < 1e-9) continue;

    // Only the inside of the bend can fold, and positive turn is toward the road's own right.
    const radius = run / Math.abs(turn);
    if (turn > 0) {
      if (radius < right) right = radius;
    } else if (radius < left) {
      left = radius;
    }
  }

  return {
    canFold: (reachRight, reachLeft) => reachRight > right * 0.95 || reachLeft > left * 0.95,
  };
}

/**
 * Collapse every loop the curve makes onto the point where it crosses itself, in plan.
 *
 * Returns which stations were moved. Each moved station keeps its own height, so only x and z are
 * shared — see the note in `layOut`.
 *
 * ## The loop that never closes
 *
 * A crossing is the ordinary shape of a fold: the curve leaves, turns inside out and comes back over
 * itself. It is not the only one. On a road that is *all* bend — a quarter circle 21 m long with a
 * 3.3 m radius, which is what a right-angle turn drawn with 10 m legs is — the verge's offset curve
 * inverts in the middle and runs backwards to the end of the road without ever meeting itself again.
 * There is no crossing to find, and trimming crossings alone left 14.6 m² of that road covered
 * twice.
 *
 * So anything still running against the direction of travel afterwards is collapsed onto the last
 * point that was going the right way. That is not a mitre and does not claim to be — it is the cusp,
 * held until the curve is going forwards again — but it is monotonic, which is the property that
 * makes a swept surface not overlap itself.
 *
 * Exported because a stripe of paint is an offset curve too, and needs the same treatment for the
 * same reason: see `stripeContinuous`.
 */
export function trimSelfCrossings(curve: Vector3[], frames: Frame[]): boolean[] {
  const moved: boolean[] = new Array(curve.length).fill(false);
  for (let i = 0; i + 3 < curve.length; i++) {
    for (let j = curve.length - 2; j > i + 1; j--) {
      const at = crossingOf(curve[i], curve[i + 1], curve[j], curve[j + 1]);
      if (!at) continue;
      for (let k = i + 1; k <= j; k++) {
        curve[k].x = at.x;
        curve[k].z = at.y;
        moved[k] = true;
      }
      i = j;
      break;
    }
  }

  for (let i = 1; i < curve.length; i++) {
    const step = _step.subVectors(curve[i], curve[i - 1]);
    if (step.x * frames[i].tangent.x + step.z * frames[i].tangent.z >= 0) continue;
    curve[i].x = curve[i - 1].x;
    curve[i].z = curve[i - 1].z;
    moved[i] = true;
    moved[i - 1] = true;
  }
  return moved;
}

/**
 * Whether a closed ring is free of self-crossings, so that triangulating it is meaningful.
 *
 * Quadratic in the ring's length, which is affordable because only a trimmed stretch is ever asked —
 * a few stations of one strip of one road that turns tighter than it is wide.
 */
function isSimple(ring: { at: Vector3 }[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // shares the closing vertex
      // Touching counts, not only crossing. Consecutive repeats are deduped as the ring is built,
      // but two *different* edges can be trimmed to the same point — the kerb's two slots are 20 mm
      // apart and mitre together — and a contour that visits one point twice is one earcut fills
      // with overlapping triangles rather than refusing.
      if (Math.abs(a.at.x - ring[j].at.x) < 1e-5 && Math.abs(a.at.z - ring[j].at.z) < 1e-5) {
        return false;
      }
      if (crossingOf(a.at, b.at, ring[j].at, ring[(j + 1) % n].at)) return false;
    }
  }
  return true;
}

/**
 * A stretch of road that turns tighter than its cross-section is wide.
 *
 * `turn` carries the direction, so the two sides can be told apart: positive means the bend goes
 * toward the road's own right, so the inside is at positive lateral offsets and the outside at
 * negative ones. Which matters because the two want opposite treatment — the inside is trimmed to a
 * mitre because it has folded, and the outside is where `squareOff` has anything to do.
 */
export interface CornerSpan {
  from: number;
  to: number;
  turn: number;
}

/**
 * Every corner along a run of frames.
 *
 * The test is the fold condition: a vertex at lateral d on the inside of a bend of radius r traces a
 * curve of radius r − d, so a station is part of a corner when the section reaches further than the
 * bend it sits in. Computed from the frames and sections alone, rather than from the trim's own
 * bookkeeping, because the paint needs the same answer and does not go through the trim.
 */
export function cornerSpans(frames: Frame[], sections: CrossSection[]): CornerSpan[] {
  const spans: CornerSpan[] = [];
  let open: CornerSpan | null = null;

  for (let i = 1; i < frames.length; i++) {
    const before = frames[i - 1];
    const after = frames[i];
    const turn = wrapAngle(
      Math.atan2(after.tangent.z, after.tangent.x) - Math.atan2(before.tangent.z, before.tangent.x),
    );
    const run = after.distance - before.distance;
    let cornered = false;
    if (run > 1e-6 && Math.abs(turn) > 1e-9) {
      const radius = run / Math.abs(turn);
      let reach = 0;
      for (const vert of sections[i].verts) reach = Math.max(reach, turn > 0 ? vert.l : -vert.l);
      cornered = reach > radius;
    }

    if (!cornered) {
      open = null;
      continue;
    }
    if (open && open.to >= i - 1 && Math.sign(open.turn) === Math.sign(turn)) {
      open.to = i;
      continue;
    }
    open = { from: i - 1, to: i, turn };
    spans.push(open);
  }

  // Grown outward to the whole bend, not only the part of it that folded.
  //
  // What is being looked for is the pair of straight bits the corner sits between, because they are
  // what a mitre is the intersection *of*. Stopping at the fold gives two tangents that are still
  // half turned toward each other, and lines that shallow meet much further out — measured on a
  // right-angle turn, a squared corner reached 20.2 m from the corner instead of the 14.6 m the two
  // legs actually cross at. A road that is bend from end to end has no straight bits to mitre, and
  // `squareOff` leaves it alone.
  for (const span of spans) {
    while (span.from > 0 && turning(frames, span.from)) span.from -= 1;
    while (span.to + 1 < frames.length && turning(frames, span.to + 1)) span.to += 1;
  }

  return spans;
}

/** Whether the step ending at `i` turns at all, as against running straight. */
function turning(frames: Frame[], i: number): boolean {
  const turn = wrapAngle(
    Math.atan2(frames[i].tangent.z, frames[i].tangent.x) -
      Math.atan2(frames[i - 1].tangent.z, frames[i - 1].tangent.x),
  );
  return Math.abs(turn) > 1e-4;
}

/**
 * Pull the outside of a corner toward the point where its two straight parts would meet.
 *
 * ## What the number means
 *
 * One is the swept curve, untouched: the outer edge follows the bend round, which is the roundest it
 * can be. Zero puts every station of the corner on the mitre — the intersection of the offset lines
 * either side of it — so the outside of the road comes to a point and the corner is square. In
 * between is a rounded square, and the knob reads the way somebody asked for it: "zero is fully
 * square, and turning it up makes it rounder".
 *
 * ## The outside only
 *
 * The inside of a tight bend is already a mitre, because it folded and was trimmed. Squaring off the
 * *inside* would do the opposite of what it does outside: for an offset nearer the centreline than
 * the radius, the mitre sits closer to the corner than the arc does, so the road would narrow there —
 * which is the taper this construction exists to get rid of. So a station is only moved when its
 * offset is on the outside of the bend it is in.
 *
 * A corner running off the end of the road is left alone: there is no straight part on the far side
 * to intersect with, and guessing one would move the road's own end.
 */
export function squareOff(
  curve: Vector3[],
  frames: Frame[],
  lateral: number,
  spans: CornerSpan[],
  roundness: number,
  moved?: boolean[],
): void {
  if (roundness >= 1 || spans.length === 0) return;
  const pull = 1 - Math.max(0, roundness);

  for (const span of spans) {
    const before = span.from - 1;
    const after = span.to + 1;
    if (before < 0 || after >= curve.length) continue;
    if (span.turn > 0 ? lateral > 0 : lateral < 0) continue; // the inside; already a mitre

    const meet = tangentsMeet(curve[before], frames[before], curve[after], frames[after]);
    if (!meet) continue;

    for (let i = span.from; i <= span.to; i++) {
      if (moved?.[i]) continue; // trimmed to its own mitre already
      curve[i].x += (meet.x - curve[i].x) * pull;
      curve[i].z += (meet.y - curve[i].z) * pull;
    }
  }
}

/** Where the two frames' lines through these points cross in plan, or null if they are parallel. */
function tangentsMeet(a: Vector3, fa: Frame, b: Vector3, fb: Frame): Vector2 | null {
  const cross = fa.tangent.x * fb.tangent.z - fa.tangent.z * fb.tangent.x;
  if (Math.abs(cross) < 1e-9) return null;
  const t = ((b.x - a.x) * fb.tangent.z - (b.z - a.z) * fb.tangent.x) / cross;
  return new Vector2(a.x + fa.tangent.x * t, a.z + fa.tangent.z * t);
}

/** Where two segments cross in plan, or null. Touching at an end does not count. */
function crossingOf(a: Vector3, b: Vector3, c: Vector3, d: Vector3): Vector2 | null {
  const side = (p: Vector3, q: Vector3, r: Vector3) =>
    (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  if (d1 * d2 >= 0 || d3 * d4 >= 0) return null;
  const t = d3 / (d3 - d4);
  return new Vector2(c.x + (d.x - c.x) * t, c.z + (d.z - c.z) * t);
}

/**
 * Every strip any frame carries, in order of first appearance.
 *
 * Order matters beyond tidiness: it is the order the vertices come out in, and
 * the differential corpus compares index buffers exactly. First appearance means
 * that when the frames all carry the same strips — every road whose sections
 * agree about its features — this is the first frame's list in the first frame's
 * order, and the buffers are unchanged.
 *
 * Where the frames *disagree*, the direction of this scan is not currently
 * observable: vertices are numbered per material, the only strips a profile can
 * refuse are the two grass verges, and they keep their order relative to each
 * other whichever end the scan starts from. Reversing it passes every test, which
 * is worth knowing before reading the order as pinned. Forwards is the direction
 * that makes the agreeing case identical to what came before, and that is the
 * reason it is the direction chosen.
 */
function stripsAcross(sections: CrossSection[]): SectionStrip[] {
  const all: SectionStrip[] = [];
  let previous: SectionStrip[] | null = null;

  for (const section of sections) {
    // Sections are cached per profile, so a road with one cross-section hands the same strip array
    // back at every station and this loop was comparing it against itself fifty times over.
    // Skipping a repeat of the array just seen leaves the answer identical — the union of the same
    // set is the same union, in the same order — and turns twenty comparisons per station into
    // twenty per profile.
    if (section.strips === previous) continue;
    previous = section.strips;

    for (const strip of section.strips) {
      if (!all.some((seen) => same(seen, strip))) all.push(strip);
    }
  }
  return all;
}

/**
 * Whether each frame carries a strip, asked once per strip array rather than once per frame.
 *
 * The array is shared by every station of a span, so on a road with one profile this is one call
 * instead of one per frame, each of which was a linear scan of twenty strips.
 */
function carrier(sections: CrossSection[], strip: SectionStrip): (i: number) => boolean {
  let asked: SectionStrip[] | null = null;
  let answer = false;
  return (i: number): boolean => {
    const strips = sections[i].strips;
    if (strips !== asked) {
      asked = strips;
      answer = carries(sections[i], strip);
    }
    return answer;
  };
}

/** How far off the line a slot may sit and still be left out of it: a millimetre. */
const MERGE_TOLERANCE = 1e-3;

/**
 * The strips to emit for one stretch of strip `k`, as runs of slots: two for an ordinary strip,
 * more for a strip that spans slots carrying nothing.
 *
 * ## Why
 *
 * A cross-section has a fixed slot layout so that any two profiles blend as a per-vertex lerp, and
 * the carriageway is twelve of those slots wide whatever the road is: twelve asphalt strips of three
 * quarters of a metre on a four-lane road. Every one of them was its own ribbon of quads with its own
 * pair of vertices per station, so a flat carriageway — one plane, thirteen points on one line — cost
 * twenty-four vertices a station where two describe exactly the same surface. On the city map that
 * was most of the asphalt, and most of the asphalt is most of the mesh.
 *
 * ## What may be left out
 *
 * A run of strips that follow on from `k` — each starting where the last one ended, of the same
 * material, carried over exactly this stretch — is one surface across if its interior slots carry
 * nothing: at every station each lies on the line between the slots either side of it, within a
 * millimetre, and its U is where that line's would be. A slot that bends the surface stays — the
 * crown, a camber reaching its cap, the lip of a kerb — and so does every material change, so the
 * hard normals the separate runs exist for are exactly where they were. Whether the stations
 * *between* can then be one quad is a question about each step along the road, and `emitMerged`
 * asks it there.
 *
 * A slot trimmed anywhere round a tight bend is always kept: those stretches are filled as polygons
 * from both edges' own points, and `emitMerged` leaves them to `emitStrip`.
 *
 * When nothing can be left out this is strip `k` alone, and absorbs nothing — so a profile with no
 * redundant slots is swept exactly as it was, vertex for vertex.
 */
function widen(
  strips: SectionStrip[],
  k: number,
  sections: CrossSection[],
  laid: Laid,
  from: number,
  to: number,
  absorbed: Set<number>,
): number[][] {
  const first = strips[k];
  const n = sections.length;
  const alone = [[first.a, first.b]];

  // The run: strips that continue this one, edge to edge, over exactly the same stretch.
  const slots = [first.a, first.b];
  let end = k;
  for (let j = k + 1; j < strips.length; j++) {
    const next = strips[j];
    if (next.a !== slots[slots.length - 1] || next.mat !== first.mat) break;
    const carriesAt = carrier(sections, next);
    let throughout = true;
    for (let i = from; i <= to && throughout; i++) throughout = carriesAt(i);
    if (!throughout) break;
    if ((from > 0 && carriesAt(from - 1)) || (to + 1 < n && carriesAt(to + 1))) break;
    slots.push(next.b);
    end = j;
  }
  if (end === k) return alone;

  const pinned = (slot: number): boolean => {
    const moved = laid.trimmed[slot];
    if (moved === NONE) return false;
    for (let i = from; i <= to && i < moved.length; i++) if (moved[i]) return true;
    return false;
  };

  // Greedy from the left: carry a piece on past a slot for as long as everything it would span
  // lies on the line.
  const pieces: number[][] = [[slots[0]]];
  for (let j = 1; j < slots.length - 1; j++) {
    const piece = pieces[pieces.length - 1];
    piece.push(slots[j]);
    let flat = !pinned(slots[j]);
    for (let m = 1; m < piece.length && flat; m++) {
      flat = onLine(laid, sections, piece[0], slots[j + 1], piece[m], from, to);
    }
    if (!flat) pieces.push([slots[j]]);
  }
  pieces[pieces.length - 1].push(slots[slots.length - 1]);
  if (pieces.length === slots.length - 1) return alone;

  for (let j = k + 1; j <= end; j++) absorbed.add(j * n + from);
  return pieces;
}

/**
 * A strip spanning slots that carry nothing across, merged into one quad wherever a step of road lets
 * it be.
 *
 * ## One quad, where the step is flat
 *
 * Every slot `through` passes lies on the line between its two ends at every station, which is
 * what `widen` checked. That is not quite enough for the quad between two stations: where the
 * crossfall changes along the road — a camber easing out into a junction, a graded bend — the step
 * twists, and one wide quad has a single diagonal where the narrow ones each had their own. A skew
 * quad's two triangulations part by half its twist in the middle, which on a graded road came to
 * 5 mm. So each step is merged only if that is under the same millimetre; measured on the city map
 * that is all but the first step or two at a junction end, where the camber eases out.
 *
 * ## No seams where merged meets not
 *
 * A step that keeps every slot needs them on both its stations, and a merged step next to it would
 * otherwise have only its two ends on the station they share — leaving the others sitting on its
 * edge, a T-junction, which rasterises as a crack of missing pixels along the line. So that step is
 * fanned from its far corner instead, and uses every vertex on the shared station. A merged step with
 * kept steps on both sides would need both stations full and save nothing, so it is kept too. The
 * two end stations count as kept: links and junction aprons meet the road there.
 *
 * Stations that carry every slot share each slot's vertex between the strips either side of it. The
 * strips were separate runs for their hard normals, and across a straight line there is nothing for
 * one to be hard about.
 *
 * A stretch whose ends a tight bend trimmed anywhere, and one with no flat step at all, are emitted
 * strip by strip exactly as before.
 */
function emitMerged(
  frames: Frame[],
  sections: CrossSection[],
  laid: Laid,
  through: number[],
  mat: SectionStrip['mat'],
  from: number,
  to: number,
  buckets: GeoBuckets,
): void {
  const a = through[0];
  const b = through[through.length - 1];
  const separately = (): void => {
    for (let j = 1; j < through.length; j++) {
      if (isStripCollapsed(sections, through[j - 1], through[j], from, to)) continue;
      emitOpen(frames, sections, laid, { a: through[j - 1], b: through[j], mat }, from, to, buckets);
    }
  };

  for (const slot of [a, b]) {
    const moved = laid.trimmed[slot];
    if (moved === NONE) continue;
    for (let i = from; i <= to && i < moved.length; i++) {
      if (moved[i]) return separately();
    }
  }

  // Which steps are merged, and then which stations must carry every slot.
  const steps = to - from;
  const merged: boolean[] = new Array(steps);
  for (let s = 0; s < steps; s++) merged[s] = untwisted(laid, a, b, from + s);
  // The two end stations always carry every slot. A road's end ring is what a link or a junction
  // apron is built against, and those were built against a ring with every slot on it; a merged one
  // would leave theirs sitting on its edge, which is the T-junction the fans are here to prevent.
  const full = (i: number): boolean =>
    i === from || i === to || !merged[i - from - 1] || !merged[i - from];
  for (let s = 0; s < steps; s++) {
    if (merged[s] && full(from + s) && full(from + s + 1)) merged[s] = false;
  }
  if (!merged.some(Boolean)) return separately();

  const gb = bucket(buckets, mat);
  const A = laid.points[a];
  const B = laid.points[b];

  // Each station's vertices, left to right: every slot on a full one, the two ends otherwise.
  const row = (i: number): number[] => {
    _tan.subVectors(B[i], A[i]);
    if (_tan.lengthSq() < 1e-12) _tan.copy(frames[i].right);
    else _tan.normalize();
    const slots = full(i) ? through : [a, b];
    return slots.map((slot) => {
      const p = laid.points[slot][i];
      const uv = sections[i].verts[slot].uv;
      return gb.vertex(p.x, p.y, p.z, uv, frames[i].distance, _tan.x, _tan.y, _tan.z, 1);
    });
  };

  // Wound as `emitQuads` winds a quad — a-b across the road at the near station, travel the
  // second axis — so a merged step faces exactly the way the strips it replaces did.
  let near = row(from);
  for (let i = from; i < to; i++) {
    const far = row(i + 1);
    const s = i - from;
    if (!merged[s]) {
      for (let j = 1; j < near.length; j++) gb.quad(near[j - 1], near[j], far[j], far[j - 1]);
    } else if (near.length > 2) {
      // The near station carries every slot: fan from the far left corner across them.
      const corner = far[0];
      for (let j = 1; j < near.length; j++) gb.triangle(corner, near[j - 1], near[j]);
      gb.triangle(corner, near[near.length - 1], far[far.length - 1]);
    } else if (far.length > 2) {
      // The far station does: fan from the near left corner.
      const corner = near[0];
      gb.triangle(corner, near[1], far[far.length - 1]);
      for (let j = far.length - 1; j > 0; j--) gb.triangle(corner, far[j], far[j - 1]);
    } else {
      gb.quad(near[0], near[1], far[1], far[0]);
    }
    near = far;
  }
}

/**
 * Whether the step from station `i` to the next, between slots `a` and `b`, is flat enough to be one
 * quad: how far its fourth corner sits off the plane of the other three, halved, which is how far
 * apart its two triangulations are in the middle.
 */
function untwisted(laid: Laid, a: number, b: number, i: number): boolean {
  const p0 = laid.points[a][i];
  const p1 = laid.points[b][i];
  const p2 = laid.points[b][i + 1];
  const p3 = laid.points[a][i + 1];
  const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
  const wx = p3.x - p0.x, wy = p3.y - p0.y, wz = p3.z - p0.z;
  const nx = uy * wz - uz * wy;
  const ny = uz * wx - ux * wz;
  const nz = ux * wy - uy * wx;
  const size = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (size < 1e-12) return true; // a quad of no area cannot twist
  const off = Math.abs((p2.x - p0.x) * nx + (p2.y - p0.y) * ny + (p2.z - p0.z) * nz) / size;
  return off * 0.5 <= MERGE_TOLERANCE;
}

/** Whether slot `m` lies on the line from slot `a` to slot `b`, in place and in U, at every station. */
function onLine(
  laid: Laid,
  sections: CrossSection[],
  a: number,
  b: number,
  m: number,
  from: number,
  to: number,
): boolean {
  const A = laid.points[a];
  const B = laid.points[b];
  const M = laid.points[m];
  for (let i = from; i <= to; i++) {
    const pa = A[i];
    const dx = B[i].x - pa.x;
    const dy = B[i].y - pa.y;
    const dz = B[i].z - pa.z;
    const mx = M[i].x - pa.x;
    const my = M[i].y - pa.y;
    const mz = M[i].z - pa.z;
    const span = dx * dx + dy * dy + dz * dz;
    // A line of no length is a point, which the slot either is or is not.
    const t = span < 1e-12 ? 0 : (mx * dx + my * dy + mz * dz) / span;
    if (t < -1e-6 || t > 1 + 1e-6) return false;
    const ex = mx - dx * t;
    const ey = my - dy * t;
    const ez = mz - dz * t;
    if (ex * ex + ey * ey + ez * ez > MERGE_TOLERANCE * MERGE_TOLERANCE) return false;
    const ua = sections[i].verts[a].uv;
    const ub = sections[i].verts[b].uv;
    if (Math.abs(ua + (ub - ua) * t - sections[i].verts[m].uv) > MERGE_TOLERANCE) return false;
  }
  return true;
}

/**
 * Whether a cross-section carries a strip, which is a question about topology.
 *
 * Exported because the link builder asks it too: a link lofts one road end's ring
 * onto another's, and those two ends can name different profiles.
 */
export function carries(section: CrossSection, strip: SectionStrip): boolean {
  return section.strips.some((s) => same(s, strip));
}

/**
 * Two strips are the same strip when they join the same slots with the same
 * material. The material is part of that identity on principle rather than in
 * practice: every strip's material is a literal fixed by which pair of slots it
 * joins, so no two strips can share a slot pair and disagree about it.
 */
function same(a: SectionStrip, b: SectionStrip): boolean {
  return a.a === b.a && a.b === b.b && a.mat === b.mat;
}

/** Whether two sections have the same strips, in the same order. */
function sameStrips(a: SectionStrip[], b: SectionStrip[]): boolean {
  return a === b || (a.length === b.length && a.every((strip, i) => same(strip, b[i])));
}

/**
 * One strip, over one unbroken stretch of the frames that carry it.
 *
 * Quads where the trim left the two edges alone, which is every strip of every road that does not
 * turn tighter than it is wide. Where it did move them, that stretch is filled as one polygon
 * instead: two slots either side of a strip trim to different points, and lofting station to station
 * between two collapsed edges leaves the wedge between those points unpaved — a notch in the
 * pavement exactly at the corner, which is what the first attempt at trimming produced.
 *
 * A filled stretch reaches one station *past* the moved ones at each end and the quads stop one
 * short, so the two meet on a shared ring rather than overlapping it or leaving a gap between them.
 */
function emitStrip(
  frames: Frame[],
  sections: CrossSection[],
  laid: Laid,
  strip: SectionStrip,
  from: number,
  to: number,
  buckets: GeoBuckets,
): void {
  const movedA = laid.trimmed[strip.a];
  const movedB = laid.trimmed[strip.b];
  const trimmedAt = (i: number): boolean => (movedA[i] ?? false) || (movedB[i] ?? false);
  // A single untrimmed station inside a corner counts as trimmed, so the corner is filled once
  // instead of as two polygons meeting on a ring that is itself doubling back — which is where the
  // last 0.09 m² of a hairpin's pavement was landing on itself.
  const moved = (i: number): boolean =>
    trimmedAt(i) || (i > 0 && trimmedAt(i - 1) && trimmedAt(i + 1));

  let at = from;
  while (at <= to) {
    if (moved(at)) {
      let last = at;
      while (last + 1 <= to && moved(last + 1)) last += 1;
      fillStretch(frames, sections, laid, strip, Math.max(from, at - 1), Math.min(to, last + 1), buckets);
      at = last + 1;
      continue;
    }

    let last = at;
    while (last + 1 <= to && !moved(last + 1)) last += 1;
    // One short of the trimmed stretch that follows, which is the ring the fill starts from.
    const end = last + 1 <= to ? last : last;
    if (end > at) emitQuads(frames, sections, laid, strip, at, end, buckets);
    at = last + 1;
  }
}

/** The ordinary case: a ribbon of quads between two edges, one per step of road. */
function emitQuads(
  frames: Frame[],
  sections: CrossSection[],
  laid: Laid,
  strip: SectionStrip,
  from: number,
  to: number,
  buckets: GeoBuckets,
): void {
  const gb = bucket(buckets, strip.mat);
  const A = laid.points[strip.a];
  const B = laid.points[strip.b];
  let prevA = -1;
  let prevB = -1;

  for (let i = from; i <= to; i++) {
    const va = sections[i].verts[strip.a];
    const vb = sections[i].verts[strip.b];
    const pa = A[i];
    const pb = B[i];

    // The texture tangent is the direction of increasing U, which for a swept
    // strip is its own edge direction — not the frame's right axis. They
    // coincide on the flat road surface but are perpendicular on a kerb face,
    // where using `right` would leave the tangent parallel to the surface
    // normal and the frame degenerate. `cross(normal, tangent)` then points
    // along the direction of travel, which is +V, so handedness is +1.
    _tan.subVectors(pb, pa);
    if (_tan.lengthSq() < 1e-12) _tan.copy(frames[i].right);
    else _tan.normalize();

    const ia = gb.vertex(pa.x, pa.y, pa.z, va.uv, frames[i].distance, _tan.x, _tan.y, _tan.z, 1);
    const ib = gb.vertex(pb.x, pb.y, pb.z, vb.uv, frames[i].distance, _tan.x, _tan.y, _tan.z, 1);

    if (i > from) {
      // Wound so the surface faces up: a-b is left-to-right across the road,
      // and travel is the second axis.
      gb.quad(prevA, prevB, ib, ia);
    }
    prevA = ia;
    prevB = ib;
  }
}

/**
 * A trimmed stretch, paved as one polygon: down one edge and back along the other.
 *
 * Triangulated in plan by three's own earcut, which introduces no vertices of its own — so every
 * corner of the fill is a station's vertex, carrying that station's height, U across the section and
 * V along the road, and joins the quads either side exactly.
 *
 * Winding is decided per triangle from its own signed area rather than trusted from the contour: for
 * a horizontal triangle `(b-a) × (c-a)` points up only when its vertices run clockwise in (x, z),
 * which is the opposite of the screen-space intuition and how the roundabout aprons came out facing
 * the ground once before.
 */
function fillStretch(
  frames: Frame[],
  sections: CrossSection[],
  laid: Laid,
  strip: SectionStrip,
  from: number,
  to: number,
  buckets: GeoBuckets,
): void {
  if (to <= from) return;

  const A = laid.points[strip.a];
  const B = laid.points[strip.b];
  const ring: { at: Vector3; uv: number; v: number; tangent: Vector3 }[] = [];

  const add = (i: number, slot: number, other: Vector3): void => {
    const at = laid.points[slot][i];
    const last = ring[ring.length - 1];
    // Earcut treats a repeated point as a self-touching contour and gives up on the whole polygon,
    // and a trimmed stretch is nothing but repeated points.
    if (last && Math.abs(last.at.x - at.x) < 1e-5 && Math.abs(last.at.z - at.z) < 1e-5) return;
    const tangent = new Vector3().subVectors(other, at);
    if (tangent.lengthSq() < 1e-12) tangent.copy(frames[i].right);
    else tangent.normalize();
    if (slot === strip.b) tangent.negate(); // U increases from a to b, whichever edge this is
    ring.push({ at, uv: sections[i].verts[slot].uv, v: frames[i].distance, tangent });
  };

  for (let i = from; i <= to; i++) add(i, strip.a, B[i]);
  for (let i = to; i >= from; i--) add(i, strip.b, A[i]);
  while (
    ring.length > 1 &&
    Math.abs(ring[0].at.x - ring[ring.length - 1].at.x) < 1e-5 &&
    Math.abs(ring[0].at.z - ring[ring.length - 1].at.z) < 1e-5
  ) {
    ring.pop();
  }
  if (ring.length < 3) return;

  // Earcut does not validate its input: given a ring that crosses itself it returns triangles that
  // overlap each other rather than failing, which is how a quarter-circle road with a 3.3 m radius
  // came out with 7.9 m² of grass laid twice. A ring crosses itself when the strip has no room to
  // exist — the two edges have been trimmed past each other, which on that road means an inside
  // verge wrapping a radius of minus seven metres. There is no such surface, so none is emitted.
  if (!isSimple(ring)) return;

  let triangles: number[][];
  try {
    triangles = ShapeUtils.triangulateShape(ring.map((r) => new Vector2(r.at.x, r.at.z)), []);
  } catch {
    return; // a contour earcut itself refuses; skip rather than emit garbage
  }

  const gb = bucket(buckets, strip.mat);
  const index = ring.map((r) =>
    gb.vertex(r.at.x, r.at.y, r.at.z, r.uv, r.v, r.tangent.x, r.tangent.y, r.tangent.z, 1),
  );
  for (const tri of triangles) {
    const [a, b, c] = tri.map((n) => ring[n].at);
    const twice = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (twice > 0) gb.triangle(index[tri[0]], index[tri[2]], index[tri[1]]);
    else gb.triangle(index[tri[0]], index[tri[1]], index[tri[2]]);
  }
}

/**
 * One strip over a stretch, but only where it has any width.
 *
 * A feature one profile has and the next does not — a footway that stops — is carried across the
 * whole road and collapsed to nothing where it is absent, so that the two sections blend. Swept over
 * all of it, every station of the absent part still put down two vertices, and every quad between
 * them came out with no area and was dropped: on the city map that was 2,300 vertices that no
 * triangle used, most of one road's pavement. So the strip is emitted over the stations where it is
 * open, and one either side, which is where the taper meets nothing; a gap of two or more collapsed
 * stations is a gap.
 *
 * A strip open throughout is one stretch exactly as before.
 */
function emitOpen(
  frames: Frame[],
  sections: CrossSection[],
  laid: Laid,
  strip: SectionStrip,
  from: number,
  to: number,
  buckets: GeoBuckets,
): void {
  let at = from;
  while (at <= to) {
    while (at <= to && isStripCollapsed(sections, strip.a, strip.b, at, at)) at += 1;
    if (at > to) return;
    let last = at;
    // Through any single collapsed station, which the stations either side would share anyway.
    while (
      last + 1 <= to &&
      (!isStripCollapsed(sections, strip.a, strip.b, last + 1, last + 1) ||
        (last + 2 <= to && !isStripCollapsed(sections, strip.a, strip.b, last + 2, last + 2)))
    ) {
      last += 1;
    }
    emitStrip(frames, sections, laid, strip, Math.max(from, at - 1), Math.min(to, last + 1), buckets);
    at = last + 2;
  }
}

/**
 * True when a strip has (near) zero width at every frame of a stretch, meaning
 * the feature it represents is switched off along it.
 */
function isStripCollapsed(
  sections: CrossSection[],
  a: number,
  b: number,
  from: number,
  to: number,
): boolean {
  for (let i = from; i <= to; i++) {
    const va = sections[i].verts[a];
    const vb = sections[i].verts[b];
    if (Math.abs(va.l - vb.l) > 1e-4 || Math.abs(va.h - vb.h) > 1e-4) return false;
    if (Boolean(va.ground) !== Boolean(vb.ground)) return false;
  }
  return true;
}

/**
 * Emit a flat polygon (already triangulated as an index list into `points`)
 * into a bucket. Used for junction surfaces and painted areas.
 */
export function emitPolygon(
  buckets: GeoBuckets,
  material: Parameters<typeof bucket>[1],
  points: Vector3[],
  triangles: number[][],
  uvScale = 1,
): void {
  const gb = bucket(buckets, material);
  const base: number[] = new Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    base[i] = gb.vertex(p.x, p.y, p.z, p.x * uvScale, p.z * uvScale);
  }
  for (const tri of triangles) {
    gb.triangle(base[tri[0]], base[tri[1]], base[tri[2]]);
  }
}

const _tan = new Vector3();
const _step = new Vector3();
