/**
 * Test scaffolding for the movement simulation: an open world (just the city ground's sphere), a
 * fixed anchor in place of the aim assist, and a Player wired to an event list.
 */
import * as THREE from 'three';
import type { GameEvent, Hand, TargetSnapshot } from '../../src/contracts/game';
import { newPlayerSnapshot } from '../../src/contracts/game';
import type { Vec3, WorldQuery } from '../../src/contracts/world';
import { Player, type TargetSource } from '../../src/sim/player';
import { type Tuning, tuningFor } from '../../src/sim/tuning';
import { GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { StaticWorldQuery, sphereGround } from '../../src/world/physics/staticWorld';
import { buildPlaceholderWorld, type PlaceholderWorld } from '../../src/world/placeholder';

export const DT = 1 / 120;

/** Nothing but the city ground: lines attach to whatever point a test names. */
export function openWorld(colliders: THREE.BufferGeometry[] = []): WorldQuery {
  return new StaticWorldQuery({ colliders, anchors: [], ground: sphereGround(GROUND_RADIUS), groundSphereRadius: GROUND_RADIUS });
}

let placeholder: PlaceholderWorld | null = null;
/** The stand-in city (built once per test file). */
export function standIn(): PlaceholderWorld {
  placeholder ??= buildPlaceholderWorld(1);
  return placeholder;
}

/** A target source that offers the same anchor to both hands (or none). */
export class FixedTargets implements TargetSource {
  readonly left: TargetSnapshot = newPlayerSnapshot().targetLeft;
  readonly right: TargetSnapshot = newPlayerSnapshot().targetRight;
  set(hand: Hand, point: Vec3 | null): void {
    const t = hand === 'left' ? this.left : this.right;
    t.valid = point !== null;
    if (point) {
      t.point.x = point.x;
      t.point.y = point.y;
      t.point.z = point.z;
      t.normal.x = point.x / Math.hypot(point.x, point.y, point.z);
      t.normal.y = point.y / Math.hypot(point.x, point.y, point.z);
      t.normal.z = point.z / Math.hypot(point.x, point.y, point.z);
    }
    t.kind = 'surface';
    t.objectId = 1;
  }
  target(hand: Hand): TargetSnapshot {
    return hand === 'left' ? this.left : this.right;
  }
  refresh(hand: Hand): TargetSnapshot {
    return this.target(hand);
  }
}

export interface Rig {
  player: Player;
  targets: FixedTargets;
  events: GameEvent[];
  tuning: Tuning;
}

export function makePlayer(world: WorldQuery = openWorld(), tune: Partial<Tuning> = {}): Rig {
  const tuning = { ...tuningFor('standard'), ...tune };
  const targets = new FixedTargets();
  const events: GameEvent[] = [];
  const player = new Player(world, tuning, targets, (e) => events.push(e));
  return { player, targets, events, tuning };
}

/** Chart (x, h, z) → planet-local metres. */
export function at(x: number, h: number, z: number): THREE.Vector3 {
  return chartToLocal(x, h, z, new THREE.Vector3());
}

/** The chart's east, south and up at (x, z) as planet-local unit vectors. */
export function axes(x: number, z: number): { east: THREE.Vector3; south: THREE.Vector3; up: THREE.Vector3 } {
  const f = frameAt(x, z, newFrame());
  return {
    east: new THREE.Vector3(f.east.x, f.east.y, f.east.z),
    south: new THREE.Vector3(f.south.x, f.south.y, f.south.z),
    up: new THREE.Vector3(f.up.x, f.up.y, f.up.z),
  };
}

/** A house in the chart, as a collider: from (x0, z0) to (x1, z1), h0 to h1 metres up. (No longer than 40 m or so: its floor is flat, and the planet is not.) */
export function chartBox(x0: number, x1: number, h0: number, h1: number, z0: number, z1: number, id = 7): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const c = at(p.getX(i) > 0 ? x1 : x0, p.getY(i) > 0 ? h1 : h0, p.getZ(i) > 0 ? z1 : z0);
    p.setXYZ(i, c.x, c.y, c.z);
  }
  // (Flat faces again, now that the corners have moved.)
  const out = g.toNonIndexed();
  out.computeVertexNormals();
  out.setAttribute('objectId', new THREE.Float32BufferAttribute(new Float32Array(out.getAttribute('position').count).fill(id), 1));
  return out;
}

/** Kinetic plus gravitational potential energy per kilogram (gravity has constant magnitude). */
export function energy(p: Vec3, v: Vec3, g: number): number {
  return 0.5 * (v.x * v.x + v.y * v.y + v.z * v.z) + g * Math.hypot(p.x, p.y, p.z);
}

export function setVelocity(player: Player, v: THREE.Vector3): void {
  player.v.x = v.x;
  player.v.y = v.y;
  player.v.z = v.z;
}
