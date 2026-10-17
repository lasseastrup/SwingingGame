import {
  BufferAttribute,
  BufferGeometry,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { armKey, type Arm, type Junction, type NetworkGraph } from '../graph/NetworkGraph';
import type { LaneGraph } from '../graph/LaneGraph';
import { segmentIntersect, right2, type Vec2 } from '../core/xz';
import { junctionHeightAt } from '../graph/grade';
import {
  inLead,
  signalAspect,
  SIGNAL_LEAD_TICKS,
  evenStages,
  type SignalAspect,
} from '../lanenet/LaneNetwork';
import { approachLanes, leadArms } from '../lanenet/leads';
import {
  crossingStages,
  crossingWidth,
  placedStageTicks,
  PLACED_GROUPS,
  PLACED_TRAFFIC_GROUP,
  type Crossing,
  type PlacedCrossing,
} from '../graph/crossings';

/**
 * Signal heads, masts and give-way signs.
 *
 * The decision of *what* a junction gets was already made in
 * `graph/classify.ts` and is reported per node — this module only draws the
 * consequence. That split is deliberate: the interesting question ("does this
 * junction warrant signals?") is a property of the network, testable without a
 * renderer, and it stays that way.
 */

const POLE_RADIUS = 0.075;
const POLE_HEIGHT = 5.6;
/** Height of the mast arm above the carriageway. */
const MAST_HEIGHT = 5.3;
const HEAD_WIDTH = 0.34;
const HEAD_HEIGHT = 0.92;
/**
 * The protected-turn arrow hangs in a housing of its own under the ball, which
 * is how one is fitted: the three aspects are a unit and the arrow is an extra
 * head, not a fourth lamp squeezed into the same box.
 */
const ARROW_HEAD_HEIGHT = 0.34;
const ARROW_HEAD_GAP = 0.04;
const HEAD_DEPTH = 0.24;
/** How far the arm's head hangs back from the tip, so it is not flush with the end. */
const HEAD_INSET = 0.4;
/** How far the arm's head hangs below the arm, past half its own height. */
const HEAD_DROP = 0.12;
/** Widest carriageway an arm will reach across, m — see `mastReach`. */
const MAX_SPANNED_WIDTH = 9;
/** Clear of the pole for the second head, and how high it hangs. */
const POLE_HEAD_STANDOFF = 0.28;
const POLE_HEAD_HEIGHT = 3.1;
const LAMP_RADIUS = 0.13;
/** How far below the top of the housing the first lens sits. */
const LAMP_TOP = 0.19;
/** Centre to centre down the housing. */
const LAMP_PITCH = 0.27;
/** Clear of the housing face, so a lens is not coplanar with it. */
const LAMP_STANDOFF = 0.02;
/**
 * The arrow's own shape, in fractions of `LAMP_RADIUS` and measured across its
 * bounding box: it fills the lens it is drawn in, so an arrow head reads at the
 * same distance the ball above it does. Tip to neck is the head, neck to tail
 * the shaft.
 */
const ARROW_TIP = 1;
const ARROW_BARB = 0.62;
const ARROW_NECK = 0.2;
const ARROW_SHAFT = 0.24;
const ARROW_TAIL = 0.85;

const SIGN_POLE_RADIUS = 0.045;
const SIGN_POLE_HEIGHT = 2.4;
const SIGN_FACE_HEIGHT = 2.15;
/** Clear of the pole, on the face the traffic reads. */
const SIGN_FACE_STANDOFF = 0.03;

/** How far a mast stands back from the gate, m: upstream of the crossing. */
const MAST_SETBACK = 1.6;
/** How far a sign stands back. Closer than a mast, which has an arm to clear. */
const SIGN_SETBACK = 1.2;
/** How far a crossing's mast stands back from its stop line. */
const CROSSING_SETBACK = 2.6;
/** Clear of the carriageway edge, so the pole is on the pavement rather than in the road. */
const KERB_CLEARANCE = 0.7;

type Aspect = SignalAspect;

/**
 * What a lens looks like, lit and unlit.
 *
 * Exported as the hex rather than only as `Color`, because a port hands the same bytes to a
 * different renderer and each does its own colour management: the two will not match pixel
 * for pixel and are not meant to. What has to match is which colour was asked for.
 *
 * Unlit is nearly black rather than black. A dark lens on a dark housing is invisible, and a
 * head whose unlit aspects cannot be made out reads as a head with one lamp instead of
 * three, which is the wrong shape.
 */
export const LAMP_OFF_HEX = 0x141414;
export const LAMP_ON_HEX: Record<Aspect, number> = {
  red: 0xff2a18,
  amber: 0xffa714,
  green: 0x2be05a,
};

const LAMP_OFF = new Color(LAMP_OFF_HEX);
const LAMP_ON: Record<Aspect, Color> = {
  red: new Color(LAMP_ON_HEX.red),
  amber: new Color(LAMP_ON_HEX.amber),
  green: new Color(LAMP_ON_HEX.green),
};

interface LampRef {
  /** Instance index in the lamp mesh. */
  index: number;
  aspect: Aspect;
  /**
   * The junction this head belongs to.
   *
   * Carried so a caller that knows the aspect is being overridden can be asked
   * rather than the cycle being recomputed. Nothing here knows what an override
   * *is* — see `update`.
   */
  nodeId: string;
  /** Which side of the cycle this head belongs to. */
  phase: number;
  /** How long each side of the cycle runs for — its junction's, one per group. */
  stages: readonly number[];
  /**
   * The lanes the traffic under this head approaches on, as the lane network
   * names them. Empty for a crossing's mast, which has no turns to protect.
   */
  approach: readonly string[];
  /**
   * Whether a protected lead at this node holds this approach's through
   * traffic. For the preview only — with somebody driving, a lead is actuated
   * and only they know whether one is running. See `update`.
   */
  held: boolean;
}

/**
 * Something that knows what the signals are showing, overrides and protected
 * turns included.
 *
 * Structural rather than an import, because this file is part of the road system
 * and the road system may not depend on whatever is driving on it. The caller
 * that holds both hands one to the other.
 *
 * Two questions and not one, because a head asks two. What the through traffic
 * is shown is an aspect; whether the turn beside it has the junction to itself
 * is a yes or a no, and during a protected lead the answers differ on the same
 * mast — the arrow is green while the ball opposite is red. They travel together
 * so a caller cannot answer one and leave the other to guess.
 *
 * The approach is named by its lanes, which is the one vocabulary a road system
 * and a traffic system genuinely share: a mast controls the traffic on an
 * approach, and a lane keeps its id through the bake. See `approachLanes`.
 */
export interface SignalReader {
  /** What the head over this approach shows the traffic going straight on. */
  aspect(nodeId: string, group: number, approach: readonly string[]): SignalAspect;
  /** Whether a turn out of this approach is being given the junction now. */
  leading(nodeId: string, group: number, approach: readonly string[]): boolean;
}

/**
 * What the lanes say about one approach that the geometry cannot.
 *
 * Which head carries an arrow is a fact about turn pockets and signal groups,
 * so it is worked out once per junction — by `leadArms`, the same function the
 * bake stamps the lead window with — and handed to the builder rather than
 * guessed at from the shape of the arm.
 */
export interface ArmLead {
  approach: readonly string[];
  arrow: boolean;
  held: boolean;
}

/**
 * What the lanes say about each arm of a signalised junction, in arm order.
 *
 * One call per junction rather than per arm, because the two answers are about
 * the junction: who gets an arrow is `leadArms`, the same function the bake
 * stamps the lead window with — a head offering a protected turn to drivers who
 * were never given one is the disagreement this module exists to avoid — and
 * whose through traffic waits while one runs is the arms sharing that green from
 * the other side, which are the ones the turn crosses.
 */
export function armLeads(
  junction: Junction,
  lanes: LaneGraph,
  phases: number[],
  drivingSide: 'left' | 'right',
): ArmLead[] {
  const arrowed = leadArms(junction, lanes, phases, drivingSide);
  const held = new Set<number>();
  for (const at of arrowed) {
    for (let i = 0; i < junction.arms.length; i++) {
      if (i !== at && phases[i] === phases[at]) held.add(i);
    }
  }
  return junction.arms.map((arm, i) => ({
    approach: approachLanes(junction, arm, lanes),
    arrow: arrowed.includes(i),
    held: held.has(i),
  }));
}

/** Where a signal mast stands, which way it looks, and what cycle it runs. */
interface MastSpec {
  /**
   * Whose cycle it runs: a junction, or a crossing placed along a road.
   *
   * The same name the lane network gives it, so a consumer asked what this head
   * should be showing is being asked about the thing the drivers under it are
   * obeying — `LaneNetworkLink.nodeId` for a junction, and `LaneSignal.nodeId`,
   * which is the crossing's own id, for a placed one.
   */
  nodeId: string;
  at: Vec2;
  /** Back up the approach: the direction the traffic is coming from. */
  heading: Vec2;
  /** Unit vector toward the kerb the pole stands on. */
  side: Vec2;
  /** Carriageway the mast arm has to reach over, m. */
  width: number;
  y: number;
  phase: number;
  phaseCount: number;
  stages: readonly number[];
  /** The lanes this approach's traffic arrives on. Empty for a crossing's mast. */
  approach: readonly string[];
  /** This approach's far-side turn gets a protected lead, so the head carries an arrow. */
  arrow: boolean;
  /** A lead at this node holds this approach's through traffic while it runs. */
  held: boolean;
}

/**
 * Builds and animates the traffic-control props for a whole network.
 *
 * Held apart from the road mesh because it has different rebuild economics: the
 * geometry is static per layout but the lamp colours change every frame, so the
 * lamps live in one `InstancedMesh` with per-instance colour and everything else
 * is merged once.
 */
export class TrafficControlProps {
  readonly group = new Group();

  private lamps: InstancedMesh | null = null;
  private readonly lampRefs: LampRef[] = [];
  /**
   * The protected-turn arrows, in a mesh of their own.
   *
   * Apart from the round lenses because the shape is the whole point: an arrow
   * says the turn has the junction to itself, and a green ball says only that
   * the light is green. One instanced mesh each, since an instance can differ in
   * colour and transform but not in geometry.
   */
  private arrows: InstancedMesh | null = null;
  private readonly arrowRefs: LampRef[] = [];
  private meshes: Mesh[] = [];

  private readonly materials = {
    pole: new MeshStandardMaterial({ color: 0x4a4f57, roughness: 0.55, metalness: 0.75 }),
    housing: new MeshStandardMaterial({ color: 0x1b1f23, roughness: 0.7, metalness: 0.2 }),
    signRed: new MeshStandardMaterial({ color: 0xc4162a, roughness: 0.6 }),
    signWhite: new MeshStandardMaterial({ color: 0xecedef, roughness: 0.6 }),
  };

  constructor() {
    this.group.name = 'traffic-control';
  }

  /** Regenerate every prop from the current graph. */
  rebuild(graph: NetworkGraph, lanes: LaneGraph, drivingSide: 'left' | 'right' = 'right'): void {
    this.dispose();
    this.lampRefs.length = 0;
    this.arrowRefs.length = 0;

    const poles: THREEGeometry[] = [];
    const housings: THREEGeometry[] = [];
    const signRed: THREEGeometry[] = [];
    const signWhite: THREEGeometry[] = [];
    const lampMatrices: Matrix4[] = [];
    const arrowMatrices: Matrix4[] = [];
    const roads = armsWithRoad(graph);

    for (const junction of graph.junctions) {
      if (junction.arms.length < 3) continue;

      if (junction.control === 'signals') {
        const phases = assignPhases(junction, lanes);
        const phaseCount = Math.max(...phases) + 1;
        // The same stages the two contracts are baked with, from the same
        // function, so the heads and the traffic under them change together.
        const stages = crossingStages(junction, phases, phaseCount);
        const leads = armLeads(junction, lanes, phases, drivingSide);
        for (let i = 0; i < junction.arms.length; i++) {
          if (!approachable(roads, junction, junction.arms[i])) continue;
          this.buildSignal(
            junction,
            junction.arms[i],
            phases[i],
            phaseCount,
            stages,
            drivingSide,
            leads[i],
            poles,
            housings,
            lampMatrices,
            arrowMatrices,
          );
        }
      } else if (junction.control === 'stop' || junction.control === 'yield') {
        for (const arm of junction.arms) {
          if (!approachable(roads, junction, arm)) continue;
          buildSign(junction, arm, junction.control, drivingSide, poles, signRed, signWhite);
        }
      }
    }

    for (const crossing of graph.placedCrossings) {
      if (!crossing.signals) continue;
      this.buildCrossingSignals(crossing, drivingSide, poles, housings, lampMatrices);
    }

    this.addMerged(poles, this.materials.pole);
    this.addMerged(housings, this.materials.housing);
    this.addMerged(signRed, this.materials.signRed);
    this.addMerged(signWhite, this.materials.signWhite);
    this.lamps = this.addLenses(lensGeometry(), lampMatrices);
    this.arrows = this.addLenses(arrowGeometry(drivingSide), arrowMatrices);
  }

  /**
   * Advance the cycle.
   *
   * Every junction runs off the same clock rather than an independent one,
   * which keeps this to a single lookup per lamp per frame. What differs
   * between them is stageTicks length, and only because their crossings differ:
   * junctions still start their cycles together, so the network stays
   * coordinated the way a real one is.
   *
   * The cycle itself comes from the lane-network contract rather than from
   * constants here. A signal head showing green over stationary traffic is the
   * most visible way for the road system and whatever drives on it to disagree,
   * and the only fix that survives them being separate packages is for the
   * timing to be part of what passes between them.
   */
  update(tick: number, showing?: SignalReader): void {
    if (this.lamps) {
      for (const ref of this.lampRefs) {
        // Asked rather than derived, when there is something to ask. The cycle is a
        // function of the tick and that is nearly always the whole story — but an
        // event can hold a junction on one stage, and a lamp still counting through
        // the cycle while the traffic underneath obeys the override is precisely the
        // disagreement the shared clock exists to prevent. So whoever is running the
        // drivers gets to answer, and the derived cycle is the fallback for a caller
        // that has none.
        const aspect = showing
          ? showing.aspect(ref.nodeId, ref.phase, ref.approach)
          : previewAspect(tick, ref);
        this.lamps.setColorAt(ref.index, ref.aspect === aspect ? LAMP_ON[aspect] : LAMP_OFF);
      }
      if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
    }

    if (this.arrows) {
      for (const ref of this.arrowRefs) {
        const lit = showing
          ? showing.leading(ref.nodeId, ref.phase, ref.approach)
          : previewLead(tick, ref);
        this.arrows.setColorAt(ref.index, lit ? LAMP_ON.green : LAMP_OFF);
      }
      if (this.arrows.instanceColor) this.arrows.instanceColor.needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------

  /**
   * One mast per approach: a pole at the driver's-right kerb with an arm
   * reaching out over the carriageway, plus a head on the arm and one on the
   * pole itself so the signal is readable from the stop line as well as from
   * further back.
   */
  private buildSignal(
    junction: Junction,
    arm: Arm,
    phase: number,
    phaseCount: number,
    stages: readonly number[],
    drivingSide: 'left' | 'right',
    lead: ArmLead,
    poles: THREEGeometry[],
    housings: THREEGeometry[],
    lampMatrices: Matrix4[],
    arrowMatrices: Matrix4[],
  ): void {
    // An arm's heading points *away* from the node, so traffic on this approach
    // travels along `-heading` and the driver's right-hand side is the opposite
    // of the arm's. Conflating the two puts the mast on the driver's left and
    // turns every signal head to face away from the traffic it controls.
    const { side } = approachSide(arm, drivingSide);

    this.buildMast(
      {
        nodeId: junction.id,
        // Beyond the kerb and upstream of the crossing, so the first car at the
        // line is not underneath it.
        at: mastAt(arm, drivingSide),
        // Back up the approach: the direction the traffic is coming from.
        heading: arm.gateHeading,
        side,
        width: arm.carLeft + arm.carRight,
        // Where it stands, which on a tilted junction is not the node's height. See `JunctionPlane`.
        y: junctionHeightAt(junction, mastAt(arm, drivingSide)),
        phase,
        phaseCount,
        stages,
        ...lead,
      },
      poles,
      housings,
      lampMatrices,
      arrowMatrices,
    );
  }

  /**
   * A mast for each direction of traffic at a crossing placed along a road.
   *
   * Both are in the same signal group — there is only one road here and it is
   * either running or stopped — so they change together and a driver coming the
   * other way sees the same aspect. That is also what makes the crossing safe to
   * express as two groups rather than three: the walk is the other group, and
   * nothing else claims a green.
   */
  private buildCrossingSignals(
    crossing: PlacedCrossing,
    drivingSide: 'left' | 'right',
    poles: THREEGeometry[],
    housings: THREEGeometry[],
    lampMatrices: Matrix4[],
  ): void {
    const at = crossing.at;
    const stageTicks = placedStageTicks(crossing);
    const width = crossingWidth(at);

    // `inward` runs against the spline, so the two approaches are along it and
    // against it. For each, the mast looks back the way that traffic came.
    for (const sign of [1, -1] as const) {
      const heading = { x: -at.inward.x * sign, z: -at.inward.z * sign };
      const armRight = right2(heading);
      // Driver's right is the opposite of the heading's right, because the
      // heading points back up the approach rather than along it.
      const side =
        drivingSide === 'right' ? { x: -armRight.x, z: -armRight.z } : armRight;
      // The kerb on that side, in the crossing's own lateral frame: `+across`
      // is the arm's left, so the driver's-right kerb of the traffic running
      // with `inward` is `toLeft` away along `+across`.
      const kerb = sign === 1 ? at.toLeft : at.toRight;

      this.buildCrossingMast(
        crossing.id, at, heading, side, kerb, width, stageTicks, poles, housings, lampMatrices,
      );
    }
  }

  private buildCrossingMast(
    nodeId: string,
    at: Crossing,
    heading: Vec2,
    side: Vec2,
    kerb: number,
    width: number,
    stageTicks: number,
    poles: THREEGeometry[],
    housings: THREEGeometry[],
    lampMatrices: Matrix4[],
  ): void {
    // Back from the stop line so the first car at the paint is not under it,
    // and beyond the kerb so the pole is on the pavement.

    this.buildMast(
      {
        nodeId,
        at: {
          x: at.centre.x + side.x * (kerb + KERB_CLEARANCE) + heading.x * CROSSING_SETBACK,
          z: at.centre.z + side.z * (kerb + KERB_CLEARANCE) + heading.z * CROSSING_SETBACK,
        },
        heading,
        side,
        width,
        y: at.y,
        phase: PLACED_TRAFFIC_GROUP,
        phaseCount: PLACED_GROUPS,
        stages: evenStages(PLACED_GROUPS, stageTicks),
        // There is one road here and it is either running or stopped: nothing
        // turns across anything, so there is nothing for an arrow to say.
        approach: [],
        arrow: false,
        held: false,
      },
      poles,
      housings,
      lampMatrices,
      [],
    );
  }

  /**
   * One mast: a pole at the driver's-right kerb with an arm reaching out over
   * the carriageway, a head on the arm and one on the pole.
   *
   * Taken out of `buildSignal` when crossings placed along a road needed the
   * same thing, which they do — a light over a pelican crossing is the same
   * light, and a driver who could not see one would be stopping at nothing.
   * What differs is only where the pole stands and what it is a signal for.
   */
  private buildMast(
    spec: MastSpec,
    poles: THREEGeometry[],
    housings: THREEGeometry[],
    lampMatrices: Matrix4[],
    arrowMatrices: Matrix4[],
  ): void {
    const { nodeId, heading, y, phase, stages } = spec;
    const base = spec.at;

    poles.push(cylinder(POLE_RADIUS, POLE_HEIGHT, base.x, y, base.z));

    const across = armAcross(spec.side);
    const reach = mastReach(spec.width);
    poles.push(horizontalBar(POLE_RADIUS * 0.85, reach, base.x, y + MAST_HEIGHT, base.z, across));

    for (const head of mastHeads(base, across, reach, y)) {
      housings.push(box(HEAD_WIDTH, HEAD_HEIGHT, HEAD_DEPTH, head.x, head.y, head.z, heading));
      const ref = {
        nodeId,
        phase,
        stages,
        approach: spec.approach,
        held: spec.held,
      };
      for (const { aspect, at: lamp } of mastLamps(head, heading)) {
        this.lampRefs.push({ ...ref, index: lampMatrices.length, aspect });
        lampMatrices.push(lampMatrix(lamp.x, lamp.y, lamp.z, heading));
      }

      if (!spec.arrow) continue;
      const below = arrowHead(head);
      housings.push(box(HEAD_WIDTH, ARROW_HEAD_HEIGHT, HEAD_DEPTH, below.x, below.y, below.z, heading));
      const lens = arrowLamp(below, heading);
      // Green, because that is the colour it lights: an arrow is a permission
      // like any other, and the only thing its shape adds is who it is for.
      this.arrowRefs.push({ ...ref, index: arrowMatrices.length, aspect: 'green' });
      arrowMatrices.push(lampMatrix(lens.x, lens.y, lens.z, heading));
    }
  }

  private addMerged(parts: THREEGeometry[], material: MeshStandardMaterial): void {
    if (parts.length === 0) return;
    const merged = BufferGeometryUtils.mergeGeometries(parts, false);
    if (!merged) return;
    for (const g of parts) g.dispose();

    const mesh = new Mesh(merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    this.meshes.push(mesh);
    this.group.add(mesh);
  }

  /**
   * One instanced mesh of lenses, all of one shape.
   *
   * Two calls: the round aspects and the arrows. An instance may differ in
   * colour and in where it is, but not in what it is, and the arrow's shape is
   * the whole of what it says.
   */
  private addLenses(geometry: BufferGeometry, matrices: Matrix4[]): InstancedMesh | null {
    if (matrices.length === 0) {
      geometry.dispose();
      return null;
    }

    // A white per-vertex colour, which is not busywork.
    //
    // `vertexColors: true` is required for `instanceColor` to survive to the
    // fragment stage, but it also switches on `USE_COLOR`, and the vertex
    // shader then evaluates `vColor.rgb *= color` *before* applying the
    // instance colour. With no `color` attribute the attribute binds as
    // (0, 0, 0), so vColor is zeroed first and every lamp renders pure black
    // no matter what colour the cycle assigns it.
    const white = new Float32Array(geometry.attributes.position.count * 3).fill(1);
    geometry.setAttribute('color', new BufferAttribute(white, 3));

    // Unlit, and `vertexColors` is not optional here.
    //
    // Two things forced this. `instanceColor` reaches `vColor` in the vertex
    // shader but the fragment only applies it under `USE_COLOR`, so without
    // `vertexColors: true` the per-instance colour is computed and then thrown
    // away. And a lit material could not express a lamp anyway: instance colour
    // drives albedo, never emissive, so every aspect would have shone equally
    // whatever colour it was set to. A signal lens is self-luminous, so an
    // unlit material outside tone mapping is both simpler and more accurate —
    // a dark aspect reads as dark grey, a lit one at full strength.
    const material = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });

    const lenses = new InstancedMesh(geometry, material, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      lenses.setMatrixAt(i, matrices[i]);
      lenses.setColorAt(i, LAMP_OFF);
    }
    lenses.instanceMatrix.needsUpdate = true;
    lenses.frustumCulled = false;

    this.group.add(lenses);
    return lenses;
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      this.group.remove(mesh);
    }
    this.meshes = [];

    for (const lenses of [this.lamps, this.arrows]) {
      if (!lenses) continue;
      lenses.geometry.dispose();
      (lenses.material as MeshBasicMaterial).dispose();
      this.group.remove(lenses);
    }
    this.lamps = null;
    this.arrows = null;
  }
}

/**
 * Where kit for this approach stands, and which way is "across" from it.
 *
 * `arm.heading` points away from the node, so an approaching driver travels
 * along `-heading` and their right-hand side is `-right2(heading)`. `lateral`
 * is a signed offset along `side`, using whichever half-width is on that side.
 */
/** Where one prop stands, which way it looks, and whose cycle it runs. */
export interface PropPlacement {
  kind: 'signalMast' | 'stopSign' | 'yieldSign';
  nodeId: string;
  /** The arm it controls, or empty for a crossing away from a junction. */
  armKey: string;
  at: Vec2;
  /** Back up the approach: the direction the traffic is coming from. */
  heading: Vec2;
  side: Vec2;
  /** Carriageway a mast arm reaches over, m. Zero for a sign. */
  width: number;
  y: number;
  /**
   * The lanes the traffic under this prop approaches on, as the lane network
   * names them, and what a protected lead here would do to it. Empty and false
   * where no lane graph was given — see `propPlacements`, and the Unity port's
   * `PropPlacement`, where the same three are data for the same reason.
   */
  approach: readonly string[];
  protectedTurn: boolean;
  held: boolean;
}

/** Where a junction's signal mast stands on an approach. */
export function mastAt(arm: Arm, drivingSide: 'left' | 'right'): Vec2 {
  const { lateral, side } = approachSide(arm, drivingSide);
  return {
    x: arm.gateCenter.x + side.x * lateral + arm.gateHeading.x * MAST_SETBACK,
    z: arm.gateCenter.z + side.z * lateral + arm.gateHeading.z * MAST_SETBACK,
  };
}

/** Where a stop or give-way sign stands on an approach. */
export function signAt(arm: Arm, drivingSide: 'left' | 'right'): Vec2 {
  const { lateral, side } = approachSide(arm, drivingSide);
  return {
    x: arm.gateCenter.x + side.x * lateral + arm.gateHeading.x * SIGN_SETBACK,
    z: arm.gateCenter.z + side.z * lateral + arm.gateHeading.z * SIGN_SETBACK,
  };
}

/** Where one of a placed crossing's two masts stands, given its own heading and kerb. */
export function crossingMastAt(at: Crossing, heading: Vec2, side: Vec2, kerb: number): Vec2 {
  return {
    x: at.centre.x + side.x * (kerb + KERB_CLEARANCE) + heading.x * CROSSING_SETBACK,
    z: at.centre.z + side.z * (kerb + KERB_CLEARANCE) + heading.z * CROSSING_SETBACK,
  };
}

/**
 * Which way a placed crossing's mast looks, and which kerb it stands on.
 *
 * `sign` is +1 for the traffic running with the spline and -1 for the traffic against it.
 * `inward` runs against the spline, so each mast looks back the way its own traffic came —
 * which is why the heading is negated per side rather than shared.
 */
export function crossingApproach(
  at: Crossing,
  sign: 1 | -1,
  drivingSide: 'left' | 'right',
): { heading: Vec2; side: Vec2; kerb: number } {
  const heading = { x: -at.inward.x * sign, z: -at.inward.z * sign };
  const headingRight = right2(heading);
  // Driver's right is the opposite of the heading's right, because the heading points back
  // up the approach rather than along it.
  const side =
    drivingSide === 'right' ? { x: -headingRight.x, z: -headingRight.z } : headingRight;
  // The kerb on that side, in the crossing's own lateral frame: `+across` is the arm's
  // left, so the driver's-right kerb of the traffic running with `inward` is `toLeft` away
  // along `+across`.
  return { heading, side, kerb: sign === 1 ? at.toLeft : at.toRight };
}

// ---------------------------------------------------------------------------
// Mast and sign geometry
// ---------------------------------------------------------------------------

/** A point on a prop, in world space. */
export interface PartAt {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Which way a mast's arm reaches: back across the lanes this approach feeds.
 *
 * The opposite of the kerb the pole stands on, and pointedly *not* a fixed axis. Driving on
 * the right it is the arm's left, and driving on the left it is the arm's right — so a
 * consumer that hard-codes either one hangs every signal head over the pavement, in the
 * half of the world it was not written for.
 */
export function armAcross(side: Vec2): Vec2 {
  return { x: -side.x, z: -side.z };
}

/**
 * How far the arm reaches, m.
 *
 * Capped, because the aim is a head the near lanes can read rather than one centred over a
 * dual carriageway: beyond about nine metres of tarmac the far lanes get their own mast.
 */
export function mastReach(width: number): number {
  return Math.min(width, MAX_SPANNED_WIDTH) * 0.65 + 1.2;
}

/**
 * The two signal heads on a mast, in order: over the carriageway, then on the pole.
 *
 * Two because one is not enough. The head on the arm is what a driver at the line looks up
 * at; the one on the pole is readable from further back, where the arm is edge-on.
 */
export function mastHeads(base: Vec2, across: Vec2, reach: number, y: number): PartAt[] {
  return [
    {
      x: base.x + across.x * (reach - HEAD_INSET),
      z: base.z + across.z * (reach - HEAD_INSET),
      y: y + MAST_HEIGHT - HEAD_HEIGHT * 0.5 - HEAD_DROP,
    },
    {
      x: base.x + across.x * POLE_HEAD_STANDOFF,
      z: base.z + across.z * POLE_HEAD_STANDOFF,
      y: y + POLE_HEAD_HEIGHT,
    },
  ];
}

/**
 * The three lenses on one housing, top to bottom: red, amber, green.
 *
 * Order is the contract rather than a detail. A consumer spawning three lenses down a
 * housing takes them in this order, and a signal with its green at the top is wrong in a
 * way that reads as correct from any distance.
 *
 * All three sit on the same face — the one pointing back up the approach — so only the
 * height varies between them.
 */
export function mastLamps(head: PartAt, heading: Vec2): { aspect: Aspect; at: PartAt }[] {
  const x = head.x + heading.x * (HEAD_DEPTH * 0.5 + LAMP_STANDOFF);
  const z = head.z + heading.z * (HEAD_DEPTH * 0.5 + LAMP_STANDOFF);
  const aspects: Aspect[] = ['red', 'amber', 'green'];
  return aspects.map((aspect, i) => ({
    aspect,
    at: { x, z, y: head.y + HEAD_HEIGHT * 0.5 - LAMP_TOP - i * LAMP_PITCH },
  }));
}

/**
 * The housing the protected-turn arrow hangs in, under the ball.
 *
 * Its own head rather than a fourth lens in the same box, which is how one is
 * fitted: the three aspects are a unit. A mast without a protected turn has no
 * such head at all — an unlit arrow over an approach that never gets one is a
 * promise nobody is keeping.
 */
export function arrowHead(head: PartAt): PartAt {
  return {
    x: head.x,
    z: head.z,
    y: head.y - HEAD_HEIGHT * 0.5 - ARROW_HEAD_GAP - ARROW_HEAD_HEIGHT * 0.5,
  };
}

/** Its lens, on the face the traffic reads, like every other. */
export function arrowLamp(head: PartAt, heading: Vec2): PartAt {
  return {
    x: head.x + heading.x * (HEAD_DEPTH * 0.5 + LAMP_STANDOFF),
    z: head.z + heading.z * (HEAD_DEPTH * 0.5 + LAMP_STANDOFF),
    y: head.y,
  };
}

/**
 * Where a sign's face sits: just clear of its pole, on the side the traffic comes from.
 *
 * `lift` stacks a second plate in front of the first, which is how the legend is drawn.
 */
export function signFace(base: Vec2, heading: Vec2, y: number, lift = 0): PartAt {
  return {
    x: base.x + heading.x * (SIGN_FACE_STANDOFF + lift),
    z: base.z + heading.z * (SIGN_FACE_STANDOFF + lift),
    y: y + SIGN_FACE_HEIGHT,
  };
}

/**
 * Every prop the network calls for, junctions first and then the crossings placed along
 * roads.
 *
 * The placement half of this module, separated so the Unity port can compare against it
 * without a renderer: the geometry there is a prefab, and only the positions are shared.
 * Not a second derivation — the builders below take their positions from the same four
 * helpers above.
 *
 * In that order, and each junction's arms in the order the graph holds them, because a
 * consumer that reuses instances between rebuilds indexes into this list.
 */
export function propPlacements(
  graph: NetworkGraph,
  drivingSide: 'left' | 'right',
  lanes?: LaneGraph,
): PropPlacement[] {
  const out: PropPlacement[] = [];
  const nothing: ArmLead = { approach: [], arrow: false, held: false };
  const roads = armsWithRoad(graph);

  for (const junction of graph.junctions) {
    if (junction.arms.length < 3) continue;

    const kind =
      junction.control === 'signals'
        ? 'signalMast'
        : junction.control === 'stop'
          ? 'stopSign'
          : junction.control === 'yield'
            ? 'yieldSign'
            : null;
    if (!kind) continue;

    // Only a mast has a turn to protect; a sign has no lamp to say it with.
    const leads =
      lanes && kind === 'signalMast'
        ? armLeads(junction, lanes, assignPhases(junction, lanes), drivingSide)
        : junction.arms.map(() => nothing);

    for (let i = 0; i < junction.arms.length; i++) {
      const arm = junction.arms[i];
      if (!approachable(roads, junction, arm)) continue;
      const { side } = approachSide(arm, drivingSide);
      out.push({
        kind,
        nodeId: junction.id,
        armKey: armKey(arm),
        at: kind === 'signalMast' ? mastAt(arm, drivingSide) : signAt(arm, drivingSide),
        heading: arm.gateHeading,
        side,
        width: kind === 'signalMast' ? arm.carLeft + arm.carRight : 0,
        y: junctionHeightAt(
          junction,
          kind === 'signalMast' ? mastAt(arm, drivingSide) : signAt(arm, drivingSide),
        ),
        approach: leads[i].approach,
        protectedTurn: leads[i].arrow,
        held: leads[i].held,
      });
    }
  }

  for (const crossing of graph.placedCrossings) {
    if (!crossing.signals) continue;
    const at = crossing.at;

    for (const sign of [1, -1] as const) {
      const { heading, side, kerb } = crossingApproach(at, sign, drivingSide);
      out.push({
        kind: 'signalMast',
        nodeId: crossing.id,
        armKey: '',
        at: crossingMastAt(at, heading, side, kerb),
        heading,
        side,
        width: crossingWidth(at),
        y: at.y,
        // There is one road here and nothing turns across anything, so there is
        // nothing for an arrow to say and no approach worth naming.
        approach: [],
        protectedTurn: false,
        held: false,
      });
    }
  }

  return out;
}

/**
 * Exported so the Unity port's corpus records this rather than re-deriving it. The rule is
 * one line and the mistake it guards against is invisible in a screenshot: on a symmetric
 * profile a mast on the wrong kerb is still a mast at the right distance, and only the
 * direction it faces gives it away.
 */
export function approachSide(arm: Arm, drivingSide: 'left' | 'right'): { lateral: number; side: Vec2 } {
  // The *gate's* across axis, not the node-to-gate straight line's. They are the same on a
  // straight approach and nothing like it on a bend: `gateLeft` is `gateCenter` offset along
  // `right2(gateHeading)`, so measuring `carLeft + clearance` along `right2(heading)` instead
  // and applying it from `gateCenter` lands somewhere the carriageway is not. Measured on the
  // `curved` fixture, where the two headings differ by 76°: the pole stood 7.03 m out on a
  // 7.50 m half-width — half a metre inside the traffic lane it was meant to be beside.
  const armRight = right2(arm.gateHeading);
  if (drivingSide === 'right') {
    // Driver's right is the arm's left.
    return { lateral: arm.carLeft + KERB_CLEARANCE, side: { x: -armRight.x, z: -armRight.z } };
  }
  return { lateral: arm.carRight + KERB_CLEARANCE, side: armRight };
}

// ---------------------------------------------------------------------------
// Phasing
// ---------------------------------------------------------------------------

/**
 * Every arm of every node that has road on the far side of it, as
 * `nodeId|splineId|dir|pass`.
 *
 * Not every arm is a road. A spline whose end overshoots a junction by a couple
 * of metres leaves an arm behind it shorter than the junction's own trim, and
 * the whole of its "approach" is then inside the paved area: no edge is built
 * along it, no lane is laid, and nothing can drive down it. The graph still
 * counts it, because it is a direction the spline leaves the node in and the
 * paving has to cover it — the right answer for the tarmac.
 *
 * It is the wrong answer for a signal. `assignPhases` colours the arms by what
 * they *claim*, and an arm with nothing to claim conflicts with nothing and so
 * lands in the first phase, beside the road it crosses. The city map has two
 * four-arm junctions built on a 1.8 m and a 2.4 m stub against an 8.1 m trim,
 * and at both of them three of the four heads went green together — harmless to
 * the traffic, which has no lane there to drive on, and indistinguishable from a
 * broken signal to anybody looking at it. The `curved` fixture has the same
 * thing at a stop sign, where the trim is 41.4 m and the road 37.7 m.
 *
 * Asked of the *edges* rather than of the lanes, though the lane graph knows it
 * more exactly, because this has to be the same answer in a package that has no
 * lane graph and never will. The two agree on every arm of the corpus and of
 * the city but one — a one-way road, where the lanes know there is no approach
 * and the edges only know there is road. A head still faces up that one.
 */
function armsWithRoad(graph: NetworkGraph): Set<string> {
  const out = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.startJunctionId !== null) {
      out.add(`${edge.startJunctionId}|${edge.splineId}|1|${edge.startArmPass ?? 0}`);
    }
    if (edge.endJunctionId !== null) {
      out.add(`${edge.endJunctionId}|${edge.splineId}|-1|${edge.endArmPass ?? 0}`);
    }
  }
  return out;
}

