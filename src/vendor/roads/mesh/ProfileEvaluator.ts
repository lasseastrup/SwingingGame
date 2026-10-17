import type { RoadNetwork } from '../model/RoadNetwork';
import {
  blendCrossSections,
  buildCrossSection,
  laneMarkings,
  widenProfile,
  ROAD_SLOT_COUNT,
  ROAD_SLOT_START,
  type CrossSection,
  type LaneMarking,
  type Profile,
} from '../model/Profile';
import type { ArmPocket } from '../graph/NetworkGraph';
import { clamp, lerp, smoothstep } from '../core/xz';
import { acrossSpans } from '../model/spans';

/** How far a pocket has opened at a point, and which side of the road it is on. */
export interface Flare {
  side: 'left' | 'right';
  /** Fraction of a lane, 0 at the start of the taper and 1 at the gate. */
  amount: number;
}

/**
 * Resolves "what does the road look like at this point" for one rebuild pass.
 *
 * Cross-sections are pure functions of a profile, and a rebuild evaluates them
 * thousands of times across a handful of distinct profiles, so they are built
 * once and cached here. The cache is scoped to a single pass, which keeps it
 * trivially correct — there is no invalidation to get wrong.
 */
export class ProfileEvaluator {
  private readonly sections = new Map<string, CrossSection>();
  private readonly flatSections = new Map<string, CrossSection>();
  private readonly markings = new Map<string, LaneMarking[]>();

  constructor(
    private readonly network: RoadNetwork,
    private readonly pockets: PocketSource = NO_POCKETS,
  ) {}

  /**
   * The turn pockets open at a point, if any — **at most one per side**.
   *
   * A stretch between two junctions is flared from both ends at once. Where those
   * two flares are on opposite sides — the approach to one node is the departure
   * from the other — both apply and the road is wider on both halves rather than
   * one flare winning. `both-ends-flared` in the corpus is 64 m of wide road
   * carrying exactly that.
   *
   * They are not *always* on opposite sides, which this used to assume. Two
   * pockets can land on the same stretch on the same side — one lane approached
   * from two nodes, not two lanes — so the wider demand wins and the other is
   * dropped, rather than the two being summed.
   *
   * The network that used to produce that is `close-junctions`, and it no longer
   * does: its trims overlapped so hard that `buildEdges` dropped the edge between
   * the two nodes, and with no edge to clamp them into, `clampPockets` left both
   * pockets at full length across the same metres. `shareCrowdedRoad` now stops
   * the trims eating the road, so the edge survives and each pocket is clamped
   * inside it. The rule below is kept regardless, and tested directly against a
   * pocket source rather than against a graph: it is a statement about what two
   * flares on one side mean, and it should not depend on which networks happen to
   * be able to build them.
   *
   * Summing them was the old behaviour and it was wrong three times over. The
   * carriageway grew by up to two lanes where one was meant. `markingsFor`
   * received two entries for one side and, because the caller matched them back
   * by side, gave both the *first* one's amount — so the paint widened by twice
   * the nearer pocket and ignored the further one entirely. And the marking count
   * is a function of the whole-lane count, so it changed part way along a run
   * whose key said it could not, and `stripeRun` indexed past the end of a
   * marking list. Measured on two junctions 28 m apart with a 22 m pocket: the
   * surface widened by 1.74 lanes, the paint by 1.48, and the edge threw.
   */
  flaresAt(splineId: string, u: number): Flare[] {
    const out: Flare[] = [];
    for (const pocket of this.pockets.pocketsOn(splineId)) {
      const amount = quantised(flareAmount(pocket, u));
      if (amount <= 0) continue;

      // First-seen order, so a network where the sides were already distinct
      // produces exactly what it did before this collapse existed.
      const seen = out.find((f) => f.side === pocket.side);
      if (!seen) out.push({ side: pocket.side, amount });
      else if (amount > seen.amount) seen.amount = amount;
    }
    return out;
  }

  profileFor(id: string): Profile {
    return this.network.profile(id);
  }

  sectionFor(profileId: string, flares: Flare[] = []): CrossSection {
    const key = variantKey(profileId, flares);
    let s = this.sections.get(key);
    if (!s) {
      s = buildCrossSection(this.profileWith(profileId, flares));
      this.sections.set(key, s);
    }
    return s;
  }

