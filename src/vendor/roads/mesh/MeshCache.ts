import { Group, Mesh, type MeshStandardMaterial } from 'three';
import type { RoadNetwork } from '../model/RoadNetwork';
import type { MaterialKey, Profile } from '../model/Profile';
import {
  NetworkGraph,
  type GraphBuildOptions,
  type RoundaboutOverride,
} from '../graph/NetworkGraph';
import { LaneGraph } from '../graph/LaneGraph';
import type { TrafficControl } from '../graph/classify';
import type { BuildQuality } from '../core/dirty';
import { newBuckets, type GeoBuckets } from './GeoBuilder';
import { ProfileEvaluator } from './ProfileEvaluator';
import { buildRoadSegment, type SegmentResult } from './RoadSegmentBuilder';
import { buildEdgeMarkings, buildLinkMarkings, buildPlacedCrossing } from './Markings';
import { buildTurnArrows } from './TurnArrows';
import { buildJunction } from './JunctionBuilder';
import { buildLinks, majorRuns } from './LinkBuilder';

export interface NodeSettingsJSON {
  controls: [string, TrafficControl][];
  /**
   * Nodes told to flare turn pockets or not to, against the network's default.
   *
   * Optional, because a file written before this existed has said nothing about
   * any node — which is exactly what an absent key means anyway.
   */
  pockets?: [string, boolean][];
  /** And approaches within a node that are not to be flared, by node key then `armKey`. */
  pocketsOff?: [string, string[]][];
  /** Nodes where a median stops the turns that would cross it. */
  medians?: [string, boolean][];
  protectedLefts?: [string, boolean][];
  /**
   * Nodes whose green is split unevenly between their groups, as one weight per
   * group. Absent means an even split, which is what every junction had before
   * anybody could ask for anything else.
   */
  greenSplits?: [string, number[]][];
  roundabouts: string[];
  /**
   * Nodes whose surface tilts to fit the roads through them rather than lying flat. Optional,
   * because a file written before this existed tilted nothing — which is what an absent key says.
   */
  tilts?: string[];
  /**
   * Pinned radii. A bare number is the older form, when only the outer radius
   * could be pinned; it is still read so save files made before the island
   * became adjustable keep working.
   */
  radii: [string, RoundaboutOverride | number][];
  /**
   * Arms with the crossing switched off, as node key and `armKey`s.
   *
   * Stored as what has been turned *off* rather than what is on, so a file
   * written before this existed loads with every crossing in place, and an arm
   * that appears at a node later gets one without anything being written.
   */
  crossingsOff?: [string, string[]][];
  /**
   * Which arms are the major road at a priority junction, as node key and
   * `armKey`s. Absent for a node means the geometry decides, so a file written
   * before this existed loads with exactly the junctions it had.
   */
  majorArms?: [string, string[]][];
}

export interface BuildStats {
  quality: BuildQuality;
  splines: number;
  edges: number;
  junctions: number;
  triangles: number;
  drawCalls: number;
  milliseconds: number;
  /**
   * The worst bend in the network that the cross-section did not fit round, if there is one.
   *
   * Reported rather than left to be noticed. The geometry is right either way — the sweep trims the
   * offsets that would fold and paves the corner — but the road is then built as a corner rather
   * than as a curve, with a mitred kerb and no pavement round the inside of it, and that is worth
   * knowing about a road somebody drew as a curve.
   */
  tight: { metres: number; u: number; splineId: string } | null;
}

/** Resolution multipliers applied while the user is mid-drag. */
const DRAFT_SEGMENT_SCALE = 3;
const DRAFT_ANGLE_SCALE = 3;

/**
 * Turns the authored network into scene geometry.
 *
 * ## Rebuild strategy
 *
 * This rebuilds the whole network on every change rather than tracking dirty
 * subsets. That is a considered choice, not an omission: at prototype scale the
 * full rebuild lands in single-digit milliseconds (see the on-screen stats),
 * and the thing that actually protects interactivity is the draft/full split —
 * while the pointer is down the resolution targets are relaxed and markings and
 * crossings are skipped entirely, then one full build runs on release.
 *
 * Dirty-subset invalidation would add a per-entity cache, arm-level
 * invalidation and a whole class of stale-geometry bugs to save time that is
 * not currently being lost. The seam to add it is `buildInto` — it already
 * walks edges and junctions independently.
 *
 * Geometry is accumulated per material and emitted as one mesh each, so draw
 * calls stay flat as the network grows.
 */
