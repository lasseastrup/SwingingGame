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
 *   there: not round and round. Off the glass and pulled back again, it is another. That holds in the air as well,
 *   and from the one to the other (`meant`). Only what is marked counts for more: that is what a thumb means that is
 *   at it, wherever the car has got to in the meantime (`setMarks`).
 *
 * Engine-free, and no part of the simulation: that is told a direction, by whoever drives (`Simulation.setStick`).
 */
import type { PlayerSnapshot, StickState } from '../contracts/game';
import type { StreetSample, Vec3, WorldQuery } from '../contracts/world';
import { newStreetSample } from '../contracts/world';
import { DEG, addScaled, clamp, copy, dot, normalize, projectOnPlane, rotateAround, set, signedAngle, smoothstep, sub, v3 } from './vec';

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
  /**
   * Pulled back further than this (deg) it is an about turn, until it is back within that. A thumb needs so long to
   * get there (s). At rest it wanders a little, slowly (s); in the air, one that moves by more than this (deg) is after
   * something that has moved on as well. On the road the car is round when its nose is this near to the way (deg).
   */
  about: 135,
  aboutOver: 110,
  aboutIn: 0.15,
  aboutRests: 1,
  aboutMoves: 16,
  aboutRound: 20,
  /** A thumb within this of a marked place (deg) means that; a mere offer has to be this near (m), or half the city is one. */
  atMark: 35,
  offerNear: 70,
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
  /**
   * Where the thumb points, as of the last `steer`, on the road or not: a unit vector along the ground. Pulled back it
   * goes on meaning what it meant when it got there. The camera comes round after the car, and by what it shows, back
   * would be the other way again before the car is well under way: it would go round and round and get nowhere.
   */
  readonly meant = v3();
  /** For how long the thumb has been pulled back (s), and where it rests there (rad, + to the left). */
  private back = 0;
  private at = 0;
  /** The next ring of a course, if there is one: marked as well. */
  ring: Vec3 | null = null;
  private marks: readonly Vec3[] = [];
  private markCount = 0;
  private marksReach = 0;
  /** On the road with the thumb pulled back: the car goes `way`. */
  private about = false;
  /** Round a corner: the side (−1 right, 1 left; 0: none), and how long ago it was round it (s; −1: it is not yet). */
  private corner = 0;
  private round = -1;
  /** The way of an about turn, or of a corner. */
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
    this.back = 0;
    this.leave();
  }

  /** The places that show a marker, the first `count` of them; `offers`: nobody has to go there now. Once a frame; they are only looked at. */
  setMarks(at: readonly Vec3[], count: number, offers: boolean): void {
    this.marks = at;
    this.markCount = count;
    this.marksReach = offers ? ROAD.offerNear : Infinity;
  }

  /** Off the road: what it was about there is over. */
  private leave(): void {
    this.about = this.fresh = false;
    this.corner = 0;
  }

  /**
   * One frame: the stick, with the camera looking along `forward`, a unit vector along the ground at the car. Writes
   * the direction the car is to go into `out`, if it is on the road; returns whether it is.
   */
  steer(stick: Readonly<StickState>, forward: Vec3, s: PlayerSnapshot, dt: number, out: Vec3): boolean {
    const up = s.up;
    // (Angles are + to the left, as the simulation has them.)
    const thumb = -Math.atan2(stick.x, stick.y);
    const far = Math.abs(thumb) / DEG;
    const meant = this.meant;
    if (!this.about && Math.cos(thumb - this.at) < Math.cos(ROAD.aboutMoves * DEG)) this.back = 0;
    if (this.back > ROAD.aboutIn && this.leavesMark(rotateAround(this.points, forward, up, thumb), s.position, up)) {
      this.back = 0;
      this.about = false;
    }
    this.back = far > ROAD.about || (this.back > 0 && far > ROAD.aboutOver) ? this.back + dt : 0;
    const off = Math.atan2(Math.sin(thumb - this.at), Math.cos(thumb - this.at));
    this.at += off * (this.back <= ROAD.aboutIn || this.about ? 1 : 1 - Math.exp(-dt / ROAD.aboutRests));
    if (this.back > ROAD.aboutIn) normalize(meant, projectOnPlane(meant, meant, up), forward);
    else rotateAround(meant, forward, up, thumb);

    const on = s.supported && !s.left.active && !s.right.active && s.mode !== 'stumbling';
    this.air = on ? 0 : this.air + dt;
    this.low = s.altitude < ROAD.low && s.over !== 'water';
    this.pace = 1;
    if (this.air > ROAD.hop || s.mode === 'wallrun' || s.left.active || s.right.active) {
      this.leave();
      return false;
    }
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

    if (this.back > 0) {
      const way = this.way;
      if (!this.about) {
        this.about = true;
        // Here it is straight back, however askew the thumb is; but whoever comes down with it there goes on as they came.
        if (this.back > ROAD.aboutIn) copy(way, meant);
        else set(way, -forward.x, -forward.y, -forward.z);
      }
      this.corner = 0;
      // Once the car is round, that and the bends of its street are what the thumb means: whoever takes off goes on along it.
      if (Math.abs(this.follow(s)) < ROAD.aboutRound * DEG && this.back > ROAD.aboutIn) copy(meant, way);
      copy(out, way);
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

  /**
   * Is the thumb at a marked place, and what it meant so far leads away from that? The car has come by it on its way
   * back then, or has come round to it, and by the picture it is behind the car as much as before.
   */
  private leavesMark(points: Vec3, p: Vec3, up: Vec3): boolean {
    if (this.ring && this.leaves(this.ring, Infinity, points, p, up)) return true;
    for (let i = 0; i < this.markCount; i++) if (this.leaves(this.marks[i], this.marksReach, points, p, up)) return true;
    return false;
  }

  private leaves(mark: Vec3, reach: number, points: Vec3, p: Vec3, up: Vec3): boolean {
    const to = projectOnPlane(this.ahead, sub(this.ahead, mark, p), up);
    return normalize(to, to) < reach && dot(to, points) > Math.cos(ROAD.atMark * DEG) && dot(to, this.meant) < 0.5;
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
