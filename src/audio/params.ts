/**
 * Driving AudioParams from the frame loop without flooding them: a control that only schedules a
 * new target when the value has changed enough and enough time has passed, and envelopes for
 * ducks. Nothing here allocates.
 */

export class SmoothParam {
  private last = Number.NaN;
  private lastClock = -Infinity;

  /**
   * @param tc time constant of each glide (s)
   * @param minInterval at most one new target per this many seconds of game clock
   * @param relEps changes smaller than this fraction of the value (plus `absEps`) are ignored
   */
  constructor(
    readonly param: AudioParam,
    private readonly tc = 0.08,
    private readonly minInterval = 0.05,
    private readonly relEps = 0.02,
    private readonly absEps = 0.0005,
  ) {}

  /** The value last asked for. */
  get value(): number {
    return this.last;
  }

  /**
   * Glide toward `value` from audio time `now`. `clock` is the caller's own clock (it advances
   * with every update even where the audio clock does not). Returns whether a new target was set.
   */
  set(value: number, now: number, clock: number, force = false): boolean {
    const changed = !(Math.abs(value - this.last) <= this.absEps + this.relEps * Math.abs(this.last));
    if (!changed) return false;
    if (!force && clock - this.lastClock < this.minInterval) return false;
    this.param.setTargetAtTime(value, now, this.tc);
    this.last = value;
    this.lastClock = clock;
    return true;
  }

  /** Jump straight to `value` (setting up, or after a restart). */
  jump(value: number, now: number): void {
    this.param.cancelScheduledValues(now);
    this.param.setValueAtTime(value, now);
    this.last = value;
  }
}

/**
 * Pull a gain down to `gain` quickly, hold it for `hold` seconds, then let it recover: a duck for
 * a big moment. A new duck replaces one in progress smoothly.
 */
export function duck(param: AudioParam, now: number, gain: number, hold: number, attack = 0.03, release = 0.35): void {
  param.cancelScheduledValues(now);
  param.setTargetAtTime(gain, now, attack / 3);
  param.setTargetAtTime(1, now + Math.max(hold, attack), release / 3);
}

/** Glide to `value` from `now` with time constant `tc`, replacing anything scheduled after `now`. */
export function glide(param: AudioParam, value: number, now: number, tc: number): void {
  param.cancelScheduledValues(now);
  param.setTargetAtTime(value, now, tc);
}
