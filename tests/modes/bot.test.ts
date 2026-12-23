/**
 * The planner bot and its runner on the real city (src/modes/bot): a copied simulation runs exactly
 * like the original, and scripted runs finish courses start to finish, timed by the challenge mode.
 * The full set (every course) is `node tools/modes/play.mjs`; here the quick ones.
 */
import { describe, expect, it } from 'vitest';
import type { InputEvent } from '../../src/contracts/game';
import { challengeById } from '../../src/modes/challenges';
import { Scratch, copySimulation } from '../../src/modes/bot/clone';
import { goalFor } from '../../src/modes/bot/goals';
import { PlannerBot } from '../../src/modes/bot/planner';
import { runCourse, type CourseRun } from '../../src/modes/bot/run';
import { SkilledBot, courseFromChart } from '../../src/sim/bots';
import { Simulation } from '../../src/sim/simulation';
import { generateContent } from '../../src/world/content/generate';
import { CITY_SEED, realCity } from './helpers';

const city = realCity();
const content = generateContent({ seed: CITY_SEED, layout: city.layout, query: city.query });

describe('copying a simulation', () => {
  it('gives a copy that steps exactly like the original', () => {
    const start = content.courses['rings-avenue'].start;
    const a = new Simulation(city.query, { spawn: start });
    const ring = city.layout.streets.find((l) => l.role === 'ring')!;
    const bot = new SkilledBot({ course: courseFromChart('ring', ring.points.map(([x, z]) => [x, z])), doubles: false });
    for (let i = 0; i < 600; i++) {
      bot.act(a);
      a.step();
      a.clearEvents();
    }
    const b = new Simulation(city.query, { spawn: content.courses['rings-corners'].start });
    copySimulation(b, a);
    expect(b.snapshot).toEqual(a.snapshot);
    // The bot drives the original; the copy gets the same input.
    const push = a.pushInput.bind(a);
    a.pushInput = (e: InputEvent) => {
      push(e);
      b.pushInput(e);
    };
    for (let i = 0; i < 1200; i++) {
      bot.act(a);
      a.step();
      b.step();
      a.clearEvents();
      b.clearEvents();
      expect(b.snapshot.position).toEqual(a.snapshot.position);
    }
    expect(b.snapshot).toEqual(a.snapshot);
  });

  it('keeps a scratch copy’s aim still until asked, and then agrees with the real aim', () => {
    const start = content.courses['rings-avenue'].start;
    const live = new Simulation(city.query, { spawn: start });
    const scratch = new Scratch(live);
    scratch.load(live);
    scratch.refreshAim();
    expect(scratch.sim.snapshot.targetLeft.valid).toBe(live.snapshot.targetLeft.valid);
    expect(scratch.sim.snapshot.targetRight.valid).toBe(live.snapshot.targetRight.valid);
  });
});

describe('scripted runs', () => {
  const runs: Record<string, CourseRun> = {};
  for (const id of ['rings-avenue', 'flow-perfect10']) {
    it(`the planner finishes ${id} from its start`, () => {
      const course = content.courses[id];
      const descriptor = challengeById(id)!;
      const planner = new PlannerBot({ goal: goalFor(course) });
      const run = runCourse(city.query, descriptor, course, planner, { seconds: 90 });
      runs[id] = run;
      console.info(`${id}: ${run.finished ? run.time.toFixed(2) + ' s, ' + run.medal : 'not finished'} (${(run.wallMs / 1000).toFixed(1)} s wall, ${planner.decisions} decisions)`);
      expect(run.finished).toBe(true);
      expect(run.time).toBeLessThan(descriptor.medalTimes.bronze);
      expect(run.inputs.length).toBeGreaterThan(4);
    }, 120000);
  }

  it('drives one with the stick and one button as well', () => {
    const course = content.courses['rings-corners'];
    const descriptor = challengeById('rings-corners')!;
    const planner = new PlannerBot({ goal: goalFor(course), scheme: 'stick' });
    const run = runCourse(city.query, descriptor, course, planner, { seconds: 60, controls: 'stick' });
    expect(run.finished).toBe(true);
    expect(run.time).toBeLessThan(descriptor.medalTimes.silver);
  }, 120000);

  it('replays a run exactly from its recorded input (a ghost)', () => {
    const id = 'flow-perfect10';
    const run = runs[id];
    expect(run?.finished).toBe(true);
    const queue = [...run.inputs];
    let step = 0;
    const ghost = {
      name: 'ghost',
      act(sim: Simulation) {
        // Queue each press and release with its own time before the step the bot queued it before,
        // in the order it did: the planner queues a release when it presses (so the recording is not
        // in time order), and a time on the input clock does not always round back to its step.
        while (queue.length > 0 && queue[0].step <= step) {
          const e = queue.shift()!;
          sim.pushInput({ hand: e.hand, kind: e.kind, time: e.ms });
        }
        step++;
      },
    };
    const replay = runCourse(city.query, challengeById(id)!, content.courses[id], ghost, { seconds: 60 });
    expect(replay.finished).toBe(true);
    expect(replay.time).toBe(run.time);
  }, 120000);
});