export class RoadMeshBuilder {
  readonly group = new Group();
  readonly graph = new NetworkGraph();
  /** Lanes and the turns between them, derived from the graph on every build. */
  readonly lanes = new LaneGraph();

  private readonly meshes = new Map<MaterialKey, Mesh>();
  private readonly controlOverrides = new Map<string, TrafficControl>();
  private readonly pocketOverrides = new Map<string, boolean>();
  private readonly pocketsOff = new Map<string, Set<string>>();
  private readonly medianOverrides = new Map<string, boolean>();
  private readonly protectedLeftOverrides = new Map<string, boolean>();
  private readonly greenSplitOverrides = new Map<string, number[]>();
  private readonly majorArmOverrides = new Map<string, Set<string>>();
  private readonly roundabouts = new Set<string>();
  /** Nodes asked to tilt — see `setTilt`. */
  private readonly tilts = new Set<string>();
  private readonly roundaboutSizes = new Map<string, RoundaboutOverride>();
  private readonly crossingsOff = new Map<string, Set<string>>();

  /** The tightest bend seen while the current build walks its edges; see `BuildStats.tight`. */
  private tight: { metres: number; u: number; splineId: string } | null = null;

  lastStats: BuildStats = {
    quality: 'full',
    splines: 0,
    edges: 0,
    junctions: 0,
    triangles: 0,
    drawCalls: 0,
    milliseconds: 0,
    tight: null,
  };

  constructor(private readonly materials: Record<MaterialKey, MeshStandardMaterial>) {
    this.group.name = 'roads';
  }

  setControl(nodeKey: string, control: TrafficControl): void {
    if (control === 'auto') this.controlOverrides.delete(nodeKey);
    else this.controlOverrides.set(nodeKey, control);
  }

  /**
   * Whether this node flares turn pockets: `'auto'` to follow the default.
   *
   * Three states rather than a boolean, because a node nobody has touched has
   * not said "no", it has said nothing — and a later change to the default
   * should reach it.
   */
  setPockets(nodeKey: string, want: 'auto' | 'on' | 'off'): void {
    if (want === 'auto') this.pocketOverrides.delete(nodeKey);
    else this.pocketOverrides.set(nodeKey, want === 'on');
  }

  /** Whether a median at this node stops the turns across it: `'auto'` is the default. */
  setMedian(nodeKey: string, want: 'auto' | 'on' | 'off'): void {
    if (want === 'auto') this.medianOverrides.delete(nodeKey);
    else this.medianOverrides.set(nodeKey, want === 'on');
  }

  /** Whether a signalised node gives its turns a protected lead: `'auto'` lets the bake decide. */
  setProtectedLeft(nodeKey: string, want: 'auto' | 'on' | 'off'): void {
    if (want === 'auto') this.protectedLeftOverrides.delete(nodeKey);
    else this.protectedLeftOverrides.set(nodeKey, want === 'on');
  }

  /**
   * How this node's green is divided between its groups, as one weight per group.
   *
   * Weights rather than seconds, and an all-equal list rather than nothing, so
   * that the caller has something to put on a slider without having to know what
   * "no override" would have produced. Anything all-equal is dropped on the way
   * in: an even split is what the bake does anyway, and storing it would put a
   * setting in the save file that says nothing.
   */
  setGreenSplit(nodeKey: string, weights: readonly number[]): void {
    const same = weights.every((w) => w === weights[0]);
    if (weights.length === 0 || same) this.greenSplitOverrides.delete(nodeKey);
    else this.greenSplitOverrides.set(nodeKey, [...weights]);
  }

  greenSplitFor(nodeKey: string, groups: number): number[] {
    const set = this.greenSplitOverrides.get(nodeKey);
    if (set && set.length === groups) return [...set];
    return new Array(Math.max(groups, 0)).fill(1);
  }

  protectedLeftFor(nodeKey: string): 'auto' | 'on' | 'off' {
    const set = this.protectedLeftOverrides.get(nodeKey);
    return set === undefined ? 'auto' : set ? 'on' : 'off';
  }

  medianFor(nodeKey: string): 'auto' | 'on' | 'off' {
    const set = this.medianOverrides.get(nodeKey);
    return set === undefined ? 'auto' : set ? 'on' : 'off';
  }

