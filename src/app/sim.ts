/**
 * The movement simulation and its camera rig (workstream D) behind the shell's `SimRuntime`.
 *
 * **Game time.** The simulation runs on a game clock that advances by each played frame's `dt`,
 * not on the wall clock: pauses cost nothing, and a frame the shell clamps (a hitch, a slow
 * software renderer) slows the game down rather than skipping it. Input events carry wall-clock
 * stamps (when the finger touched or left the glass, DESIGN §2.2); each is placed in this frame's
 * slice of game time by how long before the frame it happened, kept in order, so a release is
 * still judged at the moment it happened whenever frames run at their natural pace.
 */
import * as THREE from 'three';
import type { GameEvent, InputEvent, InputFrame, PlayerSnapshot, Settings } from '../contracts/game';
import { newInputFrame } from '../contracts/game';
import type { Vec3, WorldQuery } from '../contracts/world';
import { CameraRig, Simulation } from '../sim/index';
import type { CameraPose, SimRuntime } from './runtime';

const NO_EVENTS: readonly GameEvent[] = [];

export class SimAdapter implements SimRuntime {
  readonly sim: Simulation;
  readonly rig: CameraRig;
  private clockMs = 0;
  private lastEventMs = 0;
  private readonly mapped: InputFrame = newInputFrame();
  private readonly pool: InputEvent[] = [];

  constructor(
    query: WorldQuery,
    readonly spawn: { position: Vec3; heading: Vec3 },
    settings: Settings,
  ) {
    this.sim = new Simulation(query, { assist: settings.assist, spawn });
    this.rig = new CameraRig(query);
    this.rig.applySettings(settings);
    this.rig.reset(this.sim.snapshot);
  }

  get prev(): PlayerSnapshot {
    return this.sim.previous;
  }

  get current(): PlayerSnapshot {
    return this.sim.snapshot;
  }

  get alpha(): number {
    return this.sim.alpha;
  }

  get events(): readonly GameEvent[] {
    return this.sim.events;
  }

  get time(): number {
    return this.sim.time;
  }

  advance(input: InputFrame, dt: number, nowMs: number): void {
    const start = this.clockMs;
    this.clockMs += dt * 1000;
    const m = this.mapped;
    m.left.down = input.left.down;
    m.right.down = input.right.down;
    m.pause = input.pause;
    m.events.length = 0;
    for (let i = 0; i < input.events.length; i++) {
      const e = input.events[i];
      let t = this.clockMs - Math.max(0, nowMs - e.time);
      t = Math.min(this.clockMs, Math.max(t, start, this.lastEventMs));
      this.lastEventMs = t;
      const out = this.pool[i] ?? (this.pool[i] = { hand: 'left', kind: 'press', time: 0 });
      out.hand = e.hand;
      out.kind = e.kind;
      out.time = t;
      m.events.push(out);
    }
    this.sim.update(m, this.clockMs);
    this.rig.update(dt, this.sim.previous, this.sim.snapshot, this.sim.alpha, this.sim.events);
  }

  idle(dt: number): void {
    this.rig.update(dt, this.sim.previous, this.sim.snapshot, this.sim.alpha, NO_EVENTS);
  }

  cameraPose(out: CameraPose): CameraPose {
    const p = this.rig.pose;
    out.position.set(p.position.x, p.position.y, p.position.z);
    out.target.set(p.target.x, p.target.y, p.target.z);
    out.up.set(p.up.x, p.up.y, p.up.z);
    out.fov = p.fov;
    out.shift = 0;
    return out;
  }

  reset(): void {
    this.teleport(this.spawn.position, this.spawn.heading);
  }

  teleport(position: Vec3, heading: Vec3): void {
    this.sim.spawn(position, heading);
    this.rig.reset(this.sim.snapshot);
  }

  applySettings(s: Settings): void {
    this.sim.applySettings(s);
    this.rig.applySettings(s);
  }
}

/** A fresh pose (planet-local metres). */
export function newPose(): CameraPose {
  return { position: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: 60, shift: 0 };
}
