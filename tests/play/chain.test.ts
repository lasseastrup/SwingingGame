import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { CARRY, CHAIN, Chain, GameClock, Throws } from '../../src/play';
import { FRAME, street, v } from './helpers';

function chain() {
  const events: GameEvent[] = [];
  return { events, c: new Chain((e) => events.push(e)) };
}

describe('the chain', () => {
  it('multiplies by how many different things are in it', () => {
    const { c } = chain();
    c.add('a', 'A', 10);
    c.add('a', 'A', 10);
    expect(c.multiplier).toBe(1);
    c.add('b', 'B', 10);
    c.add('c', 'C', 10);
    expect(c.multiplier).toBe(3);
    expect(c.points).toBeLessThan(40); // the second A was worth less
  });

  it('banks as fans when nothing happens for a moment on the ground, later in the air', () => {
    const { c, events } = chain();
    c.add('a', 'A', 40);
    c.add('b', 'B', 40);
    for (let t = 0; t < CHAIN.fuse * 1.5; t += FRAME) c.update(FRAME, 'air');
    expect(c.active).toBe(true);
    for (let t = 0; t < CHAIN.fuse; t += FRAME) c.update(FRAME, 'ground');
    expect(c.active).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'chainBanked', fans: 40, links: 2, multiplier: 2 });
    expect(c.view()).toBeNull();
  });

  it('a wipe-out costs the multiplier, not the points', () => {
    const { c, events } = chain();
    for (const m of ['a', 'b', 'c', 'd']) c.add(m, m, 40);
    c.lose();
    expect(events.at(-2)).toEqual({ type: 'chainLost' });
    expect(events.at(-1)).toEqual({ type: 'chainBanked', fans: 40, links: 4, multiplier: 1 });
  });

  it('scores the game’s events once each, by name', () => {
    const s = street();
    s.play.onEvent({ type: 'trickEnd', trick: 'backflip', turns: 2 });
    s.frame();
    expect(s.of('chain').map((e) => e.label)).toEqual(['BACKFLIP ×2']);
    s.play.onEvent({ type: 'vehicleHit', vehicle: 'bus', position: v(), speed: 4, how: 'land' });
    s.play.onEvent({ type: 'propHit', prop: 'gnome', position: v(), speed: 9, slapped: false });
    s.frame();
    expect(s.of('chain').map((e) => e.label)).toEqual(['BACKFLIP ×2', 'LANDED ON A BUS', 'GNOME RUN']);
    expect(s.play.chain.multiplier).toBe(3);
    s.play.onEvent({ type: 'trickBail', trick: 'spinLeft' });
    expect(s.play.chain.active).toBe(false);
    s.frame();
    expect(s.play.acts.out.mood).toBe('dizzy');
  });

  it('scores what it was driven through as one kind of thing, by whatever name it had', () => {
    const s = street();
    s.play.onEvent({ type: 'vehicleHit', vehicle: 'garbage', position: v(), speed: 14, how: 'crash' });
    s.play.onEvent({ type: 'vehicleHit', vehicle: 'dnv', position: v(), speed: 14, how: 'crash' });
    s.frame();
    expect(s.of('chain').map((e) => e.label)).toEqual(['TOOK THE BINS OUT', 'OVERRULED']);
    expect(s.play.chain.multiplier).toBe(1);
  });

  it('through a queue of cars the clock stops for the first of them, and every one is told', () => {
    const s = street();
    s.drive(20);
    const told: string[] = [];
    const cars = [0, 1, 2, 3].map(() => {
      const b = s.bodies.add('vehicle');
      b.active = true;
      b.onTouch = (how) => void told.push(how);
      return b;
    });
    const slowed: number[] = [];
    for (const b of cars) {
      s.sim.touches[0] = { id: b.id, how: 'crash', point: v(), impulse: v(16, 0, 0) };
      s.sim.touchCount = 1;
      s.frame();
      // How much of the next sixth of a second goes by, in real time.
      let game = 0;
      for (let i = 0; i < 10; i++) game += s.play.clock.frame(FRAME);
      slowed.push(1 - game / (10 * FRAME));
      s.run(0.05);
    }
    expect(told).toEqual(['crash', 'crash', 'crash', 'crash']);
    expect(slowed[0]).toBeGreaterThan(0.15);
    for (const x of slowed.slice(1)) expect(x).toBeLessThan(0.01);
  });

  it('hang time, wall driving and bus surfing count while they last', () => {
    const s = street();
    s.current.supported = false;
    s.current.altitude = 40;
    s.run(3);
    s.current.supported = true;
    s.current.altitude = 1;
    s.frame();
    expect(s.of('chain').map((e) => e.label)).toEqual(['HANG TIME']);
    const bus = s.bodies.add('vehicle');
    Object.assign(bus.position, v(0, -1.6, 0));
    Object.assign(bus.half, v(1.3, 1.5, 5));
    Object.assign(bus.velocity, v(8, 0, 0));
    bus.active = true;
    s.current.altitude = 4;
    s.play.onEvent({ type: 'vehicleHit', vehicle: 'bus', position: v(), speed: 4, how: 'land' });
    s.run(2.2);
    expect(s.of('chain').filter((e) => e.label === 'BUS SURFING').length).toBe(2);
  });
});