  pocketsFor(nodeKey: string): 'auto' | 'on' | 'off' {
    const set = this.pocketOverrides.get(nodeKey);
    return set === undefined ? 'auto' : set ? 'on' : 'off';
  }

  controlFor(nodeKey: string): TrafficControl {
    return this.controlOverrides.get(nodeKey) ?? 'auto';
  }

  setRoundabout(nodeKey: string, on: boolean): void {
    if (on) this.roundabouts.add(nodeKey);
    else {
      this.roundabouts.delete(nodeKey);
      this.roundaboutSizes.delete(nodeKey);
    }
  }

  isRoundabout(nodeKey: string): boolean {
    return this.roundabouts.has(nodeKey);
  }

  /** Tilt a junction to fit the roads through it, or lay it flat again. See `GraphBuildOptions.tiltAt`. */
  setTilt(nodeKey: string, on: boolean): void {
    if (on) this.tilts.add(nodeKey);
    else this.tilts.delete(nodeKey);
  }

  isTilted(nodeKey: string): boolean {
    return this.tilts.has(nodeKey);
  }

  /**
   * Pin one of a roundabout's radii, or pass undefined to hand it back to the
   * automatic sizing. The two are independent: an island can be pinned while
   * the outer edge still follows the approaches, and the other way round.
   */
  setRoundaboutRadius(
    nodeKey: string,
    part: keyof RoundaboutOverride,
    radius: number | undefined,
  ): void {
    const current = { ...this.roundaboutSizes.get(nodeKey) };
    if (radius === undefined) delete current[part];
    else current[part] = radius;

    // Emptied of everything, not just of radii: the lane count lives in the
    // same record, and handing the sizing back to the approaches must not also
    // quietly hand back a second circulating lane the user asked for.
    if (Object.values(current).every((value) => value === undefined)) {
      this.roundaboutSizes.delete(nodeKey);
    } else {
      this.roundaboutSizes.set(nodeKey, current);
    }
  }

  /**
   * How many lanes this roundabout circulates in. One is the default and
   * clears the setting; the ring widens to fit anything more.
   */
  setRoundaboutLanes(nodeKey: string, lanes: number): void {
    this.setRoundaboutRadius(nodeKey, 'lanes', lanes > 1 ? lanes : undefined);
  }

  /** The radii pinned on a node, empty when it is sizing itself. */
  roundaboutSize(nodeKey: string): RoundaboutOverride {
    return this.roundaboutSizes.get(nodeKey) ?? {};
  }

  /** Paint a pedestrian crossing across one arm of a node, or stop. */
  setArmCrossing(nodeKey: string, armKey: string, on: boolean): void {
    if (on) {
      const off = this.crossingsOff.get(nodeKey);
      off?.delete(armKey);
      if (off?.size === 0) this.crossingsOff.delete(nodeKey);
      return;
    }
    let off = this.crossingsOff.get(nodeKey);
    if (!off) this.crossingsOff.set(nodeKey, (off = new Set()));
    off.add(armKey);
  }

  armCrossing(nodeKey: string, armKey: string): boolean {
    return !this.crossingsOff.get(nodeKey)?.has(armKey);
  }

  /**
   * Name the arms that are the major road at a priority node, or hand it back
   * to the geometry with an empty list.
   *
   * Set wholesale rather than an arm at a time, because a major road is a
   * *pair* and setting one end of it at a time would leave a junction with one
   * priority arm in between the two calls — a state nobody asked for that the
   * mesh would rebuild in.
   */
  setMajorArms(nodeKey: string, armKeys: readonly string[]): void {
    if (armKeys.length === 0) this.majorArmOverrides.delete(nodeKey);
    else this.majorArmOverrides.set(nodeKey, new Set(armKeys));
  }

  /** What has been authored there, empty meaning nothing and so the geometry. */
  majorArmsFor(nodeKey: string): string[] {
    return [...(this.majorArmOverrides.get(nodeKey) ?? [])];
  }

  /** Flare one approach of a node, or leave it alone whatever the node says. */
  setArmPocket(nodeKey: string, armKey: string, on: boolean): void {
    if (on) {
      const off = this.pocketsOff.get(nodeKey);
      off?.delete(armKey);
      if (off?.size === 0) this.pocketsOff.delete(nodeKey);
      return;
    }
    let off = this.pocketsOff.get(nodeKey);
    if (!off) this.pocketsOff.set(nodeKey, (off = new Set()));
    off.add(armKey);
  }

