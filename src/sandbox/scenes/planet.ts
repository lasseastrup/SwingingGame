/**
 * `?scene=planet`: the game's planet (workstream A) with the stand-in city at the city's site.
 *
 *   view=orbit|300|50|street|edge|edge50|shadows|park|zenith|grazing|moon
 *                                  camera (default street: 1.8 m up, looking east along an avenue;
 *                                  edge: at the city's northern edge looking into the countryside)
 *   tod=morning|day|golden|night   time of day at the start district (default golden)
 *   quality=low|medium|high|ultra  graphics tier (default medium)
 *   look.<field>=<n>               a field of the look (contracts/look.ts), e.g. look.rain=1
 *   seed=<n>                       planet seed (default 5150)
 *   x=<chart metres>               the start district's chart x (default 300, downtown)
 *
 * Hooks for the harness: `pose(position, target, up, fov, mode)` in planet-local metres,
 * `tod(name)`, `look({field: value, …})`, `ground([x, y, z])`, `stats()`, `gpu()`.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import type { TimeOfDay } from '../../contracts/game';
import { newGroundSample } from '../../contracts/world';
import { CITY_CENTRE, CITY_LONGITUDE, CITY_SOUTH, GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { defaultCityOutline } from '../../world/planet/config';
import { outlineRadiusToward } from '../../world/site';
import { STANDIN_AVENUES_Z, STANDIN_LOW_AVENUE_Z, STANDIN_STREETS_X } from '../../world/placeholder';
import { buildPlaceholderWorld } from '../../world/placeholder';
import { PlanetWorld, type CameraMode, type CameraPose } from '../../world/planet/PlanetWorld';
import { gameQuality, type QualityTier } from '../../render/quality';
import { pixelRatioFor } from '../../render/renderer';
import { moonDirection } from '../../render/sunClock';
import type { LookState } from '../../contracts/look';

const TODS: TimeOfDay[] = ['morning', 'day', 'golden', 'night'];

export default async function planet(ctx: SandboxContext): Promise<void> {
  const params = ctx.params;
  const tier = (['low', 'medium', 'high', 'ultra'].includes(params.get('quality') ?? '') ? params.get('quality') : 'medium') as QualityTier;
  const quality = gameQuality(tier);
  if (params.has('cascade')) quality.cascadeSize = Number(params.get('cascade'));
  ctx.renderer.setPixelRatio(pixelRatioFor(quality));
  ctx.renderer.setSize(ctx.container.clientWidth, ctx.container.clientHeight);

  const world = new PlanetWorld(quality);
  // look.<field>=<number> sets a field of the look (contracts/look.ts): look.rain=1&look.wet=1.
  for (const [key, was] of Object.entries(world.look)) {
    const val = params.get(`look.${key}`);
    if (val !== null && (typeof was === 'number' || key === 'hour')) Object.assign(world.look, { [key]: Number(val) });
  }
  world.look.snap = true;
  const t0 = performance.now();
  await world.build(Number(params.get('seed') ?? 5150));
  const buildMs = performance.now() - t0;

  // The stand-in city, lit by the planet (its materials come from the lit-material factory).
  const city = buildPlaceholderWorld(1);
  const ground = city.group.getObjectByName('placeholder-ground') as THREE.Mesh;
  // Its ground is a whole 700 m sphere; on the real planet only the city is flat. Keep its street
  // grid on a patch over the stand-in city, which also shows that the city ground (700 m) and the
  // flattened terrain 5 cm below never z-fight.
  ground.geometry.dispose();
  ground.geometry = standInPatch();
  ground.userData.castShadow = false;
  world.gameGroup.add(city.group);
  world.invalidateShadows();

  const startX = Number(params.get('x') ?? 300);
  const tod = (TODS.includes(params.get('tod') as TimeOfDay) ? params.get('tod') : 'golden') as TimeOfDay;
  world.setTimeOfDay(tod, CITY_LONGITUDE);

  // The would-be hero: on the avenue at the start; the near shadow cascade follows it.
  const hero = chartToLocal(startX, 1, 0, new THREE.Vector3());
  world.setShadowFocus(hero);

  const view = params.get('view') ?? 'street';
  const { pose, mode } = viewPose(view, startX);
  if (view === 'moon') {
    // Aim at the moon itself, from over the rooftops (update() moves it to its place first).
    world.update(0);
    const moon = moonDirection(world.hour, CITY_LONGITUDE, new THREE.Vector3());
    pose.target = { x: pose.position.x + moon.x * 100, y: pose.position.y + moon.y * 100, z: pose.position.z + moon.z * 100 };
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
  ctx.hook('tod', (name: TimeOfDay) => world.setTimeOfDay(name, CITY_LONGITUDE));
  ctx.hook('look', (fields: Partial<LookState>) => void Object.assign(world.look, { snap: true }, fields));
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
      texel: u.uShadowTexel.value.toArray(),
      nearMatrix: u.uShadowMatrixNear.value.toArray().map((x) => +x.toFixed(4)),
      camera: { near: ctx.camera.near, far: ctx.camera.far, pos: ctx.camera.position.toArray() },
      moon: world.chain?.dome.uniforms.uMoonDir.value.toArray(),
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
    // The whole planet-wide shadow map at once, as after a cut.
    world.shadows.forget();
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
      // From space, over the city from a little south of it, with the pole up.
      const t = (25 * Math.PI) / 180;
      const d = 2900; // metres from the centre: about 4.2 planet radii
      const p = {
        x: (CITY_CENTRE.x * Math.cos(t) + CITY_SOUTH.x * Math.sin(t)) * d,
        y: (CITY_CENTRE.y * Math.cos(t) + CITY_SOUTH.y * Math.sin(t)) * d,
        z: (CITY_CENTRE.z * Math.cos(t) + CITY_SOUTH.z * Math.sin(t)) * d,
      };
      return { pose: { position: p, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fov: 35 }, mode: 'orbit' };
    }
    case 'moon':
      // 150 m over the start district, looking at the moon (the scene aims the target at it).
      return { pose: { position: at(x, 150, 0), target: at(x - 60, 300, -60), up: upAt(x, 0), fov: 50 }, mode: 'street' };
    case 'park':
      // Past the stand-in's eastern end (no buildings): the open horizon at street level.
      return { pose: { position: at(700, 1.8, -40), target: at(760, 3, -40), up: upAt(700, -40), fov: 62 }, mode: 'street' };
    case 'zenith':
      return { pose: { position: at(x, 1.8, 0), target: at(x + 1, 400, 0), up: frameAt(x, 0, newFrame()).east, fov: 62 }, mode: 'street' };
    case 'grazing':
      // 120 m up over the stand-in's end, looking out to the horizon: city ground against terrain far away.
      return { pose: { position: at(600, 120, -200), target: at(1100, 0, -330), up: upAt(600, -200), fov: 62 }, mode: 'street' };
    case 'shadows':
      // Looking down at about 45° on the avenue round the would-be hero, to judge the near cascade.
      return { pose: { position: at(x - 30, 30, 18), target: at(x, 0, 0), up: upAt(x - 30, 18), fov: 62 }, mode: 'street' };
    case 'edge': {
      // At the city's northern edge, looking north over the ramp into the countryside.
      const r = outlineRadiusToward(defaultCityOutline(), 0, -1);
      return { pose: { position: at(0, 1.8, -r + 8), target: at(10, 0, -r - 90), up: upAt(0, -r + 8), fov: 62 }, mode: 'street' };
    }
    case 'edge50': {
      const r = outlineRadiusToward(defaultCityOutline(), 0, -1);
      return { pose: { position: at(-60, 50, -r + 80), target: at(40, 0, -r - 90), up: upAt(-60, -r + 80), fov: 62 }, mode: 'street' };
    }
    case '300':
      return { pose: { position: at(x - 420, 300, 260), target: at(x + 200, 0, 0), up: upAt(x - 420, 260), fov: 60 }, mode: 'street' };
    case '50':
      return { pose: { position: at(x - 90, 50, 40), target: at(x + 120, 10, 0), up: upAt(x - 90, 40), fov: 62 }, mode: 'street' };
    default:
      return { pose: { position: at(x, 1.8, 0), target: at(x + 60, 6, 0), up: upAt(x, 0), fov: 62 }, mode: 'street' };
  }
}

/** The stand-in city's ground: its chart rectangle, 5 m cells, on the 700 m sphere, wound outwards. */
function standInPatch(): THREE.BufferGeometry {
  const x0 = STANDIN_STREETS_X[0] - 30;
  const x1 = STANDIN_STREETS_X[STANDIN_STREETS_X.length - 1] + 30;
  const z0 = STANDIN_LOW_AVENUE_Z - 30;
  const z1 = STANDIN_AVENUES_Z[STANDIN_AVENUES_Z.length - 1] + 30;
  const nx = Math.ceil((x1 - x0) / 5);
  const nz = Math.ceil((z1 - z0) / 5);
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      chartToLocal(x0 + ((x1 - x0) * i) / nx, 0, z0 + ((z1 - z0) * j) / nz, p);
      pos.push(p.x, p.y, p.z);
      nrm.push(p.x / GROUND_RADIUS, p.y / GROUND_RADIUS, p.z / GROUND_RADIUS);
    }
  }
  const row = nx + 1;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * row + i;
      // x east, z south, y up: (a, a + row, a + 1) runs counter-clockwise seen from above.
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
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
