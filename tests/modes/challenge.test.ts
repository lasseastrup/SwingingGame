/**
 * The challenge mode's rules with hand-made snapshots (src/modes/challenge.ts): the clock starts on
 * the first move, rings count in order and only the right way, the Lap needs its checkpoints, the
 * Summit and the flow trials end on their goals, and the result carries the medal and the best.
 */
import { describe, expect, it } from 'vitest';
import { newProgress, type GameEvent, type PlayerSnapshot, type Progress } from '../../src/contracts/game';
import { ChallengeMode, RING_PENALTY } from '../../src/modes/challenge';
import { CHALLENGES, MEDAL_BASIS, medalFor, medalTimesFrom } from '../../src/modes/challenges';
import { challengesFor, createChallenge, createFreeSwing } from '../../src/modes/index';
import { medalFor as uiMedalFor } from '../../src/ui/progress';
import type { CityContent, FlowCourse, LapCourse, Ring, RingCourse, SummitCourse } from '../../src/world/content/types';
import { at, descriptor, east, placement, snapAt } from './helpers';

function ringCourse(): RingCourse {
  const rings: Ring[] = [-50, 50, 150].map((x, index) => ({ index, center: at(x, 15, 0), normal: east(x, 0), radius: 6, along: x + 150, turnBefore: false }));
  return { id: 'r', kind: 'rings', start: placement(-150, 0), path: [at(-150, 0, 0), at(250, 0, 0)], length: 400, rings };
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
    for (let i = 0; i < 120; i++) mode.update(1 / 60, snapAt(-150, 1, 0, 5 + i / 60, STANDING), [], out);
    expect(mode.phase).toBe('ready');
    expect(mode.status.timer).toBe(0);
    expect(out).toEqual([]);
    // The press: the clock starts from the previous update.
    mode.update(1 / 60, snapAt(-150, 1, 0, 7, STANDING), [{ type: 'lineFired', hand: 'right', target: at(-140, 30, 10) }], out);
    expect(mode.phase).toBe('running');
    expect(mode.startTime).toBeCloseTo(5 + 119 / 60, 6);
    expect(out).toEqual([{ type: 'challengeStart', id: 'r' }]);
    mode.update(1 / 60, snapAt(-149, 2, 0, 8), [], out);
    expect(mode.status.timer).toBeCloseTo(8 - mode.startTime, 6);
  });

  it('also starts when the hero moves without a press', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [], out);
    mode.update(1 / 60, snapAt(-147, 1, 0, 0.1, { speed: 5 }), [], out);
    expect(mode.phase).toBe('running');
  });
});

