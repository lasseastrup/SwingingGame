/**
 * Aim assist: the anchor each hand fires at (DESIGN §5).
 *
 * Every update (about 30 times a second per hand) builds the hero's frame (up, forward, side),
 * the **ideal line** for that hand, and collects candidates from a fan of rays round it and from
 * the anchor features near the hero. Each candidate is scored on direction, distance, height above
 * the hero and whether a swing from it would clear the ground; corners the heading points past
 * get a bonus and the current anchor gets a hysteresis bonus. Things that move (a blimp, a balloon) are
 * features like any other, asked for afresh more often. The best few are then checked more
 * carefully (line of sight for features, a wall check on the first part of the arc) and the winner
 * becomes the hand's target. Anchors on the wrong side of the hero are never candidates.
 *
 * Engine-free and allocation-free after construction: all scratch lives on the instance.
 */
import type { Hand, TargetSnapshot } from '../contracts/game';
import type { AnchorFeature, AnchorKind, GroundSample, RayHit, Vec3, WorldQuery } from '../contracts/world';
import { OBJECT_IDS, newAnchorFeature, newGroundSample, newRayHit } from '../contracts/world';
import type { Through } from './swing';
import type { Tuning } from './tuning';
import { DEG, clamp, copy, cross, dot, lerp, normalize, set, smoothstep, v3 } from './vec';

/** What the aim assist needs to know about the hero. */
export interface AimState {
  position: Vec3;
  velocity: Vec3;
  up: Vec3;
  heading: Vec3;
  /** Height of the centre of mass above the ground or sea (m). */
  altitude: number;
  /** For the stick's aim (reach.ts): what pulls at the car now (m/s²), how long ago it was on its wheels (s), the next ring of a course. */
  gravity?: number;
  wheels?: number;
  through?: Through;
  /**
   * The other hand's anchor when its line has only just gone out (in flight or attached a moment
   * ago): the player is pressing both hands one after the other, a double swing (DESIGN §3.6).
   */
  pairWith: Vec3 | null;
}

/** Rays in the fan round the ideal line (DESIGN §5: about 25). */
export const AIM_RAYS = 25;
/** Candidates checked carefully after the first scoring pass. */
const REFINE = 4;
/**
 * Anchor features taken from one query. The world hands them over in grid order, not nearest first,
 * so the cap must hold every feature in reach: the real city has up to about 200 within the query's
 * 73 m (M5 review; at 128, one street point in twelve lost features, a corner among them).
 */
const MAX_FEATURES = 256;
/** The anchor-feature query is reused while the hero stays this close to where it was made (m). */
const FEATURE_REUSE = 3;
/** With something that moves among them, the features are asked for again after this many updates (a hand's is 1/30 s). */
const MOVING_REUSE = 4;
/** A blimp overhead is worth grabbing: better than one more ledge. */
const W_BODY = 0.35;
const MAX_CANDIDATES = AIM_RAYS + MAX_FEATURES + 1;
/** Rays leave from the shoulders, not the centre of mass. */
const SHOULDER = 0.5;
/** Closer than this a line is pointless: a swing needs room (m). Further when fast (aimMinTime). */
const MIN_ANCHOR_DISTANCE = 6;
/** A feature counts as visible if the ray to it stops no more than this short of it (m). */
const SIGHT_TOLERANCE = 0.75;
/** Ray hits within this distance of the current target count as the same anchor (m). */
const SAME_ANCHOR = 2.5;
/** The current target stays a candidate a little outside the cone, so it does not drop out at the rim. */
const INCUMBENT_CONE = 1.15;
/** Score weights: direction matters most (DESIGN §5 lists it first). */
const W_DIR = 1.0;
const W_DIST = 0.6;
const W_HEIGHT = 0.4;
const W_CLEAR = 0.4;
/** Penalty when the first part of the arc runs into a wall. */
const ARC_BLOCKED_PENALTY = 0.5;
/**
 * A wall that faces the hero's travel catches the swing head-on: the bottom of any arc hung from a
 * wall lies on that wall, and the hero's momentum carries them into it (the cross-street face of
 * the next corner building, say). Walls alongside the path are what the hero swings past.
 */
const W_FACING = 0.8;
const FACING_START = 0.35;
/**
 * A wall the hero is right up against is no anchor for a swing: hung from it, the hero just hangs
 * on the wall. Penalised when the hero is closer to the anchor's wall plane than this (m).
 */
