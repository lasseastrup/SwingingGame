import type { CrossSection, SectionVertex } from '../model/Profile';
import { ROAD_SLOT_COUNT, ROAD_SLOT_START, SECTION_VERTEX_COUNT } from '../model/Profile';
import type { Arm, NetworkGraph, RoadEdge } from '../graph/NetworkGraph';
import { clamp, dist2, dot2, sub2, type Vec2 } from '../core/xz';
import type { Frame } from './frames';

/**
 * Where two roads meeting at a sharp angle would pave the same ground, and the line between them.
 *
 * ## The problem
 *
 * Each arm of a junction sweeps its own footway out from its own gate, at full width, and the
 * junction's corner fills between the gates. Round a right angle the two footways part company at
 * the corner, but two roads meeting at 40° run side by side for metres past their gates, and each
 * one's footway is laid over the other's: measured on a city-style tee — a 2 m kerb top and 2 m of
 * footway, a 1 m corner — 4.5 m² of one pavement under another, the two surfaces fighting for the
 * same pixels wherever their heights differ by a hair.
 *
 * ## The answer
 *
 * Each road paves only the ground nearer its own kerb than its neighbour's. The two pavements then
 * meet along the line equidistant from the two kerbs — the bisector, where both roads are straight —
 * and every point between them is paved once, by whichever road it is nearer, which is also what
 * keeps each pavement as wide as its profile says wherever there is room for it to be.
 *
 * ## The same line from both sides
 *
 * Both roads have to agree exactly where that line is, or what one gives up the other does not take
 * and the seam opens or overlaps. So each road's kerb is traced the same way whichever of the two
 * is asking — see `KerbLine` — and the question asked of a point is the same from both sides: which
 * kerb is it nearer? A point behind a road's gate is never that road's, because its sweep does not
 * reach there: the corner between the gates is the junction's, and `yieldToArms` keeps it off the
 * ground past them.
 *
 * ## Unless the neighbour paves nothing there
 *
 * The line is a share-out between two pavements, and a road with neither a footway nor a verge on
 * the side that faces this one has no pavement to share with: the ground between the line and its
 * kerb was simply left bare, a wedge of it beside every sharp junction where a street meets a road
 * without footways — 1.4 m deep on a city-style tee at 30°. There the pavement runs on until it would
 * be on that road's carriageway, and stops at its kerb.
 *
 * Not a ray from the gate. That is how the junction extends an arm, and it was this for one draft,
 * which put the line metres out wherever a road is wider at its gate than past it — a turn pocket
 * is four metres of lane that tapers away — and clipped the neighbouring footway back to meet a
 * kerb that is not there: 1.8 m² of missing pavement at the obtuse corner of a plain tee.
 */
export interface FootwayClip {
  /** Per station, the clipped section, or the station's own where nothing was clipped. */
  sections: CrossSection[];
  /**
   * Where along the spline a clipped edge bends between two stations.
   *
   * The clipped edge is laid station to station, so a bend in it — where the clip line meets the
   * pavement's outer edge, say — is cut across unless a station sits on it. The caller resamples
   * with these and clips again.
   */
  corners: number[];
}

interface Facing {
  /** Which way along the frames' lateral axis this side of the road lies. */
  sign: 1 | -1;
  /** The two kerbs, traced the first time they are asked for — see `behindTheOther`. */
  own: () => KerbLine;
  other: () => KerbLine;
  /** Which of its own sides the neighbour's kerb is on, and whether it lays anything beyond it. */
  otherSide: 'left' | 'right';
  otherPaves: boolean;
  /** Where the neighbour's road starts, and which way it runs from there. */
  otherGate: Vec2;
  otherHeading: Vec2;
  /** How far from the gate the two pavements can overlap at all, m — settled with the kerbs. */
  reach: () => number;
  gate: Vec2;
  heading: Vec2;
}

/**
 * An arm's kerb on one side, from its gate outward: the carriageway's edge, station by station, as
 * the road's own cross-sections put it.
 */
