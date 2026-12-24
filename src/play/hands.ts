/**
 * What the hands do when they are not holding on to a line (VISION §5): high fives, slaps, both arms
 * held out like a child being an aeroplane, and hanging on to a bus's bumper.
 *
 * One press of SLAP reaches for the best thing near: a raised palm the car is about to pass, whatever
 * the story has put in reach, something loose, a vehicle, a wall. A palm is met as the car draws level
 * with it, however early the press was: the glove waits out there for it, so hands always meet where
 * hands would, and the *timing of the press* decides how good it was. Held, the arms stay out and take
 * every palm that comes past (a good one, never a perfect one: that is what tapping is for).
 *
 * The glove's path is ours, frame by frame (`HeroActing`): out from the shoulder, there on the beat,
 * stuck to the palm for a moment while the car drives on, which is what makes the arm rubber, and back.
 */
import type { AssistLevel, Hand, PlayerSnapshot, SlapHit } from '../contracts/game';
import type { DynamicBody, HandTarget, PropHit } from '../contracts/life';
import type { CastId, HandActing } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { newRayHit } from '../contracts/world';
import { addScaled, clamp, copy, cross, dist, dot, len, lerpV, normalize, projectOnPlane, scale, set, sub, v3 } from '../sim/vec';
import type { HeroActs } from './acting';
import type { GameClock } from './clock';
import type { PlaySim, PlayWorld } from './world';

/** Something the story wants slapped (or caught): a clamp in the air, a hat, the last button in the world. */
export interface Slappable {
  /** Where it is now; false while it is nowhere to be reached. */
  at(out: Vec3): boolean;
  /** What the slap is, for the sound of it. */
  readonly kind: SlapHit;
  /** How far the hand goes for it (m). */
  readonly reach: number;
  /** The hand closes round it instead of hitting it. */
  readonly grab?: boolean;
  /** Met, by a hand moving at `velocity` (m/s): what happens is up to the story. */
  slapped(hand: Hand, velocity: Vec3): void;
}

/** One of the cast holding a hand up. */
export interface FiveOffer {
  readonly who: CastId;
  palm(out: Vec3): Vec3;
  /** How far the car's hand comes for it (m); default the crowd's. */
  readonly reach?: number;
  met(quality: number, hand: Hand): void;
}

export const HANDS = {
  /** How far a glove goes for a raised palm, for a vehicle, for something loose, for a wall (m). */
  reach: 5.6,
  vehicleReach: 3.9,
  propReach: 3.7,
  wallReach: 3.2,
  /** From the press to the clap when nothing has to be waited for (s). */
  contact: 0.07,
  /** The best moment to press is this long before the car is level with the palm (s): people press a little early. */
  lead: 0.06,
  /** Within this much of it is perfect (s), by assist level. */
  perfect: { relaxed: 0.15, standard: 0.1, pro: 0.065 } as Record<AssistLevel, number>,
  /** A press this early still takes the palm, waiting for it (s), and this late (s). */
  early: 0.55,
  late: 0.16,
  /** Held out, the arm starts for a palm this long before it is level (s). */
  autoLead: 0.1,
  autoQuality: 0.62,
  /** Standing still nobody can be judged on timing. */
  slowQuality: 0.72,
  slow: 3,
  /** A slap at nothing stays dangerous for this long (s). */
  live: 0.24,
  /** Glued to the palm, and back to the steering wheel (s). */
  stuck: 0.06,
  back: 0.26,
  /** Held for this long, the arms go out and may take hold of a bumper (s). */
  held: 0.13,
  towReach: 8,
  /** High fives in a row: this long between two (s). */
  streak: 7,
  /** The same person again, not before this long (s). */
  again: 3,
} as const;

type TargetKind = 'palm' | 'offer' | 'thing' | 'prop' | 'vehicle' | 'wall';

