/**
 * `?scene=city-standin`: every lot of the stand-in layout (placeholder.ts, with landmarks assigned) built and
 * placed on the 700 m ground, culled as in the game.
 *
 *   &view=orbit|100|street|needle   the opening camera (default 100)
 *   &worker=0                       build on the main thread instead of the buildings workers
 *   &workers=n                      how many workers share the city (default 1)
 *   &lots=1300                      split the widest lots until there are this many (the game's city size)
 *
 * Hooks: view(name), stats().
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { orbitEye } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { STANDIN_STREET_SPACING, buildPlaceholderWorld } from '../../world/placeholder';
import { generateCityBuildings } from '../../world/buildings/city';
import { chartPoint, densify, standInWithLandmarks, sunAt, upAt } from '../../world/buildings/sandbox';

const SPACING = STANDIN_STREET_SPACING;

export default async function cityStandin(ctx: SandboxContext): Promise<void> {
  const base = standInWithLandmarks(Number(ctx.params.get('seed') ?? 1));
  const layout = ctx.params.has('lots') ? densify(base, Number(ctx.params.get('lots'))) : base;
  const t0 = performance.now();
  const city = await generateCityBuildings(layout, {
    worker: ctx.params.get('worker') !== '0',
    workers: ctx.params.has('workers') ? Number(ctx.params.get('workers')) : undefined,
  });
  const genMs = performance.now() - t0;
  ctx.scene.add(city.group);
  const world = buildPlaceholderWorld(1);
  ctx.scene.add(world.group.getObjectByName('placeholder-ground')!);
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  ctx.scene.background = new THREE.Color(0x9ec3ea);
  ctx.camera.near = 0.5;
  ctx.camera.far = 20000;
  ctx.camera.updateProjectionMatrix();

  // Downtown's middle street and the central avenue: the Needle stands near there.
  const xs = (Math.round(366 / SPACING - 0.5) + 0.5) * SPACING;
  const needle = city.records.find((r) => r.landmark === 'needle');
  const look = (eye: number[], target: number[]) => {
    const e = chartPoint(eye[0], eye[1], eye[2]);
    const t = chartPoint(target[0], target[1], target[2]);
    ctx.lookAt(e.toArray(), t.toArray(), upAt(eye[0], eye[2]).toArray());
    sunAt(lights, eye[0], eye[2]);
  };
  const views: Record<string, () => void> = {
    orbit: () => {
      ctx.lookAt(orbitEye(2000), [0, 0, 0], [0, 1, 0]);
      lights.setSun(new THREE.Vector3(0.75, 0.5, 0.45));
    },
    100: () => look([xs - 120, 100, 2], [xs + 300, 40, 0]),
    street: () => look([xs - 40, 1.8, -6], [xs + 60, 6, -6]),
    needle: () => {
      if (!needle) return;
      look([needle.cx - 260, 60, needle.cz + 120], [needle.cx, 90, needle.cz]);
    },
  };
  (views[ctx.params.get('view') ?? '100'] ?? views[100])();

  let renderMs = 0;
  ctx.setRender((r, s, c) => {
    const t = performance.now();
    r.render(s, c);
    renderMs = performance.now() - t;
  });
  ctx.onFrame(() => city.lod.update(ctx.camera));
  ctx.hook('view', (name: string) => views[name]?.());
  ctx.hook('stats', () => ({ ...city.lod.stats }));

  // The pictures behind the windows arrive after the city.
  await city.dressed;
  const tris = city.records.reduce((s, r) => s + r.tris, 0);
  ctx.ready({
    genMs: Math.round(genMs),
    workerMs: Math.round(city.stats.ms),
    workers: city.stats.workers,
    perWorkerMs: city.stats.workerMs.map(Math.round),
    buildings: city.records.length,
    massingTris: tris,
    colliderTris: city.stats.colliderTris,
    anchors: city.anchors.length,
    cells: city.cells.length,
    renderMs: +renderMs.toFixed(2),
    lod: { ...city.lod.stats },
  });
}
