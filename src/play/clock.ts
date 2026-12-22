/**
 * How fast game time runs: 1, unless something deserves a longer look. A perfect high five stops the
 * world for a blink (that is most of what makes it feel hard), and the story may hold a moment in slow
 * motion. The two multiply. Timed in real seconds, or a stopped clock would never start again.
 */
export class GameClock {
  /** The hit-stop in progress. */
  private hold = 0;
  private release = 0;
  private releaseLength = 1;
  private depth = 1;
  /** Slow motion: glides to `target` at `rate` (1/s). */
  private slow = 1;
  private slowTarget = 1;
  private slowRate = 8;

  /** Drop to `scale` at once, stay there for `hold` seconds, be back after `release` more. A lighter knock never cuts a harder one short. */
  hit(scale: number, hold: number, release: number): void {
    if (this.hold > 0 && scale > this.depth) return;
    this.depth = scale;
    this.hold = hold;
    this.release = this.releaseLength = Math.max(1e-3, release);
  }

  /** Slow motion until further notice; 1 ends it. `seconds`: about how long the change takes. */
  slowTo(scale: number, seconds = 0.3): void {
    this.slowTarget = scale;
    this.slowRate = 3 / Math.max(0.03, seconds);
    if (seconds <= 0) this.slow = scale;
  }

  /** Advance by a frame of `dt` real seconds; returns the frame's game seconds. */
  frame(dt: number): number {
    this.slow += (this.slowTarget - this.slow) * (1 - Math.exp(-this.slowRate * dt));
    if (Math.abs(this.slow - this.slowTarget) < 0.004) this.slow = this.slowTarget;
    let k = 1;
    if (this.hold > 0) {
      this.hold -= dt;
      k = this.depth;
    } else if (this.release > 0) {
      this.release = Math.max(0, this.release - dt);
      const t = 1 - this.release / this.releaseLength;
      k = this.depth + (1 - this.depth) * t * t;
    }
    return dt * k * this.slow;
  }

  reset(): void {
    this.hold = this.release = 0;
    this.slow = this.slowTarget = 1;
  }
}
