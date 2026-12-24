/** The people of Handover: where they walk, whose hands they put up, and whether they get out of the way. */
import { PerspectiveCamera, type InstancedBufferGeometry, type Mesh, type WebGLRenderer } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HandTarget, LifeFocus } from '../../src/contracts/life';
import type { StreetLine } from '../../src/contracts/city';
import { newRayHit, type Vec3, type WorldQuery } from '../../src/contracts/world';
import { Crowd } from '../../src/life/crowd/Crowd';
import { DO, type Citizen } from '../../src/life/crowd/citizen';
import { PATH, Streets, plantedStrips } from '../../src/life/crowd/network';
import { newLifeFocus } from '../../src/life/index';
import { GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { StaticWorldQuery, sphereGround } from '../../src/world/physics/staticWorld';
import { buildCityRoads, crownColliders, trunkColliders } from '../../src/world/roads/index';
import type { MedianStrip } from '../../src/world/roads/extras';
import { apart, bareGround, cityPlan, height, lifeContext } from './helpers';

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
/** What the roads generator plants down the middle of the Ring, and a world whose rays meet the trees of the city. */
let medians: MedianStrip[];
let ground: WorldQuery;
function town(tier: 'low' | 'high' = 'high') {
  const life = lifeContext(tier, ground);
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
  const roads = buildCityRoads(cityPlan());
  medians = roads.medians;
  const trees = new StaticWorldQuery({ colliders: [trunkColliders(roads.furniture.trees), crownColliders(roads.furniture.trees)], anchors: [], ground: sphereGround(GROUND_RADIUS), groundSphereRadius: 0 });
  ground = { ...bareGround(), raycast: trees.raycast.bind(trees) };
}, 60000);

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
    // The sound hears how many there are, and that there is nobody out at sea.
    expect(crowd.busy(d.focus.position, 45)).toBeGreaterThan(0.2);
    expect(crowd.busy({ x: 0, y: -GROUND_RADIUS, z: 0 }, 45)).toBe(0);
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
        // Whoever counts as having a hand up has it up, all the way, for as long as the car can see it.
        for (const c of crowd.people) {
          if (c.on && c.raised && apart(c.palm, d.focus.position) < 40) expect(height(c.palm) - c.y).toBeGreaterThan(0.7 * c.palmHeight);
        }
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

  it('comes up to a car that has stopped, not in among the bins, and can be seen there by night', () => {
    const { crowd } = town();
    const d = new Drive(street('radial-0'), 14, 1, 3);
    open(crowd, d);
    run(crowd, d, 6);
    // At the kerb, where one stops.
    const stop = new Drive(d.street, 0, 1, 5);
    stop.s = d.s;
    let offers = 0, behind = 0;
    const here = new Set<Citizen>();
    const wait = (seconds: number, night: number) => {
      stop.focus.night = night;
      run(crowd, stop, seconds, () => {
        for (const c of crowd.people) {
          if (!c.on || c.do !== DO.offer) here.delete(c);
          else if (c.raised && c.slot < 0 && !here.has(c)) {
            // (Those with a slot were waiting for it out in the road when it was still coming.)
            here.add(c);
            offers++;
            // (What people put out stands within three quarters of a metre of the kerb.)
            if (crowd.net.streets.clearance(c.goalX, c.goalZ) > 0.75) behind++;
          }
        }
      });
    };
    wait(12, 0);
    expect(crowd.people.every((c) => c.lamp === 0)).toBe(true);
    wait(12, 1);
    expect(offers).toBeGreaterThan(10);
    expect(behind / offers).toBeGreaterThan(0.65);
    const up = crowd.people.filter((c) => c.on && c.do === DO.offer && c.t > 1);
    expect(up.length).toBeGreaterThan(1);
    for (const c of up) expect(c.lamp).toBeGreaterThan(0.9);
    for (const c of crowd.people) if (c.on && c.seen && c.do === DO.walk && c.t > 5) expect(c.lamp).toBeLessThan(0.05);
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

  it('pops up the same size on a slow phone as on a fast one', () => {
    // (A tenth of a second is the longest frame there is. The spring they come up on used to fly apart at that:
    // giants in every second frame, whose shadow turned the whole street black.)
    for (const fps of [120, 60, 30, 20, 15, 12, 10]) {
      const { crowd } = town();
      const d = new Drive(ring, 0);
      open(crowd, d);
      crowd.gather({ center: { ...d.focus.position }, count: 30, radius: 14, inner: 6, focus: d.focus.position, mood: 'cheer' });
      let most = 0, popped = 0;
      for (let i = 0; i < 4 * fps; i++) {
        crowd.update(1 / fps, d.focus);
        for (const c of crowd.people) {
          if (!c.on) continue;
          most = Math.max(most, c.pop);
          if (c.pop !== 1) popped++;
        }
      }
      expect(popped, `${fps} frames a second: somebody pops up`).toBeGreaterThan(20);
      expect(most, `${fps} frames a second`).toBeLessThan(1.25);
      for (const c of crowd.people) if (c.on && c.group) expect(c.pop).toBeCloseTo(1, 1);
    }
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

  it('is drawn in six draws, and the more people there are the simpler most of them', () => {
    const { crowd } = town();
    const d = new Drive(ring, 14, 1, 5);
    open(crowd, d);
    let draws = 0;
    crowd.root.traverse((o) => void (draws += (o as { isMesh?: boolean }).isMesh ? 1 : 0));
    expect(draws).toBeLessThanOrEqual(6);
    const drawn = (seconds: number): number => {
      const all: number[] = [];
      run(crowd, d, seconds, () => all.push(crowd.stats().triangles));
      return all.sort((a, b) => a - b)[Math.floor(all.length / 2)];
    };
    run(crowd, d, 3);
    const street = drawn(16);
    // (There are no walls here, so everybody on both sides of the road is in the picture at once.)
    expect(street).toBeLessThan(160_000);
    // Everybody the town has, all round the car at once: before there were figures and a limit to the shadows this was half a million.
    for (let k = 0; k < 6; k++) crowd.gather({ center: { ...d.focus.position }, count: 46, radius: 8 + 2 * k, inner: 5 + 2 * k, focus: d.focus.position, mood: 'watch' });
    d.focus.velocity = { x: 0, y: 0, z: 0 };
    const square: number[] = [];
    for (let i = 0; i < 300; i++) {
      crowd.update(DT, d.focus);
      if (i > 120) square.push(crowd.stats().triangles);
    }
    process.stdout.write(`crowd: ${(street / 1000).toFixed(0)}k triangles in a street, ${(Math.max(...square) / 1000).toFixed(0)}k in a full square\n`);
    expect(Math.max(...square)).toBeLessThan(290_000);
  });

  it('shows people in full through a long lens, however far away they are', () => {
    const { crowd } = town();
    const d = new Drive(ring, 0, 0.3, 5);
    open(crowd, d);
    const { camera, cameraForward: w } = d.focus;
    const there = { x: camera.x + w.x * 32, y: camera.y + w.y * 32, z: camera.z + w.z * 32 };
    crowd.gather({ center: there, count: 8, radius: 3, focus: camera, mood: 'watch' });
    const mesh = (name: string) => crowd.root.getObjectByName(name) as Mesh<InstancedBufferGeometry>;
    /** How many are drawn in full after a while of pictures taken with a lens of so many degrees. */
    const inFull = (fov: number): number => {
      const lens = new PerspectiveCamera(fov, 2);
      const renderer = { getRenderTarget: () => ({ height: 720 }) } as unknown as WebGLRenderer;
      for (let i = 0; i < 240; i++) {
        crowd.update(DT, d.focus);
        mesh('crowd-far').onBeforeRender(renderer, null!, lens, null!, null!, null!);
      }
      return mesh('crowd-near').geometry.instanceCount;
    };
    const driving = inFull(62);
    expect(inFull(22)).toBeGreaterThanOrEqual(driving + 5);
    // And there is still an end to it: ten at most at this quality.
    expect(inFull(8)).toBeLessThanOrEqual(10);
    expect(inFull(62)).toBeLessThanOrEqual(driving + 2);
  });

  it('makes no rubbish once it is running', () => {
    // On bare ground: what a ray through the city's trees costs is not the crowd's to answer for.
    const crowd = new Crowd(lifeContext('high').ctx);
    const d = new Drive(ring, 13, 0.8);
    open(crowd, d);
    const out = targets();
    const still = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        crowd.update(DT, d.focus);
        crowd.hands(d.focus.position, 7, out);
        crowd.dodge(d.focus.position, d.focus.velocity, 3.4);
      }
    };
    run(crowd, d, 12);
    // Until the compiler has settled down, which when this test is run by itself takes a while.
    still(1800);
    // What the heap grows by between two looks at it. The middle one of many: some of them have the
    // collector in them, and some a function that is being compiled again.
    const grown: number[] = [];
    for (let k = 0; k < 40; k++) {
      const before = process.memoryUsage().heapUsed;
      still(15);
      const bytes = (process.memoryUsage().heapUsed - before) / 15;
      if (bytes > 0) grown.push(bytes);
    }
    grown.sort((a, b) => a - b);
    const middle = grown[grown.length >> 1];
    process.stdout.write(`crowd: ${middle.toFixed(0)} bytes a frame\n`);
    // (Not nothing: numbers are boxed on their way into functions that are not compiled in. With the
    // built-in `hypot` that came to four times as much.)
    expect(middle).toBeLessThan(60_000);
  });
});

