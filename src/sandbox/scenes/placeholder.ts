/**
 * `?scene=placeholder`: the stand-in world (src/world/placeholder.ts) on its own, to look around in
 * and to check the harness with. `?view=orbit|street|roof` picks the opening camera.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { orbitEye } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { buildPlaceholderWorld, groundPoint } from '../../world/placeholder';
import { newRayHit } from '../../contracts/world';

export default function placeholder(ctx: SandboxContext): void {
  const t0 = performance.now();
  const world = buildPlaceholderWorld(Number(ctx.params.get('seed') ?? 1));
  const buildMs = performance.now() - t0;
  ctx.scene.add(world.group);
  const lights = new StandInLights();
  ctx.scene.add(lights.group);

  const spawn = world.spawn.position;
  const up = spawn.clone().normalize();
  const view = ctx.params.get('view') ?? 'roof';
  if (view === 'orbit') {
    ctx.camera.far = 20000;
    ctx.camera.updateProjectionMatrix();
    ctx.lookAt(orbitEye(3400), [0, 0, 0], [0, 1, 0]);
  } else if (view === 'street') {
    const at = groundPoint(1200, 0, 1.8);
    const ahead = groundPoint(1260, 0, 6);
    ctx.lookAt(at.toArray(), ahead.toArray(), at.clone().normalize().toArray());
  } else {
    const heading = world.spawn.heading;
    const eye = spawn.clone().addScaledVector(heading, -14).addScaledVector(up, 6);
    const target = spawn.clone().addScaledVector(heading, 40);
    ctx.lookAt(eye.toArray(), target.toArray(), up.toArray());
  }
  if (ctx.params.has('inspect')) ctx.inspect(spawn, up, 60);

  // A raycast probe for the harness: first hit from a point along a direction (planet-local metres).
  const hit = newRayHit();
  ctx.hook('raycast', (o: number[], d: number[], max = 200) => {
    const dir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    return world.query.raycast({ x: o[0], y: o[1], z: o[2] }, dir, max, hit) ? structuredClone(hit) : null;
  });
  ctx.ready({ ...world.stats, buildMs: Math.round(buildMs) });
}
