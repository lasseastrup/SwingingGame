import {
  pathLength,
  samplePath,
  type LaneNetwork,
  type LaneNetworkLane,
  type LaneNetworkLink,
  type LanePath,
  type LanePoint,
} from '../lanenet/LaneNetwork';
import type { Traffic, Vehicle } from './Traffic';

/**
 * Where the vehicles actually are, and which way they are pointing.
 *
 * ## Why this is not in the simulation
 *
 * The simulation says which lane a driver is on, how far along it, how fast, and
 * how far across — and it says nothing about where that is in the world. Turning
 * those four numbers into a position and a heading needs the shape of the road,
 * and the shape of the road is the one thing the simulation must not know: it is
 * what every snapshot would have to carry, what a port would have to reimplement,
 * and what makes "lane, range along it" the whole vocabulary between a road system
 * and the things driving on it.
 *
 * It used to be in there, writing `x/y/z/yaw/pitch` onto each vehicle every step
 * while the renderer read them back. Nothing was *wrong* with the arithmetic — the
 * checksum deliberately excluded it, because nothing reads it back and an error in
 * it decays rather than accumulating — but it was three quarters of the geometry
 * the simulation touched, and moving it here is what leaves the simulation with
 * none.
 *
 * ## What it owns
 *
 * The state that only a body has: the heading it is *actually* pointing, which is
 * rate-limited toward the heading the road asks for, and the sampling hint that
 * makes walking the polyline cheap. Both are per body and neither is a decision,
 * so neither belongs in a checksum or a snapshot — which is precisely the test for
 * whether something belongs on this side of the seam.
 *
 * Everything else it reads: `pathId`, `distance`, `offset`, `speed` and the lane
 * change in progress, straight off the vehicle. One direction only.
 */

/** Where one vehicle's body is, and how it is oriented. */
export interface Body {
  x: number;
  y: number;
  z: number;
  /** Rotation about Y, radians, for a mesh whose forward is +Z. */
  yaw: number;
  /**
   * The same, with the wheels straight: `yaw` less whatever the manoeuvre in
   * progress is holding them at.
   *
   * Kept because it is the part that has to be *steered* into line with the road,
   * and the part the road puts kinks in. The steer angle on top of it is a shape
   * the lane change already draws smoothly, and rate-limiting the sum would fight
   * it — a change at a crawl asks the body round faster than a tight circle
   * allows, correctly, because it is a brisk manoeuvre and not a corner.
   */
  along: number;
  /** Nose-up angle, radians. */
  pitch: number;
}

/**
 * Tightest circle a car here will drive, m.
 *
 * Not a real lock-to-lock turning circle, which is nearer 5 m: this is the
 * tightest arc the *bodywork* is ever swung round, and it only has to be small
 * enough not to smooth out a turn the road genuinely asks for. The sharpest of
 * those is a junction corner at a crawl, which comes out well inside this.
 */
const TURN_RADIUS = 4.5;
/**
 * And how hard it will corner at speed, m/s².
 *
 * The second half of the envelope, and the half that matters once a car is
 * moving: a tight circle is available at a crawl and not at forty. Without it
 * the turn allowed per *metre* is fixed, so the faster a car goes the more
 * degrees a single frame may contain, and the flick this is here to prevent
 * comes back on exactly the vehicles travelling fast enough to make it obvious.
 *
 * Ten, which is chosen to sit in a gap rather than to be a comfort limit.
 * Measured with no limit at all, what the demo's roads ask of a car is under
 * five at the ninety-ninth percentile and the kinks at the joins start around
 * twenty-four; there is nothing in between. Anything in that gap clips every
 * kink and no real corner. Set inside the lower band instead — seven, as it
 * first was — and it starts shaving the turns the roads genuinely want, which
 * shows up as a body lagging its own path through a bend.
 */
const LATERAL_GRIP = 10;

interface Held extends Body {
  /** Last segment index used to sample the path, so the walk is cheap. */
  hint: number;
  /** Which path that hint belongs to. */
  pathId: string;
  /**
   * The road this body was on before, while any of it is still back there.
   *
   * A vehicle is placed by its nose, so for half a car after it crosses onto a
   * new path its middle is still on the old one. Held so it can be *sampled*
   * there rather than guessed at. Null once the whole car is across, and null
   * for a change of path that is not a join — see `follows`.
   */
  before: LanePath | null;
}

