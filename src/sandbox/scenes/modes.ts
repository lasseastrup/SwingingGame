/**
 * `?scene=modes`: the game modes' content on the real city (workstream H): a course's rings, start
 * line and goal, or Free Swing's sparks, over the real layout, roads and buildings (built here, the
 * buildings in their worker, a few seconds in software WebGL).
 *
 *   course=<id>|sparks   which course to show (default rings-avenue): rings-avenue, rings-corners,
 *                        rings-ring, rings-oldtown, rings-slalom, circuit, summit, flow-level3,
 *                        flow-perfect10; `sparks` shows Free Swing's sparks
 *   view=<name>          the opening camera: overview (default), start, ring<N>, spark<N>, goal, line,
 *                        street, spawn
 *   seed=<n>             the city's seed, on the default planet (default 5150: the game's city)
 *   play=1               run the planner bot on the course at load and show the hero flying it
 *
 * Hooks (`h.sandbox(name, ...)`): `view(name)`; `flyAt(fraction)` puts the camera on the course's
 * fly-through line (through the rings, up the Needle, round the City Circuit) at that fraction;
 * `fly(seconds)` flies the whole line in real time; `play(maxSeconds?)` runs the planner on the
 * course (blocking) and returns its result; `playAt(t)` shows the hero at time t of that run, with
 * the game's chase camera; `stats()`.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { copyPlayerSnapshot, newPlayerSnapshot, DEFAULT_SETTINGS, type GameEvent, type PlayerSnapshot } from '../../contracts/game';
import type { Vec3 } from '../../contracts/world';
import { StandInLights } from '../../render/litMaterial';
import { CameraRig } from '../../sim/camera';
import { GROUND_RADIUS, chartToLocal, frameAt, localToChart, newFrame } from '../../world/chart';
import { DEFAULT_PLANET_SEED, defaultCityOutline } from '../../world/planet/config';
import { beyondOutlineAt } from '../../world/site';
import { generateCityBuildings } from '../../world/buildings/city';
import { generateCityPlan } from '../../world/layout/index';
import { StaticWorldQuery, sphereGround } from '../../world/physics/staticWorld';
import { StreetIndex } from '../../world/streets';
import { buildCityRoads, FurnitureView, RoadsView, treeAnchors, treeColliders } from '../../world/roads/index';
import { generateContent } from '../../world/content/generate';
import { roofAt } from '../../world/content/sparks';
import type { Course } from '../../world/content/types';
import { createCharacterView, type HeroView } from '../../character/view';
import { createEffectsView, type FxView } from '../../fx/view';
import { ChallengeMode } from '../../modes/challenge';
import { challengeById } from '../../modes/challenges';
import { FreeSwingMode } from '../../modes/free';
import { ModesView } from '../../modes/view';
import { goalFor } from '../../modes/bot/goals';
import { PlannerBot } from '../../modes/bot/planner';
import { runCourse, type CourseRun } from '../../modes/bot/run';
import { SIM_DT } from '../../sim/simulation';

export default async function modes(ctx: SandboxContext): Promise<void> {
  const seed = Number(ctx.params.get('seed') ?? DEFAULT_PLANET_SEED);
  const which = ctx.params.get('course') ?? 'rings-avenue';
  const t0 = performance.now();

  // --- The real city ------------------------------------------------------------------------------
  const city = generateCityPlan(seed);
  const roads = buildCityRoads(city);
  const roadsView = new RoadsView(roads.chunks);
  ctx.scene.add(roadsView.group);
  const furniture = new FurnitureView(roads.furniture);
  ctx.scene.add(furniture.group);
  const buildings = await generateCityBuildings(city.layout, { lod: { renderer: ctx.renderer } });
  for (const cell of buildings.cells) guardCompileHook(cell.material as THREE.Material);
  ctx.scene.add(buildings.group);
  ctx.scene.add(groundSphere());
  const query = new StaticWorldQuery({
    colliders: [buildings.colliders, treeColliders(roads.furniture.trees)],
    anchors: [...buildings.anchors, ...treeAnchors(roads.furniture.trees)],
    ground: sphereGround(GROUND_RADIUS),
    groundSphereRadius: GROUND_RADIUS,
    streets: new StreetIndex(city.layout.streets),
  });
  const t1 = performance.now();
  const content = generateContent({ seed, layout: city.layout, query });
  const t2 = performance.now();

  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  ctx.scene.background = new THREE.Color(0x9ec3ea);
  ctx.camera.near = 0.3;
  ctx.camera.far = 20000;
  ctx.camera.fov = 62;
  ctx.camera.updateProjectionMatrix();

  // --- The mode and its view ----------------------------------------------------------------------
  const view = new ModesView(content);
  ctx.scene.add(view.root);
  const course: Course | null = which === 'sparks' ? null : (content.courses[which] ?? null);
  const descriptor = course ? challengeById(course.id) : undefined;
  const mode = course && descriptor ? new ChallengeMode(descriptor, course) : new FreeSwingMode(content.sparks, content.freeSpawn);
  view.setMode(mode);

  // --- Cameras --------------------------------------------------------------------------------------
  const sunFor = (p: Vec3) => {
    const c = localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    const f = frameAt(c.x, c.z, newFrame());
    // An afternoon sun from the south-west of wherever we look, so every view is lit alike.
    const d = new THREE.Vector3(f.east.x, f.east.y, f.east.z).multiplyScalar(-0.45).add(new THREE.Vector3(f.up.x, f.up.y, f.up.z).multiplyScalar(0.62)).add(new THREE.Vector3(f.south.x, f.south.y, f.south.z).multiplyScalar(0.55));
    lights.setSun(d);
    furniture.updateLighting(d);
  };
  const lookAt = (eye: Vec3, target: Vec3) => {
    const r = Math.hypot(eye.x, eye.y, eye.z);
    ctx.lookAt([eye.x, eye.y, eye.z], [target.x, target.y, target.z], [eye.x / r, eye.y / r, eye.z / r]);
    sunFor(target);
  };
  const local = (x: number, h: number, z: number) => chartToLocal(x, h, z, { x: 0, y: 0, z: 0 });
  const chartOf = (p: Vec3) => localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
  const fly = flyLine(course, content.freeSpawn.position);

  const views: Record<string, () => void> = {
    overview: () => {
      if (!course) {
        const c = chartOf(content.freeSpawn.position);
        lookAt(local(c.x - 260, 260, c.z + 160), local(c.x + 120, 0, c.z - 20));
        return;
      }
      if (course.kind === 'summit') {
        views.goal();
        return;
      }
      if (course.kind === 'lap') {
        // Above the avenue behind the start line, looking along it through the gate.
        const a = chartOf(course.line.a);
        lookAt(local(a.x - 45, 32, a.z - 18), local(a.x + 30, 2, a.z + 7));
        return;
      }
      // High over the course's first third, looking steeply down toward its middle: the rings hang
      // in street canyons, which only show from well above the roofs.
      const pts = fly.points;
      const a = chartOf(pts[Math.floor(pts.length * 0.15)]);
      const m = chartOf(pts[Math.floor(pts.length * 0.5)]);
      const dx = m.x - a.x;
      const dz = m.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      let roofs = 0;
      for (const p of pts) {
        const c = chartOf(p);
        roofs = Math.max(roofs, roofAt(query, c.x + 25, c.z + 25)?.height ?? 0, roofAt(query, c.x - 25, c.z - 25)?.height ?? 0);
      }
      const h = Math.max(140, roofs * 1.6 + 60);
      lookAt(local(a.x - (dx / l) * h * 0.25, h, a.z - (dz / l) * h * 0.25), local(m.x, 0, m.z));
    },
    start: () => {
      const p = course ? course.start : content.freeSpawn;
      const h = p.heading;
      const up = unit(p.position);
      const eye = add(add(p.position, h, -9), up, 4);
      lookAt(eye, add(add(p.position, h, 40), up, 8));
    },
    line: () => views.start(),
    goal: () => {
      if (course?.kind !== 'summit') return views.overview();
      const g = chartOf(course.goal);
      const s = chartOf(course.start.position);
      const dx = g.x - s.x;
      const dz = g.z - s.z;
      const l = Math.hypot(dx, dz) || 1;
      lookAt(local(g.x - (dx / l) * 70 - (dz / l) * 60, g.y + 15, g.z - (dz / l) * 70 + (dx / l) * 60), local(g.x, g.y - 25, g.z));
    },
    street: () => {
      const c = chartOf(content.tutorial.start.position);
      lookAt(local(c.x - 30, 12, c.z + 5), local(c.x + 80, 12, c.z));
    },
    spawn: () => {
      const p = content.freeSpawn;
      lookAt(add(add(p.position, p.heading, -6), unit(p.position), 2.5), add(add(p.position, p.heading, 30), unit(p.position), 1));
    },
  };
  const goView = (name: string) => {
    // spark<N>: 20 m from spark N, looking at it from the street side, a little below.
    const spark = /^spark(\d+)$/.exec(name);
    if (spark) {
      const sp = content.sparks[Math.min(content.sparks.length - 1, Number(spark[1]))].position;
      const c = chartOf(sp);
      lookAt(local(c.x - 16, Math.max(2, c.y - 4), c.z + 9), sp);
      return;
    }
    const ring = /^ring(\d+)$/.exec(name);
    if (ring && course?.kind === 'rings') {
      const r = course.rings[Math.min(course.rings.length - 1, Number(ring[1]))];
      const up = unit(r.center);
      lookAt(add(add(r.center, r.normal, -26), up, 3), add(r.center, r.normal, 10));
      return;
    }
    (views[name] ?? views.overview)();
  };
  goView(ctx.params.get('view') ?? 'overview');

  const camAt = (f: number) => {
    const p = fly.at(f);
    const q = fly.at(Math.min(1, f + 18 / fly.length));
    lookAt(p, q.distanceTo(p) > 0.5 ? q : add(p, unit(p), 1));
  };

  // --- Playing the course with the planner, and showing the run --------------------------------
  let run: { result: CourseRun; frames: PlayerSnapshot[]; events: GameEvent[][] } | null = null;
  let hero: HeroView | null = null;
  let fx: FxView | null = null;
  const play = (maxSeconds = 240) => {
    if (!course || !descriptor) return null;
    const frames: PlayerSnapshot[] = [];
    const events: GameEvent[][] = [];
    const planner = new PlannerBot({ goal: goalFor(course) });
    const result = runCourse(query, descriptor, course, planner, {
      seconds: maxSeconds,
      onStep: (sim) => {
        frames.push(copyPlayerSnapshot(sim.snapshot, newPlayerSnapshot()));
        events.push([...sim.events]);
      },
    });
    run = { result, frames, events };
    return { finished: result.finished, time: result.time, medal: result.medal, simSeconds: result.simSeconds, wallMs: Math.round(result.wallMs) };
  };
  const rig = new CameraRig(query);
  const playAt = (t: number) => {
    if (!run) return null;
    hero?.root.removeFromParent();
    hero?.dispose();
    fx?.root.removeFromParent();
    fx?.dispose();
    hero = createCharacterView();
    fx = createEffectsView({ hero });
    fx.applySettings(DEFAULT_SETTINGS);
    ctx.scene.add(hero.root, fx.root);
    const end = Math.min(run.frames.length - 1, Math.round(t / SIM_DT));
    const from = Math.max(1, end - Math.round(3 / SIM_DT));
    // Replay the last few seconds a frame (two steps) at a time: the springs and the rig settle.
    const replayMode = course && descriptor ? new ChallengeMode(descriptor, course) : null;
    if (replayMode) view.setMode(replayMode);
    const out: GameEvent[] = [];
    rig.reset(run.frames[from - 1]);
    for (let i = 1; i <= end; i++) {
      out.length = 0;
      replayMode?.update(SIM_DT, run.frames[i], run.events[i], out);
      for (const e of out) view.onEvent(e);
      if (i < from) continue;
      for (const e of run.events[i]) {
        hero.onEvent(e);
        fx.onEvent(e);
      }
      if ((i - from) % 2 === 1 || i === end) {
        hero.update(run.frames[i - 1], run.frames[i], 0.999, 1 / 60);
        const pose = rig.update(1 / 60, run.frames[i - 1], run.frames[i], 0.999, run.events[i]);
        ctx.camera.up.set(pose.up.x, pose.up.y, pose.up.z);
        ctx.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
        ctx.camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
        ctx.camera.fov = pose.fov;
        ctx.camera.updateProjectionMatrix();
        ctx.camera.updateMatrixWorld();
        fx.update(run.frames[i - 1], run.frames[i], 0.999, 1 / 60, ctx.camera);
        view.update(1 / 60);
      }
    }
    sunFor(run.frames[end].position);
    const s = run.frames[end];
    return { t: s.time, mode: s.mode, speed: +s.speed.toFixed(1), next: replayMode?.next ?? 0, timer: +(replayMode?.status.timer ?? 0).toFixed(2) };
  };
  if (ctx.params.get('play') === '1') play();

  // --- Frame loop and hooks -------------------------------------------------------------------------
  let flying: { start: number; seconds: number; resolve: () => void } | null = null;
  ctx.onFrame((dt) => {
    view.update(dt);
    if (flying) {
      const f = Math.min(1, (performance.now() - flying.start) / 1000 / flying.seconds);
      camAt(f);
      if (f >= 1) {
        flying.resolve();
        flying = null;
      }
    }
    ctx.camera.updateMatrixWorld();
    buildings.lod.update(ctx.camera, ctx.renderer.domElement.height);
    roadsView.update(ctx.camera.position);
  });
  ctx.hook('view', (name: string) => goView(name));
  ctx.hook('flyAt', (f: number) => camAt(Math.max(0, Math.min(1, f))));
  ctx.hook('fly', (seconds = 20) => new Promise<void>((resolve) => (flying = { start: performance.now(), seconds, resolve })));
  ctx.hook('play', (maxSeconds?: number) => play(maxSeconds));
  ctx.hook('playAt', (t: number) => playAt(t));
  ctx.hook('settled', () => buildings.lod.settled());
  const info = () => ({
    course: which,
    cityMs: Math.round(t1 - t0),
    contentMs: Math.round(t2 - t1),
    sparks: content.sparks.length,
    rings: course?.kind === 'rings' ? course.rings.length : 0,
    length: course ? Math.round(course.length) : 0,
    warnings: content.warnings,
    drawCalls: modesDrawCalls(view.root),
  });
  ctx.hook('stats', info);

  // Let the nearest shells stream in before the first screenshot.
  const t3 = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      ctx.camera.updateMatrixWorld();
      buildings.lod.update(ctx.camera, ctx.renderer.domElement.height);
      if (buildings.lod.settled() || performance.now() - t3 > 15000) resolve();
      else setTimeout(tick, 50);
    };
    tick();
  });
  ctx.ready(info());
}

/**
 * Work round a recursion in main between the buildings' massing material and the lit-material
 * factory (seen in `?scene=buildings` too): the massing hook calls the factory's hook it captured,
 * which calls the massing hook again. Re-entering it is skipped here, so the facade shader compiles;
 * once main fixes the chain this guard never trips.
 */