describe('The strip down the middle of the Ring', () => {
  const planted = (x: number, z: number): boolean =>
    medians.some(({ a, b, dir }) => {
      const along = (x - a[0]) * dir[0] + (z - a[1]) * dir[1];
      const across = (z - a[1]) * dir[0] - (x - a[0]) * dir[1];
      return along > 0 && along < Math.hypot(b[0] - a[0], b[1] - a[1]) && Math.abs(across) < 1.75;
    });

  it('is found by its trees, and nobody stands in the road where it has ended', () => {
    const lines = cityPlan().layout.streets;
    const streets = new Streets(lines);
    const i = lines.indexOf(ring);
    const strips = plantedStrips(streets, i, ground, newRayHit());
    const real = medians.reduce((sum, { a, b }) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
    expect(strips.reduce((sum, s) => sum + s.to - s.from, 0)).toBeGreaterThan(0.85 * real);
    const at = { street: 0, u: 0, dx: 0, dz: 0, offset: 0, along: 1, x: 0, z: 0 };
    for (const s of strips) {
      for (let u = s.from; u <= s.to; u += 0.5) {
        streets.point(i, u, 1.36, at);
        expect(planted(at.x, at.z), `${u.toFixed(1)} m along`).toBe(true);
      }
    }

    const { crowd } = town();
    const d = new Drive(ring, 14, 1, 5);
    open(crowd, d);
    let there = 0;
    run(crowd, d, 45, () => {
      for (const c of crowd.people) {
        if (!c.on || c.do !== DO.offer || c.slot < 0) continue;
        streets.find(c.goalX, c.goalZ, d.focus.heading.x, d.focus.heading.z, 12, at);
        if (at.street !== i || Math.abs(at.offset) > 2) continue;
        there++;
        expect(planted(c.goalX, c.goalZ)).toBe(true);
      }
    });
    expect(there).toBeGreaterThan(200);
  }, 60000);
});
