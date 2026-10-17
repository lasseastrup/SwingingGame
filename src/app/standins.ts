/**
 * Stand-ins for the app shell, so its loop, states and harness hooks can be exercised before the
 * workstreams' real systems are plugged in. Each is replaced by an adapter over the real module.
 */
import * as THREE from 'three';
import type { GameEvent, InputFrame, PlayerSnapshot, Settings } from '../contracts/game';
import { DEFAULT_SETTINGS, copyPlayerSnapshot, newPlayerSnapshot } from '../contracts/game';
import { StandInLights } from '../render/litMaterial';
import { GROUND_RADIUS } from '../world/chart';
import { buildPlaceholderWorld } from '../world/placeholder';
import type { CameraPose, HudInfo, Screen, SimRuntime, UiCallbacks, UiRuntime, WorldRuntime } from './runtime';

/** The stand-in planet and box city, drawn in metres with plain lights. */
export function placeholderWorldRuntime(seed = 1): WorldRuntime {
  const world = buildPlaceholderWorld(seed);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fb4e8);
  const lights = new StandInLights();
  scene.add(world.group, lights.group);
  const gameGroup = new THREE.Group();
  scene.add(gameGroup);
  const sun = new THREE.Vector3(0.55, 0.65, 0.5).normalize();

  return {
    query: world.query,
    spawn: world.spawn,
    gameGroup,
    applyCamera(camera, pose, mode) {
      camera.near = mode === 'orbit' ? 5 : 0.1;
      camera.far = mode === 'orbit' ? 20000 : 6000;
      camera.fov = pose.fov;
      camera.up.copy(pose.up);
      camera.position.copy(pose.position);
      camera.lookAt(pose.target);
      camera.updateProjectionMatrix();
    },
    orbitPose(time, out) {
      const a = time * 0.05;
      out.position.set(Math.cos(a) * 3200, 900, -Math.sin(a) * 3200);
      out.target.set(0, 0, 0);
      out.up.set(0, 1, 0);
      out.fov = 40;
      return out;
    },
    update() {},
    render(renderer, camera) {
      renderer.render(scene, camera);
    },
    resize() {},
    daylightAt(p) {
      return THREE.MathUtils.clamp(p.clone().normalize().dot(sun) * 2, -1, 1);
    },
    applySettings() {},
    dispose() {},
  };
}

/** A hero that stands still at the spawn, with a chase camera behind them. */
export function standInSim(): SimRuntime {
  const prev = newPlayerSnapshot();
  const current = newPlayerSnapshot();
  const events: GameEvent[] = [];
  const heading = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3(GROUND_RADIUS, 0, 0);
  return {
    prev,
    current,
    alpha: 0,
    events,
    advance(_input: InputFrame, dt: number) {
      copyPlayerSnapshot(current, prev);
      current.time += dt;
      current.modeTime += dt;
    },
    cameraPose(out: CameraPose) {
      out.position.copy(position).addScaledVector(heading, -8).addScaledVector(up, 3);
      out.target.copy(position).addScaledVector(heading, 20);
      out.up.copy(up);
      out.fov = 62;
      return out;
    },
    reset(p, h) {
      position.copy(p);
      heading.copy(h);
      up.copy(p).normalize();
      const s: PlayerSnapshot = current;
      s.mode = 'running';
      s.position.x = p.x;
      s.position.y = p.y;
      s.position.z = p.z;
      s.up.x = up.x;
      s.up.y = up.y;
      s.up.z = up.z;
      s.heading.x = h.x;
      s.heading.y = h.y;
      s.heading.z = h.z;
      copyPlayerSnapshot(current, prev);
    },
    applySettings() {},
  };
}

/** A bare interface: loader text, a Play button, a pause button and a pause card. */
export function standInUi(root: HTMLElement, cb: UiCallbacks): UiRuntime {
  root.style.cssText = 'position:fixed;inset:0;pointer-events:none;font:600 16px system-ui;color:#fff';
  const panel = (html: string) => {
    const d = document.createElement('div');
    d.style.cssText = 'position:absolute;inset:0;display:none;place-items:center;pointer-events:auto;text-align:center';
    d.innerHTML = html;
    root.appendChild(d);
    return d;
  };
  const button = 'padding:14px 28px;font:700 18px system-ui;border:0;border-radius:14px;background:#ff7a59;color:#fff;margin:6px';
  const loader = panel('<div><div style="letter-spacing:.1em">POCKET SWING</div><div data-label style="opacity:.7;margin-top:8px"></div></div>');
  const menu = panel(`<div><div style="font-size:40px;letter-spacing:.08em;text-shadow:0 2px 12px #0008">POCKET SWING</div><button data-ui data-play style="${button}">Play</button></div>`);
  const pause = panel(`<div style="background:#0008;padding:24px;border-radius:18px"><button data-ui data-resume style="${button}">Resume</button><button data-ui data-quit style="${button}">Quit</button></div>`);
  const hud = document.createElement('button');
  hud.dataset.ui = '';
  hud.textContent = 'II';
  hud.style.cssText = `position:absolute;left:max(12px,env(safe-area-inset-left));top:12px;display:none;pointer-events:auto;${button};padding:8px 14px`;
  root.appendChild(hud);

  menu.querySelector('[data-play]')!.addEventListener('click', () => cb.onPlay());
  pause.querySelector('[data-resume]')!.addEventListener('click', () => cb.onResume());
  pause.querySelector('[data-quit]')!.addEventListener('click', () => cb.onQuit());
  hud.addEventListener('click', () => cb.onPause());
  window.addEventListener('pointerdown', () => cb.onFirstGesture(), { once: true });
  const portrait = window.matchMedia('(orientation: portrait)');
  portrait.addEventListener('change', () => cb.onPortrait(portrait.matches));

  const screens: Partial<Record<Screen, HTMLElement>> = { loader, menu, pause };
  const settings: Settings = { ...DEFAULT_SETTINGS };
  return {
    show(screen) {
      for (const [k, el] of Object.entries(screens)) el!.style.display = k === screen ? 'grid' : 'none';
      hud.style.display = screen === 'hud' ? 'block' : 'none';
    },
    loader(fraction, label) {
      loader.querySelector('[data-label]')!.textContent = `${label} ${Math.round(fraction * 100)}%`;
    },
    hudUpdate(_s: PlayerSnapshot, _info: HudInfo) {},
    onEvent() {},
    isUiTarget(t) {
      return t instanceof Element && t.closest('[data-ui]') !== null;
    },
    settings,
    dispose() {
      root.innerHTML = '';
    },
  };
}
