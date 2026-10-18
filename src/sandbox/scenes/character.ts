/**
 * `?scene=character`: the procedural hero on the stand-in city, driven by synthetic snapshots
 * (src/character/synthetic.ts) so every movement state can be watched and screenshotted.
 *
 *   state=<scenario>   tour | idle | running | swinging | double | slingshot | zipping | perched |
 *                      airborne | diving | wallrun | landing | rolling | stumbling | waterRun
 *   cam=side|front|chase|orbit|back|top   follow camera (default side)
 *   dist=<m>           camera distance (default 4.5; chase uses the game's 6.5)
 *   t=<s>              start at this time (the scenario is simulated up to it)
 *   pause=1            hold still after seeking (for screenshots)
 *   turntable=1        orbit the camera round the hero
 *   fov=<deg>          camera field of view (default 55)
 *   hud=0              hide the state readout
 *   fx=0               without the effects view
 *   night=1            the suit trim glowing
 *
 * Hooks for the harness (`h.sandbox(name, ...)`): `seek(t)`, `state()`, `perf()` (CPU time of the
 * character and effects updates), `drawCalls()` (draw calls of the hero and effects alone).
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { buildPlaceholderWorld } from '../../world/placeholder';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../contracts/game';
import { DEFAULT_SETTINGS } from '../../contracts/game';
import { createCharacterView, HeroView } from '../../character/view';
import { createCarView } from '../../character/carView';
import { DEFAULT_BODY_RADIUS } from '../../character/carPose';
import type { FrameState } from '../../character/frame';
import { SCENARIO_NAMES, SIM_DT, type ScenarioName, SyntheticSim } from '../../character/synthetic';
import type { CharacterView } from '../../contracts/systems';
import type { HeroPoints } from '../../fx/points';
import { createEffectsView, type FxView } from '../../fx/view';
import { newRayHit } from '../../contracts/world';

/** What playback drives: the biped (`HeroView`) or the car (`CarView`). */
export type PlaybackView = CharacterView & HeroPoints & { readonly frame: FrameState };

export interface PlaybackOptions {
  scenario: ScenarioName;
  /** Force the flow level (effects: the trail shows from level 2). */
  flowLevel?: 0 | 1 | 2 | 3;
  /** Called once per frame after the views update (for extra effect triggers). */
  onFrame?: (fx: FxView | null, hero: PlaybackView, dt: number) => void;
  /** The car instead of the biped. */
  car?: boolean;
  /** A line under the state readout (the car's driving state, say). */
  hud?: (view: PlaybackView) => string;
}

export default function character(ctx: SandboxContext): void {
  const p = ctx.params;
  const scenarioName = (SCENARIO_NAMES as readonly string[]).includes(p.get('state') ?? '') ? (p.get('state') as ScenarioName) : 'tour';
  const flow = p.get('flow');
  playback(ctx, { scenario: scenarioName, flowLevel: flow !== null ? (Math.min(3, Math.max(0, Number(flow))) as 0 | 1 | 2 | 3) : undefined });
}

