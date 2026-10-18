/**
 * The challenge mode's rules with hand-made snapshots (src/modes/challenge.ts): the clock starts on
 * the first move, rings count in order and only the right way, the Lap needs its checkpoints, the
 * Summit and the flow trials end on their goals, and the result carries the medal and the best.
 */
import { describe, expect, it } from 'vitest';
import type { GameEvent, PlayerSnapshot, Progress } from '../../src/contracts/game';
import { ChallengeMode } from '../../src/modes/challenge';
import { CHALLENGES, medalFor, medalTimesFrom } from '../../src/modes/challenges';
import { challengesFor, createChallenge, createFreeSwing } from '../../src/modes/index';
import { medalFor as uiMedalFor } from '../../src/ui/progress';
import { CIRCUMFERENCE, GROUND_RADIUS } from '../../src/world/chart';
import type { CityContent, FlowCourse, LapCourse, Ring, RingCourse, SummitCourse } from '../../src/world/content/types';
import { at, descriptor, east, placement, snapAt } from './helpers';

function ringCourse(): RingCourse {
  const rings: Ring[] = [1100, 1200, 1300].map((x, index) => ({ index, center: at(x, 15, 0), normal: east(x, 0), radius: 6, along: x - 1000, turnBefore: false }));
  return { id: 'r', kind: 'rings', start: placement(1000, 0), path: [at(1000, 0, 0), at(1400, 0, 0)], length: 400, rings };
}

/** Drive a mode through snapshots along chart x at height h, z, one every `step` m at `speed` m/s. */
function fly(mode: ChallengeMode, xs: number[], h: number, z: number, t0: number, speed = 25, events: GameEvent[][] = []): { out: GameEvent[]; t: number } {
  const out: GameEvent[] = [];
  let t = t0;
  xs.forEach((x, i) => {
    mode.update(1 / 60, snapAt(x, h, z, t, { speed }), events[i] ?? [], out);
    if (i + 1 < xs.length) t += Math.abs(xs[i + 1] - x) / speed;
  });
  return { out, t };
}

function range(a: number, b: number, step: number): number[] {
  const out: number[] = [];
  if (step > 0) for (let x = a; x <= b + 1e-9; x += step) out.push(x);
  else for (let x = a; x >= b - 1e-9; x += step) out.push(x);
  return out;
}

const STANDING = { speed: 0, mode: 'running' as const };

describe('starting', () => {
  it('waits at the start until the first press, then starts the clock', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const start = mode.start();
    expect(start.position).toEqual(ringCourse().start.position);
    const out: GameEvent[] = [];
    for (let i = 0; i < 120; i++) mode.update(1 / 60, snapAt(1000, 1, 0, 5 + i / 60, STANDING), [], out);
    expect(mode.phase).toBe('ready');
    expect(mode.status.timer).toBe(0);
    expect(out).toEqual([]);
    // The press: the clock starts from the previous update.
    mode.update(1 / 60, snapAt(1000, 1, 0, 7, STANDING), [{ type: 'lineFired', hand: 'right', target: at(1010, 30, 10) }], out);
    expect(mode.phase).toBe('running');
    expect(mode.startTime).toBeCloseTo(5 + 119 / 60, 6);
    expect(out).toEqual([{ type: 'challengeStart', id: 'r' }]);
    mode.update(1 / 60, snapAt(1001, 2, 0, 8), [], out);
    expect(mode.status.timer).toBeCloseTo(8 - mode.startTime, 6);
  });

  it('also starts when the hero moves without a press', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1000, 1, 0, 0, STANDING), [], out);
    mode.update(1 / 60, snapAt(1003, 1, 0, 0.1, { speed: 5 }), [], out);
    expect(mode.phase).toBe('running');
  });
});

