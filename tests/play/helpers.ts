/** A flat bit of street for the play layer: a hand-moved hero, and people, bins and vans that remember what happened to them. */
import type { GameEvent, Hand } from '../../src/contracts/game';
import { newPlayerSnapshot } from '../../src/contracts/game';
import type { BodyRegistry, CrowdSystem, HandTarget, PropSystem, TrafficSystem } from '../../src/contracts/life';
import type { Vec3, WorldQuery } from '../../src/contracts/world';
import { Play } from '../../src/play';
import { Bodies } from '../../src/world/bodies';
import type { Crowns } from '../../src/world/crowns';

export const v = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const FRAME = 1 / 60;

export interface Person {
  id: number;
  position: Vec3;
  up: boolean;
}

/** Up is +y, forward +x, right +z. The street is a plane; the planet is somewhere else. With `crowns` there are trees. */
export function street(crowns?: Crowns) {
  const current = newPlayerSnapshot();
  current.position = v(0, 1, 0);
  current.up = v(0, 1, 0);
  current.heading = v(1, 0, 0);
  current.supported = true;
  current.mode = 'running';
  const pushes: Vec3[] = [];
  const sim = {
    current,
    slapHeld: false,
    slaps: 0,
    towed: false,
    touches: [] as { id: number; how: 'bump' | 'crash' | 'land' | 'grab'; point: Vec3; impulse: Vec3 }[],
    touchCount: 0,
    arms: { left: true, right: true },
    tricksOn: true,
    towedTo: null as { hand: Hand; id: number; point: Vec3 } | null,
    push: (dv: Vec3) => void pushes.push({ ...dv }),
    setArms: (left: boolean, right: boolean) => void (sim.arms = { left, right }),
    setTricks: (on: boolean) => void (sim.tricksOn = on),
    tow: (hand: Hand, id: number, point: Vec3) => {
      sim.towedTo = { hand, id, point: { ...point } };
      sim.towed = true;
      return true;
    },
    addFlow: () => {},
    punch: () => {},
  };
  const people: Person[] = [];
  const fives: { id: number; speed: number }[] = [];
  const crowd = {
    hands(center: Vec3, radius: number, out: HandTarget[]): number {
      const near = people
        .filter((p) => p.up)
        .map((p) => ({ p, d: Math.hypot(p.position.x - center.x, p.position.y - center.y, p.position.z - center.z) }))
        .filter((x) => x.d <= radius)
        .sort((a, b) => a.d - b.d)
        .slice(0, out.length);
      near.forEach((x, i) => {
        out[i].id = x.p.id;
        out[i].who = null;
        Object.assign(out[i].position, x.p.position);
      });
      return near.length;
    },
    highFive(id: number, _dir: Vec3, speed: number) {
      fives.push({ id, speed });
      const p = people.find((x) => x.id === id);
      if (p) p.up = false;
    },
    dodge: () => 0,
    react: () => {},
  } as unknown as CrowdSystem;
  const loose: { position: Vec3; gone: boolean }[] = [];
  const strikes: { velocity: Vec3; slapped: boolean }[] = [];
  const events: GameEvent[] = [];
  const props = {
    nearest(center: Vec3, radius: number, out: Vec3): boolean {
      let best = radius;
      let found = false;
      for (const p of loose) {
        if (p.gone) continue;
        const d = Math.hypot(p.position.x - center.x, p.position.y - center.y, p.position.z - center.z);
        if (d > best) continue;
        best = d;
        found = true;
        Object.assign(out, p.position);
      }
      return found;
    },
    strike(center: Vec3, radius: number, velocity: Vec3, slapped: boolean): number {
      let n = 0;
      for (const p of loose) {
        if (p.gone || Math.hypot(p.position.x - center.x, p.position.y - center.y, p.position.z - center.z) > radius + 0.5) continue;
        p.gone = true;
        n++;
        strikes.push({ velocity: { ...velocity }, slapped });
        queue.push({ type: 'propHit', prop: 'bin', position: { ...p.position }, speed: 10, slapped });
      }
      return n;
    },
  } as unknown as PropSystem;
  const bodies: BodyRegistry = new Bodies();
  const walls: { z: number }[] = [];
  const query = {
    raycast(o: Vec3, d: Vec3, max: number, out: { point: Vec3; normal: Vec3; distance: number; surface: string }) {
      for (const w of walls) {
        if (Math.abs(d.z) < 0.5) continue;
        const t = (w.z - o.z) / d.z;
        if (t < 0 || t > max) continue;
        out.distance = t;
        Object.assign(out.point, { x: o.x + d.x * t, y: o.y + d.y * t, z: w.z });
        Object.assign(out.normal, { x: 0, y: 0, z: -Math.sign(d.z) });
        out.surface = 'wall';
        return true;
      }
      return false;
    },
  } as unknown as WorldQuery;
  const queue: GameEvent[] = [];
  const play = new Play({ query, bodies, crowd, props, traffic: {} as TrafficSystem, crowns, emit: (e) => queue.push(e) }, sim);

  /** One frame at `dt`: the hero moves by its velocity, the play layer runs, the events go round. */
  function frame(dt = FRAME): void {
    const p = current.position;
    p.x += current.velocity.x * dt;
    p.y += current.velocity.y * dt;
    p.z += current.velocity.z * dt;
    current.time += dt;
    play.update(dt);
    sim.touchCount = 0;
    for (let i = 0; i < queue.length; i++) {
      events.push(queue[i]);
      play.onEvent(queue[i]);
    }
    queue.length = 0;
  }
  return {
    sim, current, play, people, fives, loose, strikes, bodies, events, walls, pushes, frame,
    drive(speed: number) {
      current.velocity = v(speed, 0, 0);
      current.speed = Math.abs(speed);
    },
    run(seconds: number, each?: () => void) {
      for (let i = 0; i < Math.round(seconds / FRAME); i++) {
        frame();
        each?.();
      }
    },
    press() {
      sim.slapHeld = true;
      sim.slaps++;
    },
    release() {
      sim.slapHeld = false;
      sim.towed = false;
    },
    of: <T extends GameEvent['type']>(type: T) => events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type),
  };
}
