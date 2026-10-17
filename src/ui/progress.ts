/**
 * Medals, best times, unlocking and sparks: the rules the challenge list and the results screen
 * show (DESIGN §11). Pure functions over `Progress`, tested in Node.
 */
import type { Medal, Progress } from '../contracts/game';
import type { ChallengeDescriptor, MedalTimes } from './types';

export const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];

/** 0 for none, 1 bronze, 2 silver, 3 gold. */
export function medalRank(m: Medal | null | undefined): number {
  return m ? MEDALS.indexOf(m) + 1 : 0;
}

/** The medal a time earns: at or under a medal's time earns it. */
export function medalFor(time: number, times: MedalTimes): Medal | null {
  if (!Number.isFinite(time) || time <= 0) return null;
  if (time <= times.gold) return 'gold';
  if (time <= times.silver) return 'silver';
  if (time <= times.bronze) return 'bronze';
  return null;
}

export interface ChallengeRecord {
  time: number;
  /** The medal this run earned. */
  medal: Medal | null;
  /** Best time after this run. */
  best: number;
  previousBest: number | null;
  newBest: boolean;
  /** This run earned a better medal than any before it. */
  newMedal: boolean;
}

/**
 * Record a finished run in `progress` (mutated): best time, best medal ever, and the cosmetics the
 * medal unlocks (`<id>:<medal>`, for the suit picker to come).
 */
export function recordChallengeResult(progress: Progress, challenge: ChallengeDescriptor, time: number): ChallengeRecord {
  const previousBest = progress.bestTimes[challenge.id] ?? null;
  const medal = medalFor(time, challenge.medalTimes);
  const valid = Number.isFinite(time) && time > 0;
  const newBest = valid && (previousBest === null || time < previousBest);
  if (newBest) progress.bestTimes[challenge.id] = time;
  const oldMedal = progress.medals[challenge.id] ?? null;
  const newMedal = medalRank(medal) > medalRank(oldMedal);
  if (newMedal && medal) {
    progress.medals[challenge.id] = medal;
    for (const m of MEDALS.slice(0, medalRank(medal))) {
      const key = `${challenge.id}:${m}`;
      if (!progress.unlocked.includes(key)) progress.unlocked.push(key);
    }
  }
  return { time, medal, best: progress.bestTimes[challenge.id] ?? time, previousBest, newBest, newMedal };
}

/** Challenges unlock one after another: the first is open, each later one once the one before is finished. */
export function isChallengeUnlocked(list: readonly ChallengeDescriptor[], index: number, progress: Progress): boolean {
  if (index <= 0) return index === 0;
  const prev = list[index - 1];
  return prev !== undefined && progress.bestTimes[prev.id] !== undefined;
}

/** The challenge after `id` in the list, or null. */
export function nextChallenge(list: readonly ChallengeDescriptor[], id: string): ChallengeDescriptor | null {
  const i = list.findIndex((c) => c.id === id);
  return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
}

/** How many of each medal the player holds among `list` (all recorded medals when no list). */
export function medalCounts(progress: Progress, list?: readonly ChallengeDescriptor[]): Record<Medal, number> {
  const out: Record<Medal, number> = { bronze: 0, silver: 0, gold: 0 };
  const ids = list ? list.map((c) => c.id) : Object.keys(progress.medals);
  for (const id of ids) {
    const m = progress.medals[id];
    if (m) out[m]++;
  }
  return out;
}

/** Record a spark collected on the planet with this seed; false if it already was. */
export function collectSpark(progress: Progress, seed: number, id: number): boolean {
  const key = String(seed);
  const list = progress.sparks[key] ?? (progress.sparks[key] = []);
  if (list.includes(id)) return false;
  list.push(id);
  return true;
}

export function sparksCollected(progress: Progress, seed: number): number {
  return progress.sparks[String(seed)]?.length ?? 0;
}
