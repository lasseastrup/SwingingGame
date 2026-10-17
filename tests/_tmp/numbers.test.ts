import { it } from 'vitest';
import { DT, at, axes, energy, makePlayer, openWorld, setVelocity } from '../sim/helpers';
const BARE = { pump: 0, attachCarry: 0, pivotShift: 0, releaseBoost: 0, airSteer: 0, terminalSpeed: 1e12, catchMinSpeed: 1e9 };
function kept(seconds: number, v0: number) {
  const { player, targets, tuning } = makePlayer(openWorld(), BARE);
  const { east } = axes(0, 0);
  player.spawn(at(0, 40, 0), east);
  player.standing = false;
  setVelocity(player, east.clone().multiplyScalar(v0));
  targets.set('right', at(20, 70, 6));
  player.press('right', 0);
  let first = NaN, last = NaN, rises = 0, worst = 0;
  for (let i = 0; i < seconds * 120; i++) {
    player.step(DT);
    const r = player.right;
    if (!r.attached || r.length > r.targetLength) continue;
    const e = energy(player.p, player.v, tuning.gravity);
    if (Number.isNaN(first)) first = e;
    if (e > last + 1e-9) { rises++; worst = Math.max(worst, e - last); }
    last = e;
  }
  const r = player.right;
  const bottom = tuning.gravity * (Math.hypot(r.pivot.x, r.pivot.y, r.pivot.z) - r.length);
  return { kept: (last - bottom) / (first - bottom), rises, worst };
}
it('numbers', () => {
  console.log('from rest 5 s', kept(5, 0));
  console.log('from 25 m/s 60 s', kept(60, 25));
});
