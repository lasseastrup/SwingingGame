/**
 * The play layer: everything between the simulation, which only knows a car with two lines, and the
 * city, which only knows its own business. It decides what the hands do, passes knocks on to the things
 * knocked, keeps the chain, and gives the car its face.
 *
 * It runs after the simulation's steps every frame. What happens goes out as events through
 * `PlayWorld.emit`, and every event of the frame, its own included, comes back through `onEvent`: that
 * is where moves are scored, so nothing is scored twice.
 */
import type { ControlScheme, GameEvent, PlayerSnapshot, Settings } from '../contracts/game';
import type { DynamicBody, PropHit, VehicleKind } from '../contracts/life';
import type { Vec3 } from '../contracts/world';
import { addScaled, clamp, copy, dot, len, scale, sub, v3 } from '../sim/vec';
import { HeroActs } from './acting';
import { Carry } from './carry';
import { Chain } from './chain';
import { GameClock } from './clock';
import { Foliage } from './foliage';
import { Hands, nearestOnBody } from './hands';
import { CRASH_MOVES, LEAF_MOVES, PROP_MOVES, TRICK_MOVES, VEHICLE_NAMES, surfingLabel } from './moves';
import { Throws } from './throws';
import type { PlaySim, PlayWorld } from './world';

export const PLAY = {
  /** The car as loose things feel it (m), and the speed under which it only nudges (m/s). */
  bodyRadius: 1.35,
  strikeSpeed: 1.6,
  /** People jump out of the way of anything faster than this (m/s) within this far (m). */
  dodgeSpeed: 4,
  dodgeRadius: 3.4,
  /** The same thing touched the same way again counts after this long (s). */
  touchAgain: 0.3,
  /** Through a whole queue is one crash and not a stutter: the clock stops for it once in this long (s). */
  crashAgain: 0.8,
  /** Free fall longer than this is worth points when it ends (s). */
  bigAir: 2.4,
  /** On a wall for this long (s). */
  wallTime: 0.7,
  /** A fountain lifts the car up to this fast (m/s), this strongly (m/s²), this far out and up (m). */
  jetSpeed: 15,
  jetPush: 70,
  jetRadius: 1.9,
  jetHeight: 9,
  /** A tower caught at the brink is worth points, once in this long (s): it happens to a fast car all the time. */
  balanceAgain: 9,
  /** Through a tree this fast (a share of `FOLIAGE.full`) is worth points; slower is only untidy. */
  leafy: 0.36,
  /** This many fans in one go and the street applauds. */
  applause: 350,
} as const;

/** Extras a living system may have beyond its contract. */
interface MaybeFountains {
  fountains?(center: Vec3, radius: number, out: Vec3[]): number;
}

export class Play {
  readonly acts = new HeroActs();
  readonly clock = new GameClock();
  readonly chain: Chain;
  readonly hands: Hands;
  readonly carry: Carry;
  readonly throws = new Throws();
  private readonly foliage: Foliage | null;
  /** SLAP in the air may be a trick (the story says no when both hands are needed for something). */
  tricks = true;
  /** Score nothing (cutscenes, the menu's dive). */
  scoring = true;
  private readonly bodies: DynamicBody[] = new Array<DynamicBody>(6);
  private readonly hits: PropHit[] = Array.from({ length: 16 }, () => ({ kind: 'bin', position: v3(), speed: 0 }));
  private readonly touched: { id: number; how: string; until: number }[] = Array.from({ length: 8 }, () => ({ id: -1, how: '', until: 0 }));
  private touchedNext = 0;
  private crashed = -Infinity;
  private saves = 0;
  private saved = -Infinity;
  private readonly jets: Vec3[] = Array.from({ length: 4 }, () => v3());
  private readonly t = v3();
  private readonly q = v3();
  private time = 0;
  private airTime = 0;
  private wallTime = 0;
  /** Standing on something that moves: for how long towards the next link (s), and what it is. */
  private rideTime = 0;
  private ridden: VehicleKind | null = null;
  private towTime = 0;
  private slaps = 0;

  constructor(
    private readonly world: PlayWorld,
    private readonly sim: PlaySim & { setTricks(on: boolean): void },
  ) {
    this.chain = new Chain(world.emit);
    this.hands = new Hands(world, sim, this.acts, this.clock);
    this.carry = new Carry(sim, this.hands, this.acts);
    this.foliage = world.crowns ? new Foliage(world.crowns, world.emit) : null;
  }

