/** Things that move: ridden, hung from, bumped into, held on to (VISION §6). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DynamicBody } from '../../src/contracts/life';
import type { Vec3 } from '../../src/contracts/world';
import { Player } from '../../src/sim/player';
import { tuningFor } from '../../src/sim/tuning';
import { Bodies, LivingWorld } from '../../src/world/bodies';
import type { GameEvent } from '../../src/contracts/game';
import { DT, FixedTargets, at, axes, openWorld, setVelocity } from './helpers';

const V = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);
const v0 = (dir: THREE.Vector3, speed: number) => dir.clone().multiplyScalar(speed);

function scene() {
  const bodies = new Bodies();
  const world = new LivingWorld(openWorld(), bodies);
  const targets = new FixedTargets();
  const events: GameEvent[] = [];
  const player = new Player(world, tuningFor('standard'), targets, (e) => events.push(e));
  player.setStickMode(true);
  return { bodies, world, targets, events, player };
}

/** A body whose box stands on the city ground at chart (x, z), its forward `yaw` rad left of east. */
function place(b: DynamicBody, x: number, z: number, height: number, half: Vec3, yaw = 0): void {
  const { east, south, up } = axes(x, z);
  const f = east.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(south, -Math.sin(yaw));
  const r = f.clone().cross(up);
  Object.assign(b.position, at(x, height, z));
  Object.assign(b.forward, { x: f.x, y: f.y, z: f.z });
  Object.assign(b.up, { x: up.x, y: up.y, z: up.z });
  Object.assign(b.right, { x: r.x, y: r.y, z: r.z });
  Object.assign(b.half, half);
  b.active = true;
}

/** Drive the bus east at `speed`, turning at `rate`, a frame (two steps) at a time, as its owner would. */
function run(s: ReturnType<typeof scene>, bus: DynamicBody, speed: number, seconds: number, rate = 0, each?: (t: number) => void): void {
  const { player, world } = s;
  const frame = 2 * DT;
  for (let k = 0; k < Math.round(seconds / frame); k++) {
    const f = V(bus.forward);
    const up = V(bus.position).normalize();
    f.applyAxisAngle(up, rate * frame);
    const next = V(bus.position).addScaledVector(f, speed * frame);
    next.setLength(V(bus.position).length());
    const u = next.clone().normalize();
    f.addScaledVector(u, -f.dot(u)).normalize();
    const vel = next.clone().sub(V(bus.position)).divideScalar(frame);
    Object.assign(bus.velocity, { x: vel.x, y: vel.y, z: vel.z });
    Object.assign(bus.position, { x: next.x, y: next.y, z: next.z });
    Object.assign(bus.forward, { x: f.x, y: f.y, z: f.z });
    Object.assign(bus.up, { x: u.x, y: u.y, z: u.z });
    const r = f.clone().cross(u);
    Object.assign(bus.right, { x: r.x, y: r.y, z: r.z });
    for (let i = 0; i < 2; i++) {
      world.beginStep(player.p, (i - 1) * DT);
      player.step(DT);
    }
    each?.(k * frame);
  }
}

const BUS = { x: 1.3, y: 1.5, z: 5 };