export interface KerbLine {
  points: Vec2[];
  gate: Vec2;
  heading: Vec2;
  /** Each segment's middle and half its length, for passing over the far ones. See `fromKerb`. */
  mids: Vec2[];
  halves: number[];
}

function kerbLine(points: Vec2[], gate: Vec2, heading: Vec2): KerbLine {
  const mids: Vec2[] = [];
  const halves: number[] = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k];
    const b = points[k + 1];
    mids.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
    halves.push(Math.hypot(b.x - a.x, b.z - a.z) / 2);
  }
  return { points, gate, heading, mids, halves };
}

/** Trace an arm's kerb on one side for this far past its gate. */
export type KerbTracer = (arm: Arm, side: 'left' | 'right', reach: number) => Vec2[];

/** Whether an arm lays anything — footway or verge — beyond its kerb on one side. */
export type BesideKerb = (arm: Arm, side: 'left' | 'right') => boolean;

/** Whether a section lays anything beyond its kerb on one side. See `BesideKerb`. */
export function pavesBeyondKerb(section: CrossSection, sign: 1 | -1): boolean {
  return Math.abs(outerOf(section, sign) - section.verts[sign > 0 ? CURB_TOP_R : CURB_TOP_L].l) > 1e-6;
}

/**
 * Clip a segment's footways where they reach ground nearer a neighbouring arm's kerb.
 *
 * `frameAt` and `sectionAt` give the frame and the section at any `u`, for finding where the clip
 * line meets the pavement's outer edge between two stations.
 */