const HUG_DISTANCE = 3;
const W_HUG = 0.6;
/**
 * Double swing: the second line pairs with the first. An anchor about as far ahead as the other
 * hand's makes the swing run straight through the gap between them; a lopsided pair swings the
 * hero off at an angle.
 */
const W_PAIR = 0.5;
const PAIR_TOLERANCE = 15;
/** Anchors further behind the hero than this, along its travel, are never offered (m). */
const BEHIND = -2;
/** The second, wider look when nothing in the cone will do (× the cone). */
const WIDE_CONE = 1.8;
/** Golden angle: spreads the fan's rays evenly over the cone (a Vogel spiral). */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

interface Candidate {
  point: Vec3;
  normal: Vec3;
  kind: AnchorKind | 'surface';
  objectId: number;
  distance: number;
  score: number;
  /** Features and the incumbent still need a line-of-sight check; ray hits are visible by construction. */
  needsSight: boolean;
  /** Longest line a swing from here could use (ground clearance, §3.3). */
  maxLength: number;
}

function newCandidate(): Candidate {
  return { point: v3(), normal: v3(), kind: 'surface', objectId: -1, distance: 0, score: 0, needsSight: false, maxLength: 0 };
}

export class AimAssist {
  /** Number of world queries made by the last update (for the benchmark). */
  lastRayCount = 0;

  private readonly fanRadius = new Float64Array(AIM_RAYS);
  private readonly fanCos = new Float64Array(AIM_RAYS);
  private readonly fanSin = new Float64Array(AIM_RAYS);
  private readonly candidates: Candidate[] = Array.from({ length: MAX_CANDIDATES }, newCandidate);
  private count = 0;
  private readonly features: AnchorFeature[] = Array.from({ length: MAX_FEATURES }, newAnchorFeature);
  private featureCount = -1;
  private featureRange = 0;
  /** Something in the list moves; updates since it was made. */
  private featuresMove = false;
  private featureAge = 0;
  private readonly featureCentre = v3();
  private readonly hit: RayHit = newRayHit();
  private readonly ground: GroundSample = newGroundSample();

  // Frame of the current update.
  private readonly origin = v3();
  private readonly forward = v3();
  private readonly side = v3();
  private readonly ideal = v3();
  private readonly b1 = v3();
  private readonly b2 = v3();
  private readonly dir = v3();
  private readonly tmp = v3();
  private cone = 0;
  private idealDistance = 0;
  private minDistance = 0;
  private heroHeightRef = 0;
  private readonly heroPos = v3();
  private readonly up = v3();
  private currentValid = false;
  private readonly current = v3();
  private currentObject = -1;
  private pairing = false;
  private pairAhead = 0;

  constructor(
    private readonly world: WorldQuery,
    public tuning: Tuning,
  ) {
    for (let i = 0; i < AIM_RAYS; i++) {
      // Vogel spiral on the unit disc, mapped onto the cone by angle from the ideal line.
      this.fanRadius[i] = Math.sqrt((i + 0.5) / AIM_RAYS);
      this.fanCos[i] = Math.cos(i * GOLDEN_ANGLE);
      this.fanSin[i] = Math.sin(i * GOLDEN_ANGLE);
    }
  }

