/**
 * Long fuzz runs (PLAN §4 D: "no state is ever stuck"): ten minutes of simulated time of random
 * input — taps, holds of every length, both hands together, long idle gaps — on the stand-in city,
 * checking every step that the hero is finite, sane, outside the buildings, never passed through
 * a face, and never stuck in place while input is coming in. And ten more of one random thumb on the
 * stick and the other on its button.
 */
import { describe, expect, it } from 'vitest';
import type { AssistLevel, ControlScheme, Hand } from '../../src/contracts/game';
import { newRayHit, newSphereContact } from '../../src/contracts/world';
import { Rng } from '../../src/core/rng';
import { chartSpawn } from '../../src/sim/bots';
import { SIM_DT, Simulation } from '../../src/sim/simulation';
import { standIn } from './helpers';

class RandomHands {
  private readonly rng: Rng;
  private readonly releaseAt = { left: -1, right: -1 };
  private idleUntil = 0;
  constructor(seed: number) {
    this.rng = new Rng(seed);
  }
  act(sim: Simulation): number {
    const t = sim.time;
    let n = 0;
    for (const hand of ['left', 'right'] as Hand[]) {
      if (this.releaseAt[hand] >= 0 && t >= this.releaseAt[hand]) {
        sim.pushInput({ hand, kind: 'release', time: sim.inputClockNow() });
        this.releaseAt[hand] = -1;
        n++;
      }
    }
    if (t < this.idleUntil) return n;
    const r = this.rng.next();
    if (r < 0.004) this.idleUntil = t + this.rng.range(0.5, 4); // a long pause, falling or running
    else if (r < 0.03) {
      const both = this.rng.chance(0.15);
      const first: Hand = this.rng.chance(0.5) ? 'left' : 'right';
      for (const hand of both ? (['left', 'right'] as Hand[]) : [first]) {
        if (this.releaseAt[hand] >= 0 || sim.player.handDown(hand)) continue;
        sim.pushInput({ hand, kind: 'press', time: sim.inputClockNow() + (both && hand !== first ? this.rng.range(0, 0.15) : 0) });
        // Taps, short swings, long holds and very long holds.
        const kind = this.rng.next();
        const hold = kind < 0.25 ? this.rng.range(0.02, 0.2) : kind < 0.75 ? this.rng.range(0.2, 1.5) : this.rng.range(1.5, 5);
        this.releaseAt[hand] = t + hold;
        n++;
      }
    }
    return n;
  }
}

/** The stick thrown about, held and let go; the button tapped, tapped fast, held for a swing or for good. */
class RandomThumbs {
  private readonly rng: Rng;
  private readonly dir = { x: 0, y: 0, z: 0 };
  private turnAt = 0;
  private amount = 0;
  private down = false;
  private changeAt = 0;
  private fast = 0;
  constructor(seed: number) {
    this.rng = new Rng(seed);
  }
  act(sim: Simulation): number {
    const t = sim.time;
    const { rng, dir } = this;
    if (t >= this.turnAt) {
      this.amount = rng.chance(0.2) ? 0 : rng.chance(0.7) ? 1 : rng.next();
      // Any way at all: the part along the ground is what counts.
      dir.x = rng.range(-1, 1);
      dir.y = rng.range(-1, 1);
      dir.z = rng.range(-1, 1);
      this.turnAt = t + (rng.chance(0.3) ? rng.range(0.05, 0.3) : rng.range(0.3, 4));
    }
    sim.setStick(this.amount > 0 ? dir : null, this.amount);
    if (t < this.changeAt) return 0;
    this.down = !this.down;
    sim.pushAction({ kind: this.down ? 'press' : 'release', time: sim.inputClockNow() });
    if (this.fast > 0) {
      this.fast--;
      this.changeAt = t + rng.range(0.02, 0.09);
    } else if (this.down) {
      const kind = rng.next();
      if (kind < 0.08) this.fast = 12;
      this.changeAt = t + (kind < 0.3 ? rng.range(0.01, 0.15) : kind < 0.85 ? rng.range(0.2, 1.8) : rng.range(2, 9));
    } else this.changeAt = t + (rng.chance(0.9) ? rng.range(0.03, 1) : rng.range(1, 5));
    return 1;
  }
}

