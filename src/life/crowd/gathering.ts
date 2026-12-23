/**
 * People for a scene (contracts/life.ts, `gather`): a ring round a stage, a queue along a wall, a
 * bunch on a roof. The gathering finds places to stand, sends citizens to them, and keeps them in its
 * mood until it is told to disperse. Its `mood` and `focus` may be changed at any time.
 */
import type { CrowdGroup, CrowdMood } from '../../contracts/life';
import { newRayHit, newSphereContact, type Vec3 } from '../../contracts/world';
import { GROUND_RADIUS, chartToLocal, localToChart, frameAt, newFrame } from '../../world/chart';
import type { GestureName } from '../cast/puppet/acting';
import { DO, type Citizen } from './citizen';
import type { Crowd } from './Crowd';
import { hypot } from '../cast/puppet/hypot';

const { min, max, sqrt, sin, cos, PI, floor, ceil } = Math;

interface Place {
  x: number;
  y: number;
  z: number;
}

export interface GatherOptions {
  center: Vec3;
  count: number;
  radius: number;
  inner?: number;
  along?: Vec3;
  focus: Vec3;
  mood: CrowdMood;
}

/** Elbow room (m). */
const ROOM = 0.92;

export class Gathering implements CrowdGroup {
  mood: CrowdMood;
  readonly focus: Vec3;
  private readonly members: Citizen[] = [];
  private readonly places: Place[] = [];
  private was: CrowdMood;
  private over = false;
  private wanted: number;
  private readonly at = { x: 0, y: 0, z: 0 };
  private readonly queue: boolean;

  constructor(private readonly crowd: Crowd, private readonly o: GatherOptions) {
    this.mood = this.was = o.mood;
    this.focus = { x: o.focus.x, y: o.focus.y, z: o.focus.z };
    this.wanted = max(0, floor(o.count));
    this.queue = o.along !== undefined;
    if (crowd.ready) this.start();
  }

  get count(): number {
    return this.members.length;
  }

  private start(): void {
    const { crowd, wanted } = this;
    if (wanted === 0) return;
    this.wanted = 0;
    this.find(wanted);
    const n = min(wanted, this.places.length);
    if (n === 0) return;
    crowd.enlist(n, this.places[0].x, this.places[0].z, this.members);
    const f = localToChart(this.focus.x, this.focus.y, this.focus.z, this.at);
    const fx = f.x, fz = f.z;
    this.members.forEach((c, i) => {
      const p = this.places[i];
      c.group = this;
      crowd.put(c, p.x, p.z, Math.atan2(fx - p.x, fz - p.z), p.y, crowd.inSight(p.x, p.z));
      // One after the other, not all at once.
      if (c.pop < 1) c.pop = -0.12 * crowd.rng.next() - 0.01 * i;
      c.begin(DO.group, 'idle', crowd.rng.range(0, 0.7));
    });
    crowd.standAside(this.members);
  }

  /** Places to stand on: on the ground, the pavement or a roof, not in a wall, not in a lamp. */
  private find(n: number): void {
    const { crowd, o } = this;
    const { rng } = crowd;
    const query = crowd.query;
    const c = localToChart(o.center.x, o.center.y, o.center.z, { x: 0, y: 0, z: 0 });
    const f = frameAt(c.x, c.z, newFrame());
    const hit = newRayHit();
    const contact = [newSphereContact()];
    const from = { x: 0, y: 0, z: 0 };
    const down = { x: 0, y: 0, z: 0 };
    const probe = { x: 0, y: 0, z: 0 };
    const add = (x: number, z: number): boolean => {
      chartToLocal(x, c.y + 1.9, z, from);
      const l = hypot(from.x, from.y, from.z);
      down.x = -from.x / l;
      down.y = -from.y / l;
      down.z = -from.z / l;
      let y = crowd.ground(x, z);
      if (query.raycast(from, down, 7, hit) && hit.surface !== 'ground') {
        const top = hypot(hit.point.x, hit.point.y, hit.point.z) - GROUND_RADIUS;
        // On something: a roof, a flight of steps. Not on something far above where the others are.
        if (top > c.y + 1.4) return false;
        y = max(y, top);
      } else if (c.y > 3) return false; // off the edge of the roof
      chartToLocal(x, y + 0.95, z, probe);
      if (query.collideSphere(probe, 0.3, contact) > 0) return false;
      for (const p of this.places) if ((p.x - x) ** 2 + (p.z - z) ** 2 < 0.45) return false;
      this.places.push({ x, y, z });
      return true;
    };
    if (o.along) {
      const ax = o.along.x * f.east.x + o.along.y * f.east.y + o.along.z * f.east.z;
      const az = o.along.x * f.south.x + o.along.y * f.south.y + o.along.z * f.south.z;
      const step = max(ROOM, min(1.4, (o.radius * 2) / max(1, n - 1)));
      for (let i = 0; i < n * 2 && this.places.length < n; i++) {
        const t = (i - (n - 1) / 2) * step;
        add(c.x + ax * t + rng.range(-0.08, 0.08), c.z + az * t + rng.range(-0.08, 0.08));
      }
      // The head of the line is nearest what it is for.
      const g = localToChart(this.focus.x, this.focus.y, this.focus.z, this.at);
      this.places.sort((a, b) => (a.x - g.x) ** 2 + (a.z - g.z) ** 2 - (b.x - g.x) ** 2 - (b.z - g.z) ** 2);
      return;
    }
    if (o.inner !== undefined) {
      // Rows of a ring, the front one first; a front row that is not full is spread out.
      const rows = max(1, floor((o.radius - o.inner) / 0.95) + 1);
      let left = n;
      for (let row = 0; row < rows && left > 0; row++) {
        const r = o.inner + row * 0.95 + 0.1;
        const room = max(3, floor((2 * PI * r) / ROOM));
        const m = row === rows - 1 || left < room ? min(room, left) : room;
        const turn = rng.range(0, PI * 2);
        for (let i = 0; i < m; i++) {
          const a = turn + ((i + rng.range(-0.16, 0.16)) / m) * PI * 2;
          if (add(c.x + sin(a) * (r + rng.range(-0.12, 0.12)), c.z + cos(a) * (r + rng.range(-0.12, 0.12)))) left--;
        }
      }
      // Places lost to walls and lamps: anywhere in the ring that is free.
      for (let i = 0; i < n * 6 && this.places.length < n; i++) {
        const a = rng.range(0, PI * 2);
        const r = sqrt(rng.range(o.inner ** 2, o.radius ** 2));
        add(c.x + sin(a) * r, c.z + cos(a) * r);
      }
      return;
    }
    // A bunch: a sunflower's seeds, as tight as elbows allow and no tighter than the radius.
    const spread = min(o.radius, ROOM * 0.62 * sqrt(n) + 0.5);
    for (let i = 0; i < ceil(n * 1.6) && this.places.length < n; i++) {
      const r = spread * sqrt((i + 0.5) / n);
      const a = i * 2.39996 + 0.7;
      add(c.x + sin(a) * r + rng.range(-0.1, 0.1), c.z + cos(a) * r + rng.range(-0.1, 0.1));
    }
    for (let i = 0; i < n * 6 && this.places.length < n; i++) {
      const a = rng.range(0, PI * 2);
      const r = sqrt(rng.next()) * o.radius;
      add(c.x + sin(a) * r, c.z + cos(a) * r);
    }
  }

