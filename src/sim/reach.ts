/**
 * Where the stick's next line goes (DESIGN §5.2).
 *
 * With a stick and one button the player says where to, not what to hold on to. So this looks for
 * anchors on the hand's side (a fan of rays, the near corner of the next street that way, the features
 * round about), **swings the best few of them in its head**, with the very model the car will swing by
 * (swing.ts), and offers the one that gets the car furthest the way the thumb points: a deep sweep over
 * the traffic and up again when it points along the street, round the corner when it points to a side,
 * and never into a wall while anything better is in reach.
 *
 * Engine-free and allocation-free after construction: all scratch lives on the instance.
 */
import type { Hand, TargetSnapshot } from '../contracts/game';
import type { AnchorFeature, AnchorKind, GroundSample, RayHit, Vec3, WorldQuery } from '../contracts/world';
import { OBJECT_IDS, newAnchorFeature, newGroundSample, newRayHit } from '../contracts/world';
import { SideStreet } from './corners';
import { Rope } from './rope';
import { BACK, StickSwing, arcFloor, newThrough, turnAsked, type SwingBody, type Through, type Wish } from './swing';
import { dragCoefficient, type Tuning } from './tuning';
import { DEG, addScaled, clamp, copy, cross, dot, len, lerp, normalize, projectOnPlane, set, smoothstep, sub, v3 } from './vec';

const DEGS = (...a: number[]): readonly number[] => a.map((x) => x * DEG);
/** The fan going straight on, to the side of the travel and up; and the one for a turn. */
const STRAIGHT_SIDES = DEGS(8, 15, 24, 36);
const STRAIGHT_UPS = DEGS(20, 31, 42, 54);
const TURN_SIDES = DEGS(32, 52, 74, 95);
const TURN_UPS = DEGS(10, 24, 40);
/** And back the way it came: to either side of where the thumb points. */
const BACK_SIDES = DEGS(-40, -20, 0, 20, 40);
const BACK_UPS = DEGS(12, 26, 42);
/** Round a corner: this far short of its edge, and this far above the car (m). */
const CORNER_SHORT = [1.2, 4] as const;
const CORNER_UPS = [1, 5, 10, 16] as const;
/** Rays leave from the shoulders. */
const SHOULDER = 0.5;
/** Closer than this a line is pointless; further behind than this it is never offered (m). */
const MIN_DISTANCE = 6;
const BEHIND = -3;
/** For a turn a line may be as short as the way the car goes in this time (s; along a street: `aimMinTime`). */
const TURN_MIN_TIME = 0.15;
/**
 * A car slower than the first of these along the ground (m/s) is only starting, one faster than the second swings;
 * unless it was on its wheels so short a time ago (s), for then it is only starting at any speed. A start is the arm's
 * pull and nothing else, as there is no arc yet: the more of the line goes ahead the better the first guess, and the
 * further it gets the car the better the swing.
 */
const STARTING = 6;
const SWINGING = 14;
const WHEELS = 0.35;
const START_AHEAD = 6;
const START_FAR = 1.5;
/** That takes this much room ahead (m), and half of it is none: in front of a house the way is up. */
const START_ROOM = 40;
/** Slower than this it goes where the thumb points, and not where a leap or the last pull happened to take it (m/s). */
const STANDING = 8;
/** The features near the car (see aim.ts), and how long one query of them is good for. */
const MAX_FEATURES = 256;
const FEATURE_REUSE = 3;
const MOVING_REUSE = 4;
const SIGHT_TOLERANCE = 0.75;
/** Two anchors closer together than this are one, as far as swinging from them goes (m). */
const APART = 4;
/** How many are swung in the head, and how: seconds a step, steps, steps from one look for walls to the next. */
const SWUNG = 5;
const STEP = 1 / 30;
const STEPS = 60;
const LOOK = 4;
/** The end of an arc, where a held line would be let go (rad), and how much of the flight after it is thought of (s). */
const ARC_END = 46 * DEG;
const FLIGHT = 1.2;
/**
 * A swing worth less than this in the head is not offered: better to fly on and take what comes next. Unless the
 * thumb has come down already: then one that is worth something at all will do.
 */
