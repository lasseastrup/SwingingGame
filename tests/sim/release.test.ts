import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { DT, at, axes, makePlayer, openWorld, setVelocity } from './helpers';

type Released = Extract<GameEvent, { type: 'lineReleased' }>;

/** One swing from an anchor ahead and above, let go after `holdSteps` steps of the line being on. */
function swingAndRelease(holdSteps: number, assist: Partial<Record<string, number>> = {}) {
  const rig = makePlayer(openWorld(), { pivotShift: 0, ...assist });
  const { player, targets, events } = rig;
  const { east } = axes(0, 0);
  player.spawn(at(0, 40, 0), east);
  player.standing = false;
  setVelocity(player, east.clone().multiplyScalar(22));
  targets.set('right', at(22, 68, 0));
  player.press('right', 0);
  let attachedSteps = 0;
  for (let i = 0; i < 1200 && attachedSteps < holdSteps; i++) {
    player.step(DT);
    if (player.right.attached) attachedSteps++;
  }
  const theta = (player.right.theta * 180) / Math.PI;
  const swingTime = player.time - player.right.attachedAt;
  player.release('right', player.time);
  // A release within the tap time of the press is a zip, not a release.
  const released = events.find((e): e is Released => e.type === 'lineReleased') ?? null;
  return { released, theta, swingTime, tuning: rig.tuning, zipped: events.some((e) => e.type === 'zip') };
}

describe('release (DESIGN §3.4)', () => {
  it('boosts only inside the θ window and only after the minimum swing time', () => {
    let inside = 0;
    let outside = 0;
    for (let hold = 4; hold < 330; hold += 3) {
      const { released, theta, swingTime, tuning, zipped } = swingAndRelease(hold);
      if (!released) {
        expect(zipped).toBe(true);
        continue;
      }
      const inWindow = theta >= tuning.windowMin && theta <= tuning.windowMax;
      const earned = swingTime >= tuning.minSwingTime - 1e-9;
      if (inWindow && earned) {
        inside++;
        expect(released.boost).toBeGreaterThan(0);
        expect(released.boost).toBeLessThanOrEqual(tuning.releaseBoost + 1e-9);
      } else {
        outside++;
        expect(released.boost).toBe(0);
      }
      const perfect = earned && theta >= tuning.perfectMin && theta <= tuning.perfectMax;
      expect(released.perfect).toBe(perfect);
    }
    expect(inside).toBeGreaterThan(5);
    expect(outside).toBeGreaterThan(5);
  }, 60_000);

  it('gives no boost for a release inside the window before 0.35 s of swing', () => {
    // An anchor behind and above: the line lands with the hero already past the bottom, rising.
    const { player, targets, events, tuning } = makePlayer(openWorld(), { pivotShift: 0 });
    const { east, up } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(18).addScaledVector(up, 6));
    targets.set('left', at(-14, 65, 0));
    player.press('left', 0);
    while (!player.left.attached) player.step(DT);
    for (let i = 0; i < 20; i++) player.step(DT);
    expect(player.time).toBeGreaterThan(tuning.tapTime);
    const theta = (player.left.theta * 180) / Math.PI;
    expect(theta).toBeGreaterThan(tuning.windowMin);
    expect(theta).toBeLessThan(tuning.windowMax);
    player.release('left', player.time);
    const released = events.find((e): e is Released => e.type === 'lineReleased')!;
    expect(player.time - player.left.attachedAt).toBeLessThan(tuning.minSwingTime);
    expect(released.boost).toBe(0);
  });

  it('peaks at the window centre and raises the boost with the flow level', () => {
    const { tuning } = swingAndRelease(1);
    let best = { boost: 0, theta: 0 };
    for (let hold = 40; hold < 330; hold += 2) {
      const r = swingAndRelease(hold);
      if (r.released && r.released.boost > best.boost) best = { boost: r.released.boost, theta: r.theta };
    }
    expect(Math.abs(best.theta - (tuning.windowMin + tuning.windowMax) / 2)).toBeLessThan(3);
    expect(best.boost).toBeGreaterThan(tuning.releaseBoost * 0.9);
  }, 60_000);

  it('counts perfect releases in a row as a streak, and a miss resets it', () => {
    const rig = makePlayer(openWorld(), { pivotShift: 0 });
    const { player, targets, events, tuning } = rig;
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    const streaks: number[] = [];
    const swing = (perfect: boolean) => {
      const p = player.p;
      // A fresh anchor 22 m ahead and 28 m up of wherever the hero is.
      const ahead = axes(0, 0).east;
      void ahead;
      const fwd = { x: player.v.x, y: player.v.y, z: player.v.z };
      const l = Math.hypot(fwd.x, fwd.y, fwd.z) || 1;
      const upv = { x: p.x / Math.hypot(p.x, p.y, p.z), y: p.y / Math.hypot(p.x, p.y, p.z), z: p.z / Math.hypot(p.x, p.y, p.z) };
      targets.set('right', { x: p.x + (fwd.x / l) * 22 + upv.x * 28, y: p.y + (fwd.y / l) * 22 + upv.y * 28, z: p.z + (fwd.z / l) * 22 + upv.z * 28 });
      player.press('right', player.time);
      const start = player.time;
      for (let i = 0; i < 600; i++) {
        player.step(DT);
        const th = (player.right.theta * 180) / Math.PI;
        const held = player.time - player.right.attachedAt;
        if (!player.right.attached || held < tuning.minSwingTime) continue;
        if (perfect && th >= (tuning.perfectMin + tuning.perfectMax) / 2) break;
        if (!perfect && th >= tuning.windowMin + 1 && th < tuning.perfectMin - 1) break;
        if (player.time - start > 4) break;
      }
      player.release('right', player.time);
      const e = events.filter((x): x is Released => x.type === 'lineReleased').at(-1)!;
      streaks.push(e.streak);
      for (let i = 0; i < 30; i++) player.step(DT);
    };
    setVelocity(player, east.clone().multiplyScalar(22));
    swing(true);
    swing(true);
    swing(false);
    swing(true);
    expect(streaks).toEqual([1, 2, 0, 1]);
  });

  it('gives a double swing one boost, however both hands let go', () => {
    const { player, targets, events } = makePlayer(openWorld());
    const { east, south } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(22));
    targets.set('left', at(20, 66, -14));
    targets.set('right', at(20, 66, 14));
    void south;
    player.press('left', 0);
    for (let i = 0; i < 18; i++) player.step(DT); // 0.15 s apart: a double swing, not a slingshot
    player.press('right', player.time);
    let both = 0;
    for (let i = 0; i < 400; i++) {
      player.step(DT);
      if (player.left.attached && player.right.attached) both++;
      if (both > 40 && player.swingAngle() > (40 * Math.PI) / 180) break;
    }
    expect(both).toBeGreaterThan(40);
    player.release('left', player.time);
    player.release('right', player.time);
    const released = events.filter((e): e is Released => e.type === 'lineReleased');
    expect(released.length).toBe(2);
    expect(released.filter((e) => e.boost > 0).length).toBe(1);
  });
});
