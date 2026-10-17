import { Vector3 } from 'three';
import type { RoadNetwork } from '../model/RoadNetwork';
import type { RoadSpline } from '../model/RoadSpline';
import { acrossSpans } from '../model/spans';
import {
  blendCrossSections,
  buildCrossSection,
  footwaysOf,
  kerbUVs,
  totalLanes,
  widenProfile,
} from '../model/Profile';
import { angleOf, clamp, dist2, norm2, right2, scale2, wrapAngle, type Vec2 } from '../core/xz';
import { computeCorners, cornerDemands } from './corners';
import { tiltedPlane } from './grade';
import { crossingAlong, CROSSING_CLEARANCE, type PlacedCrossing } from './crossings';
import { findContacts, crossingAngle, type Contact } from './intersect';
import {
  classifyStyle,
  classifyTurn,
  decideControl,
  majorArms,
  turnRuns,
  styleCornerRadius,
  MIN_ARM_SEPARATION,
  type JunctionStyle,
  type TrafficControl,
} from './classify';

/**
 * One road leaving a junction.
 *
 * A spline passing straight through a junction contributes *two* arms, one in
 * each direction; a spline that terminates there contributes one. That is the
 * whole difference between a crossroads and a tee, and it is why the junction
 * builder needs no separate code path for the two.
 */
export interface Arm {
  splineId: string;
  /** Parameter on the spline at the junction centre. */
  u: number;
  /** +1 if the road runs away from the node toward increasing `u`. */
  dir: 1 | -1;
  /**
   * Which pass of this spline through this node the arm belongs to, from 0.
   *
   * Zero for every arm of an ordinary junction, where a spline passes through once. A spline
   * that crosses *itself* passes through twice, and the second pass's two arms are as much a
   * part of the junction as the first's — they are what makes a figure-eight a crossroads
   * rather than a road that happens to touch itself.
   */
  pass: number;
  /** Outward unit heading in plan. */
  heading: Vec2;
  angle: number;
  /** Drivable half-widths at the node, positive distances. */
  carLeft: number;
  carRight: number;
  /**
   * How wide the median is here, m. Zero on an undivided road.
   *
   * Carried because a median wide enough to stand in is a pedestrian refuge,
   * and a refuge is what lets a crossing be walked in two halves instead of
   * one — which is the difference between a stage sized for the whole
   * carriageway and one sized for half of it. See `crossingStaged`.
   */
  median: number;
  /**
   * The road's own across-surface texture coordinate at the kerb line, per side of the arm.
   *
   * Recorded here because the junction's corners have to continue the road's paving mapping, and
   * they have no cross-section of their own to read it from. Taken from the same section the widths
   * above come from, so a corner cannot be laid against a different road than the one it meets.
   */
  kerbULeft: number;
  kerbURight: number;
  /** Outer half-widths including curb and sidewalk. */
  outLeft: number;
  outRight: number;
  /** Distance from the node centre at which the swept road stops. */
  trim: number;
  /** `u` at the trimmed end. */
  trimU: number;
  /**
   * Where the swept road actually ends, taken from the spline at `trimU`.
   *
   * Not `center + heading * trim`. That straight-line projection is only right
   * for a straight road: the sweep follows the curve, so on anything bent the
   * two disagree in both position and orientation — measured at up to 0.36 m
   * and 2° on a normal city street, which opens a wedge-shaped hole between the
   * road and the junction apron that widens toward the kerb.
   */
  gateCenter: Vec2;
  /** Outward heading at the gate, from the spline's tangent at `trimU`. */
  gateHeading: Vec2;
  gateLeft: Vec2;
  gateRight: Vec2;
  lanes: number;
  y: number;
  /** True when the spline ends here rather than passing through. */
  terminal: boolean;
  /** An extra turn lane flared in on the approach to this node, if any. */
  pocket: ArmPocket | null;
  /**
   * Whether traffic on this arm is uncontrolled at this node.
   *
   * Only ever true at a `priority` junction, where it is what makes the control
   * asymmetric: the arms of the road running through are not governed by the
   * node at all — nothing is posted on them, they carry no stop line, and a
   * driver on one neither slows nor looks. Every other arm gives way to them.
   *
   * False everywhere else, including at an uncontrolled node. `none` means
   * nothing is posted for anybody, which still leaves everyone looking; this
   * means nothing is posted *for these arms in particular*, which is a different
   * claim and the only one that lets a highway ignore a petrol station.
   *
   * On the arm rather than worked out again by each reader, because three of
   * them have to agree about it — the paint, the lane bake's yield, and anything
   * that asks the graph what a junction is doing.
   */
  priority: boolean;
  /**
   * Whether a pedestrian crossing is painted across this arm.
   *
   * On unless the user has said otherwise, which is the right default: a
   * signalised junction with no way over it on foot is the unusual case. Read in
   * three places that must agree — the paint, the walk bake and the lane bake —
   * so it lives on the arm rather than being looked up separately in each.
   *
   * Turning one off does not strand anybody. The footways still meet round every
   * corner, so a walker who wants the other side of a crossingless arm goes the
   * long way round the junction, which is what they do in the street.
   */
  crossing: boolean;
}

/**
 * A name for an arm that survives a rebuild.
 *
 * The graph is thrown away and rebuilt on every edit, so `arms[2]` is not a
 * thing a user setting can be pinned to: adding a road to a junction reorders
 * the arms and the setting would silently move to a different one. A spline and
 * a direction is what an arm actually *is* — it is the key the arm map is built
 * with — and it stays the same however the node changes around it.
 */
export const armKey = (arm: Arm): string =>
  arm.pass > 0 ? `${arm.splineId}:${arm.dir}#${arm.pass}` : `${arm.splineId}:${arm.dir}`;

/**
 * A turn pocket: one extra lane on the approach to a junction.
 *
 * Held as a `u` range on the spline rather than as metres from the node, so
 * the evaluator can widen the cross-section without re-deriving where the node
 * was. `side` is which side of the spline centreline gains the lane, which is
 * the side the *approaching* traffic uses — the far side belongs to the traffic
 * leaving, and widening that would add a lane nobody in this direction can
 * reach.
 */
export interface ArmPocket {
  side: 'left' | 'right';
  /** At the gate, where the pocket is at its full extra width. */
  gateU: number;
  /** Where the taper starts: full width from here to the gate. */
  fullU: number;
  /** Where the flare begins, at the base width. */
  farU: number;
}

export interface RoundaboutSizing {
  /** Outer edge of the raised central island, kerb included. */
  islandRadius: number;
  /** Outer edge of the circulating carriageway. */
  outerRadius: number;
  /**
   * How many lanes circulate, painted and driven.
   *
   * One unless the node has been set otherwise. Not derived from the ring's
   * width, which is what it used to be: a roundabout wide enough for two lanes
   * is not necessarily one that *wants* two, and having the number appear on
   * its own as a road happened to get wider is a surprise rather than a
   * feature. A second circulating lane changes how the junction behaves, so it
   * is something the user turns on.
   */
  lanes: number;
}

/**
 * What the user has pinned on a roundabout. Any of these may be left out, in
 * which case that one follows from the approaches.
 */
export interface RoundaboutOverride {
  outer?: number;
  island?: number;
  /** Circulating lanes wanted, at least one. The ring widens to fit them. */
  lanes?: number;
}

