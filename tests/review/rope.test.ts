/**
 * M5 review of the line constraint (DESIGN §3.2): regression tests for the review's findings, each
 * named in its comment. All were fixed in the M5 movement merge.
 */
import { describe, expect, it } from 'vitest';
import { DT, at, axes, energy, makePlayer, openWorld, setVelocity } from '../sim/helpers';

/** Every assist that adds or moves energy off, and no drag: what is left is the line and gravity. */
const BARE = { pump: 0, attachCarry: 0, pivotShift: 0, releaseBoost: 0, airSteer: 0, terminalSpeed: 1e12 };

/**
 * A hero diving past an anchor above at 20 m/s, a little ahead: the line lands with the hero moving
 * away from it fast, which (with the carry off) starts the soft catch. Records per-step energy and
 * the soft-catch starts. (The review's first scenario was a fly-by at 25 m/s; since lines take up
 * their own slack, a fly-by is no catch at all, so the catch is now provoked by a dive.)
 */
function fastCatch(seconds: number, tune: Record<string, number> = {}) {
  const { player, targets, tuning } = makePlayer(openWorld(), { ...BARE, ...tune });
  const { east } = axes(0, 0);
  player.spawn(at(0, 40, 0), east);
  player.standing = false;
  setVelocity(player, east.clone().multiplyScalar(5).addScaledVector(axes(0, 0).up, -20));
  targets.set('right', at(8, 60, 0));
  player.press('right', 0);
  const catches: number[] = [];
  let worstRise = 0;
  let last = NaN;
  let wasCatching = false;
  for (let i = 0; i < seconds * 120; i++) {
    player.step(DT);
    const r = player.right;
    if (!r.attached || r.length > r.targetLength) continue; // reel-in is a motor by design
    // The soft catch's spring holds ½kx² while it is stretched: count it, it is given back.
    const d = Math.hypot(player.p.x - r.pivot.x, player.p.y - r.pivot.y, player.p.z - r.pivot.z);
    const x = r.catchTimer >= 0 ? Math.max(0, d - r.length) : 0;
    const e = energy(player.p, player.v, tuning.gravity) + 0.5 * tuning.catchStiffness * x * x;
    if (!Number.isNaN(last)) worstRise = Math.max(worstRise, e - last);
    last = e;
    const catching = r.catchTimer >= 0;
    if (catching && !wasCatching) catches.push(player.time);
    wasCatching = catching;
  }
  return { catches, worstRise };
}

describe('review: the soft catch and its stretch take-up', () => {
  it('the scenario reaches the soft catch', () => {
    expect(fastCatch(2).catches.length).toBeGreaterThan(0);
  });

  // Finding "take-up kick": when the soft catch ends, the leftover stretch is taken up as a motor
  // (Player.shrink → radialVelocity's maxVr = −shrinkRate), which sets the hero's speed toward the
  // anchor to stretchTakeUp (6 m/s) in one step, +18 J/kg, outside the energy guard.
  it('never adds energy in one step with drag and every assist off (no take-up kick)', () => {
    const { worstRise } = fastCatch(10);
    // The integrator's own per-step wobble is well under 0.1 J/kg here.
    expect(worstRise).toBeLessThan(0.5);
  });

  // Finding "take-up kick", second half: the 6 m/s inward kick leaves the line slack; it goes taut
  // again a fraction of a second later at more than catchMinSpeed and catches again, and so on: the
  // hero yo-yos on the line every ~0.55 s for several seconds instead of swinging.
  it('catches once: a caught line does not go slack and catch again', () => {
    const { catches } = fastCatch(6);
    expect(catches.length).toBe(1);
  });
});

describe('review: the energy guard', () => {
  /** A swing from rest with drag, every assist and the soft catch off: swing energy kept after `seconds`. */
  function kept(seconds: number): { kept: number; rises: number } {
    const { player, targets, tuning } = makePlayer(openWorld(), { ...BARE, catchMinSpeed: 1e9 });
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    targets.set('right', at(20, 70, 6));
    player.press('right', 0);
    let first = NaN;
    let last = NaN;
    let rises = 0;
    for (let i = 0; i < seconds * 120; i++) {
      player.step(DT);
      const r = player.right;
      if (!r.attached || r.length > r.targetLength) continue;
      const e = energy(player.p, player.v, tuning.gravity);
      if (Number.isNaN(first)) first = e;
      if (e > last + 1e-9) rises++;
      last = e;
    }
    // Swing energy is measured from the bottom of the arc.
    const r = player.right;
    const bottom = tuning.gravity * (Math.hypot(r.pivot.x, r.pivot.y, r.pivot.z) - r.length);
    return { kept: (last - bottom) / (first - bottom), rises };
  }

  it('the projection scheme never gains energy in a plain swing', () => {
    expect(kept(5).rises).toBe(0);
  });

  // Finding "guard over-damps": Player.solveLines' energy guard charges the kinetic energy for the
  // height the projection gives back, which the free step had just lost by drifting outward along
  // the line: it removes energy nothing added. With the guard, a 36 m pendulum released from 35°
  // keeps 89% of its swing energy after 5 s (no drag, no pump); without it, 97%, and the energy still
  // never rises in a step.
  it('a plain swing keeps at least 95% of its energy over 5 s (integrator error only)', () => {
    expect(kept(5).kept).toBeGreaterThan(0.95);
  });
});