export class Bodies {
  private readonly laneById = new Map<string, LaneNetworkLane>();
  private readonly linkById = new Map<string, LaneNetworkLink>();
  private readonly held = new Map<string, Held>();

  setNetwork(network: LaneNetwork): void {
    this.laneById.clear();
    this.linkById.clear();
    for (const lane of network.lanes) this.laneById.set(lane.id, lane);
    for (const link of network.links) this.linkById.set(link.id, link);
    // Anything whose path has gone is re-seated from scratch next sync rather
    // than steered from a heading that belonged to a road that no longer exists.
    for (const [id, body] of this.held) {
      if (!this.pathFor(body.pathId)) this.held.delete(id);
      // And a survivor must not keep a road from the network just replaced: it
      // would be sampled for real geometry that is no longer anywhere.
      else body.before = null;
    }
  }

  /**
   * Bring every body up to where its vehicle now is.
   *
   * `seconds` is what turns the facing into something a car could have done.
   * Without it the yaw is whatever the path asks for, which is right when a
   * vehicle first appears and wrong every time afterwards: a lane and the link
   * after it are tangent as curves but sampled as polylines, and the two chords
   * meeting at the join differ by a couple of degrees — up to nine on the demo.
   * Snapping through that in one frame is a flick nothing physical does.
   */
  sync(traffic: Traffic, seconds?: number): void {
    const live = new Set<string>();
    for (const vehicle of traffic.vehicles) {
      live.add(vehicle.id);
      this.place(vehicle, seconds);
    }
    if (this.held.size > live.size) {
      for (const id of [...this.held.keys()]) if (!live.has(id)) this.held.delete(id);
    }
  }

  /** Where a vehicle's body is, or undefined if it has not been placed yet. */
  of(vehicle: Vehicle): Body | undefined {
    return this.held.get(vehicle.id);
  }

  clear(): void {
    this.held.clear();
  }

  // -------------------------------------------------------------------------

  private pathFor(id: string): LanePath | undefined {
    return this.laneById.get(id) ?? this.linkById.get(id);
  }

  /**
   * The road a car has just left, when the one it is on carries straight on
   * from it — and null when it does not.
   *
   * A path changes for two reasons and they want opposite treatment. Driving
   * off the end of a lane onto a link, the middle of the car is still on the
   * lane and *behind* the link's start, so that is where to sample it. Changing
   * lane, the road left behind is *alongside*: sampling backwards on it puts
   * the middle of the car most of a lane away and at the wrong distance.
   *
   * Told apart by the topology rather than by measuring the gap between the two
   * ends. A link names the lane it leaves and the lane it reaches, so this is
   * an exact question with an exact answer — where a distance threshold would
   * be a guess that fails on any network whose joins are wider than whatever
   * number was picked, and fails silently, by falling back to the straight line
   * this exists to avoid.
   */
  private follows(wasId: string, nowId: string): LanePath | null {
    const was = this.laneById.get(wasId);
    const onto = this.linkById.get(nowId);
    // A lane onto the link leaving it, and that link onto the lane it reaches.
    if (onto) return onto.from === wasId ? was ?? null : null;
    const left = this.linkById.get(wasId);
    if (left) return left.to === nowId ? left : null;

    // Lane straight onto lane, which is a join only if a link between them was
    // stepped clean over. A roundabout's ring is stitched from segments joined
    // by links two centimetres long, and a car crosses one of those well inside
    // a single tick — so the body never sees the link as its path, and without
    // this the ring reads as a lane change and the trailing half of every car
    // going round gets the straight line. That was 407 of the 409 frames left
    // after the joins above were fixed. The skipped link's own length is
    // ignored, which costs a centimetre or two of a car's length.
    if (!was) return null;
    for (const id of was.exits) {
      if (this.linkById.get(id)?.to === nowId) return was;
    }
    return null;
  }

