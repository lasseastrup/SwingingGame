/**
 * `?scene=car`: the car (CAR WITH ARMS?). Two ways to look at it:
 *
 *   view=model         a closeup on a plain ground, to compare with shots/car-reference.png
 *     angle=<deg>      where the camera stands round the car (0: in front, 90: its left)
 *     elev=<deg>       how high (default 14)
 *     dist=<m>         how far (default 5.2)
 *     turntable=1      orbit
 *
 *   state=<scenario>   the car driven by the synthetic snapshots on the stand-in city (default
 *                      `drifting`): every scenario of `?scene=character` (tour, idle, running,
 *                      swinging, double, slingshot, zipping, perched, airborne, diving, wallrun,
 *                      landing, rolling, stumbling, waterRun) plus `drifting`, with that scene's
 *                      cameras and hooks (cam=chase|side|front|back|orbit|top|up|wall, dist, t,
 *                      pause, fx=0, night=1, hud=0).
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { buildCarMeshes, CAR } from '../../character/carModel';
import { SCENARIO_NAMES, type ScenarioName } from '../../character/synthetic';
import { playback } from './character';

export default function car(ctx: SandboxContext): void {
  const p = ctx.params;
  if (p.get('view') === 'model') {
    model(ctx, p);
    return;
  }
  const state = p.get('state') ?? 'drifting';
  const scenario = ((SCENARIO_NAMES as readonly string[]).includes(state) ? state : 'drifting') as ScenarioName;
  if (!p.has('cam')) p.set('cam', 'chase');
  if (!p.has('dist') && p.get('cam') === 'chase') p.set('dist', '7.5');
  playback(ctx, {
    scenario,
    car: true,
    hud: (v) => {
      const f = v.frame;
      return `throttle ${f.throttle.toFixed(2)}  steer ${f.steer.toFixed(2)}  drift ${f.drift.toFixed(2)} L${f.driftLevel}  boost ${f.boost.toFixed(2)}`;
    },
  });
}

function model(ctx: SandboxContext, p: URLSearchParams): void {
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  lights.setSun(new THREE.Vector3(0.6, 0.9, 0.7));
  ctx.scene.background = new THREE.Color(0xc9d6e3);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xb8b2a6 }));
  ctx.scene.add(ground);
  const chassis = new THREE.Group();
  const body = new THREE.Group();
  chassis.add(body);
  ctx.scene.add(chassis);
  const meshes = buildCarMeshes(body, chassis);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  for (let i = 0; i < 4; i++) {
    const left = i % 2 === 0;
    const front = i < 2;
    pos.set(left ? CAR.wheelX : -CAR.wheelX, CAR.wheelRadius, front ? CAR.wheelZ : -CAR.wheelZ);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), left ? 0 : Math.PI);
    meshes.wheels.setMatrixAt(i, m.compose(pos, q, one));
  }
  for (const s of [0, 1]) {
    const x = s === 0 ? CAR.eye.x : -CAR.eye.x;
    meshes.eyes.setMatrixAt(s, m.compose(pos.set(x, CAR.eye.y, CAR.eye.z), q.identity(), new THREE.Vector3(CAR.eyeRadius, CAR.eyeRadius, CAR.eyeDepth)));
    meshes.face.setMatrixAt(s, m.compose(pos.set(x * 0.98, CAR.eye.y + 0.01, CAR.eye.z + CAR.eyeDepth * 0.93), q.identity(), new THREE.Vector3(0.055, 0.06, 0.02)));
  }
  meshes.face.setMatrixAt(2, m.compose(pos.copy(CAR.mouth), q.identity(), new THREE.Vector3(0.13, 0.09, 0.025)));
  for (const s of [0, 1]) meshes.face.setMatrixAt(3 + s, m.compose(pos.set(s === 0 ? 0.045 : -0.045, CAR.mouth.y + 0.055, CAR.mouth.z + 0.012), q.identity(), new THREE.Vector3(0.042, 0.032, 0.014)));

  const dist = Number(p.get('dist') ?? 5.2);
  const elev = (Number(p.get('elev') ?? 14) * Math.PI) / 180;
  let angle = (Number(p.get('angle') ?? 35) * Math.PI) / 180;
  const turn = p.get('turntable') === '1';
  ctx.camera.fov = 40;
  ctx.camera.updateProjectionMatrix();
  const place = () => {
    ctx.camera.position.set(Math.sin(angle) * Math.cos(elev) * dist, CAR.centreY + Math.sin(elev) * dist, Math.cos(angle) * Math.cos(elev) * dist);
    ctx.camera.lookAt(0, CAR.centreY - 0.05, 0);
  };
  place();
  ctx.onFrame((dt) => {
    if (turn) angle += dt * 0.6;
    place();
  });
  ctx.ready({ view: 'model' });
}
