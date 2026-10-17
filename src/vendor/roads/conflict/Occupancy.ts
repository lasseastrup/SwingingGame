/**
 * A shared, optional channel for "somebody is standing here".
 *
 * ## Why this exists rather than the two simulations talking
 *
 * Traffic and pedestrians must not import each other — that is the whole point
 * of the split, and a package that reaches into another is one package with two
 * directories. But they do share tarmac: a car turning across a crossing and a
 * person on it want the same three square metres, and neither can see the other
 * through a contract that describes only roads or only footways.
 *
 * So they share this instead, and it is deliberately the smallest thing that
 * solves the problem. It knows nothing about vehicles, people, speed, geometry
 * or time. It is a set of names, and who is standing on each. Either simulation
 * runs perfectly well without one — `undefined` and the behaviour is exactly
 * what it was before this file existed — which is what keeps it an *optional*
 * dependency rather than a third thing you must ship.
 *
 * The tell that this has stopped being the right shape, if it ever does: the
 * moment it needs to know what a vehicle *is* — its speed, its length, its
 * intent — rather than just that something is there. At that point the two
 * really are one system and should be merged honestly instead of pretending.
 *
 * ## Why publish-what-you-hold, rather than claim and release
 *
 * A claim with a deadline needs both sides to agree what time it is, and two
 * simulations stepping independently do not. A claim with an explicit release
 * leaks the moment an agent is removed mid-crossing — which happens every time
 * a road is edited underneath one.
 *
 * Republishing the whole set each step has neither problem. It is idempotent,
 * it cannot leak, and it needs no clock. The cost is that a reader sees the
 * other side's previous step rather than its current one; at a twentieth of a
 * second and walking pace that is two centimetres of staleness.
 */

export interface Occupancy {
  /**
   * Replace everything `owner` is standing on with `spaces`.
   *
   * Called once per step by each side, with the complete set. Not additive:
   * anything the owner held and did not repeat is released by omission.
   */
  publish(owner: string, spaces: Iterable<string>): void;

  /** Whether anyone *other than* `owner` is standing on `space`. */
  busy(space: string, owner: string): boolean;
}

/** The owner names the two simulations publish under. */
export const DRIVERS = 'traffic';
export const WALKERS = 'pedestrians';

export function createOccupancy(): Occupancy {
  /** Space to the owners standing on it. */
  const bySpace = new Map<string, Set<string>>();
  /** And the reverse, so a republish knows what to withdraw. */
  const byOwner = new Map<string, Set<string>>();

  return {
    publish(owner, spaces) {
      const wanted = new Set(spaces);
      const held = byOwner.get(owner);

      if (held) {
        for (const space of held) {
          if (wanted.has(space)) continue;
          const owners = bySpace.get(space);
          if (!owners) continue;
          owners.delete(owner);
          if (owners.size === 0) bySpace.delete(space);
        }
      }

      for (const space of wanted) {
        const owners = bySpace.get(space);
        if (owners) owners.add(owner);
        else bySpace.set(space, new Set([owner]));
      }
      byOwner.set(owner, wanted);
    },

    busy(space, owner) {
      const owners = bySpace.get(space);
      if (!owners) return false;
      for (const other of owners) if (other !== owner) return true;
      return false;
    },
  };
}