  armPocket(nodeKey: string, armKey: string): boolean {
    return !this.pocketsOff.get(nodeKey)?.has(armKey);
  }

  /** Everything the user has pinned to individual nodes, for save files. */
  nodeSettings(): NodeSettingsJSON {
    return {
      controls: [...this.controlOverrides.entries()],
      pockets: [...this.pocketOverrides.entries()],
      pocketsOff: [...this.pocketsOff.entries()].map(([k, v]) => [k, [...v]] as [string, string[]]),
      medians: [...this.medianOverrides.entries()],
      protectedLefts: [...this.protectedLeftOverrides.entries()],
      greenSplits: [...this.greenSplitOverrides.entries()],
      majorArms: [...this.majorArmOverrides].map(([key, arms]) => [key, [...arms]]),
      roundabouts: [...this.roundabouts],
      tilts: [...this.tilts],
      radii: [...this.roundaboutSizes.entries()],
      crossingsOff: [...this.crossingsOff].map(([key, arms]) => [key, [...arms]]),
    };
  }

  loadNodeSettings(data: NodeSettingsJSON | undefined): void {
    this.controlOverrides.clear();
    this.pocketOverrides.clear();
    this.pocketsOff.clear();
    this.medianOverrides.clear();
    this.protectedLeftOverrides.clear();
    this.greenSplitOverrides.clear();
    this.majorArmOverrides.clear();
    this.roundabouts.clear();
    this.tilts.clear();
    this.roundaboutSizes.clear();
    this.crossingsOff.clear();
    if (!data) return;
    for (const [key, control] of data.controls ?? []) this.controlOverrides.set(key, control);
    for (const [key, on] of data.pockets ?? []) this.pocketOverrides.set(key, on);
    for (const [key, arms] of data.pocketsOff ?? []) this.pocketsOff.set(key, new Set(arms));
    for (const [key, on] of data.medians ?? []) this.medianOverrides.set(key, on);
    for (const [key, on] of data.protectedLefts ?? []) this.protectedLeftOverrides.set(key, on);
    for (const [key, w] of data.greenSplits ?? []) this.greenSplitOverrides.set(key, [...w]);
    for (const [key, arms] of data.majorArms ?? []) this.majorArmOverrides.set(key, new Set(arms));
    for (const key of data.roundabouts ?? []) this.roundabouts.add(key);
    for (const key of data.tilts ?? []) this.tilts.add(key);
    for (const [key, radius] of data.radii ?? []) {
      this.roundaboutSizes.set(key, typeof radius === 'number' ? { outer: radius } : radius);
    }
    for (const [key, arms] of data.crossingsOff ?? []) this.crossingsOff.set(key, new Set(arms));
  }

  rebuild(network: RoadNetwork, quality: BuildQuality = 'full'): BuildStats {
    const started = performance.now();

    const options: GraphBuildOptions = {
      clusterRadius: 4,
      controlOverrides: this.controlOverrides,
      turnPocketsAt: this.pocketOverrides,
      turnPocketsOffAt: this.pocketsOff,
      medianBlocksTurnsAt: this.medianOverrides,
      protectedLeftAt: this.protectedLeftOverrides,
      greenSplitAt: this.greenSplitOverrides,
      majorArmsAt: this.majorArmOverrides,
      roundabouts: this.roundabouts,
      tiltAt: this.tilts,
      roundaboutRadii: this.roundaboutSizes,
      crossingsOff: this.crossingsOff,
    };
    this.graph.build(network, options);
    this.lanes.build(this.graph, network);

    const buckets = newBuckets();
    this.tight = null;
    this.buildInto(network, buckets, quality);
    const triangles = this.commit(buckets);

    this.lastStats = {
      quality,
      tight: this.tight,
      splines: network.splines.size,
      edges: this.graph.edges.length,
      junctions: this.graph.junctions.filter((j) => j.arms.length >= 3).length,
      triangles,
      drawCalls: this.meshes.size,
      milliseconds: performance.now() - started,
    };
    return this.lastStats;
  }