class Reach {
  phase: 'idle' | 'going' | 'stuck' | 'back' | 'out' = 'idle';
  time = 0;
  contactIn = 0;
  kind: TargetKind = 'palm';
  id = -1;
  offer: FiveOffer | null = null;
  thing: Slappable | null = null;
  quality = 0;
  /** While the arm is out: how much longer it lashes about for something to hit (s). */
  live = 0;
  weight = 0;
  /** Where the target is, where the glove is, and where it set off from (in the car's own frame). */
  readonly point = v3();
  readonly glove = v3();
  readonly from = v3();
  readonly normal = v3();
}

const NEAR = 16;
const BOTH: readonly Hand[] = ['left', 'right'];
/** The car holds itself as if it slid from this much of a slide on (character/actor.ts, `groundArm`). */
const SLIDING = 0.12;

export class Hands {
  /** Hands the cast holds up, and things to slap, for as long as the story leaves them here. */
  readonly offers = new Set<FiveOffer>();
  readonly things = new Set<Slappable>();
  /** The arms do as they are told (off: held in, in mission 7). */
  enabled = true;
  /** Reach for every palm without being asked: the two-hands scheme has no SLAP button on a phone. */
  auto = false;
  assist: AssistLevel = 'standard';
  /** High fives in a row. */
  fives = 0;
  private sinceFive = 0;
  private readonly left = new Reach();
  private readonly right = new Reach();
  /** A hand with something in it. */
  private readonly full = { left: false, right: false };
  private slaps = 0;
  private heldFor = 0;
  private lastSide: Hand = 'left';
  private readonly palms: HandTarget[] = Array.from({ length: NEAR }, () => ({ id: -1, position: v3(), who: null }));
  private palmCount = 0;
  /** The people met last, and when: a hand that is slow to come down is not met twice. */
  private readonly met = new Int32Array(8).fill(-1);
  private readonly metWhen = new Float64Array(8);
  private metNext = 0;
  private time = 0;
  private readonly bodies: DynamicBody[] = new Array<DynamicBody>(12);
  private readonly hits: PropHit[] = Array.from({ length: 12 }, () => ({ kind: 'bin', position: v3(), speed: 0 }));
  private readonly ray = newRayHit();
  private readonly rightDir = v3();
  private readonly d = v3();
  private readonly q = v3();
  private readonly w = v3();
  private readonly best = v3();
  private readonly bestNormal = v3();
  private readonly glance = v3();

  constructor(
    private readonly world: PlayWorld,
    private readonly sim: PlaySim,
    private readonly acts: HeroActs,
    private readonly clock: GameClock,
  ) {}

  /** This hand carries something, or is free again: it reaches for nothing meanwhile. */
  setFull(hand: Hand, full: boolean): void {
    this.full[hand] = full;
    if (full) this.drop(hand === 'left' ? this.left : this.right);
  }

  /** Whether the hand is out somewhere just now (reaching, held out), for what else would use it. */
  busy(hand: Hand): boolean {
    return (hand === 'left' ? this.left : this.right).phase !== 'idle';
  }

  /** A press now would meet a hand, or something the story wants slapped: in the air that beats a trick. */
  get tempting(): boolean {
    if (!this.enabled) return false;
    const s = this.sim.current;
    for (const t of this.things) if (t.at(this.q) && dist(this.q, s.position) <= t.reach * 1.15) return true;
    for (const o of this.offers) if (this.arrival(o.palm(this.q), s, o.reach ?? HANDS.reach, true) > -1) return true;
    for (let i = 0; i < this.palmCount; i++) if (!this.taken(this.palms[i].id) && this.arrival(this.palms[i].position, s, HANDS.reach, true) > -1) return true;
    return false;
  }

  /** This frame's press went to something else (a throw): it is not a slap too. */
  swallow(): void {
    this.slaps = this.sim.slaps;
  }

  /** The hero was put somewhere else: the arms with it. */
  reset(): void {
    this.drop(this.left);
    this.drop(this.right);
    this.fives = 0;
    this.sinceFive = 0;
    this.heldFor = 0;
    this.slaps = this.sim.slaps;
    this.write();
  }

