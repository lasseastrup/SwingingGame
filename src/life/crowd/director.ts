/**
 * Who puts a hand up, where and when: the most important thing the crowd does (VISION §5).
 *
 * As the hero comes along a street, the director plans places at the kerbs ahead of it: runs of
 * hands down one side, then a gap long enough to weave across, then a run down the other. Spacing
 * is in seconds of the hero's own speed, so the rhythm stays playable from a trundle to a slide, and
 * the more famous the car, the longer and denser the runs. Each place gets a citizen well before
 * the car is there: whoever is walking by steps up to the kerb, and where nobody is, somebody from
 * out of sight comes running out.
 *
 * Off the streets (the park, a square) or standing still, people round the car simply offer a hand
 * where they are, or walk up to it.
 */
import { CURB_WIDTH } from '../../world/layout/params';
import { CRATE, DO, type Citizen } from './citizen';
import type { Crowd } from './Crowd';
import { alongPath, newStreetPoint, type Strip } from './network';
import { hypot } from '../cast/puppet/hypot';

interface Slot {
  on: boolean;
  street: number;
  /** Which side of the hero's way it is on: +1 left of the street, −1 right. */
  side: number;
  /** Distance along the street's centreline. */
  u: number;
  /** Where the kerb is, and the way from it out into the road (unit). */
  x: number;
  z: number;
  outX: number;
  outZ: number;
  /** How far left of the middle of the street the kerb is (m), and how far out from it they stand. */
  kerb: number;
  out: number;
  /** The heading that faces the road square on. */
  road: number;
  /** Something is coming: back to the kerb for this long (s). */
  back: number;
  who: Citizen | null;
}

