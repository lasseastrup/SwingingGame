/**
 * The look the renderer draws with: `LookState` (contracts/look.ts), which anyone may write at any
 * time, followed smoothly. Weather rolls in, a focus pull takes a breath, a blink is quick; only
 * `snap` (a cut) takes everything at once. A camera that jumps takes its lens along: the next shot begins
 * in focus and as it is graded, while the rain and the hour go on as they were.
 *
 * Plain numbers, no three.js: the glides are tested in Node.
 */
import type { LookState } from '../contracts/look';
import type { PhotoFilter } from '../contracts/meta';

/** How long (s) each field takes to cover about two thirds of the way to a new value: [rising, falling]. */
const GLIDE = {
  rain: [1.6, 2.4],
  snow: [4, 6],
  // Streets soak quickly and dry slowly.
  wet: [2.2, 7],
  fog: [2.5, 3.5],
  wind: [1.2, 2],
  moonSize: [2.5, 2.5],
  moonFace: [2.5, 2.5],
  moonEyes: [0.07, 0.05],
  exposure: [0.35, 0.35],
  saturation: [0.35, 0.35],
  contrast: [0.35, 0.35],
  warmth: [0.5, 0.5],
  vignette: [0.3, 0.3],
  grain: [0.3, 0.3],
  motionBlur: [0.2, 0.2],
  bloom: [0.4, 0.4],
  blur: [0.18, 0.18],
  focus: [0.16, 0.16],
  focusRange: [0.16, 0.16],
} as const;

export type LookField = keyof typeof GLIDE;
const FIELDS = Object.keys(GLIDE) as LookField[];
/** What belongs to the camera, and not to the world in front of it. */
const LENS: ReadonlySet<LookField> = new Set<LookField>(['exposure', 'saturation', 'contrast', 'warmth', 'vignette', 'grain', 'motionBlur', 'bloom', 'blur', 'focus', 'focusRange']);

/** How fast a colour-fringe pulse dies away (1/s). */
const FRINGE_DECAY = 5.5;
/** How long the Moon's arms take to come up. */
const ARMS = 1.6;
/** How long the Moon takes to swing most of the way to a new place. */
const MOON_SWING = 1.4;

/** What the renderer reads: the same names as `LookState`, on their way there. */
export class LookGlide {
  rain = 0;
  snow = 0;
  wet = 0;
  fog = 0;
  wind = 0.2;
  moonSize = 1;
  moonFace = 0;
  moonEyes = 0;
  exposure = 1;
  saturation = 1;
  contrast = 1;
  warmth = 0;
  vignette = 0.2;
  grain = 0;
  motionBlur = 0.5;
  bloom = 1;
  blur = 0;
  focus = 12;
  focusRange = 10;
  /** The pulse as it stands (the renderer lets `LookState.fringe` itself die away). */
  fringe = 0;
  /** 0 no arms … 1 up and waving. */
  moonArms = 0;
  /** How far the Moon has swung from astronomy's place (0) to `moonToward` (1). */
  moonLed = 0;
  filter: PhotoFilter = 'none';
  /** This frame is a cut: nothing may be carried over from the last one (motion blur, dissolves). */
  cut = true;
  private started = false;

  /** Follow `look` for `dt` seconds of real time (`jumped`: the camera has). Lets its fringe pulse decay and clears its `snap`. */
  update(look: LookState, dt: number, jumped = false): this {
    const snap = look.snap || !this.started;
    this.started = true;
    this.cut = snap;
    look.snap = false;
    for (let i = 0; i < FIELDS.length; i++) {
      const f = FIELDS[i];
      const to = look[f];
      if (!Number.isFinite(to)) continue; // a bad value written by somebody must not stick
      const from = this[f];
      if (snap || (jumped && LENS.has(f))) this[f] = to;
      else if (from !== to) {
        const next = from + (to - from) * (1 - Math.exp(-dt / GLIDE[f][to > from ? 0 : 1]));
        // Land, so that "off" becomes exactly off and costs nothing.
        this[f] = Math.abs(to - next) < 1e-3 ? to : next;
      }
    }
    this.fringe = Math.max(0, look.fringe);
    look.fringe = this.fringe < 0.004 ? 0 : this.fringe * Math.exp(-dt * FRINGE_DECAY);
    this.moonArms = toward(this.moonArms, look.moonArms ? 1 : 0, dt, ARMS, snap);
    this.moonLed = toward(this.moonLed, look.moonToward ? 1 : 0, dt, MOON_SWING, snap);
    this.filter = look.filter;
    return this;
  }
}

function toward(from: number, to: number, dt: number, time: number, snap: boolean): number {
  if (snap) return to;
  const next = from + (to - from) * (1 - Math.exp(-dt / time));
  return Math.abs(to - next) < 1e-3 ? to : next;
}

/** At most `step` nearer to `to`: a fade that arrives, and then stays where it is. */
export function towards(from: number, to: number, step: number): number {
  return to > from ? Math.min(to, from + step) : Math.max(to, from - step);
}
