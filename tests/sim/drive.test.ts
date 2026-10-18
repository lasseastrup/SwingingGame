/**
 * Driving (DESIGN §3.10), on the open ground: the stick drives the car up to its top speed and
 * lets it coast to a stop, a gentle turn grips, a hard one drifts round nose first and charges a
 * mini-turbo that fires when the nose comes round, and the stick behind turns the car about.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { Simulation } from '../../src/sim/simulation';
import { localToChart } from '../../src/world/chart';
import { at, axes, openWorld } from './helpers';

const DEG = Math.PI / 180;
/** Cruising speed for the turning tests: top speed, as after a straight (m/s). */
const CRUISE = 21;

/** The planet-local direction `angle` (rad from east, + toward north) at chart (x, z). */
function chartDir(x: number, z: number, angle: number): THREE.Vector3 {
  const { east, south } = axes(x, z);
  return east.clone().multiplyScalar(Math.cos(angle)).addScaledVector(south, -Math.sin(angle));
}

/** A car on the open ground at chart (0, 0), facing east, at `speed` (m/s). */
function car(speed = 0): Simulation {
  const heading = chartDir(0, 0, 0);
  const sim = new Simulation(openWorld(), { spawn: { position: at(0, 1, 0), heading } });
  sim.setControls('stick');
  sim.player.v.x = heading.x * speed;
  sim.player.v.y = heading.y * speed;
  sim.player.v.z = heading.z * speed;
  return sim;
}

/** Chart angle (deg from east, + toward north) of a planet-local direction at the car. */
function chartAngle(sim: Simulation, d: { x: number; y: number; z: number }): number {
  const p = sim.player.p;
  const a = localToChart(p.x, p.y, p.z, new THREE.Vector3());
  const b = localToChart(p.x + d.x * 0.01, p.y + d.y * 0.01, p.z + d.z * 0.01, new THREE.Vector3());
  return Math.atan2(-(b.z - a.z), b.x - a.x) / DEG;
}

/** The car's ground speed (m/s). */
function groundSpeed(sim: Simulation): number {
  const { v, up } = sim.player;
  const vu = v.x * up.x + v.y * up.y + v.z * up.z;
  return Math.hypot(v.x - up.x * vu, v.y - up.y * vu, v.z - up.z * vu);
}

/**
 * Run for `seconds`, keeping the events. `stick` is called before each step for the stick's chart
 * angle (null: let go).
 */
function run(sim: Simulation, seconds: number, stick: (() => number | null) | null = null, events: GameEvent[] = []): GameEvent[] {
  const end = sim.time + seconds;
  while (sim.time < end) {
    if (stick) {
      const angle = stick();
      if (angle === null) sim.setStick(null, 0);
      else {
        const p = localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, new THREE.Vector3());
        sim.setStick(chartDir(p.x, p.z, angle * DEG), 1);
      }
    }
    sim.step();
    events.push(...sim.events);
    sim.clearEvents();
  }
  return events;
}

/** The stick held this far to the left of the nose, as a camera that follows the car holds it. */
const besideNose = (sim: Simulation, off: number) => () => chartAngle(sim, sim.player.heading) + off;

describe('driving with the stick (DESIGN §3.10)', () => {
  it('drives up to top speed, and coasts to a stop when the stick is let go', () => {
    const sim = car();
    run(sim, 0.3);
    run(sim, 2, () => 0);
    expect(groundSpeed(sim)).toBeGreaterThan(sim.tuning.driveSpeed - 0.5);
    expect(groundSpeed(sim)).toBeLessThan(sim.tuning.driveSpeed + 0.5);
    expect(sim.snapshot.throttle).toBe(1);
    expect(sim.player.supported).toBe(true);
    run(sim, 2.5, () => null);
    expect(groundSpeed(sim)).toBeLessThan(0.5);
    expect(sim.snapshot.throttle).toBe(0);
  });

  it('turns to where the stick points; a gentle turn grips', () => {
    const sim = car(CRUISE);
    const events = run(sim, 2, () => 35);
    expect(events.some((e) => e.type === 'driftStart')).toBe(false);
    expect(Math.abs(chartAngle(sim, sim.player.heading) - 35)).toBeLessThan(2);
    expect(Math.abs(chartAngle(sim, sim.player.v) - 35)).toBeLessThan(2);
  });

  it('a hard turn drifts round nose first, charges a mini-turbo, and boosts when the nose comes round', () => {
    const sim = car(CRUISE);
    // Hold the stick well to the left of the nose, as a following camera keeps it, for 1.4 s.
    const events: GameEvent[] = [];
    let slide = 0;
    let fastest = 0;
    const left = besideNose(sim, 75);
    run(sim, 1.4, () => {
      slide = Math.max(slide, sim.snapshot.drift);
      fastest = Math.max(fastest, groundSpeed(sim));
      return left();
    }, events);
    const start = events.find((e) => e.type === 'driftStart');
    expect(start && start.type === 'driftStart' && start.side).toBe('left');
    expect(slide).toBeGreaterThan(0.5);
    // A drift is no faster than driving straight.
    expect(fastest).toBeLessThan(sim.tuning.driveSpeed + 0.5);
    expect(events.filter((e) => e.type === 'driftLevel').map((e) => (e.type === 'driftLevel' ? e.level : 0))).toEqual([1, 2]);
    // The nose comes round to the stick: the drift ends, and its orange charge fires.
    const after = run(sim, 0.6, () => chartAngle(sim, sim.player.heading));
    const end = after.find((e) => e.type === 'driftEnd');
    expect(end && end.type === 'driftEnd' && end.level).toBe(2);
    const boost = after.find((e) => e.type === 'boost');
    expect(boost && boost.type === 'boost' && boost.duration).toBe(sim.tuning.miniTurbo[1]);
    expect(groundSpeed(sim)).toBeGreaterThan(sim.tuning.driveSpeed + 3);
    expect(sim.snapshot.drift).toBe(0);
    // Once the boost has run out, the car settles back to its top speed.
    const ahead = chartAngle(sim, sim.player.heading);
    run(sim, 2.5, () => ahead);
    expect(sim.snapshot.boost).toBe(0);
    expect(groundSpeed(sim)).toBeLessThan(sim.tuning.driveSpeed + 0.5);
  });

  it('a short drift ends with no boost; one the other way slides the other way', () => {
    const sim = car(CRUISE);
    const right = besideNose(sim, -75);
    const events = run(sim, 0.3, () => {
      expect(sim.snapshot.drift).toBeLessThanOrEqual(0);
      return right();
    });
    expect(events.some((e) => e.type === 'driftStart' && e.side === 'right')).toBe(true);
    expect(sim.snapshot.drift).toBeLessThan(0);
    const after = run(sim, 0.4, () => chartAngle(sim, sim.player.heading));
    expect(after.some((e) => e.type === 'driftEnd' && e.level === 0)).toBe(true);
    expect(after.some((e) => e.type === 'boost')).toBe(false);
  });

  it('the stick straight behind turns the car about', () => {
    const sim = car(CRUISE);
    run(sim, 3, () => 180);
    expect(Math.abs(Math.abs(chartAngle(sim, sim.player.heading)) - 180)).toBeLessThan(5);
    expect(groundSpeed(sim)).toBeGreaterThan(10);
  });
});
