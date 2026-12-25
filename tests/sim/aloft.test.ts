/**
 * Marks that hang in the air (DESIGN §3.12, src/sim/haul.ts): a step of the stair to the Moon, somebody who floats, a
 * balloon. There is no house to go up to get there, and nothing next to it to hold on to: HAND takes the car all the
 * same, on to it, past them, or underneath it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import type { BodyKind, DynamicBody } from '../../src/contracts/life';
import type { Vec3 } from '../../src/contracts/world';
import { Simulation } from '../../src/sim/simulation';
import { Bodies, LivingWorld } from '../../src/world/bodies';
import { DT, at, axes, chartBox, openWorld, setVelocity } from './helpers';

const V = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);
const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The car in the street at the city's middle, the thumb to the north, where what is marked hangs, `z` metres off. */
function scene(colliders: THREE.BufferGeometry[] = [], gravity = 1) {
  const bodies = new Bodies();
  const world = new LivingWorld(openWorld(colliders), bodies);
  const north = axes(0, 0).south.clone().negate();
  const sim = new Simulation(world, { spawn: { position: at(0, 0.65, 0), heading: north } });
  sim.setControls('stick');
  sim.setStick(north, 1);
  sim.player.gravityScale = gravity;
  const told: GameEvent[] = [];
  const hung: DynamicBody[] = [];
  const local = { x: 0, y: 0, z: 0 };
  let every = (_t: number): void => undefined;
  let time = 0;
  return {
    sim, north,
    /** Something `high` up that hangs there or goes `velocity`. */
    hang(kind: BodyKind, x: number, high: number, z: number, half: Vec3, velocity = new THREE.Vector3()): DynamicBody {
      const b = bodies.add(kind);
      const { east, up } = axes(x, z);
      const f = east.clone().cross(up).negate();
      Object.assign(b.position, at(x, high, z));
      Object.assign(b.forward, { x: f.x, y: f.y, z: f.z });
      Object.assign(b.up, { x: up.x, y: up.y, z: up.z });
      const r = f.clone().cross(up);
      Object.assign(b.right, { x: r.x, y: r.y, z: r.z });
      Object.assign(b.half, half);
      Object.assign(b.velocity, { x: velocity.x, y: velocity.y, z: velocity.z });
      b.active = true;
      hung.push(b);
      return b;
    },
    each(f: (t: number) => void) {
      every = f;
    },
    press: () => sim.pushAction({ kind: 'press', time: sim.inputClockNow() }),
    release: () => sim.pushAction({ kind: 'release', time: sim.inputClockNow() }),
    /** Run it until `done`, or for so long. Returns how near the car came to `to`. */
    run(seconds: number, done?: () => boolean, to?: Vec3): number {
      let near = Infinity;
      for (const end = time + seconds; time < end; time += DT) {
        for (const b of hung) addScaledTo(b.position, b.velocity, DT);
        every(time);
        world.beginStep(sim.player.p, 0);
        sim.step();
        told.push(...sim.events);
        sim.clearEvents();
        if (to) near = Math.min(near, dist(sim.player.p, to));
        if (done?.()) break;
      }
      return near;
    },
    /** Its wheels are on it. */
    on: (b: DynamicBody) => () => {
      world.toObject(b.id, sim.player.p, local);
      return sim.player.supported && Math.abs(local.x) < b.half.x + 0.5 && Math.abs(local.z) < b.half.z + 0.5 && Math.abs(local.y - b.half.y - 0.6) < 0.5;
    },
    count: (type: GameEvent['type']) => told.filter((e) => e.type === type).length,
  };
}
const addScaledTo = (p: Vec3, v: Vec3, k: number): void => void ((p.x += v.x * k), (p.y += v.y * k), (p.z += v.z * k));

const PLATE = { x: 2.4, y: 0.25, z: 2.4 };
const above = (b: DynamicBody, high: number): Vec3 => V(b.position).addScaledVector(V(b.up), high);

