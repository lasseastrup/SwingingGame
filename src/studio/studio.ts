/**
 * The studio: sets of its own, drawn instead of the world, with the same car on them.
 *
 *   studio.enter('advert')        the commercial that opens the game; 'garage' for trying things on
 *   studio.shot('wheel')          a cut; shot('wide', 0.9) moves there
 *   studio.cue('sweep')           something happens
 *   studio.set('shiftX', 0.4, 1)  a dial, turned over so many seconds: `shiftX` and `shiftY` move the
 *                                 car aside in the picture, for what is laid over the rest of it
 *   studio.leave()                the car goes home
 *   studio.warm(renderer, set)    makes a set ready in the background, a few milliseconds a frame
 *   await studio.precompile(renderer, [set])   the same as fast as it goes
 *
 * While `active`, the app does this instead of posing the car and drawing the world:
 *
 *   hero.act(acting)              the story's directions, as in the city (the garage directs itself)
 *   studio.update(dt)             moves the set, the camera and the car
 *   studio.render(renderer)       draws them to the canvas
 *
 * `enter` borrows the car: its root moves into the studio's scene, its meshes take the studio's
 * material (the same surface under other lights: surface.ts), and it stands on a snapshot of the
 * studio's own. `leave` puts all of it back; the car's springs start afresh by themselves, since to
 * them it is a teleport.
 */
import * as THREE from 'three';
import type { CarView } from '../character/carView';
import { newHeroActing } from '../character/acting';
import { type Slices, atOnce } from '../character/clay';
import { CAR } from '../character/carModel';
import { type PlayerSnapshot, copyPlayerSnapshot, newPlayerSnapshot } from '../contracts/game';
import type { FaceMood, HeroActing, HeroGesture } from '../contracts/story';
import { HeroUniforms } from '../character/hero/shader';
import { closeupSlices, dressGloves, dressPaint } from '../character/hero/wardrobe';
import { Breath, compileInto, drawnOnce, programsOf, type Job } from '../render/programs';
import { AdvertSet } from './advert';
import { Floor } from './floor';
import { GarageSet } from './garage';
import { LAMPS, StudioLight } from './light';
import { Picture } from './picture';
import type { Backlot, StageSet, Stance } from './set';
import { CameraRig, Dial } from './shots';
import { studioMaterials } from './surface';

export type SetName = 'advert' | 'garage';

export interface StudioOptions {
  /** The most pixels a frame is drawn with (default 2.3 million: a phone's screen at twice its points). */
  maxPixels?: number;
  /** Multisamples (default 4). */
  samples?: number;
  /** The floor's reflection, against the picture's size (default 0.5; 0: softboxes only). */
  mirror?: number;
}

export class Studio implements Backlot {
  /** The set on stage, or null while the world is. */
  current: SetName | null = null;
  readonly light = new StudioLight();
  readonly world = new THREE.Scene();
  readonly platform = new THREE.Group();
  readonly floor: Floor;
  readonly picture: Picture;
  readonly camera: CameraRig;
  readonly dim = new Float32Array(LAMPS).fill(1);
  room = 1;
  readonly stance: Stance = { at: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0, throttle: 0, steer: 0, air: 0, fall: 0 };
  readonly material: THREE.Material[];
  readonly acting: HeroActing = newHeroActing();
  time = 0;
  /** Called when something on a set makes a noise: `thud`, `lights`, `ropes`, `chain`; how hard, 0 … 1. */
  onNoise: ((what: string, hard: number) => void) | null = null;
  private readonly heroMaterial: THREE.Material[];
  private readonly heroOnSet = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly dials = new Map<string, Dial>();
  private readonly sets: Partial<Record<SetName, StageSet>> = {};
  /** What is being made ahead of time (`warm`); then its programs are with the driver, and then it is ready. */
  private readonly making = new Map<SetName, Slices<StageSet>>();
  private readonly compiling = new Map<SetName, Promise<void>>();
  private readonly ready = new Set<SetName>();
  private stage: StageSet | null = null;
  private readonly prev: PlayerSnapshot = newPlayerSnapshot();
  private readonly next: PlayerSnapshot = newPlayerSnapshot();
  private home: THREE.Object3D | null = null;
  private readonly homeMatrix = new THREE.Matrix4();
  private gestureLeft = 0;
  private moodLeft = 0;
  private clock = 0;
  private upscale = 1;
  private readonly maxPixels: number;
  private readonly mirror: number;

