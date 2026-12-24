/**
 * What the car's way through the trees is made of (src/play/foliage.ts): into a crown, on through it, out
 * again, against a trunk, a hand among the leaves; and what that is worth.
 */
import { describe, expect, it } from 'vitest';
import { newPlayerSnapshot, type GameEvent } from '../../src/contracts/game';
import type { Vec3 } from '../../src/contracts/world';
import { FOLIAGE, Foliage } from '../../src/play';
import { Crowns, newCrownList } from '../../src/world/crowns';
import { FRAME, street, v } from './helpers';

type Leaves = Extract<GameEvent, { type: 'leaves' }>;

/** Up is away from the planet's centre, so a street of trees stands on top of it: x along the street, y up. */
const GROUND = 700;

interface Tree {
  x: number;
  z?: number;
  /** The middle of its crown over the ground, half its width, half its height, half the thickness of its trunk (m). */
  up?: number;
  wide?: number;
  tall?: number;
  trunk?: number;
  sort?: number;
}

function planted(...trees: Tree[]): Crowns {
  const list = newCrownList(trees.length);
  trees.forEach((t, i) => {
    list.middles.set([t.x, GROUND + (t.up ?? 6.5), t.z ?? 0], i * 3);
    list.sizes.set([t.wide ?? 3, t.tall ?? 3], i * 2);
    list.trunks[i] = t.trunk ?? 0.35;
    list.inks.set([0.1, 0.4 + i / 100, 0.05], i * 3);
    list.sorts[i] = t.sort ?? 0;
  });
  return new Crowns(list);
}

/** Moves a car about by hand, and keeps what it was told. */
function drive(crowns: Crowns) {
  const s = newPlayerSnapshot();
  const events: Leaves[] = [];
  const foliage = new Foliage(crowns, (e) => void (e.type === 'leaves' && events.push(e)));
  const to = (x: number, y: number, z = 0) => {
    s.position = v(x, GROUND + y, z);
  };
  return {
    s,
    events,
    foliage,
    put(x: number, y: number, z = 0, dt = FRAME) {
      foliage.reset();
      to(x, y, z);
      foliage.update(s, dt);
    },
    /** From where it is `length` metres along the street, at `speed`, so and so long a frame. */
    go(length: number, speed: number, dt = FRAME) {
      s.speed = speed;
      const from: Vec3 = { ...s.position };
      const frames = Math.ceil(length / (speed * dt) - 1e-9);
      for (let k = 1; k <= frames; k++) {
        to(from.x + Math.min(length, k * speed * dt), from.y - GROUND, from.z);
        foliage.update(s, dt);
      }
    },
    said: () => events.map((e) => e.what),
  };
}

describe('through a crown', () => {
  it('goes in, further and out again, in this order and where it really does', () => {
    const car = drive(planted({ x: 0, sort: 1 }));
    car.put(-12, 6.5);
    car.go(24, 20);
    const said = car.said();
    expect(said[0]).toBe('in');
    expect(said.at(-1)).toBe('out');
    expect(said.slice(1, -1).every((w) => w === 'through')).toBe(true);
    // A handful every 0.8 m of nearly eight metres.
    expect(said.length).toBeGreaterThanOrEqual(8);
    expect(said.length).toBeLessThanOrEqual(12);
    const [first] = car.events, last = car.events.at(-1)!;
    const edge = 3 + FOLIAGE.body;
    expect(first.position.x).toBeGreaterThan(-edge - 0.01);
    expect(first.position.x).toBeLessThan(-edge + 0.8);
    expect(last.position.x).toBeGreaterThan(edge - 0.01);
    expect(last.position.x).toBeLessThan(edge + 0.5);
    // Everything somebody needs who draws or plays it is in the event.
    expect(first).toMatchObject({ tree: 0, sort: 'petals', wide: 3 });
    expect(first.ink[1]).toBeCloseTo(0.4, 5);
    for (const e of car.events) expect(e.strength).toBeCloseTo(20 / FOLIAGE.full, 5);
    expect(car.foliage.within).toBe(false);
  });

  it('is the same however long a frame lasts, and a small tree is not jumped over', () => {
    for (const dt of [1 / 120, 1 / 60, 1 / 30, 1 / 8]) {
      const car = drive(planted({ x: 0, wide: 1, tall: 1 }));
      car.put(-12, 6.5);
      car.go(24, 30, dt);
      expect(car.said().filter((w) => w !== 'through'), `${dt}`).toEqual(['in', 'out']);
      expect(Math.abs(car.events[0].position.x + 1 + FOLIAGE.body), `${dt}`).toBeLessThan(0.6);
      expect(Math.abs(car.events.at(-1)!.position.x - 1 - FOLIAGE.body), `${dt}`).toBeLessThan(0.6);
    }
  });

  it('never throws more than a few handfuls in one frame', () => {
    const car = drive(planted({ x: 0, wide: 6, tall: 6 }));
    car.put(-10, 6.5);
    car.go(10, 40, 0.25);
    const before = car.events.length;
    car.s.position.x += 9.9;
    car.foliage.update(car.s, 0.25);
    expect(car.events.slice(before).filter((e) => e.what === 'through').length).toBeLessThanOrEqual(FOLIAGE.most);
  });

  it('knows one tree from the next where two grow into each other', () => {
    const car = drive(planted({ x: 0 }, { x: 4.5, sort: 2 }));
    car.put(-9, 6.5);
    car.go(24, 18);
    const doors = car.events.filter((e) => e.what !== 'through').map((e) => `${e.what} ${e.tree} ${e.sort}`);
    expect(doors).toEqual(['in 0 leaves', 'in 1 needles', 'out 0 leaves', 'out 1 needles']);
  });

  it('leaves everything on the tree when one only creeps through it', () => {
    const car = drive(planted({ x: 0 }));
    car.put(-6, 6.5);
    car.go(12, 1.5);
    expect(car.said()).toEqual(['in', 'out']);
    expect(car.events[0].strength).toBe(FOLIAGE.least);
  });

  it('passes over it, under it and beside it without a word', () => {
    const car = drive(planted({ x: 0, trunk: 0 }));
    for (const [y, z] of [[11.5, 0], [1, 0], [6.5, 5]]) {
      car.put(-12, y, z);
      car.go(24, 25);
    }
    expect(car.said()).toEqual([]);
  });

  it('is not driven into by somebody who was put down in it, or taken past it', () => {
    const car = drive(planted({ x: 0 }));
    car.put(0, 6.5);
    expect(car.said()).toEqual([]);
    expect(car.foliage.within).toBe(true);
    // Out of it by themselves, though, they are.
    car.go(8, 15);
    expect(car.said().at(-1)).toBe('out');
    // A cut to the other end of the street, which leads right through the tree.
    car.events.length = 0;
    car.s.position.x -= 24;
    car.foliage.update(car.s, FRAME);
    expect(car.said()).toEqual([]);
  });
});