  update(dt: number): void {
    const s = this.sim.current;
    cross(this.rightDir, s.heading, s.up);
    this.time += dt;
    this.sinceFive += dt;
    if (this.fives > 0 && this.sinceFive > HANDS.streak && s.supported) this.fives = 0;
    this.palmCount = this.world.crowd.hands(s.position, HANDS.reach + Math.min(16, s.speed * HANDS.early), this.palms);

    const pressed = this.sim.slaps !== this.slaps;
    this.slaps = this.sim.slaps;
    this.heldFor = this.sim.slapHeld ? this.heldFor + dt : 0;
    if (!this.enabled) {
      if (this.left.phase !== 'idle') this.drop(this.left);
      if (this.right.phase !== 'idle') this.drop(this.right);
      this.write();
      return;
    }
    if (pressed) this.press(s);
    if (this.heldFor > HANDS.held) this.holdOut(s);
    if (this.auto) this.takePalm(s, false);
    this.step(this.left, 'left', s, dt);
    this.step(this.right, 'right', s, dt);
    this.look(s);
    this.write();
  }

  // -------------------------------------------------------------------------------------------
  // Choosing

  /** An arm that has nothing else to do. */
  private free(hand: Hand, s: PlayerSnapshot): boolean {
    const r = hand === 'left' ? this.left : this.right;
    return !this.full[hand] && !(hand === 'left' ? s.left : s.right).active && r.phase !== 'going' && r.phase !== 'stuck';
  }

  /** The free arm nearer to something `d` away; null when both have their hands full. */
  private armFor(d: Vec3, s: PlayerSnapshot): Hand | null {
    const side = dot(d, this.rightDir);
    const near: Hand = Math.abs(side) < 0.2 ? this.lastSide : side > 0 ? 'right' : 'left';
    if (this.free(near, s)) return near;
    const far: Hand = near === 'left' ? 'right' : 'left';
    return this.free(far, s) ? far : null;
  }

  /** SLAP went down (and was not a trick): reach for the best thing near. */
  private press(s: PlayerSnapshot): void {
    if (this.takeThing(s)) return;
    if (this.takePalm(s, true)) return;
    if (this.takeProp(s) || this.takeVehicle(s) || this.takeWall(s)) return;
    // Nothing there: the arm flies out anyway, and stays dangerous for a moment.
    const hand: Hand | null = this.free(this.lastSide === 'left' ? 'right' : 'left', s) ? (this.lastSide === 'left' ? 'right' : 'left') : this.free(this.lastSide, s) ? this.lastSide : null;
    if (!hand) return;
    const r = this.set(hand, s);
    r.phase = 'out';
    r.live = HANDS.live;
    this.world.emit({ type: 'slap', hand, position: { ...s.position }, hit: 'air' });
  }

  private takeThing(s: PlayerSnapshot): boolean {
    let best: Slappable | null = null;
    let bestD = Infinity;
    for (const t of this.things) {
      if (!t.at(this.q)) continue;
      const d = dist(this.q, s.position);
      if (d > t.reach || d >= bestD) continue;
      best = t;
      bestD = d;
      copy(this.best, this.q);
    }
    if (!best) return false;
    const hand = this.armFor(sub(this.d, this.best, s.position), s);
    if (!hand) return false;
    const r = this.set(hand, s);
    r.kind = 'thing';
    r.thing = best;
    this.go(r, this.best, HANDS.contact);
    return true;
  }

