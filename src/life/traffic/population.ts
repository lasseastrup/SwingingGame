/**
 * Who is on the road: keeps the wished-for number of vehicles round the hero, in a mix that always
 * has something worth looking at in it. New ones come in where nobody is looking: outside the picture,
 * behind a building, or so far off that they grow out of the haze; the same places the old ones go.
 *
 * Nothing within `SAFE` metres of the hero ever goes: the hero may be standing on it.
 */
import { mulberry32 } from '../../core/rng';
import type { LifeFocus } from '../../contracts/life';
import { LANE, type Roads } from './roads';
import type { Car, TrafficSim } from './sim';
import { ROAD_KINDS, SPECS } from './specs';

/** Metres between the places cars may appear at. */
const POST_STEP = 11;
/** Nothing is taken away nearer than this to the hero, whoever is (not) looking. */
const SAFE = 45;
/** Nothing appears nearer than this, hidden or not: a car round the corner is about to be seen. */
const CLOSEST = 38;

/** Whether the camera can see a place (the owner knows the frustum and the buildings). */
export type Seen = (x: number, y: number, z: number) => boolean;

export class Population {
  /** How many vehicles there should be. */
  target = 60;
  /** How far from the hero they live (m). */
  radius = 180;
  /** Set to fill the streets at once, in plain sight too (the start, a jump across town). */
  fill = true;
  private readonly lane: Int32Array;
  private readonly at: Float32Array;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly counts = new Int32Array(SPECS.length);
  private readonly random: () => number;
  private readonly total: number;
  private turn = 0;

  constructor(
    private readonly sim: TrafficSim,
    roads: Roads,
    seed: number,
  ) {
    const T = roads.tracks;
    const lane: number[] = [];
    const at: number[] = [];
    const p: number[] = [];
    const q = { x: 0, y: 0, z: 0 };
    for (let t = 0; t < T.count; t++) {
      if (T.kind[t] !== LANE) continue;
      for (let s = 5; s < T.length[t] - 9; s += POST_STEP) {
        T.at(t, s, q);
        lane.push(t);
        at.push(s);
        p.push(q.x, q.y, q.z);
      }
    }
    const n = lane.length;
    this.lane = Int32Array.from(lane);
    this.at = Float32Array.from(at);
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.px[i] = p[i * 3];
      this.py[i] = p[i * 3 + 1];
      this.pz[i] = p[i * 3 + 2];
    }
    this.random = mulberry32(seed);
    this.total = ROAD_KINDS.reduce((a, k) => a + SPECS[k].moving, 0);
  }

  /** Called once a tick or a frame: takes away who has fallen behind, brings in a few new ones. */
  update(focus: LifeFocus, seen: Seen, keep: (c: Car) => boolean, arrived: (c: Car, faded: boolean) => void): void {
    const f = focus.position;
    const cars = this.sim.cars;
    // A few cars a call are looked at for going, all of them after a jump.
    const share = this.fill ? cars.length : Math.ceil(cars.length / 8);
    for (let i = 0; i < share; i++) {
      const c = cars[this.turn];
      this.turn = (this.turn + 1) % cars.length;
      if (!c.on || keep(c)) continue;
      const d = Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z);
      if (d < SAFE) continue;
      const gone = d > this.radius + 24 || (this.sim.isLost(c) && !c.frozen) || this.sim.count > this.target;
      if (!gone) continue;
      // Far away it shrinks out of the picture; near by only when nobody sees it.
      if (d > this.radius + 60 || this.fill || !seen(c.x, c.y, c.z)) this.sim.despawn(c);
    }
    if (this.sim.count >= this.target) {
      this.fill = false;
      return;
    }
    this.countKinds();
    const wanted = this.target - this.sim.count;
    let tries = this.fill ? wanted * 60 : 70;
    let coming = this.fill ? wanted : 3;
    const n = this.lane.length;
    while (tries-- > 0 && coming > 0) {
      const i = Math.floor(this.random() * n);
      const d = Math.hypot(this.px[i] - f.x, this.py[i] - f.y, this.pz[i] - f.z);
      if (d > this.radius || d < (this.fill ? 16 : CLOSEST)) continue;
      let faded = false;
      if (!this.fill) {
        // In plain sight only at the rim, where it grows out of nothing over a second.
        if (d > this.radius * 0.86) faded = true;
        else if (seen(this.px[i], this.py[i], this.pz[i])) continue;
      }
      const lane = this.lane[i];
      const kind = this.pickKind(this.sim.roads.tracks.wide[lane]);
      const car = this.sim.spawn(kind, lane, this.at[i] + (this.random() - 0.5) * 6, 0.6 + this.random() * 0.35);
      if (!car) continue;
      this.counts[kind]++;
      arrived(car, faded);
      coming--;
    }
    this.fill = false;
  }

  private countKinds(): void {
    this.counts.fill(0);
    for (const c of this.sim.cars) if (c.on) this.counts[c.kind]++;
  }

  /** The kind the streets are shortest of, give or take: so there is always a bus and never four limousines. */
  private pickKind(wide: boolean): number {
    let best = ROAD_KINDS[0];
    let most = -Infinity;
    for (const k of ROAD_KINDS) {
      if (SPECS[k].wide && !wide) continue;
      const due = (SPECS[k].moving / this.total) * this.target;
      const short = (due - this.counts[k]) / Math.sqrt(due) + this.random() * 0.9 + (SPECS[k].wide ? 0.5 : 0);
      if (short > most) {
        most = short;
        best = k;
      }
    }
    return best;
  }
}