  applySettings(s: Settings, controls: ControlScheme): void {
    this.hands.assist = s.assist;
    this.hands.auto = controls === 'hands';
  }

  /** The hero was put somewhere new: a mode's start, a cut. What it carries stays. */
  placed(): void {
    this.hands.reset();
    this.foliage?.reset();
    this.slaps = this.sim.slaps;
    this.airTime = this.wallTime = this.rideTime = this.towTime = 0;
    this.chain.clear();
  }

  /** Everything back to an ordinary car on an ordinary day. */
  reset(): void {
    this.carry.free();
    this.throws.clear();
    this.hands.offers.clear();
    this.hands.things.clear();
    this.hands.enabled = true;
    this.clock.reset();
    this.acts.reset();
    this.scoring = true;
    this.tricks = true;
    this.sim.setArms(true, true);
    this.placed();
  }

  /** `dt` game seconds, after the simulation's steps. */
  update(dt: number): void {
    const s = this.sim.current;
    this.time += dt;
    this.passTouches(s);
    if (dt > 0) {
      this.strike(s);
      this.fountains(s, dt);
      this.foliage?.update(s, dt);
    }
    this.throwIfAsked(s);
    this.hands.update(dt);
    this.carry.update(dt);
    this.throws.update(dt);
    this.tally(s, dt);
    this.chain.update(dt, s.left.active || s.right.active ? 'line' : s.supported ? 'ground' : 'air');
    this.acts.update(dt);
    // In the air the button does one thing: a throw or a hand to meet, when there is one, comes first.
    const item = this.carry.item;
    const deliver = item !== null && this.throws.catchers.size > 0 && this.throws.best(item, s.position, s.heading, this.t) !== null;
    this.sim.setTricks(this.tricks && !deliver && !this.hands.tempting);
  }

  // -------------------------------------------------------------------------------------------
  // The city

  /** What the simulation ran into this frame finds out about it, once. */
  private passTouches(s: PlayerSnapshot): void {
    for (let i = 0; i < this.sim.touchCount; i++) {
      const t = this.sim.touches[i];
      if (this.touched.some((x) => x.id === t.id && x.how === t.how && x.until > this.time)) continue;
      const slot = this.touched[this.touchedNext++ % this.touched.length];
      slot.id = t.id;
      slot.how = t.how;
      slot.until = this.time + PLAY.touchAgain;
      this.world.bodies.get(t.id)?.onTouch?.(t.how, t.impulse);
      if (t.how !== 'bump' && t.how !== 'crash') continue;
      const hard = clamp(len(t.impulse) / 24, 0, 1);
      if (hard < 0.15) continue;
      if (t.how === 'crash') this.through(hard);
      else {
        this.clock.hit(0.15, 0.03 + 0.04 * hard, 0.09);
        this.sim.punch(1.5 * hard, 0.15 + 0.35 * hard);
        this.acts.feel(s.speed > 12 ? 'surprised' : 'worried', 0.7);
      }
    }
  }

  /** Right through somebody: a knock that says how heavy they were, and does not take the way out of the car. It begins to like this. */
  private through(hard: number): void {
    const first = this.time > this.crashed + PLAY.crashAgain;
    this.crashed = this.time;
    if (first) this.clock.hit(0.3, 0.02 + 0.025 * hard, 0.07);
    this.sim.punch(1.6 * hard, first ? 0.12 + 0.26 * hard : 0.1);
    this.acts.feel(first ? 'surprised' : 'joy', 0.8);
  }

  /** The car's body among bins and people. */
  private strike(s: PlayerSnapshot): void {
    if (s.speed > PLAY.strikeSpeed) this.world.props.strike(s.position, PLAY.bodyRadius, s.velocity, false, this.hits);
    if (s.speed > PLAY.dodgeSpeed && s.altitude < 4) this.world.crowd.dodge(s.position, s.velocity, PLAY.dodgeRadius);
  }

  /** A burst hydrant is a lift. */
  private fountains(s: PlayerSnapshot, dt: number): void {
    const jets = (this.world.props as MaybeFountains).fountains;
    if (!jets || s.left.active || s.right.active) return;
    const n = jets.call(this.world.props, s.position, PLAY.jetHeight, this.jets);
    for (let i = 0; i < n; i++) {
      sub(this.t, s.position, this.jets[i]);
      const h = dot(this.t, s.up);
      if (h < -0.5 || h > PLAY.jetHeight) continue;
      addScaled(this.t, this.t, s.up, -h);
      if (len(this.t) > PLAY.jetRadius) continue;
      const rising = dot(s.velocity, s.up);
      if (rising >= PLAY.jetSpeed) continue;
      this.sim.push(scale(this.q, s.up, Math.min(PLAY.jetSpeed - rising, PLAY.jetPush * dt)));
      this.acts.feel('joy', 0.6);
    }
  }