describe('riding', () => {
  it('stands still on a bus that drives and turns, and turns with it', () => {
    const s = scene();
    const bus = s.bodies.add('vehicle');
    place(bus, 0, 0, 1.5, BUS);
    s.world.beginStep(bus.position, 0);
    s.player.spawn(at(2, 4, 0), axes(0, 0).east);
    s.player.standing = false;
    run(s, bus, 0, 0.3);
    expect(s.player.supported).toBe(true);
    const local = new THREE.Vector3();
    s.world.toObject(bus.id, s.player.p, local);
    const before = local.clone();
    run(s, bus, 9, 3, 0.5);
    s.world.toObject(bus.id, s.player.p, local);
    expect(local.distanceTo(before)).toBeLessThan(0.15);
    expect(V(s.player.p).distanceTo(at(2, 4, 0))).toBeGreaterThan(18);
    // The car faces along the bus still, and its own speed is the bus's.
    expect(V(s.player.heading).dot(V(bus.forward))).toBeGreaterThan(0.99);
    expect(V(s.player.v).length()).toBeCloseTo(9, 0);
  });

  it('hopping on the spot keeps the bus’s speed and the way the car faces', () => {
    const s = scene();
    const bus = s.bodies.add('vehicle');
    place(bus, 0, 0, 1.5, { x: 3, y: 1.5, z: 12 });
    const { south } = axes(0, 0);
    s.world.beginStep(bus.position, 0);
    s.player.spawn(at(0, 4, 0), south); // sideways to the bus
    run(s, bus, 9, 1);
    s.player.actionPress(s.player.time);
    s.player.actionRelease(s.player.time + 0.01);
    let highest = 0;
    let turned = 1;
    run(s, bus, 9, 0.6, 0, () => {
      highest = Math.max(highest, s.player.altitude);
      turned = Math.min(turned, V(s.player.heading).dot(V(bus.right)));
    });
    expect(highest).toBeGreaterThan(5);
    expect(turned).toBeGreaterThan(0.8);
    run(s, bus, 9, 0.6);
    expect(s.player.supported).toBe(true);
    expect(s.player.altitude).toBeGreaterThan(3.5); // down on the bus again
    expect(s.events.some((e) => e.type === 'landed')).toBe(true);
  });

  it('drives about on the roof and off the end of it', () => {
    const s = scene();
    const bus = s.bodies.add('vehicle');
    place(bus, 0, 0, 1.5, BUS);
    s.world.beginStep(bus.position, 0);
    s.player.spawn(at(-3, 4, 0), axes(0, 0).east);
    run(s, bus, 8, 0.5);
    s.player.setStick(V(bus.forward).negate(), 1);
    run(s, bus, 8, 1.5);
    expect(s.player.altitude).toBeLessThan(2);
  });

  it('tells the bus it was landed on', () => {
    const s = scene();
    const bus = s.bodies.add('vehicle');
    place(bus, 0, 0, 1.5, BUS);
    s.world.beginStep(bus.position, 0);
    s.player.spawn(at(0, 9, 0), axes(0, 0).east);
    s.player.clearTouches();
    run(s, bus, 0, 1);
    expect(s.player.touchCount).toBeGreaterThan(0);
    expect(s.player.touches[0]).toMatchObject({ id: bus.id, how: 'land' });
    expect(V(s.player.touches[0].impulse).dot(V(bus.up))).toBeLessThan(-8);
  });
});

describe('bumping', () => {
  it('a parked car gets the shove and throws the hero back, with no stumble', () => {
    const s = scene();
    const car = s.bodies.add('vehicle');
    place(car, 12, 0, 0.8, { x: 0.9, y: 0.8, z: 2 }, Math.PI / 2);
    s.world.beginStep(car.position, 0);
    const { east } = axes(0, 0);
    s.player.spawn(at(0, 1, 0), east);
    setVelocity(s.player, east.clone().multiplyScalar(18));
    s.player.setStick(east, 1);
    run(s, car, 0, 1);
    expect(s.events.some((e) => e.type === 'stumble')).toBe(false);
    const bump = s.player.touches.slice(0, s.player.touchCount).find((t) => t.how === 'bump')!;
    expect(bump.id).toBe(car.id);
    expect(V(bump.impulse).dot(east)).toBeGreaterThan(12);
    let back = 0;
    run(s, car, 0, 0.3, 0, () => (back = Math.min(back, V(s.player.v).dot(east))));
    // Never through it.
    expect(V(s.player.p).sub(at(0, 1, 0)).dot(east)).toBeLessThan(12);
  });

  it('a bus from behind pushes the hero along', () => {
    const s = scene();
    const bus = s.bodies.add('vehicle');
    place(bus, 0, 0, 1.5, BUS);
    const { east } = axes(0, 0);
    s.world.beginStep(bus.position, 0);
    s.player.spawn(at(8, 1, 0), east);
    s.player.standing = false;
    let fastest = 0;
    run(s, bus, 9, 1.2, 0, () => (fastest = Math.max(fastest, V(s.player.v).dot(east))));
    expect(fastest).toBeGreaterThan(8);
  });
});

