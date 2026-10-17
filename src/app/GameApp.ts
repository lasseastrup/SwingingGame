/**
 * The app shell (PLAN M3): one loop, one state machine, and the order every system is driven in.
 *
 *   loading → menu → dive → play ⇄ pause
 *                ↑               │
 *                └──── quit ─────┘
 *
 * Per frame in play: input → simulation (fixed steps) → events to everyone → character and
 * effects posed between the last two steps → camera from the rig → world (LOD, streaming) →
 * audio → HUD → render. Nothing here knows how any system works inside; see `runtime.ts`.
 *
 * The harness drives the game through `window.__sandbox` (the same hooks object the sandbox scenes
 * use, so `node tools/shoot.mjs game` works): it is `ready` once the menu is up.
 */
import * as THREE from 'three';
import type { AudioListenerState, AudioSystem, CharacterView, EffectsView } from '../contracts/systems';
import type { GameEvent, Hand, Settings } from '../contracts/game';
import { InputController } from '../input';
import type { CameraPose, HudInfo, ProgressFn, SimRuntime, UiCallbacks, UiRuntime, WorldRuntime } from './runtime';

export type AppState = 'loading' | 'menu' | 'dive' | 'play' | 'pause';

export interface GameSystems {
  world: WorldRuntime;
  sim: SimRuntime;
  character?: CharacterView;
  effects?: EffectsView;
  audio?: AudioSystem;
}

export interface GameAppOptions {
  /** Builds the interface first (it shows the loader), wired to the app's callbacks. */
  createUi(root: HTMLElement, callbacks: UiCallbacks): UiRuntime;
  /** Builds everything else, reporting progress to the loader. */
  createSystems(renderer: THREE.WebGLRenderer, settings: Settings, progress: ProgressFn): Promise<GameSystems>;
}

const DIVE_SECONDS = 2.6;

