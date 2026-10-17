import { Vector3 } from 'three';
import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import { armKey, NetworkGraph, type Arm, type Junction } from '../../../src/vendor/roads/graph/NetworkGraph';
import type { TrafficControl } from '../../../src/vendor/roads/graph/classify';
import { LaneGraph } from '../../../src/vendor/roads/graph/LaneGraph';
import { bakeLaneNetwork } from '../../../src/vendor/roads/lanenet/bake';
import { assignPhases } from '../../../src/vendor/roads/props/TrafficControl';
import type { LaneNetwork } from '../../../src/vendor/roads/lanenet/LaneNetwork';
import { Bodies } from '../../../src/vendor/roads/traffic/Bodies';
import { bakeWalkNetwork } from '../../../src/vendor/roads/walknet/bake';
import type { WalkNetwork } from '../../../src/vendor/roads/walknet/WalkNetwork';

export const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

export function networkWith(...splines: Vector3[][]): RoadNetwork {
  const network = new RoadNetwork();
  for (const points of splines) network.addSpline(points);
  return network;
}

/**
 * The bodies for a baked network.
 *
 * The simulation does not work out where a vehicle is in the world any more — see
 * `traffic/Bodies.ts` — so a test that asks about positions or facings drives this
 * alongside it, `sync` for every `update`.
 */
export function bodiesOn(net: LaneNetwork): Bodies {
  const bodies = new Bodies();
  bodies.setNetwork(net);
  return bodies;
}

export function graphOf(network: RoadNetwork): NetworkGraph {
  const graph = new NetworkGraph();
  graph.build(network, { clusterRadius: 4 });
  return graph;
}

/** Junctions that actually produce geometry, i.e. three arms or more. */
export function realJunctions(graph: NetworkGraph) {
  return graph.junctions.filter((j) => j.arms.length >= 3);
}

export interface BuildOptions {
  turnPockets?: boolean;
  /** Build every three-or-more-arm node as a roundabout. */
  roundabouts?: boolean;
  /** Let a median block the turns that would have to cross it, at every node. */
  medianBlocks?: boolean;
  /** Divide every signalised node's green by these weights, one per group. */
  greenSplit?: number[];
  /** Circulating lanes to ask each of them for. One unless said otherwise. */
  roundaboutLanes?: number;
  /**
   * Arms to take the crossing off, as `(junction, arm) => boolean`.
   *
   * Resolved against a first-pass graph, the same two-step the application does:
   * a node has no key until one has been derived, and an arm has no `armKey`
   * until it exists.
   */
  noCrossing?(junction: Junction, arm: Arm): boolean;
  /**
   * Control to set on every three-or-more-arm node, as the user would.
   *
   * Resolved against a first-pass graph for the same reason `noCrossing` is: a
   * node has no key to override until a graph has derived one.
   */
  control?: TrafficControl;
}

/** The lane layer for a network, with its graph. */
export function lanesOf(
  network: RoadNetwork,
  options: BuildOptions = {},
): { graph: NetworkGraph; lanes: LaneGraph } {
  const graph = new NetworkGraph();
  const keys = roundaboutKeys(network, options);
  graph.build(network, {
    clusterRadius: 4,
    turnPockets: options.turnPockets,
    controlOverrides: controlsFor(network, options),
    roundabouts: keys,
    roundaboutRadii:
      keys && options.roundaboutLanes
        ? new Map([...keys].map((k) => [k, { lanes: options.roundaboutLanes! }]))
        : undefined,
    crossingsOff: crossingsOff(network, options),
    medianBlocksTurnsAt: medianKeys(network, options),
    greenSplitAt: splitKeys(network, options),
  });
  const lanes = new LaneGraph();
  lanes.build(graph, network);
  return { graph, lanes };
}

/** Per-node control overrides, keyed the way the application keys them. */
function controlsFor(
  network: RoadNetwork,
  options: BuildOptions,
): Map<string, TrafficControl> | undefined {
  if (!options.control) return undefined;
  const first = new NetworkGraph();
  first.build(network, { clusterRadius: 4 });
  return new Map(
    realJunctions(first).map((j) => [first.keyFor(j.id), options.control!] as const),
  );
}

/** The green split to apply at every node, keyed as the application keys them. */
function splitKeys(
  network: RoadNetwork,
  options: BuildOptions,
): Map<string, number[]> | undefined {
  if (!options.greenSplit) return undefined;
  const first = new NetworkGraph();
  first.build(network, { clusterRadius: 4 });
  return new Map(
    realJunctions(first).map((j) => [first.keyFor(j.id), options.greenSplit!] as const),
  );
}

/** Node keys whose median blocks the turns across it, keyed as the application keys them. */
function medianKeys(
  network: RoadNetwork,
  options: BuildOptions,
): Map<string, boolean> | undefined {
  if (options.medianBlocks === undefined) return undefined;
  const first = new NetworkGraph();
  first.build(network, { clusterRadius: 4 });
  return new Map(
    realJunctions(first).map((j) => [first.keyFor(j.id), options.medianBlocks!] as const),
  );
}

/**
 * Node keys to build as roundabouts.
 *
 * The keys come from a first-pass graph because a node has no identity until
 * one has been derived — which is the same dance the application does when it
 * applies a saved per-node setting.
 */
function roundaboutKeys(network: RoadNetwork, options: BuildOptions): Set<string> | undefined {
  if (!options.roundabouts) return undefined;
  const first = new NetworkGraph();
  first.build(network, { clusterRadius: 4 });
  return new Set(first.junctions.filter((j) => j.arms.length >= 3).map((j) => first.keyFor(j.id)));
}

function crossingsOff(
  network: RoadNetwork,
  options: BuildOptions,
): Map<string, Set<string>> | undefined {
  if (!options.noCrossing) return undefined;
  const first = new NetworkGraph();
  first.build(network, { clusterRadius: 4 });

  const out = new Map<string, Set<string>>();
  for (const junction of first.junctions) {
    const off = junction.arms.filter((a) => options.noCrossing!(junction, a)).map(armKey);
    if (off.length > 0) out.set(first.keyFor(junction.id), new Set(off));
  }
  return out;
}

/** The baked lane network a traffic system would be handed. */
export function bakeOf(network: RoadNetwork, options: BuildOptions = {}): LaneNetwork {
  const { graph, lanes } = lanesOf(network, options);
  return bakeLaneNetwork(network, graph, lanes, { phasesFor: assignPhases });
}

/** The walk network a pedestrian system would be handed. */
export function walkOf(network: RoadNetwork, options: BuildOptions = {}): WalkNetwork {
  const { graph, lanes } = lanesOf(network, options);
  return bakeWalkNetwork(network, graph, { groupsFor: (j) => assignPhases(j, lanes) });
}
