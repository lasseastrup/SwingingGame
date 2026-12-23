/**
 * The story's camera: shots that lie over the chase camera's, cut to or glided to, and given back.
 * A shot is a function of the time since it began, so it can follow what moves. Whatever it asks for,
 * the camera does not go inside houses: between it and what it looks at must be air.
 */
import type { Vec3, WorldQuery } from '../contracts/world';
import { newRayHit } from '../contracts/world';
import { localToChart } from '../world/chart';
import { addScaled, copy, cross, dist, lerpV, normalize, projectOnPlane, rotateAround, scale, sub, v3 } from '../sim/vec';

export interface View {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  /** Vertical field of view (degrees). */
  fov: number;
}

export function newView(): View {
  return { position: v3(), target: v3(), up: v3(0, 1, 0), fov: 50 };
}

export type Shot = (t: number, out: View) => void;

/** A place that may move. */
export type At = Vec3 | (() => Vec3);

const get = (a: At): Vec3 => (typeof a === 'function' ? a() : a);

export function smooth(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Shots of somebody, which may as well be taken from a little further round. */
const portraits = new WeakSet<Shot>();

export interface AroundOptions {
  /** Metres away, and where round it: 0 is in front (looking back at what faces `ahead`), 180 behind; degrees, left-handed as seen from above is negative. */
  distance: number;
  yaw: number;
  /** Degrees above it. */
  pitch: number;
  /** Where these go over `seconds`. */
  distanceTo?: number;
  yawTo?: number;
  pitchTo?: number;
  seconds?: number;
  /** Look this far above the point (m). */
  lift?: number;
  fov?: number;
  fovTo?: number;
  /** From exactly there, whatever is in the way: what is behind them matters. */
  exact?: boolean;
}

/** Round something that faces `ahead` (a direction along the ground): the portrait, the three-quarter, the reveal. */
export function around(center: At, ahead: At, o: AroundOptions): Shot {
  const f = v3();
  const d = v3();
  const side = v3();
  const shot: Shot = (t, out) => {
    const k = smooth(t / (o.seconds ?? 4));
    const c = get(center);
    normalize(out.up, c);
    projectOnPlane(f, get(ahead), out.up);
    normalize(f, f, side);
    rotateAround(d, f, out.up, (lerp(o.yaw, o.yawTo ?? o.yaw, k) * Math.PI) / 180);
    cross(side, d, out.up);
    normalize(side, side);
    rotateAround(d, d, side, (lerp(o.pitch, o.pitchTo ?? o.pitch, k) * Math.PI) / 180);
    addScaled(out.target, c, out.up, o.lift ?? 0);
    addScaled(out.position, out.target, d, lerp(o.distance, o.distanceTo ?? o.distance, k));
    out.fov = lerp(o.fov ?? 45, o.fovTo ?? o.fov ?? 45, k);
  };
  if (!o.exact) portraits.add(shot);
  return shot;
}

export interface OverOptions {
  /** To the right of the line between them (+) or the left (−), behind, and above the near one (m). */
  side?: number;
  back?: number;
  up?: number;
  fov?: number;
  /** Creep in by this share of the way over `seconds`. */
  creep?: number;
  seconds?: number;
}

/** Over one's shoulder at the other: for talking to people much smaller than a car. */
export function over(near: At, far: At, o: OverOptions = {}): Shot {
  const d = v3();
  const side = v3();
  const shot: Shot = (t, out) => {
    const a = get(near);
    const b = get(far);
    normalize(out.up, a);
    projectOnPlane(d, sub(d, b, a), out.up);
    normalize(d, d);
    cross(side, d, out.up);
    addScaled(out.position, a, d, -(o.back ?? 4));
    addScaled(out.position, out.position, side, o.side ?? 1.8);
    addScaled(out.position, out.position, out.up, o.up ?? 1.6);
    copy(out.target, b);
    lerpV(out.position, out.position, b, (o.creep ?? 0) * smooth(t / (o.seconds ?? 5)));
    out.fov = o.fov ?? 38;
  };
  portraits.add(shot);
  return shot;
}

/** From one place to another, looking at something. */
export function dolly(from: At, to: At, target: At, o: { seconds: number; fov?: number; fovTo?: number }): Shot {
  return (t, out) => {
    const k = smooth(t / o.seconds);
    lerpV(out.position, get(from), get(to), k);
    copy(out.target, get(target));
    normalize(out.up, out.position);
    out.fov = lerp(o.fov ?? 45, o.fovTo ?? o.fov ?? 45, k);
  };
}

/**
 * How far a shot may be walked round its subject to see it (degrees), the least first; when in the shot that is looked at (s).
 * Not as far as the back of a head: with something in the way the camera comes nearer, and it is still a face.
 */
const SIDES = [0, 14, -14, 28, -28, 45, -45, 65, -65, 90, -90] as const;
const MOMENTS = [0, 1.5, 3] as const;
const NOW = [0] as const;
/** Beyond this it is not about a subject but about a view (m). */
const ROUND = 40;
/** The height of a lamp post (m). */
const POLE = 7;
/** Places in the picture (shares of half its width and height) that want air in front of them, and how badly. */
const PICTURE = [[-0.4, 0, 0.2], [0.4, 0, 0.2], [-0.8, 0.1, 0.12], [0.8, 0.1, 0.12], [0, 0.55, 0.1]] as const;
/** Half the width of the picture for half its height: letterboxed, on a telephone. */
const WIDE = 2.1;
/** Whoever a shot is about may walk off, or float up behind a tree: it is looked at again this often (s). */
const GLANCE = 0.35;

/** Where the operator stands: how far round the subject from where the shot was asked for (radians), and where they are going. */
interface Walk {
  readonly shot: Shot;
  turn: number;
  to: number;
  /** Until the next look, and how many times in a row it was a bad one. */
  next: number;
  poor: number;
}

export class StageCamera {
  private shot: Shot | null = null;
  private time = 0;
  /** Gliding from another view: how far, and how long it takes. */
  private glide = 1;
  private glideSeconds = 1;
  private readonly from = newView();
  /** The view shown last frame: where a glide starts. */
  private readonly shown = newView();
  private readonly want = newView();
  private leaving = false;
  /** The shot is about somebody, and may be walked round them. */
  private walk: Walk | null = null;
  private readonly look = newView();
  private readonly fwd = v3();
  private readonly right = v3();
  private readonly over = v3();
  private readonly hit = newRayHit();
  private readonly d = v3();
  private readonly side = v3();
  private readonly p = v3();
  private readonly ends = v3();
  private clock = 0;
  /** How much the operator breathes (m at 10 m away). */
  handheld = 0.02;
  /** Told of every cut: to which shot, or null when the camera is the game's own again. */
  onCut: ((shot: Shot | null) => void) | null = null;

  constructor(
    private readonly query: Pick<WorldQuery, 'raycast'> | null,
    /** Lamp posts (chart metres). */
    private readonly poles: readonly { readonly x: number; readonly z: number }[] = [],
  ) {}

  get active(): boolean {
    return this.shot !== null || this.glide < 1;
  }

  /** To this shot, at once; from another side if there is a tree or a corner in the way of one that is about somebody. */
  cut(shot: Shot): void {
    this.shot = this.take(shot);
    this.time = 0;
    this.glide = 1;
    this.leaving = false;
    this.onCut?.(this.shot);
  }

  /** To this shot from wherever the camera is. */
  move(shot: Shot, seconds: number): void {
    this.set(this.from, this.shown);
    this.shot = this.take(shot);
    this.time = 0;
    this.glide = seconds > 0 ? 0 : 1;
    this.glideSeconds = seconds;
    this.leaving = false;
  }

  /** Back to the game's own camera. */
  release(seconds: number): void {
    if (!this.active) return;
    this.onCut?.(null);
    this.set(this.from, this.shown);
    this.shot = null;
    this.walk = null;
    this.glide = seconds > 0 ? 0 : 1;
    this.glideSeconds = seconds;
    this.leaving = true;
  }

  /** Lay the story's view over the chase camera's `view` (in place). */
  apply(dt: number, view: View): void {
    this.clock += dt;
    if (!this.active) {
      this.set(this.shown, view);
      return;
    }
    this.time += dt;
    this.glide = Math.min(1, this.glide + dt / Math.max(1e-3, this.glideSeconds));
    if (this.shot) {
      if (this.walk) this.stepAside(this.walk, dt);
      this.shot(this.time, this.want);
      this.keepOut(this.want);
      this.breathe(this.want);
    } else this.set(this.want, view);
    const k = smooth(this.glide);
    if (k < 1) {
      lerpV(view.position, this.from.position, this.want.position, k);
      lerpV(view.target, this.from.target, this.want.target, k);
      lerpV(view.up, this.from.up, this.want.up, k);
      normalize(view.up, view.up);
      view.fov = lerp(this.from.fov, this.want.fov, k);
    } else {
      this.set(view, this.want);
      if (this.leaving) this.leaving = false;
    }
    this.set(this.shown, view);
  }

  reset(): void {
    if (this.shot) this.onCut?.(null);
    this.shot = null;
    this.walk = null;
    this.glide = 1;
    this.leaving = false;
  }

  /** A shot as it will be taken: one that is about somebody from wherever they are best seen. */
  private take(shot: Shot): Shot {
    this.walk = null;
    if (!this.query || !portraits.has(shot)) return shot;
    const turn = this.clearSide(shot, 0, MOMENTS);
    if (turn === null) return shot;
    const walk: Walk = { shot, turn, to: turn, next: GLANCE, poor: 0 };
    this.walk = walk;
    const d = v3();
    return (t, out) => {
      shot(t, out);
      if (walk.turn === 0) return;
      sub(d, out.position, out.target);
      rotateAround(d, d, out.up, walk.turn);
      out.position.x = out.target.x + d.x;
      out.position.y = out.target.y + d.y;
      out.position.z = out.target.z + d.z;
    };
  }

  /** Something has come in between, or they have gone behind it: the operator walks on until they are seen again. */
  private stepAside(w: Walk, dt: number): void {
    w.turn += (w.to - w.turn) * (1 - Math.exp(-3.2 * dt));
    w.next -= dt;
    if (w.next > 0) return;
    w.next = GLANCE;
    w.poor = this.seen(w.shot, this.time, w.to) < 0.62 ? w.poor + 1 : 0;
    if (w.poor < 2) return;
    w.poor = 0;
    const to = this.clearSide(w.shot, this.time, NOW);
    // Not from one tree to the next.
    if (to !== null && this.seen(w.shot, this.time, to) > this.seen(w.shot, this.time, w.to) + 0.25) w.to = to;
  }

  /**
   * How far round what it looks at the shot is to be walked until nothing stands in between (radians): not
   * at all, mostly. Null when it is not about a subject but about a view, which is a view from here.
   */
  private clearSide(shot: Shot, from: number, moments: readonly number[]): number | null {
    let best = 0;
    let bestScore = -1;
    for (const degrees of SIDES) {
      const a = (degrees * Math.PI) / 180;
      let score = -0.12 * Math.abs(a);
      for (const t of moments) {
        const s = this.seen(shot, from + t, a);
        if (s < 0) return null;
        score += s / moments.length;
      }
      if (degrees === 0 && score > 0.99) return 0;
      if (score > bestScore + 0.02) {
        best = a;
        bestScore = score;
      }
    }
    return best;
  }

  /** How well the shot shows its subject at `t`, walked `turn` radians round it: 1 is perfectly, −1 that it has none. */
  private seen(shot: Shot, t: number, turn: number): number {
    const { look, d } = this;
    shot(t, look);
    sub(d, look.position, look.target);
    const far = normalize(d, d);
    if (far < 0.5 || far > ROUND) return -1;
    if (turn !== 0) rotateAround(d, d, look.up, turn);
    return this.openness(look.target, d, look.up, far, look.fov);
  }

  /** How well `target` is seen from `far` metres away in the direction `d`: 1 is perfectly. */
  private openness(target: Vec3, d: Vec3, up: Vec3, far: number, fov: number): number {
    const { hit, side, p, fwd, right, over } = this;
    const query = this.query!;
    let open = 1;
    if (query.raycast(target, d, far + 0.4, hit)) open = 0.55 * Math.min(1, hit.distance / (far + 0.4));
    else {
      // The face may be free and an ear behind a wall.
      cross(side, d, up);
      normalize(side, side);
      for (const s of [-0.4, 0.4]) {
        addScaled(p, target, side, s);
        if (query.raycast(p, d, far, hit)) open -= 0.12;
      }
      // Nor is half the picture to be the bark of a tree that stands beside the camera.
      addScaled(p, target, d, far);
      scale(fwd, d, -1);
      cross(right, fwd, up);
      normalize(right, right);
      cross(over, right, fwd);
      const tall = Math.tan((fov * Math.PI) / 360);
      for (const [x, y, weight] of PICTURE) {
        addScaled(side, fwd, right, x * tall * WIDE);
        addScaled(side, side, over, y * tall);
        const reach = 0.85 * far * normalize(side, side);
        if (query.raycast(p, side, reach, hit)) open -= weight * (1.1 - hit.distance / reach);
      }
    }
    return open - 0.45 * this.behindPole(target, d, far);
  }

  /** 1 when a lamp post stands right in the picture between the camera and `target`. */
  private behindPole(target: Vec3, d: Vec3, far: number): number {
    if (this.poles.length === 0) return 0;
    const { p, ends } = this;
    localToChart(target.x, target.y, target.z, p);
    const ax = p.x;
    const az = p.z;
    if (p.y > POLE) return 0;
    addScaled(ends, target, d, far);
    localToChart(ends.x, ends.y, ends.z, p);
    const dx = p.x - ax;
    const dz = p.z - az;
    const l = Math.hypot(dx, dz) || 1;
    let worst = 0;
    for (const o of this.poles) {
      const along = ((o.x - ax) * dx + (o.z - az) * dz) / l;
      if (along < 0.2 || along > l + 0.3) continue;
      const aside = Math.abs((o.x - ax) * dz - (o.z - az) * dx) / l;
      // Its shadow on the picture is the wider the nearer it stands to the glass.
      const near = along / l;
      worst = Math.max(worst, 1 - aside / (0.42 * (1 - near) + 0.5 * near * Math.min(1, l / 5) + 0.12));
    }
    return Math.max(0, Math.min(1, worst * 3));
  }

  /** Nothing solid between the camera and what it looks at: it comes closer rather than look at bricks. */
  private keepOut(v: View): void {
    if (!this.query) return;
    sub(this.d, v.position, v.target);
    const far = normalize(this.d, this.d);
    // What it looks at far away may well be behind a house: that is a direction, not a subject.
    if (far < 0.5 || far > ROUND) return;
    if (!this.query.raycast(v.target, this.d, far + 0.4, this.hit)) return;
    addScaled(v.position, v.target, this.d, Math.max(1.4, this.hit.distance - 0.4));
  }

  private breathe(v: View): void {
    const a = (this.handheld * dist(v.position, v.target)) / 10;
    const t = this.clock;
    v.target.x += a * (Math.sin(t * 1.3) + 0.5 * Math.sin(t * 2.9 + 1));
    v.target.y += a * (Math.sin(t * 1.1 + 2) + 0.5 * Math.sin(t * 2.3));
    v.target.z += a * (Math.sin(t * 0.9 + 4) + 0.5 * Math.sin(t * 2.6 + 3));
  }

  private set(a: View, b: View): void {
    copy(a.position, b.position);
    copy(a.target, b.target);
    copy(a.up, b.up);
    a.fov = b.fov;
  }
}

/** A point `forward`, `up` and `right` of something that faces `ahead`, in metres. (`out` may be `center`.) */
export function beside(center: Vec3, ahead: Vec3, forward: number, up: number, right: number, out: Vec3): Vec3 {
  const { x, y, z } = center;
  const u = v3();
  const f = v3();
  const r = v3();
  normalize(u, center);
  projectOnPlane(f, ahead, u);
  normalize(f, f);
  cross(r, f, u);
  scale(out, u, up);
  addScaled(out, out, f, forward);
  addScaled(out, out, r, right);
  out.x += x;
  out.y += y;
  out.z += z;
  return out;
}