  /**
   * Recompute `target` (in and out: its current value is the incumbent for hysteresis) for `hand`.
   */
  update(hand: Hand, s: AimState, target: TargetSnapshot): void {
    const T = this.tuning;
    const up = copy(this.up, s.up);
    copy(this.heroPos, s.position);
    this.lastRayCount = 0;
    this.count = 0;

    // Frame (§5): forward is the horizontal velocity, or the heading when slower than 3 m/s.
    const v = s.velocity;
    const vu = dot(v, up);
    set(this.forward, v.x - up.x * vu, v.y - up.y * vu, v.z - up.z * vu);
    if (normalize(this.forward, this.forward) < 3) {
      const hu = dot(s.heading, up);
      set(this.forward, s.heading.x - up.x * hu, s.heading.y - up.y * hu, s.heading.z - up.z * hu);
      normalize(this.forward, this.forward, this.forward);
    }
    const f = this.forward;
    // Left is up × forward; the right hand's side is its opposite.
    cross(this.side, up, f);
    normalize(this.side, this.side);
    if (hand === 'right') set(this.side, -this.side.x, -this.side.y, -this.side.z);
    const side = this.side;

    // The ideal line: α to the side, β above the horizon, D* long (§5).
    const speed = Math.sqrt(dot(v, v));
    const slow = 1 - smoothstep(0, 20, speed);
    const low = 1 - smoothstep(4, 25, s.altitude);
    const alpha = lerp(T.aimSideFast, T.aimSideSlow, slow) * DEG;
    const beta = lerp(T.aimElevationFast, T.aimElevationSlow, Math.max(slow, low)) * DEG;
    this.idealDistance = lerp(T.aimDistMin, T.aimDistMax, clamp(speed / T.aimDistSpeed, 0, 1));
    this.minDistance = Math.max(MIN_ANCHOR_DISTANCE, speed * T.aimMinTime);
    const ca = Math.cos(alpha), sa = Math.sin(alpha), cb = Math.cos(beta), sb = Math.sin(beta);
    set(
      this.ideal,
      cb * (ca * f.x + sa * side.x) + sb * up.x,
      cb * (ca * f.y + sa * side.y) + sb * up.y,
      cb * (ca * f.z + sa * side.z) + sb * up.z,
    );
    normalize(this.ideal, this.ideal);
    cross(this.b1, this.ideal, up);
    normalize(this.b1, this.b1);
    cross(this.b2, this.b1, this.ideal);
    this.cone = T.aimCone * DEG;

    const o = this.origin;
    set(o, s.position.x + up.x * SHOULDER, s.position.y + up.y * SHOULDER, s.position.z + up.z * SHOULDER);
    this.heroHeightRef = dot(s.position, up);

    this.currentValid = target.valid;
    copy(this.current, target.point);
    this.currentObject = target.kind === 'body' ? target.objectId : -1;
    this.pairing = s.pairWith !== null;
    if (s.pairWith) {
      this.pairAhead = (s.pairWith.x - o.x) * f.x + (s.pairWith.y - o.y) * f.y + (s.pairWith.z - o.z) * f.z;
    }

    // 1. The current anchor, so a marker does not jump to an equal point (hysteresis).
    //    One that moves is not where it was: it comes with the features, and is known by its number.
    if (target.valid && target.kind !== 'body') this.consider(target.point, target.normal, target.kind, target.objectId, true, true);

    // 2. The ray fan.
    const hit = this.hit;
    for (let i = 0; i < AIM_RAYS; i++) {
      const r = this.fanRadius[i] * this.cone;
      const cr = Math.cos(r), sr = Math.sin(r);
      const c = this.fanCos[i], sn = this.fanSin[i];
      const d = this.dir;
      set(
        d,
        cr * this.ideal.x + sr * (c * this.b1.x + sn * this.b2.x),
        cr * this.ideal.y + sr * (c * this.b1.y + sn * this.b2.y),
        cr * this.ideal.z + sr * (c * this.b1.z + sn * this.b2.z),
      );
      // A hit lies along its ray, so the wrong-side rule can be applied before casting.
      if (dot(d, side) < T.aimWrongSide) continue;
      this.lastRayCount++;
      if (!this.world.raycast(o, d, T.aimRange, hit)) continue;
      // The ground, the sea and open terrain are not anchors (§5).
      if (hit.surface === 'ground' || hit.surface === 'water' || hit.surface === 'terrain') continue;
      // Nor is the side of something that moves: it is held where it can be held (its feature).
      if (hit.objectId >= OBJECT_IDS.DYNAMIC) continue;
      this.consider(hit.point, hit.normal, 'surface', hit.objectId, false, false);
    }

    // 3. Anchor features: corners, spires, trees (§5, §9.5). The two hands update a couple of steps
    //    apart, so they share one query, made a little wider than the range.
    const n = this.queryFeatures(o, T.aimRange);
    for (let i = 0; i < n; i++) {
      const a = this.features[i];
      this.consider(a.position, a.normal, a.kind, a.objectId, true, false);
    }

    // 4. Check the best few carefully, then take the best that survives. Nothing in the cone: look
    //    again with a wider one (anchor features only, cheap), so a press near a junction, where the
    //    side street opens up, still finds the corner beside the hero (DESIGN §2.1: a press always
    //    fires when an anchor exists).
    if (this.count === 0) {
      this.cone = Math.min(T.aimCone * WIDE_CONE, 80) * DEG;
      for (let i = 0; i < n; i++) {
        const a = this.features[i];
        this.consider(a.position, a.normal, a.kind, a.objectId, true, false);
      }
    }
    let best: Candidate | null = null;
    for (let k = 0; k < REFINE && k < this.count; k++) {
      // Selection: move the k-th best to slot k.
      let bi = k;
      for (let j = k + 1; j < this.count; j++) if (this.candidates[j].score > this.candidates[bi].score) bi = j;
      const tmp = this.candidates[k];
      this.candidates[k] = this.candidates[bi];
      this.candidates[bi] = tmp;
      const c = this.candidates[k];
      if (best && c.score <= best.score) break;
      if (c.needsSight && !this.visible(c)) continue;
      if (this.arcBlocked(c)) c.score -= ARC_BLOCKED_PENALTY * W_CLEAR;
      if (!best || c.score > best.score) best = c;
    }

    if (!best) {
      target.valid = false;
      target.objectId = -1;
      return;
    }
    target.valid = true;
    copy(target.point, best.point);
    copy(target.normal, best.normal);
    target.kind = best.kind;
    target.objectId = best.objectId;
  }