/** Play a synthetic scenario on the stand-in city with the hero and effects (shared with `?scene=fx`). */
export function playback(ctx: SandboxContext, o: PlaybackOptions): void {
  const world = buildPlaceholderWorld(1);
  ctx.scene.add(world.group);
  const lights = new StandInLights();
  ctx.scene.add(lights.group);
  // Light the avenue from the side so faces and fronts both read.
  lights.setSun(new THREE.Vector3(0.35, 0.55, -0.75));

  const p = ctx.params;
  const scenarioName = o.scenario;
  const camMode = p.get('cam') ?? 'side';
  const camDist = Number(p.get('dist') ?? (camMode === 'chase' ? 6.5 : 4.5));
  const turntable = p.get('turntable') === '1';
  const withFx = p.get('fx') !== '0';
  ctx.camera.fov = Number(p.get('fov') ?? 55);
  ctx.camera.near = 0.05;
  ctx.camera.updateProjectionMatrix();

  const make = (): PlaybackView => (o.car ? createCarView() : createCharacterView());
  let hero: PlaybackView = make();
  ctx.scene.add(hero.root);
  if (p.get('night') === '1') hero.setNightGlow?.(1);
  let fx: FxView | null = null;
  if (withFx) {
    fx = createEffectsView({ hero });
    ctx.scene.add(fx.root);
    fx.applySettings({ ...DEFAULT_SETTINGS, reduceMotion: p.get('reduceMotion') === '1' });
  }

  // The car's wall-run keeps the collision sphere against the wall, as the real simulation does.
  const simOptions = { flowLevel: o.flowLevel, wallDistance: o.car ? DEFAULT_BODY_RADIUS : undefined };
  let sim = new SyntheticSim(world.query, scenarioName, simOptions);
  const prev = newPlayerSnapshot();
  const next = newPlayerSnapshot();
  let acc = 0;
  let simTime = 0;
  const perf: number[] = [];

  const reset = () => {
    sim = new SyntheticSim(world.query, scenarioName, simOptions);
    copyPlayerSnapshot(sim.snapshot, prev);
    copyPlayerSnapshot(sim.snapshot, next);
    acc = 0;
    simTime = 0;
    hero.root.removeFromParent();
    hero.dispose();
    hero = make();
    ctx.scene.add(hero.root);
    if (p.get('night') === '1') hero.setNightGlow?.(1);
    if (fx) {
      fx.root.removeFromParent();
      fx.dispose();
      fx = createEffectsView({ hero });
      ctx.scene.add(fx.root);
      fx.applySettings({ ...DEFAULT_SETTINGS, reduceMotion: p.get('reduceMotion') === '1' });
    }
    camInit = false;
  };
  copyPlayerSnapshot(sim.snapshot, prev);
  copyPlayerSnapshot(sim.snapshot, next);

  // Follow camera.
  const camPos = new THREE.Vector3();
  const camFwd = new THREE.Vector3(1, 0, 0);
  const look = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const up = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const rayHit = newRayHit();
  let camInit = false;
  let orbit = Number(p.get('angle') ?? 0) * (Math.PI / 180);

  const advance = (dt: number) => {
    acc += dt;
    while (acc >= SIM_DT) {
      copyPlayerSnapshot(next, prev);
      sim.step();
      copyPlayerSnapshot(sim.snapshot, next);
      for (const e of sim.events) {
        hero.onEvent(e);
        fx?.onEvent(e);
      }
      acc -= SIM_DT;
    }
    simTime += dt;
    const t0 = performance.now();
    hero.update(prev, next, acc / SIM_DT, dt);
    const t1 = performance.now();
    // The camera follows the posed hero; the effects then see this frame's camera.
    placeCamera(dt);
    const t2 = performance.now();
    fx?.update(prev, next, acc / SIM_DT, dt, ctx.camera);
    perf.push(t1 - t0 + (performance.now() - t2));
    if (perf.length > 600) perf.shift();
    o.onFrame?.(fx, hero, dt);
  };

  const placeCamera = (dt: number) => {
    const f = hero.frame;
    up.copy(f.up);
    // A smoothed travel direction, so the camera does not swing with every wobble.
    tmp.copy(f.forward);
    if (!camInit) camFwd.copy(tmp);
    else camFwd.lerp(tmp, Math.min(1, dt * 2.5));
    camFwd.addScaledVector(up, -camFwd.dot(up)).normalize();
    const left = tmp.crossVectors(up, camFwd).normalize();
    // Look at the body's middle.
    hero.bodyPoint(look);
    if (turntable) orbit += dt * 0.7;
    switch (camMode) {
      case 'front':
        camPos.copy(look).addScaledVector(camFwd, camDist).addScaledVector(up, 0.4).addScaledVector(left, 0.6);
        break;
      case 'back':
        camPos.copy(look).addScaledVector(camFwd, -camDist).addScaledVector(up, 0.6).addScaledVector(left, 0.5);
        break;
      case 'chase':
        camPos.copy(look).addScaledVector(camFwd, -camDist).addScaledVector(up, 2.0);
        look.addScaledVector(camFwd, 3);
        break;
      case 'top':
        camPos.copy(look).addScaledVector(up, camDist).addScaledVector(camFwd, -0.5);
        break;
      case 'orbit':
        camPos.copy(look).addScaledVector(camFwd, Math.cos(orbit) * camDist).addScaledVector(left, Math.sin(orbit) * camDist).addScaledVector(up, 1.0);
        break;
      case 'targets': {
        // Behind the hero, framing both anchor markers.
        const tl = f.targetLeft;
        const tr = f.targetRight;
        tmp.copy(look).addScaledVector(camFwd, 10).addScaledVector(up, 8);
        if (tl.valid && tr.valid) tmp.addVectors(tl.point, tr.point).multiplyScalar(0.5);
        else if (tl.valid || tr.valid) tmp.copy(tl.valid ? tl.point : tr.point);
        const toT = tmp.sub(look);
        toT.addScaledVector(up, -toT.dot(up)).normalize();
        camPos.copy(look).addScaledVector(toT, -camDist).addScaledVector(up, 1.0);
        look.addScaledVector(toT, 8).addScaledVector(up, 8);
        break;
      }
      case 'up': // behind the hero, looking up and ahead where the anchors are
        camPos.copy(look).addScaledVector(camFwd, -camDist).addScaledVector(up, 0.8);
        look.addScaledVector(camFwd, 6).addScaledVector(up, 7);
        break;
      case 'wall': // for wall-runs: out from the wall and a little behind
        camPos.copy(look).addScaledVector(f.normal, camDist).addScaledVector(camFwd, -0.45 * camDist).addScaledVector(up, 0.25 * camDist);
        break;
      default: // side: on the hero's left, looking across the line of travel
        camPos
          .copy(look)
          .addScaledVector(left, Math.cos(orbit) * camDist)
          .addScaledVector(camFwd, Math.sin(orbit) * camDist)
          .addScaledVector(up, 0.35);
    }
    // Never inside a building: pull in to just short of the first wall between hero and camera.
    rayDir.subVectors(camPos, look);
    const want = rayDir.length();
    if (want > 1e-3) {
      rayDir.divideScalar(want);
      if (world.query.raycast(look, rayDir, want, rayHit) && rayHit.surface !== 'ground') {
        camPos.copy(look).addScaledVector(rayDir, Math.max(0.6, rayHit.distance - 0.3));
      }
    }
    camInit = true;
    ctx.camera.up.copy(up);
    ctx.camera.position.copy(camPos);
    ctx.camera.lookAt(look);
  };

  // HUD readout.
  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;left:8px;top:6px;font:12px/1.3 ui-monospace,monospace;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none;white-space:pre';
  if (p.get('hud') !== '0') document.body.appendChild(hud);
  const writeHud = () => {
    const f = hero.frame;
    let detail = o.hud?.(hero) ?? '';
    if (hero instanceof HeroView) {
      detail = Object.entries(hero.solver.weights)
        .filter(([, v]) => v > 0.02)
        .map(([k, v]) => `${k} ${v.toFixed(2)}`)
        .join('  ');
      detail += `  ${hero.solver.currentMove}`;
    }
    hud.textContent = `${scenarioName}  t=${simTime.toFixed(2)}  ${f.mode} (${sim.stepName})  ${f.speed.toFixed(1)} m/s  θ=${((f.swingAngle * 180) / Math.PI).toFixed(0)}°  flow ${f.flowLevel}\n${detail}`;
  };

  const seek = (t: number) => {
    reset();
    const dt = 1 / 60;
    while (simTime + 1e-9 < t) advance(dt);
    writeHud();
  };

  ctx.onFrame((dt) => {
    advance(dt);
    writeHud();
  });

  ctx.hook('seek', (t: number) => seek(t));
  ctx.hook('state', () => ({
    t: simTime,
    mode: hero.frame.mode,
    step: sim.stepName,
    speed: hero.frame.speed,
    drift: hero.frame.drift,
    driftLevel: hero.frame.driftLevel,
    boost: hero.frame.boost,
    ...(hero instanceof HeroView ? { weights: { ...hero.solver.weights }, move: hero.solver.currentMove } : {}),
  }));
  ctx.hook('perf', () => {
    const a = [...perf].sort((x, y) => x - y);
    const at = (q: number) => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
    return { frames: a.length, mean: a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), p50: at(0.5), p95: at(0.95), max: a[a.length - 1] ?? 0 };
  });
  ctx.hook('drawCalls', () => {
    // Render once with only the hero and effects visible.
    world.group.visible = false;
    ctx.renderer.info.autoReset = false;
    ctx.renderer.info.reset();
    ctx.renderer.render(ctx.scene, ctx.camera);
    const calls = ctx.renderer.info.render.calls;
    const triangles = ctx.renderer.info.render.triangles;
    ctx.renderer.info.autoReset = true;
    world.group.visible = true;
    return { calls, triangles };
  });

  const t0 = Number(p.get('t') ?? 0);
  if (t0 > 0) seek(t0);
  else {
    advance(1 / 60);
  }
  if (p.get('pause') === '1') (ctx.hooks.pause as () => void)();
  ctx.ready({ scenario: scenarioName, scenarios: SCENARIO_NAMES.join(',') });
}
