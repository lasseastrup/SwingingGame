/**
 * `?scene=cast`: the people of Handover and the named cast, on a bit of pavement under the planet's
 * own light.
 *
 *   show=people|who|street         a line-up of citizens (default), one named character, a crowd
 *   tod=golden|day|morning|night   the light (default golden)
 *   seed=<n> n=<count>             which citizens, how many
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import type { TimeOfDay } from '../../contracts/game';
import { gameQuality, type QualityTier } from '../../render/quality';
import { pixelRatioFor } from '../../render/renderer';
import { createLitMaterial } from '../../render/litMaterial';
import { CITY_LONGITUDE, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { CASCADE_LAYER, PlanetWorld, type CameraPose } from '../../world/planet/PlanetWorld';
import { createPuppetMaterials, lookTexture, pixelSize, poseTexture } from '../../life/cast/puppet/material';
import { personGeometry } from '../../life/cast/puppet/person';
import { wardrobe } from '../../life/cast/puppet/wardrobe';
import { P, POSE_SIZE, newStand, restPose, writePuppet, type Stand } from '../../life/cast/puppet/rig';
import { writeLook } from '../../life/cast/puppet/look';
import { makePerson, type Person } from '../../life/crowd/people';

export default async function cast(ctx: SandboxContext): Promise<void> {
  const params = ctx.params;
  const quality = gameQuality((params.get('quality') ?? 'high') as QualityTier);
  ctx.renderer.setPixelRatio(pixelRatioFor(quality));
  ctx.renderer.setSize(ctx.container.clientWidth, ctx.container.clientHeight);
  const world = new PlanetWorld(quality);
  const t0 = performance.now();
  await world.build(5150);
  const buildMs = performance.now() - t0;
  world.setTimeOfDay((params.get('tod') ?? 'golden') as TimeOfDay, CITY_LONGITUDE);

  // The stage: a disc of pavement at a spot in the city, and its frame.
  const sx = Number(params.get('x') ?? -120);
  const sz = Number(params.get('z') ?? 60);
  const frame = frameAt(sx, sz, newFrame());
  const at = chartToLocal(sx, 0, sz, new THREE.Vector3());
  const east = new THREE.Vector3(frame.east.x, frame.east.y, frame.east.z);
  const south = new THREE.Vector3(frame.south.x, frame.south.y, frame.south.z);
  const up = new THREE.Vector3(frame.up.x, frame.up.y, frame.up.z);
  const stage = new THREE.Group();
  stage.name = 'stage';
  stage.position.copy(at);
  stage.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, up, south));
  // Beside the game group, as in the game: moving things stay out of the planet-wide shadow map.
  const dynamic = new THREE.Group();
  dynamic.scale.setScalar(1 / world.metresPerUnit);
  dynamic.updateMatrix();
  world.view.spin.add(dynamic);
  dynamic.add(stage);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 0.3, 64).translate(0, -0.15, 0), createLitMaterial({ name: 'stage', color: 0xb9b4a9 }));
  floor.layers.enable(CASCADE_LAYER);
  stage.add(floor);

  const N = Number(params.get('n') ?? 6);
  const pose = poseTexture(N);
  const look = lookTexture(N);
  const mats = createPuppetMaterials(pose.texture, look.texture, wardrobe().texture, null);
  const geometry = personGeometry(params.get('lod') !== '1', N);
  const mesh = new THREE.Mesh(geometry, mats.lit);
  mesh.frustumCulled = false;
  const caster = new THREE.Mesh(geometry, mats.shadow);
  caster.frustumCulled = false;
  caster.layers.set(CASCADE_LAYER);
  stage.add(mesh, caster);
  const rows = geometry.getAttribute('aRow') as THREE.InstancedBufferAttribute;
  for (let i = 0; i < N; i++) rows.setX(i, i);
  geometry.instanceCount = N;

  const people: Person[] = [];
  const poses = new Float32Array(POSE_SIZE * N);
  const stands: Stand[] = [];
  const recast = (first: number) => {
    for (let i = 0; i < N; i++) {
      const who = makePerson(first + i);
      people[i] = who;
      writeLook(look.data, i, who.look);
      restPose(poses, i * POSE_SIZE, who.look.build);
      const s = newStand();
      s.x = (i - (N - 1) / 2) * -0.92;
      stands[i] = s;
      if (i % 3 === 1) {
        const o = i * POSE_SIZE;
        poses[o + P.rx] = 0.44;
        poses[o + P.ry] = 1.36;
        poses[o + P.rz] = 0.12;
        poses[o + P.rPitch] = 0.1;
        poses[o + P.rRoll] = 0.12;
        poses[o + P.rTwist] = 0;
        poses[o + P.rSpread] = 1;
        poses[o + P.rCurl] = poses[o + P.rIndex] = poses[o + P.rThumb] = 0;
        poses[o + P.rSize] = 1.5;
        poses[o + P.open] = 0.8;
        poses[o + P.curve] = 1;
      }
    }
    look.texture.needsUpdate = true;
  };
  recast(Number(params.get('seed') ?? 1));

  const view: CameraPose = { position: at.clone(), target: at.clone(), up, fov: 34 };
  const place = (px: number, py: number, pz: number, tx: number, ty: number, tz: number, fov = 34) => {
    view.position = new THREE.Vector3(px, py, pz).applyMatrix4(stage.matrix);
    view.target = new THREE.Vector3(tx, ty, tz).applyMatrix4(stage.matrix);
    view.fov = fov;
  };
  stage.updateMatrix();
  place(0, 1.5, 7, 0, 0.75, 0);
  world.setShadowFocus(at);

  let dt = 1 / 60;
  ctx.onFrame((d) => {
    dt = d;
    world.update(d);
    for (let i = 0; i < N; i++) writePuppet(pose.data, i, poses, i * POSE_SIZE, people[i].look.build, stands[i]);
    pose.texture.needsUpdate = true;
    mats.uniforms.uPixel.value = pixelSize(view.fov, ctx.renderer.domElement.height, world.metresPerUnit);
  });
  ctx.setRender((renderer, _scene, camera) => {
    world.placeCamera(camera, view, 'street');
    world.render(renderer, camera, dt);
  });
  ctx.hook('eye', place);
  ctx.hook('recast', recast);
  ctx.hook('tod', (name: TimeOfDay) => world.setTimeOfDay(name, CITY_LONGITUDE));
  ctx.ready({ buildMs: Math.round(buildMs), triangles: geometry.index!.count / 3 });
}
