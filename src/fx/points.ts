/**
 * What the effects need from the posed hero (the car, or the old biped): points on its body this
 * frame, in the view root's frame (planet-local metres). The effects emit dust at the wheels, sparks
 * and smoke behind the rear wheels, flames at the exhaust and puffs at the hands from these, so they
 * follow the pose rather than the bare centre of mass.
 */
import type { Vector3 } from 'three';
import type { Hand } from '../contracts/game';

export interface HeroPoints {
  /** Height of the centre of mass above the contact plane on a surface (m). */
  readonly standHeight: number;
  /** The middle of the body: the trail, the release rings, a crash's dust. */
  bodyPoint(out: Vector3): Vector3;
  /**
   * Where a wheel meets the surface under it: `side` of the body, the `rear` pair or the front one
   * (a biped answers with its feet for both pairs).
   */
  wheelPoint(side: Hand, rear: boolean, out: Vector3): Vector3;
  /** Where the hand of `hand` is (a fizzled press puffs there). */
  gripPoint(hand: Hand, out: Vector3): Vector3;
  /** The exhaust's mouth and the unit direction it blows (a boost's flames); absent for a biped. */
  exhaust?(point: Vector3, dir: Vector3): void;
  /** Whether that hand is out to be seen: not tucked away, not given to somebody. Left out: always. */
  hasHand?(hand: Hand): boolean;
  /** How brightly its headlamps burn, 0 by day … 1. Left out: it has none. */
  lamps?(): number;
}
