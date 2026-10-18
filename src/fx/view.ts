/**
 * `EffectsView` (contracts/systems.ts): anchor markers, speed lines, the flow trail, the release
 * ring, dust, spray, sparks and air motes (DESIGN §14), and the car's: drift sparks from the rear
 * wheels in the mini-turbo's colour, tyre smoke, boost flames from the exhaust, dust off dirt and
 * grass. All toned down by `Settings.reduceMotion`; four draw calls at most. See
 * src/character/index.ts for how the app drives it.
 *
 * Effects at the wheels, the hands and the exhaust come from the posed hero when one is linked
 * (`createEffectsView({ hero })`, any `HeroPoints`: the car, or the old biped); without one they
 * fall back to the centre of mass and the ground below it.
 */
import * as THREE from 'three';
import type { EffectsView } from '../contracts/systems';
import type { GameEvent, Hand, PlayerSnapshot, Settings } from '../contracts/game';
import { DEFAULT_SETTINGS } from '../contracts/game';
import { FrameState, isTeleport } from '../character/frame';
import { HERO_COLORS } from '../character/model';
import { DEFAULT_STAND_HEIGHT } from '../character/pose';
import { GlowEffects } from './glow';
import { AnchorMarkers } from './markers';
import { Particles, type Spawn } from './particles';
import type { HeroPoints } from './points';
import { linearRgb } from './ribbon';
import { SpeedLines } from './speedlines';

export interface EffectsOptions {
  /** The posed hero, for effects at its wheels, hands and exhaust. Without it they come from the centre of mass. */
  hero?: HeroPoints;
  /** Seed for the effects' own randomness (deterministic replays). */
  seed?: number;
}

const DUST = linearRgb(0xcfc4b0);
const SPRAY = linearRgb(0xe6f7ff);
const PUFF = linearRgb(0xb9bec9);
const HAND = { left: linearRgb(HERO_COLORS.left), right: linearRgb(HERO_COLORS.right) };
const SMOKE = linearRgb(0xdcdde2);
const DIRT = linearRgb(0xb49a74);
/**
 * Drift sparks by mini-turbo charge: small white-gold ones before it charges, then blue, orange,
 * purple (Mario Kart's order). Brighter than white on purpose: they are lights, and bloom picks
 * them up; without bloom the brightest channel clips and the hue still reads.
 */
const SPARK: ReadonlyArray<readonly [number, number, number]> = [scaled(0xfff0c4, 1.1), scaled(0x3d8bff, 1.5), scaled(0xff7414, 1.5), scaled(0xd04dff, 1.5)];
const FLAME_HOT = scaled(0xfff0a0, 1.5);
const FLAME = scaled(0xff6410, 1.5);

function scaled(hex: number, k: number): [number, number, number] {
  const c = linearRgb(hex);
  return [c[0] * k, c[1] * k, c[2] * k];
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tA = new THREE.Vector3();
const tB = new THREE.Vector3();
const tC = new THREE.Vector3();
const tD = new THREE.Vector3();
const worldDir = new THREE.Vector3();
const camLocal = new THREE.Vector3();
const rootInverse = new THREE.Matrix4();
const spawn: Spawn = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size0: 0, size1: 0, life: 1, r: 1, g: 1, b: 1, a: 1, gravity: 0, drag: 0, stretch: 0 };

export class FxView implements EffectsView {
  readonly root = new THREE.Group();
  readonly frame = new FrameState();
  readonly markers = new AnchorMarkers();
  readonly speedLines = new SpeedLines();
  readonly particles = new Particles();
  readonly glow = new GlowEffects();
  settings: Settings = { ...DEFAULT_SETTINGS };
  private rand: () => number;
  private moteAcc = 0;
  private wallAcc = 0;
  private sparkAcc = 0;
  private glowAcc = 0;
  private smokeAcc = 0;
  private flameAcc = 0;
  private dirtAcc = 0;
  private sprayAcc = 0;
  /** A car (it has an exhaust): its wheels kick things up continuously rather than per footstep. */
  private readonly car: boolean;
  private lastPos = new THREE.Vector3();
  private first = true;

