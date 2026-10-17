/**
 * Slingshot edge cases from the M5 physics review (DESIGN §3.6): a wall met during the fling, and a
 * slingshot that never flings the hero through the gap.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { placementMatrix } from '../../src/world/chart';
import { DT, at, axes, makePlayer, openWorld, setVelocity } from './helpers';

function boxCollider(x0: number, x1: number, z0: number, z1: number, height: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, height, z1 - z0);
  g.translate(0, height / 2 - 2, 0);
  g.applyMatrix4(new THREE.Matrix4().fromArray(placementMatrix((x0 + x1) / 2, (z0 + z1) / 2)));
  g.setAttribute('objectId', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(7), 1));
  return g;
}

describe('slingshot edge cases', () => {
  it('meeting a wall turns into a wall-run, not a wall-run that starts and ends in the same step', () => {
    const world = openWorld([boxCollider(-50, 250, -25, -5, 80)]); // a wall north of the path
    const { player, targets, events } = makePlayer(world);
    const { east } = axes(20, 0);
    player.spawn(at(20, 20, -4.7), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(12));
    targets.set('left', at(70, 24, -30)); // the gap is ahead and a little into the wall
    targets.set('right', at(70, 24, -10));
    player.press('left', 0);
    player.press('right', 0.03);
    let flicker = 0;
    let started = 0;
    for (let i = 0; i < 200; i++) {
      const before = events.length;
      player.step(DT);
      const types = events.slice(before).map((e) => e.type);
      if (types.includes('wallrunStart')) started++;
      if (types.includes('wallrunStart') && types.includes('wallrunEnd')) flicker++;
    }
    expect(events.some((e) => e.type === 'slingshotFired')).toBe(true);
    expect(started).toBeGreaterThan(0); // the scenario does touch the wall
    expect(flicker).toBe(0);
    // The wall ended the fling before the gap: no launch.
    expect(events.some((e) => e.type === 'slingshotLaunched')).toBe(false);
  });

  it('a slingshot that never flings the hero through the gap earns no flow and no launch', () => {
    const { player, targets, events, tuning } = makePlayer(openWorld());
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(0.01));
    // Anchors 6 m either side and 6 m up: the hero already hangs in the gap, the elastic is slack.
    targets.set('left', at(0, 46, -6));
    targets.set('right', at(0, 46, 6));
    player.press('left', 0);
    player.press('right', 0.03);
    for (let i = 0; i < 300; i++) player.step(DT);
    const launched = events.filter((e): e is Extract<GameEvent, { type: 'slingshotLaunched' }> => e.type === 'slingshotLaunched');
    expect(events.some((e) => e.type === 'slingshotFired')).toBe(true);
    expect(launched.length).toBe(0);
    expect(player.flow).toBeLessThan(tuning.flowSling);
  });

  it('a press before the gap lets the slingshot go without a launch', () => {
    const { player, targets, events } = makePlayer(openWorld());
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(10));
    targets.set('left', at(30, 55, -12));
    targets.set('right', at(30, 55, 12));
    player.press('left', 0);
    player.press('right', 0.03);
    for (let i = 0; i < 30; i++) player.step(DT); // attached and pulling, well short of the gap
    expect(player.mode).toBe('slingshot');
    player.release('left', player.time);
    player.release('right', player.time);
    player.press('left', player.time);
    expect(player.mode).not.toBe('slingshot');
    expect(events.some((e) => e.type === 'slingshotLaunched')).toBe(false);
  });
});