export interface Junction {
  id: string;
  center: Vec2;
  y: number;
  arms: Arm[];
  /**
   * Whether a median at this node stops the turns that would cross it.
   *
   * Resolved here rather than read where it is used, because the lane graph is
   * handed a built graph and never sees the build options — and because the
   * pocket planner and the lane graph have to reach the same answer or an
   * approach is widened for a turn that will not exist.
   */
  medianBlocksTurns: boolean;
  /**
   * Whether a signalised node gives its turns across the oncoming traffic a
   * protected lead — see `LaneNetworkNode.leadTicks`. Null leaves it to the
   * bake, which grants one wherever such a turn shares a green with the through
   * movement it crosses. Carried unresolved because the answer needs the
   * phases, and the graph does not have them.
   */
  protectedLeft: boolean | null;
  /**
   * How this node's green is divided between its groups: one weight per group,
   * biggest share to the biggest weight. Null is an even split.
   *
   * Carried unresolved for the same reason `protectedLeft` is — the groups are
   * settled at bake time and the graph does not have them — and as weights
   * rather than seconds because the cycle length is an output of the geometry.
   * See `stagesFor`.
   */
  greenSplit: number[] | null;
  style: JunctionStyle;
  cornerRadius: number;
  control: Exclude<TrafficControl, 'auto'>;
  controlReason: string;
  /** Set only when this node is a roundabout. */
  roundabout: RoundaboutSizing | null;
  /**
   * The rise per metre of a tilted junction's surface along x and z, or absent for a flat one.
   *
   * A tilted junction is a plane through `center` at `y` — see `JunctionPlane` in `grade.ts`, which
   * is what everything that needs a height inside it reads, and `tiltAt` for where one is asked for.
   */
  slope?: Vec2;
}

/** A stretch of spline between two junctions (or spline ends). */
export interface RoadEdge {
  id: string;
  splineId: string;
  /** Full extent between nodes. */
  uStart: number;
  uEnd: number;
  /** Extent actually meshed, after both ends are trimmed back. */
  meshUStart: number;
  meshUEnd: number;
  startJunctionId: string | null;
  endJunctionId: string | null;
  /**
   * Which pass of the spline each end belongs to, from the arm it was built at.
   *
   * A spline id and a direction are not enough to name an arm, and this is the
   * case that proves it: a road crossing itself meets one junction twice, so
   * four of that node's arms carry the same spline id and two of them carry each
   * direction. `Arm.key` has always included the pass for exactly that reason.
   * The lane layer resolves an arm to its edge, and keyed without the pass both
   * of a node's outgoing arms on such a spline resolved to whichever edge was
   * indexed first — so one pass of the crossing was linked to the other pass's
   * road. The junction paved correctly, because paving reads the arms; the ways
   * across it did not, because those read the edges.
   *
   * Recorded here rather than matched on `u` afterwards. The arm is in hand when
   * the edge is built, and the two arms at one node need not share a `u` exactly
   * — they are merged within a millimetre of it — so a later match would be a
   * tolerance where an identity will do.
   */
  startArmPass: number | null;
  endArmPass: number | null;
}

export interface GraphBuildOptions {
  /** Contacts within this distance fuse into a single node. */
  clusterRadius: number;
  /**
   * Nodes whose surface tilts to fit the roads through them rather than lying flat, by node key.
   *
   * Absent for every node by default, because a flat junction is what every junction has always
   * been and the right thing on level ground. Asked for where a junction sits on a slope — see
   * `tiltedPlane` for the plane, and `JunctionPlane` for why. A roundabout stays flat whatever this
   * says: its ring is one level carriageway the whole way round.
   */
  tiltAt?: Set<string>;
  /** Per-node overrides the user has set, keyed by a stable position hash. */
  controlOverrides?: Map<string, TrafficControl>;
  roundabouts?: Set<string>;
  /** Per-node radius overrides, in metres. */
  roundaboutRadii?: Map<string, RoundaboutOverride>;
  /**
   * Arms the user has taken the crossing off, by node key then `armKey`.
   *
   * The absence of an entry means a crossing, so a node nobody has touched, and
   * an arm that appears at one later, both get one without anything having to be
   * written down.
   */
  crossingsOff?: Map<string, Set<string>>;
  /** Flare an extra turn lane onto approaches that need one. Default on. */
  turnPockets?: boolean;
  /**
   * And per node, for the ones that want the other answer.
   *
   * A pocket is worth having where a turn actually queues and is a waste of
   * tarmac where it does not, and that is a fact about the place rather than
   * about the network — the same crossroads is worth flaring on a distributor
   * and not on a housing estate. So `turnPockets` above is the default and this
   * overrides it, node by node, the same way `controlOverrides` overrides the
   * classifier.
   *
   * Absent means "whatever the default says", which is why this is a map of
   * present keys rather than a flag on every node: an author who has never
   * touched a junction has said nothing about it, and a later change to the
   * default should reach them.
   */
  turnPocketsAt?: Map<string, boolean>;
  /**
   * And arms within a node that are not to be flared, by node key then `armKey`.
   *
   * A node-wide answer is the common one and this is the grain under it: a
   * crossroads where the busy road wants its right-turn bay and the quiet
   * street across it does not. Subtractive, and applied after the planner, so
   * an arm nobody has named keeps whatever the planner decided for it — the
   * same shape as `crossingsOff`, and for the same reason.
   */
  turnPocketsOffAt?: Map<string, Set<string>>;
  /**
   * Nodes where a median stops the turns that would cross it, against the
   * network's own default. See `NetworkSettings.medianBlocksTurns`.
   */
  medianBlocksTurnsAt?: Map<string, boolean>;
  /**
   * Per-node protected left, by node key: `true` to give the turns across the
   * oncoming traffic a lead, `false` to deny one, absent to let the bake decide.
   */
  protectedLeftAt?: Map<string, boolean>;
  /**
   * Per-node green split, by node key: one weight per signal group, biggest
   * share to the biggest weight. Absent, or the wrong length for the groups the
   * node turns out to have, means an even split — which is what every junction
   * did before anybody could ask for anything else.
   */
  greenSplitAt?: Map<string, number[]>;
  /**
   * Which arms of a priority junction are its major road, by node key then
   * `armKey`. Absent means the geometry decides — see `majorArms`.
   *
   * The geometry is right nearly always and silently arbitrary in one case that
   * matters: `majorArms` takes the most nearly opposite pair, and on a square
   * crossroads *both* axes are opposite to the same fraction of a degree. It
   * settles that by keeping the first pair it finds, which is the axis holding
   * the lowest-heading arm — a coin toss from the author's seat, and one that
   * flips if the whole junction is rotated. Three arms evenly spread are the
   * same story. This is how to say which road is the main one instead of
   * hoping.
   *
   * Named arms rather than a named road, because a major road is not always one
   * spline: two streets meeting end-on at a side turning are one road through
   * the node and two splines in the model. A set of arms says that; a spline id
   * cannot.
   *
   * Applies only where `control` is `priority`, which is the only control that
   * exempts anybody. Keys naming arms the node no longer has are dropped — a
   * road can be redrawn out of a junction — and a set that empties that way
   * falls back to the geometry rather than leaving the junction with no major
   * road at all, which is a thing a priority junction cannot be.
   *
   * Nothing stops an author naming arms that cross each other. That is not a
   * crash: a junction where the conflicting movements all have priority is an
   * uncontrolled one, which the arbitration already handles, and it is what the
   * author asked for.
   */
  majorArmsAt?: Map<string, Set<string>>;
}

/**
 * The derived layer: junctions and edges computed from the authored splines.
 *
 * Rebuilt wholesale from the network. That is a deliberate simplification for
 * a prototype — the expensive part is meshing, not graph construction, and
 * `MeshCache` is where incremental work actually pays off. Keeping the graph
 * pure and stateless removes a whole class of stale-topology bugs.
 */
export class NetworkGraph {
  junctions: Junction[] = [];
  edges: RoadEdge[] = [];
  /**
   * Crossings the user placed along a road, resolved onto the edges.
   *
   * Derived here, once, for the same reason the arms' crossings are: the paint,
   * the walk network and the lanes all need the same answer about where the
   * bars are, and three derivations of it would be three chances to disagree.
   */
  placedCrossings: PlacedCrossing[] = [];
  /** Stable per-node keys so user overrides survive a rebuild. */
  private nodeKeys = new Map<string, string>();
  /** Occurrence counter, so two nodes on the same splines stay distinguishable. */
  private keyCounts = new Map<string, number>();
  /** Junctions asked to tilt, by id, until their gates are known. See `tilt`. */
  private tilted = new Set<string>();
  /** Every flare, by spline, so the mesh can widen the road along it. */
  private pockets = new Map<string, ArmPocket[]>();

