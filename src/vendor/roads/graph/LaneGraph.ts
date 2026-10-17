import type { RoadNetwork } from '../model/RoadNetwork';
import { laneOffsets, type Profile } from '../model/Profile';
import {
  add2,
  angleOf,
  dist2,
  lineIntersect,
  right2,
  scale2,
  sub2,
  wrapAngle,
  type Vec2,
} from '../core/xz';
import { cornerCurve } from './corners';
import {
  classifyTurn,
  keepThroughLanes,
  runDestinations,
  turnRuns,
  type TurnKind,
} from './classify';
import { circulatingLanes, crossesAMedian } from './NetworkGraph';
import type { Arm, Junction, NetworkGraph, RoadEdge, RoundaboutSizing } from './NetworkGraph';

/**
 * Lanes, and how they connect through junctions.
 *
 * ## Why this layer exists
 *
 * Up to here a lane was two unrelated things: a *number* on a profile, and a
 * *painted stripe* offset from the centreline. Nothing said "this lane runs
 * from here to there, and at this junction it feeds those lanes". Without that
 * there is no way to express a turn pocket, decide which arrow belongs on which
 * lane, tell which signal movements conflict, or hand a lane path to anything
 * that wants to drive along it.
 *
 * The layering matches the rest of the project: this is derived, never
 * authored. It is rebuilt wholesale from `NetworkGraph` plus the profiles, and
 * almost every lane in it is an offset from a spline rather than geometry of
 * its own. The exception is a roundabout's circulating carriageway, which is
 * not a road and so carries its own centreline; see `addRoundabout`. The turn
 * paths come from `cornerCurve`, which is the curve the kerbs used to be built
 * with — they now turn the junction's own radius, see `kerbCorner` — and a
 * Bezier from gate to gate remains the right shape for a vehicle path, which is
 * eased rather than tangent to anything.
 *
 * ## What it does not do yet
 *
 * A lane's identity is read from the profile at the middle of its edge, so an
 * edge crossing a section boundary that *changes lane count* is described by
 * whichever side wins the midpoint.
 */

export interface Lane {
  id: string;
  edgeId: string;
  splineId: string;
  /** Direction of travel along the spline. */
  dir: 1 | -1;
  /** 0 is the lane nearest the centreline; increasing runs outward. */
  index: number;
  /** Signed offset from the centreline, positive to the right of increasing `u`. */
  lateral: number;
  width: number;
  /** Extent along the spline, matching the meshed part of the edge. */
  fromU: number;
  toU: number;
  /** Node this lane leaves, if it starts at one. */
  fromJunctionId: string | null;
  /** Node this lane runs toward, if it ends at one. */
  toJunctionId: string | null;
  /** True for the extra lane a flared approach gains for its last stretch. */
  pocket: boolean;
  /**
   * Free-flow speed, in metres per second.
   *
   * Read from the profile alongside the lane's identity rather than worked out
   * downstream, because it is the same question — what does the section in force
   * here say about this lane — and asking it twice is two places that can
   * disagree about which section that is. An unset `speedLimit` falls back to
   * the width, which is what the bake did for every lane before profiles could
   * be signed.
   */
  speed: number;
  /**
   * How much of the traffic offered a choice takes this lane's road. See
   * `Profile.weight`.
   */
  weight: number;
  /**
   * Centreline in its own right, for a lane that is not offset from a spline.
   *
   * Only the circulating carriageway of a roundabout has one. Everything else
   * on the network is a road, and a road is a spline with a cross-section; the
   * ring is neither, so it carries its own geometry and leaves `splineId`,
   * `edgeId` and the two `u` empty.
   */
  path?: Vec2[];
  /**
   * Lanes running alongside this one, by id, with the side they are on.
   *
   * Topology only — *whether* a driver can move across, not where along the
   * lane. The metric half of that needs the sampled centrelines, so the bake
   * works it out; here it is enough to know which lanes are neighbours, which
   * is a property of the cross-section and of the ring.
   */
  beside: { id: string; side: 'left' | 'right' }[];
}

export type { TurnKind };

export interface Movement {
  junctionId: string;
  from: Lane;
  to: Lane;
  kind: TurnKind;
  /** Signed turn in radians, negative to the driver's left. */
  angle: number;
  /** The lane's centreline across the junction, gate to gate. */
  path: Vec2[];
  /**
   * True when the driver making it is already inside the junction.
   *
   * Traffic going round a roundabout, and traffic leaving one, stops for
   * nothing: it is what everybody else is giving way to. Every other movement
   * is made from a lane outside the node, waiting to come in.
   */
  priority: boolean;
  /**
   * True when nothing at this node is posted against the driver making it.
   *
   * The major road of a priority junction — see `Arm.priority`. Distinct from
   * `priority` above, and the difference is the one that matters: this driver is
   * *not* inside the node, they are about to cross it, so the movement keeps its
   * node and keeps its conflicts. A car already stopped across the mouth is
   * still a car, and the highway does not drive through it; what the highway
   * does not do is wait for a gap, or stop, or watch a light.
   *
   * Folding this into `priority` was the first attempt and it is wrong: that
   * flag also clears the movement's `nodeId`, which is what takes it out of the
   * conflict sweep. The petrol station and the trunk road then had no crossing
   * recorded between them and drove through each other.
   */
  uncontrolled: boolean;
}

/** Largest turn between two samples of a circulating path, in radians. */
const RING_STEP = (6 * Math.PI) / 180;

/**
 * Circulating speed, m/s. A roundabout is taken at a walk-and-a-half.
 *
 * Here rather than in the bake because it is the one lane speed that is not a
 * property of the road: a ring is not a road and has no profile to be signed,
 * so nothing further downstream could work it out. Every other lane carries a
 * speed the section in force decided, and the bake now simply reads it.
 */
const RING_SPEED = 8;

