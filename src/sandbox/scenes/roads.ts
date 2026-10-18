/**
 * `?scene=roads`: the city's layout, roads and street furniture on their own (workstream B).
 *
 * `?view=orbit|100|street|seam|seam30|boulevard|tee|park` picks the opening camera; `?seed=` the
 * city; `?lots=0` hides the lot footprints; `?night` lights the lamps. `?inspect` adds orbit controls
 * round the view's target. Hooks for the harness: `__sandbox.view(name)` moves to a named view,
 * `__sandbox.look(eye, target)` to chart positions ([x, h, z] in chart metres).
 *
 * Lots are drawn as 0.5 m slabs coloured by district (landmark lots brighter): the buildings
 * workstream stands its buildings on them.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { orbitEye } from '../context';
import type { CityLayout, DistrictId } from '../../contracts/city';
import { StandInLights, createLitMaterial } from '../../render/litMaterial';
import { GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { defaultCityOutline } from '../../world/planet/config';
import { beyondOutlineAt } from '../../world/site';
import { generateCityPlan } from '../../world/layout/index';
import { buildCityRoads, FurnitureView, RoadsView } from '../../world/roads/index';
import type { MedianStrip } from '../../world/roads/extras';
import { refineMesh } from '../../world/roads/refine';

type View = { eye: [number, number, number]; target: [number, number, number] } | 'orbit';

export default function roads(ctx: SandboxContext): void {
  const seed = Number(ctx.params.get('seed') ?? 1);
  const t0 = performance.now();
  const city = generateCityPlan(seed);
  const t1 = performance.now();
  const roadsData = buildCityRoads(city);
  const t2 = performance.now();

  const view = new RoadsView(roadsData.chunks);
  ctx.scene.add(view.group);
  const furniture = new FurnitureView(roadsData.furniture);
  ctx.scene.add(furniture.group);
  if (ctx.params.get('lots') !== '0') ctx.scene.add(lotSlabs(city.layout));
  ctx.scene.add(groundSphere());
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  ctx.camera.near = 0.2;
  ctx.camera.far = 20000;
  ctx.camera.updateProjectionMatrix();

  // A few places worth looking at, in chart metres: [x, height, z] for the eye and the target.
  const [r0, r1] = [city.plan.ring[0], city.plan.ring[1]];
  const ringMid: [number, number] = [(r0[0] + r1[0]) / 2, (r0[1] + r1[1]) / 2];
  const radial = city.plan.roads.find((r) => r.role === 'radial')!.points;
  const out = (k: number): [number, number] => [radial[0][0] + (radial[1][0] - radial[0][0]) * k, radial[0][1] + (radial[1][1] - radial[0][1]) * k];
  const park = city.plan.park !== null ? city.plan.pieces[city.plan.park].polygon : null;
  const parkC = park ? park.reduce((a, p) => [a[0] + p[0] / park.length, a[1] + p[1] / park.length], [0, 0]) : [0, 0];
  const views: Record<string, View> = {
    orbit: 'orbit',
    '100': { eye: [-150, 100, -150], target: [60, 0, 60] },
    street: { eye: [...withH(out(0.4), 1.8)], target: [...withH(out(0.6), 1.4)] },
    ring: { eye: [ringMid[0] * 1.15, 30, ringMid[1] * 1.15], target: [r1[0], 0, r1[1]] },
    radial: { eye: [...withH(out(0.15), 25)], target: [...withH(out(0.7), 0)] },
    median: medianView(roadsData.medians),
    park: { eye: [parkC[0] * 0.6, 60, parkC[1] * 0.6], target: [parkC[0], 0, parkC[1]] },
  };

  // The stand-in sun follows the view: a golden-hour light from the south-west of wherever we are,
  // so every view is lit the same way (the real sun is fixed, DESIGN §9.7). With `?night` it sets.
  const night = ctx.params.has('night');
  const sunAt = (x: number, z: number) => {
    const f = frameAt(x, z, newFrame());
    const v = (a: { x: number; y: number; z: number }, k: number) => new THREE.Vector3(a.x, a.y, a.z).multiplyScalar(k);
    const toward = v(f.up, night ? -0.3 : 0.62).add(v(f.east, -0.55)).add(v(f.south, 0.55));
    lights.setSun(toward);
    lights.sun.intensity = night ? 0.15 : 2.4;
    lights.fill.intensity = night ? 0.35 : 0.9;
    furniture.updateLighting(toward);
  };
  const look = (eye: number[], target: number[]) => {
    const e = chartToLocal(eye[0], eye[1], eye[2], new THREE.Vector3());
    const t = chartToLocal(target[0], target[1], target[2], new THREE.Vector3());
    const up = frameAt(eye[0], eye[2], newFrame()).up;
    ctx.lookAt(e.toArray(), t.toArray(), [up.x, up.y, up.z]);
    sunAt(target[0], target[2]);
    view.update(ctx.camera.position);
  };
  const go = (name: string) => {
    const v = views[name] ?? views.street;
    if (v === 'orbit') {
      ctx.lookAt(orbitEye(2100), [0, 0, 0], [0, 1, 0]);
      const sun = new THREE.Vector3(1500, 1600, 1500);
      lights.setSun(sun);
      furniture.updateLighting(sun);
      view.update(ctx.camera.position);
    } else look(v.eye, v.target);
  };
  go(ctx.params.get('view') ?? 'street');
  if (ctx.params.has('inspect')) {
    const target = ctx.camera.position.clone().add(ctx.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(40));
    ctx.inspect(target, target.clone().normalize(), 60);
  }
  ctx.onFrame(() => view.update(ctx.camera.position));
  ctx.hook('view', (name: string) => go(name));
  ctx.hook('look', (eye: number[], target: number[]) => look(eye, target));

  ctx.ready({
    layoutMs: Math.round(t1 - t0),
    roadsMs: Math.round(t2 - t1),
    lots: city.layout.lots.length,
    chunks: roadsData.stats.chunks,
    surfaceTriangles: roadsData.stats.surfaceTriangles,
    paintTriangles: roadsData.stats.paintTriangles,
    lamps: roadsData.stats.lamps,
    trees: roadsData.stats.trees,
    junctions: city.flat.graph.junctions.length,
  });
}

/** Looking along the boulevard's longest planted median, from beside its start. */
function medianView(medians: readonly MedianStrip[]): View {
  let best = medians[0];
  for (const m of medians) if (Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) > Math.hypot(best.b[0] - best.a[0], best.b[1] - best.a[1])) best = m;
  const [dx, dz] = best.dir;
  return {
    eye: [best.a[0] - dx * 18 - dz * 9, 7, best.a[1] - dz * 18 + dx * 9],
    target: [best.b[0], 1, best.b[1]],
  };
}

