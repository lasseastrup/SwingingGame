/**
 * `EffectsView` (contracts/systems.ts): everything about the car that is not the car. What it kicks up,
 * leaves on the road, trails through the air and knocks out of things; the high five; the markers on its
 * anchors and the lines of its speed (DESIGN §14, VISION §5–6).
 *
 * | what | where | draws |
 * | --- | --- | --- |
 * | dust, sparks, confetti, pizza: all that flies | `particles.ts`, `looks.ts`, `bursts.ts`, `fives.ts`, `trails.ts` | 2 |
 * | rubber on the road, the headlamps' light on it | `marks.ts` | 1 |
 * | ribbons: flow, the threads off the hands, the rainbow | `glow.ts` | 1 |
 * | anchor markers | `markers.ts` | 1 |
 * | speed lines, and the jolt of a high five | `speedlines.ts` | 1 |
 *
 * `burst(kind, at, direction, scale)` throws any of the contract's handfuls anywhere; `onEvent` answers
 * what happens by itself; `applyLoadout` takes the trail and the wheels. The weather is read from the
 * planet's light (rain raises spray behind the wheels), so nobody has to pass it on. All toned down by
 * `Settings.reduceMotion`. See src/character/index.ts for how the app drives it.
 *
 * Effects at the wheels, the hands and the exhaust come from the posed hero when one is linked
 * (`createEffectsView({ hero })`, any `HeroPoints`: the car, or the old biped); without one they
 * fall back to the centre of mass and the ground below it.
 */
import * as THREE from 'three';
import type { Loadout } from '../contracts/cosmetics';
import { DEFAULT_LOADOUT } from '../contracts/cosmetics';
import type { BurstKind, EffectsView } from '../contracts/systems';
import type { GameEvent, Hand, PlayerSnapshot, Settings } from '../contracts/game';
import { DEFAULT_SETTINGS } from '../contracts/game';
import type { PropKind } from '../contracts/life';
import type { Vec3 } from '../contracts/world';
import { FrameState, isTeleport } from '../character/frame';
import { DEFAULT_STAND_HEIGHT } from '../character/pose';
import { mulberry32 } from '../core/rng';
import { planetLighting } from '../render/litMaterial';
import { BURSTS, FOLIAGES, type Foliage, type Ink, type Recipe, THROWS, Thrower, WHITE } from './bursts';
import { highFive } from './fives';
import { GlowEffects, type RibbonFrame } from './glow';
import { LOOK } from './looks';
import { AnchorMarkers } from './markers';
import { GroundMarks } from './marks';
import { Particles } from './particles';
import type { HeroPoints } from './points';
import { linearRgb } from './ribbon';
import { SpeedLines } from './speedlines';
import { SHEDS, TRAILS } from './trails';

export interface EffectsOptions {
  /** The posed hero, for effects at its wheels, hands and exhaust. Without it they come from the centre of mass. */
  hero?: HeroPoints;
  /** Seed for the effects' own randomness (deterministic replays). */
  seed?: number;
}

type Rgb = readonly [number, number, number];

/** Drift sparks by mini-turbo charge: small white-gold ones before it charges, then blue, orange, purple. */
const CHARGE: readonly Rgb[] = [linearRgb(0xffe0a0), linearRgb(0x3d8bff), linearRgb(0xff7414), linearRgb(0xc94dff)];
const FLAME = linearRgb(0xff6a14);
const DIRT = linearRgb(0xb49a74);
const POWDER = linearRgb(0xf2f7ff);
const MOON = linearRgb(0xaab2cc);
const TYRE = linearRgb(0xdcdde2);
const SIDES: readonly Hand[] = ['left', 'right'];

/** What flies out of things that are hit, on top of what the things themselves lose (src/life/props). */
const OUT_OF: Partial<Record<PropKind, readonly (readonly [Recipe, number])[]>> = {
  hydrant: [[BURSTS.spray, 1.8]],
  mailbox: [[BURSTS.paper, 0.35], [THROWS.bump, 0.6]],
  newsbox: [[BURSTS.paper, 0.45], [THROWS.bump, 0.5]],
  letter: [[BURSTS.paper, 0.12]],
  melon: [[THROWS.juice, 1]],
  bin: [[THROWS.card, 0.5], [BURSTS.paper, 0.2]],
  binBag: [[THROWS.card, 0.4], [BURSTS.paper, 0.25], [THROWS.wheelDust, 1]],
  cone: [[THROWS.wheelDust, 1]],
  bench: [[BURSTS.splinters, 0.8]],
  crate: [[BURSTS.splinters, 1]],
  barrier: [[BURSTS.splinters, 0.7]],
  cafeChair: [[BURSTS.splinters, 0.4]],
  cafeTable: [[BURSTS.splinters, 0.5]],
  parasol: [[THROWS.wheelDust, 1]],
  planter: [[THROWS.clay, 0.8], [BURSTS.leaves, 0.5], [BURSTS.petals, 0.4]],
  cardboardBox: [[THROWS.card, 1]],
  sign: [[THROWS.bump, 0.8]],
  parkingMeter: [[THROWS.coins, 1], [THROWS.bump, 0.6]],
  barrel: [[THROWS.bump, 0.7], [THROWS.wheelDust, 1]],
  gnome: [[THROWS.clay, 0.7], [BURSTS.stars, 0.3]],
  flamingo: [[THROWS.pinkFeathers, 1]],
  lamp: [[BURSTS.glass, 0.7], [BURSTS.sparks, 0.8]],
  pizzaBox: [[BURSTS.pizza, 0.7]],
  hat: [[THROWS.wheelDust, 0.8]],
  mattress: [[BURSTS.feathers, 1.2]],
  football: [[THROWS.wheelDust, 0.8]],
  duck: [[BURSTS.bubbles, 0.7]],
  drum: [[THROWS.notes, 3], [THROWS.bump, 0.5]],
  clamp: [[BURSTS.sparks, 0.7], [BURSTS.bolts, 0.4]],
  glove: [[BURSTS.stars, 0.4]],
  balloon: [[BURSTS.confetti, 0.35]],
  teddy: [[THROWS.fluff, 1], [BURSTS.hearts, 0.3]],
};

const tmp = new THREE.Vector3();
const tA = new THREE.Vector3();
const tB = new THREE.Vector3();
const tC = new THREE.Vector3();
const tD = new THREE.Vector3();
const nose = new THREE.Vector3();
const worldDir = new THREE.Vector3();
const camLocal = new THREE.Vector3();
const rootInverse = new THREE.Matrix4();