  private buildInto(network: RoadNetwork, buckets: GeoBuckets, quality: BuildQuality): void {
    const detailed = quality === 'full';

    // Relax the resolution targets for a draft build by swapping in a modified
    // settings object; the builders read resolution from the network, so this
    // keeps the draft path from duplicating any of their logic.
    const original = network.settings.resolution;
    if (!detailed) {
      network.settings = {
        ...network.settings,
        resolution: {
          maxSegmentLength: original.maxSegmentLength * DRAFT_SEGMENT_SCALE,
          maxAngleDeg: original.maxAngleDeg * DRAFT_ANGLE_SCALE,
        },
      };
    }

    try {
      const evaluator = new ProfileEvaluator(network, this.graph);

      // Kept, because the link between two road ends is lofted from the rings
      // the segments actually finished on rather than resolved from the splines
      // a second time.
      const segments = new Map<string, SegmentResult>();
      for (const edge of this.graph.edges) {
        const segment = buildRoadSegment(edge, network, this.graph, evaluator, buckets);
        if (!segment) continue;
        segments.set(edge.id, segment);
        if (segment.tight && segment.tight.metres > (this.tight?.metres ?? 0)) {
          this.tight = { ...segment.tight, splineId: edge.splineId };
        }
        if (detailed) {
          buildEdgeMarkings(edge, segment, network, evaluator, buckets);
          buildTurnArrows(edge, segment, this.lanes, buckets);
        }
      }

      for (const junction of this.graph.junctions) {
        buildJunction(junction, network, buckets, { markings: detailed });
      }
      const links = buildLinks(this.graph, segments, buckets, {
        groundY: network.settings.groundY,
      });
      if (detailed) {
        for (const link of links) buildLinkMarkings(link, evaluator, buckets);
        // And the road that runs through a priority junction, which is paved by
        // the apron but marked by nobody else. See `majorRuns`.
        for (const run of majorRuns(this.graph, segments)) {
          buildLinkMarkings(run, evaluator, buckets);
        }
      }

      if (detailed) {
        const { crosswalks, stopLines } = network.settings.junction;
        for (const crossing of this.graph.placedCrossings) {
          const spline = network.splines.get(crossing.splineId);
          if (!spline) continue;
          buildPlacedCrossing(
            crossing,
            spline,
            evaluator.crossSectionAt(crossing.splineId, crossing.u),
            buckets,
            {
              bars: crosswalks,
              // A zebra has no signal, so a stop line at one would be telling
              // drivers to stop at a crossing nobody is on.
              stopLines: stopLines && crossing.signals,
              drivingSide: network.settings.drivingSide,
            },
          );
        }
      }
    } finally {
      if (!detailed) {
        network.settings = { ...network.settings, resolution: original };
      }
    }
  }

  /** Swap the accumulated geometry into the scene, disposing what it replaces. */
  private commit(buckets: GeoBuckets): number {
    let triangles = 0;

    for (const [key, builder] of buckets) {
      if (builder.isEmpty) continue;
      const geometry = builder.toGeometry();
      triangles += (geometry.getIndex()?.count ?? 0) / 3;

      let mesh = this.meshes.get(key);
      if (!mesh) {
        mesh = new Mesh(geometry, this.materials[key]);
        mesh.name = `road:${key}`;
        mesh.castShadow = key !== 'grass';
        mesh.receiveShadow = true;
        // Painted markings are coplanar overlays; they must not write depth
        // ahead of the surface they sit on.
        if (key === 'paintWhite' || key === 'paintYellow') mesh.castShadow = false;
        this.meshes.set(key, mesh);
        this.group.add(mesh);
      } else {
        mesh.geometry.dispose();
        mesh.geometry = geometry;
      }
      mesh.visible = true;
    }

    // Hide meshes whose material produced nothing this pass rather than
    // deleting them — the next edit will very likely need them again.
    for (const [key, mesh] of this.meshes) {
      if (!buckets.has(key) || buckets.get(key)!.isEmpty) mesh.visible = false;
    }

    return triangles;
  }

  /** Profiles currently in use, for the inspector's presets list. */
  usedProfiles(network: RoadNetwork): Profile[] {
    const ids = new Set<string>();
    for (const list of network.sections.values()) {
      for (const span of list.spans) ids.add(span.profileId);
    }
    return [...ids].map((id) => network.profile(id));
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) {
      mesh.geometry.dispose();
      this.group.remove(mesh);
    }
    this.meshes.clear();
  }
}
