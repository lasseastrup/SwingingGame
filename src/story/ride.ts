/**
 * A vehicle of the story's own (`TrafficSystem.hire`): put somewhere, or sent along a street. The
 * traffic draws it; this moves its body.
 *
 * What the traffic loses when the hero drives through it, the story cannot spare: somebody may be on the
 * roof, and there is a line to say. So this one hops over the hero, whichever of the two ran into the other, and goes on
 * with what it was doing.
 */
import type { Point2 } from '../contracts/city';
import type { DynamicBody } from '../contracts/life';
import type { Vec3 } from '../contracts/world';
import { addScaled, copy, cross, dot, lerpV, normalize, projectOnPlane, rotateAround, scale, sub, v3 } from '../sim/vec';
import { pointAlong, chartLength } from '../world/content/route';
import type { Places, Spot } from './places';

/** Up over a car it goes this fast (m/s), and comes down again so (m/s²): clear of its roof in a tenth of a second. */
const HOP = 12;
const FALL = 24;
/** The end that is met goes up first: so far (rad), at the most, for something as long as a car; a bus cannot stand on its nose. */
const TIP = 0.5;

export class Ride {
  /** Metres down its road, how fast it goes (m/s) and how fast it would like to. */
  along = 0;
  speed = 0;
  want = 0;
  /** Its top gear and its brakes (m/s²). */
  pull = 5;
  private road: readonly Point2[] | null = null;
  private roadLength = 0;
  private lift = 0;
  /** Over the hero: how high (m), how fast that changes, and which end is up (1 its tail). */
  private hop = 0;
  private hopV = 0;
  private tip = 0;
  private readonly feet = v3();
  /** How far beside its road it still is (m), after pulling out of somewhere. */
  private readonly aside = v3();
  private readonly p = v3();
  private readonly f = v3();

  constructor(
    readonly body: DynamicBody,
    private readonly places: Places,
  ) {
    const told = body.onTouch;
    body.onTouch = (how, impulse) => {
      told?.(how, impulse);
      if (how !== 'crash' && how !== 'glance') return;
      this.hopV = HOP;
      this.tip = Math.sign(dot(impulse, body.forward)) || 1;
    };
  }

  /** Stand there, facing its way, `lift` metres above it. */
  place(s: Spot, lift = 0): void {
    this.road = null;
    this.speed = this.want = 0;
    this.pose(s.point, s.ahead, lift);
    this.body.velocity.x = this.body.velocity.y = this.body.velocity.z = 0;
    this.body.active = true;
  }

  /** Carried along by somebody else's reckoning: there now, going its way at `speed`. */
  carry(s: Spot, speed: number, turned = 0.2): void {
    this.road = null;
    lerpV(this.f, this.body.forward, s.ahead, turned);
    this.pose(s.point, this.f, 0);
    this.speed = speed;
    scale(this.body.velocity, this.body.forward, speed);
  }

  /** Drive down a road (chart metres) at `speed`, from `from` metres along it. */
  drive(road: readonly Point2[], speed: number, from = 0): void {
    scale(this.aside, this.aside, 0);
    this.road = road;
    this.roadLength = chartLength(road);
    this.along = from;
    this.speed = this.want = speed;
    this.step();
    this.body.active = true;
  }

  /** Pull out on to a road from wherever it stands beside it, and be at `speed` in a while. */
  join(road: readonly Point2[], speed: number): void {
    const { body } = this;
    const [x, z] = this.places.chart(body.position);
    const total = chartLength(road);
    let from = 0;
    let best = Infinity;
    for (let s = 0; s <= Math.min(total, 60); s += 0.5) {
      const at = pointAlong(road, s);
      const d = Math.hypot(at.x - x, at.z - z);
      if (d >= best) continue;
      best = d;
      from = s;
    }
    const was = copy(v3(), body.position);
    const now = this.speed;
    this.drive(road, now, from);
    this.want = speed;
    sub(this.aside, was, body.position);
    this.step();
  }

  get arrived(): boolean {
    return this.road === null || this.along >= this.roadLength - 0.1;
  }

  tick(gdt: number): void {
    if (gdt <= 0) return;
    const { body } = this;
    const up = this.hop > 0 || this.hopV > 0;
    if (up) {
      this.hop += this.hopV * gdt;
      this.hopV -= FALL * gdt;
      if (this.hop <= 0) {
        // On its springs it comes up once more, a little.
        this.hop = 0;
        this.hopV = this.hopV < -HOP / 2 ? -0.3 * this.hopV : 0;
      }
    }
    if (!this.road) {
      if (!up) return;
      // Whoever only stands there has to be put back on its wheels by somebody.
      this.pose(this.feet, copy(this.f, body.forward), this.lift);
      scale(body.velocity, body.up, this.hopV);
      return;
    }
    const most = this.pull * gdt;
    this.speed += Math.max(-most * 1.6, Math.min(most, this.want - this.speed));
    this.along = Math.min(this.roadLength, this.along + this.speed * gdt);
    // Within a car's length or two it is where it should be.
    scale(this.aside, this.aside, Math.exp((-this.speed * gdt) / 5));
    if (this.along >= this.roadLength) this.speed = this.want = 0;
    this.step();
    scale(body.velocity, body.forward, this.speed);
  }

  private step(): void {
    const at = pointAlong(this.road!, this.along);
    const s = this.places.spot(at.x, at.z, at.dx, at.dz);
    // Round corners it turns like a car, not like a compass needle.
    const turned = this.speed > 0 && this.body.active ? 0.14 : 1;
    lerpV(this.f, this.body.forward, s.ahead, turned);
    this.pose(addScaled(this.p, s.point, this.aside, 1), this.f, 0);
  }

  private pose(feet: Vec3, ahead: Vec3, lift: number): void {
    const b = this.body;
    this.lift = lift;
    copy(this.feet, feet);
    normalize(b.up, feet);
    projectOnPlane(b.forward, ahead, b.up);
    normalize(b.forward, b.forward);
    cross(b.right, b.forward, b.up);
    addScaled(b.position, feet, b.up, b.half.y + lift + this.hop);
    if (this.hop <= 0) return;
    // Up with the end that was met, level at the top, and the other way coming down; on its wheels it is level again.
    const lean = -this.tip * TIP * Math.min(1, 2.2 / b.half.z) * Math.min(1, this.hop / 1.2) * (this.hopV / HOP);
    rotateAround(b.forward, b.forward, b.right, lean);
    cross(b.up, b.right, b.forward);
  }

  /** On its roof, a little back from the middle. */
  roof(out: Vec3): Vec3 {
    return addScaled(out, this.body.position, this.body.up, this.body.half.y);
  }

  /** Its nose. */
  nose(out: Vec3): Vec3 {
    addScaled(out, this.body.position, this.body.forward, this.body.half.z);
    return addScaled(out, out, this.body.up, -this.body.half.y * 0.4);
  }

  /** Which way it goes, copied. */
  heading(out: Vec3): Vec3 {
    return copy(out, this.body.forward);
  }

  /** From here to a point (m). */
  distance(p: Vec3): number {
    sub(this.p, p, this.body.position);
    return Math.hypot(this.p.x, this.p.y, this.p.z);
  }
}
