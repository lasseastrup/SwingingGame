/**
 * The shared frame every sandbox scene runs in (PLAN §3): a renderer, a scene and camera, a frame
 * loop, an inspection camera, CPU timing, and the `window.__sandbox` hooks the browser harness
 * (`tools/shoot.mjs`) drives.
 *
 * A scene is a module in `src/sandbox/scenes/` whose default export receives a SandboxContext,
 * builds whatever it shows, registers hooks, and calls `ctx.ready()` when it is ready to be
 * screenshotted. Open it with `?scene=<file name>`.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CITY_CENTRE, CITY_SOUTH } from '../world/chart';

/**
 * A camera position `distance` metres from the planet's centre that looks down on the city from a
 * little south of overhead, so the planet's limb shows (for scenes' orbit views; look at the origin).
 */
export function orbitEye(distance: number): [number, number, number] {
  const tilt = (25 * Math.PI) / 180;
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return [
    (CITY_CENTRE.x * c + CITY_SOUTH.x * s) * distance,
    (CITY_CENTRE.y * c + CITY_SOUTH.y * s) * distance,
    (CITY_CENTRE.z * c + CITY_SOUTH.z * s) * distance,
  ];
}

export type FrameCallback = (dt: number, time: number) => void;
export type RenderFunction = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void;

/** What `window.__sandbox` holds. */
export interface SandboxHooks {
  ready: boolean;
  scene: string;
  info: Record<string, unknown>;
  [hook: string]: unknown;
}

declare global {
  interface Window {
    __sandbox?: SandboxHooks;
  }
}

export class SandboxContext {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly params: URLSearchParams;
  readonly hooks: SandboxHooks;
  /** Set by `inspect()`: drag to orbit, pinch or scroll to zoom. */
  controls: OrbitControls | null = null;

  private readonly callbacks: FrameCallback[] = [];
  private renderFn: RenderFunction = (r, s, c) => r.render(s, c);
  private paused = false;
  private time = 0;
  private last = performance.now();
  private readonly frameMs: number[] = [];

  constructor(
    readonly container: HTMLElement,
    readonly name: string,
  ) {
    this.params = new URLSearchParams(location.search);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.1, 6000);
    this.scene.background = new THREE.Color(0x8fb4e8);

    this.hooks = { ready: false, scene: name, info: {} };
    window.__sandbox = this.hooks;
    this.hook('camera', (position: number[], target: number[], up?: number[]) => this.lookAt(position, target, up));
    this.hook('pause', () => void (this.paused = true));
    this.hook('resume', () => void (this.paused = false));
    this.hook('step', (frames = 1, dt = 1 / 60) => this.step(frames, dt));
    this.hook('timing', () => this.timing());

    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Called every frame with the frame's duration (s, clamped to 0.1) unless paused. */
  onFrame(cb: FrameCallback): void {
    this.callbacks.push(cb);
  }

  /** Replace the default `renderer.render(scene, camera)`, e.g. with a post-processing chain. */
  setRender(fn: RenderFunction): void {
    this.renderFn = fn;
  }

  /** Expose a function to the harness as `window.__sandbox[name]`. */
  hook(name: string, fn: (...args: never[]) => unknown): void {
    this.hooks[name] = fn;
  }

  /** Mark the scene ready for screenshots, with anything worth reporting. */
  ready(info: Record<string, unknown> = {}): void {
    Object.assign(this.hooks.info, info);
    this.hooks.ready = true;
    document.body.dataset.ready = 'true';
  }

  /** Point the camera; `up` defaults to the camera's current up. Arrays are [x, y, z]. */
  lookAt(position: number[], target: number[], up?: number[]): void {
    if (up) this.camera.up.set(up[0], up[1], up[2]).normalize();
    this.camera.position.set(position[0], position[1], position[2]);
    this.camera.lookAt(target[0], target[1], target[2]);
    if (this.controls) {
      this.controls.target.set(target[0], target[1], target[2]);
      this.controls.update();
    }
  }

  /**
   * Orbit the camera round a target with the given up (on a planet, the local up at the target), for
   * looking at things by hand.
   */
  inspect(target: THREE.Vector3, up: THREE.Vector3, distance = 80): OrbitControls {
    this.controls?.dispose();
    this.camera.up.copy(up).normalize();
    const side = new THREE.Vector3(1, 0, 0);
    if (Math.abs(side.dot(this.camera.up)) > 0.9) side.set(0, 0, 1);
    side.cross(this.camera.up).normalize();
    this.camera.position.copy(target).addScaledVector(this.camera.up, distance * 0.6).addScaledVector(side, distance * 0.8);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(target);
    this.controls.enableDamping = true;
    this.controls.update();
    return this.controls;
  }

  /** Advance `frames` updates of `dt` seconds right now and render once (for repeatable shots). */
  step(frames: number, dt: number): void {
    for (let i = 0; i < frames; i++) this.update(dt);
    this.renderFn(this.renderer, this.scene, this.camera);
  }

  /** CPU time per frame (update + render submission), in ms, over the last 300 frames. */
  timing(): { frames: number; mean: number; p50: number; p95: number; max: number } {
    const a = [...this.frameMs].sort((x, y) => x - y);
    const at = (q: number) => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
    const mean = a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
    return { frames: a.length, mean, p50: at(0.5), p95: at(0.95), max: a[a.length - 1] ?? 0 };
  }

  private frame(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const t0 = performance.now();
    if (!this.paused) this.update(dt);
    this.controls?.update();
    this.renderFn(this.renderer, this.scene, this.camera);
    this.frameMs.push(performance.now() - t0);
    if (this.frameMs.length > 300) this.frameMs.shift();
  }

  private update(dt: number): void {
    this.time += dt;
    for (const cb of this.callbacks) cb(dt, this.time);
  }

  private resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
