import { describe, expect, it } from 'vitest';
import { CITY_LOOP, CITY_LOOP_START, MasherBot, SkilledBot, chartSpawn, courseFromChart, runBot } from '../../src/sim/bots';
import type { Simulation } from '../../src/sim/simulation';
import { DT, at, axes, energy, makePlayer, openWorld, setVelocity, standIn } from './helpers';

describe('lines (DESIGN §3.2)', () => {
  it('never stretch beyond length·(1 + maxStretch), on every step of masher and skilled runs', () => {
    const world = standIn().query;
    let worst = -Infinity;
    let checked = 0;
    const check = (sim: Simulation) => {
      for (const r of [sim.player.left, sim.player.right]) {
        if (!r.attached || r.elastic) continue;
        const p = sim.player.p;
        const d = Math.hypot(p.x - r.pivot.x, p.y - r.pivot.y, p.z - r.pivot.z);
        worst = Math.max(worst, d - r.length * (1 + sim.tuning.maxStretch));
        checked++;
      }
    };
    const spawn = chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]);
    for (const assist of ['relaxed', 'standard', 'pro'] as const) {
      runBot(world, new MasherBot({ seed: 3 }), { seconds: 40, assist, spawn, onStep: check });
      runBot(world, new SkilledBot({ course: courseFromChart('loop', CITY_LOOP) }), { seconds: 40, assist, spawn, onStep: check });
    }
    expect(checked).toBeGreaterThan(10000);
    // Collision pushes come after the line's projection; allow a few centimetres for them.
    expect(worst).toBeLessThan(0.05);
  }, 60_000);

  it('reel in when the chosen length is shorter than the distance, building up to the reel speed', () => {
    const { player, targets, tuning } = makePlayer(openWorld(), { pivotShift: 0, liftOffReel: 0.5 });
    // Hero on the ground, anchor 40 m up and 10 m ahead: lift-off reels to half the distance.
    const { east } = axes(0, 0);
    player.spawn(at(0, 1, 0), east);
    targets.set('right', at(10, 40, 0));
    player.press('right', 0);
    const rates: number[] = [];
    let first = 0;
    for (let i = 0; i < 90; i++) {
      player.step(DT);
      if (!player.right.attached) continue;
      if (rates.length === 0) first = player.right.length;
      rates.push(player.right.reelRate);
    }
    expect(rates.length).toBeGreaterThan(30);
    // The reel builds up at reelAccel (no yank), and runs at the reel speed once built up.
    expect(rates[0]).toBeLessThan(tuning.reelAccel * DT * 1.5);
    expect(Math.max(...rates)).toBeCloseTo(tuning.reelSpeed, 6);
    expect(player.right.targetLength).toBeLessThan(first * 0.5 + 1);
  });

  it('cap the length so the bottom of the arc clears the ground (§3.3)', () => {
    const { player, targets, tuning } = makePlayer(openWorld(), { pivotShift: 0, clearance: 2.5 });
    const { east } = axes(0, 0);
    player.spawn(at(0, 30, 0), east);
    // An anchor only 20 m up, 30 m away: the line may be at most 17.5 m.
    targets.set('left', at(20, 20, -5));
    player.press('left', 0);
    for (let i = 0; i < 30; i++) player.step(DT);
    expect(player.left.attached).toBe(true);
    expect(player.left.targetLength).toBeCloseTo(20 - tuning.clearance, 1);
  });
});

