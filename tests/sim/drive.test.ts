/**
 * Driving (DESIGN §3.10): the stick drives the car up to its top speed and lets it coast to a stop; it
 * goes where its nose points, round a corner in a car's length or two and about on the spot; it slides
 * for who holds SLAP in a turn and for nobody else; and what it meets at the roadside, a house, a tree
 * or a parked car, does not take it out of its driver's hands.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import type { WorldQuery } from '../../src/contracts/world';
import { Simulation } from '../../src/sim/simulation';
import { Bodies, LivingWorld } from '../../src/world/bodies';
import { chartToLocal, localToChart } from '../../src/world/chart';
import { trunkColliders } from '../../src/world/roads/index';
import { at, axes, openWorld } from './helpers';

const DEG = Math.PI / 180;
/** Cruising speed for the turning tests: top speed, as after a straight (m/s). */
const CRUISE = 21;

/** The planet-local direction `angle` (rad from east, + toward north) at chart (x, z). */
function chartDir(x: number, z: number, angle: number): THREE.Vector3 {
  const { east, south } = axes(x, z);
  return east.clone().multiplyScalar(Math.cos(angle)).addScaledVector(south, -Math.sin(angle));
}

/** A car on the open ground at chart (x, z), facing east or `angle` (deg) to the left of it, at `speed` (m/s). */
function car(speed = 0, world: WorldQuery = openWorld(), x = 0, z = 0, angle = 0): Simulation {
  const heading = chartDir(x, z, angle * DEG);
  const sim = new Simulation(world, { spawn: { position: at(x, 1, z), heading } });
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

/** The shorter way round from one angle to another (deg). */
const apart = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/** How far the car goes sideways: the angle between its nose and its travel (deg). */
const slip = (sim: Simulation) => apart(chartAngle(sim, sim.player.heading), chartAngle(sim, sim.player.v));

/** What happened to it, but for the wheels turning and its having been put there. */
const quiet = (events: GameEvent[]) => events.map((e) => e.type).filter((t) => t !== 'footstep' && t !== 'respawned');

const chartOf = (sim: Simulation) => localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, new THREE.Vector3());

/** A house of these chart metres, 20 m tall. */
function house(x0: number, x1: number, z0: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, 24, z1 - z0, 6, 1, 6);
  g.translate((x0 + x1) / 2, 8, (z0 + z1) / 2);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    chartToLocal(v.x, v.y, v.z, v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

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

  it('goes where its nose points, and never slides or shoots off by itself, wherever the stick is', () => {
    for (let off = -180; off <= 180; off += 15) {
      const sim = car(CRUISE);
      let worst = 0;
      const events = run(sim, 0.05, besideNose(sim, off));
      run(sim, 1.5, () => {
        worst = Math.max(worst, groundSpeed(sim) > 3 ? slip(sim) : 0);
        expect(sim.snapshot.drift).toBe(0);
        return chartAngle(sim, sim.player.heading) + off;
      }, events);
      expect(quiet(events), `${off}`).toEqual([]);
      expect(worst, `${off}`).toBeLessThan(12);
      expect(groundSpeed(sim)).toBeLessThan(sim.tuning.driveSpeed + 0.5);
    }
  });

  it('takes a corner at full speed in the width of a street, and then goes straight on', () => {
    const sim = car(CRUISE);
    let there = 0;
    const start = sim.time;
    run(sim, 1.6, () => {
      if (!there && apart(chartAngle(sim, sim.player.heading), 90) < 8) there = sim.time - start;
      return 90;
    });
    // It braked into it and is up to speed again.
    expect(there).toBeGreaterThan(0.4);
    expect(there).toBeLessThan(0.8);
    expect(chartOf(sim).x).toBeLessThan(8);
    expect(apart(chartAngle(sim, sim.player.v), 90)).toBeLessThan(1);
    expect(groundSpeed(sim)).toBeGreaterThan(sim.tuning.driveSpeed - 1);
  });

  it('SLAP held in a turn drifts round nose first, charges a mini-turbo, and boosts when the nose comes round', () => {
    const sim = car(CRUISE);
    sim.player.slapPress();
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

  it('a drift is over with SLAP, and what it charged fires there and then', () => {
    const sim = car(CRUISE);
    sim.player.slapPress();
    run(sim, 1, besideNose(sim, 75));
    expect(sim.snapshot.drift).toBeGreaterThan(0.5);
    sim.player.slapRelease();
    const events = run(sim, 0.05, besideNose(sim, 75));
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['driftEnd', 'boost']));
    expect(sim.snapshot.drift).toBe(0);
    // And from there on it goes where its nose points again.
    run(sim, 0.25, besideNose(sim, 20));
    expect(slip(sim)).toBeLessThan(6);
  });

  it('an arm that is out already, for high fives, starts no drift, however one weaves; and a press is good for one', () => {
    const sim = car(CRUISE);
    sim.player.slapPress();
    const events = run(sim, 0.6, () => chartAngle(sim, sim.player.heading));
    for (const off of [75, -75, 50, -90, 120]) run(sim, 0.5, besideNose(sim, off), events);
    expect(quiet(events).filter((t) => t !== 'slap')).toEqual([]);
    // Pressed in the turn it is one; and when that is over, the same press is not another.
    sim.player.slapRelease();
    sim.player.slapPress();
    const again = run(sim, 0.7, besideNose(sim, 75));
    run(sim, 0.8, () => chartAngle(sim, sim.player.heading), again);
    run(sim, 0.7, besideNose(sim, -75), again);
    expect(again.filter((e) => e.type === 'driftStart')).toHaveLength(1);
    expect(again.filter((e) => e.type === 'driftEnd')).toHaveLength(1);
  });

  it('a short drift ends with no boost; one the other way slides the other way', () => {
    const sim = car(CRUISE);
    sim.player.slapPress();
    const right = besideNose(sim, -75);
    const events = run(sim, 0.3, () => {
      expect(sim.snapshot.drift).toBeLessThanOrEqual(0);
      return right();
    });
    expect(events.some((e) => e.type === 'driftStart' && e.side === 'right')).toBe(true);
    expect(sim.snapshot.drift).toBeLessThan(0);
    sim.player.slapRelease();
    const after = run(sim, 0.4, () => chartAngle(sim, sim.player.heading));
    expect(after.some((e) => e.type === 'driftEnd' && e.level === 0)).toBe(true);
    expect(after.some((e) => e.type === 'boost')).toBe(false);
  });

  it('the stick straight behind turns the car about, in no more than a street', () => {
    const sim = car(CRUISE);
    let there = 0, widest = 0;
    const start = sim.time;
    run(sim, 3, () => {
      if (!there && apart(chartAngle(sim, sim.player.heading), 180) < 8) there = sim.time - start;
      widest = Math.max(widest, Math.abs(chartOf(sim).z));
      return 180;
    });
    expect(there).toBeGreaterThan(0.4);
    expect(there).toBeLessThan(1.2);
    expect(widest).toBeLessThan(8);
    expect(apart(chartAngle(sim, sim.player.heading), 180)).toBeLessThan(2);
    expect(groundSpeed(sim)).toBeGreaterThan(sim.tuning.driveSpeed - 1);
  });
});