/** Whether anybody can arrive at this node on this arm. See `armsWithRoad`. */
function approachable(roads: Set<string>, junction: Junction, arm: Arm): boolean {
  return roads.has(`${junction.id}|${arm.splineId}|${arm.dir}|${arm.pass}`);
}

/**
 * Split the arms into groups that can run together.
 *
 * Derived from where the traffic actually goes rather than from the arms'
 * headings. The old rule folded every arm onto the first one's axis and gave
 * anything more than 45° off it a second phase: right for a crossroads and a
 * tee, and guesswork on anything else — a five-way or a skewed node came out
 * with whichever grouping arm zero happened to imply.
 *
 * What an arm *claims* is its straight-on movement, or all of its movements
 * when it has none to make — a tee's stem has only turns, and they are what its
 * green has to protect. Two arms may share a phase when nothing they claim
 * crosses.
 *
 * Turns crossing a through are deliberately *not* conflicts. An opposing left
 * turn crosses the oncoming traffic on every ordinary crossroads, and treating
 * that as a conflict would demand a separate phase for each arm; in practice
 * the turn is permissive and yields. Only two streams of traffic going straight
 * through each other genuinely cannot share a green.
 */
export function assignPhases(junction: Junction, lanes: LaneGraph): number[] {
  const arms = junction.arms;
  if (arms.length === 0) return [];

  const conflicts = conflictingArms(junction, lanes);

  // Greedy colouring, most-constrained arm first. These graphs have a handful
  // of nodes, so the exact minimum is not worth chasing — and on a crossroads
  // or a tee the greedy answer is the minimum anyway.
  const order = arms
    .map((_, i) => i)
    .sort((x, y) => conflicts[y].size - conflicts[x].size || x - y);

  const phases = new Array<number>(arms.length).fill(-1);
  for (const i of order) {
    const taken = new Set([...conflicts[i]].map((j) => phases[j]).filter((p) => p >= 0));
    let phase = 0;
    while (taken.has(phase)) phase += 1;
    phases[i] = phase;
  }
  return phases;
}