  /**
   * The palm the car is about to pass: `tap` when it was asked for (then the timing of the press is
   * judged), otherwise only one that is level already. True if a hand went for it.
   */
  private takePalm(s: PlayerSnapshot, tap: boolean): boolean {
    let bestScore = Infinity;
    let id = -1;
    let offer: FiveOffer | null = null;
    let eta = 0;
    for (let i = 0; i < this.palmCount; i++) {
      const h = this.palms[i];
      if (this.taken(h.id)) continue;
      const t = this.arrival(h.position, s, HANDS.reach, tap);
      const score = Math.abs(t - HANDS.lead);
      if (!(score < bestScore)) continue;
      bestScore = score;
      id = h.id;
      eta = t;
      copy(this.best, h.position);
    }
    for (const o of this.offers) {
      if (this.left.offer === o || this.right.offer === o) continue;
      const t = this.arrival(o.palm(this.q), s, o.reach ?? HANDS.reach, tap);
      const score = Math.abs(t - HANDS.lead) - 0.3; // the cast before the crowd
      if (!(score < bestScore)) continue;
      bestScore = score;
      offer = o;
      eta = t;
      copy(this.best, this.q);
    }
    if (id < 0 && !offer) return false;
    const hand = this.armFor(sub(this.d, this.best, s.position), s);
    if (!hand) return false;
    const r = this.set(hand, s);
    r.kind = offer ? 'offer' : 'palm';
    r.offer = offer;
    r.id = id;
    const slow = s.speed <= HANDS.slow;
    r.quality = slow ? HANDS.slowQuality : tap ? timing(Math.abs(eta - HANDS.lead), HANDS.perfect[this.assist]) : HANDS.autoQuality;
    this.go(r, this.best, slow ? HANDS.contact + 0.03 : Math.max(HANDS.contact, eta));
    return true;
  }

  /**
   * Seconds until the car is level with a palm (0 when it hardly moves), or NaN when it will not come
   * near enough, or not soon enough to go for it now.
   */
  private arrival(palm: Vec3, s: PlayerSnapshot, reach: number, tap: boolean): number {
    sub(this.d, palm, s.position);
    if (s.speed <= HANDS.slow) return len(this.d) <= reach ? HANDS.lead : NaN;
    const t = dot(this.d, s.velocity) / (s.speed * s.speed);
    if (t < -HANDS.late || t > (tap ? HANDS.early : HANDS.autoLead)) return NaN;
    addScaled(this.d, this.d, s.velocity, -t);
    return len(this.d) <= reach ? t : NaN;
  }

  private taken(id: number): boolean {
    if (this.left.phase === 'going' && this.left.kind === 'palm' && this.left.id === id) return true;
    if (this.right.phase === 'going' && this.right.kind === 'palm' && this.right.id === id) return true;
    const i = this.met.indexOf(id);
    return i >= 0 && this.time - this.metWhen[i] < HANDS.again;
  }

  private takeProp(s: PlayerSnapshot): boolean {
    addScaled(this.q, s.position, s.heading, 0.8);
    if (!this.world.props.nearest(this.q, HANDS.propReach, this.best)) return false;
    const hand = this.armFor(sub(this.d, this.best, s.position), s);
    if (!hand) return false;
    const r = this.set(hand, s);
    r.kind = 'prop';
    this.go(r, this.best, HANDS.contact);
    return true;
  }

