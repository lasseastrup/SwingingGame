import { uid } from '../core/uid';
import { lerp } from '../core/xz';

export type MaterialKey = 'asphalt' | 'concrete' | 'grass' | 'paintWhite' | 'paintYellow';

/**
 * A road cross-section, described by the things a user actually wants to set:
 * how many lanes each way, how wide, whether there are sidewalks.
 *
 * Lateral offsets throughout are signed with **positive = right of travel**
 * (see `core/xz.ts`). "Left" lanes are the ones running against the spline's
 * direction, "right" lanes run with it.
 */
export interface Profile {
  id: string;
  name: string;
  /**
   * Lanes on the left of the centreline, looking along increasing `u`.
   *
   * Which way they *run* depends on the driving side: keeping to the right puts
   * with-the-spline traffic on the right of the centreline, and keeping to the
   * left puts it on the left. `laneOffsets` is the one place that resolves it.
   */
  lanesLeft: number;
  /** Lanes on the right of the centreline, looking along increasing `u`. */
  lanesRight: number;
  laneWidth: number;
  /** Central reservation width; 0 for none. */
  medianWidth: number;
  /** Paved shoulder outside the outermost lane on each side. */
  shoulderWidth: number;
  sidewalkLeft: boolean;
  sidewalkRight: boolean;
  sidewalkWidth: number;
  curbHeight: number;
  curbWidth: number;
  /**
   * Signed speed limit, in metres per second. 0 leaves it to be derived.
   *
   * Authored rather than guessed, and the two coexist because they answer
   * different questions. Before this field existed a lane's free-flow speed came
   * out of its width — `2.6 * width + 3`, clamped — which is a decent guess at
   * "how fast does a road this size feel", and it is still what an unset profile
   * gets. What it cannot express is a wide road that is signed slow, or a narrow
   * one that is not, and those are exactly the cases somebody reaches for a
   * limit to say.
   *
   * Zero rather than a nullable, because a profile is plain data that crosses a
   * save file and two more language boundaries, and every one of them would need
   * its own answer to what "absent" looks like. Zero is not a speed limit any
   * road has, so it is free to mean "the width still decides".
   */
  speedLimit: number;
  /**
   * How much of the traffic at a junction is willing to come down this road.
   *
   * Relative, not absolute: only the ratio between the roads meeting at a node
   * matters, so 1 is "an ordinary road" and everything else is read against it.
   * A service road at 0.2 takes about a fifth of the traffic an equally-turned
   * ordinary road would, and a trunk road at 3 takes three times.
   *
   * It has two effects, and they are the same idea applied at two layers:
   *
   * - **A driver's choice.** `pickExit` and `chooseTurn` already weight a turn
   *   by how sharp it is; the destination's weight multiplies that, so a minor
   *   road is a less likely way out of a junction than the road carrying on.
   * - **What the lane markings commit to.** A destination has to be worth a lane
   *   before an approach gives one over to it — see `assign`. Without this, a
   *   four-lane arterial meeting a driveway handed the driveway a dedicated
   *   turn lane and left half the carriageway unable to carry straight on,
   *   because the assignment had no way to tell the two roads apart.
   *
   * Clamped to something non-negative wherever it is read: a weight of zero is a
   * road nothing chooses, which is a closure and belongs in an event rather than
   * in the cross-section.
   */
  weight: number;
  /** Cross slope as a fraction, crowned at the centreline. 0.02 = 2%. */
  camber: number;
  /** Grass skirt swept outward from the outer edge down to ground level. */
  vergeWidth: number;
  /**
   * Whether to emit that skirt at all.
   *
   * For a host that has its own ground. The skirt is the only part of the section
   * that claims to be the surroundings rather than the road, so it is the only part
   * worth being able to refuse: without it the mesh stops at the outer edge of the
   * footway and whatever is underneath — terrain, a floor, nothing — is what shows.
   *
   * A flag rather than a width of zero, because those are two different things and
   * the difference is visible. `vergeWidth: 0` puts the verge vertex directly below
   * the footway edge and still emits the strip, so the skirt becomes a vertical
   * curtain closing the mesh at the kerb line — which is useful, and is what you
   * want if the ground underneath does not quite reach. Refusing the strip leaves an
   * open edge instead, which is what you want if it does.
   */
  verge: boolean;
  /**
   * Whether to close the road off underneath, turning the ribbon into a slab.
   *
   * For a road that is not lying on the ground: a bridge deck, a flyover, a road over a void in a
   * level built around it. Without it the sweep emits a surface with no thickness, and from below —
   * or from anywhere, with backface culling off — the road is either invisible or inside out.
   *
   * Normally paired with `verge: false`. The verge is a skirt down to grade, which is the other
   * answer to the same question and assumes there is ground to meet; a slab assumes there is not.
   * Both together is a deck with grass hanging off the sides of it, which is allowed rather than
   * prevented — a rule that quietly turned one of them off would be worse than the picture.
   */
  underside: boolean;
  /**
   * How thick the slab is, in metres, measured straight down from the surface.
   *
   * Constant thickness rather than a flat soffit: it makes the number mean the one thing somebody
   * setting it expects, and the sides come out exactly this tall. A real deck's soffit is flat and
   * the difference is the camber fall, under 120 mm on any profile this allows.
   */
  undersideDepth: number;
}