  build(network: RoadNetwork, options: GraphBuildOptions): void {
    this.junctions = [];
    this.edges = [];
    this.placedCrossings = [];
    this.nodeKeys.clear();
    this.keyCounts.clear();
    this.tilted.clear();
    this.pockets.clear();

    const splines = [...network.splines.values()].filter((s) => s.isValid);
    if (splines.length === 0) return;

    const byId = new Map(splines.map((s) => [s.id, s]));
    const contacts = this.filterContacts(findContacts(splines), byId, network);
    const clusters = clusterContacts(contacts, options.clusterRadius);

    for (const cluster of clusters) {
      const junction = this.buildJunction(cluster, byId, network, options);
      if (junction) this.junctions.push(junction);
    }

    this.computeTrims(network);
    this.tilt(byId);
    this.buildEdges(byId);
    this.clampPockets();

    this.pockets.clear();
    for (const junction of this.junctions) {
      for (const arm of junction.arms) {
        if (!arm.pocket) continue;
        const list = this.pockets.get(arm.splineId);
        if (list) list.push(arm.pocket);
        else this.pockets.set(arm.splineId, [arm.pocket]);
      }
    }

    this.placeCrossings(network, byId);
  }

  /**
   * Resolve each authored crossing onto the edge it sits on.
   *
   * Nudged rather than dropped when it lands too near a junction: the user put
   * it somewhere and a crossing that silently disappears because a road was
   * dragged twenty metres is worse than one that shuffles along to the nearest
   * place it fits. It is only dropped when the whole edge is too short to hold
   * one, and then there is nowhere to nudge it to.
   */
  private placeCrossings(network: RoadNetwork, byId: Map<string, RoadSpline>): void {
    for (const [splineId, list] of network.crossings) {
      const spline = byId.get(splineId);
      if (!spline || list.length === 0) continue;

      for (const crossing of list.crossings) {
        const edge = this.edges.find(
          (e) =>
            e.splineId === splineId &&
            crossing.u >= Math.min(e.uStart, e.uEnd) &&
            crossing.u <= Math.max(e.uStart, e.uEnd),
        );
        if (!edge) continue;

        const lo = Math.min(edge.meshUStart, edge.meshUEnd);
        const hi = Math.max(edge.meshUStart, edge.meshUEnd);
        const margin = CROSSING_CLEARANCE / Math.max(spline.length, 1e-6);
        if (hi - lo < margin * 2) continue;

        const u = clamp(crossing.u, lo + margin, hi - margin);
        // Two crossings on top of each other would leave a scrap of pavement
        // between them too short to be a footway, and the walk bake would throw
        // it away along with both crossings' landings. The one that got there
        // first keeps the ground.
        const crowded = this.placedCrossings.some(
          (other) => other.edgeId === edge.id && Math.abs(other.u - u) < margin,
        );
        if (crowded) continue;

        // Nowhere to cross to. A road with no pavement on both sides can be
        // walked over but not *crossed*: the walk network would have no two
        // footway ends to join, and the bars would be paint over a place
        // nobody can stand. Refused here rather than in the bake, so the paint
        // and the walkers make the same decision and the editor can say so.
        if (!crossable(network, splineId, u)) continue;

        const point = spline.pointAt(u, _pt);
        const tangent = norm2(spline.tangentAt(u, _tan));
        // Measured where the crossing ended up rather than where it was asked
        // for: a section change part-way along makes the road a different width,
        // and bars sized off the wrong place run into the pavement or stop short
        // of the kerb.
        const here = carriagewayAt(network, splineId, u);

        this.placedCrossings.push({
          id: crossing.id,
          splineId,
          edgeId: edge.id,
          u,
          signals: crossing.signals,
          at: crossingAlong(
            { x: point.x, z: point.z },
            tangent,
            point.y,
            here.left,
            here.right,
          ),
        });
      }
    }
  }

  /**
   * Drop contacts that cross in plan but not in space, and contacts so shallow
   * they are numerical noise rather than junctions.
   */
  private filterContacts(
    contacts: Contact[],
    byId: Map<string, RoadSpline>,
    network: RoadNetwork,
  ): Contact[] {
    const clearance = network.settings.overpassClearance;
    return contacts.filter((c) => {
      // Vertical separation means a bridge, not an intersection. This is the
      // whole overpass feature: raise one spline and its junctions dissolve.
      if (Math.abs(c.yA - c.yB) > clearance) return false;

      if (c.endA === 'interior' && c.endB === 'interior') {
        const a = byId.get(c.splineA);
        const b = byId.get(c.splineB);
        if (a && b && crossingAngle(a, b, c.uA, c.uB) < MIN_ARM_SEPARATION) return false;
      }
      return true;
    });
  }

  private buildJunction(
    cluster: Contact[],
    byId: Map<string, RoadSpline>,
    network: RoadNetwork,
    options: GraphBuildOptions,
  ): Junction | null {
    const center = centroid(cluster.map((c) => c.point));

    // Collect arms, keyed so a spline passing through a node that hosts several
    // pairwise contacts still yields exactly two arms, not two per contact.
    const armMap = new Map<string, Arm>();

    for (const c of cluster) {
      addArms(armMap, byId.get(c.splineA), c.uA, c.endA, network, options.clusterRadius);
      addArms(armMap, byId.get(c.splineB), c.uB, c.endB, network, options.clusterRadius);
    }

    const arms = withoutStubs([...armMap.values()], byId).sort((a, b) => a.angle - b.angle);
    if (arms.length < 2) return null;

    const y = arms.reduce((sum, a) => sum + a.y, 0) / arms.length;
    const key = nodeKey(arms, this.keyCounts);
    const isRoundabout = options.roundabouts?.has(key) ?? false;

    const noCrossing = options.crossingsOff?.get(key);
    if (noCrossing) for (const arm of arms) arm.crossing = !noCrossing.has(armKey(arm));

    let style = classifyStyle(arms.map((a) => a.angle));
    if (isRoundabout && arms.length >= 3) style = 'roundabout';

    // How many lanes meet here, counted before any pocket is planned. A pocket
    // is something the junction adds *because* it is busy, so counting it as
    // evidence that the junction is busy is circular — and it was enough to tip
    // an ordinary residential crossroads of two single-lane streets from eight
    // lanes to twelve, which signalised every minor junction in a grid.
    const laneTotal = arms.reduce((s, a) => s + a.lanes, 0);
    const maxArmLanes = arms.reduce((m, a) => Math.max(m, a.lanes), 0);

    // Resolved before the pockets, because the planner has to agree with the
    // lane graph about which turns exist: an approach widened for a turn the
    // median forbids is a pocket lane with no exit.
    const blocksTurns =
      options.medianBlocksTurnsAt?.get(key) ?? network.settings.medianBlocksTurns;

    // Pockets before trims: an arm that flares is wider at the node, and the
    // setbacks are measured off those widths.
    const pockets = options.turnPocketsAt?.get(key) ?? options.turnPockets !== false;
    if (style !== 'roundabout' && arms.length >= 3 && pockets) {
      // Planned for every arm first and taken off after, because a pocket
      // widens the arm it is on and `planPocket` reads the widths of its
      // neighbours: deciding an arm's flare while another's is still unsettled
      // is a different answer depending on which order the arms come in.
      for (let i = 0; i < arms.length; i++) {
        arms[i].pocket = planPocket(arms, i, network, blocksTurns);
      }
      const noPocket = options.turnPocketsOffAt?.get(key);
      if (noPocket) for (const arm of arms) if (noPocket.has(armKey(arm))) arm.pocket = null;
      for (const arm of arms) if (arm.pocket) resolveArmWidths(arm, network);
    }
    const roundabout =
      style === 'roundabout' ? sizeRoundabout(arms, options.roundaboutRadii?.get(key)) : null;

    const override = options.controlOverrides?.get(key) ?? 'auto';
    const decided = decideControl(style, arms.length, laneTotal, maxArmLanes);
    const control = override === 'auto' ? decided.control : override;

    // Which arms the control exempts, once there is a control to ask. Only a
    // priority junction has any, and it always has exactly two: the road running
    // through. A two-arm node is not a junction and has nothing to exempt.
    if (control === 'priority' && arms.length >= 3) {
      const named = options.majorArmsAt?.get(key);
      // An authored answer only where it still names something. See `majorArmsAt`.
      const chosen =
        named && arms.some((arm) => named.has(armKey(arm)))
          ? new Set(arms.map((_, i) => i).filter((i) => named.has(armKey(arms[i]))))
          : majorArms(arms.map((a) => a.angle));
      for (let i = 0; i < arms.length; i++) arms[i].priority = chosen.has(i);
    }

    const id = `j${this.junctions.length}`;
    this.nodeKeys.set(id, key);
    if (options.tiltAt?.has(key)) this.tilted.add(id);

    return {
      id,
      center,
      y,
      arms,
      medianBlocksTurns: blocksTurns,
      protectedLeft: options.protectedLeftAt?.get(key) ?? null,
      greenSplit: options.greenSplitAt?.get(key) ?? null,
      style,
      cornerRadius: styleCornerRadius(style, network.settings.junction.cornerRadius),
      control,
      controlReason: override === 'auto' ? decided.reason : `Set manually to ${override}`,
      roundabout,
    };
  }

