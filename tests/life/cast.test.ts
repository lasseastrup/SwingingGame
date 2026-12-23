/** The named cast as the story uses them: carried along, sent over the roofs, hung in a chain, met with a glove. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor, ActorGesture, ActorOptions, CastId } from '../../src/contracts/story';
import type { LifeContext } from '../../src/contracts/life';
import type { Vec3, WorldQuery } from '../../src/contracts/world';
import { createCast, type Cast } from '../../src/life/cast';
import type { Player } from '../../src/life/cast/player';
import { LOOK_TEXELS } from '../../src/life/cast/puppet/layout';
import { newLifeFocus } from '../../src/life/index';

const R = 700;
const FPS = 60;
const PEOPLE: CastId[] = ['pip', 'nana', 'mayor', 'norm', 'perigee', 'olive', 'bo', 'person'];
const ALL: CastId[] = [...PEOPLE, 'legs', 'cat', 'cow'];
const DOES: ActorGesture[] = [
  'idle', 'talk', 'wave', 'highFive', 'cheer', 'clap', 'point', 'shrug', 'facepalm', 'panic', 'jump', 'think', 'bow', 'dance',
  'handsOnHips', 'write', 'phone', 'holdSign', 'sit', 'float', 'lookUp', 'faint', 'hug', 'knit', 'hang',
];

let cast: Cast;
const focus = newLifeFocus();
/** A point `s` metres along from the pole and `up` metres above the ground, on the great circle towards +z. */
const on = (s: number, up = 0, side = 0): Vec3 => {
  const a = s / R, b = side / R, r = R + up;
  return { x: r * Math.sin(b), y: r * Math.cos(a) * Math.cos(b), z: r * Math.sin(a) * Math.cos(b) };
};
const ahead: Vec3 = { x: 0, y: 0, z: 1 };
const at = (a: Actor) => a.position({ x: 0, y: 0, z: 0 });
const apart = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const height = (p: Vec3) => Math.hypot(p.x, p.y, p.z) - R;
const player = (a: Actor) => a as Player;

function hire(who: CastId, o: ActorOptions = {}, p = on(0)): Actor {
  const a = cast.create(who, o);
  a.place(p, ahead);
  return a;
}
function tick(seconds: number, each?: (t: number) => void): void {
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    each?.(i / FPS);
    cast.update(1 / FPS, focus);
  }
}

/** Roofs: flat stretches of the way, each at a height; nothing in between but the street a long way below. */
function roofs(list: readonly (readonly [from: number, to: number, high: number])[]): WorldQuery {
  return {
    raycast(from: Vec3, d: Vec3, far: number, hit: { point: Vec3; normal: Vec3; distance: number }) {
      const top = Math.hypot(from.x, from.y, from.z);
      const s = Math.atan2(from.z, from.y) * R;
      const roof = list.find(([a, b]) => s >= a && s <= b);
      const r = R + (roof && R + roof[2] <= top ? roof[2] : 0);
      if (top - r > far || top < r) return false;
      hit.distance = top - r;
      hit.point.x = from.x + d.x * hit.distance;
      hit.point.y = from.y + d.y * hit.distance;
      hit.point.z = from.z + d.z * hit.distance;
      return true;
    },
    collideSphere: () => 0,
  } as unknown as WorldQuery;
}

beforeEach(() => {
  cast = createCast({} as LifeContext);
  Object.assign(focus.position, on(9, 1));
  Object.assign(focus.camera, on(6, 2, 2));
  Object.assign(focus.cameraForward, { x: 0, y: 0, z: -1 });
});