/**
 * Free-flow speed for a lane of a given section, in m/s.
 *
 * The authored limit where there is one, and otherwise the guess this has always
 * made from the width: wider lanes are the faster roads, with enough of a spread
 * that a lane and a boulevard do not run at the same speed. Clamped only on the
 * derived side — a limit somebody wrote down is not this function's to overrule,
 * beyond refusing a number that would stop traffic altogether.
 */
export function laneSpeed(profile: Profile, width: number): number {
  if (profile.speedLimit > 0) return Math.max(1, profile.speedLimit);
  return Math.min(22, Math.max(8, 2.6 * width + 3));
}

/** A road's relative pull on traffic, never negative. See `Profile.weight`. */
export function laneWeight(profile: Profile): number {
  return Math.max(0, profile.weight);
}

/**
 * How an arm names the stretch of road it leads to.
 *
 * The pass is what a spline id and a direction cannot supply. A road crossing
 * itself meets one junction twice: four arms with the same spline id, two per
 * direction, told apart only by which pass of the crossing they belong to —
 * which is why `Arm.key` has always carried it. Left out here, both outgoing
 * arms of such a node resolved to whichever of the two edges happened to be
 * indexed first, so one pass of the crossing was linked to the other pass's
 * road. Three- and four-way junctions built from a self-crossing spline paved
 * correctly and had no usable ways across them.
 */
function armEdgeKey(splineId: string, junctionId: string, dir: number, pass: number): string {
  return `${splineId}|${junctionId}|${dir}|${pass}`;
}

export class LaneGraph {
  lanes: Lane[] = [];
  movements: Movement[] = [];

  private readonly byEdge = new Map<string, Lane[]>();
  private readonly outgoing = new Map<string, Movement[]>();
  /** The edge an arm leads to, keyed by spline, node and direction. */
  private readonly armEdges = new Map<string, RoadEdge>();

  build(graph: NetworkGraph, network: RoadNetwork): void {
    this.lanes = [];
    this.movements = [];
    this.byEdge.clear();
    this.outgoing.clear();
    this.armEdges.clear();

    for (const edge of graph.edges) {
      this.addEdge(edge, network);
      // Indexed rather than searched: resolving an arm's edge runs once per
      // approach *per destination*, so a linear scan is quadratic in the arms
      // and linear in the whole network on top of that.
      if (edge.startJunctionId) this.indexArmEdge(edge, edge.startJunctionId, 1);
      if (edge.endJunctionId) this.indexArmEdge(edge, edge.endJunctionId, -1);
    }
    // Pocket lanes before movements: a flared approach has one more lane to
    // assign turns to, which is the entire point of flaring it.
    for (const junction of graph.junctions) {
      for (const arm of junction.arms) {
        if (arm.pocket) this.addPocketLane(junction, arm, network);
      }
    }
    for (const junction of graph.junctions) this.addJunction(junction, network);
    // After the pockets, so a flared approach's extra lane is a neighbour of
    // the one beside it rather than something reachable only by a fork.
    for (const lanes of this.byEdge.values()) pairUpLanes(lanes);
  }

  /** Lanes on an edge, innermost first per direction. */
  onEdge(edgeId: string): Lane[] {
    return this.byEdge.get(edgeId) ?? [];
  }

  /** Movements available to a lane, in the order the destinations were sorted. */
  from(laneId: string): Movement[] {
    return this.outgoing.get(laneId) ?? [];
  }

  /** The distinct kinds of turn a lane may make. */
  turnsFor(laneId: string): Set<TurnKind> {
    return new Set(this.from(laneId).map((m) => m.kind));
  }

  /**
   * Every movement entering a node on one arm.
   *
   * An arm's heading points away from its node, so the lanes approaching along
   * it are the ones running the other way down the same spline.
   */
  entering(junctionId: string, arm: Arm): Movement[] {
    // The arm's own road, not merely its spline. A road crossing itself passes
    // one node twice, so a spline id and a direction name both passes at once —
    // and every movement on either of them then counted as entering on this arm.
    // What that cost was signal staging: a figure-eight crossing reported every
    // arm conflicting with every other, so a four-arm node got four stages and a
    // driver going straight across waited three quarters of a cycle for a green
    // nothing else needed.
    const edge = this.armEdges.get(armEdgeKey(arm.splineId, junctionId, arm.dir, arm.pass));
    if (!edge) return [];
    const approaching = -arm.dir;
    return this.movements.filter(
      (m) =>
        m.junctionId === junctionId &&
        m.from.edgeId === edge.id &&
        m.from.dir === approaching,
    );
  }

  // -------------------------------------------------------------------------

  private indexArmEdge(edge: RoadEdge, junctionId: string, dir: 1 | -1): void {
    const pass = dir === 1 ? edge.startArmPass : edge.endArmPass;
    const key = armEdgeKey(edge.splineId, junctionId, dir, pass ?? 0);
    // First wins, so a spline looping back into a node it already touches keeps
    // the same edge a linear search would have found.
    if (!this.armEdges.has(key)) this.armEdges.set(key, edge);
  }

  private addEdge(edge: RoadEdge, network: RoadNetwork): void {
    const middle = (edge.meshUStart + edge.meshUEnd) * 0.5;
    const profile = network.profileAt(edge.splineId, middle);
    const offsets = laneOffsets(profile, network.settings.drivingSide);

    const lanes = offsets.map((o, i) => ({
      id: `${edge.id}:l${i}`,
      edgeId: edge.id,
      splineId: edge.splineId,
      dir: o.dir,
      index: o.index,
      lateral: o.lateral,
      width: o.width,
      fromU: edge.meshUStart,
      toU: edge.meshUEnd,
      // Travelling with the spline means leaving the edge's start node and
      // arriving at its end node; against it, the reverse.
      fromJunctionId: o.dir === 1 ? edge.startJunctionId : edge.endJunctionId,
      toJunctionId: o.dir === 1 ? edge.endJunctionId : edge.startJunctionId,
      pocket: false,
      speed: laneSpeed(profile, o.width),
      weight: laneWeight(profile),
      beside: [],
    }));

    this.byEdge.set(edge.id, lanes);
    this.lanes.push(...lanes);
  }

