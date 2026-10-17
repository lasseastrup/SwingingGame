/**
 * The music's clock (DESIGN §13.2): sixteenth-note steps on the audio clock with a light swing, and
 * a lookahead window that hands out every step exactly once, ahead of time. Notes are scheduled
 * against the audio clock, not the frame, so the music stays in time when frames hitch; a hitch
 * longer than the lookahead skips the steps that are already too late instead of playing them all
 * at once, and the grid itself never moves.
 *
 * Pure maths, nothing allocates: tested in Node.
 */

/** Steps per bar: sixteenths in 4/4. */
export const STEPS_PER_BAR = 16;
export const STEPS_PER_BEAT = 4;

export class Transport {
  /** Audio-clock time of step 0. */
  origin = 0;
  /** The next step to hand out. */
  next = 0;
  running = false;
  /** Steps skipped by the last `beginWindow` because they were too late: [skipFrom, skipTo). */
  skipFrom = 0;
  skipTo = 0;
  private until = 0;

  /**
   * @param bpm tempo in quarter notes per minute
   * @param swing where the off-beat sixteenth of each eighth falls, as a fraction of the eighth
   *   (0.5 is straight; 0.54 is a light funk shuffle)
   */
  constructor(
    public bpm = 110,
    public swing = 0.54,
  ) {}

  /** Duration of a straight sixteenth (s). */
  get stepDuration(): number {
    return 60 / this.bpm / STEPS_PER_BEAT;
  }

  get barDuration(): number {
    return this.stepDuration * STEPS_PER_BAR;
  }

  start(time: number, firstStep = 0): void {
    this.origin = time - this.gridOffset(firstStep);
    this.next = firstStep;
    this.running = true;
    this.skipFrom = this.skipTo = firstStep;
  }

  stop(): void {
    this.running = false;
  }

  /** Audio-clock time of absolute step `n`: even steps on the eighth-note grid, odd ones swung late. */
  timeOf(n: number): number {
    return this.origin + this.gridOffset(n);
  }

  /** First step whose time is at or after `t`. */
  stepAtOrAfter(t: number): number {
    const eighth = 2 * this.stepDuration;
    const pair = Math.floor((t - this.origin) / eighth);
    let n = pair * 2 - 2;
    while (this.timeOf(n) < t) n++;
    return n;
  }

  /** Time of the next beat (quarter note) at or after `t`. */
  nextBeatTime(t: number): number {
    let n = this.stepAtOrAfter(t);
    const r = ((n % STEPS_PER_BEAT) + STEPS_PER_BEAT) % STEPS_PER_BEAT;
    if (r !== 0) n += STEPS_PER_BEAT - r;
    return this.timeOf(n);
  }

  /** The step sounding at time `t` (the last one at or before it). */
  stepAt(t: number): number {
    const n = this.stepAtOrAfter(t);
    return this.timeOf(n) > t ? n - 1 : n;
  }

  /**
   * Open the window of steps due before `now + lookahead`. Steps later than `maxLate` behind `now`
   * (a hitch) are skipped: they are recorded in [skipFrom, skipTo) and never handed out.
   */
  beginWindow(now: number, lookahead: number, maxLate: number): void {
    this.until = now + lookahead;
    this.skipFrom = this.skipTo = this.next;
    if (this.running && this.timeOf(this.next) < now - maxLate) {
      this.next = this.stepAtOrAfter(now);
      this.skipTo = this.next;
    }
  }

  /** The next step due in the open window, or −1 when there is none. */
  take(): number {
    if (!this.running || this.timeOf(this.next) >= this.until) return -1;
    return this.next++;
  }

  private gridOffset(n: number): number {
    const sd = this.stepDuration;
    const pair = Math.floor(n / 2);
    const odd = n - pair * 2;
    return pair * 2 * sd + odd * 2 * sd * this.swing;
  }
}
