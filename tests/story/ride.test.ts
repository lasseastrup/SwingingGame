/** The story's own vehicles: they go where the story sends them, and hop over whoever drives through them on the way. */
import { describe, expect, it } from 'vitest';
import type { CityLayout, Point2 } from '../../src/contracts/city';
import { Places } from '../../src/story/places';
import { Ride } from '../../src/story/ride';
import { dot } from '../../src/sim/vec';
import { Bodies } from '../../src/world/bodies';
import { FRAME, apart, bareGround, height } from '../life/helpers';

function ride(half = { x: 1, y: 0.8, z: 2.2 }) {
  const places = new Places({} as CityLayout, bareGround());
  const body = new Bodies().add('vehicle');
  Object.assign(body.half, half);
  const told: string[] = [];
  body.onTouch = (how) => void told.push(how);
  const r = new Ride(body, places);
  const crash = (speed = 16): void => body.onTouch!('crash', { x: body.forward.x * speed, y: body.forward.y * speed, z: body.forward.z * speed });
  return { places, body, told, r, crash };
}

describe('a vehicle of the story’s', () => {
  it('hops over the hero and stands where it stood', () => {
    const { places, body, told, r, crash } = ride();
    r.place(places.spot(30, 40, 0, 1));
    const was = { ...body.position };
    const ahead = { ...body.forward };
    for (let i = 0; i < 10; i++) r.tick(FRAME);
    expect(apart(body.position, was)).toBeLessThan(1e-9);
    crash();
    // The traffic heard it as well.
    expect(told).toEqual(['crash']);
    let top = 0;
    let early = 0;
    for (let t = FRAME; t < 2; t += FRAME) {
      r.tick(FRAME);
      const wheels = height(body.position) - body.half.y;
      top = Math.max(top, wheels);
      if (t < 0.17) early = wheels;
      // Whoever sits on its roof goes with it.
      expect(apart(r.roof({ x: 0, y: 0, z: 0 }), body.position)).toBeCloseTo(body.half.y, 6);
      expect(Math.abs(dot(body.up, body.forward))).toBeLessThan(1e-9);
    }
    // Clear of a car that is a metre and a half high before that is in there, and not away for long.
    expect(early).toBeGreaterThan(1.4);
    expect(top).toBeLessThan(3.5);
    expect(apart(body.position, was)).toBeLessThan(1e-9);
    expect(dot(body.forward, ahead)).toBeCloseTo(1, 9);
  });

  it('is no later for it where it is going', () => {
    const road = Array.from({ length: 9 }, (_, i): Point2 => [i * 10, 5]);
    const time = (hit: boolean): number => {
      const { r, crash } = ride({ x: 1.3, y: 1.6, z: 5.5 });
      r.drive(road, 9);
      let t = 0;
      for (; !r.arrived && t < 60; t += FRAME) {
        r.tick(FRAME);
        if (hit && Math.abs(t - 3) < FRAME / 2) crash();
      }
      return t;
    };
    expect(time(true)).toBe(time(false));
  });
});
