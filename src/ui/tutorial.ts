/**
 * The tutorial's state machine (DESIGN §12.5): one prompt at a time, each advancing when the player
 * has done what it asks, with a short word of praise in between. Skippable at any point.
 *
 * DOM-free so it runs in Node tests; `tutorialView.ts` draws it. The steps are data: a condition
 * polled every frame (`check`), a condition on game events (`onEvent`), or both.
 */
import type { GameEvent } from '../contracts/game';

/** Which thumb a prompt sits next to. */
export type TutorialSide = 'left' | 'right' | 'both' | 'center';

/** The little picture on a prompt. */
export type TutorialIcon = 'hold' | 'release' | 'tap' | 'alternate' | 'upswing' | 'turn' | 'both' | 'info';

export interface TutorialStep {
  id: string;
  side: TutorialSide;
  icon: TutorialIcon;
  /** The instruction, a few words ("Hold the right side"). */
  text: string;
  /** An optional second line. */
  hint?: string;
  /** Polled every update with the frame's dt; the step is done once it has returned true for `hold` seconds. */
  check?: (dt: number) => boolean;
  /** Seconds `check` must keep returning true. Default 0: once is enough. */
  hold?: number;
  /** Called with every game event while the step is up; returning true does the step. */
  onEvent?: (e: GameEvent) => boolean;
  /** Shown when the step is done, read at that moment. Default "Nice!". */
  praise?: string | (() => string);
  /** A bigger celebration for this step's praise (the first perfect release), read when it is done. */
  celebrate?: boolean | (() => boolean);
  /** The prompt stays up at least this long before it can be done (s), so it is read. Default 0.6. */
  minTime?: number;
  /**
   * Move on without praise after this long (s), for a step the surroundings may not allow (turning
   * needs a place with nothing to swing from). Default: wait for ever.
   */
  timeout?: number;
}

export type TutorialPhase = 'idle' | 'prompt' | 'praise' | 'done';

export interface TutorialOptions {
  /** How long the praise shows between steps (s). Default 0.9. */
  praiseTime?: number;
  /** Every change of phase or step. */
  onChange?: (t: TutorialMachine) => void;
  /** The last step was done (false) or the player skipped (true). */
  onFinish?: (skipped: boolean) => void;
}

export class TutorialMachine {
  phase: TutorialPhase = 'idle';
  /** Index of the current step; −1 before the start. */
  index = -1;
  skipped = false;
  /** Seconds the current prompt has been up. */
  stepTime = 0;
  /** The praise for the step just done, and whether it is a big one. */
  praiseText = '';
  celebrating = false;
  private held = 0;
  private satisfied = false;
  private praiseLeft = 0;

  constructor(
    readonly steps: readonly TutorialStep[],
    private readonly opts: TutorialOptions = {},
  ) {}

  get step(): TutorialStep | null {
    return this.steps[this.index] ?? null;
  }

  get count(): number {
    return this.steps.length;
  }

  /** True from start() until the last step is done or the tutorial is skipped. */
  get active(): boolean {
    return this.phase === 'prompt' || this.phase === 'praise';
  }

  start(): void {
    this.skipped = false;
    if (this.steps.length === 0) {
      this.finish(false);
      return;
    }
    this.enter(0);
  }

  update(dt: number): void {
    if (this.phase === 'prompt') {
      const step = this.steps[this.index];
      this.stepTime += dt;
      if (step.check) {
        if (step.check(dt)) {
          this.held += dt;
          if (this.held >= (step.hold ?? 0)) this.satisfied = true;
        } else {
          this.held = 0;
        }
      }
      if (!this.satisfied && step.timeout !== undefined && this.stepTime >= step.timeout) {
        if (this.index + 1 < this.steps.length) this.enter(this.index + 1);
        else this.finish(false);
        return;
      }
      if (this.satisfied && this.stepTime >= (step.minTime ?? 0.6)) {
        this.phase = 'praise';
        this.praiseLeft = this.opts.praiseTime ?? 0.9;
        this.praiseText = (typeof step.praise === 'function' ? step.praise() : step.praise) ?? 'Nice!';
        this.celebrating = (typeof step.celebrate === 'function' ? step.celebrate() : step.celebrate) ?? false;
        if (this.celebrating) this.praiseLeft *= 1.6;
        this.changed();
      }
    } else if (this.phase === 'praise') {
      this.praiseLeft -= dt;
      if (this.praiseLeft <= 0) {
        if (this.index + 1 < this.steps.length) this.enter(this.index + 1);
        else this.finish(false);
      }
    }
  }

  /** Feed every game event; one that does the current step counts even before its minTime is up. */
  event(e: GameEvent): void {
    if (this.phase !== 'prompt') return;
    const step = this.steps[this.index];
    if (step.onEvent?.(e)) this.satisfied = true;
  }

  skip(): void {
    if (!this.active) return;
    this.skipped = true;
    this.finish(true);
  }

  /** Back to idle without finishing (e.g. quitting to the menu mid-tutorial). */
  reset(): void {
    this.phase = 'idle';
    this.index = -1;
    this.skipped = false;
    this.changed();
  }

  private enter(i: number): void {
    this.index = i;
    this.phase = 'prompt';
    this.stepTime = 0;
    this.held = 0;
    this.satisfied = false;
    this.changed();
  }

  private finish(skipped: boolean): void {
    this.phase = 'done';
    this.changed();
    this.opts.onFinish?.(skipped);
  }

  private changed(): void {
    this.opts.onChange?.(this);
  }
}
