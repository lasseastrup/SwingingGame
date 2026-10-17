import { TICK, type LaneNetwork } from './LaneNetwork';

/**
 * The lane network as a file.
 *
 * `LaneNetwork.ts` is the contract; this is the contract with an envelope
 * round it, for the case where the producer and the consumer are not in the
 * same process — or the same engine. A Unity traffic package reads this before
 * a Unity road package exists to hand it a network in memory, and the parity
 * fixtures a C# port is checked against are files in this shape.
 *
 * The envelope carries the three things a consumer cannot recover from the
 * lanes themselves:
 *
 * - **`version`**, so a reader can refuse a file it does not understand rather
 *   than misread it.
 * - **`handedness`**. Every `left`/`right` in the network — a neighbour's side,
 *   a turn — is the driver's, which only means something once you know which
 *   hand the coordinate frame is. three.js is right-handed and Unity is
 *   left-handed, so a file baked here and read there has to be reflected (one
 *   axis negated) to keep those labels true. Marking the frame is what lets a
 *   reader decide that for itself, and lets a network baked in the other frame
 *   say so and be read verbatim.
 * - **`drivingSide`**, which is a setting of the road system rather than a
 *   property of any lane, and which the traffic needs to know which turn is the
 *   easy one.
 *
 * `tick` is included so a reader can check its clock against the one the
 * signal stages were rounded to, since `stageTicks` is meaningless at any other
 * rate.
 *
 * ## Numbers
 *
 * Coordinates and distances are written by `JSON.stringify`, which emits the
 * shortest decimal that reads back to the same double. Any correct parser —
 * .NET's `double.Parse` since Core 3.0 included — returns the identical bits,
 * so a network survives the round trip exactly and a run on the parsed copy is
 * the same run. `tests/fixtures.test.ts` asserts it.
 */

export const LANE_NETWORK_FILE_VERSION = 1;

/** Which hand the coordinate frame is. three.js and this prototype are right. */
export type Handedness = 'left' | 'right';

export interface LaneNetworkFile extends LaneNetwork {
  version: typeof LANE_NETWORK_FILE_VERSION;
  handedness: Handedness;
  /** Seconds per simulation tick the stage lengths were rounded to. */
  tick: number;
  drivingSide: 'left' | 'right';
}

/** Wrap a baked network for writing. This prototype's frame is right-handed. */
export function toLaneNetworkFile(
  network: LaneNetwork,
  drivingSide: 'left' | 'right',
): LaneNetworkFile {
  return {
    version: LANE_NETWORK_FILE_VERSION,
    handedness: 'right',
    tick: TICK,
    drivingSide,
    lanes: network.lanes,
    links: network.links,
    nodes: network.nodes,
    portals: network.portals,
  };
}

/**
 * Read a file back, refusing one from another version or another clock.
 *
 * Structural validation stops at the envelope. The body is the contract, and
 * a reader that checked every field of it would be a second copy of the
 * contract's definition to keep in step with the first.
 */
export function fromLaneNetworkFile(data: unknown): LaneNetworkFile {
  if (typeof data !== 'object' || data === null) throw new Error('lane network file: not an object');
  const file = data as Partial<LaneNetworkFile>;
  if (file.version !== LANE_NETWORK_FILE_VERSION) {
    throw new Error(
      `lane network file: version ${String(file.version)}, expected ${LANE_NETWORK_FILE_VERSION}`,
    );
  }
  if (file.handedness !== 'left' && file.handedness !== 'right') {
    throw new Error(`lane network file: handedness ${String(file.handedness)}`);
  }
  if (file.tick !== TICK) {
    throw new Error(`lane network file: tick ${String(file.tick)} s, this simulation runs at ${TICK}`);
  }
  if (file.drivingSide !== 'left' && file.drivingSide !== 'right') {
    throw new Error(`lane network file: drivingSide ${String(file.drivingSide)}`);
  }
  for (const key of ['lanes', 'links', 'nodes', 'portals'] as const) {
    if (!Array.isArray(file[key])) throw new Error(`lane network file: '${key}' is not an array`);
  }
  // Written before protected turns existed: no lead.
  for (const node of file.nodes!) if (node.leadTicks === undefined) node.leadTicks = 0;
  // Written before signals were coordinated: every cycle started together.
  for (const node of file.nodes!) if (node.offsetTicks === undefined) node.offsetTicks = 0;
  return file as LaneNetworkFile;
}