export const DEFAULT_PROFILE: Omit<Profile, 'id' | 'name'> = {
  lanesLeft: 1,
  lanesRight: 1,
  laneWidth: 3.5,
  medianWidth: 0,
  shoulderWidth: 0.5,
  speedLimit: 0,
  weight: 1,
  sidewalkLeft: true,
  sidewalkRight: true,
  sidewalkWidth: 2.0,
  curbHeight: 0.15,
  curbWidth: 0.3,
  camber: 0.02,
  vergeWidth: 4.0,
  verge: true,
  underside: false,
  undersideDepth: 0.4,
};

export function makeProfile(name: string, overrides: Partial<Profile> = {}): Profile {
  return { id: uid('prof'), name, ...DEFAULT_PROFILE, ...overrides };
}

/** Presets offered in the section inspector. */
export function defaultProfileLibrary(): Profile[] {
  return [
    makeProfile('Residential street'),
    makeProfile('Two-lane avenue', {
      lanesLeft: 2,
      lanesRight: 2,
      sidewalkWidth: 2.5,
      shoulderWidth: 0.4,
    }),
    makeProfile('Divided boulevard', {
      lanesLeft: 2,
      lanesRight: 2,
      medianWidth: 3.0,
      sidewalkWidth: 3.0,
    }),
    makeProfile('Country road', {
      lanesLeft: 1,
      lanesRight: 1,
      laneWidth: 3.25,
      shoulderWidth: 1.2,
      sidewalkLeft: false,
      sidewalkRight: false,
      vergeWidth: 6,
    }),
    makeProfile('Highway', {
      lanesLeft: 3,
      lanesRight: 3,
      laneWidth: 3.75,
      medianWidth: 4.0,
      shoulderWidth: 2.5,
      sidewalkLeft: false,
      sidewalkRight: false,
      vergeWidth: 8,
    }),
  ];
}

// ---------------------------------------------------------------------------
// Cross-section geometry
// ---------------------------------------------------------------------------

export interface SectionVertex {
  /** Lateral offset from the centreline, positive to the right of travel. */
  l: number;
  /** Height above the centreline point. */
  h: number;
  /** Across-surface texture coordinate, in metres, so textures tile at real scale. */
  uv: number;
  /**
   * Verge vertices sit on the ground rather than at a fixed height above the
   * road, so an elevated road automatically grows an embankment down to grade.
   * The sweep resolves this per frame; `h` is ignored for these.
   */
  ground?: boolean;
}

export interface SectionStrip {
  a: number;
  b: number;
  mat: MaterialKey;
}