  /**
   * The extra lane a flared approach gains, over the stretch it exists for.
   *
   * Sits *outside* the lanes already there — widening a profile extends the
   * carriageway outward and leaves the existing lanes where they were. Nothing
   * else is needed to make it the turn lane: the assignment hands the sharpest
   * turn to whichever lane is nearest the centreline, so the through traffic
   * shifts out into the new tarmac and the old inside lane becomes the pocket.
   * That is how a flare works on the ground too.
   *
   * It carries no `fromJunctionId`, so nothing can turn *into* it — a pocket is
   * somewhere you queue to leave, not somewhere you arrive.
   */
  private addPocketLane(junction: Junction, arm: Arm, network: RoadNetwork): void {
    const edge = this.armEdges.get(armEdgeKey(arm.splineId, junction.id, arm.dir, arm.pass));
    const pocket = arm.pocket;
    if (!edge || !pocket) return;

    const profile = network.profileAt(arm.splineId, arm.u);
    const outward = pocket.side === 'left' ? -1 : 1;
    const existing = pocket.side === 'left' ? profile.lanesLeft : profile.lanesRight;

    const lanes = this.byEdge.get(edge.id);
    if (!lanes) return;

    const lane: Lane = {
      // NOTE: this id collides when one edge flares at both ends — see the
      // known-bug note in the commit that added the priority junction. An edge
      // with a node at each end can gain two pockets, and both are called `:p`.
      id: `${edge.id}:p`,
      edgeId: edge.id,
      splineId: edge.splineId,
      // Approaching traffic runs against the arm, which points away from here.
      dir: (arm.dir === 1 ? -1 : 1) as 1 | -1,
      index: existing,
      lateral: outward * (profile.medianWidth * 0.5 + (existing + 0.5) * profile.laneWidth),
      width: profile.laneWidth,
      // The full-width run only. The tarmac widens earlier, through the taper,
      // but a driver cannot be *in* the lane until it has opened.
      fromU: Math.min(pocket.gateU, pocket.fullU),
      toU: Math.max(pocket.gateU, pocket.fullU),
      fromJunctionId: null,
      toJunctionId: junction.id,
      pocket: true,
      speed: laneSpeed(profile, profile.laneWidth),
      weight: laneWeight(profile),
      beside: [],
    };

    lanes.push(lane);
    this.lanes.push(lane);
  }

  /**
   * Connect every approach at a node to every destination it can reach.
   *
   * A U-turn is excluded by construction: leaving on the arm you arrived on is
   * the only way to make one, and that arm is not offered as a destination.
   */
  private addJunction(junction: Junction, network: RoadNetwork): void {
    const arms = junction.arms;
    if (arms.length < 2) return;
    if (junction.roundabout) {
      this.addRoundabout(junction, junction.roundabout, network);
      return;
    }

    for (let i = 0; i < arms.length; i++) {
      const approach = arms[i];
      const incoming = this.lanesOnArm(junction, approach, 'in');
      if (incoming.length === 0) continue;

      // Destinations, with how far the driver has to turn to take each. The
      // driver arrives travelling against the arm's outward heading.
      const arrival = angleOf(scale2(approach.gateHeading, -1));
      const destinations = arms
        .map((arm, index) => ({ arm, index, turn: wrapAngle(angleOf(arm.gateHeading) - arrival) }))
        .filter((d) => d.index !== i)
        // Where a median stops the turns that cross it, they are not offered at
        // all. `planPocket` applies the same rule, so the two agree about which
        // turns exist and no approach is widened for one that does not.
        .filter(
          (d) =>
            !junction.medianBlocksTurns ||
            !crossesAMedian(arms, approach, d.arm, d.turn, network),
        )
        .map((d) => ({ ...d, lanes: this.lanesOnArm(junction, d.arm, 'out') }))
        .filter((d) => d.lanes.length > 0);
      if (destinations.length === 0) continue;

      // Ordered from the centreline side outward, which is the side the tightest
      // turn is made toward: left where traffic keeps right, right where it
      // keeps left. Lane 0 sits nearest the centreline, so it takes the first.
      const sign = network.settings.drivingSide === 'right' ? 1 : -1;
      destinations.sort((a, b) => sign * (a.turn - b.turn));

      const side = network.settings.drivingSide;
      const carriesOn = destinations.find((d) => classifyTurn(d.turn) === 'through');
      const perLane = assign(
        incoming.length,
        destinations.map((d) => classifyTurn(d.turn)),
        // The weight of the road being turned onto, which is what decides
        // whether it is worth an approach lane of its own.
        destinations.map((d) => d.lanes[0].weight),
        // And what the road itself is, which decides how much of it may be
        // given away: its own running lanes, and the ones it carries on into.
        incoming.filter((lane) => !lane.pocket).length,
        carriesOn?.lanes.length ?? 0,
        side,
      );

      for (let slot = 0; slot < incoming.length; slot++) {
        for (const destination of perLane[slot]) {
        const lane = incoming[slot];
        const target = destinations[destination];
        const kind = classifyTurn(target.turn);
        const to = landing(slot, incoming.length, target.lanes, kind, side);
        this.record({
          junctionId: junction.id,
          from: lane,
          to,
          kind,
          angle: target.turn,
          path: turnPath(junction, approach, lane, target.arm, to, side),
          priority: false,
          // Whether the node governs this driver at all, which is a property of
          // the arm they arrive on and not of the turn they are making: at a
          // priority junction the through traffic and the traffic turning off it
          // are both on the major road, and neither stops.
          uncontrolled: approach.priority,
        });
        }
      }
    }
  }

