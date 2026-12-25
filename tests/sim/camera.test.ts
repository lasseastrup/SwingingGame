import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { copyPlayerSnapshot, newPlayerSnapshot, type PlayerMode, type PlayerSnapshot } from '../../src/contracts/game';
import { OBJECT_IDS, newRayHit, newSphereContact, type Vec3, type WorldQuery } from '../../src/contracts/world';
import { CITY_LOOP_START, MasherBot, chartSpawn } from '../../src/sim/bots';
import { CAMERA, CameraRig, newCameraPose, type CameraPose } from '../../src/sim/camera';
import { SIM_DT, Simulation } from '../../src/sim/simulation';
import { placementMatrix } from '../../src/world/chart';
import { SURFACE_KINDS } from '../../src/world/physics/staticWorld';
import { at, axes, openWorld, standIn } from './helpers';

/** A hero at chart (x, h, z) moving east at `speed`. */
function hero(x: number, h: number, z: number, speed: number): PlayerSnapshot {
  const s = newPlayerSnapshot();
  const p = at(x, h, z);
  const { east, up } = axes(x, z);
  s.position = { x: p.x, y: p.y, z: p.z };
  s.velocity = { x: east.x * speed, y: east.y * speed, z: east.z * speed };
  s.up = { x: up.x, y: up.y, z: up.z };
  s.heading = { x: east.x, y: east.y, z: east.z };
  s.speed = speed;
  s.mode = 'airborne';
  return s;
}

/** Write a hero at chart (x, h, z) with velocity (east, up, south) m/s into `s`. */
function place(s: PlayerSnapshot, x: number, h: number, z: number, ve: number, vu: number, vs: number, mode: PlayerMode): PlayerSnapshot {
  const p = at(x, h, z);
  const { east, up, south } = axes(x, z);
  s.position = { x: p.x, y: p.y, z: p.z };
  s.velocity = {
    x: east.x * ve + up.x * vu + south.x * vs,
    y: east.y * ve + up.y * vu + south.y * vs,
    z: east.z * ve + up.z * vu + south.z * vs,
  };
  const hv = Math.hypot(ve, vs) || 1;
  s.heading = { x: (east.x * ve + south.x * vs) / hv, y: (east.y * ve + south.y * vs) / hv, z: (east.z * ve + south.z * vs) / hv };
  s.up = { x: up.x, y: up.y, z: up.z };
  s.speed = Math.hypot(ve, vu, vs);
  s.mode = mode;
  return s;
}

/** A box in chart metres (x, z extents, from `y0` to `y1` above the ground) in the static world's collider format. */
function box(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, objectId: number, surface: string): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate(0, (y0 + y1) / 2, 0);
  g.applyMatrix4(new THREE.Matrix4().fromArray(placementMatrix((x0 + x1) / 2, (z0 + z1) / 2)));
  const n = g.getAttribute('position').count;
  g.setAttribute('objectId', new THREE.Float32BufferAttribute(new Float32Array(n).fill(objectId), 1));
  g.setAttribute('surface', new THREE.Float32BufferAttribute(new Float32Array(n).fill(SURFACE_KINDS.indexOf(surface as never)), 1));
  return g;
}

const ASPECT = 844 / 390;

/** Where `p` lands on screen for `pose` (normalised device coordinates on a phone held sideways); z ≤ 0 is behind. */
function project(pose: CameraPose, p: Vec3): { x: number; y: number; z: number } {
  const f = new THREE.Vector3(pose.target.x - pose.position.x, pose.target.y - pose.position.y, pose.target.z - pose.position.z).normalize();
  const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(pose.up.x, pose.up.y, pose.up.z)).normalize();
  const u = new THREE.Vector3().crossVectors(r, f);
  const d = new THREE.Vector3(p.x - pose.position.x, p.y - pose.position.y, p.z - pose.position.z);
  const z = d.dot(f);
  const t = Math.tan((pose.fov * Math.PI) / 360);
  return { x: d.dot(r) / (z * t * ASPECT), y: d.dot(u) / (z * t), z };
}

