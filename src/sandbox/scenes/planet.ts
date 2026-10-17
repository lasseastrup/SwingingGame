/**
 * `?scene=planet`: the game's planet (workstream A) with the stand-in city on its belt.
 *
 *   view=orbit|300|50|street|edge|edge50|shadows|park|zenith|grazing|moon
 *                                  camera (default street: 1.8 m up, looking east along an avenue;
 *                                  edge: at the belt's northern edge looking into the countryside)
 *   tod=morning|day|golden|night   time of day at the start district (default golden)
 *   quality=low|medium|high        graphics tier (default medium)
 *   seed=<n>                       planet seed (default 5150)
 *   x=<chart metres>               the start district's chart x (default 300, downtown)
 *
 * Hooks for the harness: `pose(position, target, up, fov, mode)` in planet-local metres,
 * `tod(name)`, `ground([x, y, z])`, `stats()`, `gpu()`.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import type { TimeOfDay } from '../../contracts/game';
import { newGroundSample } from '../../contracts/world';
import { BELT_HALF_LATITUDE, GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { buildPlaceholderWorld } from '../../world/placeholder';
import { DEFAULT_LOOK, PlanetWorld, type CameraMode, type CameraPose, type PlanetLook } from '../../world/planet/PlanetWorld';
import { gameQuality, type QualityTier } from '../../render/quality';
import { pixelRatioFor } from '../../render/renderer';

const TODS: TimeOfDay[] = ['morning', 'day', 'golden', 'night'];

export default async function planet(ctx: SandboxContext): Promise<void> {
  const params = ctx.params;
  const tier = (['low', 'medium', 'high'].includes(params.get('quality') ?? '') ? params.get('quality') : 'medium') as QualityTier;
  const quality = gameQuality(tier);
  if (params.has('cascade')) quality.cascadeSize = Number(params.get('cascade'));
  ctx.renderer.setPixelRatio(pixelRatioFor(quality));
  ctx.renderer.setSize(ctx.container.clientWidth, ctx.container.clientHeight);

  // look.<key>=<number> overrides a look parameter (see PlanetLook), for tuning.
  const look: Partial<PlanetLook> = {};
  for (const key of Object.keys(DEFAULT_LOOK) as (keyof PlanetLook)[]) {
    const val = params.get(`look.${key}`);
    if (val !== null && typeof DEFAULT_LOOK[key] === 'number') (look as Record<string, number>)[key] = Number(val);
  }
  const world = new PlanetWorld(quality, look);
  const t0 = performance.now();
  await world.build(Number(params.get('seed') ?? 5150));
  const buildMs = performance.now() - t0;

  // The stand-in city, lit by the planet (its materials come from the lit-material factory).
  const city = buildPlaceholderWorld(1);
  const ground = city.group.getObjectByName('placeholder-ground') as THREE.Mesh;
  // Its ground is a whole 700 m sphere; on the real planet only the belt is city. Keep its street
  // grid on a band over the belt, which also shows that the city ground (700 m) and the flattened
  // terrain 5 cm below never z-fight.
  ground.geometry.dispose();
  ground.geometry = beltBand(GROUND_RADIUS, BELT_HALF_LATITUDE, 1024, 96);
  ground.userData.castShadow = false;
  world.gameGroup.add(city.group);
  world.invalidateShadows();

  const startX = Number(params.get('x') ?? 300);
  const tod = (TODS.includes(params.get('tod') as TimeOfDay) ? params.get('tod') : 'golden') as TimeOfDay;
  world.setTimeOfDay(tod, startX / GROUND_RADIUS);

  // The would-be hero: on the avenue at the start; the near shadow cascade follows it.
  const hero = chartToLocal(startX, 1, 0, new THREE.Vector3());
  world.setShadowFocus(hero);

  const view = params.get('view') ?? 'street';
  const { pose, mode } = viewPose(view, startX);
  if (view === 'moon') {
    // Aim at the moon itself, from over the rooftops (update() moves it to its place first).
    world.update(0);
    const moon = world.view.moonMeshes[0]?.getWorldPosition(new THREE.Vector3()).multiplyScalar(world.metresPerUnit);
    if (moon) pose.target = { x: moon.x, y: moon.y, z: moon.z };
  }
  world.placeCamera(ctx.camera, pose, mode);
  let current = { pose, mode };

  let lastDt = 1 / 60;
  ctx.onFrame((dt) => {
    lastDt = dt;
    world.update(dt);
  });
  ctx.setRender((renderer, _scene, camera) => {
    // Keep the aspect the context set on resize, then re-place with the pose.
    world.placeCamera(camera, current.pose, current.mode);
    world.render(renderer, camera, lastDt);
  });

  const v = (a: number[]) => ({ x: a[0], y: a[1], z: a[2] });
  ctx.hook('pose', (position: number[], target: number[], up: number[], fov = 60, m: CameraMode = 'street') => {
    current = { pose: { position: v(position), target: v(target), up: v(up), fov }, mode: m };
  });
  ctx.hook('view', (name: string) => void (current = viewPose(name, startX)));
  ctx.hook('tod', (name: TimeOfDay) => world.setTimeOfDay(name, startX / GROUND_RADIUS));
  ctx.hook('quality', (t: QualityTier) => {
    const q = gameQuality(t);
    ctx.renderer.setPixelRatio(pixelRatioFor(q));
    ctx.renderer.setSize(ctx.container.clientWidth, ctx.container.clientHeight);
    world.setQuality(q);
  });
  const sample = newGroundSample();
  ctx.hook('ground', (p: number[]) => structuredClone(world.ground(v(p), sample)));
  ctx.hook('stats', () => ({ ...world.stats }));
  ctx.hook('gpu', () => world.gpuMemory());
  ctx.hook('debug', () => {
    const u = world.view.uniforms;
    return {
      sun: world.sunDirection.toArray(),
      nearOn: u.uShadowNearOn.value,
      bias: u.uShadowBias.value.toArray(),
      texelNear: u.uShadowTexelNear.value.toArray(),
      texel: u.uShadowTexel.value.toArray(),
      nearMatrix: u.uShadowMatrixNear.value.toArray().map((x) => +x.toFixed(4)),
      camera: { near: ctx.camera.near, far: ctx.camera.far, pos: ctx.camera.position.toArray() },
      moons: world.view.moonMeshes.map((m) => {
        const w = m.getWorldPosition(new THREE.Vector3());
        const ndc = w.clone().project(ctx.camera);
        return { world: w.toArray().map((x) => +x.toFixed(3)), scale: +m.scale.x.toFixed(3), ndc: ndc.toArray().map((x) => +x.toFixed(2)) };
      }),
    };
  });
  // CPU cost per frame, measured synchronously over `frames` frames (run at a tiny canvas size so
  // software WebGL's rasterising does not stall the main thread). Draw calls and triangles are
  // summed over every pass of a frame.
  ctx.hook('measure', (frames = 120) => {
    const r = ctx.renderer;
    r.info.autoReset = false;
    const total: number[] = [];
    const upd: number[] = [];
    const shadow: number[] = [];
    let calls = 0;
    let triangles = 0;
    for (let i = 0; i < frames; i++) {
      r.info.reset();
      const a = performance.now();
      world.update(1 / 60);
      world.setShadowFocus(hero);
      const b = performance.now();
      world.placeCamera(ctx.camera, current.pose, current.mode);
      world.render(r, ctx.camera, 1 / 60);
      const c = performance.now();
      total.push(c - a);
      upd.push(b - a);
      shadow.push(world.stats.shadowMs);
      calls = r.info.render.calls;
      triangles = r.info.render.triangles;
    }
    // One planet-wide shadow map redraw, as after the sun moves or the city changes.
    world.invalidateShadows();
    r.info.reset();
    const t0 = performance.now();
    world.render(r, ctx.camera, 1 / 60);
    const redraw = performance.now() - t0;
    const redrawShadowMs = world.stats.shadowMs;
    const redrawCalls = r.info.render.calls;
    r.info.autoReset = true;
    const stat = (a: number[]) => {
      const s2 = a.slice().sort((x, y) => x - y);
      return { mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(3), p50: +s2[Math.floor(s2.length / 2)].toFixed(3), p95: +s2[Math.floor(s2.length * 0.95)].toFixed(3) };
    };
    return { frame: stat(total), update: stat(upd), cascadeShadow: stat(shadow), calls, triangles, planetMapRedraw: { frameMs: +redraw.toFixed(2), shadowMs: +redrawShadowMs.toFixed(2), calls: redrawCalls } };
  });
  // One frame's CPU time (ms), for a harness that waits between frames so software WebGL can
  // catch up: then the time is the main thread's own work, not back-pressure from the rasteriser.
  ctx.hook('frameOnce', () => {
    const a = performance.now();
    world.update(1 / 60);
    world.setShadowFocus(hero);
    world.placeCamera(ctx.camera, current.pose, current.mode);
    world.render(ctx.renderer, ctx.camera, 1 / 60);
    return { ms: performance.now() - a, shadowMs: world.stats.shadowMs };
  });
  ctx.hook('info', () => ({ renderer: ctx.renderer.info.render, memory: ctx.renderer.info.memory, programs: ctx.renderer.info.programs?.length }));

  ctx.ready({
    view,
    tod,
    tier,
    buildMs: Math.round(buildMs),
    metresPerUnit: +world.metresPerUnit.toFixed(3),
    ...roundAll(world.stats),
  });
}

/** Camera poses (planet-local metres) for the named views, round the start district. */
function viewPose(view: string, x: number): { pose: CameraPose; mode: CameraMode } {
  const at = (cx: number, h: number, cz: number) => chartToLocal(cx, h, cz, { x: 0, y: 0, z: 0 });
  const upAt = (cx: number, cz: number) => frameAt(cx, cz, newFrame()).up;
  switch (view) {
    case 'orbit': {
      // From space, over the start district at 25° north, with the pole up.
      const p = at(x, 0, -316);
      const r = Math.hypot(p.x, p.y, p.z);
      const d = 2900; // metres from the centre: about 4.2 planet radii
      return {
        pose: { position: { x: (p.x / r) * d, y: (p.y / r) * d, z: (p.z / r) * d }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fov: 35 },
        mode: 'orbit',
      };
    }
    case 'moon':
      // 150 m over the start district, looking at the moon (the scene aims the target at it).
      return { pose: { position: at(x, 150, 0), target: at(x - 60, 300, -60), up: upAt(x, 0), fov: 50 }, mode: 'street' };
    case 'park':
      // In the park district (no stand-in buildings): the open horizon at street level.
      return { pose: { position: at(2500, 1.8, -40), target: at(2560, 3, -40), up: upAt(2500, -40), fov: 62 }, mode: 'street' };
    case 'zenith':
      return { pose: { position: at(x, 1.8, 0), target: at(x + 1, 400, 0), up: frameAt(x, 0, newFrame()).east, fov: 62 }, mode: 'street' };
    case 'grazing':
      // 120 m up over the park, looking along the belt to the horizon: city ground against terrain far away.
      return { pose: { position: at(2300, 120, -200), target: at(2900, 0, -330), up: upAt(2300, -200), fov: 62 }, mode: 'street' };
    case 'shadows':
      // Looking down at about 45° on the avenue round the would-be hero, to judge the near cascade.
      return { pose: { position: at(x - 30, 30, 18), target: at(x, 0, 0), up: upAt(x - 30, 18), fov: 62 }, mode: 'street' };
    case 'edge':
      // At the northern edge of the belt, looking north over the ramp into the countryside.
      return { pose: { position: at(x, 1.8, -330), target: at(x + 10, 0, -420), up: upAt(x, -330), fov: 62 }, mode: 'street' };
    case 'edge50':
      return { pose: { position: at(x - 60, 50, -250), target: at(x + 40, 0, -420), up: upAt(x - 60, -250), fov: 62 }, mode: 'street' };
    case '300':
      return { pose: { position: at(x - 420, 300, 260), target: at(x + 200, 0, 0), up: upAt(x - 420, 260), fov: 60 }, mode: 'street' };
    case '50':
      return { pose: { position: at(x - 90, 50, 40), target: at(x + 120, 10, 0), up: upAt(x - 90, 40), fov: 62 }, mode: 'street' };
    default:
      return { pose: { position: at(x, 1.8, 0), target: at(x + 60, 6, 0), up: upAt(x, 0), fov: 62 }, mode: 'street' };
  }
}

/** A band of a sphere between latitudes ±halfLat, wound outwards, with normals. */
function beltBand(radius: number, halfLat: number, lonSegments: number, latSegments: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= latSegments; j++) {
    const lat = -halfLat + (2 * halfLat * j) / latSegments;
    for (let i = 0; i <= lonSegments; i++) {
      const lon = (i / lonSegments) * Math.PI * 2;
      const nx = Math.cos(lat) * Math.cos(lon);
      const ny = Math.sin(lat);
      const nz = -Math.cos(lat) * Math.sin(lon);
      pos.push(nx * radius, ny * radius, nz * radius);
      nrm.push(nx, ny, nz);
    }
  }
  const row = lonSegments + 1;
  for (let j = 0; j < latSegments; j++) {
    for (let i = 0; i < lonSegments; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Longitude grows eastward (towards −z at lon 90°) and latitude northward: (a, b, d) is CCW from outside.
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function roundAll(o: object): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(o)) out[k] = typeof val === 'number' ? Math.round(val * 10) / 10 : val;
  return out;
}