  /**
   * A roundabout, as a carriageway you join and leave rather than paths across.
   *
   * ## Why this is not the same shape as every other junction
   *
   * Everywhere else, a movement is one driver's path from an approach to a
   * destination, and two movements either cross or they do not. A roundabout
   * breaks that: every movement through one runs along the *same circle*, so
   * twelve movements at a four-arm roundabout are twelve overlapping copies of
   * one lane. Nothing downstream can make sense of that. Paths that overlap for
   * forty metres are not crossing paths — they are one lane with several
   * vehicles in it — and anything reasoning about conflicts has to either let
   * them drive through each other or let one of them use the ring at a time.
   *
   * So the ring is built as what it is: real lanes. The circle is cut at every
   * point traffic joins or leaves it, giving one lane per arc between them.
   * Then a roundabout is ordinary again — drive a lane, take a link, drive the
   * next — and joining is a *merge*, which is what a give-way line means.
   *
   * ## Where the cuts go
   *
   * Each arm contributes two, taken from the same `gatePoint` the rest of the
   * layer uses — which puts them on the correct side of the splitter island
   * without this code ever having to work out which side that is — and then
   * *splayed* along the ring: entries downstream of their gate, exits upstream
   * of theirs.
   *
   * The splay is the whole difference between a roundabout and a hub with
   * spokes. An approach points at the middle of the roundabout, so a driver
   * joining the ring at the point directly inward from their own gate has to
   * turn ninety degrees in the width of the apron — a five-metre hairpin ending
   * in a corner where it meets the circle. Merging further round instead trades
   * that turn for distance: the further downstream the merge, the less there is
   * left to turn, until at a quarter of the way round there is none at all.
   * `splayStations` takes as much of that as the room between arms allows.
   *
   * ## Circulating in more than one lane
   *
   * A wide ring is painted with two and now driven as two: the same stations
   * cut a concentric set of arcs, each ring beside the next over its whole
   * length. Three rules make it a roundabout rather than two independent
   * circles.
   *
   * **Entries fan in, they do not cross.** The kerb-side approach lane feeds
   * the outer ring, the one inside it feeds the next ring in, and so on,
   * counted from the outside because that is the end both sequences agree on —
   * an approach with fewer lanes than the ring has simply does not reach the
   * middle. Mapped the other way the two entry paths would swap over inside the
   * mouth, and a car joining the inner lane would cut across the outer one, in
   * front of the traffic with priority.
   *
   * **Exits leave from the outside only**, which is the rule that makes the
   * inner lane mean something: it is the lane for going most of the way round.
   *
   * **Getting out again is the driver's problem, and they already know how to
   * solve it.** Nothing here tells anyone to move over. A driver on the inner
   * ring finds their own lane offers only "carry on round", `chooseTurn` looks
   * across the neighbour and sees the exit, and `wantedSide` moves them out —
   * the same machinery that gets a car into a turn pocket. The road system's
   * whole contribution is the neighbour record saying the two run alongside.
   *
   * ## What is still wrong with it
   *
   * The tail. Measured on a four-arm ring at a middling density, a trip round
   * is half a lap at the median and about one at the ninetieth percentile,
   * which is right — but a few drivers go round three or four times before
   * they get off, and the occasional one does seven.
   *
   * The cause is not here and cannot be fixed here. A driver has no memory of
   * *which* exit they wanted: `chooseTurn` re-rolls at the end of every arc, so
   * one who decides to leave and cannot find the room to move over arrives at
   * the next arc with the decision forgotten. Making the intention stick until
   * it is acted on — which `Traffic.keeping` now does — takes the ninetieth
   * percentile from 1.8 laps to 1.3 and is as far as that idea goes. Past it,
   * the driver needs to commit to an exit when they join and count arms, which
   * is route-following and a piece of the traffic package rather than a
   * property of the road.
   *
   * Three things were tried and are not worth trying again: cutting every ring
   * at every station (the inner arcs come out shorter than a lane change and
   * the tail goes to seven laps), making the turn search follow the road onward
   * as well as sideways (barely moved the tail and broke give-way timing at
   * ordinary junctions), and feeding the inner ring from no entry at all so it
   * is reached only by overtaking (worse — a driver who pulls in has even less
   * reason to pull back out).
   */
  private addRoundabout(junction: Junction, sizing: RoundaboutSizing, network: RoadNetwork): void {
    const stations = this.ringStations(junction);
    if (stations.length < 2) return;

    // Which way round follows from the driving side: keeping right puts the
    // island on the driver's left, which means circulating through decreasing
    // angle. The same rule the movement paths used before this existed.
    const forward = network.settings.drivingSide === 'right' ? -1 : 1;
    const painted = circulatingLanes(sizing);
    const width = (sizing.outerRadius - sizing.islandRadius) / painted;
    // Ring 0 is the outside one, and the order matters everywhere below: it is
    // the one entries land on, the one exits leave from, and the one an inner
    // lane has to reach before it can get off.
    const radii = Array.from({ length: painted }, (_, r) => sizing.outerRadius - width * (r + 0.5));
    // Toward the island, which is on the driver's left wherever they keep right.
    const inward = forward === -1 ? 'left' : 'right';

    const along = (angle: number) => {
      const t = (forward * angle) % TAU;
      return t < 0 ? t + TAU : t;
    };
    stations.sort((a, b) => along(a.angle) - along(b.angle));
    mergeStations(stations, along);
    splayStations(stations, along, forward);

    // Start the list at an entry, which is what lets the inner rings be cut at
    // a subset of these stations without any arc having to wrap past the point
    // the `u` coordinate below counts from.
    const firstEntry = stations.findIndex((s) => s.kind === 'entry');
    if (firstEntry > 0) stations.push(...stations.splice(0, firstEntry));

    // Position round the ring, from the first station to 1 at the end of the
    // circle. Ring lanes have no spline to take `u` from, and this is the
    // equivalent: two concentric arcs overlap over the angles they share, and
    // arc length is proportional to angle, so the bake's existing arithmetic
    // for how far two neighbours run alongside works unchanged.
    const origin = along(stations[0].angle);
    const u = (angle: number) => {
      const t = (along(angle) - origin) / TAU;
      return t < 0 ? t + 1 : t;
    };

    // Where each ring is cut. The outer one is cut everywhere, because traffic
    // joins and leaves it at every station. The inner ones are cut only where
    // traffic joins them, and that is not tidiness — it is the difference
    // between a lane you can get out of and one you cannot. Splaying leaves an
    // entry and the next exit only a few metres apart, and a lane change needs
    // a couple of seconds of road: cut at both, half the inner arcs are shorter
    // than the manoeuvre and a driver on the inside is stuck circulating,
    // wanting out at every step and never having the room. Cut at the entries
    // alone, each inner arc spans an entry-to-entry sweep and there is room.
    const entries = stations.filter((s) => s.kind === 'entry');
    const cutsFor = (r: number) => (r === 0 || entries.length < 2 ? stations : entries);

    const rings = radii.map((radius, r) => {
      const cuts = cutsFor(r);
      return cuts.map((station, i) => {
        const last = i + 1 === cuts.length;
        const next = cuts[last ? 0 : i + 1];
        const lane: Lane = {
          id: `${junction.id}:ring${r}.${i}`,
          edgeId: '',
          splineId: '',
          dir: 1,
          index: r,
          lateral: 0,
          width,
          fromU: u(station.angle),
          toU: last ? 1 : u(next.angle),
          fromJunctionId: junction.id,
          toJunctionId: junction.id,
          pocket: false,
          speed: RING_SPEED,
          // A ring is not a road anybody chooses to be on — a driver joins it to
          // get somewhere else — so it is neither more nor less attractive than
          // whatever they are heading for.
          weight: 1,
          beside: [],
          path: ringArc(junction.center, radius, station.angle, next.angle, forward),
        };
        this.lanes.push(lane);
        return lane;
      });
    });

    // Alongside wherever they share an angle, which is the only thing that has
    // to be said for a driver to work their way out to an exit. Overlaps rather
    // than pairing by index, because the rings are no longer cut alike; the
    // bake turns each into a range and drops any too short to change over.
    for (let r = 0; r + 1 < painted; r++) {
      for (const outer of rings[r]) {
        for (const nearer of rings[r + 1]) {
          if (Math.min(outer.toU, nearer.toU) - Math.max(outer.fromU, nearer.fromU) < 1e-6) continue;
          outer.beside.push({ id: nearer.id, side: inward });
          nearer.beside.push({ id: outer.id, side: inward === 'left' ? 'right' : 'left' });
        }
      }
    }

    // The arc of ring `r` that starts at a station, and the one that arrives
    // there. Looked up rather than indexed, because a station that cuts the
    // outer ring may be one the inner rings run straight past.
    const startingAt = (r: number, station: Station): Lane | null => {
      const at = cutsFor(r).indexOf(station);
      return at < 0 ? null : rings[r][at];
    };
    const arrivingAt = (r: number, station: Station): Lane | null => {
      const cuts = cutsFor(r);
      const at = cuts.indexOf(station);
      return at < 0 ? null : rings[r][(at - 1 + cuts.length) % cuts.length];
    };

    // Carry on round, in every lane, at every cut in that lane's own ring.
    // Free, and first in line for the next arc: traffic already on a roundabout
    // is what everyone else waits for.
    rings.forEach((arcs, r) => {
      cutsFor(r).forEach((station, i) => {
        const at = ringPoint(junction.center, radii[r], station.angle);
        this.record({
          junctionId: junction.id,
          from: arcs[(i - 1 + arcs.length) % arcs.length],
          to: arcs[i],
          kind: 'through',
          angle: 0,
          path: [at, at],
          priority: true,
        uncontrolled: false,
        });
      });
    });

    for (const station of stations) {
      const heading = ringHeading(station.angle, forward);
      const onRing = (r: number) => ringPoint(junction.center, radii[r], station.angle);

      if (station.kind === 'entry') {
        // Counted from the outside in, so the kerb-side lane lands on the outer
        // ring whatever the approach is carrying. `station.lanes` is innermost
        // first, hence the walk back from the end.
        station.lanes.forEach((lane, k) => {
          const r = Math.min(station.lanes.length - 1 - k, painted - 1);
          const joining = startingAt(r, station);
          if (!joining) return;
          const gate = gatePoint(station.arm, lane);
          this.record({
            junctionId: junction.id,
            from: lane,
            to: joining,
            // An arm's heading points away from its node; a driver approaching
            // along it is travelling the other way.
            ...joinPath(gate, scale2(station.arm.gateHeading, -1), onRing(r), heading),
            priority: false,
            uncontrolled: false,
          });
        });
        continue;
      }

      // Leaving, and only from the outside lane — which is what makes the inner
      // one the lane for going a long way round. The outermost departing lane,
      // because the traffic comes off the outside of the ring and that is the
      // lane it lands in.
      const leaving = arrivingAt(0, station);
      if (!leaving) continue;
      const target = station.lanes[station.lanes.length - 1];
      const gate = gatePoint(station.arm, target);
      this.record({
        junctionId: junction.id,
        from: leaving,
        to: target,
        ...joinPath(onRing(0), heading, gate, station.arm.gateHeading),
        priority: true,
        uncontrolled: false,
      });
    }
  }