/**
 * A cross-section with a **fixed vertex count**, whatever the profile.
 *
 * This is the key to blending sections. Two profiles with different lane counts
 * still produce the same slots, so a transition is a per-vertex lerp rather
 * than a topology change. Features that are absent (a missing sidewalk) collapse
 * to zero width instead of removing vertices; the sweep culls the resulting
 * degenerate triangles, and a section transition that turns a sidewalk on shows
 * the curb growing out of the road surface.
 *
 * Lane *markings* are deliberately not part of this — they are generated from
 * the profile separately, so lane count can change without disturbing the
 * surface tessellation.
 */
export interface CrossSection {
  verts: SectionVertex[];
  strips: SectionStrip[];
  /** Outermost paved edge offsets, used for junction trim maths. */
  edgeLeft: number;
  edgeRight: number;
  /** Carriageway (drivable surface) edges, excluding curb and sidewalk. */
  carriagewayLeft: number;
  carriagewayRight: number;
  /**
   * Slab thickness in metres, or 0 for a surface with no underside.
   *
   * On the section rather than read from the profile where it is used, because the sweep is given
   * sections and not profiles — and because a section is what blending produces, so a road that
   * changes from a slab to a plain surface tapers the thickness the same way it tapers its width.
   */
  underside: number;
}

/** Road-surface samples per side of the crown. */
const HALF_SAMPLES = 6;
const ROAD_SAMPLES = HALF_SAMPLES * 2 + 1;

/** Slot indices, laid out left to right. */
const I_VERGE_L = 0;
const I_WALK_OUT_L = 1;
const I_WALK_IN_L = 2;
const I_CURB_TOP_L = 3;
const I_ROAD_0 = 4;
const I_CURB_TOP_R = I_ROAD_0 + ROAD_SAMPLES;
const I_WALK_IN_R = I_CURB_TOP_R + 1;
const I_WALK_OUT_R = I_WALK_IN_R + 1;
const I_VERGE_R = I_WALK_OUT_R + 1;
export const SECTION_VERTEX_COUNT = I_VERGE_R + 1;

/**
 * The contiguous, strictly monotonic run of road-surface vertices.
 *
 * Exported because it is the only part of the layout that can be safely
 * searched by lateral offset: the curb and sidewalk slots collapse onto the
 * carriageway edge when a feature is switched off, so those slots can tie and
 * a naive scan across the whole list picks the wrong pair.
 */
export const ROAD_SLOT_START = I_ROAD_0;
export const ROAD_SLOT_COUNT = ROAD_SAMPLES;

/**
 * The outermost paved slots, which are what a slab hangs from.
 *
 * The verge slots are further out again and deliberately not these: a verge is grade, not road, and
 * a slab that took its width from one would hang a soffit under the grass. When a profile refuses
 * its footways these collapse onto the carriageway edge, which is the right answer — the slab is
 * then as wide as the tarmac.
 */
export const EDGE_SLOT_LEFT = I_WALK_OUT_L;
export const EDGE_SLOT_RIGHT = I_WALK_OUT_R;

/**
 * The across-surface texture coordinate at each carriageway edge — the kerb line.
 *
 * Exposed because the junction has to continue this mapping round its corners, and the only way to
 * do that is to be told where the road left off. The alternative is for the corner to rebuild the
 * cross-section itself and read the same slot, which is the same recipe written twice and one of
 * them eventually reading a different slot.
 */
export function kerbUVs(section: CrossSection): { left: number; right: number } {
  return {
    left: section.verts[I_ROAD_0].uv,
    right: section.verts[I_ROAD_0 + ROAD_SAMPLES - 1].uv,
  };
}

/** How far the top of the curb leans back from its base. */
const CURB_BATTER = 0.02;
/** Sidewalks fall this fraction toward the road so water runs off. */
// SWING: level footways (was 0.015): the kerb top and the footway then lie in one plane and the sweep
// paves them as one strip, which halves the thin strips the game has to subdivide for bending.
export const WALK_SLOPE = 0;

/**
 * Largest fall from crown to carriageway edge, in metres.
 *
 * Camber is a *slope*, so on a wide road an unbounded cross-fall gets deep
 * fast: a six-lane highway at 2% dishes 0.32 m, and the GUI allows steeper.
 * Real wide roads crown each carriageway separately rather than dishing half a
 * metre, and capping the fall keeps the road surface within a known band of the
 * centreline — which is what lets the grass plane sit safely beneath it.
 */
