import { Vector3 } from 'three';
import type { RoadNetwork } from '../model/RoadNetwork';
import type { Lane, LaneGraph, Movement } from '../graph/LaneGraph';
import type { Junction, NetworkGraph, RoadEdge } from '../graph/NetworkGraph';
import {
  gradeBlend,
  gradedCrossfall,
  gradedY,
  junctionCrossfall,
  junctionHeightAt,
} from '../graph/grade';
import { signalOffsets } from './progression';
import { leadArms } from './leads';
import { norm2, right2 } from '../core/xz';
import {
  armCrossed,
  crossingOn,
  crossingSpace,
  crossingStages,
  placedStageTicks,
  PLACED_GROUPS,
  PLACED_TRAFFIC_GROUP,
} from '../graph/crossings';
import {
  alongside,
  samplePath,
  type LanePath,
  SEAT_SPACING,
  type LaneSeat,
  makePath,
  measureBends,
  type LaneBend,
  measurePath,
  pathLength,
  type LaneNetwork,
  type LaneNetworkLane,
  type LaneCrossing,
  type LaneNetworkLink,
  type LanePoint,
  type LaneYield,
  SIGNAL_LEAD_TICKS,
  evenStages,
} from './LaneNetwork';

/**
 * Bake the road system into a lane network.
 *
 * This is the *road* side of the seam: it reads splines, the graph and the lane
 * layer, and emits nothing but plain data. It is the only file that knows both
 * worlds, and the traffic is downstream of its output rather than of it.
 *
 * The same structure is what an engine export would want, which is no
 * coincidence — "lane centrelines and how they connect" is the same question
 * whether the asker is a simulation, a navmesh builder, or a game spawning cars.
 *
 * ## Where it is weakest
 *
 * A roundabout. Every movement through one is emitted as a single path that
 * runs from its entry, round the ring, to its exit — so twelve movements at a
 * four-arm roundabout are twelve overlapping copies of the same circle rather
 * than one circulating carriageway that traffic joins and leaves. The overlap
 * is reported honestly, as a conflict per pair, and traffic behaves safely on
 * it, but a whole shared arc is stood for by the one point at which it begins:
 * the ring ends up carrying about one vehicle at a time.
 *
 * The fix is to make the circulating carriageway real — ring lane segments
 * between consecutive arms, with entries merging into them and exits leaving
 * them — which is how every serious lane graph models a roundabout, and which
 * belongs in `LaneGraph` rather than here.
 */

/** Spacing along a baked centreline, in metres. */
const SAMPLE = 2.5;
/** Shorter than this, two lanes do not run together long enough to change. */
const MIN_CHANGE_RUN = 6;

export interface BakeOptions {
  /**
   * Signal group per arm of a node.
   *
   * Injected rather than imported so the bake does not drag the signal *props*
   * — meshes, materials, an animation clock — in behind a rule that returns a
   * number per arm. It is also the road system's answer to a question it has
   * already settled; recomputing it here would be a second answer that drifts.
   */
  phasesFor(junction: Junction, lanes: LaneGraph): number[];
}

export function bakeLaneNetwork(
  network: RoadNetwork,
  graph: NetworkGraph,
  lanes: LaneGraph,
  options: BakeOptions,
): LaneNetwork {
  return new Bake(network, graph, lanes, options).run();
}

class Bake {
  private readonly out: LaneNetwork = { lanes: [], links: [], nodes: [], portals: [] };
  /** The baked lane each graph lane became. */
  private readonly baked = new Map<string, LaneNetworkLane>();
  private readonly phases = new Map<string, number[]>();
  private readonly junctions: Map<string, Junction>;
  /** Edges by id, so a lane can be graded against the stretch of road it lies on. */
  private readonly edges: Map<string, RoadEdge>;
  /** Baked lanes that are turn pockets, for `prunePockets`. */
  private readonly pockets = new Set<string>();
  /**
   * Lanes that run *inside* a node, by node.
   *
   * A lane that both leaves and arrives at the same junction is circulating in it —
   * which in this network means a roundabout's ring arcs and nothing else. They are
   * what makes a link-against-link conflict sweep insufficient: traffic inside this
   * node is on lanes, so a link reaching past them has something to cross that is
   * not a link.
   */
  private readonly inside = new Map<string, LaneNetworkLane[]>();

  constructor(
    private readonly network: RoadNetwork,
    private readonly graph: NetworkGraph,
    private readonly lanes: LaneGraph,
    private readonly options: BakeOptions,
  ) {
    this.junctions = new Map(graph.junctions.map((j) => [j.id, j]));
    this.edges = new Map(graph.edges.map((e) => [e.id, e]));
  }

