/**
 * A small world of one's own to drive on: a ball with a relief, its centre at the origin of its own
 * frame, and nothing on it to swing from. The end of the story takes place on one.
 *
 * `Underfoot` is what the game plays in: the city, or for a while such a ball. Whoever asks the world
 * keeps asking the same object and never notices the change.
 *
 * Engine-free like the simulation: it runs in Node.
 */
import type { AnchorFeature, GroundSample, RayHit, SphereContact, StreetSample, Vec3, WorldQuery } from '../contracts/world';

/** The surface's distance from the centre, as a share of the radius, in a unit direction of the ball's own frame. */
export type Relief = (x: number, y: number, z: number) => number;

export interface RoundFrame {
  /** The ball's own axes in its world: x right, y up, z ahead; orthonormal. */
  right: Vec3;
  up: Vec3;
  ahead: Vec3;
}

/** How far the relief may stick out of the ball (a share of the radius). */
const HIGHEST = 1.12;
/** The step the slope is measured with (rad). */
const STEP = 0.006;

export class RoundWorld implements WorldQuery {
  constructor(
    readonly radius: number,
    private readonly relief: Relief,
    private readonly frame: RoundFrame,
  ) {}

  /** How far the ground is from the centre under a point (m). */
  height(p: Vec3): number {
    const r = Math.hypot(p.x, p.y, p.z);
    if (r < 1e-6) return this.radius;
    const { right, up, ahead } = this.frame;
    const x = p.x / r;
    const y = p.y / r;
    const z = p.z / r;
    return this.radius * this.relief(x * right.x + y * right.y + z * right.z, x * up.x + y * up.y + z * up.z, x * ahead.x + y * ahead.y + z * ahead.z);
  }

  /** The way out of the ground at a point. */
  private normal(p: Vec3, out: Vec3): Vec3 {
    const r = Math.hypot(p.x, p.y, p.z) || 1;
    const ux = p.x / r;
    const uy = p.y / r;
    const uz = p.z / r;
    // Two directions along the ground, whichever.
    let ax = Math.abs(uy) < 0.9 ? -uz : 0;
    let ay = Math.abs(uy) < 0.9 ? 0 : uz;
    let az = Math.abs(uy) < 0.9 ? ux : -uy;
    const al = Math.hypot(ax, ay, az) || 1;
    ax /= al;
    ay /= al;
    az /= al;
    const bx = uy * az - uz * ay;
    const by = uz * ax - ux * az;
    const bz = ux * ay - uy * ax;
    const h = this.height(p);
    const da = (this.along(ux, uy, uz, ax, ay, az) - this.along(ux, uy, uz, -ax, -ay, -az)) / (2 * STEP * h);
    const db = (this.along(ux, uy, uz, bx, by, bz) - this.along(ux, uy, uz, -bx, -by, -bz)) / (2 * STEP * h);
    out.x = ux - ax * da - bx * db;
    out.y = uy - ay * da - by * db;
    out.z = uz - az * da - bz * db;
    const l = Math.hypot(out.x, out.y, out.z);
    out.x /= l;
    out.y /= l;
    out.z /= l;
    return out;
  }

  private readonly q: Vec3 = { x: 0, y: 0, z: 0 };
  private along(ux: number, uy: number, uz: number, ax: number, ay: number, az: number): number {
    this.q.x = ux + ax * STEP;
    this.q.y = uy + ay * STEP;
    this.q.z = uz + az * STEP;
    return this.height(this.q);
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    const p = this.p;
    const top = this.radius * HIGHEST;
    let t = 0;
    // From far off, straight to where the relief may begin.
    const b = origin.x * dir.x + origin.y * dir.y + origin.z * dir.z;
    const c = origin.x * origin.x + origin.y * origin.y + origin.z * origin.z - top * top;
    if (c > 0) {
      const d = b * b - c;
      if (b >= 0 || d < 0) return false;
      t = -b - Math.sqrt(d);
    }
    let last = t;
    for (let i = 0; i < 96 && t <= maxDistance; i++) {
      p.x = origin.x + dir.x * t;
      p.y = origin.y + dir.y * t;
      p.z = origin.z + dir.z * t;
      const r = Math.hypot(p.x, p.y, p.z);
      const gap = r - this.height(p);
      if (gap <= 0.004) {
        if (i === 0 && gap < -0.05) return false; // from inside, no hit
        // Back to where it went in.
        let lo = last;
        let hi = t;
        for (let k = 0; k < 14; k++) {
          const m = (lo + hi) / 2;
          p.x = origin.x + dir.x * m;
          p.y = origin.y + dir.y * m;
          p.z = origin.z + dir.z * m;
          if (Math.hypot(p.x, p.y, p.z) > this.height(p)) lo = m;
          else hi = m;
        }
        out.distance = hi;
        out.point.x = origin.x + dir.x * hi;
        out.point.y = origin.y + dir.y * hi;
        out.point.z = origin.z + dir.z * hi;
        this.normal(out.point, out.normal);
        out.surface = 'terrain';
        out.objectId = -1;
        return true;
      }
      if (r > top && p.x * dir.x + p.y * dir.y + p.z * dir.z > 0) return false;
      last = t;
      // The relief is gentle: the ground is never much nearer than straight down.
      t += Math.max(0.02, gap * 0.7);
    }
    return false;
  }
  private readonly p: Vec3 = { x: 0, y: 0, z: 0 };

  /** Only `groundAt` holds the car up here, as on the city's ground: there is nothing else to bump into. */
  collideSphere(): number {
    return 0;
  }

  groundAt(p: Vec3, out: GroundSample): GroundSample {
    out.radius = this.height(p);
    this.normal(p, out.normal);
    out.water = false;
    out.surface = 'terrain';
    return out;
  }

  anchorFeaturesNear(): number {
    return 0;
  }
}

/** The world under the wheels: the city, unless the story has taken the car somewhere else. */
export class Underfoot implements WorldQuery {
  private now: WorldQuery;
  readonly streetAt?: (p: Vec3, along: Vec3, out: StreetSample) => boolean;

  constructor(readonly home: WorldQuery) {
    this.now = home;
    if (home.streetAt) this.streetAt = (p, along, out) => this.now === home && home.streetAt!(p, along, out);
  }

  /** Go there; null is home. */
  go(place: WorldQuery | null): void {
    this.now = place ?? this.home;
  }
  get away(): boolean {
    return this.now !== this.home;
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    return this.now.raycast(origin, dir, maxDistance, out);
  }
  collideSphere(center: Vec3, radius: number, out: SphereContact[]): number {
    return this.now.collideSphere(center, radius, out);
  }
  groundAt(p: Vec3, out: GroundSample): GroundSample {
    return this.now.groundAt(p, out);
  }
  anchorFeaturesNear(center: Vec3, radius: number, out: AnchorFeature[]): number {
    return this.now.anchorFeaturesNear(center, radius, out);
  }
}