  private takeVehicle(s: PlayerSnapshot): boolean {
    const n = this.world.bodies.near(s.position, HANDS.vehicleReach, this.bodies);
    let best: DynamicBody | null = null;
    let bestD: number = HANDS.vehicleReach;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      if (!b.solid) continue;
      const d = nearestOnBody(b, s.position, this.q);
      // What the car stands on is right there under it: only if there is nothing else.
      const cost = d < 1.3 && dot(sub(this.w, s.position, this.q), s.up) > 0.8 * d ? HANDS.vehicleReach - 0.1 : d;
      if (cost >= bestD) continue;
      best = b;
      bestD = cost;
      copy(this.best, this.q);
    }
    if (!best) return false;
    const hand = this.armFor(sub(this.d, this.best, s.position), s);
    if (!hand) return false;
    const r = this.set(hand, s);
    r.kind = 'vehicle';
    r.id = best.id;
    this.go(r, this.best, HANDS.contact);
    return true;
  }

  private takeWall(s: PlayerSnapshot): boolean {
    let bestD: number = HANDS.wallReach;
    let found = false;
    for (let k = 0; k < 3; k++) {
      if (k === 2) copy(this.w, s.heading);
      else scale(this.w, this.rightDir, k === 0 ? 1 : -1);
      if (!this.world.query.raycast(s.position, this.w, bestD, this.ray) || this.ray.surface !== 'wall') continue;
      found = true;
      bestD = this.ray.distance;
      copy(this.best, this.ray.point);
      copy(this.bestNormal, this.ray.normal);
    }
    if (!found) return false;
    const hand = this.armFor(sub(this.d, this.best, s.position), s);
    if (!hand) return false;
    const r = this.set(hand, s);
    r.kind = 'wall';
    copy(r.normal, this.bestNormal);
    this.go(r, this.best, HANDS.contact);
    return true;
  }

  /** SLAP is held: every free arm goes out to the side; one may take hold of a bumper in front. */
  private holdOut(s: PlayerSnapshot): void {
    if (this.sim.towed) return;
    // Sliding round a bend (SLAP does that as well, DESIGN §3.10) the hand on the inside is down on the road,
    // which is how the car holds itself (character/actor.ts): only the outer arm is flung out.
    const down: Hand | null = s.drift > SLIDING ? 'left' : s.drift < -SLIDING ? 'right' : null;
    if (!down && s.supported && !s.left.active && !s.right.active && this.grabBumper(s)) return;
    for (const hand of BOTH) {
      const r = hand === 'left' ? this.left : this.right;
      if (hand !== down) {
        if (r.phase !== 'out' && this.free(hand, s)) this.set(hand, s).phase = 'out';
      } else if (r.phase === 'out') {
        r.phase = 'back';
        r.time = 0;
      }
    }
    this.takePalm(s, false);
  }

  private grabBumper(s: PlayerSnapshot): boolean {
    const n = this.world.bodies.near(s.position, HANDS.towReach, this.bodies);
    let best: DynamicBody | null = null;
    let bestD: number = HANDS.towReach;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      if (b.kind !== 'vehicle' || !b.grab || len(b.velocity) < 2) continue;
      addScaled(this.q, b.position, b.forward, -b.half.z);
      addScaled(this.q, this.q, b.up, -0.4 * b.half.y);
      sub(this.d, this.q, s.position);
      const d = len(this.d);
      // In front of the car, and going away from it rather than about to drive over it.
      if (d >= bestD || dot(this.d, s.heading) < 0.35 * d || dot(this.d, b.velocity) < 0) continue;
      best = b;
      bestD = d;
      copy(this.best, this.q);
    }
    if (!best) return false;
    const side: Hand = dot(sub(this.d, this.best, s.position), this.rightDir) > 0 ? 'right' : 'left';
    const hand = !this.full[side] ? side : side === 'left' ? 'right' : 'left';
    if (this.full[hand] || !this.sim.tow(hand, best.id, this.best)) return false;
    this.drop(this.left);
    this.drop(this.right);
    this.acts.feel('joy', 1.5);
    best.onTouch?.('grab', set(this.w, 0, 0, 0));
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Moving

  /** The arm starts something new: from where the glove is now. */
  private set(hand: Hand, s: PlayerSnapshot): Reach {
    const r = hand === 'left' ? this.left : this.right;
    this.lastSide = hand;
    if (r.phase === 'idle' || r.weight < 0.05) this.place(r.glove, s, hand, 1.15, 0.35, 0.3);
    sub(this.d, r.glove, s.position);
    set(r.from, dot(this.d, this.rightDir), dot(this.d, s.up), dot(this.d, s.heading));
    r.time = 0;
    r.live = 0;
    r.offer = null;
    r.thing = null;
    r.id = -1;
    return r;
  }

  private go(r: Reach, point: Vec3, contactIn: number): void {
    r.phase = 'going';
    r.contactIn = contactIn;
    copy(r.point, point);
  }

  private drop(r: Reach): void {
    r.phase = 'idle';
    r.weight = 0;
    r.offer = null;
    r.thing = null;
  }

  /** A point beside the car: `out` metres to the hand's side, `up` and `ahead`. */
  private place(o: Vec3, s: PlayerSnapshot, hand: Hand, out: number, up: number, ahead: number): Vec3 {
    addScaled(o, s.position, this.rightDir, hand === 'right' ? out : -out);
    addScaled(o, o, s.up, up);
    return addScaled(o, o, s.heading, ahead);
  }

  private step(r: Reach, hand: Hand, s: PlayerSnapshot, dt: number): void {
    r.time += dt;
    // A line took the arm: it wins.
    if ((hand === 'left' ? s.left : s.right).active && r.phase !== 'idle') {
      this.drop(r);
      return;
    }
    switch (r.phase) {
      case 'idle':
        r.weight = 0;
        return;
      case 'going': {
        this.follow(r);
        const t = Math.min(1, r.time / Math.max(1e-3, r.contactIn));
        // Out past the shoulder and in on the palm: a swing of the arm, not a straight line. A palm
        // that is still a while off is waited for with the hand already up.
        const e = t * t * (3 - 2 * t);
        addScaled(this.q, s.position, this.rightDir, r.from.x);
        addScaled(this.q, this.q, s.up, r.from.y);
        addScaled(this.q, this.q, s.heading, r.from.z);
        lerpV(r.glove, this.q, r.point, e);
        addScaled(r.glove, r.glove, s.up, 0.9 * Math.sin(Math.PI * t) * (1 - 0.5 * e));
        addScaled(r.glove, r.glove, this.rightDir, (hand === 'right' ? 0.8 : -0.8) * Math.sin(Math.PI * t));
        r.weight = Math.min(1, r.weight + dt / 0.05);
        if (r.time >= r.contactIn) {
          copy(r.glove, r.point);
          r.weight = 1;
          r.phase = 'stuck';
          r.time = 0;
          this.contact(r, hand, s);
        }
        return;
      }
      case 'stuck':
        copy(r.glove, r.point);
        r.weight = 1;
        if (r.time >= HANDS.stuck) {
          r.phase = this.heldFor > HANDS.held ? 'out' : 'back';
          r.time = 0;
          r.live = 0;
        }
        return;
      case 'out': {
        const bounce = 0.12 * Math.sin(this.time * 9 + (hand === 'left' ? 0 : 1.7)) * Math.min(1, s.speed / 12);
        this.place(this.q, s, hand, 2.35, 0.75 + bounce, 0.25);
        lerpV(r.glove, r.glove, this.q, r.weight < 0.05 ? 1 : 1 - Math.exp(-18 * dt));
        r.weight = Math.min(1, r.weight + dt / 0.07);
        r.live = Math.max(0, r.live - dt);
        if (r.live > 0) this.lash(r, s);
        else if (this.heldFor <= 0) {
          r.phase = 'back';
          r.time = 0;
        } else this.sweep(r, s);
        return;
      }
      case 'back': {
        // The glove lets go of the world and catches up with the car, no farther behind than an arm goes.
        this.place(this.q, s, hand, 1.4, 0.5, -0.2);
        lerpV(r.glove, r.glove, this.q, 1 - Math.exp(-9 * dt));
        sub(this.d, r.glove, s.position);
        const far = len(this.d);
        if (far > 6) addScaled(r.glove, s.position, this.d, 6 / far);
        r.weight = Math.max(0, 1 - r.time / HANDS.back);
        if (r.weight <= 0) this.drop(r);
        return;
      }
    }
  }

  /** The target moves: people lean, clamps fly, taxis drive. */
  private follow(r: Reach): void {
    switch (r.kind) {
      case 'palm':
        for (let i = 0; i < this.palmCount; i++) {
          if (this.palms[i].id === r.id) {
            copy(r.point, this.palms[i].position);
            return;
          }
        }
        return;
      case 'offer':
        r.offer?.palm(r.point);
        return;
      case 'thing':
        r.thing?.at(r.point);
        return;
      case 'vehicle': {
        const b = this.world.bodies.get(r.id);
        if (b) nearestOnBody(b, this.sim.current.position, r.point);
        return;
      }
    }
  }

  /** A slap at nothing that finds something after all. */
  private lash(r: Reach, s: PlayerSnapshot): void {
    const live = r.live;
    if (this.takeThing(s) || this.takePalm(s, true)) {
      if (r.phase === 'out') r.live = 0;
      return;
    }
    r.live = live;
    this.sweep(r, s);
  }

  /** An open hand at the end of an arm, at speed: whatever stands there goes. */
  private sweep(r: Reach, s: PlayerSnapshot): void {
    if (s.speed < 4) return;
    scale(this.w, s.velocity, 1.1);
    addScaled(this.w, this.w, s.up, 3);
    this.world.props.strike(r.glove, 0.85, this.w, true, this.hits);
  }

  // -------------------------------------------------------------------------------------------
  // Contact

  private contact(r: Reach, hand: Hand, s: PlayerSnapshot): void {
    const { emit } = this.world;
    // Which way the hand goes through it: toward it, forward and a little up.
    sub(this.d, r.point, s.position);
    normalize(this.d, this.d, s.heading);
    projectOnPlane(this.q, this.d, s.up);
    normalize(this.q, this.q, s.heading);
    switch (r.kind) {
      case 'palm':
      case 'offer':
        this.five(r, hand, s);
        return;
      case 'thing': {
        scale(this.w, this.d, 14);
        addScaled(this.w, this.w, s.velocity, 0.6);
        emit({ type: 'slap', hand, position: { ...r.point }, hit: r.thing!.kind });
        r.thing!.slapped(hand, this.w);
        this.sim.punch(1.5, 0.15);
        this.clock.hit(0.1, 0.045, 0.08);
        this.sim.addFlow(4);
        return;
      }
      case 'prop': {
        const speed = 9 + 0.45 * s.speed;
        scale(this.w, this.q, speed);
        addScaled(this.w, this.w, s.velocity, 0.75);
        addScaled(this.w, this.w, s.up, 5.5);
        emit({ type: 'slap', hand, position: { ...r.point }, hit: 'prop' });
        this.world.props.strike(r.point, 1, this.w, true, this.hits);
        this.sim.punch(0, 0.08);
        this.clock.hit(0.15, 0.03, 0.06);
        return;
      }
      case 'vehicle': {
        const b = this.world.bodies.get(r.id);
        scale(this.w, this.d, 6);
        emit({ type: 'slap', hand, position: { ...r.point }, hit: 'vehicle' });
        b?.onTouch?.('slap', this.w);
        addScaled(this.w, set(this.w, 0, 0, 0), this.q, -1.2);
        this.sim.push(this.w);
        this.sim.punch(0, 0.15);
        this.clock.hit(0.1, 0.04, 0.08);
        this.acts.feel('smug', 0.8);
        return;
      }
      case 'wall':
        // Off the wall like a swimmer off the end of the pool.
        scale(this.w, r.normal, s.supported ? 4 : 6.5);
        addScaled(this.w, this.w, s.up, s.supported ? 3.5 : 4);
        emit({ type: 'slap', hand, position: { ...r.point }, hit: 'wall' });
        this.sim.push(this.w);
        this.sim.punch(1, 0.1);
        return;
    }
  }

  private five(r: Reach, hand: Hand, s: PlayerSnapshot): void {
    this.fives++;
    this.sinceFive = 0;
    const perfect = r.quality >= 0.8;
    const who = r.offer?.who;
    const e = { type: 'highFive' as const, hand, position: { ...r.point }, quality: r.quality, chain: this.fives };
    this.world.emit(who ? { ...e, who } : e);
    if (r.offer) r.offer.met(r.quality, hand);
    else {
      const i = this.met.indexOf(r.id) >= 0 ? this.met.indexOf(r.id) : this.metNext++ % this.met.length;
      this.met[i] = r.id;
      this.metWhen[i] = this.time;
      if (s.speed > 1) scale(this.w, s.velocity, 1 / s.speed);
      else copy(this.w, this.q);
      this.world.crowd.highFive(r.id, this.w, s.speed);
    }
    // The world blinks, longer the better it was, and the car comes out of it a little faster: weaving
    // from hand to hand is the quick way down a street.
    if (perfect) this.clock.hit(0.04, 0.075, 0.13);
    else this.clock.hit(0.2, 0.03, 0.08);
    this.sim.punch(perfect ? 4 : 1.5, perfect ? 0.22 : 0.1);
    this.sim.addFlow(perfect ? 12 : 6);
    if (s.speed > HANDS.slow && s.supported) this.sim.push(scale(this.w, s.heading, perfect ? 1.8 : 0.7));
    this.acts.feel(perfect ? 'joy' : 'happy', perfect ? 1.4 : 0.8);
  }

  // -------------------------------------------------------------------------------------------
  // Out to the car's view

  /** The eyes go to the next palm down the road. */
  private look(s: PlayerSnapshot): void {
    let best = Infinity;
    for (let i = 0; i < this.palmCount; i++) {
      sub(this.d, this.palms[i].position, s.position);
      const ahead = dot(this.d, s.heading);
      if (ahead < 0.5 || ahead >= best) continue;
      best = ahead;
      copy(this.glance, this.palms[i].position);
    }
    if (best < Infinity) this.acts.glanceAt(this.glance);
  }

  private write(): void {
    this.writeHand(this.left, this.acts.out.left);
    this.writeHand(this.right, this.acts.out.right);
  }

  private writeHand(r: Reach, out: HandActing): void {
    out.weight = r.weight;
    if (r.weight <= 0) return;
    copy(out.target, r.glove);
    const s = this.sim.current;
    if (r.phase === 'out' || r.phase === 'back') {
      copy(out.palm, s.heading);
      out.shape = 'open';
      return;
    }
    sub(out.palm, r.point, s.position);
    normalize(out.palm, out.palm, s.heading);
    out.shape = r.kind === 'thing' && r.thing?.grab ? 'grip' : r.kind === 'palm' || r.kind === 'offer' ? 'flat' : 'open';
  }
}

