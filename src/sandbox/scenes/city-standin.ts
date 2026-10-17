/**
 * `?scene=city-standin`: every lot of the stand-in layout (placeholder.ts, with landmarks assigned) built and
 * placed on the 700 m ground, with the LOD system running as in the game.
 *
 *   &view=orbit|100|street|needle   the opening camera (default 100)
 *   &worker=0                       build on the main thread instead of the buildings workers
 *   &workers=n                      how many workers share the city (default 1)
 *   &lots=1300                      split the widest lots until there are this many (the game's city size)
 *   &detail=1                       full detail (LOD0) for the nearest buildings, as on High quality
 *
 * Hooks: view(name), stats(), settled(), fly(seconds, speed m/s, height m): moves the camera down the central
 * avenue a frame at a time (60 frames per simulated second) and reports what each frame cost.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { CIRCUMFERENCE } from '../../world/chart';
import { STANDIN_STREET_COUNT, buildPlaceholderWorld } from '../../world/placeholder';
import { generateCityBuildings } from '../../world/buildings/city';
import { chartPoint, densify, standInWithLandmarks, sunAt, upAt } from '../../world/buildings/sandbox';

const SPACING = CIRCUMFERENCE / STANDIN_STREET_COUNT;

export default async function cityStandin(ctx: SandboxContext): Promise<void> {
  const base = standInWithLandmarks(Number(ctx.params.get('seed') ?? 1));
  const layout = ctx.params.has('lots') ? densify(base, Number(ctx.params.get('lots'))) : base;
  const t0 = performance.now();
  const city = await generateCityBuildings(layout, {
    worker: ctx.params.get('worker') !== '0',
    workers: ctx.params.has('workers') ? Number(ctx.params.get('workers')) : undefined,
    lod: { detailPx: ctx.params.get('detail') === '1' ? 24 : Infinity, renderer: ctx.renderer },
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
      ctx.lookAt([1500, 700, 1250], [0, 0, 0], [0, 1, 0]);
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
  let flying = false; // the fly-through drives its own frames
  ctx.setRender((r, s, c) => {
    if (flying) return;
    const t = performance.now();
    r.render(s, c);
    renderMs = performance.now() - t;
  });
  const update = () => city.lod.update(ctx.camera, ctx.renderer.domElement.height);
  ctx.onFrame(() => {
    if (!flying) update();
  });
  ctx.hook('view', (name: string) => views[name]?.());
  ctx.hook('stats', () => ({ ...city.lod.stats, residentMB: +(city.lod.residentBytes() / 1048576).toFixed(2) }));
  ctx.hook('settled', () => city.lod.settled());

  // A fly-through for the streaming budget: the camera moves down the avenue at `speed`, a frame every 1/60 s
  // of real time so the worker streams as it would in the game. Each frame runs the LOD update, which makes and
  // uploads any shells that arrived (the renderer is given to the LOD for that), and nothing else: the scene's
  // own drawing is not part of streaming, and software rendering in the harness would swamp it.
  ctx.hook('fly', (seconds = 10, speed = 30, height = 1.8, z = -6) =>
    new Promise((resolve) => {
      flying = true;
      const frames = Math.round(seconds * 60);
      const per: { ms: number; uploads: number; probe: number }[] = [];
      // A fixed bit of work timed in the same frames: how much the machine itself stalls a frame (other processes,
      // garbage collection), to tell those stalls apart from what streaming costs.
      let sink = 0;
      const probe = () => {
        const t = performance.now();
        for (let k = 0; k < 20000; k++) sink += Math.sqrt(k + sink * 1e-9);
        return performance.now() - t;
      };
      let i = 0;
      let uploaded = city.lod.stats.uploaded;
      const start = performance.now();
      const step = () => {
        const x = xs - 40 + (speed * i) / 60;
        ctx.camera.up.copy(upAt(x, z));
        ctx.camera.position.copy(chartPoint(x, height, z));
        ctx.camera.lookAt(chartPoint(x + 60, height + 4, z));
        ctx.camera.updateMatrixWorld();
        const a = performance.now();
        update();
        const ms = performance.now() - a;
        per.push({ ms, uploads: city.lod.stats.uploaded - uploaded, probe: probe() });
        uploaded = city.lod.stats.uploaded;
        if (++i < frames) setTimeout(step, Math.max(0, start + (i * 1000) / 60 - performance.now()));
        else {
          flying = false;
          const q = (a: number[], f: number) => [...a].sort((m, n) => m - n)[Math.min(a.length - 1, Math.floor(f * a.length))] ?? 0;
          const all = per.map((p) => p.ms);
          const up = per.filter((p) => p.uploads > 0).map((p) => p.ms);
          const quiet = per.filter((p) => p.uploads === 0).map((p) => p.ms);
          resolve({
            frames,
            metres: (speed * frames) / 60,
            realSeconds: +((performance.now() - start) / 1000).toFixed(1),
            uploadFrames: up.length,
            frameMs: { p50: q(all, 0.5), p95: q(all, 0.95), max: Math.max(...all) },
            uploadFrameMs: { p50: q(up, 0.5), p95: q(up, 0.95), max: Math.max(0, ...up) },
            quietFrameMs: { p50: q(quiet, 0.5), p95: q(quiet, 0.95), max: Math.max(0, ...quiet) },
            over4ms: all.filter((m) => m > 4).length,
            probeMs: { p50: q(per.map((p) => p.probe), 0.5), p95: q(per.map((p) => p.probe), 0.95), max: Math.max(...per.map((p) => p.probe)), over4ms: per.filter((p) => p.probe > 4).length },
            sink,
            lod: { ...city.lod.stats },
          });
        }
      };
      step();
    }),
  );

  const t1 = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      update();
      if (city.lod.settled() || performance.now() - t1 > 15000) resolve();
      else setTimeout(tick, 50);
    };
    tick();
  });
  const tris = city.records.reduce((s, r) => s + r.tris, 0);
  ctx.ready({
    genMs: Math.round(genMs),
    workerMs: Math.round(city.stats.ms),
    workers: city.stats.workers,
    perWorkerMs: city.stats.workerMs.map(Math.round),
    streamMs: Math.round(performance.now() - t1),
    buildings: city.records.length,
    massingTris: tris,
    colliderTris: city.stats.colliderTris,
    anchors: city.anchors.length,
    cells: city.cells.length,
    renderMs: +renderMs.toFixed(2),
    lod: { ...city.lod.stats },
  });
}