const MAX_CAMBER_FALL = 0.12;

/**
 * How far the surrounding grade sits below a road's reference height.
 *
 * The ground plane and the outer edge of every verge both live at this level,
 * so they meet exactly. It must exceed `MAX_CAMBER_FALL`: when it did not, the
 * cambered road edges sank *below* the ground plane and the plane drew over
 * them, leaving only the crown visible — a road that looked two metres wide
 * with grass where its outer lanes should be.
 */
export const GRADE_DROP = 0.2;

/** Where the paved carriageway ends on each side, as a lateral offset. */
export function carriagewayEdges(p: Profile): { left: number; right: number } {
  const halfMedian = p.medianWidth * 0.5;
  return {
    left: -(halfMedian + p.lanesLeft * p.laneWidth + p.shoulderWidth),
    right: halfMedian + p.lanesRight * p.laneWidth + p.shoulderWidth,
  };
}

/** Height of the road surface at a lateral offset, from the crown. */
export function surfaceHeight(p: Profile, lateral: number): number {
  return -Math.min(p.camber * Math.abs(lateral), MAX_CAMBER_FALL);
}

export interface FootwayOffset {
  side: 'left' | 'right';
  /** Lateral offset of the footway's centreline from the spline. */
  lateral: number;
  width: number;
  /** Height of that centreline above the profile's reference. */
  height: number;
}

/**
 * The walkable strip on each side of the road, as a centreline rather than a
 * pair of edges.
 *
 * Derived from the same edges `buildCrossSection` sweeps, because a footway a
 * pedestrian walks down and a footway drawn on screen have to be the same
 * footway. It is the walk network's equivalent of `laneOffsets`, and it exists
 * for the same reason: the lateral geometry is the road system's to know, and
 * everything downstream should be handed the answer.
 */
export function footwayOffsets(p: Profile): FootwayOffset[] {
  return footwaysOf(buildCrossSection(p));
}

/**
 * The same thing, read off a cross-section that has already been resolved.
 *
 * This is the one the walk network actually uses, and the reason it exists is
 * that a footway's offset is not a property of a profile alone. A turn pocket
 * flares the carriageway out on the approach to a junction, and a section
 * change tapers one profile into another over tens of metres; both move the
 * kerb, and a footway placed from the unflared, unblended profile ends up on
 * the road for the last thirty metres of every approach. `ProfileEvaluator`
 * already answers "what does the road look like here" with both applied, so
 * this reads the answer rather than deriving a second one.
 */
export function footwaysOf(section: CrossSection): FootwayOffset[] {
  const out: FootwayOffset[] = [];
  const sides = [
    { side: 'left' as const, inner: I_WALK_IN_L, outer: I_WALK_OUT_L },
    { side: 'right' as const, inner: I_WALK_IN_R, outer: I_WALK_OUT_R },
  ];

  for (const { side, inner, outer } of sides) {
    const a = section.verts[inner];
    const b = section.verts[outer];
    const width = Math.abs(b.l - a.l);
    if (width <= MIN_FOOTWAY) continue;
    out.push({
      side,
      lateral: (a.l + b.l) * 0.5,
      width,
      height: (a.h + b.h) * 0.5,
    });
  }
  return out;
}

/** Narrower than this and it is a kerb upstand, not somewhere to walk. */
const MIN_FOOTWAY = 0.8;