  /** Where each arm joins and leaves the ring, taken from its lanes' gates. */
  private ringStations(junction: Junction): Station[] {
    const stations: Station[] = [];

    for (const arm of junction.arms) {
      for (const kind of ['entry', 'exit'] as const) {
        const lanes = this.lanesOnArm(junction, arm, kind === 'entry' ? 'in' : 'out');
        if (lanes.length === 0) continue;
        // The middle of the lanes on that side, which lands the station on the
        // correct side of the splitter island for free.
        const gates = lanes.map((lane) => gatePoint(arm, lane));
        const middle = gates.reduce((sum, g) => add2(sum, g), { x: 0, z: 0 });
        stations.push({
          kind,
          arm,
          lanes,
          angle: angleOf(sub2(scale2(middle, 1 / gates.length), junction.center)),
        });
      }
    }
    return stations;
  }

  private record(movement: Movement): void {
    // One movement per pair of lanes at a node. Every other junction offers a
    // given approach exactly once, but a road closed into a loop meets itself:
    // both arms of the seam are on the same edge, so walking the arms produces
    // the same lane-to-lane move twice — the same tarmac claimed twice over,
    // and a path listed as conflicting with its own copy.
    if (
      this.movements.some(
        (m) =>
          m.junctionId === movement.junctionId &&
          m.from.id === movement.from.id &&
          m.to.id === movement.to.id,
      )
    ) {
      return;
    }
    this.movements.push(movement);
    const list = this.outgoing.get(movement.from.id);
    if (list) list.push(movement);
    else this.outgoing.set(movement.from.id, [movement]);
  }