  constructor(renderer: THREE.WebGLRenderer, readonly hero: CarView, options: StudioOptions = {}) {
    this.maxPixels = options.maxPixels ?? 2.3e6;
    this.mirror = options.mirror ?? 0.5;
    this.floor = new Floor(this.light);
    this.picture = new Picture(renderer, this.light, options.samples ?? 4);
    this.camera = new CameraRig(this.picture.now);
    this.heroMaterial = studioMaterials(hero.uniforms, this.light, this.heroOnSet, 'studio-hero');
    // What the set is painted with: its own copy of the car's paint box.
    const props = new HeroUniforms();
    dressPaint(props, 'classic');
    dressGloves(props, 'white');
    this.setUniforms = props;
    this.material = studioMaterials(props, this.light, { value: new THREE.Vector4(1, 0, 0, 0) }, 'studio-set');
    this.world.name = 'studio';
    this.world.background = null;
    this.platform.add(this.floor.mesh);
    this.world.add(this.platform);
    const size = renderer.getSize(new THREE.Vector2());
    this.resize(size.x, size.y, renderer.getPixelRatio());
  }

  /** What paints the set's own trim, glass and gloves. */
  readonly setUniforms: HeroUniforms;

  get active(): boolean {
    return this.current !== null;
  }

  // --- StudioSet (story/host.ts) ------------------------------------------------------------------

  /** (Before `warm` calls it ready this is a wait: for what is still to be made, and for the graphics driver.) */
  enter(set: SetName): void {
    if (this.current === set) return;
    if (this.current) this.leave();
    this.current = set;
    this.time = 0;
    this.gestureLeft = this.moodLeft = 0;
    Object.assign(this.acting, newHeroActing());
    this.dials.clear();
    this.dim.fill(1);
    this.room = 1;
    Object.assign(this.stance, { yaw: 0, speed: 0, throttle: 0, steer: 0, air: 0, fall: 0 });
    Object.assign(this.stance.at, { x: 0, y: 0, z: 0 });
    this.platform.position.set(0, 0, 0);
    this.platform.quaternion.identity();
    const stage = (this.stage = this.finished(set));
    this.platform.add(stage.root);
    this.borrow();
    stage.enter();
    this.shot(Object.keys(stage.shots)[0]);
  }

  leave(): void {
    if (!this.current) return;
    this.stage?.leave();
    this.stage?.root.removeFromParent();
    this.stage = null;
    this.current = null;
    this.giveBack();
  }

  /** To one of the set's framings: at once, or over `seconds`. */
  shot(name: string, seconds = 0): void {
    const shot = this.stage?.shots[name];
    if (!this.stage || !shot) {
      console.warn(`studio: no shot called ${name}`);
      return;
    }
    this.camera.go(shot, seconds, this.stage.exposure);
    this.stage.onShot?.(name, seconds);
  }

  set(param: string, value: number, seconds = 0): void {
    this.dial(param).set(value, seconds);
  }

  cue(name: string): void {
    this.stage?.cue(name);
  }

  // --- For the app --------------------------------------------------------------------------------

  /** @param pixelRatio the screen's; the studio draws with fewer pixels where that would be too many. */
  resize(width: number, height: number, pixelRatio: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const ratio = Math.min(pixelRatio, Math.sqrt(this.maxPixels / (w * h)));
    this.upscale = pixelRatio / ratio;
    const pw = Math.max(1, Math.round(w * ratio));
    const ph = Math.max(1, Math.round(h * ratio));
    this.picture.resize(pw, ph);
    this.floor.resize(pw, ph, this.mirror > 0 ? this.mirror : 0.05);
    this.camera.aspect = w / h;
  }

  update(dt: number): void {
    const { stage, hero } = this;
    if (!stage) return;
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.time += dt;
    this.clock += dt;
    for (const d of this.dials.values()) d.step(dt);
    this.camera.shift.set(this.dial('shiftX').value, this.dial('shiftY').value);
    this.stance.steer = this.camera.steer;
    stage.update(dt);
    if (stage.directs) this.direct(dt);
    this.stand(dt);
    this.platform.updateMatrixWorld(true);
    hero.update(this.prev, this.next, 1, dt);
    hero.chassis.updateWorldMatrix(true, false);
    this.light.uCarInverse.value.copy(hero.chassis.matrixWorld).invert();
    this.light.uSetTime.value = this.clock % 3600;
    this.headlights();
    this.camera.update(dt);
    this.camera.light.write(this.light, this.dim, this.room);
  }

  /** The set, to the canvas (or to a target of somebody's own). */
  render(renderer: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null = null): void {
    if (!this.stage) return;
    const auto = renderer.autoClear;
    const alpha = renderer.getClearAlpha();
    const color = renderer.getClearColor(before);
    renderer.setClearColor(0x000000, 1);
    renderer.autoClear = false;
    const camera = this.camera.camera;
    this.floor.reflect(renderer, this.world, camera, this.mirror > 0 && this.floor.mesh.visible);
    this.picture.render(renderer, this.world, camera, this.clock, this.upscale, to);
    renderer.autoClear = auto;
    renderer.setClearColor(color, alpha);
  }