export function buildCrossSection(p: Profile): CrossSection {
  const { left: carriagewayLeft, right: carriagewayRight } = carriagewayEdges(p);

  const surfaceH = (l: number) => surfaceHeight(p, l);
  const edgeHL = surfaceH(carriagewayLeft);
  const edgeHR = surfaceH(carriagewayRight);

  const verts: SectionVertex[] = new Array(SECTION_VERTEX_COUNT);

  // --- road surface, with an explicit vertex at the crown ---------------
  for (let i = 0; i < ROAD_SAMPLES; i++) {
    let l: number;
    if (i < HALF_SAMPLES) l = carriagewayLeft * ((HALF_SAMPLES - i) / HALF_SAMPLES);
    else if (i === HALF_SAMPLES) l = 0;
    else l = carriagewayRight * ((i - HALF_SAMPLES) / HALF_SAMPLES);
    verts[I_ROAD_0 + i] = { l, h: surfaceH(l), uv: l };
  }

  // --- left curb and sidewalk -------------------------------------------
  const walkL = p.sidewalkLeft;
  const curbWL = walkL ? p.curbWidth : 0;
  const curbHL = walkL ? p.curbHeight : 0;
  const walkWL = walkL ? p.sidewalkWidth : 0;
  const walkInL = carriagewayLeft - curbWL;
  const walkOutL = walkInL - walkWL;

  verts[I_CURB_TOP_L] = {
    l: carriagewayLeft - CURB_BATTER * (walkL ? 1 : 0),
    h: edgeHL + curbHL,
    uv: carriagewayLeft,
  };
  verts[I_WALK_IN_L] = { l: walkInL, h: edgeHL + curbHL, uv: walkInL };
  verts[I_WALK_OUT_L] = {
    l: walkOutL,
    h: edgeHL + curbHL + walkWL * WALK_SLOPE,
    uv: walkOutL,
  };
  verts[I_VERGE_L] = { l: walkOutL - p.vergeWidth, h: 0, uv: walkOutL - p.vergeWidth, ground: true };

  // --- right curb and sidewalk ------------------------------------------
  const walkR = p.sidewalkRight;
  const curbWR = walkR ? p.curbWidth : 0;
  const curbHR = walkR ? p.curbHeight : 0;
  const walkWR = walkR ? p.sidewalkWidth : 0;
  const walkInR = carriagewayRight + curbWR;
  const walkOutR = walkInR + walkWR;

  verts[I_CURB_TOP_R] = {
    l: carriagewayRight + CURB_BATTER * (walkR ? 1 : 0),
    h: edgeHR + curbHR,
    uv: carriagewayRight,
  };
  verts[I_WALK_IN_R] = { l: walkInR, h: edgeHR + curbHR, uv: walkInR };
  verts[I_WALK_OUT_R] = {
    l: walkOutR,
    h: edgeHR + curbHR + walkWR * WALK_SLOPE,
    uv: walkOutR,
  };
  verts[I_VERGE_R] = { l: walkOutR + p.vergeWidth, h: 0, uv: walkOutR + p.vergeWidth, ground: true };

  // --- strips ------------------------------------------------------------
  // The verge strips are the two the caller may refuse; everything else is road.
  // Left in place as a pair so the section stays symmetric — a profile does not get
  // to have grass down one side and open edge down the other.
  const strips: SectionStrip[] = [
    ...(p.verge ? [{ a: I_VERGE_L, b: I_WALK_OUT_L, mat: 'grass' as MaterialKey }] : []),
    { a: I_WALK_OUT_L, b: I_WALK_IN_L, mat: 'concrete' },
    { a: I_WALK_IN_L, b: I_CURB_TOP_L, mat: 'concrete' },
    { a: I_CURB_TOP_L, b: I_ROAD_0, mat: 'concrete' }, // curb face
  ];
  for (let i = 0; i < ROAD_SAMPLES - 1; i++) {
    strips.push({ a: I_ROAD_0 + i, b: I_ROAD_0 + i + 1, mat: 'asphalt' });
  }
  strips.push(
    { a: I_ROAD_0 + ROAD_SAMPLES - 1, b: I_CURB_TOP_R, mat: 'concrete' }, // curb face
    { a: I_CURB_TOP_R, b: I_WALK_IN_R, mat: 'concrete' },
    { a: I_WALK_IN_R, b: I_WALK_OUT_R, mat: 'concrete' },
  );
  if (p.verge) strips.push({ a: I_WALK_OUT_R, b: I_VERGE_R, mat: 'grass' });

  assignSurfaceUVs(verts);

  return {
    verts,
    strips,
    edgeLeft: walkOutL,
    edgeRight: walkOutR,
    carriagewayLeft,
    carriagewayRight,
    underside: p.underside ? Math.max(0, p.undersideDepth) : 0,
  };
}