  /**
   * The lanes of an arm that arrive at (`in`) or leave (`out`) its node.
   *
   * An arm names a spline and a direction away from the node, which picks out
   * exactly one edge: the one whose matching end is this junction.
   */
  private lanesOnArm(junction: Junction, arm: Arm, which: 'in' | 'out'): Lane[] {
    const edge = this.armEdges.get(armEdgeKey(arm.splineId, junction.id, arm.dir, arm.pass));
    if (!edge) return [];

    const key = which === 'in' ? 'toJunctionId' : 'fromJunctionId';
    return this.onEdge(edge.id)
      .filter((lane) => lane[key] === junction.id)
      .sort((a, b) => a.index - b.index);
  }
}

/**
 * Which lane of the destination a driver coming out of a turn lands in.
 *
 * The rule is that a driver keeps their distance from whichever kerb they are
 * turning toward, and it takes two forms because a carriageway is numbered from
 * the centreline outward. Turning away from the near side — a left in a
 * right-hand network — the two numberings agree and the inside lane feeds the
 * inside lane. Turning *toward* it they run opposite, and the count has to start
 * from the outside instead: the kerb-side approach lane feeds the kerb-side
 * destination lane.
 *
 * Counting from the centreline in both directions is what the old
 * `min(slot, last)` did, and on a right turn it was backwards. Every driver
 * turning right off a single-lane road landed in the lane nearest the median,
 * having crossed the whole carriageway to get there — which is what a
 * four-lane road with a small side street looked like: the side street could
 * only reach the inner lanes.
 *
 * A destination narrower than the approach merges, which is the clamp at each
 * end; a wider one leaves its far lanes unfed, which is correct — nothing
 * arriving from here has any business in them.
 */
function landing(
  slot: number,
  incoming: number,
  target: Lane[],
  kind: TurnKind,
  drivingSide: 'left' | 'right',
): Lane {
  const last = target.length - 1;
  if (kind !== drivingSide) return target[Math.min(slot, last)];
  const fromKerb = incoming - 1 - slot;
  return target[last - Math.min(fromKerb, last)];
}

/**
 * Which destinations each lane serves, innermost lane first.
 *
 * Destinations arrive already sorted from the centreline side outward, so they
 * fall into runs of the same turn — the lefts, then the straight-ons, then the
 * rights. Those runs are what lanes are dedicated to, and a run that is not
 * worth a lane has already been folded into its neighbour by `turnRuns`.
 *
 * With a lane to spare for every run, each gets one and the leftovers go to the
 * straight-on movement, which is the traffic a turn lane was taken away from.
 * That gives the four-lane, three-run case one left, two through and one right
 * — how such an approach is really marked. Assigning by even fractions instead
 * left *every* lane sharing a turn and no lane committed to going straight on.
 *
 * With fewer lanes than runs there is nothing to dedicate, so the windows
 * overlap: two lanes facing left/through/right give the inner one
 * left-and-through and the outer one through-and-right.
 *
 * Still a heuristic. It knows nothing about turning volumes beyond the standing
 * weight of each road, which is what a real design would balance, and it is the
 * layer a per-node override would sit on top of.
 */
function assign(
  lanes: number,
  kinds: TurnKind[],
  weights: number[],
  running: number,
  onward: number,
  near: TurnKind,
): number[][] {
  const runs = keepThroughLanes(turnRuns(kinds, weights), lanes, running, onward, near);

  if (lanes < runs.length) {
    // A flare is the outermost lane and it is the near-side turn's, alone. Let
    // it into the sharing and it takes the through movement as well — a
    // single-lane road with a right-turn pocket read left-and-through on the
    // running lane and *through*-and-right on the pocket, so one lane's worth
    // of traffic entered the next lane from two paths at once. Neither gave way
    // to the other, because neither is posted anything, and each waited for the
    // other as traffic feeding the lane it was joining: an uncontrolled
    // crossroads that stood 87% still with nobody in the box.
    const flared = lanes > running;
    const sharing = flared ? lanes - 1 : lanes;
    const shared = flared ? runs.length - 1 : runs.length;
    const out: number[][] = [];
    for (let lane = 0; lane < sharing; lane++) {
      const first = Math.floor((lane * shared) / sharing);
      const last = Math.ceil(((lane + 1) * shared) / sharing) - 1;
      // A window this wide is already sharing, so every run in it hands over
      // everything it carries, folded turns included.
      out.push(
        runs.slice(first, last + 1).flatMap((run) => runDestinations(run, true, true)),
      );
    }
    if (flared) out.push(runDestinations(runs[runs.length - 1], true, true));
    return out;
  }

  const share = runs.map(() => 1);
  let spare = lanes - runs.length;
  const straightOn = runs.findIndex((run) => run.kind === 'through');
  if (straightOn >= 0) {
    share[straightOn] += spare;
  } else {
    // Nowhere straight to go — a tee's stem. Spread the spare lanes from the
    // centreline outward rather than picking a side arbitrarily.
    for (let i = 0; spare > 0; i = (i + 1) % runs.length, spare--) share[i] += 1;
  }

  const out: number[][] = [];
  runs.forEach((run, i) => {
    for (let k = 0; k < share[i]; k++) {
      out.push(runDestinations(run, k === 0, k === share[i] - 1));
    }
  });
  return out;
}

