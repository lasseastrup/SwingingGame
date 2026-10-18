/**
 * Steering through the streets (DESIGN §2.1, §3.3, §4) on the stand-in grid, with the real aim:
 * street steering lines a swing up with the avenue, a held turn takes the next side street round
 * its corner, a hold with no corner near is a swing like any other, and a straightened swing keeps
 * the radius of the line drawn.
 *
 * The stand-in's avenues run east along z = 0, ±150 …, 22 m wide; its streets run south along
 * x = ±50, ±150 …, 14 m wide.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Hand } from '../../src/contracts/game';
import { Simulation } from '../../src/sim/simulation';
import type { Tuning } from '../../src/sim/tuning';
import { localToChart } from '../../src/world/chart';
import { at, axes, makePlayer, openWorld, standIn } from './helpers';

const DEG = Math.PI / 180;

/** A hero in the air at chart (x, h, z), moving at `speed` along the chart direction `angle` (rad from east, + toward north). */
function launch(x: number, h: number, z: number, angle: number, speed: number, tune: Partial<Tuning> = {}): Simulation {
  const { east, south } = axes(x, z);
  const heading = east.clone().multiplyScalar(Math.cos(angle)).addScaledVector(south, -Math.sin(angle));
  const sim = new Simulation(standIn().query, { spawn: { position: at(x, h, z), heading } });
  Object.assign(sim.tuning, tune);
  sim.player.v.x = heading.x * speed;
  sim.player.v.y = heading.y * speed;
  sim.player.v.z = heading.z * speed;
  sim.player.standing = false;
  return sim;
}

/** The hero's chart position and horizontal travel angle (deg from east, + toward north). */
function chartState(sim: Simulation): { x: number; z: number; angle: number } {
  const p = sim.player.p;
  const v = sim.player.v;
  const a = localToChart(p.x, p.y, p.z, new THREE.Vector3());
  const b = localToChart(p.x + v.x * 0.01, p.y + v.y * 0.01, p.z + v.z * 0.01, new THREE.Vector3());
  return { x: a.x, z: a.z, angle: Math.atan2(-(b.z - a.z), b.x - a.x) / DEG };
}

const press = (sim: Simulation, hand: Hand) => sim.pushInput({ hand, kind: 'press', time: sim.inputClockNow() });
const release = (sim: Simulation, hand: Hand) => sim.pushInput({ hand, kind: 'release', time: sim.inputClockNow() });

/** Alternate hands, `hold` seconds each with a short gap, for `seconds`. */
function alternate(sim: Simulation, seconds: number, hold: number): void {
  let held: Hand | null = null;
  let side: Hand = 'right';
  let next = 0;
  const end = sim.time + seconds;
  while (sim.time < end) {
    if (held && sim.time >= next) {
      release(sim, held);
      held = null;
      next = sim.time + 0.15;
    } else if (!held && sim.time >= next) {
      side = side === 'left' ? 'right' : 'left';
      held = side;
      press(sim, held);
      next = sim.time + hold;
    }
    sim.step();
    sim.clearEvents();
  }
  if (held) release(sim, held);
}

describe('street steering (DESIGN §3.3)', () => {
  it('lines a swing up with the avenue it is in', () => {
    // 15° off the avenue at z = 0, toward its south side, alternating hands, for as long as it
    // takes to drift halfway to the facade (left alone, the facade would line the hero up).
    const steered = launch(-560, 25, 0, -15 * DEG, 22);
    alternate(steered, 1.4, 0.6);
    const free = launch(-560, 25, 0, -15 * DEG, 22, { streetSteer: 0 });
    alternate(free, 1.4, 0.6);
    expect(Math.abs(chartState(steered).angle)).toBeLessThan(5);
    expect(Math.abs(chartState(steered).z)).toBeLessThan(11);
    expect(Math.abs(chartState(free).angle)).toBeGreaterThan(10);
  });
});

describe('hold to turn (DESIGN §2.1, §4)', () => {
  it('takes the next street on the held side round its corner, coming out down its middle', () => {
    // East along the avenue at z = 0, the street at x = 50 coming up; hold left (north) 30 m short.
    const sim = launch(-5, 22, 0, 0, 22);
    let held = false;
    let facing = false;
    for (let i = 0; i < 6 * 120 && !facing; i++) {
      const s = chartState(sim);
      if (!held && s.x >= 20) {
        press(sim, 'left');
        held = true;
      }
      if (held && s.angle > 75) {
        facing = true;
        release(sim, 'left');
      }
      sim.step();
      sim.clearEvents();
    }
    expect(facing).toBe(true);
    alternate(sim, 1.5, 0.6);
    const s = chartState(sim);
    expect(Math.abs(s.angle - 90)).toBeLessThan(15);
    expect(Math.abs(s.x - 50)).toBeLessThan(7);
    expect(s.z).toBeLessThan(-30);
  });

  it('a hold with no corner near is a swing like any other: it rises into the release window', () => {
    // Just past the street at x = 50, the next is 100 m on: long enough a swing to reach the window.
    const sim = launch(55, 22, 0, 0, 20);
    press(sim, 'right');
    let boost = -1;
    for (let i = 0; i < 2.5 * 120 && boost < 0; i++) {
      const s = sim.snapshot;
      const held = sim.time > sim.tuning.turnDelay + 0.1;
      if (held && s.right.phase === 'attached' && s.swingAngle > ((sim.tuning.perfectMin + sim.tuning.perfectMax) / 2) * DEG) release(sim, 'right');
      sim.step();
      for (const e of sim.events) if (e.type === 'lineReleased') boost = e.boost;
      sim.clearEvents();
    }
    expect(boost).toBeGreaterThan(0);
  });
});

describe('straight swings keep their radius (tuning: pivotLift)', () => {
  it('swings from a pivot over the line of travel as far from the hero as the anchor', () => {
    // An anchor right beside the hero: shifted sideways alone, the pivot was nearly overhead.
    const { player, targets } = makePlayer(openWorld());
    const p = at(0, 20, 0);
    const { east, south, up } = axes(0, 0);
    player.spawn(p, east);
    player.standing = false;
    player.v.x = east.x * 25;
    player.v.y = east.y * 25;
    player.v.z = east.z * 25;
    const anchor = p.clone().addScaledVector(east, 3).addScaledVector(south, -10).addScaledVector(up, 7);
    targets.set('left', anchor);
    player.press('left', player.time);
    for (let i = 0; i < 30 && !player.rope('left').attached; i++) player.step(1 / 120);
    const rope = player.rope('left');
    expect(rope.attached).toBe(true);
    const pivot = new THREE.Vector3(rope.pivot.x, rope.pivot.y, rope.pivot.z);
    const hero = new THREE.Vector3(player.p.x, player.p.y, player.p.z);
    const a = new THREE.Vector3(rope.anchor.x, rope.anchor.y, rope.anchor.z);
    expect(pivot.distanceTo(hero)).toBeCloseTo(a.distanceTo(hero), 1);
    // And over the line of travel, not off to the anchor's side.
    expect(Math.abs(pivot.clone().sub(hero).dot(south))).toBeLessThan(0.5);
  });
});