  constructor(readonly options: EffectsOptions = {}) {
    this.root.name = 'effects';
    this.car = typeof options.hero?.exhaust === 'function';
    this.root.add(this.glow.batch.mesh, this.particles.mesh, this.markers.mesh, this.speedLines.mesh);
    let s = (options.seed ?? 0x5eed) >>> 0;
    this.rand = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number, camera: THREE.PerspectiveCamera): void {
    const f = this.frame.set(prev, next, alpha);
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    // Teleports clear the trail and the particles rather than smearing them across the city.
    if (this.first || isTeleport(f.position, this.lastPos, f.speed, dt)) {
      this.glow.reset();
      this.particles.clear();
    }
    this.first = false;
    this.lastPos.copy(f.position);
    const reduce = this.settings.reduceMotion;

    // Anchor markers: hidden on an anchor its own hand is already on.
    const attL = f.left.active && f.left.phase === 'attached' ? f.left.anchor : null;
    const attR = f.right.active && f.right.phase === 'attached' ? f.right.anchor : null;
    this.markers.enabled = this.settings.anchorMarkers;
    this.markers.calm = reduce;
    this.markers.update(f.targetLeft, f.targetRight, attL, attR, dt);

    // Speed lines, toward where the velocity points on screen.
    this.root.updateWorldMatrix(true, false);
    worldDir.copy(f.velDir).transformDirection(this.root.matrixWorld);
    camera.updateMatrixWorld();
    this.speedLines.update(camera, worldDir, f.speed, f.flowLevel, reduce, dt);

    // Particles between the camera and the hero fade out before they reach the lens: from 45 % of
    // the way to the hero (gone) to 75 % (whole), so dust at the feet stays and a cloud the hero
    // has run out of never hangs in front of them.
    camLocal.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(rootInverse.copy(this.root.matrixWorld).invert());
    const toHero = camLocal.distanceTo(f.position);
    this.particles.nearFade.set(Math.max(0.3, 0.45 * toHero), Math.max(0.6, 0.75 * toHero));

    // Trail from the body, rings.
    this.glow.calm = reduce;
    this.glow.update(this.bodyPoint(tA), f.flowLevel, dt);

    // Continuous emitters.
    this.particles.density = reduce ? 0.5 : 1;
    if (!reduce) this.emitMotes(dt);
    if (f.mode === 'wallrun') {
      // Dust kicked off the wall a few times a second.
      this.wallAcc += dt * 9;
      while (this.wallAcc >= 1) {
        this.wallAcc -= 1;
        this.dust(this.footPoint(this.rand() < 0.5 ? 'left' : 'right', tB), f.normal, 2, 0.5);
      }
    } else this.wallAcc = 0;
    this.driving(dt, reduce);
    this.particles.update(dt);
  }

