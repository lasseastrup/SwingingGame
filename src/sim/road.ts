/**
 * What the thumb means on the road (DESIGN §3.10). Everywhere else the stick points: where it points on the screen
 * is where the car wants to go. On wheels that alone is hard to live with, for the camera comes round after the car:
 * straight on is somewhere else at every moment of a corner, the car swings back when the thumb goes back to the
 * middle, and a thumb that lies a few degrees askew drives it into the houses. So on the road
 *
 * - the thumb about straight up is straight on: the nose stays where it is, and comes round gently to the street it
 *   is in, so the car follows its bends, and off the footway;
 * - the thumb to a side is a turn to that side, to where it points on the screen, and never back the other way
 *   because the camera has not caught up;
 * - the thumb pulled back is one about turn, back the way the car came, and then on that way for as long as it stays
 *   there: not round and round. Off the glass and pulled back again, it is another.
 *
 * Engine-free, and no part of the simulation: that is told a direction, by whoever drives (`Simulation.setStick`).
 */
import type { PlayerSnapshot, StickState } from '../contracts/game';
import type { StreetSample, Vec3, WorldQuery } from '../contracts/world';
import { newStreetSample } from '../contracts/world';
import { DEG, addScaled, clamp, copy, normalize, projectOnPlane, rotateAround, set, signedAngle, smoothstep, v3 } from './vec';

export const ROAD = {
  /** The thumb straight up is straight on; from here to `turnFrom` (deg) it becomes a turn to where it points. */
  straight: 0,
  turnFrom: 14,
  /** Straight on in a street the nose is this near to (deg) comes round to it, this share of the way (of the steering). */
  align: 32,
  alignShare: 0.3,
  /** On the footway straight on leans to the road: this much (deg) from this far beyond the kerb (m). */
  lean: 5,
  leanOver: 3,
  /**
   * A corner: the thumb this far off the nose (deg), and a street within `cornerNear` (deg) of where it points that is
   * not the one the car is in, its kerb no further than `cornerReach` (m), and that goes on that way for `cornerOn` (m).
   * The car takes that street, and holds it for `cornerHold` (s) after it has come round, which is how long a thumb
   * needs to notice.
   */
  corner: 38,
  cornerNear: 38,
  cornerReach: 9,
  cornerOn: 24,
  cornerHold: 0.7,
  /** Keys know only half over between straight on and all the way: they mean a street about so far round (deg) with it. */
  keysLook: 75,
  /** A thumb to the side drives slower: from this far over (deg) to that, down to this share of its push. */
  easeFrom: 35,
  easeTo: 90,
  ease: 0.7,
  /** Pulled back further than this (deg) it is an about turn, until it is back within that. */
  about: 135,
  aboutOver: 110,
  /** Off the ground for less than this (s) it is still on the road. */
  hop: 0.2,
  /** Further than this above the ground (m) it is on a roof, and the street beside the house is none of its business. */
  low: 3,
  /** The view the thumb goes by is the one of so long ago (s): eyes and thumbs take that long. */
  late: 0.45,
};

export class RoadSteer {
  /** How much of its push the thumb means, as of the last `steer`. */
  pace = 1;
  /** Pulled back: the way the car goes for as long as it stays so. */
  private about = false;
  /** Round a corner: the side (−1 right, 1 left; 0: none), and how long ago it was round it (s; −1: it is not yet). */
  private corner = 0;
  private round = -1;
  /** The way of either. */
  private readonly way = v3();
  private air = 0;
  /** Down in the streets, and not on a roof or out on the water. */
  private low = false;
  private readonly street: StreetSample = newStreetSample();
  private readonly nose = v3();
  private readonly along = v3();
  private readonly points = v3();
  private readonly ahead = v3();
  /** Where the camera looked a moment ago. */
  private readonly seen = v3();
  private fresh = false;

  constructor(private readonly world: WorldQuery) {}

  /** The thumb is off the glass: when it comes down again it means something of its own, whatever it was at before. */
  rest(): void {
    this.about = this.fresh = false;
    this.corner = 0;
  }

