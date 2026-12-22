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