  /**
   * Make a set ready while something else is on the screen: call it once a frame with the milliseconds
   * there are to spare, until it says there is nothing left to do. Entering the set is then a cut. (Without
   * it the first time is a wait of a second or two: the car's closeup meshes, the set and its programs;
   * and on a machine that is slow over the programs, of much more.)
   */
  warm(renderer: THREE.WebGLRenderer, set: SetName = 'garage', ms = 4): boolean {
    if (this.ready.has(set)) return true;
    if (this.current || this.compiling.has(set)) return false;
    let work = this.making.get(set);
    if (!work) this.making.set(set, (work = this.make(set)));
    const until = performance.now() + ms;
    do {
      if (!work.next().done) continue;
      this.making.delete(set);
      void this.compile(renderer, set);
      break;
    } while (performance.now() < until);
    return false;
  }

  /**
   * The same as fast as it goes, for a moment when nobody is looking (a loading screen): resolves when they
   * can be entered without a wait.
   */
  async precompile(renderer: THREE.WebGLRenderer, sets: readonly SetName[] = ['advert'], progress?: (done: number) => void): Promise<void> {
    for (const [i, set] of sets.entries()) {
      const work = this.making.get(set) ?? this.make(set);
      this.making.set(set, work);
      const breath = new Breath();
      while (!work.next().done) await breath.take();
      this.making.delete(set);
      await this.compile(renderer, set, (done) => progress?.((i + done) / sets.length));
    }
  }

  /** The graphics card is gone (DESIGN §15.8): the sets still stand, but what they are drawn with has to be made again. */
  onContextLost(): void {
    // (Whatever is under way sees to that by itself.)
    for (const set of this.ready) this.compiling.delete(set);
    this.ready.clear();
  }

