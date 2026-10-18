/**
 * The challenges (DESIGN §11), in unlock order: each opens once the one before it has been finished
 * with any medal. Medal times come from `medals.json`, which `tools/modes/medals.mjs` writes from the
 * bots' runs on the default planet: gold is the planner bot's time rounded up to the second, silver
 * 1.25× and bronze 1.6× that (seconds; lower is better). For the flow trials the time is how long
 * reaching the goal took.
 */
import type { Medal } from '../contracts/game';
import type { ChallengeDescriptor } from '../contracts/modes';
import { FLOW_LEVEL_ID, FLOW_PERFECT_ID, LAP_ID, SUMMIT_ID } from '../world/content/courses';
import basis from './medals.json';

/** Silver and bronze as multiples of the gold time. */
export const SILVER_FACTOR = 1.25;
export const BRONZE_FACTOR = 1.6;

/** Medal times from a reference time (the skilled bot's): gold, silver and bronze, rounded up to the second. */
export function medalTimesFrom(seconds: number): Record<Medal, number> {
  return {
    gold: Math.ceil(seconds),
    silver: Math.ceil(seconds * SILVER_FACTOR),
    bronze: Math.ceil(seconds * BRONZE_FACTOR),
  };
}

/** The reference time per challenge, and whether it is an estimate rather than a bot's run. */
export const MEDAL_BASIS: Readonly<Record<string, { seconds: number; estimate: boolean }>> = basis.courses;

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
    medalTimes: medalTimesFrom(MEDAL_BASIS[c.id]?.seconds ?? 60),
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
