/**
 * `?scene=cast`: the people of Handover and the named cast, on a bit of pavement under the planet's
 * own light. (For the crowd at work on a street, see the real game: `?scene=game`.)
 *
 *   who=<name>[,<name>]            named characters instead of a line-up of citizens
 *   play=<gesture>                 what they do
 *   seed=<n> n=<count>             which citizens, how many
 *   same                           the same citizen all along the line, a step apart: an animation strip
 *   tod=golden|day|morning|night   the light (default golden)
 *   lod=1                          the far level of detail
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import type { TimeOfDay } from '../../contracts/game';
import { gameQuality, type QualityTier } from '../../render/quality';
import { pixelRatioFor } from '../../render/renderer';
import { createLitMaterial } from '../../render/litMaterial';
import { CITY_LONGITUDE, chartToLocal, frameAt, newFrame } from '../../world/chart';
import { CASCADE_LAYER, PlanetWorld, type CameraPose } from '../../world/planet/PlanetWorld';
import { stride, type GestureName } from '../../life/cast/puppet/acting';
import { writeLook } from '../../life/cast/puppet/look';
import { POSE_SIZE, restPose } from '../../life/cast/puppet/rig';
import { Citizen, DO, perform, wear, type Rows } from '../../life/crowd/citizen';
import { makePerson } from '../../life/crowd/people';
import { CrowdRenderer } from '../../life/crowd/render';
import { signAtlas } from '../../life/crowd/signs';
import { styleId } from '../../life/cast/puppet/wardrobe';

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
  const up = new THREE.Vector3(frame.up.x, frame.up.y, frame.up.z);
  const stage = new THREE.Group();
  stage.name = 'stage';
  stage.position.copy(at);
  stage.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(new THREE.Vector3(frame.east.x, frame.east.y, frame.east.z), up, new THREE.Vector3(frame.south.x, frame.south.y, frame.south.z)),
  );
  // Beside the game group, as in the game: moving things stay out of the planet-wide shadow map.
  const dynamic = new THREE.Group();
  dynamic.scale.setScalar(1 / world.metresPerUnit);
  dynamic.updateMatrix();
  world.view.spin.add(dynamic);
  dynamic.add(stage);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 0.3, 64).translate(0, -0.15, 0), createLitMaterial({ name: 'stage', color: 0xb9b4a9 }));
  floor.layers.enable(CASCADE_LAYER);
  stage.add(floor);
  stage.updateMatrix();

  const view: CameraPose = { position: at.clone(), target: at.clone(), up, fov: 34 };
  const place = (px: number, py: number, pz: number, tx: number, ty: number, tz: number, fov = 34) => {
    view.position = new THREE.Vector3(px, py, pz).applyMatrix4(stage.matrix);
    view.target = new THREE.Vector3(tx, ty, tz).applyMatrix4(stage.matrix);
    view.fov = fov;
  };
  place(0, 1.5, 7, 0, 0.75, 0);
  world.setShadowFocus(at);

  // People ----------------------------------------------------------------------------------------
  const N = Number(params.get('n') ?? 6);
  const render = new CrowdRenderer(N, params.get('lod') === '1' ? 0 : N, N, signAtlas());
  dynamic.add(render.root);
  const rows: Rows = { data: render.pose.data, pose: new Float32Array(POSE_SIZE * N), vel: new Float32Array(POSE_SIZE * N) };
  let people: Citizen[] = [];
  /** Walking speed for everybody (m/s). */
  let speed = Number(params.get('walk') ?? 0);
  const spacing = Number(params.get('gap') ?? 0.92);
  const acts: GestureName[] = [];
  let turned = 0;
  const recast = (first: number, same = params.has('same')) => {
    people = [];
    for (let i = 0; i < N; i++) {
      const c = new Citizen(i, makePerson(same ? first : first + i));
      writeLook(render.look.data, i, c.person.look);
      restPose(rows.pose, i * POSE_SIZE, c.build);
      c.on = true;
      c.x = sx + (i - (N - 1) / 2) * -spacing;
      c.z = sz;
      c.y = 0;
      c.heading = turned;
      c.big = c.person.aid;
      // The same person all along the line: an animation strip.
      if (same) c.phase = i / N;
      c.do = DO.stand;
      c.gesture = acts[i] ?? 'idle';
      people.push(c);
    }
    render.look.texture.needsUpdate = true;
  };
  recast(Number(params.get('seed') ?? 1));
  /** Give everybody something to do: a list of gestures, cycled along the line. */
  const act = (names: GestureName[]) => {
    people.forEach((c, i) => {
      acts[i] = names[i % names.length];
      wear(c, render.look.data, acts[i] === 'holdSign' ? (i % 2 ? 'sign' : 'card') : acts[i] === 'film' || acts[i] === 'phone' ? 'phone' : c.person.carries);
      c.gesture = 'none';
      c.play(acts[i]);
      c.raised = acts[i] === 'highFive';
    });
    render.look.texture.needsUpdate = true;
  };
  const animate = (dt: number) => {
    render.begin();
    for (const c of people) {
      c.t += dt;
      c.cue.t += dt;
      c.cue.clock += dt;
      c.v = speed * (c.person.pace / 1.3);
      const v = c.v / c.build.scale;
      c.phase += (v / stride(v)) * dt;
      perform(c, dt, rows);
      render.person(c.row, params.get('lod') !== '1');
      render.cast(c.row);
      if (c.big) render.extra(c.row, styleId('extra', c.big));
      const p = chartToLocal(c.x, c.y + 0.02, c.z, new THREE.Vector3());
      render.blob(p.x, p.y, p.z, 0.33 * c.build.scale, 0.5);
    }
    render.end();
  };

  let dt = 1 / 60;
  let frozen = false;
  ctx.onFrame((d) => {
    dt = d;
    world.update(d);
    if (!frozen) animate(d);
  });
  ctx.setRender((renderer, _scene, camera) => {
    world.placeCamera(camera, view, 'street');
    world.render(renderer, camera, dt);
  });
  ctx.hook('eye', place);
  ctx.hook('recast', recast);
  ctx.hook('act', act);
  ctx.hook('walk', (v: number) => void (speed = v));
  ctx.hook('turn', (yaw: number) => {
    turned = yaw;
    for (const c of people) c.heading = yaw;
  });
  ctx.hook('seeds', (list: number[]) => list.forEach((x, i) => people[i] && (people[i].cue.seed = x)));
  /** Give people the big things of the wardrobe: a pram, a wheelchair, a crate … */
  ctx.hook('big', (list: (Citizen['big'])[]) => {
    people.forEach((c, i) => {
      c.big = list[i % list.length];
      if (c.big === 'crate') c.y = 0.44;
    });
  });
  // Run the acting for a while at a fixed step, then hold it for the picture.
  ctx.hook('run', (seconds: number, step = 1 / 60) => {
    frozen = true;
    for (let t = 0; t < seconds; t += step) animate(step);
  });
  ctx.hook('tod', (name: TimeOfDay) => world.setTimeOfDay(name, CITY_LONGITUDE));
  // At night the crowd's own fill light grows (Crowd.follow); here somebody has to say so.
  ctx.hook('fill', (x: number, y: number) => void Object.assign(render.materials.uniforms.uStudio.value, { x, y }));
  ctx.ready({ buildMs: Math.round(buildMs) });
}