  /**
   * The car as the city draws it, for whoever compiles the city's programs while the car is in here (and in nobody
   * else's scene, nor in its everyday paint): stand-ins for all that it is made of, which nobody ever draws. null
   * when it is at home.
   */
  double(): THREE.Object3D | null {
    if (!this.current) return null;
    const { root, meshes, material } = this.hero;
    const painted = new Set<THREE.Object3D>(Object.values(meshes));
    const double = new THREE.Group();
    root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const twin = (o as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>).clone(false);
      if (painted.has(o)) twin.material = material;
      double.add(twin);
    });
    return double;
  }

  dispose(): void {
    this.leave();
    for (const s of Object.values(this.sets)) s.dispose();
    this.floor.dispose();
    this.picture.dispose();
    for (const m of [...this.heroMaterial, ...this.material]) m.dispose();
  }

  // --- For the sets -------------------------------------------------------------------------------

  dial(name: string, value = 0): Dial {
    let d = this.dials.get(name);
    if (!d) {
      d = new Dial(value);
      this.dials.set(name, d);
    }
    return d;
  }

  get onSet(): THREE.Vector4 {
    return this.heroOnSet.value;
  }

  get directed(): Readonly<HeroActing> | null {
    return this.stage?.directs ? this.acting : this.hero.acting;
  }

  noise(what: string, hard: number): void {
    this.onNoise?.(what, hard);
  }

  act(gesture: HeroGesture | null, seconds: number, mood?: FaceMood, moodSeconds = seconds): void {
    const a = this.acting;
    a.gesture = gesture;
    a.gestureTime = 0;
    a.gestureLength = seconds;
    this.gestureLeft = seconds;
    if (mood) {
      a.mood = mood;
      this.moodLeft = moodSeconds;
    }
  }

  // -------------------------------------------------------------------------------------------------

  /** A set, and the car's closeup meshes that go with it, in slices. */
  private *make(name: SetName): Slices<StageSet> {
    yield* closeupSlices(this.hero.loadout);
    return (this.sets[name] ??= yield* name === 'advert' ? AdvertSet.built(this) : GarageSet.built(this));
  }

  /** The set, with whatever is left to be done about it done now. */
  private finished(name: SetName): StageSet {
    const rest = this.making.get(name);
    this.making.delete(name);
    return (rest && atOnce(rest)) || (this.sets[name] ??= atOnce(this.make(name)));
  }

  /** The programs a set is drawn with; the car needs none that the set does not (it is of the same stuff), and may be anywhere. */
  private compile(renderer: THREE.WebGLRenderer, name: SetName, progress?: (done: number) => void): Promise<void> {
    let done = this.compiling.get(name);
    if (done) return done;
    const stage = this.sets[name]!;
    const jobs: Job[] = drawnOnce(this.floor.mesh, stage.root, ...stage.also).map((o) => () => compileInto(renderer, this.picture.scene, o, this.camera.camera, this.world));
    jobs.push(...this.picture.jobs(renderer));
    const line = programsOf(renderer);
    const all = async () => {
      // (If the graphics card goes away over it, from the start, once there is one.)
      do await line.there();
      while (!(await line.run(jobs, { progress })));
    };
    done = all()
      .catch((err: unknown) => console.warn('studio: not compiled ahead', err))
      .then(() => void this.ready.add(name));
    this.compiling.set(name, done);
    return done;
  }

  /** The garage tells the car what to do itself. */
  private direct(dt: number): void {
    const a = this.acting;
    if (a.gesture) {
      a.gestureTime += dt;
      this.gestureLeft -= dt;
      if (this.gestureLeft <= 0) a.gesture = null;
    }
    if (a.mood !== 'neutral') {
      this.moodLeft -= dt;
      if (this.moodLeft <= 0) a.mood = 'neutral';
    }
    this.hero.act(a);
  }

  /** What the car's own lamps throw on the set. */
  private headlights(): void {
    const { hero, light } = this;
    const glow = hero.uniforms.uEyeArt.value.z;
    light.uHeadLight.value.setRGB(1, 0.86, 0.62).multiplyScalar(2.6 * glow);
    if (!(glow > 0)) return;
    const body = headM.multiplyMatrices(hero.chassis.matrixWorld, hero.pose.bodyLocal);
    for (let k = 0; k < 2; k++) light.uHeadAt.value[k].set(k === 0 ? CAR.eye.x : -CAR.eye.x, CAR.eye.y, CAR.eye.z + 0.05).applyMatrix4(body);
    light.uHeadDir.value.set(0, -0.1, 1).transformDirection(body);
  }

  private borrow(): void {
    const { hero } = this;
    this.home = hero.root.parent;
    hero.root.updateMatrix();
    this.homeMatrix.copy(hero.root.matrix);
    hero.root.position.set(0, 0, 0);
    hero.root.quaternion.identity();
    hero.root.scale.set(1, 1, 1);
    this.platform.add(hero.root);
    for (const m of Object.values(hero.meshes)) m.material = this.heroMaterial;
    hero.closeup(true);
    this.stand(0);
    copyPlayerSnapshot(this.next, this.prev);
    hero.onEvent({ type: 'respawned' } as Parameters<CarView['onEvent']>[0]);
  }

  private giveBack(): void {
    const { hero } = this;
    for (const m of Object.values(hero.meshes)) m.material = hero.material;
    hero.closeup(false);
    this.homeMatrix.decompose(hero.root.position, hero.root.quaternion, hero.root.scale);
    if (this.home) this.home.add(hero.root);
    else hero.root.removeFromParent();
    this.home = null;
    hero.face.asleep = 0;
    hero.face.beams = 0;
    hero.onEvent({ type: 'respawned' } as Parameters<CarView['onEvent']>[0]);
  }

  /** The simulation the car thinks it is in. */
  private stand(dt: number): void {
    const s = this.next;
    const { at, yaw, speed, throttle, steer, air, fall } = this.stance;
    copyPlayerSnapshot(s, this.prev);
    s.time += dt;
    s.modeTime += dt;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    s.supported = air <= 0;
    const mode = air > 0 ? 'airborne' : 'running';
    if (s.mode !== mode) s.modeTime = 0;
    s.mode = mode;
    s.position.x = at.x;
    s.position.y = at.y + air + this.hero.standHeight;
    s.position.z = at.z;
    s.velocity.x = sin * speed;
    s.velocity.y = -fall;
    s.velocity.z = cos * speed;
    s.up.x = s.up.z = 0;
    s.up.y = 1;
    s.contactNormal.x = s.contactNormal.z = 0;
    s.contactNormal.y = air > 0 ? 0 : 1;
    s.heading.x = sin;
    s.heading.y = 0;
    s.heading.z = cos;
    s.speed = Math.hypot(speed, fall);
    s.throttle = throttle;
    s.steer = steer;
    s.altitude = air;
  }
}

const before = new THREE.Color();
const headM = new THREE.Matrix4();

/** The studio, with this car on call. `renderer` is only asked what it can do and how big it is. */
export function createStudio(renderer: THREE.WebGLRenderer, hero: CarView, options?: StudioOptions): Studio {
  return new Studio(renderer, hero, options);
}