  /** SLAP with something to deliver and somebody to deliver it to is a throw. */
  private throwIfAsked(s: PlayerSnapshot): void {
    const pressed = this.sim.slaps !== this.slaps;
    this.slaps = this.sim.slaps;
    const item = this.carry.item;
    if (!pressed || item === null || this.throws.catchers.size === 0) return;
    const to = this.throws.best(item, s.position, s.heading, this.t);
    if (!to) return;
    this.carry.top(this.q);
    this.world.emit({ type: 'throw', item, position: { ...this.q } });
    this.throws.throwTo(item, this.q, s.up, to, !s.supported);
    this.carry.use();
    this.hands.swallow();
    this.acts.feel('focus', 0.5);
  }

  // -------------------------------------------------------------------------------------------
  // Keeping score

  /** The moves that are states rather than moments: hang time, wall driving, bus surfing. */
  private tally(s: PlayerSnapshot, dt: number): void {
    const line = s.left.active || s.right.active;
    if (!this.scoring) {
      this.airTime = this.wallTime = this.rideTime = this.towTime = 0;
      return;
    }
    if (this.carry.saves !== this.saves) {
      if (this.carry.saves > this.saves && this.time - this.saved > PLAY.balanceAgain) {
        this.saved = this.time;
        this.chain.add('balance', 'BALANCED DIET', 14);
      }
      this.saves = this.carry.saves;
    }

    if (s.supported || line) {
      if (this.airTime > PLAY.bigAir) this.chain.add('air', 'HANG TIME', Math.min(60, 10 * this.airTime));
      this.airTime = 0;
    } else this.airTime += dt;

    if (s.mode === 'wallrun') {
      const before = this.wallTime;
      this.wallTime += dt;
      if (before < PLAY.wallTime && this.wallTime >= PLAY.wallTime) this.chain.add('wall', 'WALL DRIVE', 15);
      this.chain.keep();
    } else this.wallTime = 0;

    if (this.sim.towed) {
      this.towTime += dt;
      if (this.towTime >= 1) {
        this.towTime -= 1;
        this.chain.add('tow', this.ridden === 'bus' || this.ridden === null ? 'BUS SKIING' : 'ROAD SKIING', 12);
      }
      this.chain.keep();
    } else this.towTime = 0;

    const body = s.supported && s.altitude > 1.4 && !this.sim.towed ? this.under(s) : null;
    if (body && len(body.velocity) > 3) {
      this.rideTime += dt;
      if (this.rideTime >= 1) {
        this.rideTime -= 1;
        const kind = body.kind === 'blimp' ? 'blimp' : body.kind === 'boat' ? 'boat' : this.ridden;
        this.chain.add('surf', surfingLabel(kind), 12);
      }
      this.chain.keep();
    } else this.rideTime = 0;
  }

