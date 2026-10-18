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
 * A hero diving past an anchor above at 20 m/s, a little ahead: the line lands with the hero moving
 * away from it fast, which (with the carry off) starts the soft catch. Per-step energy (the catch
 * spring's included) and catches. (A fly-by is no catch any more: the line takes up its own slack
 * on the way in and holds the hero smoothly as it swings out.)
 */
function fastCatch(seconds: number) {
  const { player, targets, tuning } = makePlayer(openWorld(), BARE);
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

describe('a fast catch with the carry on (the game)', () => {
  /** The same fly-by as `fastCatch`, with every line assist on but no drag or pump. */
  function flyBy(seconds: number) {
    const { player, targets } = makePlayer(openWorld(), { pump: 0, releaseBoost: 0, airSteer: 0, terminalSpeed: 1e12 });
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(25));
    targets.set('right', at(20, 70, 6));
    player.press('right', 0);
    let springs = 0;
    let jolt = 0;
    let attached = 0;
    for (let i = 0; i < seconds * 120; i++) {
      const vx = player.v.x, vy = player.v.y, vz = player.v.z;
      const up = { x: player.up.x, y: player.up.y, z: player.up.z };
      player.step(DT);
      if (!player.right.attached) continue;
      attached++;
      if (player.right.catchTimer >= 0) springs++;
      // The change of velocity in one step besides gravity's.
      const g = 20 * DT;
      jolt = Math.max(jolt, Math.hypot(player.v.x - vx + up.x * g, player.v.y - vy + up.y * g, player.v.z - vz + up.z * g));
    }
    return { springs, jolt, attached };
  }

  it('turns the hero along the arc instead of stopping them short: no spring, no jolt', () => {
    const { springs, jolt, attached } = flyBy(3);
    expect(attached).toBeGreaterThan(200);
    expect(springs).toBe(0);
    expect(jolt).toBeLessThan(2);
  });
});

describe('the soft catch and its stretch take-up (carry off)', () => {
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