  /**
   * Tilt every junction asked to, now that its gates are where the trims put them.
   *
   * After the trims because the plane is fitted through the gates, and before the edges because
   * nothing past here reads a junction's height without reading its slope as well.
   */
  private tilt(byId: Map<string, RoadSpline>): void {
    for (const j of this.junctions) {
      if (!this.tilted.has(j.id) || j.roundabout) continue;
      const gates = j.arms.map((arm) => {
        const spline = byId.get(arm.splineId);
        const y = spline ? spline.pointAt(arm.trimU, _pt).y : arm.y;
        return { at: arm.gateCenter, y, through: !arm.terminal };
      });
      const plane = tiltedPlane(j.center, gates);
      if (!plane) continue;
      j.y = plane.y;
      j.slope = plane.slope;
    }
  }

  /** Stable key for a node, for persisting per-node user settings. */
  keyFor(junctionId: string): string {
    return this.nodeKeys.get(junctionId) ?? junctionId;
  }

  // -------------------------------------------------------------------------
  // Trimming
  // -------------------------------------------------------------------------

  /**
   * Work out how far back each arm must stop so the junction surface can take
   * over cleanly.
   *
   * For each pair of neighbouring arms, project where their facing road edges
   * would meet if extended. That corner point is the minimum an arm may
   * approach; add the fillet radius so there is room for the kerb to curve, and
   * the junction clearance for breathing space. An arm takes the largest demand
   * of its two neighbours.
   *
   * Parallel facing edges (the through road of a tee, or any two-arm node)
   * produce no corner at all, which correctly yields zero trim — the road runs
   * straight through instead of being interrupted by a junction blob.
   */
  private computeTrims(network: RoadNetwork): void {
    // Two passes, because how far one node may pull back depends on what the
    // node on the other side of the same road is asking for. Nothing inside the
    // first pass reads a gate, so splitting it changes no answer: corner demands
    // come from `computeCorners(j)`, which reads only its own junction's arms as
    // they were measured at their contact points.
    const want = new Map<Arm, number>();

    for (const j of this.junctions) {
      // Shared with the mesh builder — see `graph/corners.ts` for why these
      // must not be computed independently in the two places.
      const demand = cornerDemands(j, computeCorners(j));
      const clearance = network.settings.junction.clearance;
      const floor = j.style === 'link' || j.style === 'end' ? 0 : 1;

      for (let i = 0; i < j.arms.length; i++) {
        const arm = j.arms[i];
        const spline = network.splines.get(arm.splineId);
        if (!spline) continue;

        // A roundabout replaces the corner geometry entirely: every approach
        // stops on the same circle, a little clear of the circulating lane.
        //
        // The cap on how much road that may eat is measured along the spline
        // *ahead of the node*, in this arm's own direction, rather than as a
        // fraction of the whole of it. The two agree for a node halfway along a
        // spline and disagree by a factor of two for one at its end, where all
        // of the length lies on one side: taking 45% of the total stopped a 26 m
        // stub 11.7 m out, which on a 12 m ring is *inside* the circulating
        // carriageway. A mouth in there is not a mouth — there is no kerb for
        // the ring to be filleted onto, and the boundary between two of them
        // cuts straight across the ring and into the island, which is where a
        // roundabout with a flat side comes from.
        if (j.roundabout) {
          const ahead = arm.dir === 1 ? 1 - arm.u : arm.u;
          const trim = Math.min(
            j.roundabout.outerRadius + ROUNDABOUT_APPROACH,
            spline.length * ahead * 0.9,
          );
          want.set(arm, trim);
          continue;
        }

        // The setback already includes the room the kerb needs to turn; the
        // clearance is only breathing space on top of it.
        let trim = Math.max(demand[i] > 0 ? demand[i] + clearance : 0, floor);
        // Never eat more than a third of the spline from one node, or two
        // junctions on a short link will consume the road between them.
        trim = Math.min(trim, spline.length * 0.33);

        want.set(arm, trim);
      }
    }

    this.shareCrowdedRoad(network, want);

    for (const j of this.junctions) {
      for (const arm of j.arms) {
        const spline = network.splines.get(arm.splineId);
        if (!spline) continue;
        this.setGate(arm, spline, want.get(arm) ?? 0, network);
      }
    }
  }

  /**
   * Stop two nodes on one road from eating the road between them.
   *
   * The third-of-a-spline cap above is measured against the whole spline, which
   * is the wrong thing to measure when the constraint is a neighbour: a road
   * three hundred metres long may still have two crossings thirty metres apart,
   * and each node is well inside its third while together they take the lot.
   * When they do, `buildEdges` finds an inverted range and drops the edge — the
   * right thing to draw, since the junctions now abut — and the arm on each side
   * of the vanished edge is left in its junction's arm list attached to no road.
   * The lane layer then resolves it to nothing: no lane arrives along it, none
   * leaves, and every movement that would have used it is silently not made. A
   * fully paved four-way where traffic drives in from one road and is deleted at
   * the stop line.
   *
   * So the road between two nodes is shared rather than raced for. Each asks for
   * what its corners want; if the two together would leave less than a usable
   * link, both are scaled back in proportion, which keeps a tight corner tight
   * instead of pinching it because a big one happens to be nearby.
   *
   * A radius was always a request rather than a promise — see `cornerReach`,
   * which fits the arc to the room there is and names two junctions crowding
   * each other as one of the reasons there is less of it. This is the same
   * bargain, made one step earlier, where the road can still be saved.
   */
  private shareCrowdedRoad(network: RoadNetwork, want: Map<Arm, number>): void {
    // Every node on each spline, in order along it, with the arm that leaves it
    // in each direction. The same walk `buildEdges` does, for the same reason:
    // consecutive nodes are exactly the pairs that share a stretch of road.
    const bySpline = new Map<string, { u: number; forward?: Arm; backward?: Arm }[]>();

    for (const j of this.junctions) {
      for (const arm of j.arms) {
        let list = bySpline.get(arm.splineId);
        if (!list) {
          list = [];
          bySpline.set(arm.splineId, list);
        }
        let node = list.find((n) => Math.abs(n.u - arm.u) < 1e-9);
        if (!node) {
          node = { u: arm.u };
          list.push(node);
        }
        if (arm.dir === 1) node.forward = arm;
        else node.backward = arm;
      }
    }

    for (const [splineId, nodes] of bySpline) {
      const spline = network.splines.get(splineId);
      if (!spline || nodes.length < 2) continue;
      nodes.sort((a, b) => a.u - b.u);

      for (let i = 0; i < nodes.length - 1; i++) {
        const from = nodes[i].forward;
        const to = nodes[i + 1].backward;
        if (!from || !to) continue;

        const span = (nodes[i + 1].u - nodes[i].u) * spline.length;
        // What has to survive. Normally a full link; where the two nodes are
        // closer together than that, half of whatever there is — a short road is
        // better than none, and there is no length at which none is the answer.
        const link = Math.min(MIN_LINK_LENGTH, span * 0.5);
        const room = Math.max(0, span - link);

        const asked = (want.get(from) ?? 0) + (want.get(to) ?? 0);
        if (asked <= room || asked <= 0) continue;

        const scale = room / asked;
        want.set(from, (want.get(from) ?? 0) * scale);
        want.set(to, (want.get(to) ?? 0) * scale);
      }
    }
  }