/**
 * Mark up which lanes of one carriageway run alongside which.
 *
 * Neighbours are lanes going the same way whose indices are adjacent — the next
 * one out from the centreline, or the next one in. Which side that is comes
 * from the geometry rather than from the driving side: `lateral` is measured in
 * the spline's frame, and a lane running against the spline sees left and right
 * swapped, so the sign has to follow `dir`. Reading it off that way means a
 * left-hand-drive network needs no separate case.
 */
function pairUpLanes(lanes: Lane[]): void {
  for (const a of lanes) {
    for (const b of lanes) {
      if (a === b || a.dir !== b.dir || Math.abs(a.index - b.index) !== 1) continue;
      a.beside.push({ id: b.id, side: (b.lateral - a.lateral) * a.dir > 0 ? 'right' : 'left' });
    }
  }
}

// ---------------------------------------------------------------------------
// The ring
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;

/** Arcs shorter than this are not worth being their own lane. */
const MIN_STATION_ARC = (7 * Math.PI) / 180;

/** A point on the ring where traffic joins it or leaves it. */
interface Station {
  kind: 'entry' | 'exit';
  arm: Arm;
  /** The arm's lanes on that side, innermost first. */
  lanes: Lane[];
  angle: number;
}

/**
 * Fold together stations too close to leave a usable arc between them.
 *
 * Two roads meeting at a shallow angle can put an exit and the next entry a
 * couple of degrees apart, and the half-metre of lane between them would be a
 * lane no vehicle ever fits in — it would read as permanently occupied and hold
 * the arc behind it closed. Merging costs nothing: one station can be joined
 * and left at the same point.
 */
function mergeStations(stations: Station[], along: (angle: number) => number): void {
  for (let i = stations.length - 1; i > 0; i--) {
    if (along(stations[i].angle) - along(stations[i - 1].angle) >= MIN_STATION_ARC) continue;
    // Keep the earlier one's position; a driver leaving slightly early is
    // better than one joining slightly late into traffic already beside them.
    stations[i - 1].lanes = [...stations[i - 1].lanes, ...stations[i].lanes];
    if (stations[i].kind === 'entry') stations[i - 1].kind = 'entry';
    stations.splice(i, 1);
  }
}

/**
 * How far round the ring an entry merges past its gate, and an exit leaves
 * before its own — as much as this, where the arms leave room for it.
 *
 * Beyond about this the return diminishes and the curve starts to run outside
 * the mouth it is crossing, which is paved for the arm rather than for the
 * ring.
 */
const SPLAY = (24 * Math.PI) / 180;
/** Ring left between a splayed entry and the next arm's splayed exit. */
const SPLAY_GAP = (10 * Math.PI) / 180;

/**
 * Slide each station away from its gate, into the ring between the arms.
 *
 * Entries go downstream and exits upstream, so both move into the long free arc
 * that separates one arm from the next and away from the short one facing their
 * own splitter island. The two ends of a free arc move toward each other, so
 * each may take at most half of what is there, and a gap is left between them
 * for the ring itself.
 *
 * Room is measured per arc rather than fixed, because there is more of it at a
 * three-arm roundabout than at a five-arm one, and a splay that fits the first
 * would have entries overtaking exits on the second.
 */
function splayStations(
  stations: Station[],
  along: (angle: number) => number,
  forward: number,
): void {
  const n = stations.length;
  if (n < 2) return;

  const shift = new Array<number>(n).fill(0);

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // Only an entry moves forward into the arc ahead, and only an exit moves
    // back into the arc behind. The arc between an arm's own exit and entry has
    // neither, and stays as it is.
    const movers = (stations[i].kind === 'entry' ? 1 : 0) + (stations[j].kind === 'exit' ? 1 : 0);
    if (movers === 0) continue;

    const raw = along(stations[j].angle) - along(stations[i].angle);
    const arc = raw < 0 ? raw + TAU : raw;
    const share = Math.min(SPLAY, Math.max(0, arc - SPLAY_GAP) / movers);
    if (stations[i].kind === 'entry') shift[i] = share;
    if (stations[j].kind === 'exit') shift[j] = share;
  }

  for (let i = 0; i < n; i++) {
    if (shift[i] === 0) continue;
    // `along` runs with the traffic, so downstream is `+` in that measure and
    // the sign in real angles follows the circulation direction.
    stations[i].angle += forward * shift[i] * (stations[i].kind === 'entry' ? 1 : -1);
  }
}

const ringPoint = (centre: Vec2, radius: number, angle: number): Vec2 => ({
  x: centre.x + Math.cos(angle) * radius,
  z: centre.z + Math.sin(angle) * radius,
});

/** Unit heading along the ring at an angle, in the direction of travel. */
const ringHeading = (angle: number, forward: number): Vec2 => ({
  x: -Math.sin(angle) * forward,
  z: Math.cos(angle) * forward,
});

/** The arc from one station to the next, the way traffic goes. */
function ringArc(centre: Vec2, radius: number, from: number, to: number, forward: number): Vec2[] {
  let sweep = wrapAngle(to - from);
  // Never against the flow, and never a zero-length lane where the two
  // stations happen to sit on the same spoke.
  if (forward === -1 && sweep >= 0) sweep -= TAU;
  if (forward === 1 && sweep <= 0) sweep += TAU;

  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / RING_STEP));
  const path: Vec2[] = [];
  for (let i = 0; i <= steps; i++) path.push(ringPoint(centre, radius, from + (sweep * i) / steps));
  return path;
}