/** The view's pitch (deg, positive looking up) against the horizon at the camera. */
function viewPitch(pose: CameraPose): number {
  const f = new THREE.Vector3(pose.target.x - pose.position.x, pose.target.y - pose.position.y, pose.target.z - pose.position.z).normalize();
  const up = new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z).normalize();
  return (Math.asin(f.dot(up)) * 180) / Math.PI;
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Run the simulation with a bot as the app does: render frames of `dt`, the rig after each. */
function playFrames(world: WorldQuery, seconds: number, onFrame: (pose: CameraPose, sim: Simulation, alpha: number) => void): void {
  const sim = new Simulation(world, { spawn: chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]) });
  const bot = new MasherBot({ seed: 5 });
  const rig = new CameraRig(world);
  rig.reset(sim.snapshot);
  let game = 0;
  while (game < seconds) {
    game += 1 / 60;
    sim.clearEvents();
    while (sim.time + SIM_DT <= game + 1e-9) {
      bot.act(sim);
      sim.step();
    }
    const alpha = Math.min(1, Math.max(0, (game - sim.time) / SIM_DT));
    onFrame(rig.update(1 / 60, sim.previous, sim.snapshot, alpha, sim.events), sim, alpha);
  }
}

describe('camera rig (DESIGN §8)', () => {
  it('sits behind and above the hero, further back and wider at speed', () => {
    const world = standIn().query;
    for (const [speed, fovMin, fovMax] of [
      [0, CAMERA.fovRest - 0.5, CAMERA.fovRest + 0.5],
      [45, CAMERA.fovFast - 1, CAMERA.fovFast + 0.5],
    ] as const) {
      const rig = new CameraRig(world);
      const s = hero(300, 30, 0, speed);
      rig.reset(s);
      const pose = rig.update(1 / 60, s, s, 1, []);
      const { east, up } = axes(300, 0);
      const d = { x: pose.position.x - s.position.x, y: pose.position.y - s.position.y, z: pose.position.z - s.position.z };
      const back = -(d.x * east.x + d.y * east.y + d.z * east.z);
      const above = d.x * up.x + d.y * up.y + d.z * up.z;
      expect(back).toBeGreaterThan(CAMERA.distanceRest - 1.5);
      expect(back).toBeLessThan(CAMERA.distanceFast + 0.5);
      expect(above).toBeGreaterThan(0.5);
      expect(pose.fov).toBeGreaterThan(fovMin);
      expect(pose.fov).toBeLessThan(fovMax);
      // Looks ahead of the hero, not at it.
      const ahead = (pose.target.x - s.position.x) * east.x + (pose.target.y - s.position.y) * east.y + (pose.target.z - s.position.z) * east.z;
      expect(ahead).toBeGreaterThanOrEqual(speed > 0 ? 5 : -0.01);
    }
  });

  it('never ends up inside a building or behind a wall: gets out of the way of one behind the hero', () => {
    const world = standIn().query;
    const rig = new CameraRig(world);
    const contacts = [newSphereContact(), newSphereContact()];
    const hit = newRayHit();
    // In the cross street at x≈250, 20 m up and just south of the avenue, facing east: the wanted
    // camera position, 6.5 m behind, lies inside the corner building that ends at x≈240.
    let outOfTheWay = 0;
    for (let i = 0; i < 40; i++) {
      const s = hero(241 + i * 0.5, 20, 30, 2);
      rig.reset(s);
      const pose = rig.update(1 / 60, s, s, 1, []);
      expect(world.collideSphere(pose.position, 0.1, contacts)).toBe(0);
      const d = distance(pose.position, s.position);
      const dir = { x: (pose.position.x - s.position.x) / d, y: (pose.position.y - s.position.y) / d, z: (pose.position.z - s.position.z) / d };
      expect(world.raycast(s.position, dir, d, hit)).toBe(false);
      // Pulled in, or risen over the hero: either way not 6.5 m straight back.
      const { east } = axes(241 + i * 0.5, 30);
      const back = -((pose.position.x - s.position.x) * east.x + (pose.position.y - s.position.y) * east.y + (pose.position.z - s.position.z) * east.z);
      if (back < CAMERA.distanceRest - 1) outOfTheWay++;
    }
    expect(outOfTheWay).toBeGreaterThan(5);
  });

  /** Down an avenue at 25 m/s, rising and falling 6 m every 2 s: the vertical speed swings between ±19 m/s like a pendulum's. */
  const chain = (calm: boolean) => {
    const rig = new CameraRig(openWorld());
    rig.reduceMotion = calm;
    const s = newPlayerSnapshot();
    const seen: { t: number; pitch: number; y: number; climb: number }[] = [];
    const w = Math.PI;
    for (let i = 0; i <= 6 * 60; i++) {
      const t = i / 60;
      const climb = 6 * w * Math.cos(w * t);
      place(s, 300 + 25 * t, 25 + 6 * Math.sin(w * t), 0, 25, climb, 0, 'swinging');
      if (i === 0) rig.reset(s);
      const pose = rig.update(1 / 60, s, s, 1, []);
      if (t >= 2) seen.push({ t, pitch: viewPitch(pose), y: project(pose, s.position).y, climb });
    }
    const range = (a: number[]) => Math.max(...a) - Math.min(...a);
    let fastest = 0;
    for (let i = 1; i < seen.length; i++) fastest = Math.max(fastest, Math.abs(seen[i].pitch - seen[i - 1].pitch) * 60);
    return { seen, pitches: range(seen.map((x) => x.pitch)), fastest, ys: seen.map((x) => x.y), range };
  };

  it('goes along with every arc of a chain of swings: down into it, up out of it, the hero moving in the view', () => {
    const { seen, pitches, fastest, ys, range } = chain(false);
    // It looks up on the way up and down on the way down, close behind the hero, and gently.
    expect(pitches).toBeGreaterThan(10);
    expect(pitches).toBeLessThan(18);
    expect(fastest).toBeLessThan(35);
    const highest = seen.filter((x) => x.t < 4).reduce((a, b) => (b.pitch > a.pitch ? b : a));
    const steepest = seen.filter((x) => x.t < 4).reduce((a, b) => (b.climb > a.climb ? b : a));
    expect(Math.abs(((highest.t - steepest.t + 1) % 2) - 1)).toBeLessThan(0.42);
    // The hero rises in the view as it climbs and drops as it falls, and stays below the middle.
    expect(range(ys)).toBeGreaterThan(0.05);
    expect(range(ys)).toBeLessThan(0.3);
    expect(Math.max(...ys)).toBeLessThan(0);
    expect(Math.min(...ys)).toBeGreaterThan(-0.45);
  });

  it('keeps the horizon and the hero still through the same arcs with reduced motion', () => {
    const { pitches, fastest, ys, range } = chain(true);
    expect(pitches).toBeLessThan(8);
    expect(fastest).toBeLessThan(12);
    expect(range(ys)).toBeLessThan(0.06);
    expect(Math.max(...ys)).toBeLessThan(0);
    expect(Math.min(...ys)).toBeGreaterThan(-0.4);
  });

  it('looks into a turn before the hero has gone round it', () => {
    // 30 m round at 22 m/s: the view leads the way the hero is going at each moment, a little.
    const rig = new CameraRig(openWorld());
    const s = newPlayerSnapshot();
    const w = 22 / 30;
    let behind = 0;
    for (let i = 0; i <= 4 * 60; i++) {
      const a = (w * i) / 60;
      place(s, 300 + 30 * Math.sin(a), 20, 30 - 30 * Math.cos(a), 22 * Math.cos(a), 0, 22 * Math.sin(a), 'swinging');
      if (i === 0) rig.reset(s);
      const pose = rig.update(1 / 60, s, s, 1, []);
      const to = new THREE.Vector3(pose.target.x - pose.position.x, pose.target.y - pose.position.y, pose.target.z - pose.position.z);
      const up = new THREE.Vector3(s.up.x, s.up.y, s.up.z);
      const v = new THREE.Vector3(s.velocity.x, s.velocity.y, s.velocity.z);
      to.addScaledVector(up, -to.dot(up)).normalize();
      v.addScaledVector(up, -v.dot(up)).normalize();
      behind = (Math.acos(Math.min(1, to.dot(v))) * 180) / Math.PI;
    }
    // Trailing by a spring alone it would be more than twenty degrees behind.
    expect(behind).toBeLessThan(12);
  });

  it('passes through a tree and a lamp post without a pop, but not through a wall', () => {
    // Running east down the middle of a street under a tree's crown and a street lamp's arm: the
    // line of sight to the camera, 7 m behind and above, goes through both. The same shapes as a
    // building (an overhang) make it duck in.
    const run = (objectIds: [number, number], surfaces: [string, string]) => {
      const tree = box(305, 308, -1.5, 1.5, 2.2, 8, objectIds[0], surfaces[0]);
      const lamp = box(312, 312.3, -0.6, 0.6, 2.2, 6, objectIds[1], surfaces[1]);
      const world = openWorld([tree, lamp]);
      const rig = new CameraRig(world);
      const s = newPlayerSnapshot();
      const hit = newRayHit();
      let throughProp = 0;
      let largestStep = 0;
      let closest = Infinity;
      let last = -1;
      for (let i = 0; i <= 3 * 60; i++) {
        const t = i / 60;
        place(s, 300 + 9 * t, 1, 0, 9, 0, 0, 'running');
        if (i === 0) rig.reset(s);
        const pose = rig.update(1 / 60, s, s, 1, []);
        const d = distance(pose.position, s.position);
        if (last >= 0) largestStep = Math.max(largestStep, Math.abs(d - last));
        last = d;
        closest = Math.min(closest, d);
        const dir = { x: (pose.position.x - s.position.x) / d, y: (pose.position.y - s.position.y) / d, z: (pose.position.z - s.position.z) / d };
        if (world.raycast(s.position, dir, d, hit)) throughProp++;
      }
      return { throughProp, largestStep, closest };
    };
    const props = run([OBJECT_IDS.TREES + 3, OBJECT_IDS.FURNITURE + 1], ['tree', 'prop']);
    expect(props.throughProp).toBeGreaterThan(5);
    expect(props.largestStep).toBeLessThan(0.02);
    expect(props.closest).toBeGreaterThan(CAMERA.distanceRest - 0.3);
    const walls = run([7, 8], ['wall', 'wall']);
    expect(walls.throughProp).toBe(0);
    expect(walls.closest).toBeLessThan(CAMERA.distanceRest - 1);
  });

  it('does not stay on top of a hero that has turned its back to a wall', () => {
    // Along the foot of a 60 m facade, and then away from it at a crawl: the wall is where the
    // camera should be. It cannot help being pulled in, but the way over the hero is free.
    const world = openWorld([box(280, 298, -40, 40, 0, 60, 7, 'wall')]);
    const rig = new CameraRig(world);
    const s = newPlayerSnapshot();
    let close = 0;
    let furthest = 0;
    for (let i = 0; i <= 3 * 60; i++) {
      const t = i / 60;
      if (t < 1) place(s, 300, 1, 4 * t - 4, 0, 0, 4, 'running');
      else place(s, 300 + 0.4 * (t - 1), 1, 0, 0.4, 0, 0, 'running');
      if (i === 0) rig.reset(s);
      const pose = rig.update(1 / 60, s, s, 1, []);
      const d = distance(pose.position, s.position);
      if (d < 3) close++;
      if (t > 2) furthest = Math.max(furthest, d);
    }
    expect(close / 60).toBeLessThan(0.5);
    // And there it has a good look at it from above.
    expect(furthest).toBeGreaterThan(CAMERA.distanceRest * 0.9);
  });

  it('turns to the house an arm hauls the car up, looks up at its edge, and is level again on the roof (DESIGN §3.12)', () => {
    const { east, south } = axes(0, 14);
    const high = 32;
    const world = openWorld([box(-20, 20, -24, 0, 0, high, 7, 'wall')]);
    // Its nose along the road to the east, the house beside it to the north.
    const sim = new Simulation(world, { spawn: { position: at(0, 0.65, 14), heading: east.clone() } });
    sim.setControls('stick');
    sim.setStick(south.clone().negate(), 1);
    const rig = new CameraRig(world);
    rig.reset(sim.snapshot);
    const north = (pose: CameraPose): number => {
      const f = new THREE.Vector3(pose.target.x - pose.position.x, pose.target.y - pose.position.y, pose.target.z - pose.position.z);
      const up = new THREE.Vector3(sim.snapshot.up.x, sim.snapshot.up.y, sim.snapshot.up.z);
      return f.addScaledVector(up, -f.dot(up)).normalize().dot(south) * -1;
    };
    let steepest = -90, seen = 0, frames = 0, out = 0;
    let pose = rig.update(1 / 60, sim.previous, sim.snapshot, 1, []);
    expect(north(pose)).toBeLessThan(0.2);
    sim.pushAction({ kind: 'press', time: sim.inputClockNow() });
    for (let i = 0; i < 60 * 4; i++) {
      sim.clearEvents();
      sim.step();
      sim.step();
      if (i === 12) sim.pushAction({ kind: 'release', time: sim.inputClockNow() });
      if (sim.snapshot.supported && sim.snapshot.altitude > high - 2) sim.setStick(null, 0);
      pose = rig.update(1 / 60, sim.previous, sim.snapshot, 1, sim.events);
      const hero = project(pose, sim.snapshot.position);
      if (hero.z <= 0 || Math.abs(hero.x) > 0.95 || Math.abs(hero.y) > 0.95) out++;
      const { haul } = sim.snapshot;
      if (!haul.on) continue;
      frames++;
      steepest = Math.max(steepest, viewPitch(pose));
      const edge = project(pose, haul.point);
      if (edge.z > 0 && Math.abs(edge.x) < 1 && Math.abs(edge.y) < 1) seen++;
    }
    expect(sim.snapshot.supported).toBe(true);
    expect(sim.snapshot.altitude).toBeGreaterThan(high - 2);
    expect(frames).toBeGreaterThan(40);
    expect(out).toBe(0);
    expect(steepest).toBeGreaterThan(8);
    expect(seen / frames).toBeGreaterThan(0.4);
    // Up there it looks the way the car came, over the roof.
    expect(north(pose)).toBeGreaterThan(0.8);
    expect(Math.abs(viewPitch(pose))).toBeLessThan(20);
  });

  it('climbs over a hero dropping off a roof instead of diving in at its back', () => {
    // A 60 m block; the hero runs south off its roof edge and falls along the facade, too close
    // to it for the camera to stay behind: it must rise, never jump, never lose the hero.
    const building = box(280, 320, -40, -15, 0, 60, 7, 'wall');
    const world = openWorld([building]);
    const s0 = at(300, 61, -17);
    const { south } = axes(300, -17);
    const sim = new Simulation(world, { spawn: { position: { x: s0.x, y: s0.y, z: s0.z }, heading: { x: south.x, y: south.y, z: south.z } } });
    sim.player.standing = false;
    const rig = new CameraRig(world);
    rig.reset(sim.snapshot);
    const contacts = [newSphereContact(), newSphereContact()];
    const hit = newRayHit();
    let game = 0;
    let largestStep = 0;
    let steepest = 0;
    let last = -1;
    let hidden = 0;
    while (game < 3.5) {
      game += 1 / 60;
      while (sim.time + SIM_DT <= game + 1e-9) sim.step();
      const pose = rig.update(1 / 60, sim.previous, sim.snapshot, Math.min(1, (game - sim.time) / SIM_DT), sim.events);
      const p = sim.snapshot.position;
      const d = distance(pose.position, p);
      if (last >= 0) largestStep = Math.max(largestStep, Math.abs(d - last));
      last = d;
      steepest = Math.min(steepest, viewPitch(pose));
      expect(world.collideSphere(pose.position, 0.1, contacts)).toBe(0);
      const dir = { x: (pose.position.x - p.x) / d, y: (pose.position.y - p.y) / d, z: (pose.position.z - p.z) / d };
      if (world.raycast(p, dir, d, hit)) hidden++;
    }
    expect(sim.snapshot.altitude).toBeLessThan(30);
    expect(hidden).toBe(0);
    expect(largestStep).toBeLessThan(0.5);
    expect(steepest).toBeLessThan(-30);
  });

  it('keeps the hero in the middle of the screen through a minute of mashing in the city', () => {
    const world = standIn().query;
    let frames = 0;
    let outside = 0;
    let off = 0;
    const p = { x: 0, y: 0, z: 0 };
    playFrames(world, 60, (pose, sim, alpha) => {
      const a = sim.previous.position;
      const b = sim.snapshot.position;
      p.x = a.x + (b.x - a.x) * alpha;
      p.y = a.y + (b.y - a.y) * alpha;
      p.z = a.z + (b.z - a.z) * alpha;
      const s = project(pose, p);
      frames++;
      if (s.z <= 0 || Math.abs(s.x) > 1 || Math.abs(s.y) > 1) off++;
      if (s.z <= 0 || Math.abs(s.x) > 0.5 || Math.abs(s.y) > 0.5) outside++;
    });
    expect(off).toBe(0);
    expect(outside / frames).toBeLessThan(0.01);
  }, 60_000);

  it('turns and zooms the same at any frame rate', () => {
    // A climbing turn, 30 m round at 20 m/s, played at 60 fps, at 30 fps and at an uneven 50/75 fps.
    const pathAt = (s: PlayerSnapshot, t: number) => {
      const a = (20 / 30) * t;
      place(s, 300 + 30 * Math.sin(a), 20 + 2 * t, 30 - 30 * Math.cos(a), 20 * Math.cos(a), 2, 20 * Math.sin(a), 'swinging');
    };
    const play = (dts: number[]) => {
      const rig = new CameraRig(openWorld());
      const prev = newPlayerSnapshot();
      const cur = newPlayerSnapshot();
      pathAt(cur, 0);
      rig.reset(cur);
      let t = 0;
      let pose = rig.pose;
      for (const dt of dts) {
        copyPlayerSnapshot(cur, prev);
        t += dt;
        pathAt(cur, t);
        pose = rig.update(dt, prev, cur, 1, []);
      }
      return { position: { ...pose.position }, target: { ...pose.target }, fov: pose.fov };
    };
    const steady = play(Array.from({ length: 240 }, () => 1 / 60));
    const slow = play(Array.from({ length: 120 }, () => 1 / 30));
    const uneven = play(Array.from({ length: 240 }, (_, i) => (i % 2 ? 1 / 75 : 1 / 50)));
    for (const other of [slow, uneven]) {
      expect(distance(other.position, steady.position)).toBeLessThan(0.1);
      expect(Math.abs(other.fov - steady.fov)).toBeLessThan(0.2);
      const da = new THREE.Vector3(steady.target.x - steady.position.x, steady.target.y - steady.position.y, steady.target.z - steady.position.z).normalize();
      const db = new THREE.Vector3(other.target.x - other.position.x, other.target.y - other.position.y, other.target.z - other.position.z).normalize();
      expect((Math.acos(Math.min(1, da.dot(db))) * 180) / Math.PI).toBeLessThan(0.5);
    }
  });

  it('leaves the simulation as it was: the same steps with or without a camera on its world', () => {
    const world = standIn().query;
    const run = (withRig: boolean) => {
      const sim = new Simulation(world, { spawn: chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]) });
      const bot = new MasherBot({ seed: 9 });
      const rig = withRig ? new CameraRig(world) : null;
      rig?.reset(sim.snapshot);
      const out: string[] = [];
      for (let i = 0; i < 120 * 20; i++) {
        bot.act(sim);
        sim.step();
        if (rig && i % 2 === 1) rig.update(1 / 60, sim.previous, sim.snapshot, 0.5, sim.events);
        sim.clearEvents();
        const s = sim.snapshot;
        out.push([s.mode, s.position.x, s.position.y, s.position.z, s.velocity.x, s.velocity.y, s.velocity.z, s.targetLeft.point.x, s.targetRight.point.z].join(','));
      }
      return out;
    };
    const a = run(false);
    const b = run(true);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) expect(`step ${i}: ${b[i]}`).toBe(`step ${i}: ${a[i]}`);
  }, 60_000);

  it('dives in from orbit to the chase pose over the planet, not through it', () => {
    const world = standIn().query;
    const rig = new CameraRig(world);
    const s = hero(300, 30, 0, 20);
    rig.reset(s);
    const orbit = newCameraPose();
    orbit.position = { x: 2600, y: 1400, z: 1800 };
    orbit.target = { x: 0, y: 0, z: 0 };
    orbit.up = { x: 0, y: 1, z: 0 };
    orbit.fov = 40;
    rig.startDiveIn(orbit, 2);
    const prev = newPlayerSnapshot();
    copyPlayerSnapshot(s, prev);
    const first = rig.update(1 / 60, prev, s, 1, []);
    expect(Math.hypot(first.position.x - 2600, first.position.y - 1400, first.position.z - 1800)).toBeLessThan(50);
    let lowest = Infinity;
    for (let i = 0; i < 130; i++) {
      const pose = rig.update(1 / 60, prev, s, 1, []);
      lowest = Math.min(lowest, Math.hypot(pose.position.x, pose.position.y, pose.position.z));
    }
    expect(rig.divingIn).toBe(false);
    expect(lowest).toBeGreaterThan(700);
    const chase = new CameraRig(world);
    chase.reset(s);
    const end = rig.update(1 / 60, prev, s, 1, []);
    const want = chase.update(1 / 60, prev, s, 1, []);
    expect(Math.hypot(end.position.x - want.position.x, end.position.y - want.position.y, end.position.z - want.position.z)).toBeLessThan(0.5);
  });
});
