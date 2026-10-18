import { it } from 'vitest';
import { DT, at, axes, makePlayer, openWorld, setVelocity } from '../sim/helpers';
import { newEnergyLedger } from '../../src/sim/player';

it('probe', () => {
  for (const cap of [16, 1000]) {
    const { player, targets } = makePlayer(openWorld(), { reelCap: cap });
    const { east, up, south } = axes(0, 0);
    player.spawn(at(0, 1, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(9));
    targets.set('left', at(12, 40, -14));
    player.press('left', 0);
    let maxSpeed = 0, wasReeling = false, endDir = '';
    for (let i = 0; i < 240; i++) {
      player.step(DT);
      const sp = Math.hypot(player.v.x, player.v.y, player.v.z);
      const reeling = player.left.attached && player.left.length > player.left.targetLength + 1e-6;
      if (reeling) maxSpeed = Math.max(maxSpeed, sp);
      if (wasReeling && !reeling) {
        const ve = player.v.x * east.x + player.v.y * east.y + player.v.z * east.z;
        const vs = player.v.x * south.x + player.v.y * south.y + player.v.z * south.z;
        const vu = player.v.x * up.x + player.v.y * up.y + player.v.z * up.z;
        endDir = `reel end t ${(i * DT).toFixed(2)} v east ${ve.toFixed(1)} south ${vs.toFixed(1)} up ${vu.toFixed(1)} |v| ${sp.toFixed(1)} heading° ${(Math.atan2(-vs, ve) * 180 / Math.PI).toFixed(0)}`;
      }
      wasReeling = reeling;
    }
    console.log(`cap ${cap}: max speed while reeling ${maxSpeed.toFixed(1)}; ${endDir}`);
  }
  // fast hero
  for (const cap of [16, 1000]) {
    const { player, targets } = makePlayer(openWorld(), { reelCap: cap, pivotShift: 0 });
    const { east, up } = axes(0, 0);
    player.spawn(at(0, 30, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(30));
    targets.set('right', at(30, 22, 10)); // low anchor: the line is capped short (clearance) and reels
    player.press('right', 0);
    let maxSpeed = 0, start = 30, reeled = false;
    for (let i = 0; i < 120; i++) {
      player.step(DT);
      const sp = Math.hypot(player.v.x, player.v.y, player.v.z);
      const reeling = player.right.attached && player.right.length > player.right.targetLength + 1e-6;
      if (reeling) { reeled = true; maxSpeed = Math.max(maxSpeed, sp); }
    }
    console.log(`fast cap ${cap}: reeled ${reeled} max speed while reeling ${maxSpeed.toFixed(1)} from ${start}`);
  }
  // pump cap
  for (const flow of [0, 95]) {
    const { player, targets } = makePlayer(openWorld(), { pivotShift: 0 });
    const { east, up } = axes(0, 0);
    player.spawn(at(0, 10, 0), east);
    player.standing = false;
    targets.set('left', at(0, 40, 0));
    player.press('left', 0);
    for (let i = 0; i < 30; i++) player.step(DT);
    setVelocity(player, east.clone().multiplyScalar(30));
    player.addFlow(flow);
    const ledger = newEnergyLedger();
    player.ledger = ledger; ledger.last = player.energy();
    for (let i = 0; i < 24; i++) player.step(DT);
    console.log(`flow ${flow} level ${player.flowLevel}: pump ${ledger.pump.toFixed(1)} J/kg attached ${player.left.attached}`);
  }
});