/** Samples along an entry or exit curve. */
const JOIN_SEGMENTS = 12;

/**
 * A curve between two points that leaves and arrives along given headings.
 *
 * Both headings are the *direction of travel* at their end, and the curve is
 * tangent to each — which for an entry means it meets the circulating lane
 * running the way the circulating lane runs, rather than at a corner.
 *
 * The handles come from the chord and the turn, not from where the two tangent
 * lines happen to meet. `cornerCurve` takes the latter, which is right for a
 * kerb between two arms and wrong here: the tangent line along the ring and the
 * one back along the approach can cross anywhere, including on top of an
 * endpoint, and a handle of zero length silently drops the tangency it was
 * there to provide. That is what put a sixty-degree corner where an entry met
 * the ring. `0.36 · chord` is the cubic that best fits a circular arc across
 * the whole range of turns this sees, and it cannot degenerate.
 *
 * The kind falls out of the heading change rather than being asserted, which is
 * what makes an entry read as a turn — and take a turn's speed — while the arc
 * onward round the ring reads as going straight on.
 */
function joinPath(
  from: Vec2,
  fromTravel: Vec2,
  to: Vec2,
  toTravel: Vec2,
): { kind: TurnKind; angle: number; path: Vec2[] } {
  const angle = wrapAngle(angleOf(toTravel) - angleOf(fromTravel));
  const handle = dist2(from, to) * 0.36;
  const c1 = add2(from, scale2(fromTravel, handle));
  const c2 = sub2(to, scale2(toTravel, handle));

  const path: Vec2[] = [from];
  for (let i = 1; i < JOIN_SEGMENTS; i++) path.push(bezier2(from, c1, c2, to, i / JOIN_SEGMENTS));
  path.push(to);

  return { kind: classifyTurn(angle), angle, path };
}

function bezier2(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const m = 1 - t;
  const a = m * m * m;
  const b = 3 * m * m * t;
  const c = 3 * m * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    z: a * p0.z + b * p1.z + c * p2.z + d * p3.z,
  };
}

/**
 * A lane's centreline across a junction.
 *
 * The same construction the kerb corners use: leave the entry gate along the
 * approach, arrive at the exit gate along the departing road, with the handles
 * aimed at where the two lines cross. Reusing it means a turn path and the kerb
 * it runs beside are curves of the same family rather than two guesses.
 */
function turnPath(
  junction: Junction,
  from: Arm,
  fromLane: Lane,
  to: Arm,
  toLane: Lane,
  drivingSide: 'left' | 'right',
): Vec2[] {
  const entry = gatePoint(from, fromLane);
  const exit = gatePoint(to, toLane);

  // Nothing crosses a roundabout: every movement goes round it.
  if (junction.roundabout) {
    return circulate(junction, junction.roundabout, entry, exit, drivingSide);
  }

  // Near-opposite arms have no crossing point; their turn is all but straight,
  // so the midpoint gives handles short enough to read as a gentle curve.
  const apex =
    lineIntersect(entry, from.gateHeading, exit, to.gateHeading) ??
    ({ x: (entry.x + exit.x) / 2, z: (entry.z + exit.z) / 2 } as Vec2);

  return [entry, ...cornerCurve(entry, from.gateHeading, exit, to.gateHeading, apex), exit];
}

/**
 * The way round a roundabout, rather than straight across it.
 *
 * Which way round follows from the driving side rather than a lookup: keeping
 * right puts the island on the driver's left, so at a point on the ring at
 * angle `t` the driver's right points outward — which makes the heading
 * `(sin t, -cos t)`, the *negative* of the increasing-angle tangent. So traffic
 * circulates through decreasing angle where it keeps right, and increasing
 * where it keeps left.
 *
 * The entry and exit gates sit outside the ring, so the first and last steps
 * are radial. Real entries curve into the circulating lane; this is close
 * enough to show where a movement goes without pretending to be a driving line.
 */
function circulate(
  junction: Junction,
  sizing: { islandRadius: number; outerRadius: number },
  entry: Vec2,
  exit: Vec2,
  drivingSide: 'left' | 'right',
): Vec2[] {
  const centre = junction.center;
  const radius = (sizing.islandRadius + sizing.outerRadius) / 2;
  const from = angleOf(sub2(entry, centre));
  const forward = drivingSide === 'right' ? -1 : 1;

  let sweep = wrapAngle(angleOf(sub2(exit, centre)) - from);
  // Take the long way round rather than reverse against the traffic.
  if (forward === -1 && sweep > 0) sweep -= Math.PI * 2;
  if (forward === 1 && sweep < 0) sweep += Math.PI * 2;

  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / RING_STEP));
  const path: Vec2[] = [entry];
  for (let i = 0; i <= steps; i++) {
    const angle = from + (sweep * i) / steps;
    path.push({
      x: centre.x + Math.cos(angle) * radius,
      z: centre.z + Math.sin(angle) * radius,
    });
  }
  path.push(exit);
  return path;
}

/**
 * Where a lane meets an arm's gate.
 *
 * A lane's `lateral` is measured in the spline's frame; an arm pointing back
 * along its spline sees left and right swapped, so the sign has to follow
 * `dir`. Built on `gateCenter` and `gateHeading`, which the graph resolved
 * against the real curve — so on a bend the lane meets the junction exactly
 * where the road does.
 */
function gatePoint(arm: Arm, lane: Lane): Vec2 {
  const lateral = arm.dir === 1 ? lane.lateral : -lane.lateral;
  const side = scale2(right2(arm.gateHeading), lateral);
  return { x: arm.gateCenter.x + side.x, z: arm.gateCenter.z + side.z };
}