  /** The moving thing the car stands on, if any. */
  private under(s: PlayerSnapshot): DynamicBody | null {
    const n = this.world.bodies.near(s.position, 1.6, this.bodies);
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      if (!b.solid) continue;
      const d = nearestOnBody(b, s.position, this.q);
      if (d < 1.4 && dot(sub(this.t, s.position, this.q), s.up) > 0.7 * d) return b;
    }
    return null;
  }

  /** Every event of the game, whoever sent it. */
  onEvent(e: GameEvent): void {
    this.face(e);
    this.foliage?.onEvent(e);
    if (e.type === 'vehicleHit' && (e.how === 'land' || e.how === 'grab')) this.ridden = e.vehicle;
    if (e.type === 'chainBanked' && e.fans >= PLAY.applause * this.chain.audience) this.world.crowd.react(this.sim.current.position, 45, 'cheer', 3);
    if (this.scoring) this.score(e);
  }

  private score(e: GameEvent): void {
    const c = this.chain;
    switch (e.type) {
      case 'lineReleased':
        if (this.sim.current.supported) return;
        if (e.perfect) c.add('perfect', 'PERFECT SWING', 20 + 2 * Math.min(10, e.streak));
        else if (e.quality > 0.2) c.add('swing', 'SWING', 5 + 8 * e.quality);
        else c.keep();
        return;
      case 'slingshotLaunched':
        c.add('slingshot', 'SLINGSHOT', 30);
        return;
      case 'zip':
        c.add('zip', 'ZIP', 6);
        return;
      case 'haul':
        c.add('haul', 'GOING UP', 10);
        return;
      case 'nearMiss':
        c.add('near', 'NEAR MISS', 12);
        return;
      case 'waterEnter':
        c.add('water', 'NOT A BOAT', 15);
        return;
      case 'driftEnd':
        if (e.level > 0) c.add('drift', e.level === 3 ? 'RIDICULOUS DRIFT' : e.level === 2 ? 'BIG DRIFT' : 'DRIFT', [0, 10, 20, 35][e.level]);
        return;
      case 'trickTurn':
        c.keep();
        return;
      case 'trickEnd': {
        if (e.turns < 1) return;
        const [move, label, points] = TRICK_MOVES[e.trick];
        c.add(move, e.turns > 1 ? `${label} ×${e.turns}` : label, points * e.turns * (1 + 0.25 * (e.turns - 1)));
        return;
      }
      case 'trickBail':
        c.lose();
        return;
      case 'highFive': {
        const perfect = e.quality >= 0.8;
        c.add('five', perfect ? 'PERFECT FIVE' : 'HIGH FIVE', (perfect ? 28 : 14) + 3 * Math.min(20, e.chain - 1));
        return;
      }
      case 'propHit': {
        const [label, points] = PROP_MOVES[e.prop];
        c.add(e.prop, label, points + (e.slapped ? 3 : 0));
        return;
      }
      case 'leaves': {
        if (e.what !== 'out' || e.strength < PLAY.leafy) return;
        const [label, points] = LEAF_MOVES[e.sort];
        c.add('leaves', label, points);
        return;
      }
      case 'vehicleHit':
        if (e.how === 'land') c.add('land', `LANDED ON ${VEHICLE_NAMES[e.vehicle]}`, 25);
        else if (e.how === 'slap') c.add('slap', this.under(this.sim.current) ? 'THIS BAD BOY' : `SLAPPED ${VEHICLE_NAMES[e.vehicle]}`, 10);
        else if (e.how === 'grab') c.add('hitch', `BORROWED ${VEHICLE_NAMES[e.vehicle]}`, 14);
        else if (e.how === 'crash' && e.vehicle !== 'blimp' && e.vehicle !== 'balloon') c.add('crash', ...CRASH_MOVES[e.vehicle]);
        return;
      case 'collect':
        if (e.kind === 'spark') c.add('spark', 'SHINY', 8);
        else if (e.kind === 'glove') c.add('glove', 'LOST AND FOUND', 60);
        else if (e.kind === 'billboard') c.add('billboard', 'READ THE SIGN', 60);
        return;
      case 'caught':
        c.add('delivery', e.good ? 'DELIVERED WITH STYLE' : 'DELIVERED', e.good ? 45 : 25);
        return;
      default:
        return;
    }
  }

  /** What the car makes of it all. */
  private face(e: GameEvent): void {
    const a = this.acts;
    switch (e.type) {
      case 'trickBail':
        a.feel('dizzy', 2.2);
        this.clock.hit(0.25, 0.09, 0.16);
        return;
      case 'stumble':
        a.feel('dizzy', 1.1);
        return;
      case 'nearMiss':
        a.feel('surprised', 0.6);
        return;
      case 'leaves':
        if (e.what === 'in' && e.strength > PLAY.leafy) a.feel('surprised', 0.45);
        return;
      case 'slingshotFired':
      case 'driftStart':
        a.feel('focus', 0.9);
        return;
      case 'slingshotLaunched':
      case 'boost':
        a.feel('joy', 1.2);
        return;
      case 'trickEnd':
        if (e.turns > 0) a.feel(e.turns > 1 ? 'joy' : 'smug', 1);
        return;
      case 'chainBanked':
        if (e.fans >= PLAY.applause * this.chain.audience) a.feel('smug', 1.8);
        return;
      case 'waterEnter':
        a.feel('surprised', 0.9);
        return;
      case 'landed':
        if (e.impact > 22) a.feel('dizzy', 0.6);
        return;
      default:
        return;
    }
  }

  /** The hero's position copied out, for things that follow it. */
  where(out: Vec3): Vec3 {
    return copy(out, this.sim.current.position);
  }
}