describe('through what gives way', () => {
  const CAR = { x: 0.9, y: 0.8, z: 2 };
  /** At `speed` into a body of this mass that stands across the way. What came of it. */
  function into(mass: number, speed: number, half = CAR) {
    const s = scene();
    const b = s.bodies.add('vehicle');
    b.mass = mass;
    place(b, 12, 0, half.y, half, Math.PI / 2);
    s.world.beginStep(b.position, 0);
    const { east, south } = axes(0, 0);
    s.player.spawn(at(0, 1, 0), east);
    setVelocity(s.player, east.clone().multiplyScalar(speed));
    s.player.setStick(east, 1);
    s.player.clearTouches();
    // What is left of its speed where it loses the most of it, from one frame to the next.
    let keeps = 1;
    let was = speed;
    // Not a word from its owner: it stays where it is, and the hero is in it for a while.
    run(s, b, 0, 24 / speed, 0, () => {
      const now = V(s.player.v).dot(east);
      keeps = Math.min(keeps, now / was);
      was = now;
    });
    const touches = s.player.touches.slice(0, s.player.touchCount);
    const went = V(s.player.p).sub(at(0, 1, 0));
    return { s, b, east, keeps, touches, along: went.dot(east), aside: went.dot(south) };
  }

  it('drives on as it was, in its line, and says how it came', () => {
    const r = into(1, 18);
    expect(r.along).toBeGreaterThan(20);
    expect(Math.abs(r.aside)).toBeLessThan(0.1);
    expect(r.keeps).toBeGreaterThan(0.94);
    expect(r.s.events.some((e) => e.type === 'stumble')).toBe(false);
    // Once, however long it takes to get through.
    expect(r.touches.map((t) => t.how)).toEqual(['crash']);
    expect(r.touches[0].id).toBe(r.b.id);
    expect(V(r.touches[0].impulse).dot(r.east)).toBeGreaterThan(17);
  });

  it('a bus costs more than a car, and does not stop it either', () => {
    const bus = into(5, 18, BUS);
    expect(bus.along).toBeGreaterThan(18);
    expect(bus.keeps).toBeGreaterThan(0.87);
    expect(bus.keeps).toBeLessThan(into(1, 18).keeps - 0.02);
  });

  it('comes at it as fast as the two of them come together', () => {
    // It drives east as well, away from the hero: nose first here, so that it goes along its own length.
    const s = scene();
    const b = s.bodies.add('vehicle');
    b.mass = 1;
    place(b, 8, 0, 0.8, CAR);
    s.world.beginStep(b.position, 0);
    const { east } = axes(0, 0);
    s.player.spawn(at(0, 1, 0), east);
    setVelocity(s.player, east.clone().multiplyScalar(20));
    s.player.setStick(east, 1);
    s.player.clearTouches();
    run(s, b, 9, 1);
    const crash = s.player.touches.slice(0, s.player.touchCount).find((t) => t.how === 'crash')!;
    expect(V(crash.impulse).dot(east)).toBeGreaterThan(9);
    expect(V(crash.impulse).dot(east)).toBeLessThan(13);
  });

  it('pushes it out of the way from a standstill, if the thumb says so, and only then', () => {
    const start = (thumb: boolean) => {
      const s = scene();
      const b = s.bodies.add('vehicle');
      b.mass = 1;
      place(b, 1.5, 0, 0.8, CAR, Math.PI / 2);
      s.world.beginStep(b.position, 0);
      const { east } = axes(0, 0);
      s.player.spawn(at(0, 1, 0), east);
      setVelocity(s.player, v0(east, 0.5));
      if (thumb) s.player.setStick(east, 1);
      s.player.clearTouches();
      run(s, b, 0, 0.5);
      return s.player.touches.slice(0, s.player.touchCount).filter((t) => t.how === 'crash').map((t) => V(t.impulse).dot(east));
    };
    expect(start(true)[0]).toBeGreaterThan(3.5);
    expect(start(false)).toEqual([]);
  });

  it('has a roof to land on as before, even with the wheels a little too low for it', () => {
    // (So high above the line three metres in front of it, or below: it falls the best part of half a metre on the way.)
    for (const over of [1.2, 0.3, -0.3]) {
      const s = scene();
      const bus = s.bodies.add('vehicle');
      bus.mass = 5;
      place(bus, 0, 0, 1.5, BUS);
      s.world.beginStep(bus.position, 0);
      const { east } = axes(0, 0);
      s.player.spawn(at(-9, 3 + 1 + over, 0), east);
      s.player.supported = false;
      setVelocity(s.player, east.clone().multiplyScalar(16));
      s.player.clearTouches();
      let stood = 0;
      run(s, bus, 0, 0.8, 0, () => (stood += s.player.supported && s.player.altitude > 3.5 ? 1 : 0));
      expect(stood, `${over} m over the roof line`).toBeGreaterThan(3);
      expect(s.player.touches.slice(0, s.player.touchCount).some((t) => t.how === 'crash')).toBe(false);
    }
  });

  it('is met at its roof line at any speed without being an obstacle: over it, on it or through it', () => {
    const seen = { on: 0, through: 0 };
    for (const half of [BUS, CAR]) for (const speed of [14, 22, 30, 38, 46]) for (let over = -half.y * 1.5; over < 1; over += 0.15) for (const falls of [0, 6, 14]) {
      const s = scene();
      const bus = s.bodies.add('vehicle');
      bus.mass = half === BUS ? 5 : 1;
      place(bus, 0, 0, half.y, half);
      s.world.beginStep(bus.position, 0);
      const { east, up } = axes(0, 0);
      // As high over the line where the bus begins, whatever the speed and the fall.
      const time = 3 / speed;
      s.player.spawn(at(-half.z - 3, half.y * 2 + 1 + over + falls * time + 10 * time * time, 0), east);
      s.player.supported = false;
      setVelocity(s.player, east.clone().multiplyScalar(speed).addScaledVector(up, -falls));
      s.player.clearTouches();
      // The most it loses at one go. (On the road afterwards it brakes: nobody holds the stick.)
      let loses = 0;
      let was = speed;
      run(s, bus, 0, 14 / speed, 0, () => {
        const now = V(s.player.v).dot(east);
        loses = Math.max(loses, (was - now) / speed);
        was = now;
      });
      const how = s.player.touches.slice(0, s.player.touchCount).map((t) => t.how);
      if (how.includes('crash')) seen.through++;
      if (how.includes('land')) seen.on++;
      expect(loses, `${half.y} high, ${speed} m/s, ${over.toFixed(2)} m over it, falling at ${falls}: ${how}`).toBeLessThan(0.2);
      expect(how).not.toContain('bump');
    }
    expect(seen.through).toBeGreaterThan(30);
    expect(seen.on).toBeGreaterThan(30);
  });

  it('is not pushed by one that runs into it: that comes off the car, wherever it came from', () => {
    // The way it comes, seen from the car: forwards, to the right, up.
    const from: [string, number, number, number][] = [
      ['behind', 9, 0, 0],
      ['the left', 0, 7, 0],
      ['the right', 0, -7, 0],
      ['behind and beside', 5, -5, 0],
      ['above', 0, 0, -7],
    ];
    for (const own of [0, 21]) for (const mass of [1, 5]) for (const [name, fore, right, up] of from) {
      const s = scene();
      const b = s.bodies.add('vehicle');
      b.mass = mass;
      const { east, south, up: high } = axes(0, 0);
      const start = at(0, 1, 0);
      // It would be in the middle of the car in 0.4 s.
      const comes = v0(east, fore).addScaledVector(south, right).addScaledVector(high, up);
      place(b, 0, 0, 1, CAR);
      let where = start.clone().addScaledVector(comes, -0.4);
      Object.assign(b.position, { x: where.x, y: where.y, z: where.z });
      s.world.beginStep(b.position, 0);
      s.player.spawn(start, east);
      setVelocity(s.player, v0(east, own));
      if (own) s.player.setStick(east, 1);
      s.player.clearTouches();
      const rel = comes.clone();
      const told: string[] = [];
      let shoved = 0;
      let inside = 0;
      for (let k = 0; k < 48; k++) {
        const v = rel.clone().addScaledVector(V(s.player.v), 1);
        where = V(b.position).addScaledVector(v, 2 * DT);
        Object.assign(b.velocity, { x: v.x, y: v.y, z: v.z });
        Object.assign(b.position, { x: where.x, y: where.y, z: where.z });
        for (let i = 0; i < 2; i++) {
          s.world.beginStep(s.player.p, (i - 1) * DT);
          s.player.step(DT);
        }
        // What its owner makes of it: a ball that comes off a wall.
        for (const t of s.player.touches.slice(0, s.player.touchCount)) {
          told.push(t.how);
          rel.addScaledVector(V(t.impulse), 1.4);
        }
        s.player.clearTouches();
        const along = V(s.player.v).dot(east);
        shoved = Math.max(shoved, Math.abs(along - own), Math.abs(V(s.player.v).dot(south)));
        if (V(b.position).distanceTo(V(s.player.p)) < 0.9) inside++;
      }
      const what = `at ${own} m/s, one of ${mass} from ${name}`;
      expect(told, what).toEqual(['glance']);
      expect(shoved, what).toBeLessThan(0.3);
      expect(inside, what).toBe(0);
    }
  });

  it('does not drive into the one it holds on to', () => {
    const s = scene();
    const bus = s.bodies.add('vehicle');
    bus.mass = 5;
    place(bus, 12, 0, 1.5, BUS);
    s.world.beginStep(bus.position, 0);
    const { east } = axes(0, 0);
    s.player.spawn(at(0, 1, 0), east);
    const back = new THREE.Vector3();
    s.world.fromObject(bus.id, { x: 0, y: -0.4, z: -5 }, back);
    s.player.slapPress();
    expect(s.player.tow('right', bus.id, back)).toBe(true);
    s.player.setStick(east, 1);
    s.player.clearTouches();
    run(s, bus, 4, 3);
    expect(s.player.towed).toBe(true);
    expect(s.player.touches.slice(0, s.player.touchCount).some((t) => t.how === 'crash')).toBe(false);
  });
});