  onEvent(e: GameEvent): void {
    const f = this.frame;
    switch (e.type) {
      case 'landed': {
        // A ring of small puffs round the feet (or under each wheel), wider and quicker for harder landings.
        const n = Math.round(Math.min(16, 6 + e.impact * 0.45));
        const strength = Math.min(1.4, 0.5 + e.impact / 22);
        if (this.car) {
          for (let w = 0; w < 4; w++) this.dust(this.footPoint(w % 2 === 0 ? 'left' : 'right', tA, w >= 2), f.normal, Math.ceil(n / 4), strength);
        } else this.dust(this.groundPoint(tA), f.normal, n, strength);
        if (e.surface === 'water') this.splash(this.groundPoint(tA), 18);
        break;
      }
      case 'driftStart':
        // The tyres bite sideways: a puff of smoke off both rear wheels.
        for (const side of ['left', 'right'] as const) this.smoke(this.footPoint(side, tA), 3);
        break;
      case 'driftLevel':
        // The charge goes up a colour: a burst of the new colour off both rear wheels.
        for (const side of ['left', 'right'] as const) for (let i = 0; i < 6; i++) this.driftSpark(this.footPoint(side, tA), side, e.level, 1.4);
        break;
      case 'boost': {
        // A mini-turbo fires: a burst of flame and a ring of light at the exhaust.
        this.exhaust(tA, tB);
        for (let i = 0; i < 10 + 4 * e.level; i++) this.flame(tA, tB, 1.6);
        this.glow.ring(tC.copy(tA).addScaledVector(tB, 0.3), tB, 0.22);
        break;
      }
      case 'footstep':
        // A car's wheels are handled continuously (driving); footsteps are a biped's.
        if (this.car) break;
        if (f.mode === 'waterRun' || e.surface === 'water') this.splash(this.footPoint(e.foot, tA), 9);
        else if (f.mode === 'wallrun') this.dust(this.footPoint(e.foot, tA), f.normal, 2, 0.45);
        else if (e.speed > 10) this.dust(this.footPoint(e.foot, tA), f.normal, 1, 0.3);
        break;
      case 'wallrunStart':
        this.dust(this.bodyPoint(tA).addScaledVector(f.normal, -0.8), f.normal, 8, 0.8);
        break;
      case 'stumble':
        this.dust(this.bodyPoint(tA), f.forward, 6, 0.6);
        break;
      case 'waterEnter':
        this.splash(this.groundPoint(tA), 24);
        break;
      case 'lineAttached':
        this.sparks(tA.set(e.point.x, e.point.y, e.point.z), e.hand);
        break;
      case 'lineFizzled':
        this.puff(this.handPoint(e.hand, tA));
        break;
      case 'lineReleased':
        if (e.perfect) this.glow.ring(this.bodyPoint(tA), f.velDir, 1);
        break;
      case 'slingshotLaunched':
        this.glow.ring(this.bodyPoint(tA), f.velDir, 1.5);
        break;
      default:
        break;
    }
  }

  applySettings(s: Settings): void {
    this.settings = { ...s };
  }

  dispose(): void {
    this.markers.dispose();
    this.speedLines.dispose();
    this.particles.dispose();
    this.glow.dispose();
    this.root.removeFromParent();
  }

  // -------------------------------------------------------------------------------------------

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

  /**
   * `n` dust puffs spreading over the plane with normal `normal` from `at`: small, low and brief
   * (a puff at the feet grows from a hand's width to at most 0.7 m across and is gone within three
   * quarters of a second), carried a little along with the hero, so they read as dust kicked up
   * rather than a cloud left hanging in the camera's way.
   */
  private dust(at: THREE.Vector3, normal: THREE.Vector3, n: number, strength: number): void {
    const r = this.rand;
    const v = this.frame.velocity;
    tangentFrame(normal, tmp, tmp2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.6;
      const sp = (1.0 + 1.6 * r()) * strength;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const lift = 0.15 + 0.4 * r();
      spawn.x = at.x + (tmp.x * ca + tmp2.x * sa) * 0.15 + normal.x * 0.05;
      spawn.y = at.y + (tmp.y * ca + tmp2.y * sa) * 0.15 + normal.y * 0.05;
      spawn.z = at.z + (tmp.z * ca + tmp2.z * sa) * 0.15 + normal.z * 0.05;
      spawn.vx = (tmp.x * ca + tmp2.x * sa) * sp + normal.x * lift + v.x * 0.3;
      spawn.vy = (tmp.y * ca + tmp2.y * sa) * sp + normal.y * lift + v.y * 0.3;
      spawn.vz = (tmp.z * ca + tmp2.z * sa) * sp + normal.z * lift + v.z * 0.3;
      spawn.size0 = 0.07 + 0.05 * r();
      spawn.size1 = (0.2 + 0.14 * r()) * Math.min(1, 0.7 + strength * 0.4);
      spawn.life = 0.45 + 0.3 * r();
      spawn.r = DUST[0];
      spawn.g = DUST[1];
      spawn.b = DUST[2];
      spawn.a = 0.5;
      spawn.gravity = 0.4; // settles rather than billowing up round the hero
      spawn.drag = 4;
      spawn.stretch = 0;
      clearFixed();
      this.particles.spawn(spawn);
    }
  }