  /**
   * Where the middle of a car is, when the middle of the car is behind the
   * start of the path its nose is on.
   *
   * This used to run a straight line back along the *new* path's heading, which
   * is the wrong road whenever the two meet at an angle — and a junction turn
   * is nothing but two roads meeting at an angle. Half a car length of wrong
   * road put the body up to 0.88 m sideways of where it had been the frame
   * before, and a body that slides across its own axis is read as a car
   * travelling sideways however it is facing. Measured on the demo scene, every
   * single frame where the body pointed more than 15 degrees away from its own
   * travel was this and nothing else: 987 of them.
   */
  private behind(path: LanePath, distance: number, body: Held): LanePoint {
    if (body.before) {
      const was = pathLength(body.before);
      if (was + distance >= 0) return samplePath(body.before, was + distance, 0).position;
    }
    // No road back there to sample — a car spawned part-way on, or a path
    // change that was not a join. The straight line is still the best guess.
    const start = samplePath(path, 0, body.hint);
    return {
      x: start.position.x + start.heading.x * distance,
      y: start.position.y + start.heading.y * distance,
      z: start.position.z + start.heading.z * distance,
    };
  }

  private place(vehicle: Vehicle, seconds?: number): void {
    const path = this.pathFor(vehicle.pathId);
    if (!path) return;

    let body = this.held.get(vehicle.id);
    // New, or on a different path than the hint was taken on: no hint to reuse,
    // and — for a new body — no previous heading to steer from either.
    const fresh = !body;
    if (!body) {
      body = {
        x: 0, y: 0, z: 0, yaw: 0, pitch: 0, along: 0,
        hint: 0, pathId: vehicle.pathId, before: null,
      };
      this.held.set(vehicle.id, body);
    }
    if (body.pathId !== vehicle.pathId) {
      body.before = this.follows(body.pathId, vehicle.pathId);
      body.hint = 0;
      body.pathId = vehicle.pathId;
    }

    // The body is drawn from its centre and the vehicle is placed by its nose.
    const at = vehicle.distance - vehicle.length * 0.5;
    const sample = samplePath(path, Math.max(at, 0), body.hint);
    body.hint = sample.index;
    // Once the whole car is on this path there is nothing behind to remember.
    if (at >= 0) body.before = null;

    const here = at >= 0 ? sample.position : this.behind(path, at, body);
    // `right2` of the heading in the ground plane, so a lane change slides the
    // body across rather than teleporting it.
    body.x = here.x - sample.heading.z * vehicle.offset;
    body.y = here.y;
    body.z = here.z + sample.heading.x * vehicle.offset;

    const along = Math.atan2(sample.heading.x, sample.heading.z);
    body.along =
      fresh || seconds === undefined
        ? along
        : turnToward(body.along, along, turnRate(vehicle.speed) * seconds);
    body.yaw = body.along + steerOf(vehicle);
    body.pitch = -Math.asin(Math.max(-1, Math.min(1, sample.heading.y)));
  }
}

/**
 * How far the body is turned out of line with the road, radians.
 *
 * A car has no way to move sideways, so if it is going across it is because it
 * is pointing across. The angle is the slope of the path being taken — a lane's
 * width over the manoeuvre's `run` of road, eased — a property of the shape and
 * not of the speed, so the same manoeuvre looks the same however fast it is
 * driven. Reading the body's angle off the lane instead is what made a change
 * look like a car sliding across on ice.
 *
 * Positive yaw turns left here, and `offset` is positive to the right, so the
 * slope and the angle have opposite signs.
 */
function steerOf(vehicle: Vehicle): number {
  if (vehicle.across <= 0) return 0;
  const u = vehicle.across;
  // d(offset)/d(distance travelled) of the eased path: the slope of the S.
  return -Math.atan((-vehicle.swing * 6 * u * (1 - u)) / vehicle.run);
}

/**
 * How fast the body may swing round at this speed, radians per second.
 *
 * Two bounds, whichever is tighter. Below about thirty a car is limited by how
 * far the wheels turn — it goes round its tightest circle, and the rate is the
 * speed divided by that radius, which is zero when stopped and needs no case of
 * its own. Above it the wheels are no longer the limit and the tyres are: the
 * radius that holds is `v² / grip`, so the rate falls away as `grip / v`.
 *
 * Neither bites on a road. A curve asks for the arc it actually is, and every
 * arc in a road network is wider than a car's limit at the speed it is signed
 * for. What asks for more is a kink — the couple of degrees between a lane's
 * last chord and the first chord of the link after it — and there the body
 * sweeps round over the next metre or two instead of flicking.
 */
const turnRate = (speed: number): number =>
  Math.min(speed / TURN_RADIUS, LATERAL_GRIP / Math.max(speed, 1e-3));

/** Turn `from` toward `to`, by at most `most` radians. */
function turnToward(from: number, to: number, most: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return from + (Math.abs(delta) <= most ? delta : Math.sign(delta) * most);
}
