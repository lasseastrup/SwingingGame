import { Vector3 } from 'three';
import type { CrossSection } from '../model/Profile';
import { clamp } from '../core/xz';
import type { RoadEdge } from '../graph/NetworkGraph';
import type { Lane, LaneGraph, TurnKind } from '../graph/LaneGraph';
import { bucket, type GeoBuckets, type GeoBuilder } from './GeoBuilder';
import { localToWorld, type Frame } from './frames';
import { surfaceHeightAt } from './ProfileEvaluator';
import type { SegmentResult } from './RoadSegmentBuilder';

/**
 * Turn arrows on the approach to a junction.
 *
 * These are the lane graph's first visible output, and they are the reason it
 * had to exist: an arrow is a statement about where a *particular lane* can go,
 * which nothing in the profile or the mesh could express. `LaneGraph` decides
 * the movements; this only draws them.
 *
 * Emitted in the markings pass rather than with the junction, so the glyph sits
 * on the frames the sweep actually produced. Placing it from the junction would
 * mean guessing the road's surface height a few metres back from the gate,
 * where the cross-fall has not finished easing out — a couple of centimetres of
 * error, which is enough for paint to visibly float at a grazing angle.
 */

/** Height above the surface, matching the lane lines. */
const PAINT_LIFT = 0.012;

/** Nominal glyph size, for a lane of `NOMINAL_LANE` metres. Scaled down on narrower ones. */
const NOMINAL_LANE = 3.5;
const ARROW_LENGTH = 5;
const SHAFT_WIDTH = 0.5;
const HEAD_LENGTH = 1.5;
const HEAD_WIDTH = 1.15;
/** Gap between the arrow's tip and the junction gate. */
const SETBACK = 3.5;
/** Shortest edge worth marking: below this the arrow has nowhere to sit. */
const MIN_RUN = SETBACK + ARROW_LENGTH + 3;

/** Where the barb leaves the stem, and where it ends, as fractions of the glyph. */
const BARB_START = 1.5;
const BARB_END = { lateral: 0.75, forward: 2.65 };
const BARB_CONTROL = { lateral: 0, forward: 2.4 };
const BARB_HEAD_LENGTH = 0.85;
const BARB_HEAD_WIDTH = 0.9;
const BARB_SAMPLES = 5;

export function buildTurnArrows(
  edge: RoadEdge,
  segment: SegmentResult,
  lanes: LaneGraph,
  buckets: GeoBuckets,
): void {
  const { frames, sections } = segment;
  if (frames.length < 2) return;

  const startDist = frames[0].distance;
  const endDist = frames[frames.length - 1].distance;
  if (endDist - startDist < MIN_RUN) return;

  const gb = bucket(buckets, 'paintWhite');

  for (const lane of lanes.onEdge(edge.id)) {
    if (lane.toJunctionId === null) continue;
    const turns = lanes.turnsFor(lane.id);
    // A lane that can only go straight on needs no arrow; that is the default a
    // driver already assumes, and marking every lane everywhere reads as noise.
    if (turns.size === 0 || (turns.size === 1 && turns.has('through'))) continue;

    // The lane leaves the edge at whichever end its junction is on.
    const exit = lane.dir === 1 ? endDist : startDist;
    const tip = exit - lane.dir * SETBACK;
    const tail = tip - lane.dir * ARROW_LENGTH;

    drawArrow(frames, sections, gb, lane, turns, tail);
  }
}

/**
 * Lay the glyph out in the driver's own frame, then map it onto the road.
 *
 * Glyph coordinates are metres: `lateral` to the driver's right, `forward` from
 * the tail toward the tip. A lane running against its spline sees both axes
 * reversed, which `place` folds in, so the shapes below never have to think
 * about which way the road was drawn.
 */
function drawArrow(
  frames: Frame[],
  sections: CrossSection[],
  gb: GeoBuilder,
  lane: Lane,
  turns: Set<TurnKind>,
  tailDistance: number,
): void {
  const scale = Math.min(1, lane.width / NOMINAL_LANE);
  const place = (lateral: number, forward: number): Point => ({
    lateral: lane.lateral + lane.dir * lateral * scale,
    distance: tailDistance + lane.dir * forward * scale,
  });

  const through = turns.has('through');
  const half = SHAFT_WIDTH / 2;
  const stemTop = through ? ARROW_LENGTH - HEAD_LENGTH : BARB_START + 0.4;

  quad(frames, sections, gb, [
    place(-half, 0),
    place(half, 0),
    place(half, stemTop),
    place(-half, stemTop),
  ]);

  if (through) {
    quad(frames, sections, gb, [
      place(-HEAD_WIDTH / 2, stemTop),
      place(HEAD_WIDTH / 2, stemTop),
      place(0, ARROW_LENGTH),
    ]);
  }

  // `left` and `right` are the driver's, and the glyph is already in the
  // driver's frame, so the side is just the sign of the lateral axis.
  if (turns.has('left')) barb(frames, sections, gb, place, -1);
  if (turns.has('right')) barb(frames, sections, gb, place, 1);
}