describe('ring runs', () => {
  it('counts rings in order, interpolates the finish and reports medal and best', () => {
    const d = descriptor('r', 'rings', 20);
    const mode = new ChallengeMode(d, ringCourse(), { best: 40 });
    mode.start();
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [], out);
    const { out: o2 } = fly(mode, range(-150, 160, 5), 15, 0, 1 / 60, 25, [[{ type: 'lineFired', hand: 'left', target: at(-140, 30, -10) }]]);
    out.push(...o2);
    expect(out.filter((e) => e.type === 'ringPassed')).toEqual([
      { type: 'ringPassed', index: 0, total: 3 },
      { type: 'ringPassed', index: 1, total: 3 },
      { type: 'ringPassed', index: 2, total: 3 },
    ]);
    expect(mode.phase).toBe('finished');
    // 300 m from x = −150 at 25 m/s, started one frame before the first snapshot.
    expect(mode.time).toBeCloseTo(300 / 25 + 1 / 60, 3);
    const end = out.find((e) => e.type === 'challengeEnd');
    expect(end).toEqual({ type: 'challengeEnd', id: 'r', time: mode.time, medal: 'gold', best: true });
    expect(mode.status.result).toEqual({ id: 'r', time: mode.time, medal: 'gold', best: true });
    expect(mode.status.objective).toBeNull();
    expect(mode.status.rings).toEqual({ passed: 3, total: 3 });
  });

  it('a ring flown past is gone: three seconds on the clock, and the next one lights up', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings', 20), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
    // Over the first ring, 25 m up …
    const { out: over, t } = fly(mode, range(-150, 0, 5), 40, 0, 0);
    expect(over).toEqual([{ type: 'ringMissed', index: 0, penalty: RING_PENALTY }]);
    expect(mode.next).toBe(1);
    expect(mode.misses).toBe(1);
    expect(mode.status.objective).toEqual(ringCourse().rings[1].center);
    expect(mode.status.rings).toEqual({ passed: 0, total: 3 });
    expect(mode.status.timer).toBeCloseTo(t + RING_PENALTY, 6);
    // … and through the other two: the run is over, and the three seconds are in its time.
    const { out: rest } = fly(mode, range(0, 160, 5), 15, 0, t + 1 / 60);
    expect(mode.phase).toBe('finished');
    expect(mode.time).toBeCloseTo(300 / 25 + 1 / 60 + RING_PENALTY, 3);
    expect(mode.status.rings).toEqual({ passed: 2, total: 3 });
    expect(rest.find((e) => e.type === 'challengeEnd')).toMatchObject({ time: mode.time });
  });

  it('counts a touch of the hoop as through, and an arm’s length outside it as a miss', () => {
    const touching = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    touching.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], []);
    fly(touching, range(-150, -30, 5), 15 + 7.2, 0, 0.1);
    expect(touching.misses).toBe(0);
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], []);
    const { out } = fly(mode, range(-150, -30, 5), 15 + 7.8, 0, 0.1);
    expect(mode.misses).toBe(1);
    expect(out).toEqual([{ type: 'ringMissed', index: 0, penalty: RING_PENALTY }]);
  });

  it('missing the last one is an end too', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], []);
    const { t } = fly(mode, range(-150, 100, 5), 15, 0, 0);
    expect(mode.next).toBe(2);
    fly(mode, range(100, 160, 5), 30, 0, t);
    expect(mode.phase).toBe('finished');
    expect(mode.time).toBeCloseTo(300 / 25 + RING_PENALTY, 3);
  });

  it('a ring gone round altogether is missed as soon as a later one is flown through, and no more than two may be', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], []);
    // A block to the side of the first two, which is nothing at all, and back for the third.
    const { out: aside, t } = fly(mode, range(-150, 100, 5), 15, 70, 0);
    expect(aside).toEqual([]);
    expect(mode.next).toBe(0);
    const { out } = fly(mode, range(100, 160, 5), 15, 0, t);
    expect(out.slice(0, 3)).toEqual([
      { type: 'ringMissed', index: 0, penalty: RING_PENALTY },
      { type: 'ringMissed', index: 1, penalty: RING_PENALTY },
      { type: 'ringPassed', index: 2, total: 3 },
    ]);
    expect(mode.phase).toBe('finished');
    expect(mode.time).toBeCloseTo(300 / 25 + 2 * RING_PENALTY, 3);
  });

  it('costs more than it saves: three seconds are longer than the way round any ring', () => {
    // Twenty metres up and down again, the way round a ring over a street, is well over a second at any speed.
    expect(RING_PENALTY).toBeGreaterThan(40 / 25);
  });

  it('does not count a ring crossed backwards', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    mode.update(1 / 60, snapAt(0, 15, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], []);
    const { out } = fly(mode, range(0, -100, -5), 15, 0, 0);
    expect(out).toEqual([]);
    expect(mode.next).toBe(0);
    // Turned round, and through it the right way: now it counts.
    fly(mode, range(-100, -40, 5), 15, 0, 10);
    expect(mode.next).toBe(1);
    expect(mode.misses).toBe(0);
  });

  it('ignores the jump of a respawn', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(-100, 15, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
    mode.update(1 / 60, snapAt(0, 15, 0, 0.1), [{ type: 'respawned' }], out);
    expect(mode.next).toBe(0);
  });

  it('restarts from scratch on start()', () => {
    const mode = new ChallengeMode(descriptor('r', 'rings'), ringCourse());
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
    fly(mode, range(-150, 0, 5), 15, 0, 0.1);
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

  it('gives people a little longer than the bot, by the documented factors', () => {
    expect(medalTimesFrom(28.4)).toEqual({ gold: 33, silver: 42, bronze: 57 });
    for (const c of CHALLENGES) {
      expect(c.medalTimes.gold).toBeLessThan(c.medalTimes.silver);
      expect(c.medalTimes.silver).toBeLessThan(c.medalTimes.bronze);
      // Whichever way it is driven, it has been driven.
      expect(MEDAL_BASIS[c.id]).toBeGreaterThan(5);
    }
  });

  it('compares with the best time it was given', () => {
    const run = (best: number | undefined) => {
      const mode = new ChallengeMode(descriptor('r', 'rings', 20), ringCourse(), { best });
      const out: GameEvent[] = [];
      mode.update(1 / 60, snapAt(-150, 1, 0, 0, STANDING), [{ type: 'zip', hand: 'left' }], out);
      fly(mode, range(-150, 160, 5), 15, 0, 0);
      return mode.status.result!;
    };
    expect(run(undefined).best).toBe(true);
    expect(run(10).best).toBe(false);
    expect(run(13).best).toBe(true);
    expect(run(10).medal).toBe('gold');
  });
});

