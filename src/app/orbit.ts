/**
 * A camera on a string round the car, for when the world holds still: photo mode, where the player
 * moves it, and the garage's stand, which turns by itself. Planet-local metres.
 */
import { Vector3 } from 'three';
import type { PlayerSnapshot } from '../contracts/game';
import type { WorldQuery } from '../contracts/world';
import { newRayHit } from '../contracts/world';
import type { CameraPose } from './runtime';

export interface OrbitLimits {
  /** Nearest and farthest (m). */
  near: number;
  far: number;
}

const HALF_PI = Math.PI / 2;

export class Orbit {
  /** Round the car (rad, 0 straight in front of it), up from the horizon (rad), how far (m). */
  yaw = 0.6;
  pitch = 0.16;
  distance = 7;
  /** What is looked at, off the car's middle: to the right, up (m). */
  panX = 0;
  panY = 0.35;
  /** Turned about the line of sight (rad). */
  roll = 0;
  fov = 50;
  /** The picture moved sideways, as a fraction of its width. */
  shift = 0;
  private readonly hit = newRayHit();
  private readonly up = new Vector3();
  private readonly ahead = new Vector3();
  private readonly side = new Vector3();
  private readonly out = new Vector3();
  private readonly right = new Vector3();

  constructor(
    private readonly query: WorldQuery | null,
    private readonly limits: OrbitLimits = { near: 2.6, far: 60 },
  ) {}

  /** Start from where a camera is now, so that nothing jumps. */
  from(s: PlayerSnapshot, pose: CameraPose): void {
    this.frame(s);
    const d = this.out.set(pose.position.x - s.position.x, pose.position.y - s.position.y, pose.position.z - s.position.z);
    const h = d.dot(this.up);
    const flat = Math.hypot(d.dot(this.ahead), d.dot(this.side));
    this.yaw = Math.atan2(d.dot(this.side), d.dot(this.ahead));
    this.pitch = Math.atan2(h - this.panY, flat);
    this.distance = Math.max(this.limits.near, Math.min(this.limits.far, d.length()));
  }

  /** Dragged by CSS pixels; pinched by a factor. */
  drag(dx: number, dy: number, pan: boolean, zoom: number): void {
    if (pan) {
      const k = this.distance * 0.0016;
      this.panX = Math.max(-12, Math.min(12, this.panX - dx * k));
      this.panY = Math.max(-3, Math.min(12, this.panY + dy * k));
    } else {
      this.yaw += dx * 0.006;
      this.pitch = Math.max(-0.35, Math.min(HALF_PI * 0.96, this.pitch + dy * 0.005));
    }
    if (zoom > 0 && zoom !== 1) this.distance = Math.max(this.limits.near, Math.min(this.limits.far, this.distance / zoom));
  }

  pose(s: PlayerSnapshot, out: CameraPose): CameraPose {
    this.frame(s);
    const c = Math.cos(this.pitch);
    const to = this.out
      .copy(this.ahead).multiplyScalar(Math.cos(this.yaw) * c)
      .addScaledVector(this.side, Math.sin(this.yaw) * c)
      .addScaledVector(this.up, Math.sin(this.pitch));
    this.right.crossVectors(this.up, to).normalize();
    out.target.set(s.position.x, s.position.y, s.position.z).addScaledVector(this.up, this.panY).addScaledVector(this.right, this.panX);
    // Not through a wall: the string is as long as there is room for.
    let d = this.distance;
    if (this.query?.raycast(out.target, to, d + 0.4, this.hit)) d = Math.max(0.6, this.hit.distance - 0.4);
    out.position.copy(out.target).addScaledVector(to, d);
    out.up.copy(this.up);
    if (this.roll !== 0) out.up.applyAxisAngle(to, this.roll);
    out.fov = this.fov;
    out.shift = this.shift;
    return out;
  }

  private frame(s: PlayerSnapshot): void {
    this.up.set(s.position.x, s.position.y, s.position.z).normalize();
    this.ahead.set(s.heading.x, s.heading.y, s.heading.z).addScaledVector(this.up, -this.up.dot(s.heading as Vector3));
    if (this.ahead.lengthSq() < 1e-6) this.ahead.set(1, 0, 0).addScaledVector(this.up, -this.up.x);
    this.ahead.normalize();
    this.side.crossVectors(this.ahead, this.up);
  }
}