  /** Spray thrown up and back from a foot on water, plus a little mist. */
  private splash(at: THREE.Vector3, n: number): void {
    const f = this.frame;
    const r = this.rand;
    for (let i = 0; i < n; i++) {
      const up = 3 + 4 * r();
      const back = 1.5 + 3 * r();
      const side = (r() - 0.5) * 3;
      spawn.x = at.x;
      spawn.y = at.y;
      spawn.z = at.z;
      spawn.vx = f.up.x * up - f.forward.x * back + f.leftDir.x * side + f.velocity.x * 0.35;
      spawn.vy = f.up.y * up - f.forward.y * back + f.leftDir.y * side + f.velocity.y * 0.35;
      spawn.vz = f.up.z * up - f.forward.z * back + f.leftDir.z * side + f.velocity.z * 0.35;
      spawn.size0 = 0.045 + 0.04 * r();
      spawn.size1 = spawn.size0 * 0.6;
      spawn.life = 0.45 + 0.35 * r();
      spawn.r = SPRAY[0];
      spawn.g = SPRAY[1];
      spawn.b = SPRAY[2];
      spawn.a = 0.9;
      spawn.gravity = 18;
      spawn.drag = 0.6;
      spawn.stretch = 0.035;
      clearFixed();
      this.particles.spawn(spawn);
    }
    for (let i = 0; i < 2; i++) {
      spawn.x = at.x + f.up.x * 0.2;
      spawn.y = at.y + f.up.y * 0.2;
      spawn.z = at.z + f.up.z * 0.2;
      spawn.vx = f.up.x * 1.2 - f.forward.x;
      spawn.vy = f.up.y * 1.2 - f.forward.y;
      spawn.vz = f.up.z * 1.2 - f.forward.z;
      spawn.size0 = 0.25;
      spawn.size1 = 0.8;
      spawn.life = 0.6;
      spawn.a = 0.28;
      spawn.gravity = 0;
      spawn.drag = 2;
      spawn.stretch = 0;
      this.particles.spawn(spawn);
    }
  }

