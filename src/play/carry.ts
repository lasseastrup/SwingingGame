/**
 * What the car carries: a tower of pizzas that sways with every turn, a cat on the roof, a hat, a
 * colleague. A carried thing costs the hand that holds it: that arm throws no lines until it is empty.
 *
 * The load is a bendy tower on a moving tray. It wants to stand along the pull it feels, gravity and
 * the car's own acceleration together, so a gentle swing hardly moves it (at the bottom of one the pull
 * points straight through the car's floor) and a stop at a wall sends it over the bonnet.
 *
 * It only ever looks as if it will fall. The arm under it catches it at the brink every time, for it is a
 * joke and not a test: whoever has to creep about for five pizzas is not swinging through a city.
 */
import type { Hand, PlayerSnapshot } from '../contracts/game';
import type { CarryId } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { addScaled, clamp, copy, cross, dot, sub, v3 } from '../sim/vec';
import type { HeroActs } from './acting';
import type { Hands } from './hands';
import type { PlaySim } from './world';

export const CARRY = {
  /** The pull the load feels at rest (m/s²); below `least` of it, it floats rather than falls about. */
  gravity: 20,
  least: 9,
  /** How fast one box sways (rad/s) and how soon it stops (share of critical); taller towers are slower. */
  sway: 10,
  damping: 0.24,
  /** As far as it leans (rad), whatever the car does; and what it still has left of its swing when it is caught there. */
  brink: 0.62,
  caught: 0.3,
  /** It has been a near thing from this share of that on, and is all right again below this one. */
  near: 0.92,
  safe: 0.45,
  /** Accelerations are felt over about this long (s): the arm is rubber. */
  feel: 0.07,
  /** The simulation ends with a bump now and then (a landing, a hop): no more than this is felt (m/s²). */
  most: 45,
} as const;

export interface CarryOptions {
  hand?: Hand;
  /** On the roof: both hands stay free. */
  roof?: boolean;
  count?: number;
  /** How willingly it falls over: 0 not at all … 1 a tower of pizza. */
  wobble?: number;
}

export class Carry {
  item: CarryId | null = null;
  hand: Hand = 'left';
  roof = false;
  count = 0;
  wobble = 0;
  /** The lean (rad): about the car's forward axis (+ to its right) and its right axis (+ forward). */
  leanX = 0;
  leanZ = 0;
  /** It was at the brink and stands again: how often, since the load was taken. */
  saves = 0;
  private vx = 0;
  private vz = 0;
  private teetering = false;
  private readonly lastV = v3();
  private readonly accel = v3();
  private readonly t = v3();
  private readonly right = v3();
  private fresh = true;

  constructor(
    private readonly sim: PlaySim,
    private readonly hands: Hands,
    private readonly acts: HeroActs,
  ) {}

  /** How near the brink it is, 0…1: for whoever is worried about it. */
  get peril(): number {
    return this.item === null || this.wobble === 0 ? 0 : clamp(Math.hypot(this.leanX, this.leanZ) / CARRY.brink, 0, 1);
  }

  take(item: CarryId, o: CarryOptions = {}): void {
    this.free();
    this.item = item;
    this.hand = o.hand ?? 'left';
    this.roof = o.roof ?? false;
    this.count = o.count ?? 1;
    this.wobble = o.wobble ?? 0;
    this.leanX = this.leanZ = this.vx = this.vz = 0;
    this.teetering = false;
    this.saves = 0;
    this.fresh = true;
    if (!this.roof) {
      this.hands.setFull(this.hand, true);
      this.sim.setArms(this.hand !== 'left', this.hand !== 'right');
    }
    this.write();
  }

  /** Hands empty (and useful) again. */
  free(): void {
    if (this.item !== null && !this.roof) {
      this.hands.setFull(this.hand, false);
      this.sim.setArms(true, true);
    }
    this.item = null;
    this.count = 0;
    this.write();
  }

