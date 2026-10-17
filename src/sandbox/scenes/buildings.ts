/**
 * `?scene=buildings`: four blocks of one district round a stand-in intersection, on the curved ground, to look at
 * what `buildingForLot` makes and at every LOD.
 *
 *   &district=downtown|midtown|oldtown|harbour|residential|landmarks   (default downtown)
 *   &lod=0|1|2       show every building at that LOD (default: by size on screen, as in the game)
 *   &view=corner|street|top|close|far|needle|crane|tower   the opening camera (default corner)
 *   &worker=0        build on the main thread instead of the buildings worker
 *   &night=<0..1>    light the windows as at that much night (0 day, 1 full night), the sky and sun dimmed to match
 *   &inspect         orbit controls
 *
 * Hooks: view(name), focus(building, distance?, height fraction?, side?), lod(n | null), night(n | null), stats(),
 * settled().
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import type { DistrictId, Lot } from '../../contracts/city';
import { StandInLights } from '../../render/litMaterial';
import { CIRCUMFERENCE } from '../../world/chart';
import { STANDIN_STREET_COUNT, buildPlaceholderWorld } from '../../world/placeholder';
import { generateCityBuildings } from '../../world/buildings/city';
import { chartPoint, standInWithLandmarks, sunAt, upAt } from '../../world/buildings/sandbox';
import { windowUniforms } from '../../world/buildings/windows';

const SPACING = CIRCUMFERENCE / STANDIN_STREET_COUNT;

export default async function buildings(ctx: SandboxContext): Promise<void> {
  const district = (ctx.params.get('district') ?? 'downtown') as DistrictId | 'landmarks';
  const lodParam = ctx.params.get('lod');
  const force = lodParam === '0' || lodParam === '1' || lodParam === '2' ? (Number(lodParam) as 0 | 1 | 2) : null;
  const layout = standInWithLandmarks(1);

  // The district's middle street, and the lots of the four blocks round its crossing with the central avenue.
  const home: DistrictId = district === 'landmarks' ? 'harbour' : district;
  const span = layout.districts.find((d) => d.id === home)!;
  const street = Math.round((span.x0 + span.x1) / 2 / SPACING - 0.5);
  const xs = (street + 0.5) * SPACING;
  const near = (l: Lot) => {
    const cx = l.outline.reduce((s, p) => s + p[0], 0) / l.outline.length;
    const cz = l.outline.reduce((s, p) => s + p[1], 0) / l.outline.length;
    return Math.abs(cx - xs) < SPACING && Math.abs(cz) < 150;
  };
  let lots = layout.lots.filter(near).map((l) => ({ ...l, landmark: undefined as Lot['landmark'] }));
  if (district === 'landmarks') {
    // Every landmark in one place: the Needle, two cranes and a water tower among harbour buildings.
    const by = (dx: number, dz: number) =>
      lots.reduce((best, l) => {
        const cx = l.outline.reduce((s, p) => s + p[0], 0) / l.outline.length - xs;
        const cz = l.outline.reduce((s, p) => s + p[1], 0) / l.outline.length;
        const bx = best.outline.reduce((s, p) => s + p[0], 0) / best.outline.length - xs;
        const bz = best.outline.reduce((s, p) => s + p[1], 0) / best.outline.length;
        return Math.hypot(cx - dx, cz - dz) < Math.hypot(bx - dx, bz - dz) ? l : best;
      });
    by(60, -80).landmark = 'needle';
    by(-60, 80).landmark = 'crane';
    by(60, 110).landmark = 'crane';
    by(-60, -40).landmark = 'waterTower';
  }
  lots = lots.map((l, i) => ({ ...l, id: i }));

  const t0 = performance.now();
  const city = await generateCityBuildings({ lots }, { worker: ctx.params.get('worker') !== '0', lod: { force, detailPx: 24 } });
  const genMs = performance.now() - t0;
  ctx.scene.add(city.group);

  // The stand-in world's ground: the 700 m sphere with its street grid.
  const world = buildPlaceholderWorld(1);
  const ground = world.group.getObjectByName('placeholder-ground')!;
  ctx.scene.add(ground);
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  sunAt(lights, xs, 0);
  ctx.camera.near = 0.5;
  ctx.camera.far = 8000;
  ctx.camera.updateProjectionMatrix();
  ctx.scene.background = new THREE.Color(0x9ec3ea);
  // Night for the window lights: the stand-in has no planet to tell day from night, so it is forced, and the
  // sun, fill and sky dimmed with it.
  const day = { sun: lights.sun.intensity, fill: lights.fill.intensity, sky: new THREE.Color(0x9ec3ea), dark: new THREE.Color(0x0b1226) };
  const setNight = (n: number | null) => {
    windowUniforms.uWindowNight.value = n === null ? -1 : n;
    const k = n === null ? 0 : n;
    lights.sun.intensity = day.sun * (1 - 0.97 * k);
    lights.fill.intensity = day.fill * (1 - 0.88 * k);
    (ctx.scene.background as THREE.Color).copy(day.sky).lerp(day.dark, k);
  };
  if (ctx.params.has('night')) setNight(Number(ctx.params.get('night')));

  const tall = Math.max(...city.records.map((r) => r.bounds.y1));
  // Eyes stay over the streets: the crossing is at (xs, 0); the street runs north-south, the avenue east-west.
  const views: Record<string, () => void> = {
    corner: () => look([xs - 4, Math.min(150, Math.max(26, tall * 0.6)), 9], [xs + 45, Math.min(70, tall * 0.28), -55]),
    street: () => look([xs - 60, 1.8, 3], [xs + 40, 8, -2]),
    top: () => look([xs - 10, Math.max(200, tall * 1.8), 150], [xs, 0, 0]),
    close: () => look([xs - 3, 7, 8], [xs + 22, 12, -18]),
    far: () => look([xs - 260, Math.max(60, tall * 0.7), 6], [xs, tall * 0.35, 0]),
  };
  function look(eye: number[], target: number[]): void {
    const e = chartPoint(eye[0], eye[1], eye[2]);
    const t = chartPoint(target[0], target[1], target[2]);
    ctx.lookAt(e.toArray(), t.toArray(), upAt(eye[0], eye[2]).toArray());
  }
  (views[ctx.params.get('view') ?? 'corner'] ?? views.corner)();
  if (ctx.params.has('inspect')) ctx.inspect(chartPoint(xs + 30, 10, -30), upAt(xs, 0), 120);

  const update = () => city.lod.update(ctx.camera, ctx.renderer.domElement.height);
  ctx.onFrame(update);
  // Frame one building from the street side, at `dist` metres, looking at `at` (0 foot … 1 top) of it.
  const focus = (i: number, dist = 40, at = 0.6, side = 1) => {
    const r = city.records[i];
    if (!r) return;
    const top = r.bounds.y1;
    const m = new THREE.Matrix4().fromArray(r.matrix);
    const target = new THREE.Vector3((r.bounds.x0 + r.bounds.x1) / 2, top * at, (r.bounds.z0 + r.bounds.z1) / 2).applyMatrix4(m);
    const eye = new THREE.Vector3((r.bounds.x0 + r.bounds.x1) / 2 - dist * 0.6 * side, Math.max(2, top * at + dist * 0.25), (r.bounds.z0 + r.bounds.z1) / 2 + dist * 0.8).applyMatrix4(m);
    const up = new THREE.Vector3().setFromMatrixColumn(m, 1);
    ctx.lookAt(eye.toArray(), target.toArray(), up.toArray());
  };
  const landmarkOf = (kind: string) => city.records.findIndex((r) => r.landmark === kind);
  views.needle = () => focus(landmarkOf('needle'), 150, 0.75);
  views.crane = () => focus(landmarkOf('crane'), 60, 0.6);
  views.tower = () => focus(landmarkOf('waterTower'), 30, 0.9);
  ctx.hook('focus', (i: number, dist?: number, at?: number, side?: number) => focus(i, dist, at, side));
  ctx.hook('view', (name: string) => views[name]?.());
  ctx.hook('lod', (n: 0 | 1 | 2 | null) => void (city.lod.opts.force = n));
  ctx.hook('night', (n: number | null) => setNight(n));
  ctx.hook('stats', () => ({ ...city.lod.stats, residentMB: +(city.lod.residentBytes() / 1048576).toFixed(2) }));
  ctx.hook('settled', () => city.lod.settled());

  // Ready once every wanted shell has arrived (or after ten seconds).
  const t1 = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      update();
      if (city.lod.settled() || performance.now() - t1 > 10000) resolve();
      else setTimeout(tick, 50);
    };
    tick();
  });
  ctx.ready({
    district,
    lots: lots.length,
    genMs: Math.round(genMs),
    streamMs: Math.round(performance.now() - t1),
    ...city.stats,
    lod: { ...city.lod.stats },
  });
}
