/**
 * `CharacterView` (contracts/systems.ts) for CAR WITH ARMS?: the car, its face, arms, wardrobe and
 * whatever it carries, posed every frame from the simulation's snapshots and the story's acting, and
 * the points on it the effects emit from (`HeroPoints`). See index.ts for how the app drives it.
 *
 *   root ─ chassis (the car's frame: on the ground under its middle)
 *            ├ body, wheels, arms and gloves
 *            └ hat, eyewear, load, costume (each there only while worn)
 *
 * Every mesh is skinned to one rig (hero/rig.ts) and drawn with the same materials (hero/shader.ts). Each
 * frame: the actor decides (actor.ts), the pose moves the body on its springs (carPose.ts), the face
 * and the arms follow, and all of it ends as a hundred bone matrices and a few uniforms.
 */
import * as THREE from 'three';
import type { Loadout } from '../contracts/cosmetics';
import { DEFAULT_LOADOUT } from '../contracts/cosmetics';
import type { GameEvent, Hand, PlayerSnapshot } from '../contracts/game';
import type { HeroActing } from '../contracts/story';
import type { CharacterView } from '../contracts/systems';
import type { Vec3 } from '../contracts/world';
import type { HeroPoints } from '../fx/points';
import { planetLighting } from '../render/litMaterial';
import { WIDE_LAYER } from '../vendor/tinyplanet/render/SunShadow';
import { Actor } from './actor';
import { type ArmOptions, CarArms } from './arms';
import { CAR } from './carModel';
import { CarPose, type CarPoseOptions } from './carPose';
import { carriedLike, noLongerLike } from './carried';
import { Dangle } from './dangle';
import { Face } from './face';
import { FrameState, isTeleport } from './frame';
import type { Slices } from './clay';
import { AERIAL } from './hero/body';
import { EYES } from './hero/eyewear';
import { GLOVE_FINISH, handStyle } from './hero/gloves';
import { PART } from './hero/mesh';
import { heroMounts } from './hero/mounts';
import { BONE, CarRig, riggedMesh } from './hero/rig';
import { HeroUniforms, createHeroMaterials } from './hero/shader';
import { bodyGeometry, boxGeometry, closeupSlices, dressGloves, dressPaint, emptyGeometry, eyesGeometry, handsGeometry, hatGeometry, loadGeometry, wheelsGeometry } from './hero/wardrobe';
import { wheelSize } from './hero/wheels';
import { Worn } from './worn';

export interface CarOptions extends CarPoseOptions, ArmOptions {
  /** Seed for blinks and fidgets. */
  seed?: number;
  /** Meshes fine enough for a closeup (the studio). */
  fine?: boolean;
}

/** What a pixel covers on the car (m) when it is time for the fine meshes, and when the everyday ones will do again. */
const CRISP = 0.006;
const BLUNT = 0.0078;
/** How long the camera that the wheels are drawn for keeps its shutter open (s). */
const SHUTTER = 1 / 60;
/** Within this of the car (m) the sharp square of the shadow map holds everything (render/shadows.ts `SHARP`, less what it is pushed ahead). */
const ARMS_LENGTH = 11;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const qa = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3(1, 1, 1);
const s2 = new THREE.Vector3();
const local = new THREE.Matrix4();
const chain = new THREE.Matrix4();
const bufferSize = new THREE.Vector2();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

export class CarView implements CharacterView, HeroPoints {
  readonly root = new THREE.Group();
  readonly chassis = new THREE.Object3D();
  /** The interpolated simulation state of the last update. */
  readonly frame = new FrameState();
  readonly pose: CarPose;
  readonly arms: CarArms;
  readonly actor: Actor;
  readonly face: Face;
  readonly rig = new CarRig();
  readonly uniforms = new HeroUniforms();
  /** One for each part of a geometry (hero/mesh.ts, `PART`). */
  readonly material: THREE.Material[];
  /** Every mesh there will ever be: what is not worn is only not visible. */
  readonly meshes: Record<'body' | 'wheels' | 'hands' | 'hat' | 'eyes' | 'load' | 'box', THREE.SkinnedMesh>;
  /**
   * What throws the shadow of the big three: always the game's own meshes, whatever is drawn. A pixel
   * of a shadow map is a centimetre and more, and the finest clay would go through it twice a frame.
   * On no layer a camera sees; what has `castShadow` is put on the shadow maps' (app/world.ts): these on the
   * sharp square's alone, which is always round the car, until an arm reaches out of it.
   */
  private readonly shades: Record<'body' | 'wheels' | 'hands', THREE.SkinnedMesh>;
  /** Hat, glasses, load and box, on springs of their own. */
  readonly worn: Worn;
  /** What it wears now. */
  readonly loadout: Loadout = { ...DEFAULT_LOADOUT };
  private fine: boolean;
  /** The fine meshes, in play: a lens is near and the machine is no phone. */
  private crisp = false;
  /** Those meshes in the making, for what it wore when they were begun. */
  private making: Slices<void> | null = null;
  /** An arm is longer than the sharp square of the shadow map is sure to hold. */
  private far = false;
  private made = false;
  private turn = 0;
  /** What a pixel covers on it (m), at the least, in the pictures drawn since the last update; and before that. */
  private pixel = Infinity;
  private pixelBefore = Infinity;
  private readonly aerial = new Dangle(4.2, 0.09, 0.011, 0.42);
  private readonly plate = new Dangle(5.5, 0.12, 0.012, 0.3);
  private readonly lastPos = new THREE.Vector3();
  /** The directions it is following (null: none yet). */
  acting: HeroActing | null = null;
  private shownLoad = '';
  private shownCount = 0;
  private dressed = false;
  private first = true;