  /**
   * Record where an arm's road stops, resolved against the real curve.
   *
   * Shared by the corner and roundabout paths so neither can drift back to a
   * straight-line approximation of a curved approach.
   */
  private setGate(arm: Arm, spline: RoadSpline, trim: number, network: RoadNetwork): void {
    arm.trim = trim;
    const du = spline.distanceToU(trim);
    arm.trimU = clamp(arm.dir === 1 ? arm.u + du : arm.u - du, 0, 1);

    // Now that the gate is known, re-measure the arm there. Everything below and everything the
    // junction builder reads is about meeting the road, and the road at the gate is whatever the
    // cross-section says at `trimU`.
    resolveArmWidths(arm, network);

    const p = spline.pointAt(arm.trimU, _pt);
    const t = spline.tangentAt(arm.trimU, _tan);
    const heading = norm2({ x: t.x * arm.dir, z: t.z * arm.dir });
    const r = right2(heading);

    arm.gateCenter = { x: p.x, z: p.z };
    arm.gateHeading = heading;
    arm.gateLeft = { x: p.x - r.x * arm.carLeft, z: p.z - r.z * arm.carLeft };
    arm.gateRight = { x: p.x + r.x * arm.carRight, z: p.z + r.z * arm.carRight };

    if (arm.pocket) {
      // Measured back along the approach from the gate, which is where the
      // pocket is open to its full width.
      arm.pocket.gateU = arm.trimU;
      arm.pocket.fullU = clamp(arm.trimU + arm.dir * spline.distanceToU(POCKET_LENGTH), 0, 1);
      arm.pocket.farU = clamp(
        arm.trimU + arm.dir * spline.distanceToU(POCKET_LENGTH + POCKET_TAPER),
        0,
        1,
      );
    }
  }

  /**
   * Keep each flare inside the stretch of road that carries it.
   *
   * Two junctions close together would otherwise each flare past the other's
   * gate and the two would fight over the same metres. Compressed rather than
   * dropped: the arm is already built wide to match its gate, so removing the
   * flare here would leave a step where the taper should be.
   */
  private clampPockets(): void {
    for (const junction of this.junctions) {
      for (const arm of junction.arms) {
        if (!arm.pocket) continue;
        // The pass as well as the direction — see `RoadEdge.startArmPass`. A road
        // crossing itself has two arms per direction at the one node, and
        // clamping a flare into the other pass's edge puts it on the wrong
        // stretch of road entirely.
        const edge = this.edges.find(
          (e) =>
            e.splineId === arm.splineId &&
            (arm.dir === 1 ? e.startJunctionId : e.endJunctionId) === junction.id &&
            (arm.dir === 1 ? e.startArmPass : e.endArmPass) === arm.pass,
        );
        if (!edge) continue;

        const lo = Math.min(edge.meshUStart, edge.meshUEnd);
        const hi = Math.max(edge.meshUStart, edge.meshUEnd);
        arm.pocket.farU = clamp(arm.pocket.farU, lo, hi);

        // Re-derive the full-width run as a share of whatever room is left,
        // rather than clamping it separately. Clamping both independently lets
        // them meet on a short edge, which collapses the taper to nothing — and
        // a flare that never eases out arrives at the far junction a whole lane
        // wider than that node was built for, stepping at its gate.
        arm.pocket.fullU =
          arm.pocket.gateU + (arm.pocket.farU - arm.pocket.gateU) * POCKET_FULL_SHARE;
      }
    }
  }

  /** Flares on a spline, for widening the cross-section as the road approaches. */
  pocketsOn(splineId: string): ArmPocket[] {
    return this.pockets.get(splineId) ?? [];
  }

  // -------------------------------------------------------------------------
  // Edges
  // -------------------------------------------------------------------------

