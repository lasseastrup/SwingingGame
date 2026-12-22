/** The small world at the end of the story is one a car can drive on, all the way round. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, newInputFrame } from '../../src/contracts/game';
import { newGroundSample, newRayHit } from '../../src/contracts/world';
import { SimAdapter } from '../../src/app/sim';
import { addScaled, dot, len, normalize, scale, v3 } from '../../src/sim/vec';
import { RoundWorld, Underfoot, type Relief } from '../../src/world/roundWorld';
import { cityOf } from './theatre';

const FRAME = { right: v3(1, 0, 0), up: v3(0, 1, 0), ahead: v3(0, 0, 1) };
/** A bump at the pole it looks from, and some rolling country. */
const bumpy: Relief = (x, y, z) => 1 + 0.02 * Math.exp((z - 1) * 60) + 0.004 * Math.sin(x * 9) * Math.sin(y * 7);

describe('a round world', () => {
  const world = new RoundWorld(60, bumpy, FRAME);

  it('has its ground where a ray finds it', () => {
    const hit = newRayHit();
    const ground = newGroundSample();
    for (let i = 0; i < 200; i++) {
      const u = v3(Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.9 + 1));
      normalize(u, u);
      const from = scale(v3(), u, 80 + (i % 7) * 40);
      expect(world.raycast(from, scale(v3(), u, -1), 400, hit)).toBe(true);
      world.groundAt(from, ground);
      expect(len(hit.point)).toBeCloseTo(ground.radius, 2);
      expect(len(ground.normal)).toBeCloseTo(1, 6);
      expect(dot(ground.normal, u)).toBeGreaterThan(0.8);
    }
  });

  it('is missed by a ray that goes past it or away from it', () => {
    const hit = newRayHit();
    expect(world.raycast(v3(0, 0, 200), v3(0, 0, 1), 1000, hit)).toBe(false);
    expect(world.raycast(v3(75, 0, 200), v3(0, 0, -1), 1000, hit)).toBe(false);
    expect(world.raycast(v3(0, 0, 200), v3(0, 0, -1), 100, hit)).toBe(false);
  });

  it('leans where the ground does', () => {
    const slope = new RoundWorld(60, (_x, y) => 1 + 0.1 * y, FRAME);
    const ground = newGroundSample();
    slope.groundAt(v3(60, 0, 0), ground);
    // Higher towards +y, so the way out of it leans to -y, by the slope.
    expect(ground.normal.y / ground.normal.x).toBeCloseTo(-0.1, 2);
  });

  it('can be driven round without coming off it', () => {
    const query = new Underfoot(cityOf().query);
    query.go(world);
    const sim = new SimAdapter(query, { position: v3(0, 62, 0), heading: v3(0, 0, 1) }, DEFAULT_SETTINGS);
    sim.setControls('stick');
    sim.setGravity(0.42);
    const input = newInputFrame();
    let now = 1000;
    let highest = 0;
    let way = 0;
    const last = v3();
    for (let i = 0; i < 60 * 60; i++) {
      now += 1000 / 60;
      // Never faster than the mission lets it go: a good deal faster and it would be in orbit.
      const speed = len(sim.current.velocity);
      input.stick.x = 0;
      input.stick.y = speed < 12 ? 1 : 0;
      Object.assign(last, sim.current.position);
      sim.advance(input, 1 / 60, now);
      way += len(addScaled(last, last, sim.current.position, -1));
      highest = Math.max(highest, i > 60 ? sim.current.altitude : 0);
    }
    expect(way).toBeGreaterThan(2 * Math.PI * 60);
    expect(highest).toBeLessThan(3);
  });
});

describe('what is under the wheels', () => {
  it('is the city, streets and all, unless one is somewhere else', () => {
    const home = cityOf().query;
    const q = new Underfoot(home);
    const ground = newGroundSample();
    expect(q.away).toBe(false);
    expect(q.groundAt(v3(0, 701, 0), ground).radius).toBeCloseTo(700, 0);
    q.go(new RoundWorld(60, () => 1, FRAME));
    expect(q.away).toBe(true);
    expect(q.groundAt(v3(0, 701, 0), ground).radius).toBeCloseTo(60, 6);
    expect(q.anchorFeaturesNear(v3(0, 60, 0), 100, [])).toBe(0);
    expect(q.streetAt?.(v3(0, 60, 0), v3(1, 0, 0), {} as never) ?? false).toBe(false);
    q.go(null);
    expect(q.away).toBe(false);
  });
});