  constructor(options: CarOptions = {}) {
    this.fine = options.fine === true;
    this.root.name = 'car';
    this.chassis.name = 'car-chassis';
    this.root.add(this.chassis);
    this.pose = new CarPose(options);
    this.arms = new CarArms(this.rig, this.uniforms);
    this.actor = new Actor(options.seed);
    this.face = new Face(this.rig, this.uniforms, options.seed);
    this.worn = new Worn(this.rig);
    this.material = createHeroMaterials(this.uniforms);
    const mesh = (name: string, g: THREE.BufferGeometry): THREE.SkinnedMesh => {
      const o = riggedMesh(name, g, this.material, this.rig);
      this.chassis.add(o);
      return o;
    };
    const wear = this.loadout;
    this.meshes = {
      body: mesh('hero-body', bodyGeometry(this.fine)),
      wheels: mesh('hero-wheels', wheelsGeometry(wear.wheels, this.fine)),
      hands: mesh('hero-hands', handsGeometry(wear.gloves, this.fine)),
      hat: mesh('hero-hat', emptyGeometry()),
      eyes: mesh('hero-eyes', emptyGeometry()),
      load: mesh('hero-load', emptyGeometry()),
      box: mesh('hero-box', emptyGeometry()),
    };
    const { hat, eyes, load, box } = this.meshes;
    hat.visible = eyes.visible = load.visible = box.visible = false;
    for (const o of [hat, eyes, load, box]) o.userData.castShadow = 'sharp';
    const shade = (of: THREE.SkinnedMesh, g: THREE.BufferGeometry): THREE.SkinnedMesh => {
      const o = mesh(`${of.name}-shade`, g);
      // (All that counts is its outline: one material, one draw.)
      o.material = this.material[PART.kit];
      o.layers.disableAll();
      o.userData.castShadow = 'sharp';
      of.castShadow = of.userData.castShadow = false;
      return o;
    };
    this.shades = { body: shade(this.meshes.body, bodyGeometry(false)), wheels: shade(this.meshes.wheels, emptyGeometry()), hands: shade(this.meshes.hands, emptyGeometry()) };
    carriedLike(this);
    // A long arm's ring is thinner than a pixel: the shader has to know how wide one is.
    this.meshes.body.onBeforeRender = (renderer, _scene, camera) => {
      const fov = (camera as THREE.PerspectiveCamera).fov;
      renderer.getDrawingBufferSize(bufferSize);
      if (!(fov > 0)) return;
      const angle = (2 * Math.tan((fov * Math.PI) / 360)) / Math.max(1, bufferSize.y);
      this.uniforms.uPixelAngle.value = angle;
      const at = this.chassis.matrixWorld;
      const metre = Math.hypot(at.elements[0], at.elements[1], at.elements[2]) || 1;
      this.pixel = Math.min(this.pixel, (angle * p.setFromMatrixPosition(at).distanceTo(s2.setFromMatrixPosition(camera.matrixWorld))) / metre);
    };
    this.applyLoadout(DEFAULT_LOADOUT);
    if (options.color !== undefined) {
      const c = new THREE.Color(options.color);
      this.uniforms.uArm.value.set(c.r, c.g, c.b, 0);
    }
  }

  get standHeight(): number {
    return this.pose.standHeight;
  }

  // --- CharacterView -------------------------------------------------------------------------------