describe('the clock', () => {
  it('stops for a hit and comes back, in real time', () => {
    const c = new GameClock();
    c.hit(0.05, 0.08, 0.1);
    let game = 0;
    for (let i = 0; i < 3; i++) game += c.frame(1 / 60);
    expect(game).toBeCloseTo(0.05 * 0.05, 4);
    for (let i = 0; i < 20; i++) c.frame(1 / 60);
    expect(c.frame(1 / 60)).toBeCloseTo(1 / 60, 6);
  });
  it('a light knock does not cut a hard one short', () => {
    const c = new GameClock();
    c.hit(0.05, 0.08, 0.1);
    c.hit(0.5, 0.01, 0.01);
    expect(c.frame(1 / 60)).toBeCloseTo(0.05 / 60, 6);
  });
  it('slow motion glides there and back', () => {
    const c = new GameClock();
    c.slowTo(0.25, 0.2);
    for (let i = 0; i < 60; i++) c.frame(1 / 60);
    expect(c.frame(1 / 60)).toBeCloseTo(0.25 / 60, 6);
    c.slowTo(1, 0.2);
    for (let i = 0; i < 60; i++) c.frame(1 / 60);
    expect(c.frame(1 / 60)).toBeCloseTo(1 / 60, 6);
  });
});

describe('carrying and throwing', () => {
  it('a tower leans against a turn, comes back, and is caught at the brink however it is driven', () => {
    const s = street();
    s.play.carry.take('pizza', { hand: 'left', count: 6, wobble: 1 });
    // A gentle right-hand bend: pulled right (+z), so the load leans left.
    s.run(1);
    for (let i = 0; i < 40; i++) {
      s.current.velocity.z += 6 * FRAME;
      s.frame();
    }
    expect(s.play.carry.leanX).toBeLessThan(-0.12);
    expect(s.play.carry.saves).toBe(0);
    s.run(2);
    expect(Math.abs(s.play.carry.leanX)).toBeLessThan(0.08);
    // Into one wall after the other, from every side: it hangs over the edge, and that is all it does.
    let most = 0;
    for (let n = 0; n < 12; n++) {
      const a = n * 2.4;
      for (let i = 0; i < 18; i++) {
        s.current.velocity.x -= 60 * FRAME * Math.cos(a);
        s.current.velocity.z -= 60 * FRAME * Math.sin(a);
        s.frame();
        most = Math.max(most, Math.hypot(s.play.carry.leanX, s.play.carry.leanZ));
      }
      s.run(0.4);
    }
    expect(most).toBeGreaterThan(0.98 * CARRY.brink);
    expect(most).toBeLessThanOrEqual(CARRY.brink + 1e-9);
    expect(s.play.carry.count).toBe(6);
    expect(s.play.acts.out.carry.count).toBe(6);
    // And up it stands again. That was worth something, though not every time.
    s.run(3);
    expect(Math.hypot(s.play.carry.leanX, s.play.carry.leanZ)).toBeLessThan(0.05);
    expect(s.play.carry.saves).toBeGreaterThan(3);
    const balanced = s.of('chain').filter((e) => e.label === 'BALANCED DIET');
    expect(balanced.length).toBeGreaterThan(0);
    expect(balanced.length).toBeLessThan(3);
  });

  it('SLAP near somebody who wants it is a throw, and it arrives where they are by then', () => {
    const s = street();
    s.current.supported = false;
    s.play.carry.take('pizza', { hand: 'left', count: 2, wobble: 1 });
    const boat = v(20, 8, 4);
    const caught: { distance: number; flying: boolean }[] = [];
    s.play.throws.catchers.add({ reach: 40, wants: 'pizza', at: (o) => (Object.assign(o, boat), true), caught: (distance, flying) => caught.push({ distance, flying }) });
    s.frame();
    expect(s.sim.tricksOn).toBe(false);
    s.press();
    s.frame();
    expect(s.of('throw').length).toBe(1);
    expect(s.of('slap').length).toBe(0);
    expect(s.play.carry.count).toBe(1);
    // A thumb that comes down twice does not throw them the next table's as well.
    s.press();
    s.frame();
    expect(s.of('throw').length).toBe(1);
    expect(s.play.carry.count).toBe(1);
    const f = s.play.throws.flights.find((x) => x.item === 'pizza')!;
    let near = Infinity;
    s.run(1.5, () => {
      boat.x += 3 * FRAME;
      if (f.item) near = Math.min(near, Math.hypot(f.position.x - boat.x, f.position.y - boat.y, f.position.z - boat.z));
    });
    expect(caught.length).toBe(1);
    expect(caught[0].flying).toBe(true);
    expect(near).toBeLessThan(1.5);
  });

  it('picks the one in front over the one behind, within reach only', () => {
    const t = new Throws();
    const mk = (x: number, reach = 40) => {
      const c = { reach, at: (o: { x: number; y: number; z: number }) => (Object.assign(o, v(x, 0, 0)), true), caught: () => {} };
      t.catchers.add(c);
      return c;
    };
    const behind = mk(-12);
    const ahead = mk(16);
    const at = v();
    expect(t.best('pizza', v(), v(1, 0, 0), at)).toBe(ahead);
    expect(at.x).toBe(16);
    t.catchers.delete(ahead);
    expect(t.best('pizza', v(), v(1, 0, 0), at)).toBe(behind);
    t.catchers.delete(behind);
    mk(60);
    expect(t.best('pizza', v(), v(1, 0, 0), at)).toBeNull();
  });
});