describe('The cast', () => {
  it('can all do everything, and never comes apart over it', () => {
    for (const who of ALL) {
      const a = hire(who, { seed: 3 });
      for (const g of DOES) {
        a.play(g);
        tick(0.4);
        for (const p of [a.palm({ x: 0, y: 0, z: 0 }), a.head({ x: 0, y: 0, z: 0 })]) {
          expect(Number.isFinite(p.x + p.y + p.z), `${who} ${g}`).toBe(true);
          expect(apart(p, at(a)), `${who} ${g}`).toBeLessThan(6);
        }
      }
      cast.remove(a);
    }
    expect(cast.troupe.poses.every(Number.isFinite)).toBe(true);
  });

  it('holds a palm up where a car can meet it', () => {
    for (const who of PEOPLE) {
      const a = hire(who, { seed: 5 });
      a.play('highFive');
      a.face(focus.position);
      tick(1.6);
      const p = a.palm({ x: 0, y: 0, z: 0 });
      expect(height(p), who).toBeGreaterThan(1.05);
      expect(height(p), who).toBeLessThan(2.8);
      // It moves only as a hand does that somebody holds up.
      const before = { ...p };
      tick(1 / FPS);
      expect(apart(a.palm(p), before), who).toBeLessThan(0.05);
      cast.remove(a);
    }
  });

  it('is carried along every frame without starting its gesture again', () => {
    for (const who of ['person', 'cat', 'cow', 'mayor'] as const) {
      const a = hire(who, who === 'mayor' ? { variant: 'hatless' } : { seed: 2 });
      a.play('float');
      let last = -1;
      tick(2, (t) => {
        a.place(on(t * 6, 3 + t), ahead);
        a.play('float');
        expect(player(a).cue.t, who).toBeGreaterThan(last);
        last = player(a).cue.t;
      });
      expect(last, who).toBeGreaterThan(1.8);
      expect(apart(at(a), on(6 * (2 - 1 / FPS), 5 - 1 / FPS)), who).toBeLessThan(0.02);
    }
  });

  it('hangs in a chain: the next one on the feet of the one before, whichever way that points', () => {
    const links = [hire('person', { seed: 1 }), hire('person', { seed: 2 }), hire('person', { seed: 3 })];
    for (const a of links) a.play('hang');
    const up = { x: 0.6, y: 0.64, z: -0.48 };
    let hold = on(0, 30);
    tick(1.5, () => {
      hold = on(0, 30);
      for (const a of links) {
        // Feet: as far under the hands as this one is long.
        const palm = a.palm({ x: 0, y: 0, z: 0 }), feet = at(a);
        const long = apart(palm, feet) || 1.6;
        a.place({ x: hold.x - up.x * long, y: hold.y - up.y * long, z: hold.z - up.z * long }, ahead, up);
        hold = at(a);
      }
    });
    hold = on(0, 30);
    for (const a of links) {
      const palm = a.palm({ x: 0, y: 0, z: 0 });
      expect(apart(palm, hold)).toBeLessThan(0.45);
      // Hands over the head, along the chain.
      const feet = at(a), head = a.head({ x: 0, y: 0, z: 0 });
      const along = (p: Vec3) => (p.x - feet.x) * up.x + (p.y - feet.y) * up.y + (p.z - feet.z) * up.z;
      expect(along(palm)).toBeGreaterThan(along(head) - 0.12);
      // (One of these is a child.)
      expect(along(palm)).toBeGreaterThan(0.95);
      hold = feet;
    }
  });

  it('runs after a goal that keeps moving, and leaps where there is nothing to run on', () => {
    // Three roofs with a street between each two, the last one lower.
    cast = createCast({ query: roofs([[-20, 40, 20], [49, 90, 22], [98, 200, 17]]) } as LifeContext);
    const a = hire('legs', {}, on(0, 20));
    let leaps = 0, air = false, before = at(a), low = 99, longest = 0;
    const roof = (s: number) => (s < 44 ? 20 : s < 94 ? 22 : 17);
    tick(11, (t) => {
      const s = Math.min(150, t * 12);
      a.goTo(on(s + 14, roof(s + 14)), 12);
      const now = at(a);
      longest = Math.max(longest, apart(now, before));
      before = now;
      low = Math.min(low, height(now));
      const up = player(a).leap !== null;
      if (up && !air) leaps++;
      air = up;
    });
    expect(leaps).toBe(2);
    // Over the streets, not down into them; and never from one place to another.
    expect(low).toBeGreaterThan(16.9);
    expect(longest).toBeLessThan(0.45);
    expect(height(at(a))).toBeCloseTo(17, 0);
    expect(Math.atan2(at(a).z, at(a).y) * R).toBeGreaterThan(95);
  });

  it('walks to where it is sent, and says so', () => {
    const a = hire('nana');
    a.goTo(on(5), 1.6);
    expect(a.arrived).toBe(false);
    tick(6);
    expect(a.arrived).toBe(true);
    expect(apart(at(a), on(5))).toBeLessThan(0.06);
  });

  it('turns to what it faces, and back', () => {
    const a = hire('pip');
    const beside = on(0, 1, 8);
    a.face(beside);
    tick(1.6);
    expect(Math.abs(player(a).turn)).toBeGreaterThan(1.3);
    a.face(null);
    tick(1.6);
    expect(Math.abs(player(a).turn)).toBeLessThan(0.1);
  });

  it('is anybody from the crowd, the same one for the same seed', () => {
    const look = (seed: number) => {
      const a = hire('person', { seed });
      const n = LOOK_TEXELS * 4, from = (player(a).part as unknown as { row: number }).row * n;
      const l = [...cast.troupe.looks.slice(from, from + n)];
      cast.remove(a);
      return l;
    };
    const looks = Array.from({ length: 24 }, (_, i) => look(i));
    expect(looks.map((_, i) => look(i))).toEqual(looks);
    expect(new Set(looks.map((l) => l.join())).size).toBe(24);
  });
});
