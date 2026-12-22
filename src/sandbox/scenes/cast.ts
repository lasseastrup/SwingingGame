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
import { POSE_SIZE, newStand, restPose, writePuppet, type Stand } from '../../life/cast/puppet/rig';
import { GESTURES, blink, newCue, relax, stride, walk, type Cue, type GestureName } from '../../life/cast/puppet/acting';
import { carryPose, heldBy, placeHeld } from '../../life/cast/puppet/held';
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
  const vels = new Float32Array(POSE_SIZE * N);
  const target = new Float32Array(POSE_SIZE);
  const stands: Stand[] = [];
  const cues: Cue[] = [];
  const acts: GestureName[] = [];
  /** Walking speed for everybody (m/s), and the phase of it. */
  let speed = Number(params.get('walk') ?? 0);
  const phase = new Float32Array(N);
  const spacing = Number(params.get('gap') ?? 0.92);
  const recast = (first: number, same = params.has('same')) => {
    for (let i = 0; i < N; i++) {
      const who = makePerson(same ? first : first + i);
      people[i] = who;
      writeLook(look.data, i, who.look);
      restPose(poses, i * POSE_SIZE, who.look.build);
      const s = newStand();
      s.x = (i - (N - 1) / 2) * -spacing;
      stands[i] = s;
      cues[i] = { ...newCue(), seed: (who.seed * 0.618) % 1, clock: who.seed * 1.7, right: heldBy(who.carries) !== 'right' };
      acts[i] = acts[i] ?? 'idle';
      // The same person all along the line: an animation strip.
      if (same) phase[i] = i / N;
    }
    look.texture.needsUpdate = true;
  };
  recast(Number(params.get('seed') ?? 1));
  /** Give everybody something to do: a list of gestures, cycled along the line. */
  const act = (names: GestureName[]) => {
    for (let i = 0; i < N; i++) {
      acts[i] = names[i % names.length];
      cues[i].t = 0;
    }
  };
  const animate = (dt: number) => {
    for (let i = 0; i < N; i++) {
      const who = people[i];
      const b = who.look.build;
      const c = cues[i];
      c.t += dt;
      c.clock += dt;
      restPose(target, 0, b);
      const v = (speed * (who.pace / 1.3)) / b.scale;
      if (speed > 0) {
        phase[i] += (v / stride(v)) * dt;
        walk(target, 0, phase[i], v, 1, b, { bounce: who.bounce, sway: who.sway, stoop: who.stoop });
      }
      carryPose(who.carries, target, 0, c);
      if (speed === 0 || acts[i] !== 'idle') GESTURES[acts[i]](target, 0, c);
      blink(target, 0, c.clock, c.seed);
      relax(poses, vels, target, i * POSE_SIZE, 0, dt);
      writePuppet(pose.data, i, poses, i * POSE_SIZE, b, stands[i]);
      placeHeld(who.carries, pose.data, i, poses, i * POSE_SIZE, c);
    }
    pose.texture.needsUpdate = true;
  };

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
  let frozen = false;
  ctx.onFrame((d) => {
    dt = d;
    world.update(d);
    if (!frozen) animate(d);
    mats.uniforms.uPixel.value = pixelSize(view.fov, ctx.renderer.domElement.height, world.metresPerUnit);
  });
  ctx.setRender((renderer, _scene, camera) => {
    world.placeCamera(camera, view, 'street');
    world.render(renderer, camera, dt);
  });
  ctx.hook('eye', place);
  ctx.hook('recast', recast);
  ctx.hook('act', act);
  ctx.hook('walk', (v: number) => void (speed = v));
  ctx.hook('turn', (yaw: number) => stands.forEach((s) => Object.assign(s, { lx: Math.cos(yaw), lz: -Math.sin(yaw), fx: Math.sin(yaw), fz: Math.cos(yaw) })));
  ctx.hook('seeds', (list: number[]) => list.forEach((x, i) => cues[i] && (cues[i].seed = x)));
  // Run the acting for a while at a fixed step, then hold it for the picture.
  ctx.hook('run', (seconds: number, step = 1 / 60) => {
    frozen = true;
    for (let t = 0; t < seconds; t += step) animate(step);
  });
  ctx.hook('tod', (name: TimeOfDay) => world.setTimeOfDay(name, CITY_LONGITUDE));
  ctx.ready({ buildMs: Math.round(buildMs), triangles: geometry.index!.count / 3 });
}