describe('ring runs', () => {
  it('counts rings in order, interpolates the finish and reports medal and best', () => {
    const d = descriptor('r', 'rings', 20);
    const mode = new ChallengeMode(d, ringCourse(), { best: 40 });
    mode.start();
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1000, 1, 0, 0, STANDING), [], out);
    const { out: o2 } = fly(mode, range(1000, 1310, 5), 15, 0, 1 / 60, 25, [[{ type: 'lineFired', hand: 'left', target: at(1010, 30, -10) }]]);
    out.push(...o2);
    expect(out.filter((e) => e.type === 'ringPassed')).toEqual([
      { type: 'ringPassed', index: 0, total: 3 },
      { type: 'ringPassed', index: 1, total: 3 },
      { type: 'ringPassed', index: 2, total: 3 },
    ]);
    expect(mode.phase).toBe('finished');
    // 300 m from x = 1000 at 25 m/s, started one frame before the first snapshot.
    expect(mode.time).toBeCloseTo(300 / 25 + 1 / 60, 3);
    const end = out.find((e) => e.type === 'challengeEnd');
    expect(end).toEqual({ type: 'challengeEnd', id: 'r', time: mode.time, medal: 'gold', best: true });
    expect(mode.status.result).toEqual({ id: 'r', time: mode.time, medal: 'gold', best: true });
    expect(mode.status.objective).toBeNull();
    expect(mode.status.rings).toEqual({ passed: 3, total: 3 });
  });

  it('does not count a ring flown round, a later ring first, or a ring crossed backwards', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1000, 1, 0, 0, STANDING), [{ type: 'lineFired', hand: 'left', target: at(1010, 30, -10) }], out);
    // Over the first ring (40 m up), then down through the second: neither counts, the first is next.
    fly(mode, range(1000, 1150, 5), 40, 0, 0.1);
    fly(mode, range(1150, 1250, 5), 15, 0, 10);
    expect(mode.next).toBe(0);
    expect(mode.misses).toBe(0);
    expect(mode.status.objective).toEqual(ringCourse().rings[0].center);
    // Back through the first ring westward: backwards, no count.
    fly(mode, range(1250, 1050, -5), 15, 0, 20);
    expect(mode.next).toBe(0);
    // Turn round and through it eastward: now it counts.
    fly(mode, range(1050, 1110, 5), 15, 0, 30);
    expect(mode.next).toBe(1);
    expect(out.filter((e) => e.type === 'ringPassed')).toHaveLength(0); // events went to fly()'s own list
  });

  it('counts a graze just outside the radius as a miss, not a pass', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1000, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
    const { out: flown } = fly(mode, range(1000, 1120, 5), 15, 6.4, 0.1);
    expect(mode.next).toBe(0);
    expect(mode.misses).toBe(1);
    // The HUD hears of it; the ring stays the next one.
    expect(flown.filter((e) => e.type === 'ringMissed')).toEqual([{ type: 'ringMissed', index: 0 }]);
    expect(mode.status.rings).toEqual({ passed: 0, total: 3 });
  });

  it('says nothing of a ring flown well wide of it', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    mode.update(1 / 60, snapAt(1000, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], []);
    const { out } = fly(mode, range(1000, 1120, 5), 15, 40, 0.1);
    expect(out.filter((e) => e.type === 'ringMissed')).toEqual([]);
    expect(mode.status.progress).toBeUndefined();
  });

  it('ignores the jump of a respawn', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1050, 15, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
    mode.update(1 / 60, snapAt(1150, 15, 0, 0.1), [{ type: 'respawned' }], out);
    expect(mode.next).toBe(0);
  });

  it('restarts from scratch on start()', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1000, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
    fly(mode, range(1000, 1150, 5), 15, 0, 0.1);
    expect(mode.next).toBe(1);
    mode.start();
    expect(mode.phase).toBe('ready');
    expect(mode.next).toBe(0);
    expect(mode.status.timer).toBe(0);
    expect(mode.status.rings).toEqual({ passed: 0, total: 3 });
  });
});