  /** Score a candidate and keep it, or drop it if it breaks a hard rule. */
  private consider(point: Vec3, normal: Vec3, kind: AnchorKind | 'surface', objectId: number, needsSight: boolean, incumbent: boolean): void {
    if (this.count >= MAX_CANDIDATES) return;
    const T = this.tuning;
    const o = this.origin;
    const dx = point.x - o.x, dy = point.y - o.y, dz = point.z - o.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < this.minDistance || d > T.aimRange) return;
    const ix = dx / d, iy = dy / d, iz = dz / d;
    // Never the wrong side: the left hand never fires to the right (§5).
    if (ix * this.side.x + iy * this.side.y + iz * this.side.z < T.aimWrongSide) return;
    // Never behind: a line to an anchor behind swings the hero back the way they came. (Low down the
    // ideal line rises steeply, and the cone round it reached high corners well behind the hero.)
    if (dx * this.forward.x + dy * this.forward.y + dz * this.forward.z < BEHIND) return;
    // At least a little above the hero: a line from above everything finds nothing (§5).
    const h = point.x * this.up.x + point.y * this.up.y + point.z * this.up.z - this.heroHeightRef;
    if (h < T.aimMinHeight) return;
    const cosA = clamp(ix * this.ideal.x + iy * this.ideal.y + iz * this.ideal.z, -1, 1);
    const angle = Math.acos(cosA);
    const cone = incumbent ? this.cone * INCUMBENT_CONE : this.cone;
    if (angle > cone) return;
    // A swing from here must clear the ground (§3.3): the longest usable line is the anchor's
    // height above the ground under it, less the clearance.
    this.world.groundAt(point, this.ground);
    const anchorHeight = Math.sqrt(point.x * point.x + point.y * point.y + point.z * point.z) - this.ground.radius;
    const maxLength = anchorHeight - T.clearance;
    if (maxLength < T.minLength) return;