  private buildEdges(byId: Map<string, RoadSpline>): void {
    interface NodeOnSpline {
      u: number;
      junctionId: string;
      /** Arm continuing toward increasing u, if any. */
      forward: Arm | null;
      /** Arm continuing toward decreasing u, if any. */
      backward: Arm | null;
    }

    const bySpline = new Map<string, NodeOnSpline[]>();
    for (const j of this.junctions) {
      for (const arm of j.arms) {
        let list = bySpline.get(arm.splineId);
        if (!list) {
          list = [];
          bySpline.set(arm.splineId, list);
        }
        // Matched on `u` as well as the node, which matters in exactly one
        // case: a road that closes into a loop meets itself, so both of the
        // seam's arms belong to one junction — but at opposite ends of the
        // spline, u = 0 and u = 1. Keyed by the node alone they merged into a
        // single boundary, and the edge came out attached at one end and open
        // at the other. Nothing then linked the lanes round the seam, so a loop
        // was a road traffic drained off rather than circulated on. At every
        // other node the two arms share a `u` and still merge.
        let node = list.find((n) => n.junctionId === j.id && Math.abs(n.u - arm.u) < 1e-3);
        if (!node) {
          node = { u: arm.u, junctionId: j.id, forward: null, backward: null };
          list.push(node);
        }
        if (arm.dir === 1) node.forward = arm;
        else node.backward = arm;
      }
    }

    let counter = 0;
    for (const spline of byId.values()) {
      const nodes = (bySpline.get(spline.id) ?? []).slice().sort((a, b) => a.u - b.u);

      // Boundaries in u: spline start, each node, spline end.
      const marks: { u: number; node: NodeOnSpline | null }[] = [{ u: 0, node: null }];
      for (const n of nodes) {
        if (n.u > 1e-4 && n.u < 1 - 1e-4) marks.push({ u: n.u, node: n });
        else if (n.u <= 1e-4) marks[0].node = n;
      }
      const endNode = nodes.find((n) => n.u >= 1 - 1e-4) ?? null;
      marks.push({ u: 1, node: endNode });

      for (let i = 0; i < marks.length - 1; i++) {
        const from = marks[i];
        const to = marks[i + 1];

        // Leaving `from`: use the arm heading away from it toward increasing u.
        const meshUStart = from.node?.forward?.trimU ?? from.u;
        const meshUEnd = to.node?.backward?.trimU ?? to.u;

        // A stub that never got out of the road it meets is not an arm, and so the node has nothing
        // facing this way: the road here is inside that junction. See `withoutStubs`.
        if ((to.node && to.u > 1e-4 && !to.node.backward) || (from.node && from.u < 1 - 1e-4 && !from.node.forward)) {
          continue;
        }

        // Two junctions close enough that their trims overlap leave no road
        // between them. Emitting an inverted range would flip the sweep
        // inside out, so drop the edge and let the junctions abut.
        if (meshUEnd - meshUStart <= 1e-4) continue;

        this.edges.push({
          id: `e${counter++}`,
          splineId: spline.id,
          uStart: from.u,
          uEnd: to.u,
          meshUStart,
          meshUEnd,
          startJunctionId: from.node?.junctionId ?? null,
          endJunctionId: to.node?.junctionId ?? null,
          startArmPass: from.node?.forward?.pass ?? null,
          endArmPass: to.node?.backward?.pass ?? null,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function addArms(
  map: Map<string, Arm>,
  spline: RoadSpline | undefined,
  u: number,
  end: Contact['endA'],
  network: RoadNetwork,
  clusterRadius: number,
): void {
  if (!spline) return;

  const dirs: (1 | -1)[] =
    end === 'interior' ? [1, -1] : end === 'start' ? [1] : [-1];

  for (const dir of dirs) {
    // One arm per *pass* of the spline through this node.
    //
    // Two things have to be true at once, and keying on the spline and direction alone only
    // managed the first. A spline crossing two other roads inside the cluster radius passes
    // through once and must yield two arms rather than two per contact — that is what the old
    // key was for. And a spline crossing *itself* passes through twice and must yield four:
    // the far branch of a figure-eight is a real arm, and dropping it left a four-way crossing
    // reported as two arms at one `u`, which is a road continuing. No junction was paved.
    //
    // What separates the two is distance along the spline. Contacts belonging to one pass are
    // within the radius that clustered them in the first place; the two passes of a
    // self-crossing are the length of a loop apart. Measured in metres rather than in `u`,
    // because `u` is not a distance: two contacts a metre apart on a long road differ in `u`
    // by less than on a short one, and a tolerance in `u` would call them one pass on one road
    // and two on the other.
    const passes = [...map.values()].filter((a) => a.splineId === spline.id && a.dir === dir);
    const samePass = passes.some(
      (a) => Math.abs(a.u - u) * spline.length <= clusterRadius * SAME_PASS_RADII,
    );
    if (samePass) continue;

    const arm = makeArm(spline, u, dir, end !== 'interior', network);
    arm.pass = passes.length;
    map.set(armKey(arm), arm);
  }
}

/**
 * The arms that are roads, leaving out any that stop before they are out of the road they meet.
 *
 * A spline drawn a little past the road it joins — its end overshooting the other road's centreline
 * by a couple of metres, further than the cluster radius gathers in — crosses that road and so is
 * given an arm each way, and the one pointing at its own end is a road of two metres that never gets
 * out from under the other one. On the city map that was three junctions: each a tee reported as a
 * crossroads, with a fourth arm whose road was trimmed away to nothing. There was nothing to pave on
 * that side, so the two corners either side of it were never built and the through road lost its
 * pavement across the whole junction.
 *
 * So an arm is dropped when its road ends inside the widest of the other roads at the node — the
 * outer edge of its footway, measured from that road's centreline. A road that does get out, however
 * briefly, is still an arm, and the edge the stub would have been is not built either: see
 * `buildEdges`.
 */
function withoutStubs(arms: Arm[], byId: Map<string, RoadSpline>): Arm[] {
  const reach = (arm: Arm): number => {
    const spline = byId.get(arm.splineId);
    return spline ? (arm.dir === 1 ? 1 - arm.u : arm.u) * spline.length : Infinity;
  };
  // The other roads are every other pass through the node, which is usually another spline and is
  // the same one where a road crosses itself — a loop whose start overshoots its own middle.
  const samePass = (a: Arm, b: Arm): boolean => {
    if (a.splineId !== b.splineId) return false;
    const spline = byId.get(a.splineId);
    return !spline || Math.abs(a.u - b.u) * spline.length < 1;
  };
  const kept = arms.filter((arm) => {
    let widest = 0;
    for (const other of arms) {
      if (samePass(arm, other)) continue;
      widest = Math.max(widest, Math.abs(other.outLeft), Math.abs(other.outRight));
    }
    return reach(arm) > widest;
  });
  return kept.length >= 2 ? kept : arms;
}

function makeArm(
  spline: RoadSpline,
  u: number,
  dir: 1 | -1,
  terminal: boolean,
  network: RoadNetwork,
): Arm {
  const tangent = spline.tangentAt(u, _tan);
  const heading = norm2({ x: tangent.x * dir, z: tangent.z * dir });

  const arm: Arm = {
    splineId: spline.id,
    u,
    dir,
    // Overwritten by `addArms`, which is the only thing that knows how many passes it has
    // already seen. Zero here so an arm built anywhere else is a first pass, which it is.
    pass: 0,
    heading,
    angle: angleOf(heading),
    carLeft: 0,
    median: 0,
    kerbULeft: 0,
    kerbURight: 0,
    carRight: 0,
    outLeft: 0,
    outRight: 0,
    trim: 0,
    trimU: u,
    // Filled in by the trim pass, once the setback is known.
    gateCenter: { x: 0, z: 0 },
    gateHeading: heading,
    gateLeft: { x: 0, z: 0 },
    gateRight: { x: 0, z: 0 },
    lanes: 0,
    y: spline.pointAt(u, _pt).y,
    terminal,
    pocket: null,
    priority: false,
    crossing: true,
  };
  resolveArmWidths(arm, network);
  return arm;
}

/**
 * Measure how wide the arm is where it meets the node.
 *
 * Separate from `makeArm` because it has to run twice: the pocket decision
 * needs the arms to exist before it can see what turns they have to serve, and
 * an arm that gains a pocket is then wider than it was when that was decided.
 * Nothing in the decision depends on width, so the second pass cannot change
 * the answer.
 */
function resolveArmWidths(arm: Arm, network: RoadNetwork): void {
  // Read at `trimU`, not at `u`: the junction has to be the width of the road **where the road
  // actually stops**, and that is up to a third of the spline away from the node. Anything that
  // changes the cross-section in between — which is what splitting a road near a junction and
  // widening one half does — made the two disagree by the whole difference. Measured on a tee with
  // a boundary at the node: the apron met a 12.45 m half-width road with a 7.45 m edge and the
  // corner footway landed 7 m inside the pavement it was meant to continue.
  //
  // `trimU` starts life equal to `u`, so the passes that run before the trim is known read the node
  // exactly as they used to — the trim is decided from the node widths, and only the geometry that
  // has to meet the road is re-resolved once the gate is known. See `setGate`.
  // Blended across a section boundary, the same way the sweep blends it, and for the same reason
  // as reading at `trimU` in the first place: the gate has to be the road. Taking the span's own
  // profile instead put the junction at the *new* section's full width the moment the gate crossed
  // the boundary, while the road there was still most of the way through easing into it — the same
  // several metres of disagreement in the other direction.
  //
  // A pocket is fully open at the gate, so both ends of the blend see the widened road.
  const flared = (id: string) => {
    const profile = network.profile(id);
    return buildCrossSection(arm.pocket ? widenProfile(profile, arm.pocket.side, 1) : profile);
  };
  const section = acrossSpans(network, arm.splineId, arm.trimU, flared, blendCrossSections);

  // Lane count is a count and does not ease: it is read from the span in force, which is what the
  // paint does at the same boundary for the same reason.
  const base = network.profileAt(arm.splineId, arm.trimU);
  const profile = arm.pocket ? widenProfile(base, arm.pocket.side, 1) : base;

  // The spline's own left/right swap when the arm points backward along it.
  arm.carLeft = arm.dir === 1 ? -section.carriagewayLeft : section.carriagewayRight;
  arm.carRight = arm.dir === 1 ? section.carriagewayRight : -section.carriagewayLeft;
  arm.outLeft = arm.dir === 1 ? -section.edgeLeft : section.edgeRight;
  arm.outRight = arm.dir === 1 ? section.edgeRight : -section.edgeLeft;

  // The paving mapping at each kerb line, swapped with the rest when the arm runs backwards along
  // its spline. Not a width — a texture coordinate, and the sign convention is the section's own:
  // it counts up from the spline's left edge, so it is *not* symmetric about the centreline.
  const kerb = kerbUVs(section);
  arm.kerbULeft = arm.dir === 1 ? kerb.left : kerb.right;
  arm.kerbURight = arm.dir === 1 ? kerb.right : kerb.left;
  arm.lanes = Math.round(totalLanes(profile));
  arm.median = Math.max(0, profile.medianWidth);
}

/**
 * Half-widths of the drivable road at a point, as an arm running with the
 * spline would measure them.
 *
 * The same two numbers `resolveArmWidths` puts on an arm, for somewhere that is
 * not an arm. Sharing the sense of "left" and "right" with the arms is what lets
 * a placed crossing be described by the same `Crossing` the junction ones are,
 * and read by the same code.
 */
export function carriagewayAt(
  network: RoadNetwork,
  splineId: string,
  u: number,
): { left: number; right: number } {
  const section = buildCrossSection(network.profileAt(splineId, u));
  return { left: -section.carriagewayLeft, right: section.carriagewayRight };
}

/** Whether a point on a road has a pavement on both sides to cross between. */
export function crossable(network: RoadNetwork, splineId: string, u: number): boolean {
  const sides = footwaysOf(buildCrossSection(network.profileAt(splineId, u)));
  return sides.some((f) => f.side === 'left') && sides.some((f) => f.side === 'right');
}

/**
 * Group contacts that describe the same physical place.
 *
 * Three splines meeting at a point produce three pairwise contacts at the same
 * spot; without clustering that would become three separate two-arm nodes
 * instead of one three-arm junction.
 */
function clusterContacts(contacts: Contact[], radius: number): Contact[][] {
  const clusters: { center: Vec2; items: Contact[] }[] = [];

  for (const c of contacts) {
    let target = clusters.find((cl) => dist2(cl.center, c.point) <= radius);
    if (!target) {
      target = { center: { ...c.point }, items: [] };
      clusters.push(target);
    }
    target.items.push(c);
    target.center = centroid(target.items.map((i) => i.point));
  }

  return clusters.map((c) => c.items);
}

function centroid(points: Vec2[]): Vec2 {
  let x = 0;
  let z = 0;
  for (const p of points) {
    x += p.x;
    z += p.z;
  }
  return { x: x / points.length, z: z / points.length };
}

/**
 * Straight run between an approach's gate and the circulating carriageway.
 *
 * This is also the room the entry splay has to turn in: the kerb has to get
 * from the approach's edge onto the ring, and doing that in a metre and a half
 * forces a radius tight enough that the footway offset folds against it.
 */
export const ROUNDABOUT_APPROACH = 3;

/**
 * The shortest stretch of road between two nodes worth keeping, m.
 *
 * Shorter than this and no vehicle can be on it: a car is around four and a
 * half metres, so a link of six holds one and nothing else. Below a metre the
 * lane layer will not bake a lane at all, and at zero `buildEdges` drops the
 * edge and strands the arms either side of it. Six is therefore the point at
 * which a link stops being a road and starts being a gap between two junctions
 * that ought to have been one.
 *
 * It is a floor on what `shareCrowdedRoad` leaves, not a promise: two contacts
 * closer together than six metres cannot have six metres between their gates,
 * and there half the span is left instead.
 */
export const MIN_LINK_LENGTH = 6;

/** Full-width run of a turn pocket, measured back from the gate. */
export const POCKET_LENGTH = 22;
/** Flare from the base width up to the pocket, beyond the full-width run. */
export const POCKET_TAPER = 18;
/** Share of a pocket's total length that is at full width, kept when compressed. */
const POCKET_FULL_SHARE = POCKET_LENGTH / (POCKET_LENGTH + POCKET_TAPER);

/**
 * Decide whether an approach flares into a turn pocket.
 *
 * A pocket is worth adding exactly when the approach has fewer lanes than it
 * has *kinds* of movement to serve, because that is when the lane assignment
 * has to make a turn share with the traffic going straight on. One extra lane
 * is enough to break the worst of it; a second would need turning volumes to
 * justify, which nothing here knows.
 *
 * The side is the approaching traffic's own half of the road. Widening it adds
 * a lane at the outer edge, and the lane assignment then hands the lane nearest
 * the centreline to the sharpest turn — so the pocket ends up serving the turn
 * even though the tarmac was added on the far side of the approach. Widening
 * the *other* half would add a lane only the opposing traffic could reach.
 *
 * Uses each arm's node heading rather than its gate heading, which is not
 * resolved yet. The two differ by a couple of degrees on a bend — enough to
 * matter only for a turn sitting exactly on a classification boundary, where
 * either answer is defensible.
 */
function planPocket(
  arms: Arm[],
  index: number,
  network: RoadNetwork,
  blocksTurns: boolean,
): ArmPocket | null {
  const arm = arms[index];
  const side = pocketSide(arm.dir, network.settings.drivingSide);
  const profile = network.profileAt(arm.splineId, arm.u);
  const approachLanes = side === 'left' ? profile.lanesLeft : profile.lanesRight;
  if (approachLanes < 1) return null;

  const arrival = angleOf(scale2(arm.heading, -1));
  const destinations = arms
    .filter((_, j) => j !== index)
    .map((other) => {
      const turn = wrapAngle(angleOf(other.heading) - arrival);
      return {
        other,
        turn,
        kind: classifyTurn(turn),
        weight: network.profileAt(other.splineId, other.u).weight,
      };
    })
    .filter((d) => d.kind !== 'uturn')
    // The same rule the lane graph will apply when it hands out destinations.
    // Without it the two disagree, and the disagreement is a lane: an approach
    // widened for a turn that then does not exist is a pocket with no exit,
    // which the bake reads as somewhere traffic leaves the network and turns
    // into a portal in the middle of a road.
    .filter((d) => !blocksTurns || !crossesAMedian(arms, arm, d.other, d.turn, network));

  // Sorted from the centreline side outward, the way the lane assignment sorts
  // them, because a run is *consecutive* destinations of one kind: unsorted, a
  // node whose arms happen to alternate would be read as more runs than it has
  // kinds. With the U-turns dropped the sort leaves the lefts, the straight-ons
  // and the rights in three blocks, so with every road weighted alike this is
  // the distinct-kind count it always was.
  const sign = network.settings.drivingSide === 'right' ? 1 : -1;
  destinations.sort((a, b) => sign * (a.turn - b.turn));

  // The same grouping the lane assignment will do, so the two cannot disagree
  // about how many lanes this approach needs: a run the assignment would fold
  // into its neighbour is not a run worth widening the road for.
  const runs = turnRuns(
    destinations.map((d) => d.kind),
    destinations.map((d) => d.weight),
  );
  if (runs.length <= approachLanes) return null;

  return { side, gateU: arm.u, fullU: arm.u, farU: arm.u };
}

/**
 * Which half of the road the traffic approaching along this arm uses.
 *
 * An arm's heading points away from its node, so the traffic arriving on it
 * runs the other way down the spline — and which side of the centreline that
 * is depends on the driving side.
 */
function pocketSide(dir: 1 | -1, drivingSide: 'left' | 'right'): 'left' | 'right' {
  return (dir === 1) === (drivingSide === 'right') ? 'left' : 'right';
}

/** Share of the ring the entry mouths may take between them. */
const MOUTH_SHARE = 0.55;

/**
 * Narrowest circulating carriageway, in metres.
 *
 * One lane, and the floor a pinned island radius is held above: past it the
 * island touches the outer kerb and the ring stops being a ring.
 */
export const MIN_RING_WIDTH = 4;

/** Smallest island. Below this it is a painted spot, not a raised centre. */
export const MIN_ISLAND_RADIUS = 1.5;

/**
 * Total angle the approaches cut out of a ring of radius `r`.
 *
 * An edge line running `s` from the centre crosses a circle of radius `r` at
 * `asin(s / r)` off the arm's axis, so each approach opens `asin(left/r) +
 * asin(right/r)` of ring — before its entry kerbs claim any more.
 */
function mouthAngleSum(arms: Arm[], r: number): number {
  let sum = 0;
  for (const a of arms) {
    sum += Math.asin(clamp(a.carLeft / r, 0, 1)) + Math.asin(clamp(a.carRight / r, 0, 1));
  }
  return sum;
}

/**
 * Choose a roundabout's radii from the roads that meet it.
 *
 * The binding constraint is circumference, not width. Sized on width alone a
 * four-way of boulevards comes out as a rounded square: the mouths swallow the
 * whole circle, the entry kerbs get squeezed to nothing between them, and no
 * ring is left to circulate on. So the ring is grown until the openings take no
 * more than `MOUTH_SHARE` of it, which leaves the rest for the kerbed noses
 * between entries. Narrow streets already satisfy that at the minimum size, so
 * they stay small — the rule only bites where it needs to.
 *
 * The island then falls out of the outer radius and the carriageway width,
 * which means enlarging a roundabout enlarges its *island* and leaves the ring
 * as wide as it was. That is the right way round: how many lanes circulate is a
 * property of the roads meeting here, not of how big the roundabout is.
 */
/** How wide a circulating lane is drawn, when the ring is sized to hold them. */
export const CIRCULATING_LANE_WIDTH = 4.2;
/** And the narrowest one still worth calling a lane, when room is short. */
export const MIN_CIRCULATING_LANE = 3.2;

/**
 * Outer radius a roundabout needs per circulating lane, m.
 *
 * A second lane is not free: a driver on the inside has to find room to come
 * out again before their exit, and the room is the arc between one arm and the
 * next. On a small ring there is not enough of it, and the inner lane fills up
 * with drivers who cannot leave — measured on a four-arm ring at a middling
 * density, twenty metres of outer radius gave a quarter of the throughput of
 * the same junction circulating in one lane, and everything crawled. At
 * twenty-two it was half again *better* than one lane, and it stays better all
 * the way up.
 *
 * So a roundabout asked for two lanes is grown to a size where two lanes work,
 * which is the honest answer to the request: a two-lane roundabout is a big
 * roundabout, and the alternative is quietly building one that seizes up.
 */
export const RADIUS_PER_CIRCULATING_LANE = 11;

/**
 * How many lanes circulate.
 *
 * A read of what `sizeRoundabout` settled on, kept as a function because two
 * things need the answer — the markings and the lane graph — and a ring whose
 * stripes say two lanes while its lanes say one is a roundabout with traffic
 * driving along the dashed line. It was a derivation from the ring's width
 * once; it is a stored number now, and this is the one place either caller
 * reads it from.
 */
export function circulatingLanes(sizing: RoundaboutSizing): number {
  return Math.max(1, sizing.lanes);
}

export function sizeRoundabout(arms: Arm[], override?: RoundaboutOverride): RoundaboutSizing {
  const widths = arms.map((a) => a.carLeft + a.carRight);
  const widest = Math.max(...widths);

  // Circulating carriageway, scaled off the widest approach. Deliberately
  // narrower than the approach — traffic on a roundabout runs in fewer lanes
  // than the roads feeding it — which also leaves the island large enough to
  // read as an island rather than a bollard.
  //
  // Asking for more than one circulating lane widens it to fit them, rather
  // than the other way round. Reading the lane count off the width was the
  // arrangement before, and it meant the answer to "how many lanes does this
  // roundabout have" was a rounding of something nobody set directly: widen a
  // road two metres and a second lane appears on a junction a hundred metres
  // away. This way round the user says how many, and the geometry follows.
  // Guarded rather than trusted: this arrives from a slider and from save
  // files, and a NaN here does not stay here — it goes into the ring width and
  // out through every radius the junction has.
  const asked = override?.lanes ?? 1;
  const lanes = Number.isFinite(asked) ? Math.max(1, Math.round(asked)) : 1;
  const ringWidth = Math.max(clamp(widest * 0.4, 4.5, 8), lanes * CIRCULATING_LANE_WIDTH);

  // Smallest ring the entries fit on, by bisection — the sum falls monotonically
  // with radius, so there is exactly one crossing to find. A second circulating
  // lane raises the floor as well as widening the ring; see the constant.
  const limit = Math.PI * 2 * MOUTH_SHARE;
  let floor = Math.max(12, widest * 0.85, lanes * RADIUS_PER_CIRCULATING_LANE);
  if (mouthAngleSum(arms, floor) > limit) {
    let lo = floor;
    let hi = Math.max(floor, 200);
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (mouthAngleSum(arms, mid) > limit) lo = mid;
      else hi = mid;
    }
    floor = hi;
  }

  // The floor is not negotiable even when the user pins a radius: below it the
  // entries overlap on the ring and the outline crosses itself. An override can
  // only make a roundabout larger than its approaches require.
  const outer = Math.max(override?.outer ?? 0, floor);

  // The island is free of that constraint — nothing about the entries depends
  // on it — so a pinned value is honoured all the way down, held only clear of
  // the outer kerb so a carriageway survives between the two.
  const islandCeiling = outer - MIN_RING_WIDTH;
  const island =
    override?.island === undefined
      ? Math.max(MIN_ISLAND_RADIUS, Math.min(outer - ringWidth, islandCeiling))
      : clamp(override.island, MIN_ISLAND_RADIUS, islandCeiling);

  // What the ring ended up able to hold, which is not always what was asked
  // for: a pinned island can leave less carriageway than the lanes need, and
  // painting three lanes onto two lanes' worth of tarmac is worse than
  // quietly giving one of them up.
  const room = Math.max(1, Math.floor((outer - island) / MIN_CIRCULATING_LANE));
  return { islandRadius: island, outerRadius: outer, lanes: Math.min(lanes, room) };
}

/**
 * Identity for a node, used to persist the settings a user attaches to it.
 *
 * Keyed by *which splines meet here*, not by where that happens. A position
 * hash looks simpler and quietly loses the user's work: drag a road far enough
 * and the junction moves, its key changes, and the roundabout you switched on
 * reverts to a crossroads with no indication why. The set of participating
 * splines survives any amount of dragging and only changes when the topology
 * genuinely does.
 *
 * Two nodes can still share a spline set — a road crossing another twice, or a
 * spline looping back through itself — so identical keys are disambiguated by
 * an occurrence counter. Ordering is by the sorted spline ids, which is stable
 * across rebuilds.
 */
/**
 * How many cluster radii apart two contacts on one spline have to be to count as separate
 * passes through the node.
 *
 * More than one, because the radius bounds each contact's distance from the cluster *centre*,
 * so two contacts in one cluster can be twice it apart. More than two for headroom: the two
 * passes of a real self-crossing are a loop apart — 127 m on the `self-crossing` fixture, at a
 * default radius of 1.5 — so a generous margin here costs nothing and the cost of being wrong
 * the other way is an ordinary junction growing phantom arms.
 */
const SAME_PASS_RADII = 4;

function nodeKey(arms: Arm[], counts: Map<string, number>): string {
  const splines = nodeKeyForSplines(arms.map((a) => a.splineId));
  const seen = counts.get(splines) ?? 0;
  counts.set(splines, seen + 1);
  return seen === 0 ? splines : `${splines}#${seen}`;
}

/**
 * The key of the first node where exactly these splines meet.
 *
 * For callers that want to pin a setting to a node they just authored, before
 * any graph exists to look it up in.
 */
export function nodeKeyForSplines(splineIds: string[]): string {
  return [...new Set(splineIds)].sort().join('+');
}

const _tan = new Vector3();
const _pt = new Vector3();


/**
 * Whether a movement would put a vehicle across the median of a divided road.
 *
 * A median is a kerb, and a kerb is not something a car drives over: on a
 * divided highway the turns crossing it simply do not exist, which is why a
 * filling station on one is right-in and right-out, and why crossing straight
 * over means an interchange rather than a junction. Measured on a 3+3 highway
 * with a 6 m median crossed by a street, eight of the node's fourteen movements
 * crossed opposing traffic.
 *
 * Read off the geometry rather than declared, because the median *is* the
 * declaration. Whether the rule applies at all is the caller's question — see
 * `NetworkSettings.medianBlocksTurns` for why it is opted into a node at a time.
 *
 * Three ways a movement can cross one, needing different tests:
 *
 * - **Off a divided road**, turning across its own opposing carriageway. That
 *   is a far-side turn, or a u-turn, and the turn kind says so.
 * - **Onto a divided road** from the far side, with the near carriageway in the
 *   way. Also a far-side turn, judged against the road being joined.
 * - **Straight over one** that is neither end of the movement, which is what a
 *   side street does at a crossroads. Neither turn kind sees that, so it is the
 *   one needing geometry: the road's two arms make a line across the node, and
 *   a movement whose ends fall on opposite sides of it has crossed.
 */
export function crossesAMedian(
  arms: Arm[],
  approach: Arm,
  destination: Arm,
  turn: number,
  network: RoadNetwork,
): boolean {
  const divided = (arm: Arm): boolean => network.profileAt(arm.splineId, arm.u).medianWidth > 0;
  const kind = classifyTurn(turn);
  const far = network.settings.drivingSide === 'right' ? 'left' : 'right';

  // Off one, and onto one. A through movement along a divided road stays on its
  // own side, and a near-side turn reaches the kerb without crossing anything.
  if (divided(approach) && (kind === far || kind === 'uturn')) return true;
  if (divided(destination) && kind === far) return true;

  // And over one. Only an arm that is neither end of this movement can be in
  // the way, and only a road with two arms here makes a line to have sides —
  // one that merely ends at the node has no far side to reach.
  for (const arm of arms) {
    if (arm === approach || arm === destination || !divided(arm)) continue;
    const opposite = arms.find(
      (other) => other !== arm && other.splineId === arm.splineId && other.pass === arm.pass,
    );
    if (!opposite || opposite === approach || opposite === destination) continue;

    const axis = angleOf(arm.heading);
    const side = (other: Arm): number => Math.sin(angleOf(other.heading) - axis);
    // Strictly opposite sides. An end lying on the axis is the road itself,
    // which the two tests above have already had their say about.
    if (side(approach) * side(destination) < 0) return true;
  }
  return false;
}