describe('medals and best times', () => {
  it('earns a medal at or under its time, as the UI reckons it', () => {
    const times = { gold: 30, silver: 38, bronze: 48 };
    for (const [t, m] of [
      [29.9, 'gold'],
      [30, 'gold'],
      [30.01, 'silver'],
      [38, 'silver'],
      [47.99, 'bronze'],
      [48.5, null],
      [0, null],
      [NaN, null],
    ] as const) {
      expect(medalFor(t, times)).toBe(m);
      expect(uiMedalFor(t, times)).toBe(m);
    }
  });

  it('sets silver and bronze from the gold reference by the documented factors', () => {
    expect(medalTimesFrom(28.4)).toEqual({ gold: 29, silver: 36, bronze: 46 });
    for (const c of CHALLENGES) {
      expect(c.medalTimes.gold).toBeLessThan(c.medalTimes.silver);
      expect(c.medalTimes.silver).toBeLessThan(c.medalTimes.bronze);
    }
  });

  it('compares with the best time it was given', () => {
    const run = (best: number | undefined) => {
      const mode = new ChallengeMode(descriptor('r', 'rings', 20), ringCourse(), { best });
      const out: GameEvent[] = [];
      mode.update(1 / 60, snapAt(1000, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
      fly(mode, range(1000, 1310, 5), 15, 0, 0);
      return mode.status.result!;
    };
    expect(run(undefined).best).toBe(true);
    expect(run(10).best).toBe(false);
    expect(run(13).best).toBe(true);
    expect(run(10).medal).toBe('gold');
  });
});

describe('the Lap', () => {
  const x0 = 100;
  const z = -150;
  function lap(): LapCourse {
    const gates = Array.from({ length: 9 }, (_, k) => ({ index: k, longitude: (x0 + (k * CIRCUMFERENCE) / 8) / GROUND_RADIUS, marker: at(x0 + (k * CIRCUMFERENCE) / 8, 0, z) }));
    return { id: 'lap', kind: 'lap', start: placement(x0 - 12, z), path: [at(x0, 0, z)], length: CIRCUMFERENCE, gates, line: { a: at(x0, 0, z - 7), b: at(x0, 0, z + 7) } };
  }

  function started(): ChallengeMode {
    const mode = new ChallengeMode(descriptor('lap', 'lap', 150), lap());
    mode.start();
    mode.update(1 / 60, snapAt(x0 - 12, 1, z, 0, STANDING), [{ type: 'lineFired', hand: 'right', target: at(x0, 30, z + 10) }], []);
    return mode;
  }

  it('cannot be finished by crossing the start line back and forth', () => {
    const mode = started();
    for (let k = 0; k < 4; k++) {
      fly(mode, range(x0 - 12, x0 + 30, 3), 15, z, 1 + k * 10);
      fly(mode, range(x0 + 30, x0 - 12, -3), 15, z, 5 + k * 10);
    }
    expect(mode.phase).toBe('running');
    expect(mode.next).toBe(1);
  });

  it('cannot be finished by going round the wrong way', () => {
    const mode = started();
    fly(mode, range(x0 - 12, x0 - 12 - CIRCUMFERENCE - 40, -10), 15, z, 1);
    expect(mode.phase).toBe('running');
    expect(mode.next).toBe(0);
  });

  it('counts its gates for the HUD, from none at the start', () => {
    const mode = started();
    expect(mode.status.progress).toEqual({ value: 0, total: 9, label: 'gates' });
    fly(mode, range(x0 - 12, x0 + 600, 10), 15, z, 1);
    expect(mode.status.progress?.value).toBe(mode.next);
    expect(mode.next).toBe(2);
    mode.start();
    expect(mode.status.progress).toEqual({ value: 0, total: 9, label: 'gates' });
  });

  it('cannot skip a checkpoint by leaving the belt round it', () => {
    const mode = started();
    // Along the avenue past the first three gates, round the fourth outside the belt, then on.
    fly(mode, range(x0 - 12, x0 + 1600, 10), 15, z, 1);
    expect(mode.next).toBe(3);
    fly(mode, range(x0 + 1600, x0 + 1700, 10), 15, -480, 80);
    fly(mode, range(x0 + 1700, x0 + CIRCUMFERENCE + 20, 10), 15, z, 90);
    expect(mode.phase).toBe('running');
    expect(mode.next).toBe(3);
  });

  it('finishes once round, every gate in order, anywhere across the belt', () => {
    const mode = started();
    // Weave from avenue to avenue: the gates span the whole belt.
    const out: GameEvent[] = [];
    let t = 1;
    let x = x0 - 12;
    const zs = [-150, 0, 150, -300, 300, 0];
    for (let k = 0; mode.phase !== 'finished' && k < 2000; k++) {
      const zz = zs[Math.floor(k / 60) % zs.length];
      mode.update(1 / 60, snapAt(x, 15, zz, t), [], out);
      x += 10;
      t += 10 / 30;
    }
    expect(mode.phase).toBe('finished');
    expect(mode.next).toBe(9);
    expect(mode.status.progress).toEqual({ value: 9, total: 9, label: 'gates' });
    expect(mode.time).toBeGreaterThan(CIRCUMFERENCE / 30 - 1);
    expect(mode.time).toBeLessThan(CIRCUMFERENCE / 30 + 2);
    expect(out.some((e) => e.type === 'challengeEnd')).toBe(true);
  });
});

describe('the Summit and the flow trials', () => {
  it('finishes the Summit within the goal radius of the tip', () => {
    const goal = at(430, 180, 40);
    const course: SummitCourse = { id: 'summit', kind: 'summit', start: placement(430, 0), path: [at(430, 0, 0)], length: 200, goal, goalRadius: 6 };
    const mode = new ChallengeMode(descriptor('summit', 'summit', 40), course);
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(430, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
    expect(mode.status.objective).toEqual(goal);
    for (let h = 1; h < 170; h += 2) mode.update(1 / 60, snapAt(430, h, 30, h / 5), [], out);
    expect(mode.phase).toBe('running');
    for (let h = 170; h < 180 && mode.phase === 'running'; h += 2) mode.update(1 / 60, snapAt(430, h, 38, h / 5), [], out);
    expect(mode.phase).toBe('finished');
  });

  function flow(goal: FlowCourse['goal']): ChallengeMode {
    const course: FlowCourse = { id: 'f', kind: 'flow', start: placement(1560, 0), path: [at(1560, 0, 0), at(1600, 0, 0)], length: 40, goal };
    return new ChallengeMode(descriptor('f', 'flow', 20), course);
  }

  it('finishes the flow-level trial when the meter reaches level 3', () => {
    const mode = flow({ kind: 'flowLevel', level: 3 });
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1560, 1, 0, 0, STANDING), [{ type: 'lineFired', hand: 'left', target: at(1570, 30, -10) }], out);
    const levels: PlayerSnapshot['flowLevel'][] = [0, 1, 1, 2, 2, 2, 3];
    const shown: number[] = [];
    levels.forEach((flowLevel, i) => {
      mode.update(1 / 60, snapAt(1560 + i * 20, 15, 0, 1 + i, { flowLevel }), [], out);
      shown.push(mode.status.progress!.value);
    });
    expect(shown).toEqual([0, 1, 1, 2, 2, 2, 3]);
    expect(mode.status.progress).toEqual({ value: 3, total: 3, label: 'flow level' });
    expect(mode.phase).toBe('finished');
    expect(mode.time).toBeCloseTo(7, 6);
    expect(mode.status.objective).toBeNull();
  });

  it('finishes the streak trial on the tenth perfect release in a row, and a landing resets it', () => {
    const mode = flow({ kind: 'perfectStreak', count: 10 });
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1560, 1, 0, 0, STANDING), [{ type: 'lineFired', hand: 'left', target: at(1570, 30, -10) }], out);
    const release = (streak: number): GameEvent => ({ type: 'lineReleased', hand: 'left', quality: 1, perfect: streak > 0, boost: 6, streak });
    let t = 1;
    expect(mode.status.progress).toEqual({ value: 0, total: 10, label: 'perfect streak' });
    for (let k = 1; k <= 6; k++) mode.update(1 / 60, snapAt(1560, 15, 0, t++), [release(k)], out);
    expect(mode.status.progress?.value).toBe(6);
    mode.update(1 / 60, snapAt(1560, 1, 0, t++), [{ type: 'landed', impact: 5, surface: 'ground', roll: false }], out);
    expect(mode.status.progress?.value).toBe(0);
    for (let k = 1; k <= 9; k++) mode.update(1 / 60, snapAt(1560, 15, 0, t++), [release(k)], out);
    expect(mode.status.progress?.value).toBe(9);
    expect(mode.phase).toBe('running');
    mode.update(1 / 60, snapAt(1560, 15, 0, t), [release(10)], out);
    expect(mode.phase).toBe('finished');
  });
});