describe('the City Circuit', () => {
  // Round a ring road 200 m from the city's centre, gates every 45° from a0, counted 120–340 m out.
  const R = 200;
  const a0 = 0.3;
  const point = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
  function circuit(): LapCourse {
    const gates = Array.from({ length: 9 }, (_, k) => {
      const a = a0 + (k * Math.PI) / 4;
      const [x, z] = point(R, a);
      return { index: k, angle: a, minRadius: 120, maxRadius: 340, marker: at(x, 0, z) };
    });
    const [sx, sz] = point(R, a0 - 12 / R);
    const [lx, lz] = point(R, a0);
    return { id: 'circuit', kind: 'lap', start: placement(sx, sz), path: [at(lx, 0, lz)], length: 2 * Math.PI * R, gates, line: { a: at(lx * 0.97, 0, lz * 0.97), b: at(lx * 1.03, 0, lz * 1.03) } };
  }

  function started(): ChallengeMode {
    const mode = new ChallengeMode(descriptor('circuit', 'lap', 60), circuit());
    mode.start();
    const [sx, sz] = point(R, a0 - 12 / R);
    mode.update(1 / 60, snapAt(sx, 1, sz, 0, STANDING), [{ type: 'lineFired', hand: 'right', target: at(sx, 30, sz) }], []);
    return mode;
  }

  /** Fly round at radius r(angle) from angle a to b in 1° steps, at 30 m/s; returns the end time. */
  function round(mode: ChallengeMode, a: number, b: number, r: (angle: number) => number, t0: number, out: GameEvent[] = []): number {
    const step = (Math.sign(b - a) * Math.PI) / 180;
    let t = t0;
    let prev: [number, number] | null = null;
    for (let x = a; step > 0 ? x <= b : x >= b; x += step) {
      const p = point(r(x), x);
      if (prev) t += Math.hypot(p[0] - prev[0], p[1] - prev[1]) / 30;
      mode.update(1 / 60, snapAt(p[0], 15, p[1], t, { speed: 30 }), [], out);
      prev = p;
    }
    return t;
  }

  it('cannot be finished by crossing the start line back and forth', () => {
    const mode = started();
    let t = 1;
    for (let k = 0; k < 4; k++) {
      t = round(mode, a0 - 0.1, a0 + 0.15, () => R, t);
      t = round(mode, a0 + 0.15, a0 - 0.1, () => R, t);
    }
    expect(mode.phase).toBe('running');
    expect(mode.next).toBe(1);
  });

  it('cannot be finished by going round the wrong way', () => {
    const mode = started();
    round(mode, a0 - 0.06, a0 - 0.06 - 2 * Math.PI - 0.2, () => R, 1);
    expect(mode.phase).toBe('running');
    expect(mode.next).toBe(0);
  });

  it('counts its gates for the HUD, from none at the start', () => {
    const mode = started();
    expect(mode.status.progress).toEqual({ value: 0, total: 9, label: 'gates' });
    // Past the start line and the next gate, short of the third.
    round(mode, a0 - 0.06, a0 + Math.PI / 4 + 0.2, () => R, 1);
    expect(mode.status.progress?.value).toBe(mode.next);
    expect(mode.next).toBe(2);
    mode.start();
    expect(mode.status.progress).toEqual({ value: 0, total: 9, label: 'gates' });
  });

  it('cannot skip checkpoints by cutting across downtown', () => {
    const mode = started();
    // Round past three gates, straight across the middle to the far side, then round to the finish.
    let t = round(mode, a0 - 0.06, a0 + Math.PI / 2 + 0.2, () => R, 1);
    expect(mode.next).toBe(3);
    const [x1, z1] = point(R, a0 + Math.PI / 2 + 0.2);
    const [x2, z2] = point(R, a0 + (3 * Math.PI) / 2 + 0.2);
    for (let k = 1; k <= 40; k++) {
      t += (2 * R) / 40 / 30;
      mode.update(1 / 60, snapAt(x1 + ((x2 - x1) * k) / 40, 15, z1 + ((z2 - z1) * k) / 40, t, { speed: 30 }), [], []);
    }
    round(mode, a0 + (3 * Math.PI) / 2 + 0.2, a0 + 2 * Math.PI + 0.1, () => R, t);
    expect(mode.phase).toBe('running');
    expect(mode.next).toBe(3);
  });

  it('finishes once round, every gate in order, anywhere near the Ring', () => {
    const mode = started();
    const out: GameEvent[] = [];
    // Weave in and out between 150 and 320 m from the centre.
    round(mode, a0 - 0.06, a0 + 2 * Math.PI + 0.1, (a) => 235 + 85 * Math.sin(a * 5), 1, out);
    expect(mode.phase).toBe('finished');
    expect(mode.next).toBe(9);
    expect(mode.status.progress).toEqual({ value: 9, total: 9, label: 'gates' });
    expect(mode.time).toBeGreaterThan(30);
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
    const course: FlowCourse = { id: 'f', kind: 'flow', start: placement(410, 0), path: [at(410, 0, 0), at(450, 0, 0)], length: 40, goal };
    return new ChallengeMode(descriptor('f', 'flow', 20), course);
  }

  it('finishes the flow-level trial when the meter reaches level 3', () => {
    const mode = flow({ kind: 'flowLevel', level: 3 });
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(410, 1, 0, 0, STANDING), [{ type: 'lineFired', hand: 'left', target: at(420, 30, -10) }], out);
    const levels: PlayerSnapshot['flowLevel'][] = [0, 1, 1, 2, 2, 2, 3];
    const shown: number[] = [];
    levels.forEach((flowLevel, i) => {
      mode.update(1 / 60, snapAt(410 + i * 20, 15, 0, 1 + i, { flowLevel }), [], out);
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
    mode.update(1 / 60, snapAt(410, 1, 0, 0, STANDING), [{ type: 'lineFired', hand: 'left', target: at(420, 30, -10) }], out);
    const release = (streak: number): GameEvent => ({ type: 'lineReleased', hand: 'left', quality: 1, perfect: streak > 0, boost: 6, streak });
    let t = 1;
    expect(mode.status.progress).toEqual({ value: 0, total: 10, label: 'perfect streak' });
    for (let k = 1; k <= 6; k++) mode.update(1 / 60, snapAt(410, 15, 0, t++), [release(k)], out);
    expect(mode.status.progress?.value).toBe(6);
    mode.update(1 / 60, snapAt(410, 1, 0, t++), [{ type: 'landed', impact: 5, surface: 'ground', roll: false }], out);
    expect(mode.status.progress?.value).toBe(0);
    for (let k = 1; k <= 9; k++) mode.update(1 / 60, snapAt(410, 15, 0, t++), [release(k)], out);
    expect(mode.status.progress?.value).toBe(9);
    expect(mode.phase).toBe('running');
    mode.update(1 / 60, snapAt(410, 15, 0, t), [release(10)], out);
    expect(mode.phase).toBe('finished');
  });
});

describe('making modes for a planet', () => {
  const content: CityContent = {
    seed: 7,
    sparks: [
      { id: 0, position: at(-50, 15, 0), kind: 'street' },
      { id: 1, position: at(50, 15, 0), kind: 'street' },
    ],
    courses: {
      'rings-avenue': { ...ringCourse(), id: 'rings-avenue' },
    },
    freeSpawn: placement(-150, 0),
    tutorial: { start: placement(-150, 0), turnSpot: null },
  };
  const progress: Progress = { ...newProgress(), bestTimes: { 'rings-avenue': 31 }, sparks: { '7': [1] } };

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