  /**
   * Whether a signalised node gives its turns across the oncoming traffic a
   * protected lead. Who the lead is for — and so which masts carry an arrow —
   * is `leadArms`, asked here and by the signal heads alike.
   */
  private leadFor(junction: Junction, phases: number[]): boolean {
    // Forced on, the setting is the whole answer: a node whose turns have
    // nothing to cross simply never uses the window it is given.
    if (junction.protectedLeft === true) return phases.length > 0;
    return leadArms(junction, this.lanes, phases, this.network.settings.drivingSide).length > 0;
  }

  run(): LaneNetwork {
    for (const junction of this.graph.junctions) {
      if (junction.arms.length < 2) continue;
      const phases =
        junction.control === 'signals' ? this.options.phasesFor(junction, this.lanes) : [];
      if (phases.length > 0) this.phases.set(junction.id, phases);

      const groups = phases.length > 0 ? Math.max(...phases) + 1 : 0;
      this.out.nodes.push({
        id: junction.id,
        control: junction.control,
        groups,
        // From the graph, so the pedestrian bake's copy of these numbers is the
        // same numbers and not a second opinion about them.
        stages: crossingStages(junction, phases, groups),
        leadTicks: this.leadFor(junction, phases) ? SIGNAL_LEAD_TICKS : 0,
        // Settled at the end of the bake, once there are lanes to measure the
        // blocks between these nodes along. See `applyProgression`.
        offsetTicks: 0,
      });
    }

    // A signalised crossing along a road is a node too — a two-group cycle with
    // the traffic in one group and the walk in the other. The pedestrian bake
    // emits the same node with the same numbers, from the same two functions.
    for (const crossing of this.graph.placedCrossings) {
      if (!crossing.signals) continue;
      this.out.nodes.push({
        id: crossing.id,
        control: 'signals',
        groups: PLACED_GROUPS,
        stages: evenStages(PLACED_GROUPS, placedStageTicks(crossing)),
        leadTicks: 0,
        offsetTicks: 0,
      });
    }

    for (const lane of this.lanes.lanes) this.emitWhole(lane);
    for (const movement of this.lanes.movements) this.bakeMovement(movement);

    this.linkNeighbours();
    this.attachExits();
    this.prunePockets();
    // After the pruning, because a block is a lane between two signals and a
    // pruned pocket is not a lane any more.
    this.applyProgression();
    this.findConflicts();
    // Last, because it reads the exits and the neighbours that the three passes
    // above settle — a portal is defined by what a lane connects to.
    this.findPortals();
    return this.out;
  }

  /**
   * Give each signal an offset, so a platoon released by one arrives at the
   * next on green rather than into its red. See `signalOffsets`.
   */
  private applyProgression(): void {
    const offsets = signalOffsets(this.out);
    for (const node of this.out.nodes) node.offsetTicks = offsets.get(node.id) ?? 0;
  }

  /**
   * Drop a turn pocket the lane assignment gave nothing to do.
   *
   * A pocket with no movements out of it is paint: a driver who moved across
   * into one could never leave. Removing it here, rather than leaving a
   * consumer to notice and avoid it, is what lets "this lane goes nowhere" mean
   * what it says everywhere else in the network — the edge of the map, where
   * traffic is supposed to leave. A roundabout's exits lead to exactly such
   * lanes, and a rule that steered around them steered around every way off a
   * roundabout, leaving traffic to circle it until something forced them off.
   */
  private prunePockets(): void {
    const doomed = new Set(
      this.out.lanes.filter((l) => this.pockets.has(l.id) && l.exits.length === 0).map((l) => l.id),
    );
    if (doomed.size === 0) return;

    this.out.lanes = this.out.lanes.filter((lane) => !doomed.has(lane.id));
    this.out.links = this.out.links.filter((link) => !doomed.has(link.to) && !doomed.has(link.from));
    for (const lane of this.out.lanes) {
      lane.exits = [];
      lane.neighbours = lane.neighbours.filter((n) => !doomed.has(n.lane));
    }
    this.attachExits();
  }

  // -------------------------------------------------------------------------
  // Portals
  // -------------------------------------------------------------------------

