/**
 * What time it is over the city, and where that puts the sun and the Moon.
 *
 * The planet does not turn: the sun goes round it, so the time is a place, and "the time" here is the
 * local solar time at the city's centre. It comes from the time-of-day setting, from the story
 * (`LookState.hour`), or, on `cycle`, from a clock that carries a whole day by in twelve minutes.
 * Whatever changes it, the sun swings to its new place the shortest way round over a few seconds.
 *
 * Plain numbers, no three.js: tested in Node. Directions are planet-local unit vectors.
 */
import type { TimeOfDay } from '../contracts/game';
import type { Vec3Like } from '../world/chart';

const DEG = Math.PI / 180;

/** Seconds of play in a day on `cycle`. */
export const DAY_SECONDS = 720;
/** The sun's declination: north of the equator, so it passes a few degrees south of the city's zenith. */
export const SUN_DECLINATION = 16 * DEG;

/**
 * Local solar time at the city's centre for each setting. A degree of the sun's height is twelve
 * metres of ground: at golden hour the city runs from late afternoon in the west to sunset over old
 * town in the east.
 */
export const HOURS: Record<TimeOfDay, number> = {
  morning: 7.45,
  day: 13.2,
  golden: 17.02,
  night: 23.3,
  // Where the moving day starts.
  cycle: 15.6,
};

/** The shortest way from one hour to another round the clock: −12…12. */
export function hoursBetween(from: number, to: number): number {
  const d = (((to - from) % 24) + 24) % 24;
  return d > 12 ? d - 24 : d;
}

/** How long the sun's swing to a new time takes to smooth out (s): it is there after about four times this. */
const SWING = 0.85;

export class SunClock {
  /** The time shown now, 0…24. */
  hour: number;
  /** How fast it is moving (hours a second), everything included. */
  rate = 0;
  private setting: TimeOfDay;
  /** The moving day's own time (it stands still while something else has the sun). */
  private cycle = HOURS.cycle;
  /** Whether the clock shows the moving day's time exactly, or is still on its way to it. */
  private velocity = 0;
  private started = false;

  constructor(setting: TimeOfDay = 'golden') {
    this.setting = setting;
    this.hour = HOURS[setting];
  }

  /** The setting changed. The moving day takes over from whatever time it is. */
  set(setting: TimeOfDay): void {
    if (setting === this.setting) return;
    if (setting === 'cycle') this.cycle = this.started ? this.hour : HOURS.cycle;
    this.setting = setting;
  }

  /**
   * @param playDt seconds of play since the last frame (0 while paused): the moving day.
   * @param realDt seconds of real time: the swing to a new time.
   * @param asked the story's hour, or null.
   */
  update(playDt: number, realDt: number, asked: number | null, snap: boolean): void {
    const moving = this.setting === 'cycle' && asked === null;
    if (moving) this.cycle = wrap(this.cycle + (playDt * 24) / DAY_SECONDS);
    const target = asked !== null && Number.isFinite(asked) ? asked : this.setting === 'cycle' ? this.cycle : HOURS[this.setting];
    const before = this.hour;
    if (snap || !this.started) {
      // (A little further on with every frame's cut: the story is winding the clock by hand.)
      const step = this.started && realDt > 0 ? hoursBetween(before, target) : 1;
      this.hour = wrap(target);
      this.velocity = 0;
      this.rate = moving ? 24 / DAY_SECONDS : Math.abs(step) < 0.2 ? step / realDt : 0;
      this.started = true;
      return;
    }
    if (realDt <= 0) return;
    // A critically damped spring on the way still to go: it starts gently and lands without overshoot.
    const gap = -hoursBetween(before, target);
    const omega = 2 / SWING;
    const x = omega * realDt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    // The target moves by itself on `cycle`: follow it without lagging behind.
    const drift = moving ? (playDt * 24) / DAY_SECONDS / realDt : 0;
    const rel = this.velocity;
    const temp = (rel + omega * gap) * realDt;
    this.velocity = (rel - omega * temp) * decay;
    let left = (gap + temp) * decay;
    if (Math.abs(left) < 2e-4 && Math.abs(this.velocity) < 2e-3) {
      left = 0;
      this.velocity = 0;
    }
    this.hour = wrap(target + left);
    this.rate = this.velocity + drift;
  }
}

