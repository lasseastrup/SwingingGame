/**
 * The challenges (DESIGN §11), in unlock order: each opens once the one before it has been finished
 * with any medal. Medal times come from `medals.json`, which `tools/modes/medals.mjs` writes from the
 * bots' runs on the default planet, their best with the stick and their best with two hands; the slower
 * of the two counts. The planner thinks three seconds ahead and never blinks, so people get a little
 * longer: gold is 1.15 times what it needed, silver 1.45 times and bronze twice that (seconds, rounded
 * up; lower is better). For the flow trials the time is how long reaching the goal took, and with the
 * stick it is a thumb's, which is as late as anybody's.
 */
import type { Medal } from '../contracts/game';
import type { ChallengeDescriptor } from '../contracts/modes';
import { FLOW_LEVEL_ID, FLOW_PERFECT_ID, LAP_ID, SUMMIT_ID } from '../world/content/courses';
import basis from './medals.json';

/** The medals as multiples of the bot's time. */
export const GOLD_FACTOR = 1.15;
export const SILVER_FACTOR = 1.45;
export const BRONZE_FACTOR = 2;

/** Medal times from a reference time (the skilled bot's): gold, silver and bronze, rounded up to the second. */
export function medalTimesFrom(seconds: number): Record<Medal, number> {
  return {
    gold: Math.ceil(seconds * GOLD_FACTOR),
    silver: Math.ceil(seconds * SILVER_FACTOR),
    bronze: Math.ceil(seconds * BRONZE_FACTOR),
  };
}

/**
 * What the bot needed for each challenge with the controls that suited it least (s). The Summit's is the
 * stick's: its car can climb the Needle hand over hand, two hands have to swing all the way up.
 */
export const MEDAL_BASIS: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(basis.courses as Record<string, { stick?: number; hands?: number }>).map(([id, c]) => [id, id === SUMMIT_ID ? (c.stick ?? 0) : Math.max(c.stick ?? 0, c.hands ?? 0)]),
);

const LIST: Omit<ChallengeDescriptor, 'medalTimes' | 'unlockedBy'>[] = [
  { id: 'rings-avenue', name: 'Avenue Run', description: 'Rings out along the longest avenue, from the Ring to the edge of town.', kind: 'rings' },
  { id: FLOW_LEVEL_ID, name: 'Find the Flow', description: 'Swing your way up to flow level 3.', kind: 'flow' },
  { id: 'rings-corners', name: 'Corner Whip', description: 'Round the residential corners without losing a ring.', kind: 'rings' },
  { id: 'rings-oldtown', name: 'Old Town Hop', description: 'Low rings through the old town’s narrow lanes.', kind: 'rings' },
  { id: FLOW_PERFECT_ID, name: 'Perfect Ten', description: 'Chain ten perfect releases in a row.', kind: 'flow' },
  { id: 'rings-ring', name: 'The Ring', description: 'Half way round downtown on the Ring’s bends.', kind: 'rings' },
  { id: 'rings-slalom', name: 'Downtown Slalom', description: 'Weave between the towers, past the Needle.', kind: 'rings' },
  { id: SUMMIT_ID, name: 'The Summit', description: 'From the street to the tip of the Needle.', kind: 'summit' },
  { id: LAP_ID, name: 'City Circuit', description: 'Once round downtown on the Ring, start line to start line.', kind: 'lap' },
];

export const CHALLENGES: readonly ChallengeDescriptor[] = Object.freeze(
  LIST.map((c, i) => ({
    ...c,
    medalTimes: medalTimesFrom(MEDAL_BASIS[c.id] || 60),
    ...(i > 0 ? { unlockedBy: LIST[i - 1].id } : {}),
  })),
);

export function challengeById(id: string): ChallengeDescriptor | undefined {
  return CHALLENGES.find((c) => c.id === id);
}

/** The medal a time earns: at or under a medal's time earns it (the same rule as the UI's). */
export function medalFor(time: number, times: Record<Medal, number>): Medal | null {
  if (!Number.isFinite(time) || time <= 0) return null;
  if (time <= times.gold) return 'gold';
  if (time <= times.silver) return 'silver';
  if (time <= times.bronze) return 'bronze';
  return null;
}
