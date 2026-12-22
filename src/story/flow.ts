/**
 * Scripts that take time, written the way they read: `yield* k.say('arms.castle'); yield* k.wait(1)`.
 * A flow is a generator that yields once per frame of play; whoever waits looks at the clock, or at
 * whatever it is waiting for, and yields again. No promises: a flow stands still when the game is
 * paused, can be dropped at any point without loose ends, and runs the same in a Node test.
 */

export type Flow<T = void> = Generator<undefined, T, undefined>;

/** A flow under way beside others. */
export interface Task {
  readonly done: boolean;
  /** Stop it where it is. Its `finally` blocks run. */
  cancel(): void;
}

class Running implements Task {
  done = false;
  constructor(private readonly flow: Flow<unknown>) {}

  step(): void {
    if (this.done) return;
    if (this.flow.next().done) this.done = true;
  }

  cancel(): void {
    if (this.done) return;
    this.done = true;
    this.flow.return(undefined);
  }
}

/** Flows that run side by side and end together. */
export class Flows {
  private tasks: Running[] = [];
  private stepping = false;

  /** Start one. It takes its first step at once, up to its first `yield`. */
  run(flow: Flow<unknown>): Task {
    const t = new Running(flow);
    this.tasks.push(t);
    t.step();
    return t;
  }

  get count(): number {
    return this.tasks.length;
  }

  /** One frame. */
  update(): void {
    if (this.stepping) return;
    this.stepping = true;
    try {
      // Flows started meanwhile have had their first step already.
      const n = this.tasks.length;
      for (let i = 0; i < n; i++) this.tasks[i].step();
    } finally {
      this.stepping = false;
    }
    if (this.tasks.some((t) => t.done)) this.tasks = this.tasks.filter((t) => !t.done);
  }

  cancel(): void {
    const tasks = this.tasks;
    this.tasks = [];
    for (const t of tasks) t.cancel();
  }
}

/** Wait for all of them. */
export function* all(...flows: Flow<unknown>[]): Flow {
  const tasks = flows.map((f) => new Running(f));
  try {
    for (;;) {
      let busy = false;
      for (const t of tasks) {
        t.step();
        if (!t.done) busy = true;
      }
      if (!busy) return;
      yield;
    }
  } finally {
    for (const t of tasks) t.cancel();
  }
}

/** Wait for whichever ends first; the others are dropped. Returns its index. */
export function* race(...flows: Flow<unknown>[]): Flow<number> {
  const tasks = flows.map((f) => new Running(f));
  try {
    for (;;) {
      for (let i = 0; i < tasks.length; i++) {
        tasks[i].step();
        if (tasks[i].done) return i;
      }
      yield;
    }
  } finally {
    for (const t of tasks) t.cancel();
  }
}