describe('fuzz', () => {
  const HANDS = ['zip', 'slingshotLaunched', 'wallrunStart', 'stumble', 'landed', 'lineReleased', 'diveStart', 'mode:swinging', 'mode:running', 'mode:wallrun', 'mode:slingshot', 'mode:zipping'];
  const STICK = ['zip', 'wallrunStart', 'wallJump', 'landed', 'leap', 'lineReleased', 'lineFizzled', 'swingLow', 'swingSweet', 'diveStart', 'mode:swinging', 'mode:running', 'mode:airborne', 'mode:wallrun'];
  // The random input is to reach the states worth fuzzing.
  it('ten minutes of random input: no NaN, never inside geometry, no tunnelling, never stuck', () => survives((seed) => new RandomHands(seed), HANDS), 180_000);
  it('ten minutes of random thumbs on the stick and its button: the same', () => survives((seed) => new RandomThumbs(seed), STICK, 'stick'), 180_000);

  function survives(someone: (seed: number) => { act(sim: Simulation): number }, reaches: readonly string[], controls: ControlScheme = 'hands'): void {
    const world = standIn().query;
    const hit = newRayHit();
    const contacts = [newSphereContact(), newSphereContact(), newSphereContact(), newSphereContact()];
    // (The stand-in's town ends 650 m out. A random hand wanders far, a random thumb goes round in circles.)
    const out = controls === 'stick' ? 0.15 : 1;
    const runs: { seed: number; assist: AssistLevel; x: number; z: number }[] = [
      { seed: 1, assist: 'standard', x: 200 * out, z: 0 },
      { seed: 2, assist: 'relaxed', x: 900 * out, z: 150 },
      { seed: 3, assist: 'pro', x: 1600 * out, z: -150 },
      { seed: 4, assist: 'standard', x: 3300 * out, z: 0 },
    ];
    const seconds = 150;
    let totalSteps = 0;
    const seen = new Map<string, number>();

    // The detectors detect: a point inside a building is under a roof and overlaps its walls.
    const inside = sim0Inside();
    expect(world.raycast(inside.above, inside.down, 299.9, hit)).toBe(true);
    expect(hit.surface).toBe('roof');
    const problems: string[] = [];
    const note = (s: string) => {
      if (problems.length < 20) problems.push(s);
    };
    for (const run of runs) {
      const sim = new Simulation(world, { assist: run.assist, spawn: chartSpawn(run.x, run.z) });
      sim.setControls(controls);
      const hands = someone(run.seed);
      const prev = { x: sim.player.p.x, y: sim.player.p.y, z: sim.player.p.z };
      // Stuck: over any 20 s window with input, the hero must cover some ground.
      const windowSteps = Math.round(20 / SIM_DT);
      let windowPath = 0;
      let windowInputs = 0;
      let windowStart = 0;
      for (let i = 0; i < seconds / SIM_DT; i++) {
        windowInputs += hands.act(sim);
        sim.step();
        for (const e of sim.events) seen.set(e.type, (seen.get(e.type) ?? 0) + 1);
        seen.set(`mode:${sim.player.mode}`, (seen.get(`mode:${sim.player.mode}`) ?? 0) + 1);
        sim.clearEvents();
        totalSteps++;
        const p = sim.player.p;
        const v = sim.player.v;
        const tag = `run ${run.seed} t=${sim.time.toFixed(2)} mode=${sim.player.mode}`;
        if (![p.x, p.y, p.z, v.x, v.y, v.z, sim.snapshot.swingAngle, sim.player.flow].every(Number.isFinite)) {
          note(`${tag}: not finite`);
          break;
        }
        const speed = Math.hypot(v.x, v.y, v.z);
        if (speed > 120) note(`${tag}: speed ${speed.toFixed(1)}`);
        // Inside geometry: overlapping a collider by more than a hair after the step's collision.
        const n = world.collideSphere(p, sim.tuning.bodyRadius, contacts);
        if (n > 0 && contacts[0].depth > 0.05) note(`${tag}: overlap ${contacts[0].depth.toFixed(3)}`);
        // Under a roof is inside a building (the stand-in boxes reach the ground).
        const r = Math.hypot(p.x, p.y, p.z);
        const up = { x: p.x / r, y: p.y / r, z: p.z / r };
        const above = { x: p.x + up.x * 300, y: p.y + up.y * 300, z: p.z + up.z * 300 };
        if (world.raycast(above, { x: -up.x, y: -up.y, z: -up.z }, 299.9, hit) && hit.surface !== 'ground') note(`${tag}: inside a building`);
        // Tunnelling: the step's path must not cross a face.
        const dx = p.x - prev.x, dy = p.y - prev.y, dz = p.z - prev.z;
        const step = Math.hypot(dx, dy, dz);
        if (step > 1e-6 && world.raycast(prev, { x: dx / step, y: dy / step, z: dz / step }, step, hit) && hit.surface !== 'ground') {
          if (hit.distance < step - 1e-3) note(`${tag}: path crosses a ${hit.surface} at ${hit.distance.toFixed(3)} of ${step.toFixed(3)} m`);
        }
        // Never under the city ground.
        if (r < 700 + sim.tuning.bodyRadius - 1e-6) note(`${tag}: below ground`);
        windowPath += step;
        prev.x = p.x;
        prev.y = p.y;
        prev.z = p.z;
        if (i - windowStart >= windowSteps) {
          if (windowInputs > 3 && windowPath < 5) note(`${tag}: stuck (moved ${windowPath.toFixed(2)} m in 20 s with ${windowInputs} inputs)`);
          windowStart = i;
          windowPath = 0;
          windowInputs = 0;
        }
      }
    }
    expect(totalSteps * SIM_DT).toBeGreaterThanOrEqual(600);
    expect(problems).toEqual([]);
    for (const type of reaches) expect(seen.get(type) ?? 0, type).toBeGreaterThan(0);
  }

  /** A point in the middle of the stand-in's spawn building, and a ray down onto it from above. */
  function sim0Inside() {
    const p = standIn().spawn.position.clone();
    const up = p.clone().normalize();
    p.addScaledVector(up, -10); // 9 m below the roof: inside the tallest building
    return { above: p.clone().addScaledVector(up, 300), down: up.clone().negate() };
  }
});