const { min, max, abs, sign } = Math;
/** The Ring's planted median: half its width where one can still stand (m). */
const MEDIAN = 1.36;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class HandDirector {
  /** The street the hero is on, which way along it, how far along and how far to the left of its middle. */
  street = -1;
  dir = 1;
  u = 0;
  offset = 0;
  /** The planted strip down the middle, by street: where there is one, people stand on it too. */
  strips: readonly (readonly Strip[])[] = [];
  private planned = 0;
  private side = 1;
  private left = 0;
  /** This run is on both sides at once: arms out like an aeroplane. */
  private gate = false;
  private turn = 0;
  private doubt = 0;
  private parked = 0;
  private open = 0;
  private readonly slots: Slot[] = [];
  private readonly at = newStreetPoint();
  private readonly here = newStreetPoint();

  constructor(private readonly crowd: Crowd) {
    for (let i = 0; i < 36; i++) this.slots.push({ on: false, street: 0, side: 1, u: 0, x: 0, z: 0, outX: 0, outZ: 0, kerb: 0, out: 0, road: 0, back: 0, who: null });
  }

  /** Forget everything (the hero was put somewhere else). */
  reset(): void {
    for (const s of this.slots) this.release(s, false);
    this.street = -1;
    this.doubt = 0;
  }

  /** How far ahead hands are planned (m): always more than two seconds, and 34 m. */
  get reach(): number {
    return min(120, max(38, this.crowd.hero.run * 3.4));
  }

  update(dt: number): void {
    const { hero, net } = this.crowd;
    const { streets } = net;
    const v = hero.run;
    if (hero.altitude < 24 && v > 3) {
      const i = streets.find(hero.x, hero.z, hero.vx / v, hero.vz / v, 6, this.here);
      if (i >= 0 && abs(this.here.along) > 0.55) {
        const dir = this.here.along >= 0 ? 1 : -1;
        if (i === this.street && dir === this.dir) {
          this.doubt = 0;
          this.u = this.here.u;
          this.offset = this.here.offset;
        } else if ((this.doubt += dt) > (this.street < 0 ? 0 : 0.22)) this.enter(i, dir);
      } else if (this.street >= 0 && (this.doubt += dt) > 0.8) this.leave();
    } else if (this.street >= 0 && (this.doubt += dt) > 1.4) this.leave();

    if (this.street >= 0) this.plan();
    for (const s of this.slots) if (s.on) this.tend(s, dt);
    this.watchTraffic(dt);
    if (v < 3.5 && hero.altitude < 4) this.around(dt);
    else if (this.street < 0 && hero.altitude < 14) this.inTheOpen(dt);
  }

  private enter(street: number, dir: number): void {
    for (const s of this.slots) if (s.on) this.release(s, true);
    this.street = street;
    this.dir = dir;
    this.u = this.here.u;
    this.offset = this.here.offset;
    this.doubt = 0;
    // The first hands go up near enough to be seen going up, far enough to be steered for.
    this.planned = this.u + dir * max(13, this.crowd.hero.run * 1.15);
    this.side = this.nearSide();
    this.gate = false;
    this.left = this.runLength();
  }

  private leave(): void {
    for (const s of this.slots) if (s.on) this.release(s, true);
    this.street = -1;
    this.doubt = 0;
  }

  /** The side of the street the hero is driving on. */
  private nearSide(): number {
    return abs(this.offset) < 0.6 ? (this.crowd.rng.chance(0.5) ? 1 : -1) : sign(this.offset);
  }

  private runLength(): number {
    const { hero, rng } = this.crowd;
    return rng.int(2, 4) + Math.round(hero.fame * rng.range(1.5, 4.4));
  }

  /** Metres to the next hand of a run. */
  private step(): number {
    const { hero } = this.crowd;
    return min(18, max(5.5, max(9, hero.run) * lerp(0.76, 0.38, min(1, hero.fame * 1.15))));
  }

  private plan(): void {
    const { hero, net, rng } = this.crowd;
    const { streets } = net;
    const closed = streets.lines[this.street].closed;
    const L = streets.length[this.street];
    // On a loop distances wrap; plan in the lap the hero is in.
    if (closed) {
      while ((this.planned - this.u) * this.dir > L / 2) this.planned -= this.dir * L;
      while ((this.planned - this.u) * this.dir < -L / 2) this.planned += this.dir * L;
    }
    // Never behind, however fast the last seconds went.
    const least = this.u + this.dir * max(12, hero.run * 1.1);
    if ((this.planned - least) * this.dir < 0) this.planned = least;
    let guard = 0;
    while ((this.planned - this.u) * this.dir < this.reach && guard++ < 6) {
      if (this.left <= 0) {
        // Across the road, with time to get there; on a wide one it is worth staying a while.
        const wide = streets.half[this.street] > 6;
        this.side = wide && rng.chance(0.4) ? this.nearSide() : -this.side;
        if (this.far(this.side)) this.side = -this.side;
        this.gate = rng.chance(0.12 + 0.6 * hero.fame);
        this.left = this.runLength();
        this.planned += this.dir * (max(9, hero.run * (wide ? 1.1 : 0.85)) + lerp(15, 0, min(1, hero.fame * 1.3)) * rng.range(0.6, 1.2));
        continue;
      }
      if (!closed && (this.planned < 4 || this.planned > L - 4)) return;
      const met = this.place(this.planned, this.side);
      if ((this.gate && !this.far(-this.side) && this.place(this.planned, -this.side)) || met) {
        this.left--;
        this.planned += this.dir * this.step() * rng.range(0.88, 1.14);
      } else if (abs(this.kerbOf(this.side)) < 2 && !this.planted(this.street, this.lap(this.planned)) && !this.far(-this.side)) {
        // The strip has ended: the rest of the run is over at the kerb, as soon as one can be there.
        this.side = -this.side;
        this.planned += this.dir * max(8, hero.run * 0.8);
      } else this.planned += this.dir * 2.5;
    }
  }

  /**
   * How far off the kerb somebody stands for a car that passes `gap` metres from it: people come out
   * to meet it, as they do on a mountain stage of a cycle race, and the further the better they know it.
   */
  private outFor(gap: number): number {
    const { fame } = this.crowd.hero;
    return max(0, min(lerp(1.6, 3.4, fame), gap - lerp(4.2, 3.4, fame)));
  }

  /** How far left of the middle of the street the kerb on a side of the hero's way is. */
  private kerbOf(side: number): number {
    const { streets } = this.crowd.net;
    const i = this.street;
    const mine = this.offset >= 0 ? 1 : -1;
    // The middle of the Ring is planted: the other side of the carriageway is the edge of that.
    if (streets.lines[i].kind === 'boulevard' && side !== mine) return mine * MEDIAN;
    return side * (streets.half[i] + CURB_WIDTH + 0.26);
  }

  /** A hand on this side would be out of reach however hard one steered for it. */
  private far(side: number): boolean {
    const gap = abs(this.offset - this.kerbOf(side));
    return gap - this.outFor(gap) > 7.4;
  }

  /** Put a hand at distance `u` along the street on one side, if there is a kerb there and somebody to stand on it. */
  private place(u: number, side: number): boolean {
    const { net, hero, rng } = this.crowd;
    const { streets } = net;
    const slot = this.slots.find(free);
    if (!slot) return false;
    const i = this.street;
    const at = this.lap(u);
    const kerb = this.kerbOf(side);
    const median = abs(kerb) < 2;
    if (!median) {
      let footway = false;
      for (const p of net.footways[i][side > 0 ? 0 : 1]) {
        const s = alongPath(net.paths[p], at);
        if (s >= 1.5 && s <= net.paths[p].length - 1.5) {
          footway = true;
          break;
        }
      }
      if (!footway) return false;
    }
    // Out into the road: right of the street from its left side, and the other way about.
    const outward = median ? Math.sign(kerb) : -side;
    if (!streets.point(i, at, kerb, this.at)) return false;
    const { x, z, dx, dz } = this.at;
    // It is not planted all the way: near a junction the middle of the road is only that.
    if (median && !this.planted(i, at)) return false;
    if (this.crowd.blocked(x, z, 0.3)) return false;
    // Somebody is there already.
    for (const s of this.slots) if (s.on && hypot(s.x - x, s.z - z) < 3) return false;
    const outX = dz * outward, outZ = -dx * outward;
    const road = Math.atan2(outX, outZ);
    // As far out as there is time to walk before the car is near.
    const time = ((u - this.u) * this.dir) / max(4, hero.run) - 1.1;
    const out = median ? 0 : min(this.outFor(abs(this.offset - kerb)), max(0, time) * 3);
    const c = this.recruit(x, z, outX, outZ, out, hypot(x - hero.x, z - hero.z));
    if (!c) return false;
    slot.on = true;
    slot.street = i;
    slot.side = side;
    slot.u = at;
    slot.x = x;
    slot.z = z;
    slot.outX = outX;
    slot.outZ = outZ;
    slot.kerb = kerb;
    slot.road = road;
    slot.back = 0;
    slot.who = c;
    slot.out = out;
    c.slot = this.slots.indexOf(slot);
    this.stand(slot, c);
    c.hurry = 3.6 + 0.8 * c.person.bounce;
    c.facing = road;
    c.begin(DO.offer, 'highFive');
    // The hand on the side of the road, held out where the car will come past.
    c.cue.right = this.handFor(c, road, this.dir * dx, this.dir * dz);
    c.cue.t = rng.range(0, 0.3);
    return true;
  }

  /** A distance along the hero's street, brought into the one lap a loop has. */
  private lap(u: number): number {
    const { lines, length } = this.crowd.net.streets;
    const L = length[this.street];
    return lines[this.street].closed ? ((u % L) + L) % L : u;
  }

  /** The strip in the middle of a street goes by here. */
  private planted(street: number, u: number): boolean {
    const L = this.crowd.net.streets.length[street];
    for (const s of this.strips[street] ?? []) if ((u >= s.from && u <= s.to) || (u + L >= s.from && u + L <= s.to) || (u - L >= s.from && u - L <= s.to)) return true;
    return false;
  }

  /** Tell a place's citizen where exactly it is. */
  private stand(s: Slot, c: Citizen): void {
    const out = s.back > 0 ? 0 : s.out;
    c.goalX = s.x + s.outX * out;
    c.goalZ = s.z + s.outZ * out;
    c.goalY = (out > 0.45 ? 0 : 0.15) + (c.big === 'crate' ? CRATE : 0);
  }

  /** The heading a place faces, for whoever stands on it. */
  roadOf(slot: number): number {
    return this.slots[slot].road;
  }

  /** Whoever stands out in the road steps back when something else comes along it: one place a frame. */
  private watchTraffic(dt: number): void {
    for (const s of this.slots) if (s.back > 0) s.back -= dt;
    this.turn = (this.turn + 1) % this.slots.length;
    const s = this.slots[this.turn];
    if (!s.on || !s.who || s.out < 0.5) return;
    if (this.crowd.oncoming(s.x + s.outX * s.out, s.z + s.outZ * s.out)) s.back = 1.4;
  }

  /** True for the right hand: the one further down the road, unless it is full. */
  private handFor(c: Citizen, road: number, dx: number, dz: number): boolean {
    const left = Math.cos(road) * dx - Math.sin(road) * dz;
    return this.crowd.freeHand(c, left < 0);
  }

  /** Somebody for a place at the kerb, or `out` metres off it: a passer-by, or somebody nobody is looking at. */
  private recruit(x: number, z: number, outX: number, outZ: number, out: number, far: number): Citizen | null {
    const { crowd } = this;
    let best: Citizen | null = null;
    let score = Infinity;
    for (const c of crowd.people) {
      if (!c.on || !(crowd.idle(c) || crowd.keen(c)) || crowd.busyHands(c) || c.dog >= 0 || c.big === 'pram' || c.big === 'rollator' || c.big === 'guitar') continue;
      const d = hypot(c.x - x, c.z - z);
      if (d > 8) continue;
      // The tall and the bold first: little ones need something to stand on.
      const s = d + (c.palmHeight < 1.32 ? 5 : 0) - 2 * c.person.bold;
      if (s < score) {
        score = s;
        best = c;
      }
    }
    if (best && best.palmHeight >= 1.3) {
      crowd.leaveCompany(best);
      return best;
    }
    // Nobody there: call somebody, unless they would appear under the hero's nose.
    const seen = crowd.inSight(x, z);
    if (seen && far < 30) return null;
    const c = crowd.draft(this.crowd.rng.chance(0.3));
    if (!c) return null;
    // From the back of the pavement, three steps from the kerb; those who need a box stand on it already.
    const small = c.palmHeight < 1.36;
    const from = small ? out : seen ? 0 : -2.4;
    crowd.put(c, x + outX * from, z + outZ * from, Math.atan2(outX, outZ), from > 0.45 ? 0 : 0.15, seen);
    if (small) {
      c.big = 'crate';
      c.y += CRATE;
    }
    return c;
  }

  /** Keep a place's citizen turned to the car, and let them down gently once it is past. */
  private tend(s: Slot, dt: number): void {
    const c = s.who;
    const { hero, net } = this.crowd;
    if (!c || c.do !== DO.offer || c.slot < 0 || this.slots[c.slot] !== s) {
      s.on = false;
      s.who = null;
      return;
    }
    let ahead = (s.u - this.u) * this.dir;
    if (net.streets.lines[s.street].closed) {
      const L = net.streets.length[s.street];
      ahead = ((ahead + L / 2) % L + L) % L - L / 2;
    }
    if (this.street === s.street && ahead > max(9, hero.run * 1.05) && c.big !== 'crate' && !onMedian(s)) {
      // While there is time they come out as far as the car's line asks for; then they stand still and wait.
      const want = this.outFor(abs(this.offset - s.kerb));
      s.out += max(-1.6 * dt, min(1.6 * dt, want - s.out));
    }
    this.stand(s, c);
    if (this.street === s.street && ahead < -1.1) {
      // Past it, and nobody took the hand.
      this.release(s, false);
      if (hero.altitude < 7) this.crowd.missed(c);
      else this.crowd.marvel(c);
      return;
    }
    if (hypot(s.x - hero.x, s.z - hero.z) > this.reach + 40) this.release(s, true);
  }

  private release(s: Slot, wave: boolean): void {
    const c = s.who;
    s.on = false;
    s.who = null;
    if (!c || c.do !== DO.offer) return;
    c.slot = -1;
    if (wave) this.crowd.letDown(c);
  }

  /** The car has stopped: people come up to it. */
  private around(dt: number): void {
    const { crowd } = this;
    const { hero, rng } = crowd;
    this.parked -= dt;
    if (this.parked > 0) return;
    this.parked = lerp(1.6, 0.45, hero.fame);
    let offering = 0;
    let best: Citizen | null = null;
    let near = 15 + 10 * hero.fame;
    for (const c of crowd.people) {
      if (!c.on) continue;
      const d = hypot(c.x - hero.x, c.z - hero.z);
      if (c.do === DO.offer && d < 9) offering++;
      if (!crowd.idle(c) || c.calm > 3 || crowd.busyHands(c) || c.palmHeight < 1.0) continue;
      if (d < near) {
        near = d;
        best = c;
      }
    }
    if (!best || offering >= 1 + Math.round(hero.fame * 6)) return;
    // A little to one side of whoever is there already. The first step from the kerb is where bins and hydrants stand:
    // there only if nothing behind it is near enough.
    const a = Math.atan2(best.x - hero.x, best.z - hero.z) + rng.range(-0.5, 0.5);
    if (!this.comeUp(best, a, 0.85)) this.comeUp(best, a, 0.35);
  }

  /** Send somebody to the nearest free place in a direction from the car that is `behind` metres from the kerb, to hold a hand out there. */
  private comeUp(c: Citizen, a: number, behind: number): boolean {
    const { crowd } = this;
    const { hero, rng } = crowd;
    for (let r = 2.5; r <= 6.5; r += 0.5) {
      const x = hero.x + Math.sin(a) * r;
      const z = hero.z + Math.cos(a) * r;
      if (crowd.net.streets.clearance(x, z) < behind || crowd.blocked(x, z, 0.3) || crowd.crowded(x, z, 0.75, c)) continue;
      crowd.leaveCompany(c);
      c.goalX = x;
      c.goalZ = z;
      c.goalY = crowd.ground(x, z);
      c.hurry = 2.6;
      c.facing = Math.atan2(hero.x - x, hero.z - z);
      c.begin(DO.offer, 'highFive', rng.range(5, 9));
      c.cue.right = crowd.freeHand(c, rng.chance(0.5));
      return true;
    }
    return false;
  }

  /** No street here: whoever stands near the way ahead holds a hand out. */
  private inTheOpen(dt: number): void {
    const { crowd } = this;
    const { hero } = crowd;
    this.open -= dt;
    if (this.open > 0) return;
    this.open = lerp(0.5, 0.16, hero.fame);
    const vx = hero.vx / max(1, hero.run), vz = hero.vz / max(1, hero.run);
    for (const c of crowd.people) {
      if (!c.on || !crowd.idle(c) || c.calm > 2 || crowd.busyHands(c)) continue;
      const dx = c.x - hero.x, dz = c.z - hero.z;
      const ahead = dx * vx + dz * vz;
      const aside = dx * vz - dz * vx;
      if (ahead < max(9, hero.run * 0.8) || ahead > max(26, hero.run * 2.4) || abs(aside) > 6 || abs(aside) < 1.7) continue;
      crowd.leaveCompany(c);
      c.goalX = c.x;
      c.goalZ = c.z;
      c.facing = c.toward(hero.x, hero.z);
      c.begin(DO.offer, 'highFive', ahead / max(3, hero.run) + 1.2);
      c.cue.right = crowd.freeHand(c, aside > 0);
      return;
    }
  }

  /** The direction the hero is expected along the street, chart (x, z): for whoever wants to be ahead of it. */
  ahead(metres: number, side: number, out: { x: number; z: number }): boolean {
    if (this.street < 0) return false;
    const { streets } = this.crowd.net;
    const i = this.street;
    if (!streets.point(i, this.u + this.dir * metres, side * (streets.half[i] + CURB_WIDTH + streets.walk[i] / 2), this.at)) return false;
    out.x = this.at.x;
    out.z = this.at.z;
    return true;
  }

  /** Hands up now, for tests and tuning. */
  get count(): number {
    let n = 0;
    for (const s of this.slots) if (s.on) n++;
    return n;
  }
}

const free = (s: Slot): boolean => !s.on;
const onMedian = (s: Slot): boolean => abs(s.kerb) < 2;