  /**
   * Where traffic enters and leaves, worked out once instead of by every consumer.
   *
   * Two tests, and the first is the interesting one.
   *
   * A lane **nothing feeds into** is where traffic could appear — except when a
   * neighbouring lane joins it from behind, in which case it is the far side of a
   * merge and not the edge of the map. Cars appearing there would be cars
   * materialising in the middle of a road. Telling the two apart needs to know how
   * far along the neighbour's shared run begins and where that lands on this lane,
   * which is exactly the sort of geometric question a simulation should never have
   * to ask — so it is asked here, and the answer is a boolean in the contract.
   *
   * A lane with **no exits** is where traffic leaves. That is the same rule
   * `prunePockets` relies on: a pocket that goes nowhere is paint and is removed,
   * so a lane that still goes nowhere afterwards genuinely is an end of the road.
   *
   * Both can be true of one lane, and often are — a stub at the map edge that
   * nothing feeds and that leads nowhere is a two-way portal, which is what the
   * edge of a map is.
   */
  private findPortals(): void {
    const fed = new Set(this.out.links.map((l) => l.to));
    for (const lane of this.out.lanes) {
      const entry = !fed.has(lane.id) && !joinedFromBeside(lane);
      const exit = lane.exits.length === 0;
      if (!entry && !exit) continue;
      this.out.portals.push({
        id: `portal:${lane.id}`,
        lane: lane.id,
        entry,
        exit,
        // A whole number, so no consumer has to worry about how a weight was
        // rounded. Faster road, more traffic — and more again where the road is
        // signed as one that carries it.
        weight: Math.max(1, Math.round(lane.speed * lane.weight)),
      });
    }
    // By name, so the list is a property of the network rather than of the order
    // the lanes happened to be emitted in. A consumer rolling against these
    // weights would otherwise be rolling against a different table on a machine
    // that baked the lanes in a different order.
    this.out.portals.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  // -------------------------------------------------------------------------
  // Lanes
  // -------------------------------------------------------------------------

  private emitWhole(lane: Lane): void {
    const points = this.sample(lane, lane.fromU, lane.toU);
    if (points.length < 2) return;
    this.push(lane.id, points, lane);
  }

  /**
   * Say which lanes run alongside which, and over what stretch.
   *
   * The graph has already decided *who* is beside whom; the distances have to
   * wait for the sampled centrelines, because two lanes that run together are
   * not the same length — the outside of a bend is longer than the inside, and
   * a turn pocket covers only the last part of the lane beside it.
   *
   * Both ends are mapped through `u`, which is arc length along the spline, so
   * the overlap is the overlap of the two lanes' extents and the mapping into
   * each one's own distances is proportional. A ring lane carries `u` from 0 to
   * 1 over its whole arc, which makes the same arithmetic work for it.
   */
  private linkNeighbours(): void {
    for (const lane of this.lanes.lanes) {
      const here = this.baked.get(lane.id);
      if (!here) continue;

      for (const { id, side } of lane.beside) {
        const there = this.baked.get(id);
        const other = this.lanes.lanes.find((l) => l.id === id);
        if (!there || !other) continue;

        const lo = Math.max(lane.fromU, other.fromU);
        const hi = Math.min(lane.toU, other.toU);
        // No shared stretch: a pocket that opens after its neighbour has ended.
        if (hi - lo < 1e-6) continue;

        const mine = span(lane, lo, hi, pathLength(here));
        const theirs = span(other, lo, hi, pathLength(there));
        if (mine.to - mine.from < MIN_CHANGE_RUN) continue;

        // Where the shared run *actually* lies on the lane beside it, sampled
        // along its length. The `u` map above is proportional and the two lanes
        // are not the same length, so it is a guess — good enough to search
        // around, not good enough to change lane on. Settled here so that nothing
        // downstream has to look at a centreline to change lane.
        const run = mine.to - mine.from;
        const steps = Math.min(64, Math.max(1, Math.ceil(run / SEAT_SPACING)));
        const seats: LaneSeat[] = [];
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          seats.push(
            abreast(here, there, mine.from + run * f, theirs.from + (theirs.to - theirs.from) * f),
          );
        }

        here.neighbours.push({ lane: there.id, side, from: mine.from, to: mine.to, seats });
      }
    }
  }

  private push(id: string, points: LanePoint[], lane: Lane): LaneNetworkLane {
    const baked: LaneNetworkLane = {
      id,
      ...withBends(makePath(points)),
      width: lane.width,
      // Both settled by the lane layer, which is where the section in force is
      // resolved. Working either out again here would be a second answer to the
      // question of which profile applies over this stretch of road, and two
      // answers is one too many — see `laneSpeed`.
      speed: lane.speed,
      weight: lane.weight,
      exits: [],
      neighbours: [],
      crossings: [],
      signals: [],
      conflicts: [],
    };
    // A lane that both leaves and arrives at one junction is circulating inside it.
    // Noted here so `findConflicts` can sweep the links that cross it — the sweep
    // over links alone cannot see traffic that is on a lane.
    if (lane.fromJunctionId && lane.fromJunctionId === lane.toJunctionId) {
      const list = this.inside.get(lane.fromJunctionId);
      if (list) list.push(baked);
      else this.inside.set(lane.fromJunctionId, [baked]);
    }
    // Every node this lane touches, because the paint at an arm's mouth lies on
    // the approach and the exit rather than inside the junction. A driver who
    // checked only the junction interior would stop for somebody in the middle
    // of the road and drive over the same person on the way out.
    for (const nodeId of [lane.fromJunctionId, lane.toJunctionId]) {
      const junction = nodeId ? this.junctions.get(nodeId) : undefined;
      if (junction) baked.crossings.push(...crossingsUnder(junction, points, baked.distances));
    }
    this.crossPlaced(baked, lane);

    this.out.lanes.push(baked);
    this.baked.set(id, baked);
    if (lane.pocket) this.pockets.add(baked.id);
    return baked;
  }