export class GameApp {
  state: AppState = 'loading';
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 10000);
  private readonly input: InputController;
  private readonly ui: UiRuntime;
  private systems: GameSystems | null = null;
  private settings: Settings;

  private time = 0;
  private last = performance.now();
  private stateTime = 0;
  private portrait = false;
  private readonly pose: CameraPose = newPose();
  private readonly orbit: CameraPose = newPose();
  private readonly divePose: CameraPose = newPose();
  private readonly listener: AudioListenerState = {
    speed: 0,
    altitude: 0,
    flow: 0,
    flowLevel: 0,
    swinging: false,
    falling: false,
    diving: false,
    wallProximity: 0,
    daylight: 1,
    surroundings: 'street',
  };
  private readonly hudInfo: HudInfo = { mode: 'free' };
  private readonly eventLog: GameEvent[] = [];
  private readonly frameMs: number[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly options: GameAppOptions,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    const uiRoot = document.createElement('div');
    uiRoot.className = 'ui-root';
    container.appendChild(uiRoot);
    this.ui = options.createUi(uiRoot, {
      onPlay: () => this.play(),
      onPause: () => this.pause(),
      onResume: () => this.resume(),
      onQuit: () => this.quit(),
      onRestart: () => this.restart(),
      onSettingsChange: (s) => this.applySettings(s),
      onNewPlanet: () => {
        // A new seed rebuilds the world: handled once world generation is wired (M3).
      },
      onChallenge: () => {
        // Challenges arrive with the game modes (M4).
      },
      onFirstGesture: () => void this.systems?.audio?.unlock(),
      onPortrait: (p) => {
        this.portrait = p;
        if (p && this.state === 'play') this.pause();
      },
    });
    this.settings = this.ui.settings;
    this.input = new InputController(this.renderer.domElement, { ignore: (t) => this.ui.isUiTarget(t) });

    this.installHooks();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (this.state === 'play' || this.state === 'dive') this.pause();
        this.systems?.audio?.suspend();
      } else this.systems?.audio?.resume();
    });
    this.resize();
  }

  async start(): Promise<void> {
    this.ui.show('loader');
    this.renderer.setAnimationLoop(() => this.frame());
    this.systems = await this.options.createSystems(this.renderer, this.settings, (f, label) => this.ui.loader(f, label));
    const { world, sim, character, effects } = this.systems;
    if (character) world.gameGroup.add(character.root);
    if (effects) world.gameGroup.add(effects.root);
    sim.reset(world.spawn.position, world.spawn.heading);
    this.applySettings(this.settings);
    this.resize();
    this.enter('menu');
    this.hooks.ready = true;
    document.body.dataset.ready = 'true';
  }

  // -------------------------------------------------------------------------------------------
  // State changes

  private enter(state: AppState): void {
    this.state = state;
    this.stateTime = 0;
    const audio = this.systems?.audio;
    switch (state) {
      case 'menu':
        this.ui.show('menu');
        audio?.setScene('menu');
        break;
      case 'dive':
        this.ui.show('none');
        audio?.setScene('play');
        this.divePose.position.copy(this.pose.position);
        this.divePose.target.copy(this.pose.target);
        this.divePose.up.copy(this.pose.up);
        this.divePose.fov = this.pose.fov;
        break;
      case 'play':
        this.ui.show('hud');
        audio?.setScene('play');
        break;
      case 'pause':
        this.ui.show('pause');
        audio?.setScene('pause');
        break;
    }
  }

  play(): void {
    if (this.state !== 'menu' || !this.systems) return;
    void this.systems.audio?.unlock();
    this.enter('dive');
  }

  pause(): void {
    if (this.state === 'play' || this.state === 'dive') this.enter('pause');
  }

  resume(): void {
    if (this.state !== 'pause' || this.portrait) return;
    this.input.poll(); // drop presses made while paused
    this.enter('play');
  }

  quit(): void {
    if (!this.systems) return;
    this.systems.sim.reset(this.systems.world.spawn.position, this.systems.world.spawn.heading);
    this.enter('menu');
  }

  restart(): void {
    if (!this.systems) return;
    this.systems.sim.reset(this.systems.world.spawn.position, this.systems.world.spawn.heading);
    this.enter('play');
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    const sys = this.systems;
    if (!sys) return;
    sys.world.applySettings(s);
    sys.sim.applySettings(s);
    sys.effects?.applySettings(s);
    sys.audio?.applySettings(s);
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  private frame(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.stateTime += dt;
    const t0 = performance.now();
    const sys = this.systems;
    if (!sys) return;
    const { world, sim } = sys;

    if (this.state === 'menu' || this.state === 'loading') {
      world.orbitPose(this.time, this.orbit);
      copyPose(this.orbit, this.pose);
      world.applyCamera(this.camera, this.pose, 'orbit');
      this.input.poll(); // presses on the menu backdrop are not moves
    } else if (this.state === 'dive') {
      this.input.poll();
      sim.cameraPose(this.orbit);
      const t = Math.min(1, this.stateTime / DIVE_SECONDS);
      divePose(this.divePose, this.orbit, easeInOut(t), this.pose);
      world.applyCamera(this.camera, this.pose, t < 0.6 ? 'orbit' : 'street');
      if (t >= 1) this.enter('play');
    } else if (this.state === 'play') {
      const input = this.input.poll();
      if (input.pause) this.pause();
      else {
        sim.advance(input, dt);
        this.dispatch(sim.events);
        sim.cameraPose(this.pose);
        world.applyCamera(this.camera, this.pose, 'street');
      }
    } else if (this.state === 'pause') {
      const input = this.input.poll();
      if (input.pause && !this.portrait) this.resume();
    }

    const posing = this.state === 'play' || this.state === 'dive' || this.state === 'pause';
    if (posing) {
      sys.character?.update(sim.prev, sim.current, sim.alpha, this.state === 'pause' ? 0 : dt);
      sys.effects?.update(sim.prev, sim.current, sim.alpha, this.state === 'pause' ? 0 : dt, this.camera);
    }
    world.update(dt, this.pose);
    if (sys.audio) {
      this.updateListener(sim, world);
      sys.audio.update(dt, this.listener);
    }
    if (this.state === 'play') this.ui.hudUpdate(sim.current, this.hudInfo);
    world.render(this.renderer, this.camera, dt);

    this.frameMs.push(performance.now() - t0);
    if (this.frameMs.length > 300) this.frameMs.shift();
  }

  private dispatch(events: readonly GameEvent[]): void {
    const sys = this.systems!;
    for (const e of events) {
      sys.audio?.onEvent(e);
      sys.character?.onEvent(e);
      sys.effects?.onEvent(e);
      this.ui.onEvent(e);
      if (this.eventLog.length < 2000) this.eventLog.push(e);
    }
  }

  private updateListener(sim: SimRuntime, world: WorldRuntime): void {
    const s = sim.current;
    const l = this.listener;
    const r = Math.hypot(s.position.x, s.position.y, s.position.z);
    const down = (s.velocity.x * s.up.x + s.velocity.y * s.up.y + s.velocity.z * s.up.z) < -8;
    l.speed = s.speed;
    l.altitude = r - world.query.groundAt(s.position, groundScratch).radius;
    l.flow = s.flow;
    l.flowLevel = s.flowLevel;
    l.swinging = s.mode === 'swinging' || s.mode === 'slingshot';
    l.diving = s.mode === 'diving';
    l.falling = (s.mode === 'airborne' || s.mode === 'diving') && down;
    l.daylight = world.daylightAt(scratchV.set(s.position.x, s.position.y, s.position.z));
  }

  private resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const pr = this.renderer.getPixelRatio();
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.systems?.world.resize(w, h, pr);
  }

  // -------------------------------------------------------------------------------------------
  // Harness hooks

  private readonly hooks: { ready: boolean; scene: string; info: Record<string, unknown>; [k: string]: unknown } = {
    ready: false,
    scene: 'game',
    info: {},
  };

  private installHooks(): void {
    const h = this.hooks;
    window.__sandbox = h;
    h.state = () => this.state;
    h.play = () => this.play();
    h.pause = () => this.pause();
    h.resume = () => this.resume();
    h.quit = () => this.quit();
    h.press = (hand: Hand) => this.input.press(hand);
    h.release = (hand: Hand) => this.input.release(hand);
    h.snapshot = () => (this.systems ? structuredClone(this.systems.sim.current) : null);
    h.events = () => this.eventLog.splice(0).map((e) => e.type);
    h.timing = () => {
      const a = [...this.frameMs].sort((x, y) => x - y);
      const at = (q: number) => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
      return { frames: a.length, mean: a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), p50: at(0.5), p95: at(0.95), max: a[a.length - 1] ?? 0 };
    };
  }
}