  /** The profile as built here, with any pocket flared in by the right fraction. */
  private profileWith(profileId: string, flares: Flare[]): Profile {
    let profile = this.network.profile(profileId);
    for (const flare of flares) profile = widenProfile(profile, flare.side, flare.amount);
    return profile;
  }

  /**
   * The same cross-section with its cross-fall removed.
   *
   * Cached as a second variant rather than parameterised, so that easing camber
   * out is a lerp between two cached sections instead of rebuilding geometry
   * per sample. Used to flatten the road as it reaches a junction.
   */
  flatSectionFor(profileId: string, flares: Flare[] = []): CrossSection {
    const key = variantKey(profileId, flares);
    let s = this.flatSections.get(key);
    if (!s) {
      s = buildCrossSection({ ...this.profileWith(profileId, flares), camber: 0 });
      this.flatSections.set(key, s);
    }
    return s;
  }

  markingsFor(profileId: string, flares: Flare[] = []): LaneMarking[] {
    const key = variantKey(profileId, flares);
    let m = this.markings.get(key);
    if (!m) {
      m = laneMarkings(this.profileWith(profileId, flares), this.network.settings.drivingSide);
      this.markings.set(key, m);
    }
    return m;
  }

  /**
   * The cross-section in force at `u`, blended across a section boundary.
   *
   * A section change is a taper, not a step: over the incoming span's
   * transition length the previous profile eases into the new one. Because
   * every cross-section shares a fixed vertex layout, this is a straight
   * per-vertex lerp even when the two profiles have different lane counts.
   */
  crossSectionAt(splineId: string, u: number, flat = false): CrossSection {
    // The flare is a property of the place, not of the profile, so it applies equally to both
    // sides of a section boundary and the blend below still eases two sections of the same width.
    const flares = this.flaresAt(splineId, u);
    return acrossSpans(
      this.network,
      splineId,
      u,
      (id) => (flat ? this.flatSectionFor(id, flares) : this.sectionFor(id, flares)),
      blendCrossSections,
    );
  }

  /**
   * The markings in force at `u`, blended across a section transition.
   *
   * ## Why this exists next to `markingsFor`
   *
   * `markingsFor` answers for a profile, which is the right question everywhere the
   * cross-section is not moving. Inside a transition it is the wrong one: the surface
   * is being lerped from the previous span's profile to this one's, and paint placed
   * at one profile's lateral offsets sits where the road is going to be rather than
   * where it is. On a lane widening from 3.5 m to 7 m over 30 m, the edge line
   * stepped straight out to 7.3 m from the centreline while the kerb was still at
   * 4 m and taking the next thirty metres to get there — a white line three metres
   * off the side of the road, running dead straight past a tapering edge.
   *
   * ## Only when the two sides have the same markings to blend
   *
   * A widening keeps its markings and moves them, so lerping the offsets is exactly
   * right. A lane *count* change does not: three lines cannot be lerped into four,
   * and there is no continuous answer to ask for. So a mismatch in length falls back
   * to the current profile's answer, which is what a step change looks like and is
   * what `Markings.buildEdgeMarkings` is already built to handle — it splits its runs
   * wherever the count changes, and that split is what keeps the paint arrays lining
   * up index for index.
   *
   * That fallback is also what keeps this safe at a run boundary. At `into` of zero a
   * blend returns the previous profile's list, and if the counts differ that list is
   * the wrong length for the run starting there.
   */
  markingsAt(splineId: string, u: number, flares: Flare[] = []): LaneMarking[] {
    return acrossSpans(
      this.network,
      splineId,
      u,
      (id) => this.markingsFor(id, flares),
      (previous, current, t) => {
        // A widening keeps its markings and moves them, so easing the offsets is exactly right. A
        // lane *count* change does not: three lines cannot be eased into four, and there is no
        // continuous answer to ask for. So a mismatch in length falls back to the current
        // profile's answer, which is what a step change looks like and is what
        // `Markings.buildEdgeMarkings` is already built to handle — it splits its runs wherever
        // the count changes, and that split is what keeps the paint arrays lining up index for
        // index.
        //
        // That fallback is also what keeps this safe at a run boundary. At `into` of zero a blend
        // returns the previous profile's list, and if the counts differ that list is the wrong
        // length for the run starting there.
        if (previous.length !== current.length) return current;
        return current.map((mark, at) => ({
          ...mark,
          lateral: lerp(previous[at].lateral, mark.lateral, t),
          width: lerp(previous[at].width, mark.width, t),
        }));
      },
    );
  }

