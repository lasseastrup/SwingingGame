/**
 * Free Swing (DESIGN §11, contract `ModeRuntime`): the whole planet, no clock, sparks to collect.
 *
 * A spark is collected when the hero's centre passes within `radius` of it, tested along the path
 * since the last update so a fast swing cannot skip one. Each one emits `collect` with the running
 * count. Ids already collected on this planet (`Progress.sparks[seed]`) are passed in and stay
 * collected; saving new ones is the app's job (on each `collect` event), so the mode never writes
 * to `Progress` itself.
 *
 * `status.objective` is the nearest uncollected spark within `objectiveRange` (for the off-screen
 * arrow; the HUD may leave it out in Free Swing). `stats` keeps the run's style points (each move's
 * points times one plus the flow level), top speed, longest chain of swings without touching the
 * ground, and circuits of the city (whole turns round its centre), for the pause screen; they are not
 * in `ModeStatus` yet.
 */
import type { GameEvent, PlayerSnapshot } from '../contracts/game';
import type { ModeRuntime, ModeStatus } from '../contracts/modes';
import type { Vec3 } from '../contracts/world';
import { SPARK_RADIUS } from '../world/content/sparks';
import type { Placement, Spark } from '../world/content/types';
import { segmentDistanceSq } from './crossing';
import { localToChart } from '../world/chart';

export interface FreeSwingOptions {
  /** Spark ids already collected on this planet (`Progress.sparks[String(seed)]`). */
  collected?: Iterable<number>;
  /** Collection distance (m). Default SPARK_RADIUS. */
  radius?: number;
  /** How far the objective reaches for the nearest spark (m); farther ones are not pointed at. Default 400. */
  objectiveRange?: number;
  /** Where to start; default the content's rooftop spawn. */
  spawn?: Placement;
}

export interface FreeSwingStats {
  /** Style points: each move's points times (1 + flow level at the time). */
  style: number;
  /** Fastest speed so far (m/s). */
  topSpeed: number;
  /** Swings since the hero last touched the ground, and the most in a row this run. */
  chain: number;
  longestChain: number;
  /** Complete circuits of the city round its centre, either way round. */
  laps: number;
}

/** Points per move, before the flow multiplier. */
export const STYLE_POINTS = Object.freeze({
  swing: 10,
  perfect: 25,
  nearMiss: 15,
  slingshot: 20,
  zip: 5,
  wallrun: 10,
  dive: 5,
});

export class FreeSwingMode implements ModeRuntime {
  readonly status: ModeStatus;
  readonly stats: FreeSwingStats = { style: 0, topSpeed: 0, chain: 0, longestChain: 0, laps: 0 };
  private readonly taken: Uint8Array;
  private count = 0;
  private readonly radius: number;
  private readonly range: number;
  private readonly spawn: Placement;
  private readonly prev: Vec3 = { x: 0, y: 0, z: 0 };
  private hasPrev = false;
  /** The angle travelled round the city's centre, unwrapped (rad): circuits are whole turns of it. */
  private circled = 0;
  private readonly chartTmp = { x: 0, y: 0, z: 0 };
  private lastAngle = 0;

  constructor(
    readonly sparks: readonly Spark[],
    spawn: Placement,
    options: FreeSwingOptions = {},
  ) {
    this.taken = new Uint8Array(sparks.length);
    this.radius = options.radius ?? SPARK_RADIUS;
    this.range = options.objectiveRange ?? 400;
    this.spawn = options.spawn ?? spawn;
    for (const id of options.collected ?? []) {
      if (id >= 0 && id < sparks.length && !this.taken[id]) {
        this.taken[id] = 1;
        this.count++;
      }
    }
    // The status carries the tallies themselves, so the HUD and the pause screen read them live.
    this.status = { mode: 'free', sparks: { count: this.count, total: sparks.length }, stats: this.stats, objective: null };
  }

  /** Sparks collected so far on this planet (including those passed in). */
  get collectedCount(): number {
    return this.count;
  }

  isCollected(id: number): boolean {
    return this.taken[id] === 1;
  }

  /** The ids collected so far, for saving. */
  collectedIds(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.taken.length; i++) if (this.taken[i]) out.push(i);
    return out;
  }

  start(): Placement {
    this.hasPrev = false;
    return this.spawn;
  }

  update(_dt: number, snap: PlayerSnapshot, events: readonly GameEvent[], out: GameEvent[]): void {
    const p = snap.position;
    let teleported = false;
    for (const e of events) {
      if (e.type === 'respawned') teleported = true;
      this.score(e, snap);
    }
    if (snap.speed > this.stats.topSpeed) this.stats.topSpeed = snap.speed;
    // The angle round the city's centre, in the chart.
    localToChart(p.x, p.y, p.z, this.chartTmp);
    const angle = Math.atan2(this.chartTmp.z, this.chartTmp.x);
    if (!this.hasPrev || teleported) {
      this.prev.x = p.x;
      this.prev.y = p.y;
      this.prev.z = p.z;
      this.lastAngle = angle;
      this.hasPrev = true;
    }
    // Circuits: the angle travelled, unwrapped step by step.
    let d = angle - this.lastAngle;
    if (d > Math.PI) d -= 2 * Math.PI;
    else if (d < -Math.PI) d += 2 * Math.PI;
    this.circled += d;
    this.lastAngle = angle;
    this.stats.laps = Math.floor(Math.abs(this.circled) / (2 * Math.PI));

    const r2 = this.radius * this.radius;
    const total = this.sparks.length;
    let nearest: Vec3 | null = null;
    let best = this.range * this.range;
    for (let i = 0; i < total; i++) {
      if (this.taken[i]) continue;
      const q = this.sparks[i].position;
      if (segmentDistanceSq(q, this.prev, p) <= r2) {
        this.taken[i] = 1;
        this.count++;
        out.push({ type: 'collect', kind: 'spark', id: this.sparks[i].id, count: this.count, total });
        continue;
      }
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const dz = q.z - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) {
        best = d2;
        nearest = q;
      }
    }
    if (this.status.sparks) this.status.sparks.count = this.count;
    this.status.objective = nearest;
    this.prev.x = p.x;
    this.prev.y = p.y;
    this.prev.z = p.z;
  }

  dispose(): void {
    // Nothing to free: the mode is plain data.
  }

  private score(e: GameEvent, snap: PlayerSnapshot): void {
    const st = this.stats;
    const k = 1 + snap.flowLevel;
    switch (e.type) {
      case 'lineReleased':
        // A release in the air ends a swing: it adds to the chain, and to the style by its timing.
        if (snap.mode === 'running' || snap.mode === 'rolling') break;
        st.style += (STYLE_POINTS.swing * (1 + e.quality) + (e.perfect ? STYLE_POINTS.perfect : 0)) * k;
        st.chain++;
        if (st.chain > st.longestChain) st.longestChain = st.chain;
        break;
      case 'landed':
        st.chain = 0;
        break;
      case 'nearMiss':
        st.style += STYLE_POINTS.nearMiss * k;
        break;
      case 'slingshotLaunched':
        st.style += STYLE_POINTS.slingshot * k;
        break;
      case 'zip':
        st.style += STYLE_POINTS.zip * k;
        break;
      case 'wallrunStart':
        st.style += STYLE_POINTS.wallrun * k;
        break;
      case 'diveStart':
        st.style += STYLE_POINTS.dive * k;
        break;
      default:
        break;
    }
  }
}
