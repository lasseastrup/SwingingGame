/**
 * Game modes (workstream H, DESIGN §11): Free Swing with its sparks, and the challenges (ring runs,
 * the Lap, the Summit, the flow trials) with their timers, medals and results. Each mode is a
 * `ModeRuntime` (contracts/modes.ts) the app shell drives; `ModesView` draws what the running mode
 * needs. See README.md in this directory.
 */
import type { Progress } from '../contracts/game';
import type { ChallengeDescriptor } from '../contracts/modes';
import type { CityContent } from '../world/content/types';
import { ChallengeMode } from './challenge';
import { CHALLENGES, challengeById } from './challenges';
import { FreeSwingMode, type FreeSwingOptions } from './free';

export { ChallengeMode, type ChallengeOptions, type ChallengePhase } from './challenge';
export { FreeSwingMode, STYLE_POINTS, type FreeSwingOptions, type FreeSwingStats } from './free';
export { CHALLENGES, GOLD_FACTOR, MEDAL_BASIS, SILVER_FACTOR, BRONZE_FACTOR, challengeById, medalFor, medalTimesFrom } from './challenges';
export { addDaily, dailyId, dayOf, forgetDays } from './daily';
export { crossGate, crossRing, crossingAt, reachSphere, ringReached, segmentDistanceSq, type GateLike, type RingCrossing, type RingLike } from './crossing';

/** Free Swing on this planet, with the sparks the player has already collected here. */
export function createFreeSwing(content: CityContent, progress?: Progress, options: FreeSwingOptions = {}): FreeSwingMode {
  const collected = progress?.sparks[String(content.seed)] ?? [];
  return new FreeSwingMode(content.sparks, content.freeSpawn, { collected, ...options });
}

/**
 * The challenges this planet has courses for, in unlock order (every one on the default planet; a seed
 * whose layout has no Needle has no Summit, say). Give this list to the UI rather than CHALLENGES.
 */
export function challengesFor(content: CityContent, daily: ChallengeDescriptor | null = null): ChallengeDescriptor[] {
  const all = CHALLENGES.filter((c) => content.courses[c.id] !== undefined);
  return daily ? [daily, ...all] : all;
}

/** The challenge `id` on this planet, timed against the player's best; null if the id or its course is unknown. */
export function createChallenge(id: string, content: CityContent, progress?: Progress, daily: ChallengeDescriptor | null = null): ChallengeMode | null {
  const descriptor = daily?.id === id ? daily : challengeById(id);
  const course = content.courses[id];
  if (!descriptor || !course) return null;
  return new ChallengeMode(descriptor, course, { best: progress?.bestTimes[id] });
}
export { ModesView } from './view';