  /**
   * Claim any crossing placed along the road this lane runs down, and take the
   * red light that goes with it.
   *
   * Two separate facts about one piece of paint. The claim is what stops a
   * driver running over somebody who is already on the crossing; the signal is
   * what stops them arriving at speed while the walkers have a green. A zebra
   * has only the first, which is exactly what a zebra is.
   *
   * The stop line and the claim are put at the same distance on purpose: it is
   * the near edge of the painted band, which is where a driver stops for either
   * reason, and having one of them a metre from the other would show up as a
   * car creeping forward when the light changed.
   */
  private crossPlaced(baked: LaneNetworkLane, lane: Lane): void {
    for (const crossing of this.graph.placedCrossings) {
      if (crossing.splineId !== lane.splineId) continue;

      const first = baked.points.findIndex((p) => onCrossing(crossing.at, p));
      if (first < 0) continue;
      const at = baked.distances[first];

      baked.crossings.push({ space: crossing.id, at });
      if (crossing.signals) {
        baked.signals.push({ at, nodeId: crossing.id, group: PLACED_TRAFFIC_GROUP });
      }
    }
  }

  /**
   * Sample a lane's centreline between two `u`, ordered along travel.
   *
   * Offset from the spline's own tangent at each sample rather than from a
   * stored polyline, so a lane on a bend curves with the road instead of
   * cutting the corner.
   */
  private sample(lane: Lane, fromU: number, toU: number): LanePoint[] {
    // A lane that carries its own centreline — the circulating carriageway of a
    // roundabout — has no spline to offset from. It is already in world space;
    // all it wants is the node's height.
    if (lane.path) {
      const y = this.junctions.get(lane.toJunctionId ?? '')?.y ?? 0;
      return lane.path.map((p) => ({ x: p.x, y, z: p.z }));
    }

    const spline = this.network.splines.get(lane.splineId);
    if (!spline || !spline.isValid) return [];

    const lo = Math.min(fromU, toU);
    const hi = Math.max(fromU, toU);
    const length = spline.length * (hi - lo);
    if (length < 1) return [];

    // The height the tarmac will actually be at, which is not the spline's where
    // the road meets a flat junction. See `graph/grade.ts`: the mesh eases a
    // segment's ends toward the junction plane, and a lane that kept the spline's
    // own height left the cars driving through the surface on the way in and over
    // it on the way out, by the whole difference. Measured off the *edge* rather
    // than off this lane's span, because the grade belongs to the stretch of road
    // — a turn pocket occupies part of one and is graded with it, not from its own
    // ends.
    const edge = this.edges.get(lane.edgeId);
    const startJunction = edge?.startJunctionId ? this.junctions.get(edge.startJunctionId) : undefined;
    const endJunction = edge?.endJunctionId ? this.junctions.get(edge.endJunctionId) : undefined;
    const startU = edge ? Math.min(edge.meshUStart, edge.meshUEnd) : lo;
    const endU = edge ? Math.max(edge.meshUStart, edge.meshUEnd) : hi;
    const tilted = Boolean(startJunction?.slope || endJunction?.slope);
    const startDistance = spline.uToDistance(startU);
    const endDistance = spline.uToDistance(endU);
    const blend = gradeBlend(Math.max(1e-6, endDistance - startDistance), spline.length);

    const steps = Math.max(1, Math.ceil(length / SAMPLE));
    const points: LanePoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const u = lo + ((hi - lo) * i) / steps;
      const p = spline.pointAt(u, _point);
      const t = spline.tangentAt(u, _tangent);
      const side = right2({ x: t.x, z: t.z });
      const distance = spline.uToDistance(u);
      // Toward each junction's surface under the centreline, as the mesh grades it — see
      // `applyJunctionElevation`.
      const at = { x: p.x, z: p.z };
      let y = gradedY(
        p.y,
        distance,
        startDistance,
        endDistance,
        startJunction ? junctionHeightAt(startJunction, at) : null,
        endJunction ? junctionHeightAt(endJunction, at) : null,
        blend,
      );
      // And tipped with the road where it meets a tilted junction, as the mesh is. See
      // `gradedCrossfall`; `side` is the frame's own right, normalised the same way.
      if (tilted) {
        const right = norm2(side);
        const fall = gradedCrossfall(
          distance,
          startDistance,
          endDistance,
          startJunction ? junctionCrossfall(startJunction, right) : null,
          endJunction ? junctionCrossfall(endJunction, right) : null,
          blend,
        );
        y += fall * lane.lateral;
      }
      points.push({
        x: p.x + side.x * lane.lateral,
        y,
        z: p.z + side.z * lane.lateral,
      });
    }