describe('swing carry', () => {
  /**
   * A line lands on a hero moving at its anchor, rising or falling (gravity off, so the speed should
   * not change at all): the speed toward the anchor before, half way through the carry, and after
   * it; the speed before and after; and the largest change of velocity in one step.
   */
  function carry(verticalSpeed: number) {
    const { player, targets, tuning } = makePlayer(openWorld(), { pivotShift: 0, gravity: 0, terminalSpeed: 1e9, pump: 0 });
    const { east, up } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(20).addScaledVector(up, verticalSpeed));
    const anchor = at(25, 70, 0); // with pivotShift 0 the pivot is the anchor
    targets.set('right', anchor);
    const toward = () => {
      const a = anchor;
      const dx = a.x - player.p.x, dy = a.y - player.p.y, dz = a.z - player.p.z;
      const l = Math.hypot(dx, dy, dz);
      return (player.v.x * dx + player.v.y * dy + player.v.z * dz) / l;
    };
    const speed = () => Math.hypot(player.v.x, player.v.y, player.v.z);
    player.press('right', 0);
    let before = 0;
    while (!player.right.attached) {
      before = toward();
      player.step(DT);
    }
    const speedBefore = speed();
    const steps = Math.round((4 * tuning.carryTime + tuning.carryOnset) / DT);
    let half = 0;
    let jolt = 0;
    for (let i = 0; i < steps; i++) {
      const vx = player.v.x, vy = player.v.y, vz = player.v.z;
      player.step(DT);
      jolt = Math.max(jolt, Math.hypot(player.v.x - vx, player.v.y - vy, player.v.z - vz));
      if (i === Math.round(steps / 4)) half = toward();
    }
    return { before, half, after: toward(), speed: [speedBefore, speed()], jolt };
  }

  it('turns the approach into swing speed over a few tenths of a second, keeping the speed', () => {
    const falling = carry(-6);
    expect(falling.before).toBeGreaterThan(5);
    // Gradually: a quarter of the way through, much of the approach is still there; at the end,
    // nearly none, and the speed is what it was.
    expect(falling.half).toBeGreaterThan(falling.before * 0.2);
    expect(Math.abs(falling.after)).toBeLessThan(1);
    expect(falling.speed[1]).toBeCloseTo(falling.speed[0], 1);
    // No step changes the velocity by more than a small fraction of it: a pull, not a yank.
    expect(falling.jolt).toBeLessThan(1.5);
  });

  it('carries less of the approach when the line catches the hero still rising toward it', () => {
    const falling = carry(-6);
    const rising = carry(10);
    expect(rising.before).toBeGreaterThan(5);
    expect(rising.after / rising.before).toBeGreaterThan(falling.after / falling.before);
    expect(rising.speed[1]).toBeCloseTo(rising.speed[0], 1);
  });
});

describe('energy (DESIGN §15.9)', () => {
  /** A swing from an anchor in open air with every assist off and drag on. */
  function swing(speed: number): { rises: number; worstRise: number; steps: number; lost: number } {
    const { player, targets, tuning } = makePlayer(openWorld(), {
      pump: 0,
      attachCarry: 0,
      pivotShift: 0,
      releaseBoost: 0,
      catchMinSpeed: 1e9, // no soft catch: its spring stores energy that is not in ½v² + g·r
      airSteer: 0,
    });
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(speed));
    targets.set('right', at(20, 70, 6));
    player.press('right', 0);
    let last = Infinity;
    let first = 0;
    let rises = 0;
    let worstRise = 0;
    let steps = 0;
    for (let i = 0; i < 600; i++) {
      player.step(DT);
      if (!player.right.attached || player.right.length > player.right.targetLength) continue; // reel-in is a motor
      const e = energy(player.p, player.v, tuning.gravity);
      if (steps === 0) first = e;
      if (e > last + 1e-7) {
        rises++;
        worstRise = Math.max(worstRise, e - last);
      }
      last = e;
      steps++;
    }
    return { rises, worstRise, steps, lost: first - last };
  }

  it('never rises during a swing from rest', () => {
    const r = swing(0);
    expect(r.steps).toBeGreaterThan(400);
    expect(r.worstRise).toBe(0);
    expect(r.rises).toBe(0);
    expect(r.lost).toBeGreaterThan(0);
  });

  it('never rises during a fast swing', () => {
    const r = swing(25);
    expect(r.steps).toBeGreaterThan(400);
    expect(r.rises).toBe(0);
    expect(r.lost).toBeGreaterThan(0);
  });

  /** Swing energy (measured from the bottom of the arc) kept after `seconds`, drag off too. */
  function kept(seconds: number, speed: number): number {
    const { player, targets, tuning } = makePlayer(openWorld(), {
      pump: 0,
      attachCarry: 0,
      pivotShift: 0,
      releaseBoost: 0,
      catchMinSpeed: 1e9,
      airSteer: 0,
      terminalSpeed: 1e12,
    });
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(speed));
    targets.set('right', at(20, 70, 6));
    player.press('right', 0);
    let first = NaN;
    let last = NaN;
    for (let i = 0; i < seconds * 120; i++) {
      player.step(DT);
      const r = player.right;
      if (!r.attached || r.length > r.targetLength) continue;
      last = energy(player.p, player.v, tuning.gravity);
      if (Number.isNaN(first)) first = last;
    }
    const r = player.right;
    const bottom = tuning.gravity * (Math.hypot(r.pivot.x, r.pivot.y, r.pivot.z) - r.length);
    return (last - bottom) / (first - bottom);
  }

  // M5 review: the guard used to charge for the height the projection gives back, which the free
  // step had just lost drifting outward along the line, and doubled the damping (89% kept over 5 s,
  // 26% over a minute from 25 m/s).
  it('loses only the integrator’s own few percent: a plain swing keeps 95% over 5 s, half over a minute', () => {
    expect(kept(5, 0)).toBeGreaterThan(0.95);
    expect(kept(60, 25)).toBeGreaterThan(0.5);
  });
});
