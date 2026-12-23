/** The people of Handover: where they walk, whose hands they put up, and whether they get out of the way. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { HandTarget, LifeFocus } from '../../src/contracts/life';
import type { StreetLine } from '../../src/contracts/city';
import type { Vec3 } from '../../src/contracts/world';
import { Crowd } from '../../src/life/crowd/Crowd';
import { DO, type Citizen } from '../../src/life/crowd/citizen';
import { PATH } from '../../src/life/crowd/network';
import { newLifeFocus } from '../../src/life/index';
import { chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { apart, cityPlan, height, lifeContext } from './helpers';

const DT = 1 / 60;
const frame = newFrame();

/** A car that is driven along a street, a little right of its middle. */
class Drive {
  readonly focus: LifeFocus = newLifeFocus();
  /** Metres along (chart). */
  s = 0;
  x = 0;
  z = 0;
  private readonly ends: number[] = [0];

  constructor(readonly street: StreetLine, readonly speed: number, fame = 0.6, private readonly right = 2) {
    const p = street.points;
    for (let i = 1; i < p.length; i++) this.ends.push(this.ends[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    this.focus.fame = fame;
    this.go(0);
  }
  get length(): number {
    return this.ends[this.ends.length - 1];
  }
  go(dt: number): void {
    const { focus: f, ends } = this;
    const p = this.street.points;
    this.s = (this.s + this.speed * dt) % this.length;
    let i = 1;
    while (i < p.length - 1 && ends[i] < this.s) i++;
    const t = (this.s - ends[i - 1]) / (ends[i] - ends[i - 1] || 1);
    const dx = p[i][0] - p[i - 1][0], dz = p[i][1] - p[i - 1][1], l = Math.hypot(dx, dz) || 1;
    // (x east, z south, seen from above: right of the way ahead is (−z, x).)
    this.x = p[i - 1][0] + dx * t - (dz / l) * this.right;
    this.z = p[i - 1][1] + dz * t + (dx / l) * this.right;
    const fr = frameAt(this.x, this.z, frame);
    const way = (k: number): Vec3 => ({
      x: ((fr.east.x * dx + fr.south.x * dz) / l) * k, y: ((fr.east.y * dx + fr.south.y * dz) / l) * k, z: ((fr.east.z * dx + fr.south.z * dz) / l) * k,
    });
    chartToLocal(this.x, 1, this.z, f.position);
    f.velocity = way(this.speed);
    f.heading = way(1);
    f.cameraForward = way(1);
    f.up = { ...fr.up };
    f.speed = this.speed;
    f.supported = true;
    f.altitude = 1;
    const back = way(-7);
    f.camera = { x: f.position.x + back.x + fr.up.x * 2, y: f.position.y + back.y + fr.up.y * 2, z: f.position.z + back.z + fr.up.z * 2 };
  }
}

const street = (id: string): StreetLine => cityPlan().layout.streets.find((s) => s.id === id)!;
function town(tier: 'low' | 'high' = 'high') {
  const life = lifeContext(tier);
  return { ...life, crowd: new Crowd(life.ctx) };
}
/** Set up in as many calls as it takes; whoever compares two of them starts counting there. */
function open(crowd: Crowd, d: Drive): void {
  for (let i = 0; i < 4000 && !crowd.ready; i++) crowd.update(DT, d.focus);
  expect(crowd.ready).toBe(true);
}
function run(crowd: Crowd, d: Drive, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += DT) {
    d.go(DT);
    crowd.update(DT, d.focus);
    each?.();
  }
}
const targets = (): HandTarget[] => Array.from({ length: 24 }, () => ({ id: 0, position: { x: 0, y: 0, z: 0 }, who: null }));

let ring: StreetLine;
beforeAll(() => {
  ring = street('ring') ?? cityPlan().layout.streets.reduce((a, b) => (b.points.length > a.points.length ? b : a));
});

describe('The crowd', () => {
  it('walks on the pavement, crosses at crossings, and is all round the car', () => {
    const { crowd } = town();
    const d = new Drive(ring, 9);
    open(crowd, d);
    let walkers = 0, astray = 0, least = Infinity;
    run(crowd, d, 14, () => {
      let on = 0;
      for (const c of crowd.people) {
        if (!c.on) continue;
        on++;
        if (c.do !== DO.walk || c.air > 0 || c.path < 0) continue;
        walkers++;
        if (crowd.net.paths[c.path].kind === PATH.footway && crowd.net.streets.clearance(c.x, c.z) < -0.35) astray++;
      }
      least = Math.min(least, on);
    });
    expect(least).toBeGreaterThan(110);
    expect(walkers).toBeGreaterThan(14 * 60 * 20);
    // (Somebody who has just jumped aside is on their way back to it.)
    expect(astray / walkers).toBeLessThan(0.02);
  });

  it('puts hands up beside the car’s path, where its glove passes, and has more of them for a famous one', () => {
    const met = (fame: number) => {
      const { crowd } = town();
      const d = new Drive(ring, 14, fame);
      open(crowd, d);
      const out = targets();
      const seen = new Map<number, Vec3>();
      const sides: number[] = [];
      run(crowd, d, 32, () => {
        const n = crowd.hands(d.focus.position, 7, out);
        for (let i = 0; i < n; i++) {
          const { id, position: p, who } = out[i];
          expect(who).toBeNull();
          const f = d.focus;
          const rel = { x: p.x - f.position.x, y: p.y - f.position.y, z: p.z - f.position.z };
          const along = rel.x * f.heading.x + rel.y * f.heading.y + rel.z * f.heading.z;
          if (Math.abs(along) > 0.2 || seen.has(id)) continue;
          // Abeam of it now: this is where the glove meets it.
          seen.set(id, { ...p });
          sides.push(Math.sqrt(Math.max(0, apart(p, f.position) ** 2 - along * along - (height(p) - height(f.position)) ** 2)));
          expect(height(p)).toBeGreaterThan(1.15);
          expect(height(p)).toBeLessThan(2.35);
        }
      });
      // (The game asks for hands within 7 m.)
      for (const s of sides) expect(s).toBeLessThan(6.9);
      return seen.size;
    };
    const few = met(0.15), many = met(1);
    expect(few).toBeGreaterThan(0);
    expect(many).toBeGreaterThan(few);
    expect(many).toBeGreaterThan(7);
  });

  it('is met once: the hand goes down, its owner goes round, and the neighbours hear of it', () => {
    const { crowd, events } = town();
    const d = new Drive(ring, 14, 1);
    open(crowd, d);
    const out = targets();
    let met: Citizen | null = null;
    let turned = 0, last = 0;
    run(crowd, d, 30, () => {
      if (!met) {
        const n = crowd.hands(d.focus.position, 3.2, out);
        if (!n) return;
        crowd.highFive(out[0].id, d.focus.heading, 14);
        const again = crowd.hands(d.focus.position, 7, targets());
        expect(again).toBeLessThan(n + 24);
        met = crowd.people.find((c) => c.do === DO.five) ?? null;
        expect(met).not.toBeNull();
        last = met!.spin;
        return;
      }
      turned += Math.abs(met.spin - last);
      last = met.spin;
      const n = crowd.hands(d.focus.position, 40, out);
      if (met.do === DO.five) for (let i = 0; i < n; i++) expect(crowd.people[out[i].id - 1]).not.toBe(met);
    });
    expect(met).not.toBeNull();
    // Once round at the very least.
    expect(turned).toBeGreaterThan(Math.PI * 1.9);
    expect(events.filter((e) => e.type === 'cue').length).toBeGreaterThan(0);
  });

  it('gets out of the way of a car on the pavement', () => {
    const { crowd } = town();
    // On the sidewalk, all along it.
    const d = new Drive(ring, 12, 0.3, ring.width / 2 + 1.6);
    open(crowd, d);
    let near = 0, hit = 0, jumped = 0;
    run(crowd, d, 25, () => {
      jumped += crowd.dodge(d.focus.position, d.focus.velocity, 3.4);
      for (const c of crowd.people) {
        if (!c.on || c.air > 0.05) continue;
        const r = Math.hypot(c.x - d.x, c.z - d.z);
        if (r < 3) near++;
        if (r < 0.55) hit++;
      }
    });
    expect(jumped).toBeGreaterThan(3);
    expect(near).toBeGreaterThan(20);
    expect(hit / near).toBeLessThan(0.05);
  });

  it('gathers on the ground, in a ring, turned to what there is to see', () => {
    const { crowd } = town();
    const d = new Drive(ring, 0);
    open(crowd, d);
    run(crowd, d, 0.5);
    const at = chartToLocal(d.x, 0, d.z, { x: 0, y: 0, z: 0 });
    const g = crowd.gather({ center: at, count: 18, radius: 9, inner: 5, focus: at, mood: 'cheer' });
    run(crowd, d, 2.5);
    expect(g.count).toBeGreaterThan(14);
    const there = crowd.people.filter((c) => c.on && c.group);
    expect(there.length).toBe(g.count);
    for (const c of there) {
      const r = Math.hypot(c.x - d.x, c.z - d.z);
      expect(r).toBeGreaterThan(3.6);
      expect(r).toBeLessThan(11);
      expect(c.y - (c.big === 'crate' ? 0.44 : 0) - c.air).toBeLessThan(0.2);
      // sin, cos of a heading: the way they face.
      const facing = (Math.sin(c.heading) * (d.x - c.x) + Math.cos(c.heading) * (d.z - c.z)) / r;
      expect(facing).toBeGreaterThan(0.5);
    }
    g.disperse();
    run(crowd, d, 1);
    expect(crowd.people.filter((c) => c.group).length).toBe(0);
  });

  it('does the same again for the same drive', () => {
    const film = () => {
      const { crowd } = town('low');
      const d = new Drive(ring, 13, 0.8);
      open(crowd, d);
      run(crowd, d, 8);
      return crowd.people.map((c) => [c.on, c.do, c.gesture, +c.x.toFixed(3), +c.z.toFixed(3)]);
    };
    expect(film()).toEqual(film());
  });

  it('makes no rubbish once it is running', () => {
    const { crowd } = town();
    const d = new Drive(ring, 13, 0.8);
    open(crowd, d);
    const out = targets();
    const still = () => {
      crowd.update(DT, d.focus);
      crowd.hands(d.focus.position, 7, out);
      crowd.dodge(d.focus.position, d.focus.velocity, 3.4);
    };
    run(crowd, d, 12);
    // What the heap grows by between two looks at it, whenever nothing was collected in between.
    let bytes = 0, frames = 0;
    for (let k = 0; k < 40; k++) {
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 15; i++) still();
      const grown = process.memoryUsage().heapUsed - before;
      if (grown < 0) continue;
      bytes += grown;
      frames += 15;
    }
    process.stdout.write(`crowd: ${(bytes / frames).toFixed(0)} bytes a frame\n`);
    // (Not nothing: numbers are boxed on their way into functions that are not compiled in. With the
    // built-in `hypot` that came to four times as much.)
    expect(bytes / frames).toBeLessThan(60_000);
  });
});
