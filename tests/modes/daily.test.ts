/** The course of the day: another one every day, the same for everybody, and gone tomorrow. */
import { describe, expect, it } from 'vitest';
import { newProgress } from '../../src/contracts/game';
import { Career } from '../../src/meta/career';
import { challengesFor, createChallenge } from '../../src/modes';
import { addDaily, dailyId, dailyPick, dayOf, DAYS, forgetDays } from '../../src/modes/daily';
import { isChallengeUnlocked, nextChallenge } from '../../src/ui/progress';
import { generateContent } from '../../src/world/content/generate';
import { CITY_SEED, realCity, ringsAlong } from './helpers';

const city = realCity();
const content = generateContent({ seed: CITY_SEED, layout: city.layout, query: city.leafy });

describe('The course of the day', () => {
  it('counts days by the clock on the wall', () => {
    expect(dayOf(new Date(2026, 0, 1, 0, 5))).toBe(0);
    expect(dayOf(new Date(2026, 0, 1, 23, 55))).toBe(0);
    expect(dayOf(new Date(2026, 0, 2, 0, 1))).toBe(1);
    expect(dayOf(new Date(2027, 0, 1))).toBe(365);
  });

  it('is another one tomorrow, and takes its time to repeat itself', () => {
    expect(DAYS.length).toBeGreaterThanOrEqual(30);
    const seen = new Set<number>();
    for (let d = 0; d < DAYS.length; d++) {
      expect(dailyPick(d).seed).not.toBe(dailyPick(d + 1).seed);
      seen.add(dailyPick(d).seed);
    }
    expect(seen.size).toBe(DAYS.length);
  });

  it('can be laid out every day, with room between its rings', () => {
    for (let day = 0; day < DAYS.length; day++) {
      const d = addDaily(content, city.layout, city.leafy, day)!;
      expect(d, `day ${day}`).not.toBeNull();
      const course = content.courses[d.id];
      if (course.kind !== 'rings') throw new Error('not a ring run');
      expect(course.rings.length).toBeGreaterThanOrEqual(6);
      expect(d.medalTimes.gold).toBeGreaterThan(14);
      // However often it turns, nobody on the way to a ring is taken for somebody who has passed it.
      for (const high of [0, 60]) expect(ringsAlong(course, high, 0), `day ${day}, ${high} m up`).toEqual(course.rings.map((r) => r.index));
      // Yesterday's has been taken down.
      expect(Object.keys(content.courses).filter((k) => k.startsWith('daily:'))).toEqual([d.id]);
      expect(challengesFor(content, d)[0]).toBe(d);
      expect(createChallenge(d.id, content, undefined, d)?.id).toBe(d.id);
    }
  }, 60_000);

  it('is there only where the bot has been', () => {
    expect(addDaily({ ...content, seed: 1234, courses: {} }, city.layout, city.leafy, 3)).toBeNull();
  });

  it('is open to everybody and opens nothing', () => {
    const list = challengesFor(content, addDaily(content, city.layout, city.leafy, 5));
    const p = newProgress();
    expect(isChallengeUnlocked(list, 0, p)).toBe(true);
    expect(isChallengeUnlocked(list, 1, p)).toBe(true);
    expect(isChallengeUnlocked(list, 2, p)).toBe(false);
    p.bestTimes[list[0].id] = 20;
    expect(isChallengeUnlocked(list, 2, p)).toBe(false);
    p.bestTimes[list[1].id] = 20;
    expect(isChallengeUnlocked(list, 2, p)).toBe(true);
    expect(nextChallenge(list, list[0].id)).toBeNull();
    expect(nextChallenge(list, list[1].id)).toBe(list[2]);
  });

  it('is forgotten the day after', () => {
    const p = newProgress();
    Object.assign(p.bestTimes, { [dailyId(4)]: 20, [dailyId(5)]: 21, circuit: 50 });
    Object.assign(p.medals, { [dailyId(4)]: 'gold', circuit: 'silver' });
    forgetDays(p, 5);
    expect(p.bestTimes).toEqual({ [dailyId(5)]: 21, circuit: 50 });
    expect(p.medals).toEqual({ circuit: 'silver' });
  });

  it('pays once a day, and more every day in a row', () => {
    const career = new Career(newProgress(), () => undefined);
    const earned = (day: number) => {
      const before = career.progress.bolts;
      career.day(day);
      return career.progress.bolts - before;
    };
    const first = earned(10);
    expect(first).toBeGreaterThan(0);
    expect(earned(10)).toBe(0);
    expect(earned(11)).toBeGreaterThan(first);
    expect(earned(14)).toBe(first);
    expect(career.stat('dayBest')).toBe(2);
    expect(career.stat('days')).toBe(3);
  });

  it('melts medals down for what they are worth more than the last one', () => {
    const career = new Career(newProgress(), () => undefined);
    career.medal(null, 'bronze');
    const bronze = career.progress.bolts;
    career.medal('bronze', 'bronze');
    expect(career.progress.bolts).toBe(bronze);
    career.medal('bronze', 'gold');
    expect(career.progress.bolts).toBeGreaterThan(bronze * 3);
  });
});
