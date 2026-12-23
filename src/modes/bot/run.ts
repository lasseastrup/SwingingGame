/**
 * Running a challenge with a bot, headless: the simulation from the course's start, the challenge
 * mode judging it exactly as in the game, and the bot playing through the input (tools, tests).
 */
import type { AssistLevel, ControlScheme, GameEvent, Hand, InputEvent } from '../../contracts/game';
import type { ChallengeDescriptor } from '../../contracts/modes';
import type { WorldQuery } from '../../contracts/world';
import type { Bot } from '../../sim/bots';
import { SIM_DT, Simulation } from '../../sim/simulation';
import type { Course } from '../../world/content/types';
import { ChallengeMode } from '../challenge';

export interface CourseRunOptions {
  /** Give up after this much simulated time (s). */
  seconds: number;
  assist?: AssistLevel;
  /** Which controls the bot plays with (its own business; two hands unless told otherwise). */
  controls?: ControlScheme;
  /** Called after every step (e.g. to watch the run). */
  onStep?: (sim: Simulation, mode: ChallengeMode) => void;
}

export interface CourseRun {
  id: string;
  finished: boolean;
  /** The challenge's time (s) if finished. */
  time: number;
  medal: string | null;
  /** Rings passed or gates crossed. */
  progress: number;
  /** Simulated seconds run. */
  simSeconds: number;
  wallMs: number;
  /**
   * Every press and release the bot made, in the order it made them: `t` in simulation seconds from
   * the start, `ms` the exact input-clock time it was given (the simulation starts that clock at 0),
   * and `step` the number of steps run when it was queued. A ghost queues each at its step with its
   * time, and replays the run exactly.
   */
  inputs: { hand: Hand; kind: 'press' | 'release'; t: number; ms: number; step: number }[];
  counts: { releases: number; perfects: number; zips: number; slingshots: number; stumbles: number; misses: number };
}

export function runCourse(world: WorldQuery, descriptor: ChallengeDescriptor, course: Course, bot: Bot, o: CourseRunOptions): CourseRun {
  const t0 = now();
  const sim = new Simulation(world, { assist: o.assist ?? 'standard', spawn: course.start });
  if (o.controls) sim.setControls(o.controls);
  const mode = new ChallengeMode(descriptor, course);
  mode.start();
  sim.setThrough(mode.through);
  const inputs: CourseRun['inputs'] = [];
  const push = sim.pushInput.bind(sim);
  const origin = sim.inputClockNow();
  let i = 0;
  // `step` is how many steps had run when the bot queued it: a replay queues it then too, as an
  // input's time on the input clock (ms) does not always round back to the step it was made in.
  sim.pushInput = (e: InputEvent) => {
    inputs.push({ hand: e.hand, kind: e.kind, t: (e.time - origin) / 1000, ms: e.time, step: i });
    push(e);
  };
  const out: GameEvent[] = [];
  const counts = { releases: 0, perfects: 0, zips: 0, slingshots: 0, stumbles: 0, misses: 0 };
  const steps = Math.round(o.seconds / SIM_DT);
  for (; i < steps && mode.phase !== 'finished'; i++) {
    // The bot sees the last step's events (cleared after it has looked), then the next step runs.
    bot.act(sim);
    sim.clearEvents();
    sim.step();
    out.length = 0;
    mode.update(SIM_DT, sim.snapshot, sim.events, out);
    sim.setThrough(mode.through);
    for (const e of sim.events) {
      if (e.type === 'lineReleased') {
        counts.releases++;
        if (e.perfect) counts.perfects++;
      } else if (e.type === 'zip') counts.zips++;
      else if (e.type === 'slingshotLaunched') counts.slingshots++;
      else if (e.type === 'stumble') counts.stumbles++;
    }
    o.onStep?.(sim, mode);
  }
  counts.misses = mode.misses;
  return {
    id: descriptor.id,
    finished: mode.phase === 'finished',
    time: mode.phase === 'finished' ? mode.time : NaN,
    medal: mode.status.result?.medal ?? null,
    progress: mode.next,
    simSeconds: i * SIM_DT,
    wallMs: now() - t0,
    inputs,
    counts,
  };
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