const DISTRICT_COLOR: Record<DistrictId, number> = {
  downtown: 0x7f9bb8,
  park: 0x9fb07a,
  midtown: 0xc4ab8a,
  residential: 0xd8c9a6,
  harbour: 0x8b98a3,
  oldtown: 0xc98a68,
};
const LANDMARK_COLOR = { needle: 0xd84a4a, crane: 0xf0a030, waterTower: 0x40b8c8 } as const;

/** Every lot as a 0.5 m slab, subdivided and bent onto the ground like the roads. */
function lotSlabs(layout: CityLayout): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const out = new THREE.Vector3();
  const color = new THREE.Color();
  const indices: number[] = [];
  for (const lot of layout.lots) {
    const flat = { positions: [] as number[], indices: [] as number[] };
    const p = lot.outline;
    const h = 0.5;
    // Top: a fan from the centroid (lots are near-convex), then walls round the outline.
    let cx = 0, cz = 0;
    for (const [x, z] of p) { cx += x; cz += z; }
    cx /= p.length;
    cz /= p.length;
    flat.positions.push(cx, h, cz);
    for (const [x, z] of p) flat.positions.push(x, h, z);
    for (let i = 0; i < p.length; i++) flat.indices.push(0, 1 + ((i + 1) % p.length), 1 + i);
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i];
      const [bx, bz] = p[(i + 1) % p.length];
      const base = flat.positions.length / 3;
      flat.positions.push(ax, -0.2, az, bx, -0.2, bz, bx, h, bz, ax, h, az);
      flat.indices.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    }
    const refined = refineMesh(flat, 5);
    color.setHex(lot.landmark ? LANDMARK_COLOR[lot.landmark] : DISTRICT_COLOR[lot.district]);
    const base = positions.length / 3;
    for (let k = 0; k < refined.positions.length; k += 3) {
      chartToLocal(refined.positions[k], refined.positions[k + 1], refined.positions[k + 2], out);
      positions.push(out.x, out.y, out.z);
      colors.push(color.r, color.g, color.b);
    }
    for (const i of refined.indices) indices.push(base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, createLitMaterial({ name: 'lot-slabs', vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = 'lot-slabs';
  return mesh;
}

/** The city ground a little below the roads, pavement-coloured inside the city's outline and green outside it. */
function withH([x, z]: [number, number], h: number): [number, number, number] {
  return [x, h, z];
}

function groundSphere(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(GROUND_RADIUS - 0.05, 720, 360);
  const pos = geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const city = new THREE.Color(0x8d8a84);
  const land = new THREE.Color(0x6f9a58);
  const outline = defaultCityOutline();
  for (let i = 0; i < pos.count; i++) {
    const r = GROUND_RADIUS - 0.05;
    const c = beyondOutlineAt(outline, pos.getX(i) / r, pos.getY(i) / r, pos.getZ(i) / r) <= 0 ? city : land;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geometry, createLitMaterial({ name: 'roads-ground', vertexColors: true }));
  mesh.name = 'roads-ground';
  return mesh;
}