/**
 * For each arm, the other arms it cannot share a green with.
 *
 * Exported so the relation can be checked on its own. Asserting it through the
 * phase numbers only ever confirms that the colouring is consistent with
 * whatever conflicts were found, which is true even when the conflicts are
 * wrong.
 */
export function conflictingArms(junction: Junction, lanes: LaneGraph): Set<number>[] {
  const arms = junction.arms;
  const claims = arms.map((arm) => {
    const movements = lanes.entering(junction.id, arm);
    const straightOn = movements.filter((m) => m.kind === 'through');
    return (straightOn.length > 0 ? straightOn : movements).map((m) => m.path);
  });

  const conflicts = arms.map(() => new Set<number>());
  for (let a = 0; a < arms.length; a++) {
    for (let b = a + 1; b < arms.length; b++) {
      if (!pathsCross(claims[a], claims[b])) continue;
      conflicts[a].add(b);
      conflicts[b].add(a);
    }
  }
  return conflicts;
}

/** Tolerance for "at the very end of the path". */
const CROSS_SLACK = 1e-3;

function pathsCross(a: Vec2[][], b: Vec2[][]): boolean {
  for (const pathA of a) {
    for (const pathB of b) {
      for (let i = 1; i < pathA.length; i++) {
        for (let j = 1; j < pathB.length; j++) {
          const hit = segmentIntersect(pathA[i - 1], pathA[i], pathB[j - 1], pathB[j]);
          if (!hit) continue;
          // A touch at the far end of both is two movements arriving in the
          // same lane. That is a merge, which lane discipline handles, not a
          // crossing that needs its own green.
          const endOfA = i === pathA.length - 1 && hit.s > 1 - CROSS_SLACK;
          const endOfB = j === pathB.length - 1 && hit.t > 1 - CROSS_SLACK;
          if (endOfA && endOfB) continue;
          return true;
        }
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Sign geometry
// ---------------------------------------------------------------------------

function buildSign(
  junction: Junction,
  arm: Arm,
  kind: 'stop' | 'yield',
  drivingSide: 'left' | 'right',
  poles: THREEGeometry[],
  signRed: THREEGeometry[],
  signWhite: THREEGeometry[],
): void {
  const heading = arm.gateHeading;
  const base = signAt(arm, drivingSide);
  const y = junctionHeightAt(junction, base);

  poles.push(cylinder(SIGN_POLE_RADIUS, SIGN_POLE_HEIGHT, base.x, y, base.z));

  const face = signFace(base, heading, y);
  const legend = signFace(base, heading, y, 0.03);
  // A stop sign is a filled red plate; a give-way is a white plate with a red
  // border, approximated here by a slightly larger red plate behind it.
  if (kind === 'stop') {
    signRed.push(plate(0.78, 0.78, face, heading));
    signWhite.push(plate(0.52, 0.16, legend, heading));
  } else {
    signRed.push(plate(0.88, 0.78, face, heading));
    signWhite.push(plate(0.58, 0.5, legend, heading));
  }
}

// ---------------------------------------------------------------------------
// Primitive helpers
// ---------------------------------------------------------------------------

type THREEGeometry = BoxGeometry | CylinderGeometry;

function cylinder(
  radius: number,
  height: number,
  x: number,
  y: number,
  z: number,
): CylinderGeometry {
  const g = new CylinderGeometry(radius, radius, height, 10);
  g.translate(x, y + height * 0.5, z);
  return g;
}

function horizontalBar(
  radius: number,
  length: number,
  x: number,
  y: number,
  z: number,
  direction: Vec2,
): CylinderGeometry {
  const g = new CylinderGeometry(radius, radius, length, 8);
  // Lay the cylinder down its own length, then aim it.
  g.rotateZ(Math.PI / 2);
  g.rotateY(-Math.atan2(direction.z, direction.x));
  g.translate(x + (direction.x * length) / 2, y, z + (direction.z * length) / 2);
  return g;
}

/**
 * A box whose **depth** axis is aimed along `facing`.
 *
 * `BoxGeometry` runs its depth along local +Z, and `rotateY(t)` sends +Z to
 * `(sin t, 0, cos t)` — so aiming it needs `atan2(x, z)`, not the `atan2(z, x)`
 * used everywhere else for headings. Reusing the heading formula here rotated
 * every signal housing by 90°, which turned its narrow side to the traffic and
 * swallowed the lamps inside the case.
 */
function box(
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  facing: Vec2,
): BoxGeometry {
  const g = new BoxGeometry(width, height, depth);
  g.rotateY(Math.atan2(facing.x, facing.z));
  g.translate(x, y, z);
  return g;
}

/**
 * A thin sign face, aimed back up the approach.
 *
 * Takes the centre rather than the pole it hangs on, so `signFace` is the only place that
 * knows how far clear of the pole a plate sits. It was both, and a port comparing against
 * one of them would have matched a face the renderer drew somewhere else.
 */
function plate(width: number, height: number, at: PartAt, heading: Vec2): BoxGeometry {
  const g = new BoxGeometry(width, height, 0.05);
  g.rotateY(Math.atan2(heading.x, heading.z));
  g.translate(at.x, at.y, at.z);
  return g;
}

const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3(1, 1, 1);
const _look = new Object3D();

/** Position a lamp disc facing back up the approach, toward oncoming traffic. */
/** The round lens every ordinary aspect is drawn with: a disc facing the driver. */
function lensGeometry(): CylinderGeometry {
  const geometry = new CylinderGeometry(LAMP_RADIUS, LAMP_RADIUS, 0.05, 12);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

/**
 * The arrow, pointing at the side the protected turn goes.
 *
 * Flat, and in the lens's own frame: `lampMatrix` turns local +Z to face back up
 * the approach, which leaves local +X on the driver's right. So the far side —
 * left where they drive on the right — is -X, and a left-hand network is the same
 * arrow mirrored. Mirroring reverses the winding, so the triangles are emitted the
 * other way round with it; a single-sided lens facing away is an arrow that
 * vanishes.
 */
function arrowGeometry(drivingSide: 'left' | 'right'): BufferGeometry {
  // The shape below points at -X, which is the driver's left: right where they
  // drive on the left, so that side is the same arrow mirrored.
  const mirror = drivingSide === 'right' ? 1 : -1;
  const triangles: [number, number][][] = [
    // The head, then the shaft as two triangles. Counter-clockwise seen from the
    // driver, which is what makes the face the one they can see.
    [[-ARROW_TIP, 0], [-ARROW_NECK, -ARROW_BARB], [-ARROW_NECK, ARROW_BARB]],
    [[-ARROW_NECK, -ARROW_SHAFT], [ARROW_TAIL, -ARROW_SHAFT], [ARROW_TAIL, ARROW_SHAFT]],
    [[-ARROW_NECK, -ARROW_SHAFT], [ARROW_TAIL, ARROW_SHAFT], [-ARROW_NECK, ARROW_SHAFT]],
  ];

  const points: number[] = [];
  for (const triangle of triangles) {
    const wound = mirror < 0 ? [...triangle].reverse() : triangle;
    for (const [x, y] of wound) points.push(x * LAMP_RADIUS * mirror, y * LAMP_RADIUS, 0);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * What a head shows with nobody driving: the cycle, and the whole of the lead
 * window with it.
 *
 * A preview has no traffic to actuate a lead — see `Traffic.holdLeads`, where a
 * running one ends the moment nothing is waiting for it — so it shows the window
 * the node allows rather than pretending to know. Which is the honest picture of
 * a junction nobody is using, and the reason `inLead` is in the contract: both
 * sides work the window out from the tick alone.
 */
function previewAspect(tick: number, ref: LampRef): SignalAspect {
  const aspect = signalAspect(tick, ref.phase, ref.stages);
  if (aspect !== 'green' || !ref.held) return aspect;
  return inLead(tick, ref.stages, SIGNAL_LEAD_TICKS) ? 'red' : aspect;
}

/** And the arrow beside it, lit for the same window. */
function previewLead(tick: number, ref: LampRef): boolean {
  return (
    signalAspect(tick, ref.phase, ref.stages) === 'green' &&
    inLead(tick, ref.stages, SIGNAL_LEAD_TICKS)
  );
}

function lampMatrix(x: number, y: number, z: number, heading: Vec2): Matrix4 {
  _pos.set(x, y, z);
  _look.position.copy(_pos);
  _look.lookAt(x + heading.x, y, z + heading.z);
  _quat.copy(_look.quaternion);
  return new Matrix4().compose(_pos, _quat, _scale);
}