const WORTH = 0.9;
const WORTH_PRESSED = 0;
const MAX_CANDIDATES = 48 + MAX_FEATURES;

interface Candidate {
  point: Vec3;
  normal: Vec3;
  kind: AnchorKind | 'surface';
  objectId: number;
  distance: number;
  /** A first guess at how good it is, and what swinging it said. */
  guess: number;
  needsSight: boolean;
  incumbent: boolean;
  maxLength: number;
  /** How low over the road the arc of a line that long may come (m). */
  floor: number;
}

const newCandidate = (): Candidate => ({ point: v3(), normal: v3(), kind: 'surface', objectId: -1, distance: 0, guess: 0, needsSight: false, incumbent: false, maxLength: 0, floor: 0 });

/** What the aim needs to know about the car. */
export interface ReachState {
  position: Vec3;
  velocity: Vec3;
  up: Vec3;
  heading: Vec3;
  altitude: number;
  /** What pulls at the car now (m/s²): a cow on a balloon, or the Moon, makes every arc another one. Without it: the tuning's. */
  gravity?: number;
  /** How long ago it was on its wheels (s); without it: long ago. */
  wheels?: number;
  /** The next ring of a course. */
  through?: Through;
}

export class StickAim {
  /** World queries made by the last update. */
  lastRayCount = 0;
  /** What the last update made of the anchor it chose (more is better; nothing chosen, or no care taken: −∞). */
  score = -Infinity;

  private readonly candidates: Candidate[] = Array.from({ length: MAX_CANDIDATES }, newCandidate);
  private readonly held: Candidate = newCandidate();
  private count = 0;
  private readonly features: AnchorFeature[] = Array.from({ length: MAX_FEATURES }, newAnchorFeature);
  private featureCount = -1;
  private featureRange = 0;
  private featuresMove = false;
  private featureAge = 0;
  private readonly featureCentre = v3();
  private readonly hit: RayHit = newRayHit();
  private readonly ground: GroundSample = newGroundSample();

  // This update's frame.
  private readonly p = v3();
  private readonly v = v3();
  private readonly up = v3();
  private readonly origin = v3();
  private readonly forward = v3();
  private readonly side = v3();
  private readonly want = v3();
  private readonly heading = v3();
  private readonly wish: { dir: Vec3; amount: number } = { dir: v3(), amount: 0 };
  private altitude = 0;
  /** The next ring of a course, if there is one. */
  private course: Through | null = null;
  private gravity = 0;
  private speed = 0;
  private minDistance = 0;
  /** How much of this is a start (0..1). */
  private start = 0;
  /** How much of a turn to this side is asked for (0..1), and the corner to take it round. */
  private asks = 0;
  /** The thumb is pulled right back: the arm may take hold of something behind the car, and keeps hold of it. */
  private back = false;
  private worth = WORTH;
  private hasCorner = false;
  private readonly next: SideStreet;

  private readonly dir = v3();
  private readonly probe = v3();
  private readonly tmp = v3();
  private readonly from = v3();
  private readonly a = v3();

  // The car in the head, and its lines.
  private readonly ghost: SwingBody = { p: v3(), v: v3(), up: v3(), heading: v3(), through: newThrough(), altitude: 0, time: 0 };
  private readonly swing: StickSwing;
  private readonly lines: Record<Hand, Rope> = { left: new Rope('left'), right: new Rope('right') };

  constructor(
    private readonly world: WorldQuery,
    public tuning: Tuning,
  ) {
    this.next = new SideStreet(world);
    this.swing = new StickSwing(world, this.ghost);
    this.swing.lookEvery = LOOK * STEP;
    this.swing.streetEvery = LOOK * STEP;
  }