describe('a trunk', () => {
  it('that is run into brings leaves down from the whole crown, once', () => {
    const car = drive(planted({ x: 0 }));
    car.put(-8, 0.5);
    car.go(7.2, 17);
    expect(car.said()).toEqual(['knock']);
    const [knock] = car.events;
    expect(knock.strength).toBeCloseTo(1, 5);
    expect(knock.position).toEqual({ x: 0, y: GROUND + 6.5, z: 0 });
    // Still leaning on it.
    for (let k = 0; k < 30; k++) car.foliage.update(car.s, FRAME);
    expect(car.said()).toEqual(['knock']);
  });

  it('is only a trunk: past it by a metre and a half nothing is heard, nor on a bush, nor crept against', () => {
    const past = drive(planted({ x: 0 }));
    past.put(-8, 0.5, 1.5);
    past.go(16, 17);
    expect(past.said()).toEqual([]);
    const slow = drive(planted({ x: 0 }));
    slow.put(-3, 0.5);
    slow.go(2.2, 1);
    expect(slow.said()).toEqual([]);
  });
});

describe('a hand', () => {
  it('that takes hold among the leaves shakes that tree and no other', () => {
    const car = drive(planted({ x: 0 }, { x: 7 }));
    car.foliage.onEvent({ type: 'lineAttached', hand: 'left', point: v(6, GROUND + 6, 0), surface: 'tree' });
    expect(car.said()).toEqual(['hold']);
    expect(car.events[0]).toMatchObject({ tree: 1, position: { x: 6, y: GROUND + 6, z: 0 } });
    car.foliage.onEvent({ type: 'lineAttached', hand: 'left', point: v(6, GROUND + 6, 0), surface: 'wall' });
    car.foliage.onEvent({ type: 'lineAttached', hand: 'left', point: v(40, GROUND + 6, 0), surface: 'tree' });
    expect(car.events.length).toBe(1);
  });
});

describe('what it is worth', () => {
  const through = (sort: number, speed: number) => {
    const t = street(planted({ x: 0, sort }));
    t.current.supported = false;
    t.current.mode = 'airborne';
    t.current.position = v(-12, GROUND + 6.5, 0);
    t.drive(speed);
    t.run(24 / speed);
    return t.of('chain').map((e) => e.label);
  };

  it('is a name for each sort of tree, at speed', () => {
    expect(through(0, 20)).toContain('BRANCHING OUT');
    expect(through(1, 20)).toContain('PETAL TO THE METAL');
    expect(through(2, 20)).toContain('PINES AND NEEDLES');
    expect(through(3, 20)).toContain('FACE PALM');
  });

  it('is nothing for wandering through', () => {
    expect(through(0, 6)).toEqual([]);
  });
});
