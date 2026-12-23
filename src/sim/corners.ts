/**
 * The next street to one side of the car's way (DESIGN §5.2): where its near corner is, which is what an arm holds on
 * to in a turn.
 *
 * Engine-free and allocation-free: all scratch lives on the instance.
 */
import type { StreetSample, Vec3, WorldQuery } from '../contracts/world';
import { newStreetSample } from '../contracts/world';
import { addScaled, copy, cross, dot, v3 } from './vec';

/** A corner is looked for this far along the travel (m), every so far; from a kerb to the wall behind it (m). */
const CORNER_REACH = 48;
const CORNER_STEP = 4;
const PAVEMENT = 5;

export class SideStreet {
  /** Its near corner, at the car's height, as of the last `find` that found one. */
  readonly corner = v3();

  private readonly street: StreetSample = newStreetSample();
  private readonly probe = v3();
  private readonly out = v3();

  constructor(private readonly world: WorldQuery) {}

  /** Look for the next one to `side` of a car at `p` that goes along `f` (both level, square to each other). */
  find(p: Vec3, f: Vec3, side: Vec3, up: Vec3): boolean {
    const { world, street: s, probe: q, out } = this;
    if (!world.streetAt) return false;
    // The street the car is in: how far its walls are.
    let half = 9;
    if (world.streetAt(p, f, s) && Math.abs(dot(s.direction, f)) > 0.8) half = s.halfWidth + PAVEMENT - s.offset * dot(cross(out, up, s.direction), side);
    for (let d = -CORNER_STEP; d <= CORNER_REACH; d += CORNER_STEP) {
      addScaled(q, p, f, d);
      if (!world.streetAt(q, side, s) || dot(s.direction, side) < 0.64) continue;
      // Where its middle crosses the car's line: `offset` is to the left of its direction.
      const across = dot(cross(out, up, s.direction), f);
      if (Math.abs(across) < 0.3) continue;
      const at = d - s.offset / across;
      const wide = s.halfWidth;
      const near = at - (wide + PAVEMENT) / Math.abs(across);
      if (near < -6 || at > CORNER_REACH + CORNER_STEP) continue;
      // It goes on that way, and is not a tee whose street leaves the other way only.
      copy(out, s.direction);
      addScaled(q, p, f, at);
      addScaled(q, q, out, half + 12);
      if (!world.streetAt(q, out, s) || dot(s.direction, out) < 0.8 || s.distance > s.halfWidth + 3) continue;
      addScaled(this.corner, p, f, near);
      addScaled(this.corner, this.corner, side, half + 0.6);
      return true;
    }
    return false;
  }
}