describe('hanging and being pulled', () => {
  it('swings from a blimp and goes where it goes', () => {
    const s = scene();
    const blimp = s.bodies.add('blimp');
    place(blimp, 0, 0, 90, { x: 4, y: 4, z: 10 });
    s.world.beginStep(blimp.position, 0);
    const { east } = axes(0, 0);
    s.player.spawn(at(0, 60, 0), east);
    s.player.supported = false;
    const belly = at(0, 86, 0);
    s.targets.set('left', belly);
    s.targets.left.kind = 'body';
    s.targets.left.objectId = blimp.id;
    s.player.press('left', 0);
    const length = 26;
    run(s, blimp, 6, 12);
    expect(s.player.left.attached).toBe(true);
    // The anchor is still on its belly, the hero still hanging on a line of that length under it.
    const local = new THREE.Vector3();
    s.world.toObject(blimp.id, s.player.left.anchor, local);
    expect(local.y).toBeCloseTo(-4, 1);
    const d = V(s.player.p).distanceTo(V(s.player.left.anchor));
    expect(d).toBeGreaterThan(length * 0.8);
    expect(d).toBeLessThan(length * 1.1);
    expect(V(s.player.p).sub(at(0, 60, 0)).dot(east)).toBeGreaterThan(45);
    // It does not wind itself up.
    expect(V(s.player.v).sub(V(blimp.velocity)).length()).toBeLessThan(30);
  });

  it('lets go when what it holds is gone', () => {
    const s = scene();
    const balloon = s.bodies.add('balloon');
    place(balloon, 0, 0, 80, { x: 2, y: 2, z: 2 });
    s.world.beginStep(balloon.position, 0);
    s.player.spawn(at(0, 60, 0), axes(0, 0).east);
    s.player.supported = false;
    s.targets.set('left', at(0, 78, 0));
    s.targets.left.kind = 'body';
    s.targets.left.objectId = balloon.id;
    s.player.press('left', 0);
    run(s, balloon, 3, 1);
    expect(s.player.left.attached).toBe(true);
    balloon.active = false;
    run(s, balloon, 3, 0.1);
    expect(s.player.left.active).toBe(false);
  });

  it('is pulled along behind a bus for as long as SLAP is held', () => {
    const s = scene();
    const bus = s.bodies.add('vehicle');
    place(bus, 12, 0, 1.5, BUS);
    const { east } = axes(0, 0);
    s.world.beginStep(bus.position, 0);
    s.player.spawn(at(0, 1, 0), east);
    run(s, bus, 0, 0.1);
    const back = new THREE.Vector3();
    s.world.fromObject(bus.id, { x: 0, y: -0.4, z: -5 }, back);
    expect(s.player.tow('right', bus.id, back)).toBe(false); // nothing held
    s.player.slapPress();
    expect(s.player.tow('right', bus.id, back)).toBe(true);
    run(s, bus, 11, 4);
    expect(s.player.towed).toBe(true);
    expect(V(s.player.v).dot(east)).toBeGreaterThan(9);
    const gap = V(s.player.p).distanceTo(V(s.player.right.anchor));
    expect(gap).toBeLessThan(9.2);
    expect(s.player.supported).toBe(true);
    s.player.slapRelease();
    expect(s.player.towed).toBe(false);
  });
});