export function clipFootways(
  edge: RoadEdge,
  graph: NetworkGraph,
  frames: Frame[],
  sections: CrossSection[],
  frameAt: (u: number) => Frame,
  sectionAt: (u: number) => CrossSection,
  kerbOf: KerbTracer,
  /** Whether to look for where the clipped edge bends between stations, which a second pass, laid
   * with those stations already in, has no need to. */
  findCorners = true,
  /** Whether a neighbour lays anything beside its kerb; everything does, unless told otherwise. */
  beside: BesideKerb = () => true,
): FootwayClip {
  const facings = facingsOf(edge, graph, kerbOf, beside);
  if (facings.length === 0) return { sections, corners: [] };

  const out = sections.slice();
  const corners: number[] = [];
  for (const facing of facings) {
    if (behindTheOther(frames, sections, facing)) continue;
    const reached: (number | null)[] = frames.map((frame, i) =>
      withinReach(frame, facing) ? clipAt(frame, sections[i], facing) : null,
    );
    for (let i = 0; i < frames.length; i++) {
      const at = reached[i];
      if (at !== null) out[i] = clipped(out[i], facing.sign, at);
    }
    // How far out the pavement reaches on this side at `u`, clipped or not, whether it was, and where
    // that is in plan.
    const edgeOf = (frame: Frame, section: CrossSection, at: number | null): Edge => {
      const l = at ?? outerOf(section, facing.sign);
      const point = lateralPoint(frame, l);
      return { l, clipped: at !== null, kind: at === null ? 'none' : kindOf(section, at, point, facing), at: point };
    };
    const edgeAt = (u: number): Edge => {
      const frame = frameAt(u);
      const section = sectionAt(u);
      return edgeOf(frame, section, withinReach(frame, facing) ? clipAt(frame, section, facing) : null);
    };
    const stationEdge = (i: number): Edge => edgeOf(frames[i], sections[i], reached[i]);
    // The clipped edge is laid straight from station to station. Wherever the line it follows bends
    // between two stations — where it leaves the pavement's outer edge, or where a gate's line meets
    // the line between the two kerbs — it is cut across unless a station sits at the bend, so one is
    // found by halving until the edge is straight to a couple of millimetres.
    //
    // Only the station at the bend is kept, not every halfway point on the way to it: either side of
    // a bend the edge is straight, so a halfway point is wanted only where neither of its halves
    // needed one of its own.
    //
    // Straight in plan, not in its offset: on a curving road a lateral that changes evenly is still
    // a curve, and the two roads either side of the line each cut it with chords of their own.
    const refine = (u0: number, e0: Edge, u1: number, e1: Edge, depth: number) => {
      const mid = (u0 + u1) / 2;
      const m = edgeAt(mid);
      if (fromChord(m.at, e0.at, e1.at) <= EDGE_TOLERANCE) return;
      const before = corners.length;
      if (depth < MAX_DEPTH) {
        refine(u0, e0, mid, m, depth + 1);
        refine(mid, m, u1, e1, depth + 1);
      }
      if (corners.length === before) corners.push(mid);
    };
    for (let i = 0; findCorners && i + 1 < frames.length; i++) {
      if (!withinReach(frames[i], facing) && !withinReach(frames[i + 1], facing)) continue;
      if (reached[i] === null && reached[i + 1] === null && farFrom(facing, frames[i], sections[i], frames[i + 1], sections[i + 1])) {
        continue;
      }
      // Looked at every half metre too, not only at the stations: a clip can start and end between
      // two of them — where a neighbour's gate line crosses the pavement a metre past this road's
      // gate, say, and the next station is four metres on — and then neither station knows of it.
      //
      // The probes only find where the clip starts and stops. Each of those is a station of its own,
      // and the edge is then made straight to the millimetre between the stations it will actually
      // be laid between — not between probes, which no chord of the sweep's runs between.
      const steps = Math.max(1, Math.ceil((frames[i + 1].distance - frames[i].distance) / PROBE_STEP));
      //
      // A change of rule is where the edge bends sharply — the clip starting or stopping, or the line
      // it follows switching from the one between the kerbs to the neighbour's gate — so each is
      // found exactly, by halving between the probes either side of it, and made a station.
      // Between those the edge only curves, and halving for straightness is all it needs.
      let fromU = frames[i].u;
      let from = stationEdge(i);
      let lastU = fromU;
      let last = from;
      let clipsHere = from.clipped;
      for (let k = 1; k <= steps; k++) {
        const u = k === steps ? frames[i + 1].u : frames[i].u + ((frames[i + 1].u - frames[i].u) * k) / steps;
        const e = k === steps ? stationEdge(i + 1) : edgeAt(u);
        if (e.kind !== last.kind) {
          // Where between the two probes the rule changes.
          let lo = lastU;
          let hi = u;
          let loEdge = last;
          for (let n = 0; n < CHANGE_STEPS; n++) {
            const mid = (lo + hi) / 2;
            const m = edgeAt(mid);
            if (m.kind === last.kind) {
              lo = mid;
              loEdge = m;
            } else {
              hi = mid;
            }
          }
          clipsHere ||= loEdge.clipped;
          if (clipsHere) refine(fromU, from, lo, loEdge, 0);
          corners.push(lo);
          fromU = lo;
          from = loEdge;
          clipsHere = loEdge.clipped || e.clipped;
        }
        clipsHere ||= e.clipped;
        if (k === steps && clipsHere) refine(fromU, from, u, e, 0);
        lastU = u;
        last = e;
      }
    }
  }
  return { sections: out, corners };
}

/**
 * Whether the pavement between two stations is too far from the neighbour's kerb for any of it to
 * be nearer that kerb than its own. Ground is nearer the neighbour only within the pavement's own
 * width of that kerb, and every point of the stretch is within its diagonal of one of its four
 * corners, so if every corner is further than both together, none of it can be.
 */
function farFrom(facing: Facing, f0: Frame, s0: CrossSection, f1: Frame, s1: CrossSection): boolean {
  const corners: Vec2[] = [];
  let width = 0;
  for (const [frame, section] of [[f0, s0], [f1, s1]] as const) {
    const kerb = section.verts[facing.sign > 0 ? CURB_TOP_R : CURB_TOP_L].l;
    const outer = outerOf(section, facing.sign);
    width = Math.max(width, Math.abs(outer - kerb));
    for (const l of [kerb, outer]) {
      corners.push({ x: frame.position.x + frame.right.x * l, z: frame.position.z + frame.right.z * l });
    }
  }
  const diagonal = Math.max(dist2(corners[0], corners[3]), dist2(corners[1], corners[2]));
  // A metre to spare, for a kerb that is not quite where a straight line between stations puts it.
  const clear = width + diagonal + 1;
  return corners.every((c) => fromKerb(c, facing.other()) > clear);
}