/**
 * Set each vertex's across-surface texture coordinate to the true distance
 * travelled over the surface, not its lateral offset.
 *
 * The two differ wherever the section climbs: a kerb face rises 150 mm across
 * a 20 mm lateral step, so using lateral offset gives it a UV span of almost
 * zero. That is not merely a stretched texture — a strip with no UV extent has
 * a degenerate tangent frame, so its normal map resolves to noise and the kerb
 * renders as a band of dark speckle down both sides of every road. Measuring
 * along the surface gives every strip a real width to map into.
 */
function assignSurfaceUVs(verts: SectionVertex[]): void {
  let travelled = 0;
  verts[0].uv = verts[0].l;
  for (let i = 1; i < verts.length; i++) {
    travelled += Math.hypot(verts[i].l - verts[i - 1].l, verts[i].h - verts[i - 1].h);
    verts[i].uv = verts[0].l + travelled;
  }
}

/** Per-vertex lerp between two fixed-slot cross-sections. */
export function blendCrossSections(a: CrossSection, b: CrossSection, t: number): CrossSection {
  const verts: SectionVertex[] = new Array(SECTION_VERTEX_COUNT);
  for (let i = 0; i < SECTION_VERTEX_COUNT; i++) {
    const va = a.verts[i];
    const vb = b.verts[i];
    verts[i] = {
      l: lerp(va.l, vb.l, t),
      h: lerp(va.h, vb.h, t),
      uv: lerp(va.uv, vb.uv, t),
      ground: va.ground || vb.ground,
    };
  }
  return {
    verts,
    // Whichever side has more of them, which is the same OR the `ground` flag above
    // takes and for the same reason: a verge survives a blend from either side. The
    // two sections differ in strip count only when one of them refused its verge, and
    // taking A's regardless would make the result depend on which profile the span
    // happened to name first — a road with grass down it or not according to the
    // direction it was drawn in.
    strips: b.strips.length > a.strips.length ? b.strips : a.strips,
    edgeLeft: lerp(a.edgeLeft, b.edgeLeft, t),
    edgeRight: lerp(a.edgeRight, b.edgeRight, t),
    carriagewayLeft: lerp(a.carriagewayLeft, b.carriagewayLeft, t),
    carriagewayRight: lerp(a.carriagewayRight, b.carriagewayRight, t),
    // Lerped like a width, so a road that stops being a slab thins out over the transition rather
    // than losing its underside at one station. From nothing to something the same way: the sweep
    // treats a thickness under a millimetre as none, so the slab starts where it is worth seeing.
    underside: lerp(a.underside, b.underside, t),
  };
}

// ---------------------------------------------------------------------------
// Lane markings
// ---------------------------------------------------------------------------

export type MarkingKind = 'solid' | 'dashed' | 'double';

export interface LaneMarking {
  lateral: number;
  kind: MarkingKind;
  color: 'paintWhite' | 'paintYellow';
  width: number;
}

const LINE_W = 0.12;

/**
 * The same road with a turn pocket part-way flared in.
 *
 * `amount` is a *fraction* of a lane, and the fractional count is the whole
 * trick. `buildCrossSection` treats the lane count as a continuous width, so
 * the carriageway edge slides out smoothly along the taper; and the divider
 * loop in `laneMarkings` runs `i < lanesLeft`, so the moment the count passes a
 * whole number an extra lane line appears — exactly where the pocket's own line
 * belongs. One arithmetic change covers both the surface and the paint.
 */
export function widenProfile(p: Profile, side: 'left' | 'right', amount: number): Profile {
  if (amount <= 0) return p;
  return side === 'left'
    ? { ...p, lanesLeft: p.lanesLeft + amount }
    : { ...p, lanesRight: p.lanesRight + amount };
}

/** One traffic lane, as a position and a direction of travel. */
export interface LaneOffset {
  /** Signed offset from the centreline, positive to the right of increasing `u`. */
  lateral: number;
  width: number;
  /** Direction of travel along the spline. */
  dir: 1 | -1;
  /** 0 is the lane nearest the centreline; increasing runs outward. */
  index: number;
}

