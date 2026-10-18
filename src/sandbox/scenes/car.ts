/**
 * `?scene=car`: the car (CAR WITH ARMS?). Two ways to look at it:
 *
 *   view=model         a closeup on a plain ground, to compare with shots/car-reference.png
 *     angle=<deg>      where the camera stands round the car (0: in front, 90: its left)
 *     elev=<deg>       how high (default 14)
 *     dist=<m>         how far (default 5.2)
 *     turntable=1      orbit
 *     night=1          lights on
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
import { CAR } from '../../character/carModel';
import { createCarView } from '../../character/carView';
import { newPlayerSnapshot } from '../../contracts/game';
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

/** The car standing on a plain ground at the origin, facing +z: the real view, idling. */
function model(ctx: SandboxContext, p: URLSearchParams): void {
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  lights.setSun(new THREE.Vector3(0.6, 0.9, 0.7));
  ctx.scene.background = new THREE.Color(0xc9d6e3);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xb8b2a6 }));
  ctx.scene.add(ground);
  const car = createCarView();
  ctx.scene.add(car.root);
  if (p.get('night') === '1') car.setNightGlow(1);
  const snap = newPlayerSnapshot();
  snap.mode = 'running';
  snap.supported = true;
  snap.position = { x: 0, y: car.standHeight, z: 0 };
  snap.up = { x: 0, y: 1, z: 0 };
  snap.contactNormal = { x: 0, y: 1, z: 0 };
  snap.heading = { x: 0, y: 0, z: 1 };

  const dist = Number(p.get('dist') ?? 5.2);
  const elev = (Number(p.get('elev') ?? 14) * Math.PI) / 180;
  let angle = (Number(p.get('angle') ?? 35) * Math.PI) / 180;
  const turn = p.get('turntable') === '1';
  ctx.camera.fov = 40;
  ctx.camera.near = 0.05;
  ctx.camera.updateProjectionMatrix();
  const place = () => {
    ctx.camera.position.set(Math.sin(angle) * Math.cos(elev) * dist, CAR.centreY + Math.sin(elev) * dist, Math.cos(angle) * Math.cos(elev) * dist);
    ctx.camera.lookAt(0, CAR.centreY - 0.05, 0);
  };
  const frame = (dt: number) => {
    snap.time += dt;
    car.update(snap, snap, 1, dt);
    if (turn) angle += dt * 0.6;
    place();
  };
  frame(1 / 60);
  ctx.onFrame((dt) => frame(dt));
  ctx.ready({ view: 'model' });
}