    const sDir = 1 - angle / this.cone;
    const sDist = 1 - Math.min(1, Math.abs(d - this.idealDistance) / this.idealDistance);
    const sHeight = smoothstep(T.aimMinHeight, T.aimMinHeight + 14, h);
    const sClear = smoothstep(T.minLength, T.minLength + 15, maxLength);
    let score = W_DIR * sDir + W_DIST * sDist + W_HEIGHT * sHeight + W_CLEAR * sClear;
    // Corner whip (§4, §5): a corner ahead on this side, which the heading points past.
    if (kind !== 'surface' && dx * this.forward.x + dy * this.forward.y + dz * this.forward.z > 2) score += T.aimCornerBonus;
    else if (kind === 'surface') {
      const nu = normal.x * this.up.x + normal.y * this.up.y + normal.z * this.up.z;
      const facing = -((normal.x - this.up.x * nu) * this.forward.x + (normal.y - this.up.y * nu) * this.forward.y + (normal.z - this.up.z * nu) * this.forward.z);
      if (facing > FACING_START) score -= (W_FACING * (facing - FACING_START)) / (1 - FACING_START);
      const p = this.heroPos;
      const off = (p.x - point.x) * normal.x + (p.y - point.y) * normal.y + (p.z - point.z) * normal.z;
      if (off < HUG_DISTANCE) score -= W_HUG * (1 - Math.max(0, off) / HUG_DISTANCE);
    }
    if (this.pairing) {
      const ahead = dx * this.forward.x + dy * this.forward.y + dz * this.forward.z;
      score += W_PAIR * (1 - Math.min(1, Math.abs(ahead - this.pairAhead) / PAIR_TOLERANCE));
    }
    if (kind === 'body') score += W_BODY + (objectId === this.currentObject ? T.aimHysteresis : 0);
    if (incumbent) score += T.aimHysteresis;
    else if (this.currentValid) {
      const ex = point.x - this.current.x, ey = point.y - this.current.y, ez = point.z - this.current.z;
      if (ex * ex + ey * ey + ez * ez < SAME_ANCHOR * SAME_ANCHOR) score += T.aimHysteresis * 0.5;
    }

    const c = this.candidates[this.count++];
    copy(c.point, point);
    copy(c.normal, normal);
    c.kind = kind;
    c.objectId = objectId;
    c.distance = d;
    c.score = score;
    c.needsSight = needsSight;
    c.maxLength = maxLength;
  }

  /**
   * Anchor features within `range` of `o`, reusing the previous query while `o` is within
   * FEATURE_REUSE of where it was made (the query looked FEATURE_REUSE further out). Candidates
   * are still range-checked in `consider`.
   */
  private queryFeatures(o: Vec3, range: number): number {
    const c = this.featureCentre;
    const dx = o.x - c.x, dy = o.y - c.y, dz = o.z - c.z;
    const stale = this.featuresMove && ++this.featureAge >= MOVING_REUSE;
    if (!stale && this.featureCount >= 0 && dx * dx + dy * dy + dz * dz < FEATURE_REUSE * FEATURE_REUSE && this.featureRange === range) {
      return this.featureCount;
    }
    copy(c, o);
    this.featureRange = range;
    this.featureCount = this.world.anchorFeaturesNear(o, range + FEATURE_REUSE, this.features);
    // They come last in the list (world/bodies.ts).
    this.featuresMove = this.featureCount > 0 && this.features[this.featureCount - 1].kind === 'body';
    this.featureAge = 0;
    this.lastRayCount++;
    return this.featureCount;
  }

  /**
   * Line of sight from the shoulders to a candidate: nothing in the way short of it. A tree's anchor
   * sits inside its own crown, so the crown it belongs to does not hide it (M5: every tree failed
   * this check, and only rays that happened to hit a crown offered one).
   */
  private visible(c: Candidate): boolean {
    const d = this.dir;
    set(d, (c.point.x - this.origin.x) / c.distance, (c.point.y - this.origin.y) / c.distance, (c.point.z - this.origin.z) / c.distance);
    this.lastRayCount++;
    if (!this.world.raycast(this.origin, d, c.distance, this.hit)) return true;
    return this.hit.distance >= c.distance - SIGHT_TOLERANCE || ((c.kind === 'tree' || c.kind === 'body') && this.hit.objectId === c.objectId);
  }

  /**
   * The cheap arc check (§5): a ray from the hero toward the bottom of the swing this anchor would
   * give. Something in the way well before it means the first part of the arc runs into a wall.
   */
  private arcBlocked(c: Candidate): boolean {
    const L = Math.min(c.distance, c.maxLength);
    const r = Math.sqrt(c.point.x * c.point.x + c.point.y * c.point.y + c.point.z * c.point.z);
    const bx = c.point.x - (c.point.x / r) * L;
    const by = c.point.y - (c.point.y / r) * L;
    const bz = c.point.z - (c.point.z / r) * L;
    set(this.tmp, bx - this.origin.x, by - this.origin.y, bz - this.origin.z);
    const len = normalize(this.tmp, this.tmp);
    if (len < 1) return false;
    this.lastRayCount++;
    if (!this.world.raycast(this.origin, this.tmp, len, this.hit)) return false;
    if (this.hit.surface === 'ground' || this.hit.surface === 'water') return false;
    return this.hit.distance < len * 0.8;
  }
}
