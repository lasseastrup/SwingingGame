/**
 * When each signalised node starts its cycle.
 *
 * Stage *lengths* say how the green is divided; they say nothing about where in
 * the hour the cycle begins, and every node in a bake starts at tick zero. On
 * one junction that is invisible. On two a hundred metres apart it decides
 * whether the road works: adjacent signals with the same cycle either agree
 * permanently or disagree permanently, and which of the two is decided by
 * nothing but the group index each movement happened to be assigned.
 *
 * The city map has nine signals and eight signal-to-signal blocks, and every
 * one of them measured at exactly 0% or exactly 100% overlap between the green
 * that releases a platoon and the green that has to receive it. Four were at
 * 0%. A block at 0% is worse than an isolated junction, because the cars let
 * out by the first signal are guaranteed to meet the second one red: the block
 * fills, `roomBeyond` then shuts the first signal for the rest of its own
 * green, and a movement with 45% of the cycle discharges at half its capacity.
 * One such block on that map held a queue of 147 cars for over half a minute
 * each and accounted for more standing time than the rest of the network put
 * together.
 *
 * So this is the missing half of the timing: an offset per node, chosen so a
 * platoon released by one signal reaches the next as it turns green. Traffic
 * engineers call it progression, and the arithmetic is the obvious one —
 *
 *     offset(B) = offset(A) + start(A, group out) - start(B, group in) + travel
 *
 * — the interest is entirely in choosing *which* pairs get to state it, since a
 * node with three signalised neighbours cannot satisfy all of them and the two
 * directions of one road can rarely both be satisfied at all. A spanning tree
 * settles that: every node takes its offset from exactly one neighbour, so the
 * constraints can never contradict each other and the answer never depends on
 * the order they were visited in.
 */
import type { LaneNetworkLane, LaneNetworkLink, LaneNetworkNode } from './LaneNetwork';
import { TICK, cycleTicksIn, stageOffset } from './LaneNetwork';

/** The parts of a baked network this needs. Kept narrow so it is easy to test. */
export interface Progressable {
  nodes: Pick<LaneNetworkNode, 'id' | 'control' | 'stages'>[];
  lanes: Pick<LaneNetworkLane, 'id' | 'length' | 'speed' | 'exits'>[];
  links: Pick<LaneNetworkLink, 'id' | 'to' | 'group' | 'nodeId'>[];
}

/** One block: the road between two signals, and the two greens that share it. */
interface Block {
  from: string;
  to: string;
  /** The stage at `from` that releases onto the block. */
  out: number;
  /** The stage at `to` that the block discharges into. */
  in: number;
  /** How long the block takes to drive, in ticks. */
  travel: number;
}

/**
 * How fast a platoon is assumed to cross a block, as a fraction of the posted
 * speed.
 *
 * A queue discharging from a stop does not reach the limit before the next
 * signal on a block this short, and an offset that assumes it does turns the
 * receiving green on before anybody can be there. Three quarters is the usual
 * rule of thumb and the answer is not sensitive to it: the offsets it produces
 * differ from the free-flow ones by a fraction of a stage.
 */
const PLATOON = 0.75;

/**
 * Where each signalised node should start its cycle, by node id.
 *
 * Nodes not in the map start at zero, which is what a node with no signalised
 * neighbour wants and what every node did before this existed.
 */
export function signalOffsets(net: Progressable): Map<string, number> {
  const signals = new Map(
    net.nodes.filter((n) => n.control === 'signals' && n.stages.length > 1).map((n) => [n.id, n]),
  );
  const offsets = new Map<string, number>();
  if (signals.size < 2) return offsets;

  const blocks = findBlocks(net, signals);
  if (blocks.length === 0) return offsets;

  // What each pair of neighbours wants, as one number: how much later than A
  // the node B should start. Both directions of the road vote, and both ends of
  // a two-way road usually want opposite things, so the pair needs one answer
  // out of several — see `agreed`.
  const wants = new Map<string, { a: string; b: string; cycle: number; deltas: number[] }>();
  for (const block of blocks) {
    const A = signals.get(block.from)!;
    const B = signals.get(block.to)!;
    const cycle = cycleTicksIn(A.stages);
    // Two nodes on different cycle lengths drift through every relative phase
    // no matter what offset either is given, so there is nothing to coordinate
    // and a number here would only be a number.
    if (cycle !== cycleTicksIn(B.stages)) continue;

    const delta =
      stageOffset(A.stages, block.out) - stageOffset(B.stages, block.in) + block.travel;
    // Keyed one way round whichever direction the block runs, so the two
    // directions of a road vote on the same question; the later one negates,
    // because B starting later than A is A starting earlier than B.
    const forward = block.from < block.to;
    const key = forward ? `${block.from}|${block.to}` : `${block.to}|${block.from}`;
    const entry = wants.get(key) ?? {
      a: forward ? block.from : block.to,
      b: forward ? block.to : block.from,
      cycle,
      deltas: [],
    };
    entry.deltas.push(wrap(forward ? delta : -delta, cycle));
    wants.set(key, entry);
  }
  if (wants.size === 0) return offsets;

  // A spanning tree over the signals, so every node takes its offset from one
  // neighbour and no node is handed two demands it cannot both meet. Grown
  // breadth-first from the best-attested pair, each node's neighbours tried in
  // the order of how many movements asked for them — a preference rather than a
  // guarantee, since the tree still keeps whichever constraint reaches a node
  // first. Ties are broken by node id so the answer never depends on the order
  // the lanes happened to be walked in.
  const ordered = [...wants.values()].sort(
    (p, q) => q.deltas.length - p.deltas.length || (p.a + p.b < q.a + q.b ? -1 : 1),
  );
  const near = new Map<string, { other: string; delta: number; cycle: number }[]>();
  const link = (from: string, to: string, delta: number, cycle: number) => {
    const list = near.get(from);
    if (list) list.push({ other: to, delta, cycle });
    else near.set(from, [{ other: to, delta, cycle }]);
  };
  for (const pair of ordered) {
    const delta = agreed(pair.deltas, pair.cycle);
    link(pair.a, pair.b, delta, pair.cycle);
    link(pair.b, pair.a, -delta, pair.cycle);
  }

  for (const root of ordered.map((p) => p.a)) {
    if (offsets.has(root)) continue;
    offsets.set(root, 0);
    const queue = [root];
    while (queue.length > 0) {
      const at = queue.shift()!;
      for (const step of near.get(at) ?? []) {
        if (offsets.has(step.other)) continue;
        offsets.set(step.other, wrap(offsets.get(at)! + step.delta, step.cycle));
        queue.push(step.other);
      }
    }
  }
  return offsets;
}

