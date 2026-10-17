/**
 * `?scene=roads`: the city's layout and road network on their own (workstream B).
 *
 * `?view=orbit|100|street|seam|seam30|boulevard|tee` picks the opening camera; `?seed=` the city.
 * `?inspect` adds orbit controls round the view's target. Hooks for the harness:
 * `__sandbox.view(name)` moves the camera to a named view, `__sandbox.look(eye, target)` to a chart
 * position (chart metres [x, h, z]).
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights, createLitMaterial } from '../../render/litMaterial';
import { BELT_HALF_WIDTH_Z, GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { generateStreetPlan } from '../../world/layout/plan';
import { buildCityNetwork } from '../../world/layout/network';
import { buildFlatRoads } from '../../world/roads/flat';
import { buildRoadChunks } from '../../world/roads/chunks';
import { RoadsView } from '../../world/roads/view';

type View = { eye: [number, number, number]; target: [number, number, number] } | 'orbit';

export default function roads(ctx: SandboxContext): void {
  const seed = Number(ctx.params.get('seed') ?? 1);
  const t0 = performance.now();
  const plan = generateStreetPlan(seed);
  const net = buildCityNetwork(plan);
  const flat = buildFlatRoads(net.network);
  const { chunks, stats } = buildRoadChunks(flat.pieces, [], { seed });
  const buildMs = performance.now() - t0;

  const view = new RoadsView(chunks);
  ctx.scene.add(view.group);
  ctx.scene.add(groundSphere());
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  ctx.camera.near = 0.2;
  ctx.camera.far = 20000;
  ctx.camera.updateProjectionMatrix();

  // A few places worth looking at, in chart metres: [x, height, z] for the eye and the target.
  const b = plan.boulevard;
  const mid = b[Math.floor(b.length / 2)];
  const firstStreet = plan.streets[0].x;
  const views: Record<string, View> = {
    orbit: 'orbit',
    '100': { eye: [900, 100, 60], target: [1150, 0, -40] },
    street: { eye: [1300, 1.8, 13], target: [1360, 1.2, 11] },
    seam: { eye: [-35, 1.8, 13.5], target: [25, 1.2, 9] },
    seam30: { eye: [-60, 30, 40], target: [20, 0, 0] },
    boulevard: { eye: [mid.x - 90, 45, mid.z - 70], target: [mid.x, 0, mid.z] },
    tee: { eye: [firstStreet + 40, 20, 255], target: [firstStreet, 0, 300] },
  };

  // The stand-in sun follows the view: a golden-hour light from the south-west of wherever we are,
  // so every view is lit the same way (the real sun is fixed, DESIGN §9.7).
  const sunAt = (x: number, z: number) => {
    const f = frameAt(x, z, newFrame());
    const v = (a: { x: number; y: number; z: number }, k: number) => new THREE.Vector3(a.x, a.y, a.z).multiplyScalar(k);
    lights.setSun(v(f.up, 0.62).add(v(f.east, -0.55)).add(v(f.south, 0.55)));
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
      ctx.lookAt([1500, 1250, 1900], [0, 0, 0], [0, 1, 0]);
      lights.setSun(new THREE.Vector3(1500, 1600, 1500));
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
    buildMs: Math.round(buildMs),
    chunks: stats.chunks,
    surfaceTriangles: stats.surfaceTriangles,
    paintTriangles: stats.paintTriangles,
    junctions: flat.graph.junctions.length,
    edges: flat.graph.edges.length,
  });
}

/** The city ground a little below the roads, pavement-coloured in the belt and green outside it. */
function groundSphere(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(GROUND_RADIUS - 0.05, 720, 360);
  const pos = geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const belt = new THREE.Color(0x8d8a84);
  const land = new THREE.Color(0x6f9a58);
  const zLimit = BELT_HALF_WIDTH_Z;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / (GROUND_RADIUS - 0.05);
    const z = -GROUND_RADIUS * Math.atanh(Math.max(-0.999999, Math.min(0.999999, y)));
    const c = Math.abs(z) <= zLimit ? belt : land;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geometry, createLitMaterial({ name: 'roads-ground', vertexColors: true }));
  mesh.name = 'roads-ground';
  return mesh;
}
