/**
 * Frame pacing: how much game time a frame advances, in whole display refresh intervals.
 *
 * Frame-to-frame time taken in the frame callback wobbles by a millisecond or two around the
 * display's steady refresh (when the callback runs, the browser's own work), so the simulation and
 * the camera advanced by a slightly different amount each frame while the screen showed the frames
 * at an even rate: at speed the background juddered. A frame now advances the refresh intervals
 * that passed since the last one, counted on a grid of the display's refreshes from an anchor (the
 * remainder of each frame's time is carried in that count): frames that keep up advance exactly
 * one interval, a dropped frame two (a real hitch stays one), and game time keeps pace with the
 * clock. Timestamps are requestAnimationFrame's, which browsers align to the refresh.
 *
 * The interval is measured, not assumed (60 Hz, 120 Hz ProMotion, 30 Hz in iOS Low Power Mode,
 * 144 Hz desktops; first guessed at 60 Hz): the time from the anchor over the intervals counted
 * since, exact to the timestamps' wobble over a growing baseline. When the quickest recent frames
 * do not take a whole number of intervals, the display runs at another rate: the count starts over
 * from their lower quartile. Allocates nothing per frame.
 */
export class FramePacer {
  /** Timestamp (ms) of the last frame: the next frame's time counts from it. */
  last: number;
  /** The display's refresh interval (s), as measured so far. */
  interval = 1 / 60;
  /** The last frame's time (s), timestamp to timestamp, unsnapped (what Auto's resolution reads). */
  raw = 0;
  /** Timestamp (ms) the refreshes are counted from, and the count at the last frame. */
  private anchor: number;
  private count = 0;
  /**
   * The interval the count started from and its weight, in intervals (it fades as the count grows),
   * and the intervals the estimate rests on (the first guess counts as one).
   */
  private prior = 1 / 60;
  private priorWeight = 1;
  private support = 1;
  private readonly recent = new Float64Array(16).fill(Infinity);
  private readonly sorted = new Float64Array(16);
  private recentCount = 0;
  private recentNext = 0;

  constructor(
    now: number,
    /** The longest frame (s): longer ones are played this long, the game slowing rather than skipping. */
    private readonly maxDt: number,
  ) {
    this.last = now;
    this.anchor = now;
  }

  /** Game seconds for the frame whose requestAnimationFrame timestamp is `time` (ms). */
  next(time: number): number {
    const raw = (time - this.last) / 1000;
    this.last = time;
    this.raw = raw;
    if (!(raw > 0)) return 0;
    if (raw > this.maxDt) {
      // A long stall (a tab switch, a load): played as the longest frame, counted from here on.
      this.restart(time, this.support);
      return this.maxDt;
    }
    this.checkRate(raw, time);
    const x = (time - this.anchor) / (this.interval * 1000);
    const n = Math.round(x);
    let steps: number;
    if (Math.abs(x - n) > 0.3) {
      // Off the grid of refreshes counted from the anchor: count from this frame instead, which
      // takes the intervals its own time holds.
      steps = Math.round(raw / this.interval);
      this.restart(time, this.support);
    } else {
      steps = Math.max(0, n - this.count);
      this.count = n;
      // The time since the anchor over the intervals counted: exact but for the timestamps' wobble,
      // which fades as the count grows.
      if (n > 0) {
        this.interval = (this.prior * this.priorWeight + (time - this.anchor) / 1000) / (this.priorWeight + n);
        this.support = this.priorWeight + n;
      }
    }
    return Math.min(this.maxDt, steps * this.interval);
  }

  /** Count from `time` on, the estimate so far worth `weight` intervals (at most sixteen). */
  private restart(time: number, weight: number): void {
    this.anchor = time;
    this.count = 0;
    this.prior = this.interval;
    this.priorWeight = this.support = Math.min(16, weight);
  }

  /**
   * The quickest frames take a whole number of intervals (a game that cannot keep up takes two or
   * three): if those of the last frames do not, the display runs at another rate than measured (a
   * 120 Hz screen after the 60 Hz first guess). Start over from their median, this frame the first
   * interval counted.
   */
  private checkRate(raw: number, time: number): void {
    const r = this.recent;
    r[this.recentNext] = raw;
    this.recentNext = (this.recentNext + 1) % r.length;
    if (this.recentCount < r.length) this.recentCount++;
    if (this.recentCount < 8) return;
    const s = this.sorted;
    s.set(r);
    s.sort();
    // The quickest frames: within a quarter of the lower quartile (their median is not pulled down
    // by the timestamps' wobble, as the quartile is).
    const q = s[this.recentCount >> 2];
    let lo = 0;
    while (s[lo] < 0.75 * q) lo++;
    let hi = this.recentCount - 1;
    while (s[hi] > 1.25 * q) hi--;
    const quick = s[(lo + hi) >> 1];
    const x = quick / this.interval;
    const k = Math.max(1, Math.round(x));
    if (Math.abs(x - k) <= 0.2) return;
    // (Quick frames of two or three refreshes, a game that cannot keep up: the refresh is a half or
    // a third of them.)
    this.interval = quick / k;
    this.restart(time - quick * 1000, 1);
  }
}
