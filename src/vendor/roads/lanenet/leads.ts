import type { LaneGraph, Movement } from '../graph/LaneGraph';
import type { Arm, Junction } from '../graph/NetworkGraph';

/**
 * Who a protected lead at a signalised junction is for.
 *
 * The lead itself — `LaneNetworkNode.leadTicks`, and `Traffic.holdLeads` — is
 * the front of a stage in which the turns across the oncoming traffic go and
 * the throughs they cross wait. Two things have to agree about which junctions
 * get one and which approaches it serves: the bake, which stamps the window on
 * the node, and the signal heads, which have to put an arrow on the right mast
 * and only there. Both ask here, rather than each deciding for itself, because
 * an arrow over an approach whose drivers were never given a lead is the most
 * visible way for the two to fall out of step.
 */

/**
 * Which arms' far-side turns a lead at this junction would protect, in arm
 * order. Empty where the junction gets no lead at all.
 *
 * Asked for or refused by the node's own setting first. Left to itself, an arm
 * qualifies when its turn across the oncoming traffic has a lane of its own and
 * shares a green with a through movement from another arm — a crossroads or the
 * major road of a tee with turn pockets, and not a node whose turns have the
 * junction to themselves. A signalised node with one group has nothing to
 * protect the turn from.
 *
 * The lane of its own is the condition that makes the lead worth having: the
 * lead holds the throughs, and a turn queued behind a through in a shared lane
 * is held with them — the junction then stands empty for the length of the
 * lead, and on a two-lane grid that cost a fifth of the throughs for nothing.
 * So a shared far turn anywhere at the node refuses the lead for the whole
 * node, since the window is the node's and not the arm's.
 */
export function leadArms(
  junction: Junction,
  lanes: LaneGraph,
  phases: number[],
  drivingSide: 'left' | 'right',
): number[] {
  if (phases.length === 0 || junction.protectedLeft === false) return [];

  const far = drivingSide === 'right' ? 'left' : 'right';
  const moves = lanes.movements.filter((m) => m.junctionId === junction.id);
  const sharesALane = (turn: Movement): boolean =>
    moves.some((m) => m.kind === 'through' && m.from.id === turn.from.id);

  // Asked of every far turn at the node before any arm is judged, because the
  // refusal is the node's: an arm with a pocket of its own still goes without a
  // lead when the arm opposite would be held behind its own through traffic.
  if (junction.protectedLeft === null) {
    for (const turn of moves) if (turn.kind === far && sharesALane(turn)) return [];
  }

  // The same arm lookup the bake's `groupFor` uses, so a movement is in the
  // group its approach was given and no other. Taken once per lane rather than
  // searched per movement; the first arm wins, as a `findIndex` would give.
  const armOf = new Map<string, number>();
  for (let i = 0; i < junction.arms.length; i++) {
    for (const m of lanes.entering(junction.id, junction.arms[i])) {
      if (!armOf.has(m.from.id)) armOf.set(m.from.id, i);
    }
  }

  const arms: number[] = [];
  for (let at = 0; at < junction.arms.length; at++) {
    const turns = moves.filter((m) => m.kind === far && armOf.get(m.from.id) === at);
    if (turns.length === 0) continue;
    const crosses = moves.some((m) => {
      if (m.kind !== 'through') return false;
      const from = armOf.get(m.from.id);
      return from !== undefined && from !== at && phases[from] === phases[at];
    });
    if (crosses) arms.push(at);
  }
  return arms;
}

/**
 * The lanes traffic approaches a junction on from one arm, as the lane network
 * names them.
 *
 * The one vocabulary a signal head and a traffic simulation genuinely share. A
 * mast controls an approach; an approach is a set of lanes; and a lane keeps
 * its id through the bake, so a head can name the traffic it is standing over
 * to something that has never heard of an arm.
 */
export function approachLanes(junction: Junction, arm: Arm, lanes: LaneGraph): string[] {
  const out: string[] = [];
  for (const m of lanes.entering(junction.id, arm)) {
    if (!out.includes(m.from.id)) out.push(m.from.id);
  }
  return out;
}