  /**
   * One frame: the stick, with the camera looking along `forward`, a unit vector along the ground at the car. Writes
   * the direction the car is to go into `out`, if it is on the road; returns whether it is.
   */
  steer(stick: Readonly<StickState>, forward: Vec3, s: PlayerSnapshot, dt: number, out: Vec3): boolean {
    const on = s.supported && !s.left.active && !s.right.active && s.mode !== 'stumbling';
    this.air = on ? 0 : this.air + dt;
    this.low = s.altitude < ROAD.low && s.over !== 'water';
    this.pace = 1;
    if (this.air > ROAD.hop || s.mode === 'wallrun' || s.left.active || s.right.active) {
      this.rest();
      return false;
    }
    const up = s.up;
    const seen = this.seen;
    if (!this.fresh || ROAD.late <= 0) copy(seen, forward);
    else {
      projectOnPlane(seen, seen, up);
      normalize(seen, seen, forward);
      rotateAround(seen, seen, up, signedAngle(seen, forward, up) * (1 - Math.exp(-dt / ROAD.late)));
    }
    this.fresh = true;
    const nose = this.nose;
    projectOnPlane(nose, s.heading, up);
    normalize(nose, nose, forward);
    // (Angles are + to the left from here on, as the simulation has them.)
    const thumb = -Math.atan2(stick.x, stick.y);
    const far = Math.abs(thumb) / DEG;

    if (far > ROAD.about || (this.about && far > ROAD.aboutOver)) {
      if (!this.about) {
        this.about = true;
        set(this.way, -forward.x, -forward.y, -forward.z);
      }
      this.corner = 0;
      this.follow(s);
      copy(out, this.way);
      return true;
    }
    this.about = false;
    this.pace = 1 - (1 - ROAD.ease) * smoothstep(ROAD.easeFrom, ROAD.easeTo, far);

    // Where it points, off the nose; and never the other way. (Behind the car is on either side.)
    let points = signedAngle(nose, seen, up) + thumb;
    points = Math.atan2(Math.sin(points), Math.cos(points));
    if (points * thumb < 0) points = Math.abs(points) > ROAD.about * DEG ? -points : 0;

    if (this.corner === 0 && Math.abs(points) > ROAD.corner * DEG) {
      const look = ROAD.keysLook * DEG;
      this.findCorner(stick.keys && Math.abs(points) < look ? Math.sign(points) * look : points, s);
    }
    if (this.corner !== 0) {
      const left = this.follow(s);
      if (Math.abs(left) < 8 * DEG && this.round < 0) this.round = 0;
      else if (this.round >= 0) this.round += dt;
      // The thumb to the other side, or back in the middle with most of the corner still to come, and it is off.
      const other = thumb * this.corner < 0 && far > ROAD.turnFrom;
      const early = far < ROAD.turnFrom && Math.abs(left) > 50 * DEG;
      if (other || early || this.round > ROAD.cornerHold) this.corner = 0;
      else {
        copy(out, this.way);
        return true;
      }
    }

    const straight = this.toStreet(nose, s, ROAD.alignShare);
    const turns = smoothstep(ROAD.straight, ROAD.turnFrom, far);
    rotateAround(out, nose, up, straight + (points - straight) * turns);
    return true;
  }

  /** Is there a street where the thumb points, `points` (rad) off the nose, that is not this one? Then it is that one. */
  private findCorner(points: number, s: PlayerSnapshot): void {
    const to = rotateAround(this.points, this.nose, s.up, points);
    if (!this.leads(s.position, to, s.up)) return;
    const way = copy(this.along, this.street.direction);
    if (Math.abs(signedAngle(this.nose, way, s.up)) < ROAD.align * DEG) return;
    // Where two streets meet in a T, the one that only comes from the other side is none.
    if (!this.leads(addScaled(this.ahead, s.position, way, ROAD.cornerOn), way, s.up)) return;
    this.corner = Math.sign(points);
    this.round = -1;
    copy(this.way, way);
  }

  /** Whether a street at `p` leads about that way; it is in `street` then. */
  private leads(p: Vec3, to: Vec3, up: Vec3): boolean {
    return this.streetBy(p, to) && Math.abs(signedAngle(to, this.street.direction, up)) < ROAD.cornerNear * DEG;
  }

  /** The street the car is in, or beside, that runs nearest `way` at `p`: whether there is one. It is in `street` then. */
  private streetBy(p: Vec3, way: Vec3): boolean {
    const street = this.street;
    return this.low && !!this.world.streetAt?.(p, way, street) && street.distance <= street.halfWidth + ROAD.cornerReach;
  }

  /** The way of an about turn or a corner goes with the street it is in. Returns how far off the nose it is (rad). */
  private follow(s: PlayerSnapshot): number {
    projectOnPlane(this.way, this.way, s.up);
    normalize(this.way, this.way, this.nose);
    rotateAround(this.way, this.way, s.up, this.toStreet(this.way, s, 1));
    return signedAngle(this.nose, this.way, s.up);
  }

  /** How far `way` is to come round to be along the street it is in (rad), and off its footway. */
  private toStreet(way: Vec3, s: PlayerSnapshot, share: number): number {
    if (!this.streetBy(s.position, way)) return 0;
    const street = this.street;
    projectOnPlane(this.along, street.direction, s.up);
    if (normalize(this.along, this.along) < 0.5) return 0;
    const off = signedAngle(way, this.along, s.up);
    if (Math.abs(off) > ROAD.align * DEG) return 0;
    const over = clamp((Math.abs(street.offset) - street.halfWidth) / ROAD.leanOver, 0, 1);
    return share * (off - Math.sign(street.offset) * over * ROAD.lean * DEG);
  }
}
