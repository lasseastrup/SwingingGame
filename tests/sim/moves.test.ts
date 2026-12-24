import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import { TUNING_PROFILES } from '../../src/sim/tuning';
import { dist, dot, len } from '../../src/sim/vec';
import { DT, at, axes, makePlayer, openWorld, setVelocity } from './helpers';

function count(events: GameEvent[], type: GameEvent['type']): number {
  return events.filter((e) => e.type === type).length;
}

describe('zip (DESIGN §3.5)', () => {
  it('is a tap; zips within 0.8 s of each other are weaker', () => {
    const { player, targets, events, tuning } = makePlayer(openWorld(), { zipUp: 0 });
    const { east, south } = axes(0, 0);
    player.spawn(at(0, 50, 0), east);
    player.standing = false;
    /** Tap a hand at an anchor `dir` from the hero; return the speed toward it right after the zip. */
    const zipToward = (hand: 'left' | 'right', dir: { x: number; y: number; z: number }) => {
      const p = player.p;
      const anchor = { x: p.x + dir.x * 25, y: p.y + dir.y * 25, z: p.z + dir.z * 25 };
      targets.set(hand, anchor);
      setVelocity(player, east.clone().multiplyScalar(0));
      const before = count(events, 'zip');
      player.press(hand, player.time);
      player.step(DT);
      player.release(hand, player.time + 0.01);
      for (let i = 0; i < 40 && count(events, 'zip') === before; i++) player.step(DT);
      expect(count(events, 'zip')).toBe(before + 1);
      const dx = anchor.x - player.p.x, dy = anchor.y - player.p.y, dz = anchor.z - player.p.z;
      const l = Math.hypot(dx, dy, dz);
      return (player.v.x * dx + player.v.y * dy + player.v.z * dz) / l;
    };
    const first = zipToward('left', south.clone().negate());
    expect(first).toBeGreaterThan(tuning.zipSpeed * 0.95);
    const second = zipToward('right', south); // well within 0.8 s
    expect(second).toBeGreaterThan(tuning.zipSpeed * tuning.zipRepeatFactor * 0.9);
    expect(second).toBeLessThan(tuning.zipSpeed * tuning.zipRepeatFactor * 1.1);
    for (let i = 0; i < 120; i++) player.step(DT); // a second later: full strength again
    const third = zipToward('left', south.clone().negate());
    expect(third).toBeGreaterThan(tuning.zipSpeed * 0.95);
    // A tap never becomes a swing.
    expect(player.left.active || player.right.active).toBe(false);
  });

  it('holding past the tap time swings instead', () => {
    const { player, targets, events } = makePlayer(openWorld());
    const { east } = axes(0, 0);
    player.spawn(at(0, 40, 0), east);
    player.standing = false;
    setVelocity(player, east.clone().multiplyScalar(15));
    targets.set('right', at(20, 65, 8));
    player.press('right', 0);
    for (let i = 0; i < 60; i++) player.step(DT);
    player.release('right', player.time);
    expect(count(events, 'zip')).toBe(0);
    expect(count(events, 'lineReleased')).toBe(1);
  });
});