  act(acting: HeroActing): void {
    this.acting = acting;
  }

  applyLoadout(l: Loadout): void {
    const now = this.loadout;
    // Something new to wear has a fine mesh of its own to be made: until then all of it is the game's.
    if (l.gloves !== now.gloves || l.wheels !== now.wheels || l.hat !== now.hat || l.eyes !== now.eyes) {
      this.making = null;
      this.made = false;
      if (this.crisp) this.swap(false);
    }
    const u = this.uniforms;
    const all = !this.dressed;
    this.dressed = true;
    if (all || l.paint !== now.paint) dressPaint(u, l.paint);
    if (all || l.gloves !== now.gloves) {
      dressGloves(u, l.gloves);
      this.meshes.hands.geometry = handsGeometry(l.gloves, this.fine);
      const finish = GLOVE_FINISH[l.gloves] ?? GLOVE_FINISH.white;
      this.arms.style = handStyle(l.gloves);
      this.arms.girth = finish.girth ?? 1;
      this.arms.yarn = finish.yarn === true;
      this.actor.puppets = l.gloves === 'socks';
    }
    if (all || l.wheels !== now.wheels) {
      const size = wheelSize(l.wheels);
      this.meshes.wheels.geometry = wheelsGeometry(l.wheels, this.fine);
      this.pose.wheels(size.radius, size.out, size.lift);
    }
    if (all || l.hat !== now.hat) {
      this.meshes.hat.geometry = hatGeometry(l.hat, this.fine);
      this.worn.wearHat(l.hat);
    }
    if (all || l.eyes !== now.eyes) {
      const form = EYES[l.eyes] ?? EYES.standard;
      this.meshes.eyes.geometry = eyesGeometry(l.eyes, this.fine);
      this.meshes.eyes.visible = form.build !== undefined;
      this.worn.eyes = l.eyes;
      this.face.lidBase = form.lid ?? 0;
      this.face.artBase = form.art ?? 0;
      this.face.posh = form.posh ? 1 : 0;
    }
    Object.assign(now, l);
    // (There are no such shadows in the studio, and what is only being tried on there needs none.)
    if (this.fine) return;
    this.shades.wheels.geometry = wheelsGeometry(l.wheels, false);
    this.shades.hands.geometry = handsGeometry(l.gloves, false);
  }

  /**
   * Meshes fine enough for a lens a metre away (the studio), or the game's own again. Built the first
   * time (a tenth of a second on a desk, most of one on a phone) and kept after that.
   */
  closeup(on: boolean): void {
    if (on === this.fine) return;
    this.fine = on;
    this.crisp = false;
    if (on) this.setRain(0);
    this.dressed = false;
    this.shownLoad = '';
    this.meshes.body.geometry = bodyGeometry(on);
    this.applyLoadout({ ...this.loadout });
  }

  /**
   * In play the fine meshes come out by themselves, where a camera is so near that the others would show
   * their corners and the machine has triangles to spare (a cutscene, a photograph, a very large screen).
   * They are made a slice at a time long before that.
   */
  private sharpen(): void {
    if (this.fine) return;
    if (this.pixel < Infinity) {
      this.pixelBefore = this.pixel;
      this.pixel = Infinity;
    }
    const taps = planetLighting()?.uniforms.uShadowTaps?.value;
    const able = typeof taps === 'number' && taps >= 16;
    const near = able && this.pixelBefore < (this.crisp ? BLUNT : CRISP);
    if (able && !this.made && (near || ++this.turn % 3 === 0)) {
      this.making ??= closeupSlices(this.loadout);
      const until = performance.now() + 3;
      do this.made = this.making.next().done === true;
      while (near && !this.made && performance.now() < until);
      if (this.made) this.making = null;
    }
    if ((near && this.made) !== this.crisp) this.swap(!this.crisp);
  }

