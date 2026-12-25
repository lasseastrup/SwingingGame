/**
 * What a car gets up on to by itself, and what it only touches (DESIGN §3.7): the edge of a roof, a bench, a wall.
 *
 * The things here are plain boxes with their fronts along z = 0, facing south, and the car is out there or just over it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ControlScheme } from '../../src/contracts/game';
import { Simulation } from '../../src/sim/simulation';
import { localToChart } from '../../src/world/chart';
import { at, axes, chartBox as box, openWorld, setVelocity } from './helpers';

const thing = (high: number, deep = 12): THREE.BufferGeometry => box(-9, 9, 0, high, -deep, 0);
/** From over the middle of it to just past where the body would touch its front (m outside it). */
const OUTSIDE = [0.02, 0.1, 0.2, 0.3, 0.35, 0.38, 0.41, 0.44];
const TOPS = [0.7, 1, 1.5, 6, 20];

interface Way {
  /** How far outside the front its middle is, and how high (m). */
  z: number;
  y: number;
  /** Where the thumb points: 1 at it, −1 away from it, 0 nowhere. */
  thumb: number;
  /** Its speed at it and downward (m/s). */
  into?: number;
  down?: number;
  controls?: ControlScheme;
}

function car(things: THREE.BufferGeometry[], { z, y, thumb, into = 0, down = 0, controls = 'stick' }: Way): Simulation {
  const { south, up } = axes(0, z);
  const sim = new Simulation(openWorld(things), { spawn: { position: at(0, y, z), heading: south.clone().negate() } });
  sim.setControls(controls);
  sim.setStick(thumb ? south.clone().multiplyScalar(-thumb) : null, thumb ? 1 : 0);
  if (into || down) {
    sim.player.standing = false;
    setVelocity(sim.player, south.clone().multiplyScalar(-into).addScaledVector(up, -down));
  }
  return sim;
}

const where = ({ player: { p } }: Simulation) => localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });

/** Run it for so long: how fast it ever was, and for how long at a time it was in the air with next to nothing to show for it (s). */
function run(sim: Simulation, seconds: number): { fastest: number; hung: number } {
  let fastest = 0;
  let hung = 0;
  let still = 0;
  let from = where(sim);
  for (const end = sim.time + seconds; sim.time < end; ) {
    sim.step();
    sim.clearEvents();
    const { speed, supported } = sim.snapshot;
    fastest = Math.max(fastest, speed);
    const p = where(sim);
    if (supported || Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z) > 1.2) {
      from = p;
      still = 0;
    } else hung = Math.max(hung, (still += 1 / 120));
  }
  return { fastest, hung };
}
/** What a fall from so high ends with, and a little (m/s). */
const fallOf = (m: number) => Math.sqrt(2 * 20 * m) + 3;

describe('the edge of something (DESIGN §3.7)', () => {
  it('a car that comes down beside it comes down beside it, and does not hang there', () => {
    for (const high of TOPS) {
      for (const z of OUTSIDE) {
        for (const thumb of [0, -1]) {
          const name = `${high} m high, ${z} m outside, thumb ${thumb}`;
          const sim = car([thing(high)], { z, y: high + 2.5, thumb });
          const { fastest, hung } = run(sim, 2.5);
          expect(hung, name).toBeLessThan(0.5);
          expect(fastest, name).toBeLessThan(Math.max(fallOf(high + 2.5), 26));
          expect(sim.snapshot.supported, name).toBe(true);
          expect(where(sim).y, name).toBeLessThan(1.3);
        }
      }
    }
  });

  it('but with the thumb at it it comes down on it, however steep', () => {
    for (const high of TOPS) {
      for (const z of OUTSIDE) {
        for (const [into, down] of [[0, 0], [0, 12], [5, 10], [15, 6]]) {
          const name = `${high} m high, ${z} m outside, at ${into} and ${down} m/s`;
          // (So that its middle is about there when it comes down to the edge.)
          const sim = car([thing(high)], { z: z + into * 0.06, y: high + 0.7 + down * 0.05, thumb: 1, into, down });
          run(sim, 0.6);
          expect(sim.snapshot.supported, name).toBe(true);
          expect(Math.abs(where(sim).y - high - 1), name).toBeLessThan(0.1);
          expect(where(sim).z, name).toBeLessThan(0);
        }
      }
    }
  });

  it('something low in front of it: up on it if the thumb says so, and not for leaning at it', () => {
    for (const controls of ['stick', 'hands'] as const) {
      for (const high of [0.6, 0.8, 1]) {
        for (const z of [0.43, 0.6, 2]) {
          const name = `${controls}, ${high} m high, from ${z} m`;
          const there = car([thing(high)], { z, y: 1, thumb: controls === 'stick' ? 1 : 0, controls });
          const { hung } = run(there, 1.5);
          expect(hung, name).toBeLessThan(0.6);
          if (controls === 'stick') expect(where(there).z, name).toBeLessThan(-0.5);
          const leans = car([thing(high)], { z, y: 1, thumb: 0, into: 0.6, controls: 'stick' });
          run(leans, 1.5);
          expect(leans.snapshot.supported, name).toBe(true);
          expect(where(leans).y, name).toBeLessThan(1.1);
        }
      }
    }
  });

  it('a sill with no room on it, in front of a wall, is part of the wall', () => {
    for (const deep of [0.05, 0.12, 0.25, 0.4]) {
      for (const thumb of [1, 0]) {
        const name = `${deep} m deep, thumb ${thumb}`;
        const sim = car([box(-9, 9, 0, 0.9, -12, 0), box(-9, 9, 0, 14, -12, -deep)], { z: 0.44, y: 1.6, thumb });
        const { hung, fastest } = run(sim, 1.5);
        expect(hung, name).toBeLessThan(0.5);
        expect(fastest, name).toBeLessThan(16);
      }
    }
  });
});

describe('at the foot of a wall (DESIGN §3.7)', () => {
  it('a car that comes down along it stands on its wheels, and drives off', () => {
    for (const z of [0.2, 0.4, 0.45, 0.5]) {
      for (const thumb of [0, 1]) {
        const name = `${z} m from it, thumb ${thumb}`;
        const sim = car([thing(14)], { z, y: 3, thumb, down: 6 });
        run(sim, 0.8);
        // From here on it never leaves the road again.
        for (let i = 0; i < 60; i++) {
          sim.step();
          expect(sim.snapshot.supported, name).toBe(true);
        }
        sim.setStick(axes(0, z).south, 1);
        run(sim, 1);
        expect(where(sim).z, name).toBeGreaterThan(5);
      }
    }
  });
});
