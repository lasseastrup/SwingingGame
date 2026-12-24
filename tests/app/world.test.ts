import { beforeAll, describe, expect, it } from 'vitest';
import { START_NEAR } from '../../src/app/spawn';
import { buildWorldSync, type SyncWorld } from '../../src/app/worldSync';
import { MasherBot, Simulation, runBot } from '../../src/sim';
import { GROUND_RADIUS, localToChart } from '../../src/world/chart';
import { chartDirection } from '../../src/world/content/route';
import { contains } from '../../src/world/layout/polygon';
import { OBJECT_IDS, newRayHit, newSphereContact, vec3, type AnchorFeature, type WorldQuery } from '../../src/contracts/world';
import { DEFAULT_SETTINGS, newInputFrame, type GameEvent, type Hand, type InputFrame, type PlayerSnapshot } from '../../src/contracts/game';
import { SimAdapter } from '../../src/app/sim';
import { challengesFor, createChallenge, createFreeSwing, type ChallengeMode, type FreeSwingMode } from '../../src/modes';
import { Foliage } from '../../src/play';
import { StaticWorldQuery, sphereGround } from '../../src/world/physics/staticWorld';
import { generateContent, type ContentResult } from '../../src/world/content';

// The world the game plays in, built the way the app builds it (planet, layout, roads' trees,
// buildings, one query): a few seconds in Node.
let world: SyncWorld;
let content: ContentResult;
beforeAll(() => {
  world = buildWorldSync(5150);
  content = generateContent({ seed: 5150, layout: world.layout, query: world.leafy, countryside: world.countryside });
}, 120_000);

/**
 * The app's frame for the modes (GameApp.step in play): the adapter's steps, then the mode with the
 * simulation's events; returns the mode's events. One 60 Hz frame of game time, the wall clock in step.
 */
function frame(sim: SimAdapter, mode: ChallengeMode | FreeSwingMode, wall: { ms: number; held?: Partial<Record<Hand, boolean>> }, press?: Hand, release?: Hand): GameEvent[] {
  wall.ms += 1000 / 60;
  const f: InputFrame = newInputFrame();
  // The fingers down after this frame's events, as the input layer reports them.
  const held = (wall.held ??= {});
  if (press) {
    f.events.push({ hand: press, kind: 'press', time: wall.ms });
    held[press] = true;
  }
  if (release) {
    f.events.push({ hand: release, kind: 'release', time: wall.ms });
    held[release] = false;
  }
  f.left.down = held.left ?? false;
  f.right.down = held.right ?? false;
  sim.advance(f, 1 / 60, wall.ms);
  const out: GameEvent[] = [];
  mode.update(1 / 60, sim.current, sim.events, out);
  return out;
}