/** A point of a pavement's outer edge on one side, as a lateral offset and in plan. */
interface Edge {
  l: number;
  clipped: boolean;
  /** Which rule put it there — see `kindOf`. */
  kind: EdgeKind;
  at: Vec2;
}

/**
 * Not clipped; clipped back to the kerb; clipped to the neighbour's gate line, past which the ground
 * stops being this road's; or clipped to the line between the two kerbs.
 */
type EdgeKind = 'none' | 'kerb' | 'gate' | 'between';

function kindOf(section: CrossSection, l: number, point: Vec2, facing: Facing): EdgeKind {
  if (l === section.verts[facing.sign > 0 ? CURB_TOP_R : CURB_TOP_L].l) return 'kerb';
  return Math.abs(dot2(sub2(point, facing.otherGate), facing.otherHeading)) < GATE_TOLERANCE ? 'gate' : 'between';
}

/** How near the neighbour's gate line a clipped edge has to be to be on it, m. */
const GATE_TOLERANCE = 1e-4;

/** How many times the stretch between two probes is halved to find where the rule changes. */
const CHANGE_STEPS = 30;

function lateralPoint(frame: Frame, l: number): Vec2 {
  return { x: frame.position.x + frame.right.x * l, z: frame.position.z + frame.right.z * l };
}