/** How good a press `off` seconds from the best moment was: 0.8 and up is perfect. */
export function timing(off: number, window: number): number {
  if (off <= window) return 1 - 0.2 * (off / window) * (off / window);
  return clamp(0.78 - (off - window), 0.45, 0.78);
}

/** The point of a body's box nearest `p`; returns how far it is. */
export function nearestOnBody(b: DynamicBody, p: Vec3, out: Vec3): number {
  const dx = p.x - b.position.x;
  const dy = p.y - b.position.y;
  const dz = p.z - b.position.z;
  const x = clamp(dx * b.right.x + dy * b.right.y + dz * b.right.z, -b.half.x, b.half.x);
  const y = clamp(dx * b.up.x + dy * b.up.y + dz * b.up.z, -b.half.y, b.half.y);
  const z = clamp(dx * b.forward.x + dy * b.forward.y + dz * b.forward.z, -b.half.z, b.half.z);
  out.x = b.position.x + b.right.x * x + b.up.x * y + b.forward.x * z;
  out.y = b.position.y + b.right.y * x + b.up.y * y + b.forward.y * z;
  out.z = b.position.z + b.right.z * x + b.up.z * y + b.forward.z * z;
  return Math.hypot(p.x - out.x, p.y - out.y, p.z - out.z);
}