describe('something to stand on that hangs in the air', () => {
  it('a tap or a hold takes the car on to it, wherever it hangs within the arm’s reach', () => {
    for (const gravity of [1, 0.33]) {
      for (const [x, high, z] of [[0, 14, -25], [0, 18, -40], [6, 30, -12], [0, 11, -4]]) {
        for (const held of [false, true]) {
          const name = `${high} m up, ${-z} m off, ${held ? 'held' : 'tapped'}, gravity ${gravity}`;
          const s = scene([], gravity);
          const plate = s.hang('platform', x, high, z, PLATE);
          s.sim.setGoals([above(plate, 2)], 1);
          s.run(0.1);
          expect(s.sim.snapshot.haul.offered, name).toBe(true);
          s.press();
          s.run(0.1);
          if (!held) s.release();
          s.run(4.5, s.on(plate));
          expect(s.on(plate)(), name).toBe(true);
          expect(s.count('haul'), name).toBe(1);
          // And there it stays, however long the button is held and the thumb pushes.
          s.run(0.6);
          expect(s.on(plate)(), name).toBe(true);
        }
      }
    }
  });

  it('also while it drifts, and as fast as it goes', () => {
    for (const [e, up] of [[3, 0], [-2, 1.5], [0, -1.5]]) {
      const s = scene();
      const { east, up: u } = axes(0, -30);
      const plate = s.hang('platform', 0, 16, -30, PLATE, east.clone().multiplyScalar(e).addScaledVector(u, up));
      s.each(() => s.sim.setGoals([above(plate, 2)], 1));
      s.run(0.1);
      s.press();
      s.run(0.1);
      s.release();
      s.run(4.5, s.on(plate));
      expect(s.on(plate)(), `drifting ${e} m/s east, ${up} m/s up`).toBe(true);
    }
  });

  it('from the last step to the next one, up or down', () => {
    const s = scene([], 0.33);
    const first = s.hang('platform', 0, 14, -25, PLATE);
    const second = s.hang('platform', 4, 26, -50, PLATE);
    const third = s.hang('platform', -3, 12, -80, PLATE);
    for (const step of [first, second, third]) {
      s.sim.setGoals([above(step, 2)], 1);
      s.run(0.2);
      s.press();
      s.run(0.1);
      s.release();
      s.run(4, s.on(step));
      expect(s.on(step)()).toBe(true);
    }
    expect(s.count('haul')).toBe(3);
  });

  it('not through what stands in the way and does not give way', () => {
    const s = scene([chartBox(-20, 20, 0, 60, -20, -10)]);
    const plate = s.hang('platform', 0, 16, -30, PLATE);
    s.sim.setGoals([above(plate, 2)], 1);
    s.run(0.1);
    s.press();
    s.run(0.1);
    s.release();
    // (What there is instead is the way up that house.)
    s.run(1.5);
    expect(s.on(plate)()).toBe(false);
    expect(V(s.sim.player.p).sub(at(0, 0, -10)).dot(s.north)).toBeLessThan(1);
  });
});

describe('somebody who floats, with nothing under them', () => {
  it('the car is taken past them, near enough to reach out, and flies on', () => {
    for (const held of [false, true]) {
      const s = scene([], 0.45);
      const head = at(0, 22, -40);
      s.sim.setGoals([head], 1);
      s.run(0.1);
      expect(s.sim.snapshot.haul.offered).toBe(true);
      s.press();
      s.run(0.1);
      if (!held) s.release();
      const near = s.run(3, () => dist(s.sim.player.p, head) < 1.6, head);
      expect(near).toBeLessThan(2.5);
      s.run(0.1);
      // There is nothing there to hang from.
      expect(s.sim.player.left.active || s.sim.player.right.active).toBe(false);
      expect(s.count('haul')).toBe(1);
    }
  });
});

describe('something to hold on to and not to stand on', () => {
  it('with HAND held the car hangs from it and goes where it goes; a tap flies on', () => {
    for (const held of [true, false]) {
      const s = scene();
      const { east } = axes(0, -25);
      const balloon = s.hang('balloon', 0, 30, -25, { x: 2, y: 2, z: 2 }, east.clone().multiplyScalar(2));
      s.each(() => s.sim.setGoals([above(balloon, 0)], 1));
      s.run(0.1);
      s.press();
      s.run(0.1);
      if (!held) s.release();
      s.run(2.2);
      const line = s.sim.player.left.active ? s.sim.player.left : s.sim.player.right;
      expect(line.active, held ? 'held' : 'tapped').toBe(held);
      expect(s.count('haul')).toBe(1);
      if (!held) continue;
      expect(line.bodyId).toBe(balloon.id);
      expect(s.sim.player.touches.slice(0, s.sim.player.touchCount).some((t) => t.how === 'grab' && t.id === balloon.id)).toBe(true);
      const was = V(s.sim.player.p);
      s.run(4);
      expect(line.active).toBe(true);
      expect(V(s.sim.player.p).sub(was).dot(east)).toBeGreaterThan(4);
      s.release();
      s.run(0.1);
      expect(line.active).toBe(false);
    }
  });

  it('lets go by itself of what has been brought down, when the thumb is off to somewhere else', () => {
    const s = scene();
    const cow = s.hang('cow', 0, 12, -14, { x: 0.75, y: 0.85, z: 1.35 });
    s.sim.setGoals([above(cow, 1)], 1);
    s.run(0.1);
    s.press();
    s.run(2);
    expect(s.sim.player.left.active || s.sim.player.right.active).toBe(true);
    // Down it comes, the car first.
    Object.assign(cow.velocity, V(cow.up).multiplyScalar(-3));
    s.run(3.4);
    Object.assign(cow.velocity, { x: 0, y: 0, z: 0 });
    s.sim.setGoals([], 0);
    s.sim.setStick(axes(0, 0).east, 1);
    s.run(2.5);
    expect(s.sim.player.left.active && s.sim.player.left.bodyId === cow.id).toBe(false);
    expect(s.sim.player.right.active && s.sim.player.right.bodyId === cow.id).toBe(false);
    expect(dist(s.sim.player.p, cow.position)).toBeGreaterThan(8);
  });
});