  /** Bright sparks bursting from where a line lands, in the hand's colour. */
  private sparks(at: THREE.Vector3, hand: Hand): void {
    const r = this.rand;
    const c = HAND[hand];
    // Out of the surface: toward the hero is a good enough normal here.
    tmp.subVectors(this.frame.position, at).normalize();
    for (let i = 0; i < 9; i++) {
      tmp2.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.6).add(tmp).normalize();
      const sp = 4 + 5 * r();
      spawn.x = at.x;
      spawn.y = at.y;
      spawn.z = at.z;
      spawn.vx = tmp2.x * sp;
      spawn.vy = tmp2.y * sp;
      spawn.vz = tmp2.z * sp;
      spawn.size0 = 0.11;
      spawn.size1 = 0.04;
      spawn.life = 0.35 + 0.25 * r();
      spawn.r = c[0];
      spawn.g = c[1];
      spawn.b = c[2];
      spawn.a = 1;
      spawn.gravity = 12;
      spawn.drag = 2;
      spawn.stretch = 0.05;
      clearFixed();
      this.particles.spawn(spawn);
    }
  }

  /** A small dry puff at the hand: the press found no anchor. */
  private puff(at: THREE.Vector3): void {
    const r = this.rand;
    for (let i = 0; i < 6; i++) {
      spawn.x = at.x;
      spawn.y = at.y;
      spawn.z = at.z;
      spawn.vx = (r() - 0.5) * 1.6 + this.frame.velocity.x * 0.8;
      spawn.vy = (r() - 0.5) * 1.6 + this.frame.velocity.y * 0.8;
      spawn.vz = (r() - 0.5) * 1.6 + this.frame.velocity.z * 0.8;
      spawn.size0 = 0.05;
      spawn.size1 = 0.22;
      spawn.life = 0.35;
      spawn.r = PUFF[0];
      spawn.g = PUFF[1];
      spawn.b = PUFF[2];
      spawn.a = 0.55;
      spawn.gravity = 0;
      spawn.drag = 4;
      spawn.stretch = 0;
      clearFixed();
      this.particles.spawn(spawn);
    }
  }

  /**
   * The car's continuous effects: sparks and smoke off the rear wheels in a drift, flames from the
   * exhaust while a boost lasts, dust off dirt and grass, spray on water.
   */
  private driving(dt: number, reduce: boolean): void {
    const f = this.frame;
    const onGround = f.inContact && f.mode !== 'wallrun';
    const r = this.rand;
    const drifting = onGround && Math.abs(f.drift) > 0.05;
    if (drifting) {
      const level = f.driftLevel;
      // Mario Kart style: a crackle of sparks and a glow at each rear wheel, the outside one more.
      this.sparkAcc += dt * (level > 0 ? 90 : 34) * (reduce ? 0.5 : 1);
      while (this.sparkAcc >= 1) {
        this.sparkAcc -= 1;
        const outside: Hand = f.drift > 0 ? 'right' : 'left';
        const side: Hand = r() < 0.65 ? outside : outside === 'left' ? 'right' : 'left';
        this.driftSpark(this.footPoint(side, tA), side, level, 1);
      }
      if (level > 0) {
        this.glowAcc += dt * 36;
        while (this.glowAcc >= 1) {
          this.glowAcc -= 1;
          const side: Hand = r() < 0.5 ? 'left' : 'right';
          this.driftGlow(this.footPoint(side, tA), side, level);
        }
      }
      this.smokeAcc += dt * 18 * (0.5 + Math.abs(f.drift)) * (reduce ? 0.5 : 1);
      while (this.smokeAcc >= 1) {
        this.smokeAcc -= 1;
        this.smoke(this.footPoint(r() < 0.5 ? 'left' : 'right', tA), 1);
      }
    } else {
      this.sparkAcc = 0;
      this.glowAcc = 0;
      this.smokeAcc = 0;
    }
    if (f.boost > 0) {
      this.flameAcc += dt * 70 * (reduce ? 0.5 : 1);
      if (this.flameAcc >= 1) this.exhaust(tC, tD);
      while (this.flameAcc >= 1) {
        this.flameAcc -= 1;
        this.flame(tC, tD, 1);
      }
    } else this.flameAcc = 0;
    if (onGround && f.surface === 'terrain' && f.horizontalSpeed > 3 && this.car) {
      this.dirtAcc += dt * (6 + f.horizontalSpeed * 1.2);
      while (this.dirtAcc >= 1) {
        this.dirtAcc -= 1;
        this.dirt(this.footPoint(r() < 0.5 ? 'left' : 'right', tA, r() < 0.7));
      }
    } else this.dirtAcc = 0;
    if (f.mode === 'waterRun' && this.car) {
      this.sprayAcc += dt * (8 + f.horizontalSpeed * 1.5);
      while (this.sprayAcc >= 1) {
        this.sprayAcc -= 1;
        this.splash(this.footPoint(r() < 0.5 ? 'left' : 'right', tA, r() < 0.75), 2);
      }
    } else this.sprayAcc = 0;
  }

  /** One drift spark off a rear wheel: thrown back, out and up, streaking, in the charge's colour. */
  private driftSpark(at: THREE.Vector3, side: Hand, level: number, power: number): void {
    const f = this.frame;
    const r = this.rand;
    const c = SPARK[Math.min(3, Math.max(0, level))];
    const out = side === 'left' ? 1 : -1;
    const back = (2.5 + 4.5 * r()) * power;
    const sideways = (0.8 + 2.2 * r()) * out * power;
    const up = (1.5 + 3.5 * r()) * power;
    spawn.x = at.x + f.up.x * 0.05;
    spawn.y = at.y + f.up.y * 0.05;
    spawn.z = at.z + f.up.z * 0.05;
    // The car's own velocity mostly carried: the sparks trail behind the wheel rather than hang.
    spawn.vx = f.velocity.x * 0.75 - f.forward.x * back + f.leftDir.x * sideways + f.up.x * up;
    spawn.vy = f.velocity.y * 0.75 - f.forward.y * back + f.leftDir.y * sideways + f.up.y * up;
    spawn.vz = f.velocity.z * 0.75 - f.forward.z * back + f.leftDir.z * sideways + f.up.z * up;
    spawn.size0 = level > 0 ? 0.08 : 0.05;
    spawn.size1 = 0.02;
    spawn.life = 0.18 + 0.22 * r();
    spawn.r = c[0];
    spawn.g = c[1];
    spawn.b = c[2];
    spawn.a = 1;
    spawn.gravity = 16;
    spawn.drag = 1.5;
    spawn.stretch = 0.028;
    clearFixed();
    this.particles.spawn(spawn);
  }

  /** A soft glow riding with a rear wheel in the charge's colour, the spark cluster's heart. */
  private driftGlow(at: THREE.Vector3, side: Hand, level: number): void {
    const f = this.frame;
    const r = this.rand;
    const c = SPARK[Math.min(3, Math.max(0, level))];
    // Behind and outside the tyre, where a chase camera sees it past the bumper.
    const out = (side === 'left' ? 0.15 : -0.15) + (r() - 0.5) * 0.15;
    const up = 0.1 + 0.15 * r();
    const back = 0.45 + 0.2 * r();
    spawn.x = at.x + f.up.x * up - f.forward.x * back + f.leftDir.x * out;
    spawn.y = at.y + f.up.y * up - f.forward.y * back + f.leftDir.y * out;
    spawn.z = at.z + f.up.z * up - f.forward.z * back + f.leftDir.z * out;
    spawn.vx = f.velocity.x + f.up.x * 0.8;
    spawn.vy = f.velocity.y + f.up.y * 0.8;
    spawn.vz = f.velocity.z + f.up.z * 0.8;
    spawn.size0 = 0.18 + 0.06 * level;
    spawn.size1 = 0.05;
    spawn.life = 0.09 + 0.06 * r();
    spawn.r = c[0];
    spawn.g = c[1];
    spawn.b = c[2];
    spawn.a = 0.75;
    spawn.gravity = 0;
    spawn.drag = 0;
    spawn.stretch = 0;
    clearFixed();
    this.particles.spawn(spawn);
  }

  /** Tyre smoke: slow, pale, growing puffs left behind the car. */
  private smoke(at: THREE.Vector3, n: number): void {
    const f = this.frame;
    const r = this.rand;
    for (let i = 0; i < n; i++) {
      spawn.x = at.x + f.up.x * 0.15;
      spawn.y = at.y + f.up.y * 0.15;
      spawn.z = at.z + f.up.z * 0.15;
      spawn.vx = f.velocity.x * 0.2 + f.up.x * (0.5 + r()) + (r() - 0.5) * 1.2;
      spawn.vy = f.velocity.y * 0.2 + f.up.y * (0.5 + r()) + (r() - 0.5) * 1.2;
      spawn.vz = f.velocity.z * 0.2 + f.up.z * (0.5 + r()) + (r() - 0.5) * 1.2;
      spawn.size0 = 0.12 + 0.06 * r();
      spawn.size1 = 0.45 + 0.2 * r();
      spawn.life = 0.45 + 0.3 * r();
      spawn.r = SMOKE[0];
      spawn.g = SMOKE[1];
      spawn.b = SMOKE[2];
      spawn.a = 0.24;
      spawn.gravity = -0.4;
      spawn.drag = 2.5;
      spawn.stretch = 0;
      clearFixed();
      this.particles.spawn(spawn);
    }
  }

  /** One tongue of a boost's flame from the exhaust, hot white-gold to orange. */
  private flame(at: THREE.Vector3, dir: THREE.Vector3, power: number): void {
    const f = this.frame;
    const r = this.rand;
    const sp = (4 + 5 * r()) * power;
    const j = 0.7 * power;
    spawn.x = at.x + dir.x * 0.05;
    spawn.y = at.y + dir.y * 0.05;
    spawn.z = at.z + dir.z * 0.05;
    spawn.vx = f.velocity.x + dir.x * sp + (r() - 0.5) * j;
    spawn.vy = f.velocity.y + dir.y * sp + (r() - 0.5) * j;
    spawn.vz = f.velocity.z + dir.z * sp + (r() - 0.5) * j;
    const hot = r();
    spawn.size0 = (0.15 + 0.08 * r()) * Math.min(1.4, power);
    spawn.size1 = 0.04;
    spawn.life = 0.12 + 0.1 * r();
    spawn.r = FLAME[0] + (FLAME_HOT[0] - FLAME[0]) * hot;
    spawn.g = FLAME[1] + (FLAME_HOT[1] - FLAME[1]) * hot;
    spawn.b = FLAME[2] + (FLAME_HOT[2] - FLAME[2]) * hot;
    spawn.a = 0.95;
    spawn.gravity = -1;
    spawn.drag = 3;
    spawn.stretch = 0.02;
    clearFixed();
    this.particles.spawn(spawn);
  }

  /** Dirt or grass thrown up behind a wheel. */
  private dirt(at: THREE.Vector3): void {
    const f = this.frame;
    const r = this.rand;
    spawn.x = at.x + f.up.x * 0.08;
    spawn.y = at.y + f.up.y * 0.08;
    spawn.z = at.z + f.up.z * 0.08;
    spawn.vx = f.velocity.x * 0.35 - f.forward.x * (1 + 2 * r()) + f.up.x * (0.6 + 1.2 * r()) + (r() - 0.5) * 1.2;
    spawn.vy = f.velocity.y * 0.35 - f.forward.y * (1 + 2 * r()) + f.up.y * (0.6 + 1.2 * r()) + (r() - 0.5) * 1.2;
    spawn.vz = f.velocity.z * 0.35 - f.forward.z * (1 + 2 * r()) + f.up.z * (0.6 + 1.2 * r()) + (r() - 0.5) * 1.2;
    spawn.size0 = 0.08 + 0.05 * r();
    spawn.size1 = 0.26 + 0.12 * r();
    spawn.life = 0.45 + 0.3 * r();
    spawn.r = DIRT[0];
    spawn.g = DIRT[1];
    spawn.b = DIRT[2];
    spawn.a = 0.45;
    spawn.gravity = 0.6;
    spawn.drag = 3.5;
    spawn.stretch = 0;
    clearFixed();
    this.particles.spawn(spawn);
  }

  /** Motes hanging in the air ahead, streaking past at speed: the airflow made visible. */
  private emitMotes(dt: number): void {
    const f = this.frame;
    const k = Math.min(1, Math.max(0, (f.speed - 20) / 20));
    if (k <= 0) {
      this.moteAcc = 0;
      return;
    }
    this.moteAcc += dt * (12 + 30 * k);
    const r = this.rand;
    while (this.moteAcc >= 1) {
      this.moteAcc -= 1;
      const ahead = 6 + 18 * r();
      const side = (r() - 0.5) * 8;
      const vert = (r() - 0.5) * 6;
      spawn.x = f.position.x + f.velDir.x * ahead + f.leftDir.x * side + f.up.x * vert;
      spawn.y = f.position.y + f.velDir.y * ahead + f.leftDir.y * side + f.up.y * vert;
      spawn.z = f.position.z + f.velDir.z * ahead + f.leftDir.z * side + f.up.z * vert;
      spawn.vx = spawn.vy = spawn.vz = 0;
      spawn.size0 = spawn.size1 = 0.02;
      spawn.life = 0.7;
      spawn.r = spawn.g = spawn.b = 1;
      spawn.a = 0.45 * k;
      spawn.gravity = 0;
      spawn.drag = 0;
      // Streak along the apparent motion (the air rushes past the hero).
      spawn.stretch = 0.012;
      spawn.sx = -f.velocity.x;
      spawn.sy = -f.velocity.y;
      spawn.sz = -f.velocity.z;
      this.particles.spawn(spawn);
    }
  }
}

function clearFixed(): void {
  spawn.sx = spawn.sy = spawn.sz = undefined;
}

/** Two unit vectors spanning the plane with normal `n`. */
function tangentFrame(n: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): void {
  a.set(1, 0, 0).addScaledVector(n, -n.x);
  if (a.lengthSq() < 1e-6) a.set(0, 1, 0).addScaledVector(n, -n.y);
  a.normalize();
  b.crossVectors(n, a);
}

/** Create the effects. Add `view.root` to the game group (planet-local metres). */
export function createEffectsView(options: EffectsOptions = {}): FxView {
  return new FxView(options);
}