/**
 * Where each traffic lane sits, and which way it runs.
 *
 * The companion to `laneMarkings`: that returns the *lines*, this returns the
 * *lanes* between them, from the same profile fields and immediately below it
 * so the two cannot quietly drift apart.
 *
 * Direction comes from the driving side. Traffic keeping right puts
 * with-the-spline lanes on the right of the centreline; keeping left puts them
 * on the left. `approachSide` in the signal placement already assumed exactly
 * this — it stands the mast on the arm's left half for right-hand driving,
 * which is only the approach side if the lanes flip — so resolving it here
 * makes the two agree rather than introducing a new convention.
 */
export function laneOffsets(p: Profile, drivingSide: 'left' | 'right'): LaneOffset[] {
  const halfMedian = p.medianWidth * 0.5;
  const withSpline: 1 | -1 = drivingSide === 'right' ? 1 : -1;
  const out: LaneOffset[] = [];

  for (let i = 0; i < p.lanesRight; i++) {
    out.push({
      lateral: halfMedian + (i + 0.5) * p.laneWidth,
      width: p.laneWidth,
      dir: withSpline,
      index: i,
    });
  }
  for (let i = 0; i < p.lanesLeft; i++) {
    out.push({
      lateral: -(halfMedian + (i + 0.5) * p.laneWidth),
      width: p.laneWidth,
      dir: (withSpline === 1 ? -1 : 1) as 1 | -1,
      index: i,
    });
  }
  return out;
}

/**
 * Marking positions derived from the lane layout.
 *
 * Kept separate from the surface tessellation so that changing lane count is a
 * marking change, not a retopology.
 */
export function laneMarkings(p: Profile, drivingSide: 'left' | 'right'): LaneMarking[] {
  const out: LaneMarking[] = [];
  const halfMedian = p.medianWidth * 0.5;

  // Centre: a divided road gets an edge line on each side of the median,
  // an undivided one gets a single centre line.
  if (p.medianWidth > 0.05) {
    if (p.lanesLeft > 0) out.push({ lateral: -halfMedian, kind: 'solid', color: 'paintWhite', width: LINE_W });
    if (p.lanesRight > 0) out.push({ lateral: halfMedian, kind: 'solid', color: 'paintWhite', width: LINE_W });
  } else if (p.lanesLeft > 0 && p.lanesRight > 0) {
    // Yellow centre line is the North American convention; most of Europe uses
    // white. Tie it to driving side as a rough stand-in for region.
    out.push({
      lateral: 0,
      kind: p.lanesLeft + p.lanesRight > 2 ? 'double' : 'dashed',
      color: drivingSide === 'right' ? 'paintYellow' : 'paintWhite',
      width: LINE_W,
    });
  }

  // Lane dividers within each direction.
  for (let i = 1; i < p.lanesLeft; i++) {
    out.push({
      lateral: -(halfMedian + i * p.laneWidth),
      kind: 'dashed',
      color: 'paintWhite',
      width: LINE_W,
    });
  }
  for (let i = 1; i < p.lanesRight; i++) {
    out.push({
      lateral: halfMedian + i * p.laneWidth,
      kind: 'dashed',
      color: 'paintWhite',
      width: LINE_W,
    });
  }

  // Edge lines, set just inside the shoulder.
  const inset = Math.min(p.shoulderWidth, 0.3) + LINE_W;
  if (p.lanesLeft > 0) {
    out.push({
      lateral: -(halfMedian + p.lanesLeft * p.laneWidth) - inset + LINE_W,
      kind: 'solid',
      color: 'paintWhite',
      width: LINE_W,
    });
  }
  if (p.lanesRight > 0) {
    out.push({
      lateral: halfMedian + p.lanesRight * p.laneWidth + inset - LINE_W,
      kind: 'solid',
      color: 'paintWhite',
      width: LINE_W,
    });
  }

  return out;
}

/** Total lanes, used by the traffic-control rules and roundabout sizing. */
export const totalLanes = (p: Profile): number => p.lanesLeft + p.lanesRight;