describe('slingshot (DESIGN §3.6)', () => {
  function setup() {
    const rig = makePlayer(openWorld());
    const { east } = axes(0, 0);
    rig.player.spawn(at(0, 40, 0), east);
    rig.player.standing = false;
    setVelocity(rig.player, east.clone().multiplyScalar(10));
    return rig;
  }
  /** Point both hands at anchors 30 m ahead of the hero, either side of its path. */
  function aimAhead(rig: ReturnType<typeof setup>) {
    const p = rig.player.p;
    const { east, south, up } = axes(0, 0);
    void up;
    const base = { x: p.x, y: p.y, z: p.z };
    const r = Math.hypot(base.x, base.y, base.z);
    const u = { x: base.x / r, y: base.y / r, z: base.z / r };
    const pt = (side: number) => ({
      x: base.x + east.x * 30 + south.x * side * 12 + u.x * 15,
      y: base.y + east.y * 30 + south.y * side * 12 + u.y * 15,
      z: base.z + east.z * 30 + south.z * side * 12 + u.z * 15,
    });
    rig.targets.set('left', pt(-1));
    rig.targets.set('right', pt(1));
  }
  function pressBoth(rig: ReturnType<typeof setup>, gap: number) {
    const t = rig.player.time;
    rig.player.press('left', t);
    rig.player.press('right', t + gap);
  }
  function releaseBoth(rig: ReturnType<typeof setup>) {
    rig.player.release('left', rig.player.time);
    rig.player.release('right', rig.player.time);
  }

  it('fires when both hands are pressed together, flings, lets go by itself, then cools down for 3 s', () => {
    const rig = setup();
    aimAhead(rig);
    pressBoth(rig, 0.05);
    expect(count(rig.events, 'slingshotFired')).toBe(1);
    expect(rig.player.slingCooldown).toBeCloseTo(rig.tuning.slingCooldown, 6);
    let topSpeed = 0;
    for (let i = 0; i < 240; i++) {
      rig.player.step(DT);
      topSpeed = Math.max(topSpeed, Math.hypot(rig.player.v.x, rig.player.v.y, rig.player.v.z));
    }
    expect(count(rig.events, 'slingshotLaunched')).toBe(1);
    expect(topSpeed).toBeGreaterThan(25);
    expect(rig.player.left.active || rig.player.right.active).toBe(false);
    releaseBoth(rig);

    // Within the cooldown: pressing both together is just two lines.
    aimAhead(rig);
    pressBoth(rig, 0.03);
    expect(count(rig.events, 'slingshotFired')).toBe(1);
    expect(rig.player.left.elastic || rig.player.right.elastic).toBe(false);
    releaseBoth(rig);

    // After the cooldown it fires again.
    while (rig.player.slingCooldown > 0) rig.player.step(DT);
    aimAhead(rig);
    pressBoth(rig, 0.03);
    expect(count(rig.events, 'slingshotFired')).toBe(2);
  });

  it('presses more than 0.12 s apart make a double swing, not a slingshot', () => {
    const rig = setup();
    aimAhead(rig);
    rig.player.press('left', 0);
    for (let i = 0; i < 20; i++) rig.player.step(DT);
    rig.player.press('right', rig.player.time);
    expect(count(rig.events, 'slingshotFired')).toBe(0);
    for (let i = 0; i < 30; i++) rig.player.step(DT);
    expect(rig.player.mode).toBe('swinging');
    expect(rig.player.left.attached && rig.player.right.attached).toBe(true);
  });
});

describe('being put somewhere (DESIGN §15.9)', () => {
  it('stands on its wheels without a single step, from a hand’s breadth above them', () => {
    const { player, tuning } = makePlayer(openWorld());
    const { east, up } = axes(120, 0);
    player.spawn(at(120, tuning.standHeight + 0.02, 0), east);
    expect(player.supported).toBe(false);
    player.putDown();
    expect(player.supported).toBe(true);
    expect(player.mode).toBe('running');
    expect(player.altitude).toBeCloseTo(tuning.standHeight + 0.02, 3);
    expect(Math.hypot(player.p.x, player.p.y, player.p.z)).toBeCloseTo(at(120, tuning.standHeight, 0).length(), 3);
    expect(dot(player.contactNormal, up)).toBeGreaterThan(0.999);
    expect(player.time).toBe(0);
  });

  it('stays in the air where there is nothing right under it, and forgets the ground it stood on', () => {
    const { player, tuning } = makePlayer(openWorld());
    const { east } = axes(0, 0);
    player.spawn(at(0, tuning.standHeight, 0), east);
    player.step(DT);
    expect(len(player.contactNormal)).toBeCloseTo(1, 6);
    // Somewhere else, high up: whoever draws it must not lean it on the street it came from.
    const high = at(300, 12, 0);
    player.spawn(high, axes(300, 0).east);
    expect(len(player.contactNormal)).toBe(0);
    player.putDown();
    expect(player.supported).toBe(false);
    expect(player.mode).toBe('airborne');
    expect(dist(player.p, high)).toBeLessThan(1e-6);
  });

  it('leaves alone whoever is about to land', () => {
    const { player, tuning } = makePlayer(openWorld());
    const { east, up } = axes(0, 0);
    const low = at(0, tuning.standHeight + 0.2, 0);
    player.spawn(low, east);
    setVelocity(player, east.clone().multiplyScalar(20).addScaledVector(up, -4));
    player.putDown();
    expect(player.mode).toBe('airborne');
    expect(dist(player.p, low)).toBeLessThan(1e-6);
    expect(dot(player.v, up)).toBeCloseTo(-4, 6);
  });
});