describe('what flies by and is not what is marked', () => {
  /** Flying north past a balloon that hangs ahead and a little to the side, HAND held, the thumb pushed north so far. */
  const past = (push: number) => {
    const s = scene();
    s.hang('balloon', 6, 56, -20, { x: 2, y: 2, z: 2 });
    Object.assign(s.sim.player.p, at(0, 40, 0));
    s.sim.player.standing = s.sim.player.supported = false;
    setVelocity(s.sim.player, s.north.clone().multiplyScalar(16));
    s.sim.setStick(s.north, push);
    s.press();
    s.run(1);
    const line = s.sim.player.left.active ? s.sim.player.left : s.sim.player.right;
    return { s, line };
  };

  it('is a hold like any other: the arm lets go at the end of the arc, and the car flies on', () => {
    const { s, line } = past(1);
    expect(line.active).toBe(true);
    expect(line.bodyId).toBeGreaterThanOrEqual(0);
    s.run(8, () => !line.active);
    expect(line.active).toBe(false);
    s.run(1.5);
    expect(V(s.sim.player.p).sub(at(0, 0, -20)).dot(s.north)).toBeGreaterThan(20);
  });

  it('is hung from for as long as HAND is held when the thumb wants to go nowhere', () => {
    const { s, line } = past(0);
    expect(line.active).toBe(true);
    s.run(8);
    expect(line.active).toBe(true);
  });
});

describe('a mark and a held HAND', () => {
  it('goes to it out of a turn as well: a corner is taken past a house, not past what is marked', () => {
    const s = scene([], 0.45);
    // Flying east and fast, the thumb already over to the north, where somebody floats.
    Object.assign(s.sim.player.p, at(-10, 14, 0));
    s.sim.player.standing = s.sim.player.supported = false;
    setVelocity(s.sim.player, axes(0, 0).east.clone().multiplyScalar(18));
    const head = at(4, 20, -34);
    s.sim.setGoals([head], 1);
    s.press();
    expect(s.run(4, () => dist(s.sim.player.p, head) < 1.6, head)).toBeLessThan(2.5);
    // The one line there was is the one it was taken there on.
    expect(s.count('lineFired')).toBe(s.count('haul'));
  });

  it('comes down to one that is well below: no arm keeps the car up there', () => {
    // High up between two rows of towers, and the mark on a low roof between them: out of the arm’s reach at first.
    const towers = [-60, -20, 20].flatMap((x, i) => [chartBox(x, x + 40, 0, 120, -40, -16, 10 + i), chartBox(x, x + 40, 0, 120, 16, 40, 20 + i)]);
    const fly = (marked: boolean) => {
      const s = scene([...towers, chartBox(0, 16, 0, 10, -8, 8, 30)]);
      const { east } = axes(0, 0);
      Object.assign(s.sim.player.p, at(-22, 78, 0));
      s.sim.player.standing = s.sim.player.supported = false;
      setVelocity(s.sim.player, east.clone().multiplyScalar(6));
      s.sim.setStick(east, 1);
      const goal = at(8, 11, 0);
      if (marked) s.sim.setGoals([goal], 1);
      s.press();
      const near = s.run(7, () => s.sim.player.supported && dist(s.sim.player.p, goal) < 8, goal);
      return { near, lines: s.count('lineFired') };
    };
    expect(fly(false).lines).toBeGreaterThan(0);
    const { near, lines } = fly(true);
    expect(near).toBeLessThan(8);
    // (The press itself is one: whoever presses wants to see something.)
    expect(lines).toBeLessThanOrEqual(1);
  });
});
