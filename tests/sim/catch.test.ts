/**
 * The soft catch and the stretch take-up after it (DESIGN §3.2), from the M5 physics review: the
 * take-up used to be a motor that set the hero's speed toward the anchor to `stretchTakeUp` in one
 * step, outside the energy guard (+18 J/kg); the kick left the line slack, it caught again, and the
 * hero yo-yoed on the line. It is taken up by position now.
 */
import { describe, expect, it } from 'vitest';
import { DT, at, axes, energy, makePlayer, openWorld, setVelocity } from './helpers';

/** Every assist that adds or moves energy off, and no drag: what is left is the line and gravity. */
const BARE = { pump: 0, attachCarry: 0, pivotShift: 0, releaseBoost: 0, airSteer: 0, terminalSpeed: 1e12 };

/**
 * A hero flying at 25 m/s past an anchor ahead and above: the slack line goes taut at about 13 m/s
 * outward, which starts the soft catch. Per-step energy (the catch spring's included) and catches.
 */
function fastCatch(seconds: number) {
  const { player, targets, tuning } = makePlayer(openWorld(), BARE);
  const { east } = axes(0, 0);
  player.spawn(at(0, 40, 0), east);
  player.standing = false;
  setVelocity(player, east.clone().multiplyScalar(25));
  targets.set('right', at(20, 70, 6));
  player.press('right', 0);
  const catches: number[] = [];
  let worstRise = 0;
  let last = NaN;
  let wasCatching = false;
  let tookUp = false;
  for (let i = 0; i < seconds * 120; i++) {
    player.step(DT);
    const r = player.right;
    if (!r.attached || r.length > r.targetLength) continue; // reel-in is a motor by design
    if (r.takeUp > 0) tookUp = true;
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
  return { catches, worstRise, tookUp };
}

describe('the soft catch and its stretch take-up', () => {
  it('takes the stretch back up without adding energy, with drag and every assist off', () => {
    const { worstRise, tookUp, catches } = fastCatch(10);
    expect(catches.length).toBeGreaterThan(0);
    expect(tookUp).toBe(true);
    // The integrator's own per-step wobble is well under 0.1 J/kg here.
    expect(worstRise).toBeLessThan(0.5);
  });

  it('catches once: a caught line does not go slack and catch again', () => {
    expect(fastCatch(6).catches.length).toBe(1);
  });
});