  update(_dt: number): void {
    const { crowd, members, places } = this;
    if (this.over) return;
    if (this.wanted > 0) this.start();
    const { rng, hero } = crowd;
    const f = localToChart(this.focus.x, this.focus.y, this.focus.z, this.at);
    const fx = f.x, fy = f.y, fz = f.z;
    const changed = this.mood !== this.was;
    this.was = this.mood;
    const calm = this.mood === 'watch' || this.mood === 'queue';
    for (let i = 0; i < members.length; i++) {
      const c = members[i];
      const p = places[i];
      if (c.do !== DO.group) continue;
      if (changed) {
        // A mood goes through a crowd like wind through grass.
        c.until = c.t + rng.range(0.05, 0.7);
        c.raised = false;
      }
      const front = this.queue && this.mood === 'queue' && i > 0 ? members[i - 1] : null;
      if (front) {
        c.lookTo(front.x, 1.3, front.z, 0.3);
        c.facing = c.toward(front.x, front.z);
      } else {
        c.lookTo(fx, fy + 0.4, fz, this.mood === 'dance' || this.mood === 'shy' ? 0.4 : 1);
        c.facing = c.toward(fx, fz);
      }
      if (this.mood === 'panic') {
        // In small circles, very fast.
        if (hypot(c.goalX - c.x, c.goalZ - c.z) < 0.3 && c.k > 0.4) {
          const a = rng.range(0, PI * 2);
          c.goalX = p.x + sin(a) * 1.7;
          c.goalZ = p.z + cos(a) * 1.7;
        }
        c.hurry = 3.4;
      } else {
        c.goalX = p.x;
        c.goalZ = p.z;
        c.hurry = 2.2;
      }
      c.goalY = p.y;
      if (this.mood === 'handsUp') {
        const d = hypot(hero.x - c.x, hero.z - c.z);
        const lean = d < 12 ? 1 - d / 12 : 0;
        c.cue.k += (lean - c.cue.k) * 0.1;
        if (c.gesture !== 'highFive' && c.t > c.until) {
          crowd.equip(c, 'highFive');
          c.begin(DO.group, 'highFive');
          c.cue.right = crowd.freeHand(c, c.k > 0.5);
        }
        c.raised = c.gesture === 'highFive' && c.t > 0.34;
        continue;
      }
      if (c.t < c.until) continue;
      const play: GestureName = crowd.pick(c, crowd.moods(this.mood));
      crowd.equip(c, play);
      c.begin(DO.group, play, calm ? rng.range(2.5, 7) : play === 'jump' ? 1.84 : play === 'faint' ? 4.8 : rng.range(2, 4.5));
      if (play === 'cheer' && rng.chance(0.12)) crowd.voice('crowdCheer', c, min(1, members.length / 24));
      else if (play === 'clap' && rng.chance(0.2)) crowd.voice('crowdClap', c, min(1, members.length / 24));
    }
  }

  disperse(): void {
    if (this.over) return;
    this.over = true;
    this.wanted = 0;
    for (const c of this.members) {
      c.group = null;
      c.raised = false;
      if (c.do !== DO.group) continue;
      // They do not all leave in the same second.
      c.soon = 0;
      c.lookTo(c.lookX, c.lookY, c.lookZ, 0);
      this.crowd.carryOn(c);
    }
    this.members.length = 0;
    this.crowd.dissolve(this);
  }

  /** The town was made anew under us (another quality tier): gather again. */
  lost(): void {
    this.wanted = max(this.wanted, this.members.length);
    this.members.length = 0;
    this.places.length = 0;
  }
}