/** How far a point is from the chord between two others, in plan. */
function fromChord(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = dx * dx + dz * dz;
  const t = len > 1e-12 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / len, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

/**
 * How far a clipped edge may stray from straight between two stations before one is added, m. Each of
 * two curving roads cuts the line between them with chords of its own, so this is how wide a seam
 * that leaves can be; a station is a whole row across the road, and two millimetres added a fifth
 * to the city map's tarmac.
 */
const EDGE_TOLERANCE = 1e-2;

/** How far apart the clip is looked for between stations, m. */
const PROBE_STEP = 0.5;

/** How many times a stretch is halved looking for the bend in a clipped edge. */
const MAX_DEPTH = 10;

/** The sides of this segment that face another arm, at either end. */
function facingsOf(edge: RoadEdge, graph: NetworkGraph, kerbOf: KerbTracer, beside: BesideKerb): Facing[] {
  const out: Facing[] = [];
  const ends: [string | null, 1 | -1, number | null][] = [
    [edge.startJunctionId, 1, edge.startArmPass],
    [edge.endJunctionId, -1, edge.endArmPass],
  ];
  for (const [id, dir, pass] of ends) {
    if (id === null) continue;
    const junction = graph.junctions.find((j) => j.id === id);
    if (!junction || junction.roundabout || junction.arms.length < 2) continue;
    const n = junction.arms.length;
    const k = junction.arms.findIndex(
      (a) => a.splineId === edge.splineId && a.dir === dir && a.pass === (pass ?? 0),
    );
    if (k < 0) continue;
    const own = junction.arms[k];
    // Arms run in heading order and heading turns to the right, so an arm's right edge faces the
    // next arm's left edge and its left edge the previous arm's right. See `computeCorners`.
    const right = junction.arms[(k + 1) % n];
    const left = junction.arms[(k + n - 1) % n];
    if (right !== own) out.push(facing(own, right, 'right', kerbOf, beside));
    if (left !== own) out.push(facing(own, left, 'left', kerbOf, beside));
  }
  return out;
}

function facing(own: Arm, other: Arm, side: 'left' | 'right', kerbOf: KerbTracer, beside: BesideKerb): Facing {
  const otherSide = side === 'right' ? 'left' : 'right';
  const ownKerb = side === 'right' ? own.gateRight : own.gateLeft;
  const otherKerb = side === 'right' ? other.gateLeft : other.gateRight;
  const ownOut = side === 'right' ? own.outRight - own.carRight : own.outLeft - own.carLeft;
  const otherOut = side === 'right' ? other.outLeft - other.carLeft : other.outRight - other.carRight;
  // Each kerb traced as far again as the other could reach, so the nearest point on it is on it —
  // and to the same length whichever of the pair is asking, so both find the same line between
  // them and the two can share one trace. Traced only once something asks, which most never do:
  // see `behindTheOther`.
  const settled = once(() => {
    const reach = Math.max(
      reachOf(own, ownKerb, ownOut, other, otherKerb, otherOut),
      reachOf(other, otherKerb, otherOut, own, ownKerb, ownOut),
    );
    const traced = reach + ownOut + otherOut;
    return {
      reach,
      own: kerbLine(kerbOf(own, side, traced), own.gateCenter, own.gateHeading),
      other: kerbLine(kerbOf(other, otherSide, traced), other.gateCenter, other.gateHeading),
    };
  });
  return {
    // A road's own left and right are the spline's where it leaves the junction toward increasing
    // `u`, and swapped where it leaves toward decreasing `u`.
    sign: ((side === 'right' ? 1 : -1) * own.dir) as 1 | -1,
    own: () => settled().own,
    other: () => settled().other,
    otherSide,
    otherPaves: beside(other, otherSide),
    otherGate: other.gateCenter,
    otherHeading: other.gateHeading,
    reach: () => settled().reach,
    gate: own.gateCenter,
    heading: own.gateHeading,
  };
}

function once<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

/**
 * Whether every corner of this side's pavement, as far out as any reach could be, is behind the
 * neighbour's gate.
 *
 * Ground behind a gate is never that road's — see `fromKerb` — so then none of this pavement is
 * nearer the neighbour, and its kerb need not even be traced. Which is most of a city: round a right
 * angle with a corner as deep as the pavement is wide, the gate is set back exactly as far as the
 * other road's pavement reaches. The sweep lays the pavement straight between stations, so its
 * corners at the stations bound all of it; a few centimetres are spared for the chord.
 */
function behindTheOther(frames: Frame[], sections: CrossSection[], facing: Facing): boolean {
  for (let i = 0; i < frames.length; i++) {
    // As far as any reach could be, which needs no kerb traced to know.
    const near =
      along(frames[i], facing) <= MAX_REACH ||
      (i > 0 && along(frames[i - 1], facing) <= MAX_REACH) ||
      (i + 1 < frames.length && along(frames[i + 1], facing) <= MAX_REACH);
    if (!near) continue;
    const section = sections[i];
    for (const l of [section.verts[facing.sign > 0 ? CURB_TOP_R : CURB_TOP_L].l, outerOf(section, facing.sign)]) {
      const at = { x: frames[i].position.x + frames[i].right.x * l, z: frames[i].position.z + frames[i].right.z * l };
      if (dot2(sub2(at, facing.otherGate), facing.otherHeading) >= -BEHIND_MARGIN) return false;
    }
  }
  return true;
}

/** How far behind a gate every corner has to be for none of the pavement between them to pass it, m. */
const BEHIND_MARGIN = 0.05;

/** How far past its gate one arm's pavement can overlap another's at all, m. */
function reachOf(own: Arm, ownKerb: Vec2, ownOut: number, other: Arm, otherKerb: Vec2, otherOut: number): number {
  // Two pavements from lines at an angle θ have parted once they are their two widths apart, which
  // is that sum over sin θ along either — plus however far the gates themselves are apart. Past a
  // right angle they part at least as fast as at one: two arms of a road running straight through
  // have a sine of nothing, and taking that at its word searched 120 m of road that cannot overlap.
  const sine =
    dot2(own.gateHeading, other.gateHeading) < 0
      ? 1
      : Math.abs(own.gateHeading.x * other.gateHeading.z - own.gateHeading.z * other.gateHeading.x);
  const apart = dot2(sub2(otherKerb, ownKerb), own.gateHeading);
  return Math.min(MAX_REACH, (ownOut + otherOut) / Math.max(sine, 1e-3) + Math.max(0, apart) + ownOut);
}

/** No pavement is clipped further than this from its gate, however shallow the angle. */
const MAX_REACH = 120;

function withinReach(frame: Frame, facing: Facing): boolean {
  return along(frame, facing) <= facing.reach();
}

/** How far a station is along this road past its gate. */
function along(frame: Frame, facing: Facing): number {
  return dot2(sub2({ x: frame.position.x, z: frame.position.z }, facing.gate), facing.heading);
}

/** Distance from a kerb, or infinity for a point behind its gate, where its road does not reach. */
function fromKerb(p: Vec2, kerb: KerbLine): number {
  if (dot2(sub2(p, kerb.gate), kerb.heading) < -1e-6) return Infinity;
  return nearestOn(p, kerb);
}

/** Distance from the nearest point of a kerb, wherever the point is. */
function nearestOn(p: Vec2, kerb: KerbLine): number {
  const along = dot2(sub2(p, kerb.gate), kerb.heading);
  const pts = kerb.points;
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.z - pts[0].z);
  const segment = (k: number) => {
    const a = pts[k];
    const b = pts[k + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = dx * dx + dz * dz;
    const t = len > 1e-12 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / len, 0, 1) : 0;
    return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
  };
  // Started from the segment about as far along as the point is, which is nearly always the
  // nearest, so that every other one whose middle is further than that plus half its own length is
  // passed over without being projected onto.
  const n = pts.length - 1;
  const first = Math.min(n - 1, Math.max(0, Math.floor(Math.max(0, along) / KERB_SPACING)));
  let best = segment(first);
  for (let k = 0; k < n; k++) {
    if (k === first) continue;
    const m = kerb.mids[k];
    const mx = m.x - p.x;
    const mz = m.z - p.z;
    const reach = best + kerb.halves[k];
    if (mx * mx + mz * mz > reach * reach) continue;
    best = Math.min(best, segment(k));
  }
  return best;
}