describe('arms and limits', () => {
  it('an arm that is busy lets go of its line and offers nothing', () => {
    const s = scene();
    s.player.spawn(at(0, 60, 0), axes(0, 0).east);
    s.player.supported = false;
    s.targets.set('left', at(10, 90, -8));
    s.player.press('left', 0);
    for (let i = 0; i < 30; i++) s.player.step(DT);
    expect(s.player.left.attached).toBe(true);
    s.player.setArms(false, true);
    expect(s.player.left.active).toBe(false);
  });

  it('keeps to the speed limit', () => {
    const s = scene();
    const { east } = axes(0, 0);
    s.player.spawn(at(0, 1, 0), east);
    s.player.speedLimit = 8.3;
    s.player.setStick(east, 1);
    for (let i = 0; i < 360; i++) s.player.step(DT);
    expect(V(s.player.v).length()).toBeCloseTo(8.3, 1);
  });

  it('a push upward takes it off the ground', () => {
    const s = scene();
    const { up } = axes(0, 0);
    s.player.spawn(at(0, 1, 0), axes(0, 0).east);
    s.player.push(up.clone().multiplyScalar(14));
    let highest = 0;
    for (let i = 0; i < 120; i++) {
      s.player.step(DT);
      highest = Math.max(highest, s.player.altitude);
    }
    expect(highest).toBeGreaterThan(4);
  });
});
