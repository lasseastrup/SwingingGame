/**
 * Places kept clear for a scene: round a line (from the camera to what it looks at, say), for as long as
 * somebody holds on to them, and after that until nobody is looking.
 */
import type { Vec3 } from '../../contracts/world';

/** Let go of and never looked away from: things may come back after all (s of asking, about). */
const PATIENCE = 400;

export class Clear {
  /** Nobody holds on to it any more. */
  open = false;
  asked = 0;
  private readonly a: Vec3;
  private readonly d: Vec3;
  private readonly l2: number;

  constructor(a: Readonly<Vec3>, b: Readonly<Vec3>, private readonly r: number) {
    this.a = { x: a.x, y: a.y, z: a.z };
    this.d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    this.l2 = this.d.x ** 2 + this.d.y ** 2 + this.d.z ** 2;
  }

  holds(p: Readonly<Vec3>): boolean {
    const { a, d, l2 } = this;
    const x = p.x - a.x, y = p.y - a.y, z = p.z - a.z;
    const t = l2 > 0 ? Math.min(1, Math.max(0, (x * d.x + y * d.y + z * d.z) / l2)) : 0;
    return (x - d.x * t) ** 2 + (y - d.y * t) ** 2 + (z - d.z * t) ** 2 < this.r * this.r;
  }
}

export class KeptClear {
  private readonly zones = new Set<Clear>();

  get any(): boolean {
    return this.zones.size > 0;
  }

  add(a: Readonly<Vec3>, b: Readonly<Vec3>, r: number): Clear {
    const z = new Clear(a, b, r);
    this.zones.add(z);
    return z;
  }

  open(z: Clear): void {
    z.open = true;
  }

  /** Whether `p` is to stay empty; once a place is open, only for as long as it is `seen`. */
  holds(p: Readonly<Vec3>, seen: () => boolean): boolean {
    for (const z of this.zones) {
      if (!z.holds(p)) continue;
      if (!z.open || (z.asked++ < PATIENCE && seen())) return true;
      this.zones.delete(z);
    }
    return false;
  }
}
