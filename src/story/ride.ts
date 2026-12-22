/**
 * A vehicle of the story's own (`TrafficSystem.hire`): put somewhere, or sent along a street. The
 * traffic draws it; this moves its body.
 */
import type { Point2 } from '../contracts/city';
import type { DynamicBody } from '../contracts/life';
import type { Vec3 } from '../contracts/world';
import { addScaled, copy, cross, lerpV, normalize, projectOnPlane, scale, sub, v3 } from '../sim/vec';
import { pointAlong, chartLength } from '../world/content/route';
import type { Places, Spot } from './places';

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
  private readonly p = v3();
  private readonly f = v3();

  constructor(
    readonly body: DynamicBody,
    private readonly places: Places,
  ) {}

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
    this.road = road;
    this.roadLength = chartLength(road);
    this.along = from;
    this.speed = this.want = speed;
    this.step();
    this.body.active = true;
  }

  get arrived(): boolean {
    return this.road === null || this.along >= this.roadLength - 0.1;
  }

  tick(gdt: number): void {
    if (!this.road || gdt <= 0) return;
    const most = this.pull * gdt;
    this.speed += Math.max(-most * 1.6, Math.min(most, this.want - this.speed));
    this.along = Math.min(this.roadLength, this.along + this.speed * gdt);
    if (this.along >= this.roadLength) this.speed = this.want = 0;
    this.step();
    scale(this.body.velocity, this.body.forward, this.speed);
  }

  private step(): void {
    const at = pointAlong(this.road!, this.along);
    const s = this.places.spot(at.x, at.z, at.dx, at.dz);
    // Round corners it turns like a car, not like a compass needle.
    const turned = this.speed > 0 && this.body.active ? 0.14 : 1;
    lerpV(this.f, this.body.forward, s.ahead, turned);
    this.pose(s.point, this.f, 0);
  }

  private pose(feet: Vec3, ahead: Vec3, lift: number): void {
    const b = this.body;
    this.lift = lift;
    normalize(b.up, feet);
    projectOnPlane(b.forward, ahead, b.up);
    normalize(b.forward, b.forward);
    cross(b.right, b.forward, b.up);
    addScaled(b.position, feet, b.up, b.half.y + this.lift);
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