describe('flow (DESIGN §3.8)', () => {
  it('reaches levels 1–3 at 30, 60 and 90, with a little hysteresis on the way down', () => {
    const { player, events } = makePlayer(openWorld());
    player.spawn(at(0, 300, 0), axes(0, 0).east);
    player.addFlow(29.9);
    expect(player.flowLevel).toBe(0);
    player.addFlow(0.2);
    expect(player.flowLevel).toBe(1);
    player.addFlow(30);
    expect(player.flowLevel).toBe(2);
    player.addFlow(30);
    expect(player.flowLevel).toBe(3);
    player.addFlow(50);
    expect(player.flow).toBe(100);
    const levels = events.filter((e) => e.type === 'flowLevel').map((e) => (e as { level: number }).level);
    expect(levels).toEqual([1, 2, 3]);
    // Decays in the air; drops a level only a little below its threshold.
    player.flow = 89;
    player.addFlow(0);
    expect(player.flowLevel).toBe(3);
    player.flow = 86;
    player.addFlow(0);
    expect(player.flowLevel).toBe(2);
  });

  it('with one thumb a swing takes its time, and flawless swinging gets to ridiculous speed all the same, and stays there', () => {
    const { player, tuning } = makePlayer(openWorld());
    player.spawn(at(0, 300, 0), axes(0, 0).east);
    player.setStickMode(true);
    const levels: number[] = [];
    for (let swing = 0; swing < 14; swing++) {
      player.addFlow(tuning.flowSwing + tuning.flowPerfect);
      // As long as a swing and its flight take, high up in the air.
      Object.assign(player.p, at(0, 300, 0));
      setVelocity(player, axes(0, 0).east.clone().multiplyScalar(20));
      for (let i = 0; i < 2.6 / DT; i++) player.step(DT);
      levels.push(player.flowLevel);
    }
    expect(levels.indexOf(3)).toBeGreaterThan(2);
    expect(levels.indexOf(3)).toBeLessThan(12);
    expect(levels.slice(levels.indexOf(3)).every((l) => l === 3)).toBe(true);
    // One swing that earns nothing, and it is gone.
    Object.assign(player.p, at(0, 300, 0));
    for (let i = 0; i < 2.6 / DT; i++) player.step(DT);
    expect(player.flowLevel).toBeLessThan(3);
  });

  it('empties after standing still for a second on Standard, only decays on Relaxed', () => {
    for (const relaxed of [false, true]) {
      const { player } = makePlayer(openWorld(), relaxed ? { ...TUNING_PROFILES.relaxed } : {});
      player.spawn(at(0, 1, 0), axes(0, 0).east);
      player.addFlow(80);
      for (let i = 0; i < 150; i++) player.step(DT); // 1.25 s standing
      if (relaxed) {
        expect(player.flow).toBeGreaterThan(50);
        expect(player.flow).toBeLessThan(80);
      } else expect(player.flow).toBe(0);
    }
  });

  it('decays faster the fuller it is: a high level takes a steady supply of good swings', () => {
    const { player, tuning } = makePlayer(openWorld());
    player.spawn(at(0, 300, 0), axes(0, 0).east); // high in the air, falling
    player.addFlow(90);
    const before = player.flow;
    player.step(DT);
    const fastDrop = before - player.flow;
    player.flow = 20;
    player.step(DT);
    const slowDrop = 20 - player.flow;
    expect(fastDrop).toBeCloseTo((tuning.flowDecayAir + tuning.flowDecayPerPoint * 90) * DT, 6);
    expect(fastDrop).toBeGreaterThan(slowDrop * 2);
  });
});