const groundScratch = { radius: 0, normal: { x: 0, y: 1, z: 0 }, water: false, surface: 'ground' as const };
const scratchV = new THREE.Vector3();

function newPose(): CameraPose {
  return { position: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: 60 };
}

function copyPose(a: CameraPose, b: CameraPose): void {
  b.position.copy(a.position);
  b.target.copy(a.target);
  b.up.copy(a.up);
  b.fov = a.fov;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const qa = new THREE.Vector3();
const qb = new THREE.Vector3();

/**
 * The dive from orbit to the hero: the camera's direction from the planet's centre turns along a
 * great circle while its height falls on a log scale, so it never cuts through the planet; the look
 * target slides from wherever the menu looked to the hero.
 */
function divePose(from: CameraPose, to: CameraPose, t: number, out: CameraPose): void {
  const ra = from.position.length();
  const rb = to.position.length();
  qa.copy(from.position).normalize();
  qb.copy(to.position).normalize();
  const angle = Math.acos(THREE.MathUtils.clamp(qa.dot(qb), -1, 1));
  if (angle < 1e-6) out.position.copy(qb);
  else {
    const s = Math.sin(angle);
    out.position.copy(qa).multiplyScalar(Math.sin((1 - t) * angle) / s).addScaledVector(qb, Math.sin(t * angle) / s);
  }
  // Height falls late and fast: most of the turn happens high up, then the camera drops in.
  const h = Math.min(1, t * 1.15) ** 2;
  out.position.multiplyScalar(Math.exp(Math.log(ra) * (1 - h) + Math.log(rb) * h));
  out.target.lerpVectors(from.target, to.target, Math.min(1, t * 1.4));
  out.up.lerpVectors(from.up, to.up, t).normalize();
  out.fov = from.fov + (to.fov - from.fov) * t;
}