function guardCompileHook(m: THREE.Material): void {
  const lit = m as THREE.Material & { userCompile?: ((shader: never, renderer: never) => void) | null };
  const inner = lit.userCompile;
  if (!inner) return;
  let depth = 0;
  m.onBeforeCompile = (shader, renderer) => {
    if (depth > 0) return;
    depth++;
    try {
      inner.call(m, shader as never, renderer as never);
    } finally {
      depth--;
    }
  };
}

/** Visible meshes under the modes' root: its draw calls. */
function modesDrawCalls(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh && ((o as THREE.InstancedMesh).count ?? 1) > 0) n++;
  });
  return n;
}

/**
 * The camera's line through a course: from above the start through every ring (or up the Needle, or
 * along the Lap's avenue at 30 m), as a smooth curve; Free Swing gets a loop over the spawn.
 */
function flyLine(course: Course | null, spawn: Vec3): { points: THREE.Vector3[]; length: number; at(f: number): THREE.Vector3 } {
  const v = (p: Vec3, h = 0) => {
    const u = unit(p);
    return new THREE.Vector3(p.x + u.x * h, p.y + u.y * h, p.z + u.z * h);
  };
  let pts: THREE.Vector3[];
  if (!course) {
    const c = localToChart(spawn.x, spawn.y, spawn.z, { x: 0, y: 0, z: 0 });
    pts = [0, 150, 300, 450, 600].map((d) => new THREE.Vector3().copy(chartToLocal(c.x + d, 18, 0, new THREE.Vector3())));
  }
  else if (course.kind === 'rings') {
    pts = [v(course.start.position, 6)];
    for (const r of course.rings) pts.push(v(r.center));
    const last = course.rings[course.rings.length - 1];
    if (last) pts.push(new THREE.Vector3(last.center.x + last.normal.x * 30, last.center.y + last.normal.y * 30, last.center.z + last.normal.z * 30));
  } else if (course.kind === 'summit') {
    pts = course.path.filter((_, i) => i % 3 === 0).map((p, i) => v(p, i === 0 ? 4 : 2));
    pts.push(v(course.goal, 4));
  } else pts = course.path.filter((_, i) => i % 8 === 0).map((p) => v(p, course.kind === 'lap' ? 30 : 15));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const length = curve.getLength();
  return { points: pts, length, at: (f: number) => curve.getPointAt(Math.max(0, Math.min(1, f))) };
}

/** The city ground under the roads: pavement inside the city's outline, green beyond it. */
function groundSphere(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(GROUND_RADIUS - 0.12, 512, 256);
  const pos = geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const city = new THREE.Color(0x8d8a84);
  const land = new THREE.Color(0x6f9a58);
  const outline = defaultCityOutline();
  for (let i = 0; i < pos.count; i++) {
    const r = GROUND_RADIUS - 0.12;
    const c = beyondOutlineAt(outline, pos.getX(i) / r, pos.getY(i) / r, pos.getZ(i) / r) <= 0 ? city : land;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'modes-ground';
  return mesh;
}

function unit(p: Vec3): Vec3 {
  const r = Math.hypot(p.x, p.y, p.z);
  return { x: p.x / r, y: p.y / r, z: p.z / r };
}

function add(a: Vec3, d: Vec3, k: number): Vec3 {
  return { x: a.x + d.x * k, y: a.y + d.y * k, z: a.z + d.z * k };
}