function wrap(h: number): number {
  return ((h % 24) + 24) % 24;
}

/** The unit direction toward the sun at an hour over the city (at longitude `lon`, radians). */
export function sunDirection<T extends Vec3Like>(hour: number, lon: number, out: T): T {
  return direction((hour - 12) * 15 * DEG, SUN_DECLINATION, lon, out);
}

/** How fast the sun goes round (radians a second, westward) at a clock rate in hours a second. */
export function sunTurn(rate: number): number {
  return rate * 15 * DEG;
}

/** A direction by hour angle (west of the city's meridian) and declination. */
function direction<T extends Vec3Like>(hourAngle: number, declination: number, lon: number, out: T): T {
  const l = lon - hourAngle;
  const c = Math.cos(declination);
  out.x = c * Math.cos(l);
  out.y = Math.sin(declination);
  out.z = -c * Math.sin(l);
  return out;
}

/**
 * The Moon's path: [hour, degrees west of the city's meridian, declination]. A real moon this full
 * would be down all day. This one hangs about: pale in the eastern sky all afternoon, over old town at
 * golden hour, in the north-east at midnight, in the west by morning, and it only hurries round the far
 * side while nobody is thinking of it, late in the morning. It keeps north of the zenith, never more than
 * some fifty degrees up, where one can meet its eye without lying down.
 */
const MOON_PATH: readonly (readonly [number, number, number])[] = [
  [13.2, -61, 24],
  [17, -57, 21],
  [19.5, -51, 29],
  [23.3, -42, 45],
  [27.5, 16, 58],
  [31.45, 60, 26],
  [33, 88, 20],
  [35.2, 238, 16],
  [37.2, 299, 24],
];

/** Astronomy's direction for the Moon at an hour over the city. */
export function moonDirection<T extends Vec3Like>(hour: number, lon: number, out: T): T {
  const P = MOON_PATH;
  let h = wrap(hour);
  if (h < P[0][0]) h += 24;
  let i = 0;
  while (i < P.length - 2 && h > P[i + 1][0]) i++;
  // Monotone cubic (Fritsch–Carlson): eases through the points and never turns back between them.
  const k = 1;
  const a = hermite(P, i, h, k);
  const d = hermite(P, i, h, 2);
  return direction(a * DEG, d * DEG, lon, out);
}

function hermite(P: typeof MOON_PATH, i: number, h: number, k: 1 | 2): number {
  const n = P.length;
  const at = (j: number, c: 0 | 1 | 2): number => {
    // The path closes on itself after a day (and a whole turn).
    if (j < 0) return P[n - 2 + j + 1][c] - (c === 0 ? 24 : c === 1 ? 360 : 0);
    if (j >= n) return P[j - n + 1][c] + (c === 0 ? 24 : c === 1 ? 360 : 0);
    return P[j][c];
  };
  const slope = (j: number): number => (at(j + 1, k) - at(j, k)) / (at(j + 1, 0) - at(j, 0));
  const tangent = (j: number): number => {
    const l = slope(j - 1), r = slope(j);
    return l * r <= 0 ? 0 : (2 * l * r) / (l + r);
  };
  const h0 = at(i, 0), h1 = at(i + 1, 0);
  const w = h1 - h0;
  const t = Math.min(1, Math.max(0, (h - h0) / w));
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * at(i, k) + (t3 - 2 * t2 + t) * w * tangent(i) + (3 * t2 - 2 * t3) * at(i + 1, k) + (t3 - t2) * w * tangent(i + 1);
}