describe('the real world', () => {
  it('lets a car through every tree’s crown as if there were nothing', () => {
    const { crowns } = world;
    const hit = newRayHit();
    const contacts = [newSphereContact()];
    const nothing = new StaticWorldQuery({ colliders: [], anchors: [], ground: sphereGround(GROUND_RADIUS - 40), groundSphereRadius: GROUND_RADIUS - 40 });
    let through = 0, told = 0;
    for (let tree = 0; tree < crowns.count; tree += tree < crowns.inCity ? 4 : 71) {
      const m = crowns.middle(tree, vec3());
      const r = Math.hypot(m.x, m.y, m.z);
      const up = { x: m.x / r, y: m.y / r, z: m.z / r };
      // Any way across that is free on both sides: a house or a lamp may stand beside it.
      let d = Math.abs(up.y) < 0.9 ? { x: up.z, y: 0, z: -up.x } : { x: 0, y: -up.z, z: up.y };
      const l = Math.hypot(d.x, d.y, d.z);
      d = { x: d.x / l, y: d.y / l, z: d.z / l };
      const start = { x: m.x - d.x * 12, y: m.y - d.y * 12, z: m.z - d.z * 12 };
      /** Where a car is after each step that comes in from there in a low arc. */
      const flown = (query: WorldQuery, each?: (s: PlayerSnapshot) => void) => {
        const sim = new Simulation(query, { spawn: { position: start, heading: d } });
        Object.assign(sim.player.v, { x: d.x * 24 + up.x * 5, y: d.y * 24 + up.y * 5, z: d.z * 24 + up.z * 5 });
        return Array.from({ length: 100 }, () => {
          sim.step();
          each?.(sim.snapshot);
          return { ...sim.snapshot.position };
        });
      };
      const free = flown(nothing);
      if (free.some((p) => world.query.collideSphere(p, 1, contacts) > 0)) continue;
      // (Whoever looks, or puts something somewhere, does see the city's.)
      if (tree < crowns.inCity) expect(world.leafy.raycast(start, d, 26, hit)).toBe(true);
      const foliage = new Foliage(crowns, () => void told++);
      const real = flown(world.query, (s) => foliage.update(s, 1 / 120));
      // Out at the other side, and just where it would be on a planet without a single tree. (Out in the hills the ground is nearer.)
      const p = real.at(-1)!, q = free.at(-1)!;
      expect((p.x - m.x) * d.x + (p.y - m.y) * d.y + (p.z - m.z) * d.z).toBeGreaterThan(5);
      expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), `tree ${tree}`).toBeLessThan(tree < crowns.inCity ? 1e-6 : 0.1);
      through++;
    }
    expect(through).toBeGreaterThan(60);
    // And every one of them was noticed.
    expect(told).toBeGreaterThan(through * 3);
  });

  it('starts on a flat downtown roof near the start spot, with an anchor for each hand, facing the centre', () => {
    const { spawn } = world;
    expect(spawn.district).toBe('downtown');
    expect(spawn.anchored).toBe(true);
    expect(spawn.roofHeight).toBeGreaterThan(30);
    expect(spawn.roofHeight).toBeLessThan(110);
    expect(Math.hypot(spawn.x - START_NEAR[0], spawn.z - START_NEAR[1])).toBeLessThan(240);
    const c = localToChart(spawn.position.x, spawn.position.y, spawn.position.z, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(c.x - spawn.x, c.z - spawn.z)).toBeLessThan(1);
    const l = Math.hypot(c.x, c.z);
    const toCentre = chartDirection(c.x, c.z, -c.x / l, -c.z / l);
    const h = spawn.heading;
    expect(h.x * toCentre.x + h.y * toCentre.y + h.z * toCentre.z).toBeGreaterThan(0.999);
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

  it('holds the game modes: every challenge has its course, and Free Swing starts on the spawn', () => {
    expect(content.warnings).toEqual([]);
    expect(challengesFor(content).length).toBe(9);
    expect(content.sparks.length).toBeGreaterThan(100);
    expect(content.tutorial.turnSpot).not.toBeNull();
    const free = createFreeSwing(content, undefined, { spawn: world.spawn });
    expect(free.start().position).toEqual(world.spawn.position);
  });

  it('collects a spark the hero is moved onto, once', () => {
    const free = createFreeSwing(content, undefined, { spawn: world.spawn });
    const start = free.start();
    const sim = new SimAdapter(world.query, start, { ...DEFAULT_SETTINGS });
    const wall = { ms: 0 };
    const spark = content.sparks[0];
    sim.teleport(spark.position, start.heading);
    const got: GameEvent[] = [];
    for (let i = 0; i < 30; i++) got.push(...frame(sim, free, wall));
    expect(got.filter((e) => e.type === 'collect').map((e) => (e.type === 'collect' ? e.id : -1))).toEqual([spark.id]);
    expect(free.isCollected(spark.id)).toBe(true);
  });

  it('times a challenge from the first press, and a teleport to its start restarts it', () => {
    const mode = createChallenge('summit', content)!;
    const start = mode.start();
    const sim = new SimAdapter(world.query, start, { ...DEFAULT_SETTINGS });
    const wall = { ms: 0 };
    const got: GameEvent[] = [];
    // Standing at the start, the clock waits.
    for (let i = 0; i < 30; i++) got.push(...frame(sim, mode, wall));
    expect(mode.phase).toBe('ready');
    got.push(...frame(sim, mode, wall, 'right'));
    for (let i = 0; i < 20; i++) got.push(...frame(sim, mode, wall));
    got.push(...frame(sim, mode, wall, undefined, 'right'));
    expect(mode.phase).toBe('running');
    expect(got.some((e) => e.type === 'challengeStart')).toBe(true);
    // Moved to the goal (the shell's harness check of the results flow): the run ends there.
    const goal = mode.course.kind === 'summit' ? mode.course.goal : start.position;
    sim.teleport(goal, start.heading);
    got.push(...frame(sim, mode, wall));
    const end = got.find((e) => e.type === 'challengeEnd');
    expect(end && end.type === 'challengeEnd' && end.time).toBeGreaterThan(0);
    expect(mode.phase).toBe('finished');
    // Restart (pause → Restart, results → Retry): the mode's start again, and the clock waits again.
    const again = mode.start();
    sim.teleport(again.position, again.heading);
    for (let i = 0; i < 10; i++) frame(sim, mode, wall);
    expect(mode.phase).toBe('ready');
    expect(mode.status.timer).toBe(0);
  });

  it('lets a button-masher swing through it for 20 s, staying in the city', () => {
    const c = { x: 0, y: 0, z: 0 };
    let outside = 0;
    const m = runBot(world.query, new MasherBot({ seed: 3 }), {
      seconds: 20,
      spawn: world.spawn,
      onStep: (sim) => {
        localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, c);
        if (!contains(world.layout.outline, c.x, c.z)) outside++;
      },
    });
    expect(Number.isFinite(m.meanSpeed)).toBe(true);
    expect(m.meanSpeed).toBeGreaterThan(8);
    expect(m.releases).toBeGreaterThan(5);
    expect(m.respawns).toBe(0);
    expect(m.distance).toBeGreaterThan(100);
    expect(outside).toBe(0);
  });
});
