import { describe, expect, it } from 'vitest';
import { newProgress } from '../../src/ui/storage';
import {
  collectSpark,
  isChallengeUnlocked,
  medalCounts,
  medalFor,
  medalRank,
  nextChallenge,
  recordChallengeResult,
  sparksCollected,
} from '../../src/ui/progress';
import type { ChallengeDescriptor } from '../../src/ui/types';

const list: ChallengeDescriptor[] = [
  { id: 'a', name: 'A', description: '', kind: 'rings', medalTimes: { gold: 40, silver: 50, bronze: 60 } },
  { id: 'b', name: 'B', description: '', kind: 'lap', medalTimes: { gold: 140, silver: 160, bronze: 190 } },
  { id: 'c', name: 'C', description: '', kind: 'summit', medalTimes: { gold: 30, silver: 40, bronze: 55 } },
];

describe('medals', () => {
  it('awards the best medal a time reaches, inclusive', () => {
    expect(medalFor(40, list[0].medalTimes)).toBe('gold');
    expect(medalFor(40.01, list[0].medalTimes)).toBe('silver');
    expect(medalFor(60, list[0].medalTimes)).toBe('bronze');
    expect(medalFor(61, list[0].medalTimes)).toBeNull();
    expect(medalFor(0, list[0].medalTimes)).toBeNull();
    expect(medalFor(Number.NaN, list[0].medalTimes)).toBeNull();
  });

  it('ranks medals', () => {
    expect(medalRank(null)).toBe(0);
    expect(medalRank('bronze')).toBe(1);
    expect(medalRank('gold')).toBe(3);
  });
});

describe('recording results', () => {
  it('keeps the best time and the best medal ever', () => {
    const p = newProgress();
    let r = recordChallengeResult(p, list[0], 55);
    expect(r).toMatchObject({ medal: 'bronze', newBest: true, newMedal: true, best: 55, previousBest: null });
    r = recordChallengeResult(p, list[0], 70);
    expect(r).toMatchObject({ medal: null, newBest: false, newMedal: false, best: 55, previousBest: 55 });
    expect(p.medals.a).toBe('bronze');
    r = recordChallengeResult(p, list[0], 39);
    expect(r).toMatchObject({ medal: 'gold', newBest: true, newMedal: true, best: 39 });
    r = recordChallengeResult(p, list[0], 45);
    expect(r).toMatchObject({ medal: 'silver', newBest: false, newMedal: false });
    expect(p.medals.a).toBe('gold');
    expect(p.bestTimes.a).toBe(39);
  });

  it('unlocks a cosmetic per medal level reached, once', () => {
    const p = newProgress();
    recordChallengeResult(p, list[0], 45);
    recordChallengeResult(p, list[0], 39);
    recordChallengeResult(p, list[0], 38);
    expect(p.unlocked.sort()).toEqual(['a:bronze', 'a:gold', 'a:silver']);
  });

  it('ignores impossible times', () => {
    const p = newProgress();
    const r = recordChallengeResult(p, list[0], -1);
    expect(r.newBest).toBe(false);
    expect(p.bestTimes).toEqual({});
  });
});

describe('unlocking and order', () => {
  it('opens challenges one after another', () => {
    const p = newProgress();
    expect(isChallengeUnlocked(list, 0, p)).toBe(true);
    expect(isChallengeUnlocked(list, 1, p)).toBe(false);
    recordChallengeResult(p, list[0], 99); // finished, no medal: still opens the next one
    expect(isChallengeUnlocked(list, 1, p)).toBe(true);
    expect(isChallengeUnlocked(list, 2, p)).toBe(false);
    expect(isChallengeUnlocked(list, -1, p)).toBe(false);
    expect(isChallengeUnlocked(list, 7, p)).toBe(false);
  });

  it('finds the next challenge', () => {
    expect(nextChallenge(list, 'a')?.id).toBe('b');
    expect(nextChallenge(list, 'c')).toBeNull();
    expect(nextChallenge(list, 'zzz')).toBeNull();
  });

  it('counts medals', () => {
    const p = newProgress();
    recordChallengeResult(p, list[0], 39);
    recordChallengeResult(p, list[1], 150);
    p.medals.elsewhere = 'gold';
    expect(medalCounts(p, list)).toEqual({ gold: 1, silver: 1, bronze: 0 });
    expect(medalCounts(p)).toEqual({ gold: 2, silver: 1, bronze: 0 });
  });
});

describe('sparks', () => {
  it('records each spark once per planet', () => {
    const p = newProgress();
    expect(collectSpark(p, 1, 5)).toBe(true);
    expect(collectSpark(p, 1, 5)).toBe(false);
    expect(collectSpark(p, 2, 5)).toBe(true);
    expect(sparksCollected(p, 1)).toBe(1);
    expect(sparksCollected(p, 3)).toBe(0);
  });
});