export class FxView implements EffectsView {
  readonly root = new THREE.Group();
  readonly frame = new FrameState();
  readonly markers = new AnchorMarkers();
  readonly speedLines = new SpeedLines();
  readonly particles = new Particles();
  readonly glow = new GlowEffects();
  readonly marks = new GroundMarks();
  readonly thrower: Thrower;
  settings: Settings = { ...DEFAULT_SETTINGS };
  private readonly loadout: Loadout = { ...DEFAULT_LOADOUT };
  private readonly rand: () => number;
  /** A car (it has an exhaust): its wheels kick things up continuously rather than per footstep. */
  private readonly car: boolean;
  private readonly lastPos = new THREE.Vector3();
  private readonly hands = [new THREE.Vector3(), new THREE.Vector3()] as const;
  private readonly body = new THREE.Vector3();
  private readonly strength: [number, number] = [0, 0];
  private readonly ribbons: RibbonFrame = {
    body: this.body, left: this.frame.leftDir, up: this.frame.up, hands: this.hands, handStrength: this.strength, tint: 0, flowLevel: 0, rainbow: 0, gain: 1,
  };
  /** Seconds left of a slap's swish off each hand, of the marks a hard landing leaves. */
  private readonly swish: [number, number] = [0, 0];
  /** The car hangs from a line and it is not yet time to let go of it. */
  private hanging = false;
  private scuff = 0;
  /** How much of the shade it stands in is there (0 … 1), and the ground that lies on. */
  private stood = 0;
  private readonly under = { at: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0) };
  private tint = 0;
  private first = true;
  private lastSpeed = 0;
  private braking = 0;
  /** Leaves that have caught on the car, for so long yet (s): of which tree. */
  private readonly caught: { left: number; of: Foliage; ink: Ink } = { left: 0, of: FOLIAGES.leaves, ink: WHITE };
  /** What is owed of each steady stream: fractions of a particle. */
  private readonly owed = { leaf: 0, mote: 0, wall: 0, spark: 0, glow: 0, smoke: 0, flame: 0, dirt: 0, spray: 0, wet: 0, rain: 0, putt: 0, shed: 0, wake: 0, litter: 0 };
  private readonly owedTrail = [0, 0, 0];
  /** The weather here: rain, snow, wet ground (0 … 1). */
  private readonly sky = { rain: 0, snow: 0, wet: 0 };
  /** On another small world (the Moon). */
  private away = false;

  constructor(readonly options: EffectsOptions = {}) {
    this.root.name = 'effects';
    this.car = typeof options.hero?.exhaust === 'function';
    this.root.add(this.marks.mesh, this.glow.batch.mesh, this.particles.mesh, this.markers.mesh, this.speedLines.mesh);
    this.rand = mulberry32(options.seed ?? 0x5eed);
    this.thrower = new Thrower(this.particles, this.rand);
  }

  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number, camera: THREE.PerspectiveCamera): void {
    const f = this.frame.set(prev, next, alpha);
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    // Teleports clear the trail and the particles rather than smearing them across the city.
    if (this.first || isTeleport(f.position, this.lastPos, f.speed, dt)) {
      this.glow.reset();
      this.particles.clear();
      this.lastSpeed = f.speed;
      this.caught.left = 0;
    }
    this.first = false;
    const gone = this.lastPos.distanceTo(f.position);
    this.lastPos.copy(f.position);
    const reduce = this.settings.reduceMotion;
    this.root.updateWorldMatrix(true, false);
    rootInverse.copy(this.root.matrixWorld).invert();
    this.look();

    // Anchor markers: hidden on an anchor its own hand is already on.
    const attL = f.left.active && f.left.phase === 'attached' ? f.left.anchor : null;
    const attR = f.right.active && f.right.phase === 'attached' ? f.right.anchor : null;
    this.markers.enabled = this.settings.anchorMarkers;
    this.markers.calm = reduce;
    this.markers.only = f.nextHand;
    if (!attL && !attR) this.hanging = false;
    this.markers.waiting = this.hanging;
    this.markers.update(f.targetLeft, f.targetRight, attL, attR, dt);

    // Speed lines, toward where the velocity points on screen.
    worldDir.copy(f.velDir).transformDirection(this.root.matrixWorld);
    camera.updateMatrixWorld();
    this.speedLines.update(camera, worldDir, f.speed, f.flowLevel, reduce, dt, this.root.matrixWorld);

    // Soft particles between the camera and the hero fade out before they reach the lens: from 45 % of
    // the way to the hero (gone) to 75 % (whole), so dust at the feet stays and a cloud the hero has run
    // out of never hangs in front of them. A camera that films from somewhere else sees everything.
    camLocal.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(rootInverse);
    const toHero = camLocal.distanceTo(f.position);
    if (toHero < 16) this.particles.nearFade.set(Math.max(0.3, 0.45 * toHero), Math.max(0.6, 0.75 * toHero));
    else this.particles.nearFade.set(0.4, 1.2);
    this.particles.hero.copy(this.bodyPoint(this.body));
    this.particles.heroUp.copy(f.up);

    // Who throws, and what lies under them.
    this.thrower.velocity.copy(f.velocity);
    // (The camera comes along behind the hero, a little lazily.)
    this.particles.ride.copy(f.velocity).multiplyScalar(0.85);
    const r = f.position.length();
    this.thrower.ground = f.inContact && f.normal.dot(f.up) > 0.7 ? r - this.standHeight : r - f.altitude;

    this.particles.density = reduce ? 0.5 : 1;
    this.air(dt, reduce);
    this.ground(dt, reduce, r);
    this.trail(gone, dt);
    this.particles.update(dt);
    this.marks.update(dt);
    this.lastSpeed = f.speed;
  }

  onEvent(e: GameEvent): void {
    const f = this.frame;
    const { thrower } = this;
    switch (e.type) {
      case 'landed':
        this.landing(e.impact, e.surface === 'water');
        break;
      case 'driftStart':
        // The tyres bite sideways: a puff of smoke off both rear wheels.
        for (const side of SIDES) thrower.throw(THROWS.driftUp, this.footPoint(side, tA), f.up, 1);
        break;
      case 'driftLevel':
        // The charge goes up a colour: a burst of the new colour off both rear wheels.
        for (const side of SIDES) {
          this.footPoint(side, tA);
          for (let i = 0; i < 9; i++) this.driftSpark(tA, side, e.level, 1.5);
          this.flash(tA, CHARGE[Math.min(3, e.level)], 0.5, 0.16);
        }
        break;
      case 'boost':
        // A mini-turbo fires: a burst of flame, and a ring of light at the exhaust.
        this.exhaust(tA, tB);
        for (let i = 0; i < 12 + 4 * e.level; i++) this.flame(tA, tB, 1.6);
        this.hoop(tC.copy(tA).addScaledVector(tB, 0.3), tB, 0.32);
        this.flash(tC, CHARGE[Math.min(3, Math.max(1, e.level))], 0.9, 0.2);
        this.scuff = Math.max(this.scuff, 0.3);
        break;
      case 'footstep':
        // A car's wheels are handled continuously; footsteps are a biped's.
        if (this.car) break;
        if (f.mode === 'waterRun' || e.surface === 'water') thrower.throw(THROWS.splash, this.footPoint(e.foot, tA), f.up, 1);
        else if (f.mode === 'wallrun') thrower.throw(THROWS.wheelDust, this.footPoint(e.foot, tA), f.normal, 0.4);
        else if (e.speed > 10) thrower.throw(THROWS.wheelDust, this.footPoint(e.foot, tA), f.normal, 0.2);
        break;
      case 'wallrunStart':
        thrower.throw(THROWS.wheelDust, this.bodyPoint(tA).addScaledVector(f.normal, -0.8), f.normal, 1.6);
        break;
      case 'wallJump':
        thrower.throw(THROWS.wheelDust, this.bodyPoint(tA).addScaledVector(f.normal, -0.7), f.normal, 1);
        break;
      case 'stumble':
        // Nose first into something that did not move.
        this.bodyPoint(tA).addScaledVector(f.forward, 0.9);
        thrower.throw(THROWS.bump, tA, tB.copy(f.forward).negate(), 1.2);
        thrower.throw(THROWS.pow, tA, f.up, 1);
        this.dizzy(1);
        break;
      case 'waterEnter':
        thrower.throw(THROWS.crown, this.groundPoint(tA), f.up, 1);
        break;
      case 'waterExit':
        for (const side of SIDES) thrower.throw(THROWS.splash, this.footPoint(side, tA), f.up, 1.4);
        break;
      case 'lineAttached':
        // A glove smacks onto a wall and holds.
        tA.set(e.point.x, e.point.y, e.point.z);
        if (e.normal) tB.set(e.normal.x, e.normal.y, e.normal.z);
        else tB.subVectors(f.position, tA).normalize();
        thrower.throw(THROWS.smack, tA.addScaledVector(tB, 0.12), tB, 1);
        this.hanging = true;
        break;
      case 'swingSweet':
        // Now would be good.
        this.hanging = false;
        this.markers.pop();
        thrower.throw(THROWS.now, this.handPoint(e.hand, tA), f.up, 1);
        break;
      case 'lineFizzled':
        thrower.throw(THROWS.fizzle, this.handPoint(e.hand, tA), f.up, 1);
        break;
      case 'lineReleased':
        if (!e.perfect) break;
        this.hoop(this.bodyPoint(tA), f.velDir, 1);
        thrower.throw(THROWS.glints, tA, f.velDir, 0.7 + 0.1 * Math.min(6, e.streak));
        break;
      case 'slingshotLaunched':
        this.hoop(this.bodyPoint(tA), f.velDir, 1.5);
        thrower.throw(THROWS.glints, tA, f.velDir, 1.6);
        break;
      case 'leap':
        for (const side of SIDES) thrower.throw(THROWS.wheelDust, this.footPoint(side, tA), f.up, 0.7);
        break;

      // ---- Tricks
      case 'trickTurn': {
        // A hoop round the car for every turn, square to what it turned about.
        const about = e.trick === 'frontflip' || e.trick === 'backflip' ? f.leftDir : e.trick === 'spinLeft' || e.trick === 'spinRight' ? f.up : f.velDir;
        this.bodyPoint(tA);
        if (e.trick !== 'jazz') this.hoop(tA, about, 0.55 + 0.12 * Math.min(5, e.turns), CHARGE[1 + ((e.turns - 1) % 3)]);
        thrower.throw(THROWS.glints, tA, f.up, 0.5 + 0.25 * Math.min(5, e.turns));
        break;
      }
      case 'trickEnd':
        if (e.turns > 0) thrower.throw(BURSTS.stars, this.bodyPoint(tA), f.up, 0.35 + 0.2 * Math.min(6, e.turns));
        break;
      case 'trickBail':
        this.groundPoint(tA);
        thrower.throw(THROWS.bail, tA.addScaledVector(f.up, 0.3), f.up, 1);
        thrower.throw(THROWS.crumbs, tA, f.up, 1);
        thrower.throw(THROWS.pow, this.bodyPoint(tA), f.up, 1.2);
        this.dizzy(1.3);
        break;

      case 'leaves':
        this.leaves(e);
        break;

      // ---- Hands
      case 'highFive':
        highFive(this.particles, thrower, e.position, e.quality, e.chain);
        this.swish[e.hand === 'left' ? 0 : 1] = 0.3;
        if (!this.settings.reduceMotion) this.speedLines.punch(e.position, 0.35 + 0.4 * e.quality + 0.04 * Math.min(8, e.chain));
        break;
      case 'slap':
        this.swish[e.hand === 'left' ? 0 : 1] = 0.3;
        this.slapped(e.hit, e.position);
        break;
      case 'propHit': {
        const k = Math.min(1.3, Math.max(0.4, e.speed / 13));
        const out = OUT_OF[e.prop];
        // On along the way it is sent, and up.
        tB.copy(f.velDir).addScaledVector(f.up, 0.9).normalize();
        if (out) for (const [recipe, much] of out) thrower.throw(recipe, e.position, tB, much * k);
        break;
      }
      case 'vehicleHit':
        this.vehicle(e.how, e.position, e.speed);
        break;
      case 'vehicleDown': {
        // The road feels it; and whoever drove through it would like to see where it went.
        const hard = Math.min(1, e.speed / 9);
        thrower.upAt(e.position, tB);
        thrower.throw(THROWS.shockRing, e.position, tB, 0.7 + 0.9 * hard);
        thrower.throw(THROWS.wheelDust, e.position, tB, 1.2 + 2 * hard);
        if (hard > 0.4) thrower.throw(THROWS.crumbs, e.position, tB, 0.6 + hard);
        break;
      }
      case 'pickup':
        thrower.throw(THROWS.glints, e.position, f.up, 0.6);
        break;
      case 'throw':
        thrower.throw(THROWS.fizzle, e.position, f.velDir, 0.8);
        break;
      case 'caught':
        thrower.throw(e.good ? BURSTS.stars : THROWS.fizzle, e.position, f.up, e.good ? 0.6 : 1);
        break;

      // ---- What it earns
      case 'chainBanked':
        this.bodyPoint(tA).addScaledVector(f.up, 0.8);
        thrower.throw(THROWS.banked, tA, f.up, 0.4 + 0.13 * Math.min(12, e.multiplier));
        if (e.multiplier >= 5) thrower.throw(BURSTS.confetti, tA, f.up, 0.5 + 0.06 * Math.min(15, e.multiplier));
        break;
      case 'chainLost':
        thrower.throw(THROWS.fizzle, this.bodyPoint(tA).addScaledVector(f.up, 0.9), f.up, 1.3);
        break;
      case 'fame':
        this.fireworks(5);
        break;
      case 'sticker':
      case 'unlock':
        thrower.throw(BURSTS.confetti, this.bodyPoint(tA).addScaledVector(f.up, 0.8), f.up, 0.4);
        break;
      case 'challengeEnd':
        if (e.medal) this.fireworks(e.medal === 'gold' ? 5 : e.medal === 'silver' ? 3 : 2);
        break;
      case 'collect':
        if (e.kind === 'spark' || e.kind === 'bolt') thrower.throw(THROWS.sunny, this.bodyPoint(tA), f.up, 0.7);
        break;
      case 'ringPassed':
        thrower.throw(THROWS.sunny, this.bodyPoint(tA), f.up, 1);
        break;
      case 'cue':
        this.cue(e.cue, e.position, e.strength);
        break;
      default:
        break;
    }
  }

  /** Throw a burst at `position`, mostly along `direction` (unit); `scale` 1 is a car-sized one. */
  burst(kind: BurstKind, position: Vec3, direction: Vec3, scale = 1): void {
    const { thrower, frame } = this;
    const recipe = BURSTS[kind];
    if (!recipe) return;
    // Only what is thrown from about the car goes with the car.
    const near = tmp.set(position.x, position.y, position.z).distanceToSquared(frame.position) < 30;
    if (!near) thrower.velocity.set(0, 0, 0);
    thrower.throw(recipe, position, direction, scale);
    thrower.velocity.copy(frame.velocity);
  }

  /** The trail it leaves, and what its wheels are made of. */
  applyLoadout(l: Loadout): void {
    Object.assign(this.loadout, l);
  }

  applySettings(s: Settings): void {
    this.settings = { ...s };
  }

  /** A ring of light at `at`, square to `dir`: a clean release, a turn in the air. */
  hoop(at: THREE.Vector3, dir: THREE.Vector3, size = 1, ink?: Rgb): void {
    const p = this.particles;
    this.thrower.throw(THROWS.hoop, at, dir, size * (this.settings.reduceMotion ? 0.6 : 1));
    if (!ink) return;
    // A second one inside it, in the colour that was asked for.
    const s = p.fresh();
    s.x = at.x;
    s.y = at.y;
    s.z = at.z;
    s.vx = dir.x;
    s.vy = dir.y;
    s.vz = dir.z;
    s.look = LOOK.ring;
    s.pose = 3;
    s.size0 = 0.4 * size;
    s.size1 = 2.2 * size;
    s.life = 0.5;
    s.own = 1;
    s.r = ink[0];
    s.g = ink[1];
    s.b = ink[2];
    p.spawn(s);
  }

  dispose(): void {
    this.markers.dispose();
    this.speedLines.dispose();
    this.particles.dispose();
    this.glow.dispose();
    this.marks.dispose();
    this.root.removeFromParent();
  }

  // -------------------------------------------------------------------------------------------
  // What the hour and the weather say

  private look(): void {
    const u = planetLighting()?.uniforms;
    const { sky, particles, ribbons } = this;
    if (!u) {
      sky.rain = sky.snow = sky.wet = 0;
      ribbons.gain = 1;
      return;
    }
    const w = u.uWeather.value as THREE.Vector4;
    this.away = (u.uAway.value as THREE.Vector4).w > 0;
    sky.rain = this.away ? 0 : w.x;
    sky.snow = this.away ? 0 : w.y;
    sky.wet = this.away ? 0 : w.z;
    // As in the particles' shader: what glows is as bright as the hour's exposure wants it.
    worldDir.copy(this.frame.up).transformDirection(this.root.matrixWorld);
    const noon = this.away ? 0.55 : smooth01((worldDir.dot(u.uSunDir.value as THREE.Vector3) + 0.12) / 0.74);
    ribbons.gain = 0.46 + 0.89 * noon;
    // The wind blows in world units a second; here everything is in metres.
    const metre = u.uMetre.value as number;
    const wind = tmp.copy(u.uWindVel.value as THREE.Vector3);
    const speed = wind.length() / Math.max(metre, 1e-9);
    if (speed > 0.01 && !this.away) particles.wind.copy(wind.transformDirection(rootInverse)).multiplyScalar(Math.min(speed, 14));
    else particles.wind.set(0, 0, 0);
  }

  // -------------------------------------------------------------------------------------------
  // Steady streams

  /** Off the ground: motes, the wake, the threads off the hands, flames, rain on the roof. */
  private air(dt: number, reduce: boolean): void {
    const f = this.frame;
    const { owed, ribbons, thrower } = this;
    if (!reduce) this.motes(dt);
    this.wake(dt);
    if (f.mode === 'wallrun') {
      // Dust kicked off the wall a few times a second.
      for (owed.wall += dt * 9; owed.wall >= 1; owed.wall--) thrower.throw(THROWS.wheelDust, this.footPoint(this.rand() < 0.5 ? 'left' : 'right', tB), f.normal, 0.4);
    } else owed.wall = 0;

    // Threads of air off the gloves.
    const flying = f.supported || f.mode === 'wallrun' ? 0 : smooth01((f.speed - 13) / 13);
    const trick = f.trick !== null && Math.abs(f.trickAngle) > 0.05;
    this.tint += ((trick ? 1 : 0) - this.tint) * Math.min(1, dt * (trick ? 14 : 4));
    for (let i = 0; i < 2; i++) {
      this.handPoint(SIDES[i], this.hands[i]);
      this.swish[i] = Math.max(0, this.swish[i] - dt);
      const out = this.options.hero?.hasHand?.(SIDES[i]) ?? true;
      this.strength[i] = out ? Math.max(flying, this.tint, Math.min(1, this.swish[i] * 6), f.boost > 0 ? 0.6 : 0) : 0;
    }
    ribbons.tint = this.tint;
    ribbons.flowLevel = f.flowLevel;
    ribbons.rainbow = this.loadout.trail === 'rainbow' ? smooth01((f.speed - 3) / 5) : 0;
    this.glow.calm = reduce;
    this.glow.update(ribbons, dt);

    if (f.boost > 0) {
      this.exhaust(tC, tD);
      for (owed.flame += dt * 74; owed.flame >= 1; owed.flame--) this.flame(tC, tD, 1);
    } else owed.flame = 0;

    // Rain bounces off the roof and the bonnet.
    if (this.car && this.sky.rain > 0.05) {
      for (owed.rain += dt * 46 * this.sky.rain; owed.rain >= 1; owed.rain--) {
        const along = (this.rand() - 0.42) * 2.2;
        this.bodyPoint(tA).addScaledVector(f.up, along > 0.45 ? 0.32 : 0.72).addScaledVector(f.heading, along).addScaledVector(f.leftDir, (this.rand() - 0.5) * 1.1);
        thrower.throw(THROWS.patter, tA, f.up, 1);
      }
    } else owed.rain = 0;
  }

  /** Sweeping low over a street, the car stirs it up: dust and litter off the road under it, more the lower and the faster. */
  private wake(dt: number): void {
    const f = this.frame;
    const { owed, rand, thrower } = this;
    const high = f.altitude - this.standHeight;
    const much = f.inContact || f.over !== 'ground' || this.away ? 0 : (1 - smooth01((high - 2) / 9)) * smooth01((f.horizontalSpeed - 12) / 12);
    if (much < 0.02) {
      owed.wake = owed.litter = 0;
      return;
    }
    // Wet, or under snow, nothing flies about.
    const dry = 1 - Math.max(this.sky.wet, this.sky.snow);
    owed.wake += dt * 34 * much * (0.3 + 0.7 * dry);
    owed.litter += dt * 7 * much * dry;
    for (; owed.wake >= 1; owed.wake--) {
      this.groundPoint(tA).addScaledVector(f.leftDir, (rand() - 0.5) * 3.4).addScaledVector(f.forward, -2.5 * rand());
      thrower.throw(THROWS.wake, tA, tB.copy(f.up).addScaledVector(f.forward, 0.5), 0.8 + 0.7 * much);
    }
    for (; owed.litter >= 1; owed.litter--) {
      this.groundPoint(tA).addScaledVector(f.leftDir, (rand() - 0.5) * 4).addScaledVector(f.forward, -2 * rand());
      thrower.throw(THROWS.litter, tA, tB.copy(f.up).addScaledVector(f.forward, 0.8), 1);
    }
  }

  /** On it: sparks and smoke in a drift, rubber, dirt, spray, the exhaust's putt-putt, the lamps on the road. */
  private ground(dt: number, reduce: boolean, r: number): void {
    const f = this.frame;
    const { owed, rand, sky, thrower, marks } = this;
    const onWall = f.mode === 'wallrun';
    const onGround = f.inContact && !onWall;
    const soft = f.surface === 'terrain';
    const speed = f.horizontalSpeed;
    const drifting = onGround && Math.abs(f.drift) > 0.05 && f.mode !== 'waterRun';
    if (!this.car) return;
    const wetness = sky.wet * (1 - sky.snow);

    if (drifting) {
      const level = f.driftLevel;
      // A crackle of sparks and a glow at each rear wheel, the outside one more.
      const outside: Hand = f.drift > 0 ? 'right' : 'left';
      if (!soft || level > 0) {
        for (owed.spark += dt * (level > 0 ? 95 : 30); owed.spark >= 1; owed.spark--) {
          const side: Hand = rand() < 0.65 ? outside : outside === 'left' ? 'right' : 'left';
          this.driftSpark(this.footPoint(side, tA), side, level, 1);
        }
      }
      if (level > 0) {
        for (owed.glow += dt * 36; owed.glow >= 1; owed.glow--) {
          const side: Hand = rand() < 0.5 ? 'left' : 'right';
          this.driftGlow(this.footPoint(side, tA), side, level);
        }
      }
      if (!soft) for (owed.smoke += dt * 26 * (0.5 + Math.abs(f.drift)) * (1 - 0.7 * wetness); owed.smoke >= 1; owed.smoke--) this.smoke(this.footPoint(rand() < 0.5 ? 'left' : 'right', tA), 1);
      const sheds = SHEDS[this.loadout.wheels];
      if (sheds) for (owed.shed += dt * sheds.rate; owed.shed >= 1; owed.shed--) thrower.throw(sheds.recipe, this.footPoint(rand() < 0.65 ? outside : outside === 'left' ? 'right' : 'left', tA), tB.copy(f.up).addScaledVector(f.forward, -0.8), 1);
    } else owed.spark = owed.glow = owed.smoke = owed.shed = 0;

    // How hard it is braking: the tyres lock before the driver thinks of it.
    const slowing = dt > 0 ? (this.lastSpeed - f.speed) / dt : 0;
    this.braking += ((onGround && speed > 4 && f.throttle < 0.1 ? smooth01((slowing - 11) / 12) : 0) - this.braking) * Math.min(1, dt * 9);
    this.scuff = Math.max(0, this.scuff - dt);

    // Rubber on the road, tracks where it is soft, both up the walls.
    const slide = drifting ? 0.35 + 0.65 * Math.abs(f.drift) : 0;
    const rubber = f.mode === 'waterRun' || !(onGround || onWall) ? 0 : soft || sky.snow > 0.4 || this.away ? 0.3 + 0.2 * slide : Math.max(slide, this.braking, this.scuff > 0 ? 0.8 : 0, onWall ? 0.34 : 0) * 0.62 * (1 - 0.6 * wetness);
    const half = this.loadout.wheels === 'monster' ? 0.125 : 0.085;
    for (let w = 0; w < 4; w++) {
      const rear = w < 2;
      this.footPoint(SIDES[w % 2], tA, rear);
      const dark = rear ? rubber : rubber * (drifting || soft ? 0.55 : 0.8);
      marks.press(w, tA, f.normal, speed > 0.5 || onWall ? f.velDir : f.heading, half, dark);
    }
    this.shade(dt);

    // Dirt, grass, powder, dust of the Moon.
    if (onGround && speed > 3 && (soft || sky.snow > 0.3 || this.away)) {
      const ink = this.away ? MOON : sky.snow > 0.3 ? POWDER : DIRT;
      for (owed.dirt += dt * (6 + speed * 1.2) * (this.loadout.wheels === 'monster' ? 1.6 : 1); owed.dirt >= 1; owed.dirt--) {
        this.footPoint(rand() < 0.5 ? 'left' : 'right', tA, rand() < 0.7);
        this.dirt(tA, ink);
        if (ink === DIRT && rand() < 0.4) thrower.throw(THROWS.grass, tA, tB.copy(f.up).addScaledVector(f.forward, -0.6), 1);
      }
    } else owed.dirt = 0;

    if (f.mode === 'waterRun') {
      // A rooster tail off all four.
      for (owed.spray += dt * (5 + speed * 0.8); owed.spray >= 1; owed.spray--) {
        this.footPoint(rand() < 0.5 ? 'left' : 'right', tA, rand() < 0.75);
        thrower.throw(THROWS.splash, tA, tB.copy(f.up).addScaledVector(f.forward, -0.7), 0.8);
      }
    } else owed.spray = 0;
    if (onGround && !soft && wetness > 0.15 && speed > 6) {
      for (owed.wet += dt * wetness * speed * 1.5; owed.wet >= 1; owed.wet--) {
        this.footPoint(rand() < 0.5 ? 'left' : 'right', tA, rand() < 0.8);
        thrower.throw(THROWS.wetSpray, tA, tB.copy(f.up).addScaledVector(f.forward, -1.4), 1);
      }
    } else owed.wet = 0;

    // Standing, it putters; pulling away, it puffs.
    if (onGround && speed < 9 && !this.away && !reduce) {
      for (owed.putt += dt * (0.8 + 9 * f.throttle); owed.putt >= 1; owed.putt--) {
        this.exhaust(tA, tB);
        thrower.throw(THROWS.putt, tA, tB, 0.8 + 0.5 * f.throttle);
      }
    } else owed.putt = 0;

    // Leaves it has taken along out of a tree.
    const { caught } = this;
    if (caught.left > 0) {
      caught.left -= dt;
      thrower.tint = caught.ink;
      for (owed.leaf += dt * 20 * Math.min(1, caught.left * 1.6); owed.leaf >= 1; owed.leaf--) thrower.throw(caught.of.along, this.bodyPoint(tA), tB.copy(f.up).addScaledVector(f.velDir, -1), 1);
      thrower.tint = WHITE;
    } else owed.leaf = 0;

    // The headlamps' light on the road.
    const lamps = this.options.hero?.lamps?.() ?? 0;
    const high = Math.max(0, f.altitude - this.standHeight);
    const lit = onWall || this.away ? 0 : lamps * (f.inContact ? 1 : Math.max(0, 1 - high / 3));
    if (lit > 0.01) {
      this.footPoint('left', tA, false);
      this.footPoint('right', tB, false);
      tA.add(tB).multiplyScalar(0.5);
      this.footPoint('left', tC, true);
      this.footPoint('right', tD, true);
      nose.copy(tA).sub(tC.add(tD).multiplyScalar(0.5));
      nose.addScaledVector(f.up, -nose.dot(f.up));
      if (nose.lengthSq() > 1e-6) marks.beams(lit * 0.85, tA, f.normal, nose.normalize(), f.surface === 'terrain' || f.surface === 'roof' ? 0 : r - f.altitude);
    } else marks.beams(0, tA, f.up, f.forward, 0);
  }

  /**
   * The shade the car stands in, under its belly and round its tyres. Off the ground it is gone at once: past
   * the edge of a roof there is nothing for it to lie on.
   */
  private shade(dt: number): void {
    const f = this.frame;
    const { under } = this;
    const on = f.inContact && f.mode !== 'waterRun';
    this.stood += ((on ? 1 : 0) - this.stood) * Math.min(1, dt * 24);
    if (this.stood < 0.03) return this.marks.shade(0, under.at, under.normal, f.forward, 0, 0.6, 1);
    // The middle of its four wheels, the way they stand, and how far apart.
    this.footPoint('left', tA, false);
    this.footPoint('right', tB, false);
    this.footPoint('left', tC, true);
    this.footPoint('right', tD, true);
    const out = tA.distanceTo(tB) / 2;
    nose.copy(tA).add(tB).sub(tC).sub(tD);
    tA.add(tB).add(tC).add(tD).multiplyScalar(0.25);
    if (on) {
      under.at.copy(tA);
      under.normal.copy(f.normal);
    }
    const high = tB.copy(tA).sub(under.at).dot(under.normal);
    tA.addScaledVector(under.normal, -high);
    this.marks.shade(this.stood, tA, under.normal, nose, high, out, this.loadout.wheels === 'monster' ? 1.4 : 1);
  }

  /** The trail it has been fitted with: so many of its things for every metre. */
  private trail(gone: number, _dt: number): void {
    const t = TRAILS[this.loadout.trail];
    const f = this.frame;
    if (!t || f.speed < 4 || gone > 8) return;
    this.exhaust(tC, tD);
    // From behind the middle of the boot, not out of the pipe.
    tC.copy(this.body).addScaledVector(f.velDir, -0.7);
    for (let i = 0; i < t.each.length; i++) {
      const s = t.each[i];
      this.owedTrail[i] += gone * s.perMetre;
      for (; this.owedTrail[i] >= 1; this.owedTrail[i]--) {
        // Anywhere along the way it has come in this frame.
        tA.copy(tC).addScaledVector(f.velDir, -this.rand() * gone);
        this.thrower.throw(s.recipe, tA, f.up, 1);
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Once

  private landing(impact: number, water: boolean): void {
    const f = this.frame;
    const { thrower } = this;
    if (water) {
      thrower.throw(THROWS.crown, this.groundPoint(tA), f.up, Math.min(1.5, 0.5 + impact / 16));
      return;
    }
    // Small puffs under each wheel, quicker for harder landings.
    const strength = Math.min(1.5, 0.35 + impact / 18);
    const soft = f.surface === 'terrain';
    if (this.car) for (let w = 0; w < 4; w++) thrower.throw(THROWS.wheelDust, this.footPoint(SIDES[w % 2], tA, w >= 2), f.normal, strength);
    else thrower.throw(THROWS.wheelDust, this.groundPoint(tA), f.normal, strength * 2);
    if (this.away) thrower.throw(BURSTS.moondust, this.groundPoint(tA), f.up, 0.4 * strength);
    if (impact < 7) return;
    if (!soft) thrower.throw(THROWS.shockRing, this.groundPoint(tA), f.up, Math.min(1.5, impact / 12));
    if (impact > 9) {
      if (soft) for (let i = 0; i < 4; i++) thrower.throw(THROWS.grass, this.footPoint(SIDES[i % 2], tA, i > 1), f.up, 2);
      else thrower.throw(THROWS.crumbs, this.groundPoint(tA), f.up, Math.min(1.4, impact / 14));
      this.scuff = 0.14;
    }
  }

  /** In among the leaves of a tree: they are as green, or as pink, as it is, and the faster the car the more of them. */
  private leaves(e: Extract<GameEvent, { type: 'leaves' }>): void {
    const { thrower, frame: f, rand } = this;
    const of = FOLIAGES[e.sort];
    const much = 0.3 + 0.9 * e.strength;
    thrower.tint = e.ink;
    tA.set(e.position.x, e.position.y, e.position.z);
    switch (e.what) {
      case 'in':
        thrower.throw(of.in, tA, tB.copy(f.velDir).multiplyScalar(-1).addScaledVector(f.up, 0.55), much);
        break;
      case 'through':
        thrower.throw(of.through, tA, f.up, much);
        break;
      case 'out':
        thrower.throw(of.out, tA, tB.copy(f.velDir).addScaledVector(f.up, 0.25), much);
        // Some have caught on it, and come off in the wind.
        this.caught.left = 1.1 * e.strength;
        this.caught.of = of;
        this.caught.ink = e.ink;
        break;
      case 'hold':
        thrower.throw(of.through, tA, f.up, 1.4);
        break;
      case 'knock':
        // Down out of all of the crown, one after the other; and as many at once from under it, where whoever did it still sees them.
        for (let i = 0, n = 12 + 34 * e.strength; i < n; i++) {
          const a = rand() * 2 * Math.PI, r = e.wide * Math.sqrt(rand()), now = i % 2 === 0;
          thrower.wait = now ? 0.12 * rand() : 0.1 + 1.1 * rand();
          tB.copy(tA).addScaledVector(f.forward, r * Math.cos(a)).addScaledVector(f.leftDir, r * Math.sin(a)).addScaledVector(f.up, (now ? -0.6 - 0.75 * rand() : -0.3 - 0.6 * rand()) * e.wide);
          thrower.throw(now ? of.along : of.fall, tB, f.up, 1);
        }
        thrower.wait = 0;
        break;
    }
    thrower.tint = WHITE;
  }

  private slapped(hit: Extract<GameEvent, { type: 'slap' }>['hit'], at: Vec3): void {
    const { thrower, frame: f } = this;
    // Back toward whoever slapped, and up.
    tB.set(f.position.x - at.x, f.position.y - at.y, f.position.z - at.z).normalize().addScaledVector(f.up, 0.8).normalize();
    switch (hit) {
      case 'air':
      case 'hand':
        // The one is a swish, the other has an event of its own.
        break;
      case 'wall':
        thrower.throw(THROWS.smack, at, tB, 1.2);
        thrower.throw(THROWS.pow, at, tB, 0.8);
        break;
      case 'clamp':
        thrower.throw(BURSTS.sparks, at, tB, 1);
        thrower.throw(THROWS.pow, at, tB, 1.2);
        break;
      case 'sign':
      case 'vehicle':
        thrower.throw(THROWS.pow, at, tB, 1);
        thrower.throw(THROWS.bump, at, tB, 0.5);
        break;
      default:
        thrower.throw(THROWS.pow, at, tB, 0.85);
    }
  }

  private vehicle(how: Extract<GameEvent, { type: 'vehicleHit' }>['how'], at: Vec3, speed: number): void {
    const { thrower, frame: f } = this;
    tB.set(f.position.x - at.x, f.position.y - at.y, f.position.z - at.z).normalize().addScaledVector(f.up, 0.7).normalize();
    if (how === 'bump') {
      thrower.throw(THROWS.bump, at, tB, Math.min(1.7, Math.max(0.3, speed / 9)));
      if (speed > 7) thrower.throw(THROWS.pow, at, tB, 0.8);
      if (speed > 11) thrower.throw(BURSTS.glass, at, tB, 0.4);
    } else if (how === 'glance') {
      // On the side of the car it came from.
      this.bodyPoint(tA);
      tB.set(at.x - tA.x, at.y - tA.y, at.z - tA.z).normalize();
      thrower.throw(THROWS.bump, tA.addScaledVector(tB, 0.9), tB, Math.min(1.2, Math.max(0.3, speed / 9)));
    } else if (how === 'crash') {
      // At the car's own nose: the middle of a bus is a long way from where it hurts. Up and on with it, the way the car goes.
      const hard = Math.min(1, speed / 21);
      this.bodyPoint(tA).addScaledVector(f.forward, 1.3);
      tB.copy(f.forward).multiplyScalar(0.6).add(f.up).normalize();
      thrower.throw(THROWS.pow, tA, tB, 0.8 + 1.2 * hard);
      thrower.throw(THROWS.bump, tA, tB, 0.5 + 1.2 * hard);
      if (hard > 0.3) {
        thrower.throw(BURSTS.glass, tA, tB, 0.7 * hard);
        thrower.throw(BURSTS.bolts, tA, tB, 0.8 * hard);
      }
    } else if (how === 'grab') thrower.throw(THROWS.smack, at, tB, 0.8);
    else if (how === 'land') {
      for (let w = 0; w < 4; w++) thrower.throw(THROWS.wheelDust, this.footPoint(SIDES[w % 2], tA, w >= 2), f.up, 0.6);
      thrower.throw(THROWS.shockRing, this.groundPoint(tA), f.up, 0.8);
    }
  }

  private cue(cue: Extract<GameEvent, { type: 'cue' }>['cue'], position?: Vec3, strength = 1): void {
    const { thrower, frame: f } = this;
    const at = position ?? this.bodyPoint(tC);
    switch (cue) {
      case 'armPop':
        thrower.throw(THROWS.pow, at, f.up, 1.3);
        thrower.throw(THROWS.glints, at, f.up, 1);
        break;
      case 'giantFive':
        highFive(this.particles, thrower, at, 1, 6, 7);
        break;
      case 'camera':
        thrower.throw(THROWS.flash, at, f.up, 1);
        break;
      case 'cash':
        thrower.throw(THROWS.coins, at, f.up, 1);
        break;
      case 'hug':
        thrower.throw(BURSTS.hearts, at, f.up, 1);
        break;
      case 'gust':
        // Whatever was lying about upwind. (A small one is only somebody breathing, on a world without trees.)
        if (strength <= 0.5) break;
        thrower.throw(BURSTS.leaves, tA.copy(f.position).addScaledVector(f.up, 1.5), tB.copy(f.leftDir).addScaledVector(f.up, 0.3), 1.2);
        break;
      default:
        break;
    }
  }

  /** So many rockets over the car, one after the other, where it will be by then. */
  private fireworks(n: number): void {
    const f = this.frame;
    const { thrower, rand } = this;
    for (let i = 0; i < n; i++) {
      const wait = i * 0.38 + 0.12 * rand();
      const a = (i / n) * 2 * Math.PI + rand();
      const out = 5 + 5 * rand();
      tA.copy(f.position)
        .addScaledVector(f.velocity, wait * 0.9)
        .addScaledVector(f.heading, 11 + out * Math.cos(a))
        .addScaledVector(f.leftDir, out * 1.3 * Math.sin(a))
        .addScaledVector(f.up, 9 + 5 * rand());
      thrower.wait = wait;
      thrower.throw(BURSTS.fireworks, tA, f.up, 1.1);
    }
    thrower.wait = 0;
  }

  /** Stars round its head for a while. */
  private dizzy(much: number): void {
    this.thrower.crown(THROWS.dizzy, 0.72 * (0.8 + 0.2 * much), 1.02);
  }

  // -------------------------------------------------------------------------------------------
  // One at a time

  /** One drift spark off a rear wheel: thrown back, out and up, streaking, in the charge's colour. */
  private driftSpark(at: THREE.Vector3, side: Hand, level: number, power: number): void {
    const f = this.frame;
    const r = this.rand;
    const c = CHARGE[Math.min(3, Math.max(0, level))];
    const p = this.particles.fresh();
    const back = (2.5 + 4.5 * r()) * power;
    const out = (0.8 + 2.4 * r()) * (side === 'left' ? 1 : -1) * power;
    const up = (1.5 + 3.5 * r()) * power;
    p.x = at.x + f.up.x * 0.05;
    p.y = at.y + f.up.y * 0.05;
    p.z = at.z + f.up.z * 0.05;
    // The car's own velocity mostly carried: the sparks trail behind the wheel rather than hang.
    p.vx = f.velocity.x * 0.75 - f.forward.x * back + f.leftDir.x * out + f.up.x * up;
    p.vy = f.velocity.y * 0.75 - f.forward.y * back + f.leftDir.y * out + f.up.y * up;
    p.vz = f.velocity.z * 0.75 - f.forward.z * back + f.leftDir.z * out + f.up.z * up;
    p.look = LOOK.spark;
    p.size0 = level > 0 ? 0.042 + 0.02 * r() : 0.026;
    p.size1 = 0.012;
    p.life = 0.22 + 0.32 * r();
    p.r = c[0];
    p.g = c[1];
    p.b = c[2];
    p.gravity = 16;
    p.drag = 1.3;
    p.floor = 0.06;
    p.bounce = 0.45;
    p.stretch = 0.026;
    this.particles.spawn(p);
  }

  /** A soft glow riding with a rear wheel in the charge's colour, the spark cluster's heart. */
  private driftGlow(at: THREE.Vector3, side: Hand, level: number): void {
    const f = this.frame;
    const r = this.rand;
    const c = CHARGE[Math.min(3, Math.max(0, level))];
    const p = this.particles.fresh();
    // Behind and outside the tyre, where a chase camera sees it past the bumper.
    const out = (side === 'left' ? 0.15 : -0.15) + (r() - 0.5) * 0.15;
    const up = 0.1 + 0.15 * r();
    const back = 0.4 + 0.2 * r();
    p.x = at.x + f.up.x * up - f.forward.x * back + f.leftDir.x * out;
    p.y = at.y + f.up.y * up - f.forward.y * back + f.leftDir.y * out;
    p.z = at.z + f.up.z * up - f.forward.z * back + f.leftDir.z * out;
    p.vx = f.velocity.x + f.up.x * 0.8;
    p.vy = f.velocity.y + f.up.y * 0.8;
    p.vz = f.velocity.z + f.up.z * 0.8;
    p.look = LOOK.glow;
    p.size0 = 0.3 + 0.09 * level;
    p.size1 = 0.12;
    p.life = 0.1 + 0.06 * r();
    p.r = c[0];
    p.g = c[1];
    p.b = c[2];
    p.a = 0.55;
    this.particles.spawn(p);
  }

  /** Tyre smoke: slow, pale, growing puffs left behind the car. */
  private smoke(at: THREE.Vector3, n: number): void {
    const f = this.frame;
    const r = this.rand;
    for (let i = 0; i < n; i++) {
      const p = this.particles.fresh();
      p.x = at.x + f.up.x * 0.15;
      p.y = at.y + f.up.y * 0.15;
      p.z = at.z + f.up.z * 0.15;
      p.vx = f.velocity.x * 0.22 + f.up.x * (0.4 + r()) + (r() - 0.5) * 1.3;
      p.vy = f.velocity.y * 0.22 + f.up.y * (0.4 + r()) + (r() - 0.5) * 1.3;
      p.vz = f.velocity.z * 0.22 + f.up.z * (0.4 + r()) + (r() - 0.5) * 1.3;
      p.look = LOOK.puff;
      p.size0 = 0.13 + 0.07 * r();
      p.size1 = 0.5 + 0.24 * r();
      p.life = 0.55 + 0.45 * r();
      p.r = TYRE[0];
      p.g = TYRE[1];
      p.b = TYRE[2];
      p.a = 0.36;
      p.gravity = -0.5;
      p.drag = 2.3;
      this.particles.spawn(p);
    }
  }

  /** One tongue of a boost's flame from the exhaust, hot white-gold to orange. */
  private flame(at: THREE.Vector3, dir: THREE.Vector3, power: number): void {
    const f = this.frame;
    const r = this.rand;
    const p = this.particles.fresh();
    const sp = (4 + 5 * r()) * power;
    const j = 0.7 * power;
    p.x = at.x + dir.x * 0.05;
    p.y = at.y + dir.y * 0.05;
    p.z = at.z + dir.z * 0.05;
    p.vx = f.velocity.x + dir.x * sp + (r() - 0.5) * j;
    p.vy = f.velocity.y + dir.y * sp + (r() - 0.5) * j;
    p.vz = f.velocity.z + dir.z * sp + (r() - 0.5) * j;
    p.look = LOOK.flame;
    p.size0 = (0.13 + 0.07 * r()) * Math.min(1.5, power);
    p.size1 = 0.05;
    p.life = 0.12 + 0.12 * r();
    p.r = FLAME[0];
    p.g = FLAME[1];
    p.b = FLAME[2];
    p.a = 0.9;
    p.gravity = -1;
    p.drag = 3;
    p.stretch = 0.02;
    this.particles.spawn(p);
  }

  /** Dirt, powder or moondust thrown up behind a wheel. */
  private dirt(at: THREE.Vector3, ink: Rgb): void {
    const f = this.frame;
    const r = this.rand;
    const p = this.particles.fresh();
    p.x = at.x + f.up.x * 0.08;
    p.y = at.y + f.up.y * 0.08;
    p.z = at.z + f.up.z * 0.08;
    p.vx = f.velocity.x * 0.35 - f.forward.x * (1 + 2 * r()) + f.up.x * (0.6 + 1.2 * r()) + (r() - 0.5) * 1.2;
    p.vy = f.velocity.y * 0.35 - f.forward.y * (1 + 2 * r()) + f.up.y * (0.6 + 1.2 * r()) + (r() - 0.5) * 1.2;
    p.vz = f.velocity.z * 0.35 - f.forward.z * (1 + 2 * r()) + f.up.z * (0.6 + 1.2 * r()) + (r() - 0.5) * 1.2;
    p.look = LOOK.puff;
    p.size0 = 0.08 + 0.05 * r();
    p.size1 = 0.3 + 0.16 * r();
    p.life = 0.5 + 0.4 * r();
    p.r = ink[0];
    p.g = ink[1];
    p.b = ink[2];
    p.a = 0.5;
    p.gravity = 0.6;
    p.drag = 3.3;
    this.particles.spawn(p);
  }

  /** A flash of light that goes along with the car. */
  private flash(at: THREE.Vector3, ink: Rgb, size: number, life: number): void {
    const f = this.frame;
    const p = this.particles.fresh();
    p.x = at.x;
    p.y = at.y;
    p.z = at.z;
    p.vx = f.velocity.x;
    p.vy = f.velocity.y;
    p.vz = f.velocity.z;
    p.look = LOOK.glow;
    p.size0 = size;
    p.size1 = size * 1.4;
    p.life = life;
    p.r = ink[0];
    p.g = ink[1];
    p.b = ink[2];
    this.particles.spawn(p);
  }

  /** Motes hanging in the air ahead, streaking past at speed: the airflow made visible. */
  private motes(dt: number): void {
    const f = this.frame;
    const k = Math.min(1, Math.max(0, (f.speed - 20) / 20));
    const { owed } = this;
    if (k <= 0) {
      owed.mote = 0;
      return;
    }
    const r = this.rand;
    for (owed.mote += dt * (12 + 30 * k); owed.mote >= 1; owed.mote--) {
      const ahead = 6 + 18 * r();
      const side = (r() - 0.5) * 8;
      const vert = (r() - 0.5) * 6;
      const p = this.particles.fresh();
      p.x = f.position.x + f.velDir.x * ahead + f.leftDir.x * side + f.up.x * vert;
      p.y = f.position.y + f.velDir.y * ahead + f.leftDir.y * side + f.up.y * vert;
      p.z = f.position.z + f.velDir.z * ahead + f.leftDir.z * side + f.up.z * vert;
      // It hangs, and streaks along the apparent motion: the air rushes past the hero.
      p.vx = -f.velocity.x;
      p.vy = -f.velocity.y;
      p.vz = -f.velocity.z;
      p.drag = -1;
      p.stretch = 0.012;
      p.look = LOOK.spark;
      p.size0 = p.size1 = 0.018;
      p.life = 0.7;
      p.a = 0.3 * k;
      this.particles.spawn(p);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Where things are

  private get standHeight(): number {
    return this.options.hero?.standHeight ?? DEFAULT_STAND_HEIGHT;
  }

  private bodyPoint(out: THREE.Vector3): THREE.Vector3 {
    const h = this.options.hero;
    if (h) return h.bodyPoint(out);
    return out.copy(this.frame.position);
  }

  private groundPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.frame.position).addScaledVector(this.frame.normal, -this.standHeight);
  }

  /** A foot, or a wheel's contact patch (the rear pair unless `rear` is false). */
  private footPoint(foot: Hand, out: THREE.Vector3, rear = true): THREE.Vector3 {
    const h = this.options.hero;
    if (h) return h.wheelPoint(foot, rear, out);
    return this.groundPoint(out);
  }

  /** The exhaust's mouth and the way it blows (the back of the body without a car). */
  private exhaust(point: THREE.Vector3, dir: THREE.Vector3): void {
    const h = this.options.hero;
    if (h?.exhaust) h.exhaust(point, dir);
    else {
      dir.copy(this.frame.forward).negate();
      point.copy(this.frame.position).addScaledVector(dir, 0.4);
    }
  }

  private handPoint(hand: Hand, out: THREE.Vector3): THREE.Vector3 {
    const h = this.options.hero;
    if (h) return h.gripPoint(hand, out);
    return out.copy(this.frame.position).addScaledVector(this.frame.up, 0.5);
  }
}

function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** Create the effects. Add `view.root` to the game group (planet-local metres). */
export function createEffectsView(options: EffectsOptions = {}): FxView {
  return new FxView(options);
}
