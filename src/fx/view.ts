/**
 * `EffectsView` (contracts/systems.ts): anchor markers, speed lines, the flow trail, the release
 * ring, dust, spray, sparks and air motes (DESIGN §14), all toned down by `Settings.reduceMotion`.
 * Four draw calls at most. See src/character/index.ts for how the app drives it.
 *
 * Effects at the hero's hands and feet come from the `HeroView` when one is linked
 * (`createEffectsView({ hero })`); without one they fall back to the centre of mass and the ground
 * below it.
 */
import * as THREE from 'three';
import type { EffectsView } from '../contracts/systems';
import type { GameEvent, Hand, PlayerSnapshot, Settings } from '../contracts/game';
import { DEFAULT_SETTINGS } from '../contracts/game';
import { FrameState } from '../character/frame';
import { HERO_COLORS } from '../character/model';
import { DEFAULT_STAND_HEIGHT } from '../character/pose';
import { type HeroView, isTeleport } from '../character/view';
import { GlowEffects } from './glow';
import { AnchorMarkers } from './markers';
import { Particles, type Spawn } from './particles';
import { linearRgb } from './ribbon';
import { SpeedLines } from './speedlines';

export interface EffectsOptions {
  /** The hero, for effects at the hands and feet. Without it they come from the centre of mass. */
  hero?: HeroView;
  /** Seed for the effects' own randomness (deterministic replays). */
  seed?: number;
}

const DUST = linearRgb(0xcfc4b0);
const SPRAY = linearRgb(0xe6f7ff);
const PUFF = linearRgb(0xb9bec9);
const HAND = { left: linearRgb(HERO_COLORS.left), right: linearRgb(HERO_COLORS.right) };

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tA = new THREE.Vector3();
const tB = new THREE.Vector3();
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
  private lastPos = new THREE.Vector3();
  private first = true;

  constructor(readonly options: EffectsOptions = {}) {
    this.root.name = 'effects';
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
    this.particles.update(dt);
  }

  onEvent(e: GameEvent): void {
    const f = this.frame;
    switch (e.type) {
      case 'landed': {
        // A ring of small puffs round the feet, wider and quicker for harder landings.
        const n = Math.round(Math.min(16, 6 + e.impact * 0.45));
        this.dust(this.groundPoint(tA), f.normal, n, Math.min(1.4, 0.5 + e.impact / 22));
        if (e.surface === 'water') this.splash(this.groundPoint(tA), 18);
        break;
      }
      case 'footstep':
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
    return this.options.hero?.solver.standHeight ?? DEFAULT_STAND_HEIGHT;
  }

  private bodyPoint(out: THREE.Vector3): THREE.Vector3 {
    const h = this.options.hero;
    if (h) return out.copy(h.solver.wp[1]); // spine1: the middle of the body
    return out.copy(this.frame.position);
  }

  private groundPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.frame.position).addScaledVector(this.frame.normal, -this.standHeight);
  }

  private footPoint(foot: Hand, out: THREE.Vector3): THREE.Vector3 {
    const h = this.options.hero;
    if (h) return h.footPoint(foot, out);
    return this.groundPoint(out);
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
