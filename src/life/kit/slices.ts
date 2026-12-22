/**
 * Work that would hold up a frame, done a slice at a time between frames: painting atlases, building
 * models, laying out what stands in the streets. The work is a generator that yields whenever it could
 * stop; a slice runs it for a few milliseconds. Whoever needs the result now calls `finish()`.
 */
const SLICE_MS = 5;

export class Later {
  private readonly jobs: Generator<void>[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The longest slice so far (ms), for the harness. */
  longest = 0;

  add(job: Generator<void>): void {
    this.jobs.push(job);
    this.schedule();
  }

  get done(): boolean {
    return this.jobs.length === 0;
  }

  /** Runs everything that is left, now. */
  finish(): void {
    for (const job of this.jobs) {
      let step = job.next();
      while (!step.done) step = job.next();
    }
    this.cancel();
  }

  /** Drops what is left. */
  cancel(): void {
    this.jobs.length = 0;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (this.timer !== null || this.jobs.length === 0) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const t0 = performance.now();
      while (this.jobs.length > 0 && performance.now() - t0 < SLICE_MS) if (this.jobs[0].next().done) this.jobs.shift();
      this.longest = Math.max(this.longest, performance.now() - t0);
      this.schedule();
    }, 0);
  }
}