/** A branch curving off the stem to one side, ending in its own head. */
function barb(
  frames: Frame[],
  sections: CrossSection[],
  gb: GeoBuilder,
  place: (lateral: number, forward: number) => Point,
  side: 1 | -1,
): void {
  const p0 = { lateral: 0, forward: BARB_START };
  const c = { lateral: side * BARB_CONTROL.lateral, forward: BARB_CONTROL.forward };
  const p1 = { lateral: side * BARB_END.lateral, forward: BARB_END.forward };

  // Sweep a band of the stem's width along the curve, as one strip whose rows each segment shares
  // with the next.
  const half = SHAFT_WIDTH / 2;
  const rows: { a: Point; b: Point }[] = [];

  for (let i = 0; i <= BARB_SAMPLES; i++) {
    const t = i / BARB_SAMPLES;
    const at = quadratic(p0, c, p1, t);
    const dir = quadraticTangent(p0, c, p1, t);
    // Perpendicular to the direction of travel, in glyph coordinates.
    const nx = dir.forward;
    const nf = -dir.lateral;

    rows.push({
      a: place(at.lateral - nx * half, at.forward - nf * half),
      b: place(at.lateral + nx * half, at.forward + nf * half),
    });
  }
  strip(frames, sections, gb, rows);

  // Head, pointing along the curve where it ends.
  const dir = quadraticTangent(p0, c, p1, 1);
  const tip = { lateral: p1.lateral + dir.lateral * BARB_HEAD_LENGTH, forward: p1.forward + dir.forward * BARB_HEAD_LENGTH };
  const halfHead = BARB_HEAD_WIDTH / 2;

  quad(frames, sections, gb, [
    place(p1.lateral - dir.forward * halfHead, p1.forward + dir.lateral * halfHead),
    place(p1.lateral + dir.forward * halfHead, p1.forward - dir.lateral * halfHead),
    place(tip.lateral, tip.forward),
  ]);
}

// ---------------------------------------------------------------------------

interface Point {
  lateral: number;
  distance: number;
}

interface Glyph {
  lateral: number;
  forward: number;
}

const quadratic = (a: Glyph, b: Glyph, c: Glyph, t: number): Glyph => {
  const m = 1 - t;
  return {
    lateral: m * m * a.lateral + 2 * m * t * b.lateral + t * t * c.lateral,
    forward: m * m * a.forward + 2 * m * t * b.forward + t * t * c.forward,
  };
};

function quadraticTangent(a: Glyph, b: Glyph, c: Glyph, t: number): Glyph {
  const lateral = 2 * (1 - t) * (b.lateral - a.lateral) + 2 * t * (c.lateral - b.lateral);
  const forward = 2 * (1 - t) * (b.forward - a.forward) + 2 * t * (c.forward - b.forward);
  const length = Math.hypot(lateral, forward) || 1;
  return { lateral: lateral / length, forward: forward / length };
}

/**
 * A convex patch of paint, wound so it faces up.
 *
 * A local step of `(dl, dd)` maps to `right * dl + tangent * dd`, and
 * `right × tangent` is the frame's up, so the world normal points up exactly
 * when the polygon runs anticlockwise in `(lateral, distance)`. Deriving that
 * from the signed area rather than asserting a vertex order means a glyph
 * mirrored onto a lane running the other way cannot come out face-down.
 */
function quad(frames: Frame[], sections: CrossSection[], gb: GeoBuilder, points: Point[]): void {
  const order = signedArea(points) >= 0 ? points : [...points].reverse();
  const indices = order.map((p) => paint(frames, sections, gb, p));
  for (let i = 2; i < indices.length; i++) gb.triangle(indices[0], indices[i - 1], indices[i]);
}

/**
 * A band of paint through rows of two points, each segment of it the same two triangles `quad`
 * would make of it and wound the same way, but with every row's vertices laid once and shared by
 * the segments either side of it rather than once for each.
 */
function strip(frames: Frame[], sections: CrossSection[], gb: GeoBuilder, rows: { a: Point; b: Point }[]): void {
  const at = rows.map((row) => ({ a: paint(frames, sections, gb, row.a), b: paint(frames, sections, gb, row.b) }));
  for (let i = 1; i < rows.length; i++) {
    const [p, c] = [at[i - 1], at[i]];
    if (signedArea([rows[i - 1].a, rows[i - 1].b, rows[i].b, rows[i].a]) >= 0) {
      gb.triangle(p.a, p.b, c.b);
      gb.triangle(p.a, c.b, c.a);
    } else {
      gb.triangle(c.a, c.b, p.b);
      gb.triangle(c.a, p.b, p.a);
    }
  }
}

/** Twice the area a polygon encloses in `(lateral, distance)`, positive when it runs anticlockwise. */
function signedArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.lateral * b.distance - b.lateral * a.distance;
  }
  return area;
}

/** A vertex of paint on the road surface at this point of the lane. */
function paint(frames: Frame[], sections: CrossSection[], gb: GeoBuilder, p: Point): number {
  laneToWorld(frames, sections, p.distance, p.lateral, _world);
  return gb.vertex(_world.x, _world.y, _world.z, p.lateral, p.distance);
}

/**
 * A point on the road surface at a given arc length and lateral offset.
 *
 * Interpolates between the two frames that straddle the distance rather than
 * snapping to the nearer one: an arrow is a couple of metres long and the
 * frames can be four apart, so snapping would visibly shear the glyph on a
 * bend.
 */
function laneToWorld(
  frames: Frame[],
  sections: CrossSection[],
  distance: number,
  lateral: number,
  out: Vector3,
): Vector3 {
  let i = frames.length - 1;
  while (i > 0 && frames[i].distance > distance) i--;
  i = Math.max(0, Math.min(i, frames.length - 2));

  const a = frames[i];
  const b = frames[i + 1];
  const span = b.distance - a.distance;
  const t = span > 1e-6 ? clamp((distance - a.distance) / span, 0, 1) : 0;

  const height = surfaceHeightAt(sections[t < 0.5 ? i : i + 1], lateral) + PAINT_LIFT;
  localToWorld(a, lateral, height, _a);
  localToWorld(b, lateral, height, _b);
  return out.lerpVectors(_a, _b, t);
}

const _a = new Vector3();
const _b = new Vector3();
const _world = new Vector3();