describe('making modes for a planet', () => {
  const content: CityContent = {
    seed: 7,
    sparks: [
      { id: 0, position: at(1100, 15, 0), kind: 'street' },
      { id: 1, position: at(1200, 15, 0), kind: 'street' },
    ],
    courses: {
      'rings-avenue': { ...ringCourse(), id: 'rings-avenue' },
    },
    freeSpawn: placement(1000, 0),
    tutorial: { start: placement(1000, 0), turnSpot: null },
  };
  const progress: Progress = { version: 1, bestTimes: { 'rings-avenue': 31 }, medals: {}, sparks: { '7': [1] }, unlocked: [], suit: '' };

  it('lists only the challenges the planet has courses for, in unlock order', () => {
    expect(challengesFor(content).map((c) => c.id)).toEqual(['rings-avenue']);
    expect(CHALLENGES.map((c) => c.id)).toHaveLength(9);
    expect(CHALLENGES.every((c, i) => (i === 0 ? c.unlockedBy === undefined : c.unlockedBy === CHALLENGES[i - 1].id))).toBe(true);
  });

  it('makes a challenge timed against the best time, or null without a course', () => {
    const mode = createChallenge('rings-avenue', content, progress)!;
    expect(mode.descriptor.id).toBe('rings-avenue');
    expect(mode.status.rings).toEqual({ passed: 0, total: 3 });
    expect(createChallenge('summit', content, progress)).toBeNull();
    expect(createChallenge('nope', content, progress)).toBeNull();
  });

  it('makes Free Swing with the sparks already collected on this seed', () => {
    const free = createFreeSwing(content, progress);
    expect(free.status.sparks).toEqual({ count: 1, total: 2 });
    expect(free.isCollected(1)).toBe(true);
    expect(free.start()).toBe(content.freeSpawn);
  });
});