/**
 * How far a point is past a kerb onto its road's carriageway, and negative for how far it is off it
 * on the other side; minus infinity behind the road's gate, where its carriageway does not reach.
 *
 * Signed by the kerb's nearest stretch: the kerb is traced from the gate outward, so its road is to
 * the left of it when it is the road's right kerb and to the right when it is the left one.
 */
function ontoCarriageway(p: Vec2, kerb: KerbLine, side: 'left' | 'right'): number {
  if (dot2(sub2(p, kerb.gate), kerb.heading) < -1e-6) return -Infinity;
  const pts = kerb.points;
  if (pts.length < 2) return -Infinity;
  let best = Infinity;
  let signed = -Infinity;
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = dx * dx + dz * dz;
    if (len < 1e-12) continue;
    const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / len, 0, 1);
    const ox = p.x - (a.x + dx * t);
    const oz = p.z - (a.z + dz * t);
    const d = Math.hypot(ox, oz);
    if (d >= best) continue;
    best = d;
    // The stretch's own right is its direction turned a quarter to the right — see `right2`.
    const right = (-dz * ox + dx * oz) / Math.sqrt(len);
    signed = side === 'right' ? -right : right;
    signed = Math.sign(signed) * d || 0;
  }
  return signed;
}

/** About how far apart a traced kerb's points are, m — only a guess where to start looking. */
const KERB_SPACING = 2;

/**
 * How far out this station's pavement may reach on this side before the ground is the
 * neighbour's, as a lateral offset; or null where the whole of it is nearer this road.
 */