  /** The profile id in force at `u`, ignoring blending. */
  profileIdAt(splineId: string, u: number): string {
    const list = this.network.sections.get(splineId);
    return list ? list.spanAt(u).profileId : this.network.defaultProfileId;
  }
}

/**
 * Height of the road surface at a lateral offset, interpolated between the
 * cross-section's samples.
 *
 * Markings need to sit on the cambered surface rather than on a notional flat
 * plane, or they lift off the road toward the kerb and float.
 */
export function surfaceHeightAt(section: CrossSection, lateral: number): number {
  const verts = section.verts;
  const first = ROAD_SLOT_START;
  const last = ROAD_SLOT_START + ROAD_SLOT_COUNT - 1;

  if (lateral <= verts[first].l) return verts[first].h;
  if (lateral >= verts[last].l) return verts[last].h;

  for (let i = first; i < last; i++) {
    const a = verts[i];
    const b = verts[i + 1];
    if (lateral >= a.l && lateral <= b.l) {
      const span = b.l - a.l;
      if (Math.abs(span) < 1e-9) return a.h;
      return a.h + (b.h - a.h) * clamp((lateral - a.l) / span, 0, 1);
    }
  }
  return verts[last].h;
}

/** Where the pockets come from. Defaults to none, for meshing without a graph. */
export interface PocketSource {
  pocketsOn(splineId: string): ArmPocket[];
}

const NO_POCKETS: PocketSource = { pocketsOn: () => [] };

/**
 * How far a pocket has opened at `u`: full from the gate back to `fullU`, then
 * eased to nothing by `farU`.
 *
 * Written so it does not care which way the arm runs along its spline — for an
 * arm pointing back down the spline all three markers descend instead of
 * ascending, and dividing by the signed taper cancels that out.
 */
/**
 * A flare rounded to the resolution the section cache keys on.
 *
 * ## Rounded where it is decided, not where it is looked up
 *
 * The cache's key has always been the amount to three decimals — two flares a
 * ten-thousandth of a lane apart deliberately share a section — but the section
 * itself was built from whichever of them arrived *first*. So the cross-section
 * a station got depended on the order the stations were visited in, and that
 * order is a property of nothing anybody chose: adding an unrelated road to a
 * scene could move a flared road's vertices by a fraction of a millimetre.
 * Nothing caught it because the order was always the same.
 *
 * It stopped being always the same in the port, where the edges are now built
 * side by side, and the test comparing the two paths found it on seven of the
 * corpus's forty-three networks — a tenth of a millimetre at the worst of them.
 * Rounding here makes the key and the section agree, so a station's
 * cross-section is decided by the station and not by its neighbours' arrival
 * times.
 *
 * Away from zero, which is what `toFixed(3)` does, because the key is still
 * written that way and a key that disagreed with the value would put the problem
 * back. JavaScript's `Math.round` is already half-up rather than half-even, and
 * the amounts here are positive.
 */
function quantised(amount: number): number {
  return Math.round(amount * 1000) / 1000;
}

function flareAmount(pocket: ArmPocket, u: number): number {
  const near = Math.min(pocket.gateU, pocket.farU);
  const far = Math.max(pocket.gateU, pocket.farU);
  if (u < near || u > far) return 0;

  const taper = pocket.farU - pocket.fullU;
  if (Math.abs(taper) < 1e-9) return 1;

  const into = (u - pocket.fullU) / taper;
  if (into <= 0) return 1;
  if (into >= 1) return 0;
  return 1 - smoothstep(into);
}

/** Cache key for a profile plus however far its pockets have opened. */
function variantKey(profileId: string, flares: Flare[]): string {
  if (flares.length === 0) return profileId;
  return flares.reduce((key, f) => `${key}|${f.side}${f.amount.toFixed(3)}`, profileId);
}