  /** One off the top, on purpose. Returns false when there was nothing. */
  use(): boolean {
    if (this.item === null || this.count <= 0) return false;
    this.count--;
    if (this.count === 0) this.free();
    else this.write();
    return true;
  }

  update(dt: number): void {
    if (this.item === null || dt <= 0) return;
    const s = this.sim.current;
    this.feel(s, dt);
    if (this.wobble > 0) this.sway(s, dt);
    this.write();
  }

  private feel(s: PlayerSnapshot, dt: number): void {
    if (this.fresh) {
      copy(this.lastV, s.velocity);
      this.accel.x = this.accel.y = this.accel.z = 0;
      this.fresh = false;
      return;
    }
    sub(this.t, s.velocity, this.lastV);
    copy(this.lastV, s.velocity);
    const k = 1 - Math.exp(-dt / CARRY.feel);
    const a = Math.hypot(this.t.x, this.t.y, this.t.z) / dt;
    const cap = a > CARRY.most ? CARRY.most / a : 1;
    this.accel.x += ((this.t.x / dt) * cap - this.accel.x) * k;
    this.accel.y += ((this.t.y / dt) * cap - this.accel.y) * k;
    this.accel.z += ((this.t.z / dt) * cap - this.accel.z) * k;
  }

  private sway(s: PlayerSnapshot, dt: number): void {
    cross(this.right, s.heading, s.up);
    // The way the load would settle: against the acceleration, as seen from the car.
    const down = Math.max(CARRY.least, CARRY.gravity * s.gravityScale + dot(this.accel, s.up));
    const wantX = -Math.atan2(dot(this.accel, this.right), down) * this.wobble;
    const wantZ = -Math.atan2(dot(this.accel, s.heading), down) * this.wobble;
    const w = CARRY.sway / Math.sqrt(1 + 0.14 * (this.count - 1));
    // Small steps: the spring is stiff next to a 30 Hz frame.
    const n = Math.max(1, Math.ceil(dt * 120));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vx += (w * w * (wantX - this.leanX) - 2 * CARRY.damping * w * this.vx) * h;
      this.vz += (w * w * (wantZ - this.leanZ) - 2 * CARRY.damping * w * this.vz) * h;
      this.leanX += this.vx * h;
      this.leanZ += this.vz * h;
      const over = Math.hypot(this.leanX, this.leanZ) / CARRY.brink;
      if (over <= 1) continue;
      // The arm gets under it: it stops at the brink, and comes back with a little of what it had.
      this.leanX /= over;
      this.leanZ /= over;
      const out = (this.vx * this.leanX + this.vz * this.leanZ) / (CARRY.brink * CARRY.brink);
      if (out <= 0) continue;
      this.vx -= (1 + CARRY.caught) * out * this.leanX;
      this.vz -= (1 + CARRY.caught) * out * this.leanZ;
    }
    const peril = this.peril;
    if (peril > 0.7) this.acts.feel('worried', 0.4);
    if (peril > CARRY.near) this.teetering = true;
    else if (this.teetering && peril < CARRY.safe) {
      this.teetering = false;
      this.saves++;
    }
  }

  /** The top of the load, where things come off it (planet-local metres). */
  top(out: Vec3): Vec3 {
    const s = this.sim.current;
    cross(this.right, s.heading, s.up);
    const side = this.roof ? 0 : this.hand === 'left' ? -1.3 : 1.3;
    addScaled(out, s.position, this.right, side + Math.sin(this.leanX) * 0.8);
    addScaled(out, out, s.up, (this.roof ? 1.1 : 1.4) + 0.12 * this.count);
    return addScaled(out, out, s.heading, Math.sin(this.leanZ) * 0.8);
  }

  private write(): void {
    const c = this.acts.out.carry;
    c.item = this.item;
    c.hand = this.hand;
    c.roof = this.roof;
    c.count = this.count;
    c.leanX = this.leanX;
    c.leanZ = this.leanZ;
  }
}