  /**
   * Recompute `target` for `hand` (its current value is the incumbent, which is kept unless something is
   * clearly better). `careful`: this is the hand the button would use now, so its best anchors are swung;
   * the other hand gets the first guess. `pressed`: it is being used, and needs something to hold on to.
   */
  update(hand: Hand, s: ReachState, wish: Wish, target: TargetSnapshot, careful: boolean, pressed = false): void {
    const T = this.tuning;
    this.worth = pressed ? WORTH_PRESSED : WORTH;
    const up = copy(this.up, s.up);
    const f = this.forward;
    const side = this.side;
    const o = this.origin;
    copy(this.p, s.position);
    copy(this.v, s.velocity);
    copy(this.heading, s.heading);
    this.altitude = s.altitude;
    this.gravity = s.gravity ?? this.tuning.gravity;
    const ring = this.ghost.through;
    ring.on = false;
    if (s.through?.on) {
      copy(ring.center, s.through.center);
      copy(ring.normal, s.through.normal);
      ring.radius = s.through.radius;
      ring.on = this.beyond(s.position) < 0;
    }
    this.lastRayCount = 0;
    this.count = 0;
    projectOnPlane(f, s.velocity, up);
    const along = len(f);
    this.start = (s.wheels ?? Infinity) < WHEELS ? 1 : 1 - smoothstep(STARTING, SWINGING, along);
    if (wish.amount > 0 && along < STANDING) addScaled(f, f, wish.dir, STANDING - along);
    if (normalize(f, f) < 3) {
      projectOnPlane(f, s.heading, up);
      normalize(f, f);
    }
    cross(side, up, f);
    if (hand === 'right') set(side, -side.x, -side.y, -side.z);
    copy(this.wish.dir, wish.dir);
    this.wish.amount = wish.amount;
    copy(this.want, wish.amount > 0 ? wish.dir : f);
    this.speed = len(s.velocity);
    addScaled(o, s.position, up, SHOULDER);
    if (this.start > 0) {
      this.lastRayCount++;
      if (this.world.raycast(o, f, START_ROOM, this.hit) && this.hit.surface !== 'ground') this.start *= smoothstep(0.5 * START_ROOM, START_ROOM, this.hit.distance);
    }
    const toward = Math.atan2(dot(this.want, side), dot(this.want, f));
    this.back = Math.abs(toward) > BACK;
    this.asks = this.back ? 1 : turnAsked(toward);
    this.course = s.through ?? null;
    // Round a corner it holds on to what is right there, as one does to a lamp post; the arm gives.
    this.minDistance = Math.max(MIN_DISTANCE, this.speed * lerp(T.aimMinTime, TURN_MIN_TIME, this.asks));
    this.hasCorner = this.asks > 0.3 && !this.back && this.next.find(this.p, f, side, up);

    if (target.valid && target.kind !== 'body') this.weigh(target.point, target.normal, target.kind, target.objectId, true, true);
    if (this.hasCorner) {
      const c = this.next.corner;
      const d = this.dir;
      for (const short of CORNER_SHORT) {
        for (const h of CORNER_UPS) {
          set(d, c.x - f.x * short + up.x * h - o.x, c.y - f.y * short + up.y * h - o.y, c.z - f.z * short + up.z * h - o.z);
          normalize(d, d);
          this.look();
        }
      }
    }
    this.fan(STRAIGHT_SIDES, STRAIGHT_UPS, this.asks > 0.5 ? 2 : 1);
    if (this.asks > 0.3) this.fan(TURN_SIDES, TURN_UPS, 1);
    if (this.back) this.behind();
    const n = this.queryFeatures(o, T.aimRange);
    for (let i = 0; i < n; i++) {
      const a = this.features[i];
      this.weigh(a.position, a.normal, a.kind, a.objectId, true, a.kind === 'body' && target.valid && target.kind === 'body' && a.objectId === target.objectId);
    }

    this.score = -Infinity;
    const best = this.choose(hand, careful);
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

  /** The best of them: by the first guess, or, with care, by swinging the best few and different ones. */
  private choose(hand: Hand, careful: boolean): Candidate | null {
    let best: Candidate | null = null;
    let bestScore = this.worth;
    let swung = 0;
    for (let r = 0; r < this.count && swung < SWUNG; r++) {
      let bi = r;
      for (let j = r + 1; j < this.count; j++) if (this.candidates[j].guess > this.candidates[bi].guess) bi = j;
      const c = this.candidates[bi];
      this.candidates[bi] = this.candidates[r];
      this.candidates[r] = c;
      if (r > 40) break;
      let near = false;
      for (let j = 0; j < r && !near; j++) {
        const e = this.candidates[j];
        if (e.guess === -Infinity) continue;
        sub(this.tmp, e.point, c.point);
        near = dot(this.tmp, this.tmp) < APART * APART;
      }
      if (near || (c.needsSight && !this.visible(c))) {
        // Out of the running, and no reason to pass over its neighbours.
        if (!near) c.guess = -Infinity;
        continue;
      }
      if (!careful) return c;
      swung++;
      const score = this.imagine(c, hand) + (c.incumbent ? this.tuning.aimHysteresis : 0) + (c.kind === 'body' ? 0.35 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best) this.score = bestScore;
    return best;
  }

  /**
   * What the car would get out of hanging on to `anchor`, by the same measure as `score`, for the car and the thumb
   * of the last update: is there something better to hold on to by now?
   */
  worthOf(anchor: Vec3, maxLength: number, hand: Hand): number {
    copy(this.held.point, anchor);
    this.held.maxLength = maxLength;
    this.world.groundAt(anchor, this.ground);
    this.held.floor = len(anchor) - this.ground.radius - maxLength;
    return this.imagine(this.held, hand);
  }

  /** How much of a turn to that hand's side the thumb asked for at the last update (0..1). */
  get turn(): number {
    return this.asks;
  }

  // --- Finding anchors ---------------------------------------------------------------------------

  private look(): void {
    const hit = this.hit;
    this.lastRayCount++;
    if (!this.world.raycast(this.origin, this.dir, this.tuning.aimRange, hit)) return;
    if (hit.surface === 'ground' || hit.surface === 'water' || hit.surface === 'terrain' || hit.objectId >= OBJECT_IDS.DYNAMIC) return;
    this.weigh(hit.point, hit.normal, 'surface', hit.objectId, false, false);
  }

  private fan(sides: readonly number[], ups: readonly number[], every: number): void {
    const f = this.forward, side = this.side, up = this.up;
    for (let i = 0; i < sides.length; i += every) {
      const ca = Math.cos(sides[i]), sa = Math.sin(sides[i]);
      for (let j = 0; j < ups.length; j++) {
        const ce = Math.cos(ups[j]), se = Math.sin(ups[j]);
        set(this.dir, ce * (ca * f.x + sa * side.x) + se * up.x, ce * (ca * f.y + sa * side.y) + se * up.y, ce * (ca * f.z + sa * side.z) + se * up.z);
        this.look();
      }
    }
  }

  /** The fan the way the thumb points, back over the car. */
  private behind(): void {
    const { want: w, up, tmp: l } = this;
    cross(l, up, w);
    for (const a of BACK_SIDES) {
      const ca = Math.cos(a), sa = Math.sin(a);
      for (const e of BACK_UPS) {
        const ce = Math.cos(e), se = Math.sin(e);
        set(this.dir, ce * (ca * w.x + sa * l.x) + se * up.x, ce * (ca * w.y + sa * l.y) + se * up.y, ce * (ca * w.z + sa * l.z) + se * up.z);
        this.look();
      }
    }
  }

  /** A first guess at a candidate, or nothing if no swing could hang from it. */
  private weigh(point: Vec3, normal: Vec3, kind: AnchorKind | 'surface', objectId: number, needsSight: boolean, incumbent: boolean): void {
    if (this.count >= MAX_CANDIDATES) return;
    const T = this.tuning;
    const o = this.origin;
    const f = this.forward;
    const up = this.up;
    const dx = point.x - o.x, dy = point.y - o.y, dz = point.z - o.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < this.minDistance || d > T.aimRange) return;
    const aside = dx * this.side.x + dy * this.side.y + dz * this.side.z;
    const ahead = dx * f.x + dy * f.y + dz * f.z;
    const h = dx * up.x + dy * up.y + dz * up.z;
    const flatly = Math.sqrt(Math.max(1e-6, d * d - h * h));
    // Behind, where the thumb is, either hand will do.
    const back = this.back && ahead < 0 && dx * this.want.x + dy * this.want.y + dz * this.want.z > 0.7 * flatly;
    if (!back && (aside < T.aimWrongSide * d || ahead < BEHIND)) return;
    const k = back ? 1 : this.asks;
    // Round a corner the line may go out level; to hang from, an anchor has to be overhead.
    if (h < T.aimMinHeight * (1 - k)) return;
    this.world.groundAt(point, this.ground);
    const anchorHeight = len(point) - this.ground.radius;
    if (anchorHeight - T.clearance < T.minLength) return;
    const lowest = arcFloor(this.altitude, anchorHeight, this.speed, k, this.course, T);
    const maxLength = Math.max(T.minLength, anchorHeight - lowest);

    let guess = 0;
    if (k < 1) {
      // Straight on: where it sweeps down to, how far ahead it catches, how much of it pulls aside.
      const low = anchorHeight - d;
      const floor = Math.max(T.swingLow, lowest, this.altitude - 20);
      const sweep = low > floor ? 1 - (low - floor) / 26 : 1 - (floor - low) / 14;
      const lead = Math.atan2(ahead, Math.max(1, h));
      const caught = smoothstep(8 * DEG, 40 * DEG, lead) * (1 - 0.8 * smoothstep(60 * DEG, 78 * DEG, lead));
      guess += (1 - k) * (0.9 * Math.max(-1, sweep) + 0.9 * caught - 1.4 * Math.max(0, aside / d - 0.35) + this.start * START_AHEAD * (ahead / d - 0.6));
    }
    if (k > 0) {
      let turn: number;
      if (back) {
        // The faster it goes the further back: on a short line it comes round into the front it holds on to.
        turn = 1.8 - Math.abs(flatly - 14 - 0.8 * this.speed) / 24 - Math.abs(h - 10) / 18;
      } else if (this.hasCorner) {
        // Round this corner: near its edge, and not far above the car, which will have come down by then.
        const c = this.next.corner;
        const cx = point.x - c.x, cy = point.y - c.y, cz = point.z - c.z;
        const cu = cx * up.x + cy * up.y + cz * up.z;
        const flat = Math.sqrt(Math.max(0, cx * cx + cy * cy + cz * cz - cu * cu));
        turn = 2 - flat / 9 - Math.abs(h - 6) / 16;
      } else {
        // No street that way: something abeam, near and not far above.
        const flat = Math.sqrt(Math.max(1e-6, d * d - h * h));
        turn = 1.4 - Math.abs(Math.atan2(aside, ahead) - 60 * DEG) / (50 * DEG) - Math.abs(flat - 18) / 20 - Math.abs(h - 10) / 18;
      }
      guess += k * Math.max(-1.5, turn);
    }
    if (kind === 'body') guess += 0.5;
    if (incumbent) guess += 0.6;

    const c = this.candidates[this.count++];
    copy(c.point, point);
    copy(c.normal, normal);
    c.kind = kind;
    c.objectId = objectId;
    c.distance = d;
    c.guess = guess;
    c.needsSight = needsSight;
    c.incumbent = incumbent;
    c.maxLength = maxLength;
    c.floor = lowest;
  }

  private queryFeatures(o: Vec3, range: number): number {
    const c = this.featureCentre;
    const dx = o.x - c.x, dy = o.y - c.y, dz = o.z - c.z;
    const stale = this.featuresMove && ++this.featureAge >= MOVING_REUSE;
    if (!stale && this.featureCount >= 0 && dx * dx + dy * dy + dz * dz < FEATURE_REUSE * FEATURE_REUSE && this.featureRange === range) return this.featureCount;
    copy(c, o);
    this.featureRange = range;
    this.featureCount = this.world.anchorFeaturesNear(o, range + FEATURE_REUSE, this.features);
    // What moves comes last in the list (world/bodies.ts).
    this.featuresMove = this.featureCount > 0 && this.features[this.featureCount - 1].kind === 'body';
    this.featureAge = 0;
    this.lastRayCount++;
    return this.featureCount;
  }

  private visible(c: Candidate): boolean {
    const d = this.dir;
    set(d, (c.point.x - this.origin.x) / c.distance, (c.point.y - this.origin.y) / c.distance, (c.point.z - this.origin.z) / c.distance);
    this.lastRayCount++;
    if (!this.world.raycast(this.origin, d, c.distance, this.hit)) return true;
    return this.hit.distance >= c.distance - SIGHT_TOLERANCE || ((c.kind === 'tree' || c.kind === 'body') && this.hit.objectId === c.objectId);
  }

  // --- Swinging in the head ----------------------------------------------------------------------

  /** How far beyond the next ring's plane a point is (m); before it, less than nothing. */
  private beyond(q: Vec3): number {
    const { center: c, normal: n } = this.ghost.through;
    return (q.x - c.x) * n.x + (q.y - c.y) * n.y + (q.z - c.z) * n.z;
  }

  /** How well a way that crosses the ring's plane at `q` goes through it: 1 in the middle, 0 well outside. */
  private threads(q: Vec3): number {
    const { center: c, radius: r } = this.ghost.through;
    sub(this.tmp, q, c);
    return 1 - smoothstep(0.4 * r, 1.8 * r, len(this.tmp));
  }

  /**
   * Swing from this anchor, the thumb where it is, until the arc ends, and say how good that was: how
   * much the car ends up going the way the thumb points and how far it got that way, how near it swept
   * to the road, and whether anything stood in the way.
   */
  private imagine(c: Candidate, hand: Hand): number {
    const T = this.tuning;
    const g = this.ghost;
    const rope = this.lines[hand];
    const a = this.a;
    copy(g.p, this.p);
    copy(g.v, this.v);
    copy(g.up, this.up);
    copy(g.heading, this.heading);
    g.altitude = this.altitude;
    g.time = 0;
    rope.reset();
    rope.active = true;
    rope.phase = 'attached';
    copy(rope.anchor, c.point);
    rope.maxLength = c.maxLength;
    rope.attachedAt = 0;
    this.swing.begin(rope, T);
    copy(this.from, g.p);
    const drag = dragCoefficient(T, true);
    const pull = this.gravity;
    let low = this.altitude;
    let struck = 0;
    let theta = -1;
    let wound = 0;
    const ring = g.through;
    const ahead = ring.on;
    let before = ahead ? this.beyond(g.p) : 0;
    let thread = 0;
    let i = 1;
    for (; i <= STEPS; i++) {
      this.swing.steer(rope, this.wish, T, STEP);
      const speed = len(g.v);
      set(a, -g.up.x * pull - drag * speed * g.v.x, -g.up.y * pull - drag * speed * g.v.y, -g.up.z * pull - drag * speed * g.v.z);
      this.swing.forces(rope, a, T, 1);
      addScaled(g.v, g.v, a, STEP);
      addScaled(g.p, g.p, g.v, STEP);
      g.time += STEP;
      const r = len(g.p);
      set(g.up, g.p.x / r, g.p.y / r, g.p.z / r);
      this.swing.hold(rope, T, STEP);
      if (rope.taut) wound += rope.reelRate * STEP;
      this.world.groundAt(g.p, this.ground);
      g.altitude = len(g.p) - this.ground.radius;
      if (ring.on) {
        const now = this.beyond(g.p);
        if (now >= 0) {
          ring.on = false;
          thread = this.threads(addScaled(this.probe, g.p, g.v, -STEP * (now / Math.max(1e-6, now - before))));
        }
        before = now;
      }
      if (g.altitude < low) low = g.altitude;
      if (g.altitude < 1) {
        // On the road: it slides along it and swings on, but it is no swing to be proud of.
        struck += 0.02;
        const down = dot(g.v, g.up);
        if (down < 0) addScaled(g.v, g.v, g.up, -down);
        addScaled(g.p, g.p, g.up, 1 - g.altitude);
      }
      if (i % LOOK === 0) {
        sub(this.dir, g.p, this.from);
        const went = normalize(this.dir, this.dir);
        this.lastRayCount++;
        if (went > 0.2 && this.world.raycast(this.from, this.dir, went + 1.2, this.hit) && this.hit.surface !== 'ground' && this.hit.surface !== 'water' && this.hit.surface !== 'terrain') {
          // Into a wall: how squarely, and how soon.
          const square = Math.max(0, -dot(this.dir, this.hit.normal));
          struck += (0.5 + 1.6 * square) * (1 - 0.4 * (i / STEPS));
          break;
        }
        copy(this.from, g.p);
      }
      theta = this.swing.angleOf(rope);
      // (With the thumb pulled back the arm holds on, and the car swings back.)
      if (theta > ARC_END && dot(g.v, g.up) > 0 && Math.abs(this.swing.off) < BACK) break;
    }
    const t = g.time;
    if (ring.on && struck < 0.5) {
      // Not there yet: the flight that comes after the arc may go through it.
      const comes = dot(g.v, ring.normal);
      const fly = comes > 4 ? -before / comes : Infinity;
      if (fly < FLIGHT) {
        addScaled(this.probe, g.p, g.v, fly);
        thread = 0.8 * this.threads(addScaled(this.probe, this.probe, g.up, -0.5 * pull * fly * fly));
      }
    }
    ring.on = ahead;
    projectOnPlane(this.tmp, g.v, g.up);
    const flat = normalize(this.tmp, this.tmp);
    const facing = flat > 2 ? dot(this.tmp, this.want) : 0;
    sub(this.dir, g.p, this.p);
    const got = dot(this.dir, this.want) / (Math.max(0.5, t) * Math.max(14, this.speed));
    // What comes next: a wall right in front is a poor place to end up.
    let next = 0;
    if (struck === 0) {
      this.lastRayCount++;
      if (flat > 2 && this.world.raycast(g.p, this.tmp, 16, this.hit) && this.hit.surface !== 'ground') next = 0.5 * (1 - this.hit.distance / 16) * Math.max(0, -dot(this.tmp, this.hit.normal));
    }
    const floor = Math.max(T.swingLow, c.floor, this.altitude - 20);
    const sweep = low > floor ? 1 - (low - floor) / 18 : 1 - (floor - low) / 5;
    const rose = clamp(theta / ARC_END, 0, 1);
    const long = smoothstep(0.5, 1, t);
    return 1.3 * facing + (0.6 + START_FAR * this.start) * got + T.aimSweep * (1 - 0.6 * this.asks) * clamp(sweep, -1, 1) + 0.3 * rose + 0.3 * long + T.aimThrough * thread - struck - next - 0.04 * wound;
  }
}
