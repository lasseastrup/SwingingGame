/**
 * The stick and the action button (DESIGN §2.4), on the stand-in grid with the real aim: the stick
 * runs the hero on the ground and stops them when let go, a tap of the button jumps and a hold
 * swings, the line goes to the side the stick points to (taking turns when it points ahead), and
 * the stick turns a swing, taking a side street round its corner.
 *
 * The stand-in's avenues run east along z = 0, ±150 …, 22 m wide; its streets run south along
 * x = ±50, ±150 …, 14 m wide.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent, Hand } from '../../src/contracts/game';
import { Simulation } from '../../src/sim/simulation';
import { localToChart } from '../../src/world/chart';
import { at, axes, standIn } from './helpers';

const DEG = Math.PI / 180;

/** The planet-local direction `angle` (rad from east, + toward north) at chart (x, z). */
function chartDir(x: number, z: number, angle: number): THREE.Vector3 {
  const { east, south } = axes(x, z);
  return east.clone().multiplyScalar(Math.cos(angle)).addScaledVector(south, -Math.sin(angle));
}

/** A stick-scheme simulation with the hero at chart (x, h, z), moving at `speed` along `angle`. */
function launch(x: number, h: number, z: number, angle: number, speed: number): Simulation {
  const heading = chartDir(x, z, angle);
  const sim = new Simulation(standIn().query, { spawn: { position: at(x, h, z), heading } });
  sim.setControls('stick');
  sim.player.v.x = heading.x * speed;
  sim.player.v.y = heading.y * speed;
  sim.player.v.z = heading.z * speed;
  return sim;
}

/** The hero's chart position and horizontal travel angle (deg from east, + toward north). */
function chartState(sim: Simulation): { x: number; z: number; angle: number; speed: number } {
  const p = sim.player.p;
  const v = sim.player.v;
  const a = localToChart(p.x, p.y, p.z, new THREE.Vector3());
  const b = localToChart(p.x + v.x * 0.01, p.y + v.y * 0.01, p.z + v.z * 0.01, new THREE.Vector3());
  return { x: a.x, z: a.z, angle: Math.atan2(-(b.z - a.z), b.x - a.x) / DEG, speed: Math.hypot(b.x - a.x, b.z - a.z) * 100 };
}

/** Run for `seconds`, keeping the events. */
function run(sim: Simulation, seconds: number, events: GameEvent[] = []): GameEvent[] {
  const end = sim.time + seconds;
  while (sim.time < end) {
    sim.step();
    events.push(...sim.events);
    sim.clearEvents();
  }
  return events;
}

const press = (sim: Simulation) => sim.pushAction({ kind: 'press', time: sim.inputClockNow() });
const release = (sim: Simulation) => sim.pushAction({ kind: 'release', time: sim.inputClockNow() });
const fired = (events: GameEvent[]): Hand[] => events.flatMap((e) => (e.type === 'lineFired' ? [e.hand] : []));

describe('the stick on the ground (DESIGN §2.4)', () => {
  it('drives the car the way it points, as fast as it is pushed, and stops it when let go', () => {
    // On the avenue at z = 0, facing east; the stick points north (the cross street at x = −550).
    const sim = launch(-550, 1, 0, 0, 0);
    run(sim, 0.5);
    expect(sim.player.supported).toBe(true);
    sim.setStick(chartDir(-550, 0, 90 * DEG), 1);
    run(sim, 2.5);
    let s = chartState(sim);
    expect(Math.abs(s.angle - 90)).toBeLessThan(3);
    expect(s.speed).toBeGreaterThan(sim.tuning.driveSpeed - 0.5);
    // Half way: about half as fast.
    sim.setStick(chartDir(-550, 0, 90 * DEG), 0.5);
    run(sim, 1.5);
    s = chartState(sim);
    expect(s.speed).toBeLessThan(0.6 * sim.tuning.driveSpeed);
    sim.setStick(null, 0);
    run(sim, 1.5);
    expect(chartState(sim).speed).toBeLessThan(0.5);
    expect(sim.player.supported).toBe(true);
  });

  it('a tap of the button jumps; a hold swings from the ground', () => {
    const tap = launch(-560, 1, 0, 0, 0);
    run(tap, 0.5);
    press(tap);
    const tapEvents = run(tap, 0.08);
    release(tap);
    let top = 0;
    for (let i = 0; i < 120; i++) {
      tapEvents.push(...run(tap, 1 / 120));
      top = Math.max(top, tap.extras.altitude);
    }
    expect(tapEvents.some((e) => e.type === 'leap')).toBe(true);
    expect(fired(tapEvents)).toEqual([]);
    expect(top).toBeGreaterThan(tap.tuning.standHeight + 1);
    expect(tap.player.supported).toBe(true);

    const hold = launch(-560, 1, 0, 0, 0);
    run(hold, 0.5);
    press(hold);
    const holdEvents = run(hold, 1);
    expect(fired(holdEvents).length).toBe(1);
    expect(holdEvents.some((e) => e.type === 'lineAttached')).toBe(true);
    expect(hold.extras.altitude).toBeGreaterThan(4);
  });
});

