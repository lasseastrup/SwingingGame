/**
 * Character animation for flat things. A thing's pose is a plain function of time: a fall, plus what is
 * left ringing of every knock it has had. Springs are linear, so knocks simply add up, and nothing is
 * simulated while the game runs: the whole performance is worked out in one go and handed to the
 * browser's compositor as keyframes, transforms and opacity only.
 *
 * It also means the harness can stop the clock anywhere (`document.getAnimations()`).
 */

export interface Pose {
  /** In the unit given to `bake` (em by default). */
  x: number;
  y: number;
  /** Degrees. */
  r: number;
  sx: number;
  sy: number;
  /** Opacity. */
  o: number;
}

/** Writes the pose at `t` seconds; it is handed over at rest. */
export type Choreo = (t: number, p: Pose) => void;

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0…1 as `t` goes from `a` to `b`. */
export const span = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a || 1e-6));

export const ease = Object.freeze({
  in2: (t: number) => t * t,
  in3: (t: number) => t * t * t,
  out2: (t: number) => 1 - (1 - t) * (1 - t),
  out3: (t: number) => 1 - (1 - t) ** 3,
  out5: (t: number) => 1 - (1 - t) ** 5,
  inOut: (t: number) => t * t * (3 - 2 * t),
  /** Past the mark and back. */
  back: (t: number, over = 1.9) => 1 + (over + 1) * (t - 1) ** 3 + over * (t - 1) ** 2,
  /** Away from the mark first: anticipation. */
  windup: (t: number, over = 1.9) => (over + 1) * t * t * t - over * t * t,
});

/** What a knock at `t0` leaves behind: starts at nothing, swings `amp` out, rings at `hz`, dies away. */
export function ring(t: number, t0: number, amp: number, hz: number, decay: number): number {
  const s = t - t0;
  return s <= 0 ? 0 : amp * Math.exp(-decay * s) * Math.sin(2 * Math.PI * hz * s);
}

/** The same released from `amp`, not knocked: a squash at the moment of landing. */
export function release(t: number, t0: number, amp: number, hz: number, decay: number): number {
  const s = t - t0;
  return s < 0 ? 0 : amp * Math.exp(-decay * s) * Math.cos(2 * Math.PI * hz * s);
}

/** Bounces of a thing dropped from height `h` that lands at `t0`: its height above the ground after that. */
export function bounce(t: number, t0: number, height: number, seconds: number, keep = 0.4): number {
  let s = t - t0;
  if (s <= 0) return 0;
  let h = height;
  let d = seconds;
  for (let i = 0; i < 5; i++) {
    if (s < d) {
      const u = (2 * s) / d - 1;
      return h * (1 - u * u);
    }
    s -= d;
    h *= keep;
    d *= Math.sqrt(keep);
  }
  return 0;
}

/** A steady pseudo-random number in −1…1 for a thing's index: every letter wobbles its own way, the same each time. */
export function quirk(i: number, salt = 0): number {
  const v = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

const rest = (p: Pose): Pose => {
  p.x = p.y = p.r = 0;
  p.sx = p.sy = p.o = 1;
  return p;
};

export interface BakeOptions {
  /** Unit of x and y. */
  unit?: 'em' | 'rem' | 'px' | '%';
  /** Samples a second. */
  fps?: number;
  /** Seconds before it begins. */
  delay?: number;
  iterations?: number;
}

export interface Baked {
  frames: { offset: number; transform: string; opacity: number }[];
  /** ms */
  duration: number;
}

/** Sample a performance into keyframes, leaving out those the browser would draw in between anyway. */
export function sample(choreo: Choreo, seconds: number, o: BakeOptions = {}): Baked {
  const unit = o.unit ?? 'em';
  const fps = o.fps ?? 60;
  const n = Math.max(1, Math.round(seconds * fps));
  const poses: Pose[] = [];
  for (let i = 0; i <= n; i++) {
    const p = rest({ x: 0, y: 0, r: 0, sx: 1, sy: 1, o: 1 });
    choreo((i / n) * seconds, p);
    poses.push(p);
  }
  // How far a straight line between two samples may miss the ones between them.
  const tol = unit === 'em' || unit === 'rem' ? 0.0025 : 0.25;
  const off = (a: Pose, b: Pose, m: Pose, t: number) =>
    Math.abs(lerp(a.x, b.x, t) - m.x) > tol ||
    Math.abs(lerp(a.y, b.y, t) - m.y) > tol ||
    Math.abs(lerp(a.r, b.r, t) - m.r) > 0.2 ||
    Math.abs(lerp(a.sx, b.sx, t) - m.sx) > 0.004 ||
    Math.abs(lerp(a.sy, b.sy, t) - m.sy) > 0.004 ||
    Math.abs(lerp(a.o, b.o, t) - m.o) > 0.02;
  const keep = [0];
  let from = 0;
  for (let i = 2; i <= n; i++) {
    let bad = false;
    for (let k = from + 1; k < i && !bad; k++) bad = off(poses[from], poses[i], poses[k], (k - from) / (i - from));
    if (bad) {
      from = i - 1;
      keep.push(from);
    }
  }
  keep.push(n);
  const r = (v: number, d: number) => +v.toFixed(d);
  return {
    duration: seconds * 1000,
    frames: keep.map((i) => {
      const p = poses[i];
      return {
        offset: i / n,
        transform: `translate(${r(p.x, 4)}${unit},${r(p.y, 4)}${unit}) rotate(${r(p.r, 2)}deg) scale(${r(p.sx, 4)},${r(p.sy, 4)})`,
        opacity: r(clamp01(p.o), 3),
      };
    }),
  };
}

/** Play something sampled beforehand, and leave no trace of it: knocks, blinks, squeezes. With `hold`, it waits out the delay in the first pose. */
export function kick(el: Element, b: Baked, delay = 0, hold = false): Animation | null {
  return typeof el.animate === 'function' ? el.animate(b.frames, { duration: b.duration, delay: delay * 1000, easing: 'linear', fill: hold ? 'backwards' : 'none' }) : null;
}

/** Perform it: the element holds the first pose before the start and the last one after the end. */
export function bake(el: Element, choreo: Choreo, seconds: number, o: BakeOptions = {}): Animation | null {
  if (typeof el.animate !== 'function') return null;
  const { frames, duration } = sample(choreo, seconds, o);
  return el.animate(frames, { duration, fill: 'both', delay: (o.delay ?? 0) * 1000, iterations: o.iterations ?? 1, easing: 'linear' });
}

/** Restart a one-off CSS-free animation on an element, dropping the one it was playing. */
const playing = new WeakMap<Element, Animation>();
export function play(el: Element, frames: Keyframe[], ms: number, easing = 'cubic-bezier(.2,.9,.3,1.2)', fill: FillMode = 'none', delay = 0): Animation | null {
  if (typeof el.animate !== 'function') return null;
  playing.get(el)?.cancel();
  const a = el.animate(frames, { duration: ms, easing, fill, delay });
  playing.set(el, a);
  return a;
}