describe('at the roadside', () => {
  // A row of houses along the north side of the road: their fronts at z = −6, facing south.
  const street = openWorld([house(-40, 200, -26, -6)]);

  it('a house met askew turns the car along it, still on the road and nearly as fast', () => {
    for (const angle of [15, 30, 45, 60]) {
      const sim = car(CRUISE, street, 0, 0, angle);
      let slowest = Infinity;
      // The thumb still points where the car went, a little less than at the wall.
      const events = run(sim, 2.6, () => {
        slowest = Math.min(slowest, groundSpeed(sim));
        return angle * 0.6;
      });
      expect(quiet(events), `${angle}`).toEqual([]);
      expect(sim.player.supported).toBe(true);
      expect(apart(chartAngle(sim, sim.player.heading), 0), `${angle}`).toBeLessThan(6);
      expect(slowest, `${angle}`).toBeGreaterThan(CRUISE * (angle < 40 ? 0.85 : 0.6));
      expect(groundSpeed(sim)).toBeGreaterThan(CRUISE - 1);
    }
  });

  it('a house driven at is a road up, as ever', () => {
    const sim = car(CRUISE, street, 0, 0, 90);
    const events = run(sim, 0.7, () => 90);
    expect(quiet(events)[0]).toBe('wallrunStart');
    expect(sim.snapshot.mode).toBe('wallrun');
    expect(sim.player.v.x * sim.player.up.x + sim.player.v.y * sim.player.up.y + sim.player.v.z * sim.player.up.z).toBeGreaterThan(5);
  });

  it('a tree stops nobody: the car goes round its trunk, on the side it is on, and on', () => {
    const trees = openWorld([trunkColliders([{ x: 14, z: 0, rotation: 0.4, scale: 1, tint: 0.5 }])]);
    for (let z = -1; z <= 1.01; z += 0.1) {
      const sim = car(CRUISE, trees, 0, z);
      let slowest = Infinity;
      const events = run(sim, 1.3, () => {
        slowest = Math.min(slowest, groundSpeed(sim));
        return 0;
      });
      const tag = `${z.toFixed(1)}`;
      expect(quiet(events), tag).toEqual([]);
      expect(chartOf(sim).x, tag).toBeGreaterThan(24);
      expect(slowest, tag).toBeGreaterThan(CRUISE * 0.85);
      // It is still in its lane, and on the side it came on.
      const end = chartOf(sim).z;
      expect(Math.abs(end - z), tag).toBeLessThan(1.4);
      if (Math.abs(z) > 0.25) expect(Math.sign(end), tag).toBe(Math.sign(z));
      expect(apart(chartAngle(sim, sim.player.v), 0), tag).toBeLessThan(3);
    }
  });

  it('a parked car run into gives, and the one that did it stays on its wheels', () => {
    const bodies = new Bodies();
    const world = new LivingWorld(openWorld(), bodies);
    const parked = bodies.add('vehicle');
    const { east, south, up } = axes(12, 0);
    Object.assign(parked, { position: { ...at(12, 0.8, 0) }, forward: { ...south }, up: { ...up }, right: { ...east }, half: { x: 1, y: 0.8, z: 2.2 }, active: true });
    const sim = car(CRUISE, world);
    const events = run(sim, 0.45, () => 0);
    expect(sim.player.supported).toBe(true);
    let back = 0;
    run(sim, 0.5, () => {
      const v = sim.player.v;
      back = Math.max(back, -(v.x * east.x + v.y * east.y + v.z * east.z));
      return 0;
    }, events);
    expect(quiet(events).filter((t) => t === 'stumble')).toEqual([]);
    // Thrown back a little, as a bump throws one; not across the street.
    expect(back).toBeLessThan(4);
    expect(chartOf(sim).x).toBeGreaterThan(6);
  });
});
