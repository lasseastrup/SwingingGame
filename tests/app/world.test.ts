import { beforeAll, describe, expect, it } from 'vitest';
import { START_X } from '../../src/app/spawn';
import { buildWorldSync, type SyncWorld } from '../../src/app/worldSync';
import { MasherBot, Simulation, runBot } from '../../src/sim';
import { BELT_HALF_WIDTH_Z, GROUND_RADIUS, frameAt, localToChart, newFrame } from '../../src/world/chart';
import { OBJECT_IDS, type AnchorFeature } from '../../src/contracts/world';

// The world the game plays in, built the way the app builds it (planet, layout, roads' trees,
// buildings, one query): a few seconds in Node.
let world: SyncWorld;
beforeAll(() => {
  world = buildWorldSync(5150);
}, 120_000);

describe('the real world', () => {
  it('starts on a flat downtown roof near the start district, with an anchor for each hand, facing east', () => {
    const { spawn } = world;
    expect(spawn.district).toBe('downtown');
    expect(spawn.anchored).toBe(true);
    expect(spawn.roofHeight).toBeGreaterThan(30);
    expect(spawn.roofHeight).toBeLessThan(110);
    expect(Math.abs(spawn.x - START_X)).toBeLessThan(120);
    const c = localToChart(spawn.position.x, spawn.position.y, spawn.position.z, { x: 0, y: 0, z: 0 });
    expect(Math.abs(c.z)).toBeLessThan(140);
    const east = frameAt(c.x, c.z, newFrame()).east;
    const h = spawn.heading;
    expect(h.x * east.x + h.y * east.y + h.z * east.z).toBeGreaterThan(0.999);
  });

  it('stands the hero on that roof, and the first press is a swing', () => {
    const sim = new Simulation(world.query, { spawn: world.spawn });
    for (let i = 0; i < 30; i++) sim.step();
    const s = sim.snapshot;
    expect(s.supported).toBe(true);
    expect(s.surface).toBe('roof');
    expect(s.altitude).toBeCloseTo(world.spawn.roofHeight + 1, 0);
    expect(Math.hypot(s.position.x, s.position.y, s.position.z)).toBeGreaterThan(GROUND_RADIUS + 30);
    expect(s.targetLeft.valid && s.targetRight.valid).toBe(true);
    sim.clearEvents();
    sim.pushInput({ hand: 'right', kind: 'press', time: sim.inputClockNow() });
    for (let i = 0; i < 60; i++) sim.step();
    const types = sim.events.map((e) => e.type);
    expect(types).toContain('lineAttached');
    expect(types).not.toContain('lineFizzled');
    expect(sim.snapshot.mode).toBe('swinging');
  });

  it('numbers the city trees and the countryside trees apart', () => {
    const ids = new Set<number>();
    const near: AnchorFeature[] = new Array(4096).fill(0).map(() => ({ position: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, kind: 'other', objectId: -1 }));
    // Every tree anchor on the planet, from a query wide enough to hold the whole world.
    let trees = 0;
    for (let lat = -80; lat <= 80; lat += 20) {
      for (let lon = 0; lon < 360; lon += 20) {
        const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
        const p = { x: 700 * Math.cos(la) * Math.cos(lo), y: 700 * Math.sin(la), z: -700 * Math.cos(la) * Math.sin(lo) };
        const n = world.query.anchorFeaturesNear(p, 140, near);
        for (let i = 0; i < n; i++) {
          if (near[i].kind !== 'tree' || ids.has(near[i].objectId)) continue;
          ids.add(near[i].objectId);
          trees++;
        }
      }
    }
    expect(trees).toBeGreaterThan(world.counts.cityTrees);
    for (const id of ids) expect(id).toBeGreaterThanOrEqual(OBJECT_IDS.TREES);
  });

  it('lets a button-masher swing through it for 20 s, staying in the city', () => {
    const m = runBot(world.query, new MasherBot({ seed: 3 }), { seconds: 20, spawn: world.spawn });
    expect(Number.isFinite(m.meanSpeed)).toBe(true);
    expect(m.meanSpeed).toBeGreaterThan(8);
    expect(m.releases).toBeGreaterThan(5);
    expect(m.respawns).toBe(0);
    expect(m.distance).toBeGreaterThan(100);
    expect(BELT_HALF_WIDTH_Z).toBeGreaterThan(300);
  });
});