function clipAt(frame: Frame, section: CrossSection, facing: Facing): number | null {
  const sign = facing.sign;
  const kerb = section.verts[sign > 0 ? CURB_TOP_R : CURB_TOP_L].l;
  const outer = outerOf(section, sign);
  if (Math.abs(outer - kerb) < 1e-6) return null;

  const at = (l: number): Vec2 => ({
    x: frame.position.x + frame.right.x * l,
    z: frame.position.z + frame.right.z * l,
  });
  // Positive where the ground is nearer the neighbour's kerb than this road's own — or, beside a
  // neighbour that paves nothing there, where it is past that kerb onto its carriageway.
  const own = facing.own();
  const other = facing.other();
  const nearer = facing.otherPaves
    ? (l: number) => fromKerb(at(l), own) - fromKerb(at(l), other)
    : (l: number) => ontoCarriageway(at(l), other, facing.otherSide);
  if (!(nearer(outer) > 1e-6)) return null;
  if (nearer(kerb) >= 0) return kerb;

  // Where the two distances are equal, by regula falsi with the Illinois step: both distances are
  // close to linear across a pavement, so it lands in a few steps where halving took fifty.
  let lo = kerb;
  let hi = outer;
  let flo = nearer(lo);
  let fhi = nearer(hi);
  let side = 0;
  let root = (lo + hi) / 2;
  for (let k = 0; k < ROOT_STEPS && Math.abs(hi - lo) > ROOT_TOLERANCE; k++) {
    root = (lo * fhi - hi * flo) / (fhi - flo);
    // Halved instead where the secant has nowhere to go: a distance from behind a gate is infinite.
    if (!(root > lo && root < hi)) root = (lo + hi) / 2;
    const f = nearer(root);
    if (Math.abs(f) <= 1e-12) break;
    if (f > 0) {
      hi = root;
      fhi = f;
      if (side === 1) flo /= 2;
      side = 1;
    } else {
      lo = root;
      flo = f;
      if (side === -1) fhi /= 2;
      side = -1;
    }
  }
  return root;
}

/** How closely the line between two kerbs is found across a pavement, m, and in how many steps. */
const ROOT_TOLERANCE = 1e-9;
const ROOT_STEPS = 60;

/**
 * How far out a section is paved on one side, as a lateral offset: out to the furthest slot any
 * strip is laid to. A verge the profile refused still has its slot, and that is not pavement.
 */
function outerOf(section: CrossSection, sign: 1 | -1): number {
  let outer = section.verts[sign > 0 ? CURB_TOP_R : CURB_TOP_L].l;
  for (const strip of section.strips) {
    for (const slot of [strip.a, strip.b]) {
      if (sign > 0 ? slot < CURB_TOP_R : slot > CURB_TOP_L) continue;
      outer = sign > 0 ? Math.max(outer, section.verts[slot].l) : Math.min(outer, section.verts[slot].l);
    }
  }
  return outer;
}

const CURB_TOP_L = ROAD_SLOT_START - 1;
const CURB_TOP_R = ROAD_SLOT_START + ROAD_SLOT_COUNT;

/** The slots on one side of the carriageway, from the kerb top outward. */
function sideSlots(sign: 1 | -1): number[] {
  const out: number[] = [];
  if (sign > 0) for (let s = CURB_TOP_R; s < SECTION_VERTEX_COUNT; s++) out.push(s);
  else for (let s = CURB_TOP_L; s >= 0; s--) out.push(s);
  return out;
}

/**
 * The section with every slot on one side pulled in to `limit`, and its height and texture
 * coordinate read off the section where the slots cross it, so the pavement ends where it was
 * going to be rather than tilting to meet the line.
 */
function clipped(section: CrossSection, sign: 1 | -1, limit: number): CrossSection {
  const slots = sideSlots(sign);
  const verts: SectionVertex[] = section.verts.slice();
  const past = (l: number) => (l - limit) * sign > 1e-9;
  let h = section.verts[slots[0]].h;
  let uv = section.verts[slots[0]].uv;
  for (let k = 0; k + 1 < slots.length; k++) {
    const a = section.verts[slots[k]];
    const b = section.verts[slots[k + 1]];
    if (b.ground) break;
    if (past(b.l) && !past(a.l)) {
      const t = clamp((limit - a.l) / (b.l - a.l), 0, 1);
      h = a.h + (b.h - a.h) * t;
      uv = a.uv + (b.uv - a.uv) * t;
      break;
    }
    h = b.h;
    uv = b.uv;
  }
  let moved = false;
  for (const slot of slots) {
    const v = section.verts[slot];
    if (!past(v.l)) continue;
    verts[slot] = v.ground ? { ...v, l: limit } : { ...v, l: limit, h, uv };
    moved = true;
  }
  return moved ? { ...section, verts } : section;
}