describe('the action button in the air (DESIGN §2.4)', () => {
  it('gives the line to the side the stick points to, and takes turns when it points ahead', () => {
    // (From the middle of a block: at a crossing there may be nothing on one of the sides.)
    const pressFor = (stickAngle: number | null, presses = 1): Hand[] => {
      const sim = launch(-640, 25, 0, 0, 20);
      if (stickAngle !== null) sim.setStick(chartDir(-640, 0, stickAngle), 1);
      const events: GameEvent[] = [];
      for (let i = 0; i < presses; i++) {
        press(sim);
        run(sim, 0.4, events);
        release(sim);
        run(sim, 0.2, events);
      }
      return fired(events);
    };
    expect(pressFor(60 * DEG)).toEqual(['left']);
    expect(pressFor(-60 * DEG)).toEqual(['right']);
    const ahead = pressFor(0, 2);
    expect(ahead.length).toBe(2);
    expect(ahead[0]).not.toBe(ahead[1]);
    const centred = pressFor(null, 2);
    expect(centred[0]).not.toBe(centred[1]);
  });

  it('a tap zips, as a hand’s does', () => {
    const sim = launch(-560, 25, 0, 0, 20);
    press(sim);
    const events = run(sim, 0.06);
    release(sim);
    run(sim, 0.3, events);
    expect(events.some((e) => e.type === 'zip')).toBe(true);
  });
});

describe('the stick in the air (DESIGN §2.4)', () => {
  it('nudges the flight and takes no speed from it: a car in the air has nothing to push against', () => {
    // Half a second of flight with the stick square to the travel, at a hop's speed and a swing's, next to
    // the same flight with the thumb off it.
    const flight = (speed: number, thumb: boolean) => {
      const sim = launch(-560, 40, 0, 0, speed);
      if (thumb) sim.setStick(chartDir(-560, 0, 90 * DEG), 1);
      run(sim, 0.5);
      return { angle: chartState(sim).angle, speed: Math.hypot(sim.player.v.x, sim.player.v.y, sim.player.v.z) };
    };
    const slow = flight(10, true);
    const fast = flight(30, true);
    expect(slow.angle).toBeGreaterThan(10);
    expect(fast.angle).toBeGreaterThan(4);
    expect(fast.angle).toBeLessThan(9);
    for (const [v, f] of [[10, slow], [30, fast]] as const) expect(f.speed).toBeGreaterThan(flight(v, false).speed - 0.05);
  });

  it('pushes only so far: a long fall with the thumb held over is still a fall', () => {
    const sim = launch(-560, 60, 0, 0, 0);
    sim.setStick(chartDir(-560, 0, 0), 1);
    run(sim, 2.2);
    const s = chartState(sim);
    expect(s.x + 560).toBeGreaterThan(5);
    const v = sim.player.v;
    const up = sim.player.up;
    const climb = v.x * up.x + v.y * up.y + v.z * up.z;
    expect(Math.hypot(v.x - up.x * climb, v.y - up.y * climb, v.z - up.z * climb)).toBeLessThanOrEqual(sim.tuning.airSpeed + 0.1);
  });
});

describe('the stick turns a swing (DESIGN §2.4)', () => {
  it('toward where it points; pointed along the way, it only weaves to the side its line is on', () => {
    const swing = (stickAngle: number): number => {
      const sim = launch(-560, 25, 0, 0, 22);
      sim.setStick(chartDir(-560, 0, stickAngle), 1);
      press(sim);
      run(sim, 0.9);
      release(sim);
      return chartState(sim).angle;
    };
    expect(swing(30 * DEG)).toBeGreaterThan(15);
    expect(swing(-30 * DEG)).toBeLessThan(-15);
    expect(Math.abs(swing(0))).toBeLessThan(14);
  });

  it('pushed toward a side street, takes it round its corner', () => {
    // East along the avenue, the street at x = 50 coming up, 20 m from front to front; the stick points
    // north from 30 m short.
    const sim = launch(-5, 22, 0, 0, 22);
    while (chartState(sim).x < 20) run(sim, 1 / 120);
    sim.setStick(chartDir(20, 0, 90 * DEG), 1);
    press(sim);
    for (let i = 0; i < 4 * 120 && chartState(sim).angle < 75; i++) run(sim, 1 / 120);
    release(sim);
    sim.setStick(chartDir(50, -20, 90 * DEG), 1);
    run(sim, 1.2);
    const s = chartState(sim);
    expect(Math.abs(s.angle - 90)).toBeLessThan(15);
    expect(Math.abs(s.x - 50)).toBeLessThan(10);
    expect(s.z).toBeLessThan(-20);
  });
});