  private swap(crisp: boolean): void {
    const { meshes, loadout: l } = this;
    this.crisp = crisp;
    meshes.body.geometry = bodyGeometry(crisp);
    meshes.wheels.geometry = wheelsGeometry(l.wheels, crisp);
    meshes.hands.geometry = handsGeometry(l.gloves, crisp);
    meshes.hat.geometry = hatGeometry(l.hat, crisp);
    meshes.eyes.geometry = eyesGeometry(l.eyes, crisp);
  }

  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number): void {
    const f = this.frame.set(prev, next, alpha);
    this.sharpen();
    const snap = this.first || isTeleport(f.position, this.lastPos, f.speed, dt);
    if (snap) {
      this.pose.reset();
      this.arms.reset();
      this.actor.reset();
      this.aerial.reset();
      this.plate.reset();
      this.worn.reset();
    }
    this.first = false;
    this.lastPos.copy(f.position);
    this.weather();
    const { pose, actor } = this;
    if (actor.news) this.palm(actor.news, actor.newsAt);
    actor.update(f, pose, this.acting, dt);
    pose.facing = this.acting?.facing ?? null;
    pose.update(f, actor.wishes, dt);
    this.chassis.position.copy(pose.carPos);
    this.chassis.quaternion.copy(pose.carQ);
    this.bones(dt);
    this.face.update(f, pose, actor.wishes.face, actor.look, actor.hold, snap, dt);
    this.arms.update(f, pose, actor.wishes, this.acting, dt);
    this.reachOut(Math.max(this.arms.length('left'), this.arms.length('right')) > ARMS_LENGTH);
    this.recoil();
    this.wear(dt);
    this.rig.flush();
  }

  /** Whether its shadow goes into the wide square of the shadow map too. */
  private reachOut(far: boolean): void {
    if (far === this.far) return;
    this.far = far;
    for (const o of [this.shades.body, this.shades.hands]) {
      if (far) o.layers.enable(WIDE_LAYER);
      else o.layers.disable(WIDE_LAYER);
    }
  }

  onEvent(e: GameEvent): void {
    if (e.type === 'respawned') {
      this.first = true;
      return;
    }
    this.pose.onEvent(e);
    this.arms.onEvent(e);
    this.actor.onEvent(e);
    switch (e.type) {
      case 'landed':
      case 'stumble':
      case 'trickBail':
        this.face.startle();
        this.plate.kick(3, 1);
        this.aerial.kick(-4, 2);
        this.worn.jolt(-0.8, 0.5, 1.1);
        break;
      case 'highFive':
      case 'slap':
      case 'vehicleHit':
        this.aerial.kick(0, 'hand' in e && e.hand === 'left' ? 3 : -3);
        this.worn.jolt(0.2, 'hand' in e && e.hand === 'left' ? 0.9 : -0.9, 0.5);
        break;
      default:
        break;
    }
  }

  /** The eyes become lit headlights, and the tail lights glow, as night falls (0 by day … 1 at night). */
  setNightGlow(amount: number): void {
    this.face.setNight(Number.isFinite(amount) ? Math.min(1, Math.max(0, amount)) : 0);
  }

  /** Rain on the paint, wipers going (0 … 1). */
  setRain(amount: number): void {
    const a = Number.isFinite(amount) ? Math.min(1, Math.max(0, amount)) : 0;
    this.uniforms.uMisc.value.z = a;
    this.face.wipe = a;
  }

  palm(hand: Hand, out: Vec3): Vec3 {
    this.arms.palmOf(hand, p).applyMatrix4(this.pose.carMatrix);
    out.x = p.x;
    out.y = p.y;
    out.z = p.z;
    return out;
  }

  dispose(): void {
    // (The geometries are everybody's: hero/wardrobe.ts keeps them.)
    noLongerLike(this);
    for (const m of this.material) m.dispose();
    this.rig.dispose();
    this.root.removeFromParent();
  }

  // --- HeroPoints ---------------------------------------------------------------------------------

  bodyPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.pose.centre);
  }

  wheelPoint(side: Hand, rear: boolean, out: THREE.Vector3): THREE.Vector3 {
    return this.pose.wheelContact(side, rear, out);
  }

  gripPoint(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    return this.arms.palmOf(hand, out).applyMatrix4(this.pose.carMatrix);
  }

  exhaust(point: THREE.Vector3, dir: THREE.Vector3): void {
    point.copy(CAR.exhaust).applyMatrix4(this.pose.bodyMatrix);
    dir.copy(this.pose.forward).negate();
  }

  hasHand(hand: Hand): boolean {
    const a = this.acting;
    return !a || (a.arms > 0.4 && !(hand === 'left' ? a.leftGone : a.rightGone));
  }

  lamps(): number {
    // Under a cardboard box they light the inside of a cardboard box.
    return this.acting?.disguise ? 0 : this.face.shining;
  }

  // -------------------------------------------------------------------------------------------

  /** It notices rain by itself: wipers on. (Not on the Moon, and not indoors.) */
  private weather(): void {
    const u = this.fine ? null : planetLighting()?.uniforms;
    if (u) this.setRain((u.uAway.value as THREE.Vector4).w > 0 ? 0 : (u.uWeather.value as THREE.Vector4).x);
  }

  /** An arm bursting out of its window throws the car the other way. */
  private recoil(): void {
    const { popped } = this.arms;
    if (!popped.left && !popped.right) return;
    const side = (popped.left ? 1 : 0) - (popped.right ? 1 : 0);
    this.pose.kick(-0.9, 0.9, 0, side * 2.6);
    this.worn.jolt(0.2, -side * 1.6, 1.4);
    this.aerial.kick(0, side * 5);
    this.face.startle();
    this.actor.discover(popped.left ? 'left' : 'right');
  }

  /** Hat, glasses, load and box: which of them are there, and where they have swung to. */
  private wear(dt: number): void {
    const { worn, meshes } = this;
    worn.want(this.acting);
    const id = worn.load;
    meshes.load.visible = id !== null;
    if (id && (this.shownLoad !== id || this.shownCount !== worn.count)) {
      this.shownLoad = id;
      this.shownCount = worn.count;
      meshes.load.geometry = loadGeometry(id, worn.count, this.fine);
    }
    // (A hat gives way to what is put on the roof.)
    meshes.hat.visible = worn.hat !== null && !(id !== null && worn.roof);
    const boxed = this.acting?.disguise === true;
    if (boxed && !meshes.box.visible) meshes.box.geometry = boxGeometry();
    meshes.box.visible = boxed;
    worn.update(this.frame, this.pose, this.arms, this.face.now, this.acting, dt);
  }

  /** The body and everything screwed on to it. */
  private bones(dt: number): void {
    const { rig, pose } = this;
    const M = heroMounts();
    const body = pose.bodyLocal;
    rig.set(BONE.chassis, m.identity());
    rig.set(BONE.body, body);
    // A film camera's shutter: what goes round faster than it shuts is a blur.
    this.uniforms.uRoll.value = Number.isFinite(pose.turning) ? Math.min(pose.turning * SHUTTER, 3) : 0;
    for (let i = 0; i < 4; i++) {
      const left = i % 2 === 0;
      const front = i < 2;
      p.set(left ? pose.track : -pose.track, pose.wheelRadius - pose.droop, front ? CAR.wheelZ : -CAR.wheelZ);
      // Right wheels are the left wheel turned about: their hubs face out, and they spin backwards.
      q.setFromAxisAngle(AXIS_Y, (front ? pose.steerAngle : 0) + (left ? 0 : Math.PI));
      const spin = front ? pose.spinFront : pose.spinRear;
      q.multiply(qa.setFromAxisAngle(AXIS_X, left ? spin : -spin));
      rig.set(BONE.wheelFL + i, m.compose(p, q, s));
    }
    // The number plate hangs by its top edge and rattles; the exhaust shivers with the engine.
    this.plate.step(pose.accel.x, pose.accel.z + pose.accel.y * 0.4, dt);
    p.set(0, CAR.plate.half.y, 0);
    rig.set(BONE.plate, m.multiplyMatrices(body, M.plate).multiply(hinge(q.setFromAxisAngle(AXIS_X, Math.max(-0.05, this.plate.x)), p)));
    const rev = 0.006 * (0.35 + this.frame.throttle + (this.frame.boost > 0 ? 1 : 0));
    const t = this.uniforms.uMisc.value.x;
    rig.set(BONE.exhaust, m.multiplyMatrices(body, M.exhaust).multiply(local.makeTranslation(rev * Math.sin(t * 61), rev * Math.sin(t * 83), 0)));
    // The aerial whips: three links, each bent a little more than the last, leaning back with speed.
    const a = this.aerial;
    const wind = Math.min(0.3, this.frame.speed * 0.006);
    a.step(pose.accel.x, pose.accel.z, dt);
    chain.multiplyMatrices(body, M.aerial);
    for (let k = 0; k < 3; k++) {
      const bend = 0.45 + 0.4 * k;
      q.setFromEuler(euler.set((a.x - wind) * bend, 0, a.z * bend));
      chain.multiply(hinge(q, p.set(0, k * AERIAL.link, 0)));
      rig.set(BONE.aerial0 + k, chain);
    }
  }
}

const euler = new THREE.Euler();

/** A turn about a point. */
function hinge(r: THREE.Quaternion, at: THREE.Vector3): THREE.Matrix4 {
  moved.copy(at).applyQuaternion(r);
  return local.compose(moved.subVectors(at, moved), r, s);
}
const moved = new THREE.Vector3();

/** Create the car. Add `view.root` to the game group (planet-local metres). */
export function createCarView(options: CarOptions = {}): CarView {
  return new CarView(options);
}