/** A tick count brought back inside one cycle, negatives included. */
function wrap(tick: number, cycle: number): number {
  return ((tick % cycle) + cycle) % cycle;
}

/** How far apart two phases of one cycle are, the short way round. */
function apart(a: number, b: number, cycle: number): number {
  const straight = Math.abs(a - b);
  return Math.min(straight, cycle - straight);
}

/**
 * One offset out of everything the movements over a block asked for.
 *
 * The *median* of a set of phases, which is not the median of a set of numbers:
 * the middle of "one tick before the cycle ends" and "one tick after it begins"
 * is half a cycle from both, and picking either of them instead would make the
 * answer depend on which movement was seen first. So it is the tick whose total
 * distance to the demands, measured the short way round, is least.
 *
 * The median rather than the mean, and that is measured rather than tidy: on
 * the city map the mean left 45 of the 100 signal-to-signal blocks opening for
 * under a quarter of the platoon that arrives at them, and the median leaves 31
 * — including the block that started this, which goes from never open to open
 * for 92% of its platoon. A junction's demands are not a cloud around one
 * answer, they are two or three sharply different ones, and a mean sits
 * between them serving none while a median sits on the one most movements
 * asked for.
 *
 * Found by trying every tick of the cycle, rather than by the usual trick of
 * averaging unit vectors. The vector mean needs `sin`, `cos` and `atan2`, none
 * of which any language guarantees to the last bit, and this is a number the
 * C# build has to agree with to the tick or every signal it builds sits on a
 * different phase from the reference's. A cycle is a few hundred ticks and a
 * block has a handful of movements, so exhausting it costs nothing.
 */
function agreed(deltas: number[], cycle: number): number {
  let best = 0;
  let least = Infinity;
  for (let at = 0; at < cycle; at++) {
    let cost = 0;
    for (const delta of deltas) {
      cost += apart(at, delta, cycle);
    }
    // Strictly less, so the earliest tick wins a tie and the answer does not
    // depend on the order the cycle happened to be walked in.
    if (cost < least) {
      least = cost;
      best = at;
    }
  }
  return best;
}

/** Every stretch of road that runs from one signal straight to the next. */
function findBlocks(net: Progressable, signals: Map<string, unknown>): Block[] {
  const linkById = new Map(net.links.map((l) => [l.id, l]));
  const arriving = new Map<string, LaneNetworkLink['id'][]>();
  for (const link of net.links) {
    if (!link.nodeId || !signals.has(link.nodeId)) continue;
    const list = arriving.get(link.to);
    if (list) list.push(link.id);
    else arriving.set(link.to, [link.id]);
  }

  const blocks: Block[] = [];
  for (const lane of net.lanes) {
    const inbound = arriving.get(lane.id);
    if (!inbound) continue;
    // Free-flow would be the length over the limit; a platoon that started from
    // a standstill has not got there, hence `PLATOON`.
    const travel = Math.round(lane.length / Math.max(lane.speed * PLATOON, 1) / TICK);
    for (const outId of lane.exits) {
      const out = linkById.get(outId);
      if (!out?.nodeId || !signals.has(out.nodeId)) continue;
      for (const inId of inbound) {
        const into = linkById.get(inId)!;
        // A lane that leaves a node and comes straight back to it is a
        // roundabout's ring, not a block between two signals.
        if (into.nodeId === out.nodeId) continue;
        blocks.push({
          from: into.nodeId!,
          to: out.nodeId,
          out: into.group,
          in: out.group,
          travel,
        });
      }
    }
  }
  return blocks;
}