    return lane.dir === 1 ? points : points.reverse();
  }

  // -------------------------------------------------------------------------
  // Links
  // -------------------------------------------------------------------------

  private bakeMovement(movement: Movement): void {
    const from = this.baked.get(movement.from.id);
    const to = this.baked.get(movement.to.id);
    if (!from || !to) return;

    const junction = this.junctions.get(movement.junctionId);
    if (!junction) return;

    // On the junction's surface, which a tilted junction's is not level. See `JunctionPlane`.
    const points = movement.path.map((p) => ({ x: p.x, y: junctionHeightAt(junction, p), z: p.z }));
    if (points.length < 2) return;

    this.out.links.push({
      id: `${movement.from.id}>${movement.to.id}`,
      from: from.id,
      to: to.id,
      ...withBends(makePath(points)),
      turn: movement.kind,
      // A driver already inside the node crosses nothing on the way out of it,
      // so there is no node to ask. Naming one would put circulating traffic
      // into the queue of vehicles waiting to get in, which is backwards.
      nodeId: movement.priority ? null : junction.id,
      group: movement.priority ? -1 : this.groupFor(junction, movement),
      yield: movement.priority ? 'none' : yieldFor(junction, movement),
      conflicts: [],
      crossings: crossingsUnder(junction, points, measurePath(points)),
    });
  }

  /** A movement inherits the group of the approach it leaves on. */
  private groupFor(junction: Junction, movement: Movement): number {
    const phases = this.phases.get(junction.id);
    if (!phases) return -1;

    const arm = junction.arms.findIndex((a) =>
      this.lanes.entering(junction.id, a).some((m) => m.from.id === movement.from.id),
    );
    return arm >= 0 ? phases[arm] : 0;
  }

  // -------------------------------------------------------------------------

  private attachExits(): void {
    const byId = new Map(this.out.lanes.map((lane) => [lane.id, lane]));
    for (const link of this.out.links) byId.get(link.from)?.exits.push(link.id);
  }

  /**
   * Where links share tarmac with each other, at each node.
   *
   * Baked because it is a property of the geometry: it changes only when the
   * roads do, and the alternative is every vehicle intersecting every path on
   * every frame.
   */
  private findConflicts(): void {
    const byNode = new Map<string, LaneNetworkLink[]>();
    for (const link of this.out.links) {
      if (!link.nodeId) continue;
      const list = byNode.get(link.nodeId);
      if (list) list.push(link);
      else byNode.set(link.nodeId, [link]);
    }

    // Which lanes lead into which, so a merge at a gate can be told from a crossing
    // in the middle. Built once: a lane feeds another when a link runs between them.
    const feeds = new Map<string, Set<string>>();
    for (const link of this.out.links) {
      const to = feeds.get(link.from);
      if (to) to.add(link.to);
      else feeds.set(link.from, new Set([link.to]));
    }

    for (const [nodeId, links] of byNode) {
      for (let i = 0; i < links.length; i++) {
        for (let j = i + 1; j < links.length; j++) {
          const a = links[i];
          const b = links[j];
          const hit = sharedPoint(a, b);
          if (!hit) continue;
          a.conflicts.push({ path: b.id, at: hit.a, other: hit.b });
          b.conflicts.push({ path: a.id, at: hit.b, other: hit.a });
        }
      }

      // And every link against the lanes circulating inside this node, which is
      // the half the sweep over links could not see. A roundabout's entry to an
      // inner lane crosses the outer one on the way, and while a conflict could
      // only name a link that crossing did not exist as far as anything was
      // concerned.
      for (const link of links) {
        for (const lane of this.inside.get(nodeId) ?? []) {
          // A link that starts or ends on this lane meets it by design. That is
          // lane discipline and the priority index's business, not a conflict —
          // calling it one would have every entry yielding to the lane it is
          // joining, which is a stop that never clears.
          if (link.from === lane.id || link.to === lane.id) continue;
          // Nor the lane that *feeds* the one this link joins.
          //
          // That pair shares tarmac at the gate, so the merge sweep finds it — and it
          // is the one merge the priority index already owns: an entering driver is
          // joining a stream, and yielding to the stream is what the give-way rule
          // is. Recording it as a conflict as well makes them yield twice to the same
          // traffic, once as a gap in a stream and once as a point reservation, and
          // measured on a single-lane ring — where nothing crosses, so there is
          // nothing to gain — entries fell from over forty to thirty-five.
          //
          // Every other pairing stays, crossing or merge. Removing merges wholesale
          // was the first attempt and it cost real protection: on a two-lane ring the
          // worst approach went back from 0.44 m to 0.17 m, because an entry shares
          // tarmac with more than just its own feeder.
          if (feeds.get(lane.id)?.has(link.to)) continue;
          const hit = sharedPoint(link, lane);
          if (!hit) continue;
          link.conflicts.push({ path: lane.id, at: hit.a, other: hit.b });
          lane.conflicts.push({ path: link.id, at: hit.b, other: hit.a });
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------

/**
 * What a driver has to satisfy to make one movement.
 *
 * Per movement rather than per node because of the last two cases. Everywhere
 * else the node's control is the whole answer and every arm gets the same one.
 *
 * `none` on a through movement is not "no sign, so look anyway". It is the same
 * `none` a roundabout's circulating traffic carries, and the simulation reads it
 * as *this is the stream others wait for*: `indexPriority` puts such a link into
 * the set others give way to and never into the set that gives way, and `rankOf`
 * settles a tie in its favour. What it does not exempt is driving into somebody
 * — a car halfway out of the forecourt is still there — and that is
 * `pointsFree`, which no sign has ever overruled.
 *
 * ## What a priority junction adds over an uncontrolled one
 *
 * Two things, and neither is "the major road never waits for anything".
 *
 * A driver on the major road turning *across* the opposing major flow gives way
 * to it, exactly as they do at an uncontrolled node, because the thing they are
 * crossing has priority too. Exempting them was the first attempt and it is what
 * a priority junction is not: measured on a trunk road with a filling station,
 * handing the turn `none` left the turners refusing to wait for a gap, stopping
 * in the mouth of the junction anyway when the tarmac ahead was taken, and
 * blocking the through lane behind them — 29% of trunk traffic held against 1%
 * for the same node set to `none`. The control meant to stop the highway
 * queueing made it queue.
 *
 * What it does add is on the *minor* arms: they give way to the major road
 * whatever movement they are making, including straight across, which an
 * uncontrolled node would let them take without asking. That is the difference,
 * and at a tee — where the stem has no through movement to take — the two
 * controls coincide by construction. They still differ on the ground: a
 * priority junction paints no stop line on the road running through it. See
 * `emitCrossings`.
 */
function yieldFor(junction: Junction, movement: Movement): LaneYield {
  if (junction.control === 'signals') return 'signal';
  if (junction.control === 'stop') return 'stop';
  if (junction.control === 'yield') return 'giveway';
  // The minor arm of a priority junction asks on every movement, the through one
  // included. Everyone else — the major road here, and everybody at a node with
  // nothing posted — still looks before crossing, and only carries straight on
  // without asking.
  if (junction.control === 'priority' && !movement.uncontrolled) return 'giveway';
  return movement.kind === 'through' ? 'none' : 'giveway';
}

/**
 * Where a stretch of a lane's `u` range falls in its own distances.
 *
 * `u` is arc length along the spline, so the mapping is proportional; the only
 * subtlety is that a lane running against the spline has its points reversed,
 * so its distances run the other way.
 */
function span(lane: Lane, lo: number, hi: number, length: number): { from: number; to: number } {
  const range = lane.toU - lane.fromU;
  if (range < 1e-9) return { from: 0, to: length };

  const at = (u: number) =>
    (lane.dir === 1 ? (u - lane.fromU) / range : (lane.toU - u) / range) * length;
  const a = at(lo);
  const b = at(hi);
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

/** Nearer than this, two paths are sharing tarmac rather than passing. */
const SHARE_WIDTH = 2.6;
/** Ends left out: paths legitimately meet at a shared gate or destination. */
const SHARE_TRIM = 4;

/**
 * Where two paths become one another's problem, as a distance along each.
 *
 * There are two ways that happens and they want different answers, which is the
 * thing this got wrong for a long time.
 *
 * Paths that **cross** meet at a point, and that point is the conflict: it is
 * the one place their vehicles can be at once. Paths that **run together** —
 * two movements round a roundabout, two lanes merging into one exit — never
 * intersect at all, and the conflict is where the shared run *begins*, because
 * vehicles do not overtake inside a junction and two drivers separated there
 * stay separated along all of it.
 *
 * Answering both with the second rule is what it used to do, and it put the
 * conflict in the wrong place on every crossing in the network. A crossing's
 * shared run starts before the paths meet, so `a` was named early; but the
 * point on `b` paired with it is the foot of a perpendicular, which for two
 * paths crossing at an obtuse angle lands *past* where they meet. Measured on
 * the demo: seventy-five of a hundred and thirty-nine pairs named a point more
 * than three metres from where the paths actually met, the worst by twenty-
 * three, and a pair regularly named a point before the crossing on one path and
 * after it on the other. That is not one place on the ground, and reserving
 * against it defers to nobody — which is what the traffic tests had pinned as
 * "bar one pair the bake mislocates".
 *
 * The ends are excluded from both because paths that leave one lane, or arrive
 * into one, are meant to meet there. Being adjacent at a gate is lane
 * discipline's business, not a conflict — and calling it one would have every
 * junction yielding to itself.
 */
function sharedPoint(a: LanePath, b: LanePath): { a: number; b: number } | null {
  return crossedAt(a, b, spanOf(a), spanOf(b)) ?? mergedAt(a, b, spanOf(a), spanOf(b));
}

/**
 * The stretch of a path a conflict may be named in: everything but its ends.
 *
 * The ends are excluded because paths that leave one lane, or arrive into one, are
 * meant to meet there. Being adjacent at a gate is lane discipline's business, and
 * calling it a conflict would have every junction yielding to itself.
 */
function spanOf(path: LanePath): (d: number) => boolean {
  const length = pathLength(path);
  const trim = Math.min(SHARE_TRIM, length * 0.25);
  return (d: number) => d >= trim && d <= length - trim;
}

/**
 * Where two paths cut across each other, if they do.
 *
 * The first such point along `a`, since a driver has to be separated at the
 * first place their path is taken before they can reach the second.
 */
function crossedAt(
  a: LanePath,
  b: LanePath,
  inA: (d: number) => boolean,
  inB: (d: number) => boolean,
): { a: number; b: number } | null {
  for (let i = 1; i < a.points.length; i++) {
    if (!inA(a.distances[i - 1]) && !inA(a.distances[i])) continue;

    for (let j = 1; j < b.points.length; j++) {
      const hit = segmentsCross(a.points[i - 1], a.points[i], b.points[j - 1], b.points[j]);
      if (!hit) continue;
      const along = lerp(a.distances[i - 1], a.distances[i], hit.t);
      const other = lerp(b.distances[j - 1], b.distances[j], hit.u);
      if (!inA(along) || !inB(other)) continue;
      return { a: along, b: other };
    }
  }
  return null;
}

/** Where two paths that never cross first come close enough to be one lane. */
function mergedAt(
  a: LanePath,
  b: LanePath,
  inA: (d: number) => boolean,
  inB: (d: number) => boolean,
): { a: number; b: number } | null {
  for (let i = 0; i < a.points.length; i++) {
    const along = a.distances[i];
    if (!inA(along)) continue;
    const p = a.points[i];

    for (let j = 1; j < b.points.length; j++) {
      const near = nearestOnSegment(p, b.points[j - 1], b.points[j]);
      if (near.distance > SHARE_WIDTH) continue;
      const other = lerp(b.distances[j - 1], b.distances[j], near.t);
      if (!inB(other)) continue;
      return { a: along, b: other };
    }
  }
  return null;
}

/**
 * Where two segments cross, as a fraction along each, in the ground plane.
 *
 * No lower bound on the angle, which was tried and taken out again. The worry
 * was that two paths merging into one lane end up coincident to a few
 * centimetres, and coincident polylines cross each other at every wobble of the
 * sampling — so a threshold of about nine degrees was meant to keep those in the
 * shared-run case where they belong. It never fired on anything: the conflicts
 * baked from the demo, a signalised crossroads and a roundabout are identical
 * with it and without. What it did do was catch genuinely shallow *crossings* —
 * two turns meeting at eight degrees at a narrow wye — and hand them back to a
 * rule that named a point twenty-three metres out on one path and fourteen the
 * other way on the other. A guard that only ever fires on the case it was not
 * written for is worse than no guard.
 */
function segmentsCross(
  p1: LanePoint,
  p2: LanePoint,
  q1: LanePoint,
  q2: LanePoint,
): { t: number; u: number } | null {
  const rx = p2.x - p1.x;
  const rz = p2.z - p1.z;
  const sx = q2.x - q1.x;
  const sz = q2.z - q1.z;

  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) < 1e-12) return null;

  const dx = q1.x - p1.x;
  const dz = q1.z - p1.z;
  const t = (dx * sz - dz * sx) / denominator;
  const u = (dx * rz - dz * rx) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u };
}

/** Closest point on a segment to `p`, in the ground plane. */
function nearestOnSegment(
  p: LanePoint,
  from: LanePoint,
  to: LanePoint,
): { distance: number; t: number } {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const lengthSq = dx * dx + dz * dz;
  const t =
    lengthSq > 1e-12
      ? Math.min(1, Math.max(0, ((p.x - from.x) * dx + (p.z - from.z) * dz) / lengthSq))
      : 0;
  const ox = p.x - (from.x + dx * t);
  const oz = p.z - (from.z + dz * t);
  // `Math.sqrt` rather than `Math.hypot`: only the first is specified to be
  // correctly rounded, and conflicts baked on one machine have to match those
  // baked on another.
  return { distance: Math.sqrt(ox * ox + oz * oz), t };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Which pedestrian crossings a link drives over.
 *
 * Asked as "does this path lie on that patch of ground", not "does it cross
 * that line". The line version is the obvious one and it misses the two cases
 * that matter most: a link *begins* at its entry gate and *ends* at its exit
 * gate, and both gates are exactly where the crossings are — so the polyline
 * touches those bars without ever passing through them, and a car would drive
 * over the crossing on its own approach having never claimed it.
 *
 * The patch is the painted band: the width of the carriageway, and a couple of
 * metres deep along the road.
 */
/**
 * A path with its bends measured, which every baked lane and link carries.
 *
 * Beside `makePath` rather than inside it: `makePath` is what the *simulation*
 * builds a path with at runtime, from points it already has, and it has no use
 * for a bend list. The bake does, because the bends are what it publishes.
 */
function withBends(path: LanePath): LanePath & { bends: LaneBend[] } {
  return { ...path, bends: measureBends(path.points, path.distances) };
}

function crossingsUnder(
  junction: Junction,
  points: LanePoint[],
  distances: number[],
): LaneCrossing[] {
  const out: LaneCrossing[] = [];
  for (let i = 0; i < junction.arms.length; i++) {
    // An arm with no crossing on it — switched off, or at a node that is a road
    // continuing rather than a junction — has no patch of shared ground, so
    // there is nothing for a driver to claim and nobody to claim it against.
    if (!armCrossed(junction, junction.arms[i])) continue;
    const patch = crossingOn(junction, junction.arms[i]);
    const first = points.findIndex((p) => onCrossing(patch, p));
    if (first < 0) continue;

    out.push({ space: crossingSpace(junction, i), at: distances[first] });
  }
  return out;
}

/** Depth of the painted band along the road, m — the bars plus a margin. */
const CROSSING_DEPTH = 3.4;

/** How far to look either side of the proportional guess, m. */
const ABREAST_WINDOW = 15;

/**
 * Where a point on one lane lies alongside another, and how far across it is.
 *
 * The foot of the perpendicular from `atFrom` onto `to`, found segment by
 * segment, plus the cross-track distance to it. Searched within a window of the
 * caller's guess rather than over the whole lane: a ring lane comes back round
 * to itself, so the globally nearest point on it can be most of a lap away from
 * the one meant.
 *
 * Exact per segment rather than stepped, because the answer is a lane change's
 * starting offset and a driver that begins one a few centimetres out visibly
 * twitches.
 */
function abreast(
  from: LanePath,
  to: LanePath,
  atFrom: number,
  guess: number,
): { at: number; lateral: number } {
  const here = samplePath(from, atFrom).position;
  const lo = Math.max(0, guess - ABREAST_WINDOW);
  const hi = Math.min(pathLength(to), guess + ABREAST_WINDOW);

  let at = guess;
  let best = Infinity;

  for (let i = 0; i < to.points.length - 1; i++) {
    const a = to.points[i];
    const b = to.points[i + 1];
    // Skip segments wholly outside the window.
    if (to.distances[i + 1] < lo || to.distances[i] > hi) continue;

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const run = dx * dx + dz * dz;
    if (run < 1e-12) continue;

    let t = ((here.x - a.x) * dx + (here.z - a.z) * dz) / run;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const gap = (here.x - px) * (here.x - px) + (here.z - pz) * (here.z - pz);
    if (gap >= best) continue;

    best = gap;
    at = to.distances[i] + (to.distances[i + 1] - to.distances[i]) * t;
  }

  at = at < lo ? lo : at > hi ? hi : at;

  // And the cross-track, in the target lane's own frame, signed the way every
  // lateral offset in this project is: positive to the right of travel.
  const seat = samplePath(to, at);
  const ox = here.x - seat.position.x;
  const oz = here.z - seat.position.z;
  return { at, lateral: oz * seat.heading.x - ox * seat.heading.z };
}

function onCrossing(at: ReturnType<typeof crossingOn>, p: LanePoint): boolean {
  const dx = p.x - at.centre.x;
  const dz = p.z - at.centre.z;
  const along = dx * at.inward.x + dz * at.inward.z;
  if (Math.abs(along) > CROSSING_DEPTH * 0.5) return false;
  const across = dx * at.across.x + dz * at.across.z;
  return across > -at.toRight - 0.5 && across < at.toLeft + 0.5;
}

const _point = new Vector3();
const _tangent = new Vector3();

/**
 * Does a neighbouring lane join this one from behind its start?
 *
 * The test that separates the edge of the map from the far side of a merge, and it
 * lived in the traffic simulation until portals were baked. It reads a neighbour's
 * shared range and where that range lands on the lane beside it — geometry, in
 * other words, which is why it belongs on this side.
 */
function joinedFromBeside(lane: LaneNetworkLane): boolean {
  return lane.neighbours.some(
    (n) => n.from < BESIDE_AT_START && alongside(n, n.from) > BESIDE_BEHIND,
  );
}

/** Within this of a lane's start, a neighbour is beside it from the beginning, m. */
const BESIDE_AT_START = 1;
/** And this far along the neighbour is far enough to be a merge, m. */
const BESIDE_BEHIND = 2;
