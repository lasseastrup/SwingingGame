/**
 * What a trail is like, shown on a car that is standing still: the same things the road gets
 * (fx/trails.ts), put out behind it as if somebody had a fan going, which in this garage they would.
 */
import * as THREE from 'three';
import type { CarView } from '../character/carView';
import type { TrailId } from '../contracts/cosmetics';
import { mulberry32 } from '../core/rng';
import { Thrower } from '../fx/bursts';
import { GlowEffects, type RibbonFrame } from '../fx/glow';
import { Particles } from '../fx/particles';
import { TRAILS } from '../fx/trails';

/** As if it were going this fast (m/s): how much comes out, and how the ribbon streams. */
const SPEED = 7;
/** The draught that takes the things away behind it, before they are light enough to mind the air. */
const FAN = 24;

export class StudioTrail {
  readonly root = new THREE.Group();
  /** 0 … 1: how much of it is let out. */
  much = 0;
  private readonly particles = new Particles();
  private readonly glow = new GlowEffects();
  private readonly thrower: Thrower;
  private readonly owed = [0, 0, 0];
  private shown = 0;
  /** The ribbon hangs in air that goes by: where the air has got to. */
  private readonly air = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly frame: RibbonFrame = {
    body: new THREE.Vector3(), left: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), hands: [new THREE.Vector3(), new THREE.Vector3()],
    handStrength: [0, 0], tint: 0, flowLevel: 0, rainbow: 0, gain: 0.95,
  };

  constructor() {
    this.root.name = 'trail';
    this.particles.onSet(new THREE.Color(2, 1.75, 1.4), new THREE.Color(0.62, 0.58, 0.56), new THREE.Vector3(0.5, 0.78, 0.37).normalize());
    this.particles.nearFade.set(0.5, 1.3);
    this.thrower = new Thrower(this.particles, mulberry32(0x7a11));
    this.thrower.flat = true;
    this.root.add(this.particles.mesh, this.glow.batch.mesh);
  }

  clear(): void {
    this.particles.clear();
    this.glow.reset();
    this.shown = 0;
  }

  update(dt: number, hero: CarView, id: TrailId): void {
    const { thrower, at, ahead, air, frame } = this;
    const trail = TRAILS[id];
    this.shown += ((trail ? this.much : 0) - this.shown) * Math.min(1, dt * 3);
    hero.root.updateWorldMatrix(true, false);
    hero.bodyPoint(at).applyMatrix4(hero.root.matrixWorld);
    ahead.copy(hero.pose.forward).transformDirection(hero.root.matrixWorld);
    ahead.y = 0;
    ahead.normalize();
    thrower.velocity.copy(ahead).multiplyScalar(-FAN);
    if (trail && this.shown > 0.05) {
      at.addScaledVector(ahead, -1.25);
      for (let i = 0; i < trail.each.length; i++) {
        const s = trail.each[i];
        for (this.owed[i] += dt * SPEED * s.perMetre * this.shown; this.owed[i] >= 1; this.owed[i]--) thrower.throw(s.recipe, at, UP, 1);
      }
      at.addScaledVector(ahead, 1.25);
    }
    air.addScaledVector(ahead, dt * SPEED);
    frame.body.copy(at).add(air);
    frame.left.set(ahead.z, 0, -ahead.x);
    frame.rainbow = id === 'rainbow' ? this.shown : 0;
    this.glow.batch.mesh.position.copy(air).negate();
    this.glow.update(frame, dt);
    this.particles.update(dt);
  }

  dispose(): void {
    this.particles.dispose();
    this.glow.dispose();
    this.root.removeFromParent();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
