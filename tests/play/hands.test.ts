import { describe, expect, it } from 'vitest';
import { HANDS, timing } from '../../src/play';
import { v, street } from './helpers';

const far = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('high fives', () => {
  it('a tap in time is perfect, and the glove is on the palm as they meet', () => {
    const s = street();
    s.people.push({ id: 7, position: v(20, 1.9, 3.5), up: true });
    s.drive(14);
    // Level with the palm at x = 20: press `lead` before.
    s.run((20 - 14 * HANDS.lead) / 14);
    s.press();
    s.frame();
    s.release();
    let metAt = NaN;
    let gap = NaN;
    s.run(0.4, () => {
      if (s.fives.length && Number.isNaN(metAt)) {
        metAt = s.current.position.x;
        gap = far(s.play.acts.out.right.target, v(20, 1.9, 3.5));
        expect(s.play.acts.out.right.weight).toBe(1);
        expect(s.play.acts.out.right.shape).toBe('flat');
      }
    });
    expect(s.fives).toEqual([{ id: 7, speed: 14 }]);
    expect(gap).toBeLessThan(1e-6);
    expect(Math.abs(metAt - 20)).toBeLessThan(0.7);
    const five = s.of('highFive')[0];
    expect(five.hand).toBe('right');
    expect(five.quality).toBeGreaterThan(0.95);
    expect(five.chain).toBe(1);
  });

  it('pressed early, the hand waits for the palm; the timing is judged, the meeting is not', () => {
    const s = street();
    s.people.push({ id: 1, position: v(20, 1.9, -3.5), up: true });
    s.drive(14);
    s.run((20 - 14 * 0.42) / 14);
    s.press();
    s.frame();
    s.release();
    let metAt = NaN;
    s.run(0.6, () => {
      if (s.fives.length && Number.isNaN(metAt)) metAt = s.current.position.x;
    });
    expect(Math.abs(metAt - 20)).toBeLessThan(0.7);
    const five = s.of('highFive')[0];
    expect(five.hand).toBe('left');
    expect(five.quality).toBeLessThan(0.8);
    expect(five.quality).toBeGreaterThan(0.4);
  });

  it('timing falls off smoothly into perfect, good, and at least you tried', () => {
    expect(timing(0, 0.1)).toBe(1);
    expect(timing(0.1, 0.1)).toBeCloseTo(0.8);
    expect(timing(0.12, 0.1)).toBeLessThan(0.8);
    expect(timing(0.5, 0.1)).toBeCloseTo(0.45);
  });

  it('nobody is left hanging because they are across the street', () => {
    const s = street();
    s.people.push({ id: 1, position: v(14, 1.9, 9), up: true });
    s.drive(14);
    s.press();
    s.run(2);
    expect(s.fives).toEqual([]);
  });

  it('held, both arms are out and take every palm that comes past, in a row', () => {
    const s = street();
    for (let i = 0; i < 6; i++) s.people.push({ id: i, position: v(12 + 5 * i, 1.9, i % 2 ? 3 : -3), up: true });
    s.drive(12);
    s.press();
    s.run(0.4);
    expect(s.play.acts.out.left.weight).toBe(1);
    expect(s.play.acts.out.right.weight).toBe(1);
    expect(s.play.acts.out.left.target.z).toBeLessThan(-1.8);
    expect(s.play.acts.out.right.target.z).toBeGreaterThan(1.8);
    s.run(3.2);
    expect(s.fives.map((f) => f.id)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(s.of('highFive').map((e) => e.chain)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(Math.max(...s.of('highFive').map((e) => e.quality))).toBeLessThan(0.8);
    s.release();
    s.run(0.6);
    expect(s.play.acts.out.left.weight).toBe(0);
  });

  it('held through a slide, the hand on the inside comes down to the road, and goes out again after it', () => {
    const s = street();
    s.drive(20);
    s.press();
    s.run(0.4);
    const weights = () => [s.play.acts.out.left.weight, s.play.acts.out.right.weight];
    expect(weights()).toEqual([1, 1]);
    s.current.drift = 0.8;
    s.run(0.5);
    expect(weights()).toEqual([0, 1]);
    s.current.drift = -0.8;
    s.run(0.5);
    expect(weights()).toEqual([1, 0]);
    s.current.drift = 0;
    s.run(0.5);
    expect(weights()).toEqual([1, 1]);
  });

  it('two in the same moment get one hand each', () => {
    const s = street();
    s.people.push({ id: 1, position: v(12, 1.9, 3), up: true }, { id: 2, position: v(12, 1.9, -3), up: true });
    s.drive(12);
    s.press();
    s.run(1.5);
    expect(new Set(s.of('highFive').map((e) => e.hand))).toEqual(new Set(['left', 'right']));
  });

  it('standing still, a hand that is there is met at once', () => {
    const s = street();
    s.people.push({ id: 3, position: v(2.5, 1.6, 1), up: true });
    s.press();
    s.run(0.2);
    expect(s.fives).toEqual([{ id: 3, speed: 0 }]);
  });

  it('the cast comes before the crowd, and hears how good it was', () => {
    const s = street();
    s.people.push({ id: 3, position: v(2, 1.6, 1.5), up: true });
    const got: number[] = [];
    s.play.hands.offers.add({ who: 'pip', palm: (o) => Object.assign(o, v(2.2, 1.4, 1.2)), met: (q) => got.push(q) });
    s.press();
    s.run(0.2);
    expect(got.length).toBe(1);
    expect(s.fives).toEqual([]);
    expect(s.of('highFive')[0].who).toBe('pip');
  });

  it('a hand on a line, or with a pizza in it, is not available', () => {
    const s = street();
    s.people.push({ id: 1, position: v(1, 1.6, 3), up: true });
    s.play.carry.take('pizza', { hand: 'right', count: 3, wobble: 1 });
    expect(s.sim.arms).toEqual({ left: true, right: false });
    s.press();
    s.run(0.3);
    expect(s.of('highFive')[0].hand).toBe('left');
    s.release();
    s.current.left.active = true;
    s.people.push({ id: 2, position: v(1, 1.6, 3), up: true });
    s.press();
    s.run(0.3);
    expect(s.of('highFive').length).toBe(1);
  });

  it('with two hands and no button it happens by itself', () => {
    const s = street();
    s.play.hands.auto = true;
    s.people.push({ id: 1, position: v(12, 1.9, 3), up: true });
    s.drive(12);
    s.run(1.5);
    expect(s.fives.length).toBe(1);
  });

  it('held in, the arms stay in', () => {
    const s = street();
    s.play.hands.enabled = false;
    s.people.push({ id: 1, position: v(1, 1.6, 3), up: true });
    s.press();
    s.run(0.4);
    expect(s.fives).toEqual([]);
    expect(s.play.acts.out.right.weight).toBe(0);
  });

  it('in the air a hand to meet beats a trick, and nothing to meet does not', () => {
    const s = street();
    s.current.supported = false;
    s.drive(14);
    s.frame();
    expect(s.sim.tricksOn).toBe(true);
    s.people.push({ id: 1, position: v(s.current.position.x + 4, 1.9, 3), up: true });
    s.frame();
    s.frame();
    expect(s.sim.tricksOn).toBe(false);
  });
});

describe('slaps', () => {
  it('sends something loose flying, forward and up, and says so', () => {
    const s = street();
    s.loose.push({ position: v(1.5, 0.6, 2), gone: false });
    s.drive(6);
    s.press();
    s.run(0.2);
    expect(s.strikes.length).toBe(1);
    expect(s.strikes[0].slapped).toBe(true);
    expect(s.strikes[0].velocity.y).toBeGreaterThan(4);
    expect(s.strikes[0].velocity.z).toBeGreaterThan(3);
    expect(s.of('slap').map((e) => e.hit)).toEqual(['prop']);
  });

  it('rocks the van next to it', () => {
    const s = street();
    const van = s.bodies.add('vehicle');
    Object.assign(van.position, v(1, 1, 3.5));
    Object.assign(van.half, v(2.4, 1, 1));
    van.active = true;
    const got: string[] = [];
    van.onTouch = (how, impulse) => {
      got.push(how);
      expect(impulse.z).toBeGreaterThan(4);
    };
    s.press();
    s.run(0.2);
    expect(got).toEqual(['slap']);
    expect(s.of('slap')[0].hit).toBe('vehicle');
  });

  it('pushes off a wall', () => {
    const s = street();
    s.walls.push({ z: -2.5 });
    s.current.supported = false;
    s.press();
    s.run(0.2);
    expect(s.of('slap')[0].hit).toBe('wall');
    expect(s.pushes.some((p) => p.z > 5 && p.y > 3)).toBe(true);
  });

  it('at nothing it still swings, once, and what comes within reach of it meanwhile is hit', () => {
    const s = street();
    s.press();
    s.frame();
    s.release();
    expect(s.of('slap')[0].hit).toBe('air');
    let most = 0;
    s.run(0.6, () => (most = Math.max(most, s.play.acts.out.right.weight, s.play.acts.out.left.weight)));
    expect(most).toBe(1);
    expect(s.play.acts.out.right.weight).toBe(0);
    s.press();
    s.frame();
    s.release();
    s.people.push({ id: 9, position: v(1, 1.6, 3), up: true });
    s.run(0.4);
    expect(s.fives.length).toBe(1);
  });

  it('what the story puts there comes first', () => {
    const s = street();
    s.loose.push({ position: v(1.5, 0.6, 1), gone: false });
    const slapped: number[] = [];
    s.play.hands.things.add({ kind: 'clamp', reach: 6, at: (o) => (Object.assign(o, v(3, 2, -2)), true), slapped: (_h, w) => slapped.push(w.x) });
    s.press();
    s.run(0.2);
    expect(slapped.length).toBe(1);
    expect(slapped[0]).toBeGreaterThan(5);
    expect(s.strikes.length).toBe(0);
    expect(s.of('slap')[0].hit).toBe('clamp');
  });

  it('held behind a bus, it takes hold of the bumper', () => {
    const s = street();
    const bus = s.bodies.add('vehicle');
    Object.assign(bus.position, v(10, 1.5, 0.5));
    Object.assign(bus.forward, v(1, 0, 0));
    Object.assign(bus.right, v(0, 0, 1));
    Object.assign(bus.half, v(1.3, 1.5, 5));
    Object.assign(bus.velocity, v(9, 0, 0));
    bus.active = true;
    s.press();
    s.run(0.3);
    expect(s.sim.towedTo?.id).toBe(bus.id);
    expect(s.sim.towedTo?.hand).toBe('right');
    expect(s.sim.towedTo!.point.x).toBeCloseTo(5);
  });
});
