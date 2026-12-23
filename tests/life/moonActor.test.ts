/** The Moon as somebody: what its eyes and lids do, and where a car finds its hand. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor, ActorOptions } from '../../src/contracts/story';
import type { Vec3 } from '../../src/contracts/world';
import { createCast, type Cast } from '../../src/life/cast';
import { moonHeight } from '../../src/life/cast/moonShape';
import type { Moon } from '../../src/life/cast/parts/moon';
import type { Player } from '../../src/life/cast/player';
import { newLifeFocus } from '../../src/life/index';

const R = 60;
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sum = (...of: [number, Vec3][]): Vec3 => of.reduce((o, [k, v]) => ({ x: o.x + k * v.x, y: o.y + k * v.y, z: o.z + k * v.z }), { x: 0, y: 0, z: 0 });
const unit = (v: Vec3): Vec3 => sum([1 / Math.hypot(v.x, v.y, v.z), v]);
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

// As the mission has it: any way round, not along the axes.
const f = unit({ x: -0.3, y: -0.9, z: 0.2 });
const u = unit(cross(cross(f, { x: 0.2, y: 0.1, z: 1 }), f));
const r = cross(f, u);
/** `Luna.spot`: degrees from the tip of its nose. */
const spot = (below: number, aside = 0): Vec3 => {
  const b = (below * Math.PI) / 180, a = (aside * Math.PI) / 180;
  const p = sum([Math.cos(b), f], [-Math.cos(a) * Math.sin(b), u], [Math.sin(a) * Math.sin(b), r]);
  return sum([R * moonHeight(dot(p, r), dot(p, u), dot(p, f)), p]);
};

let cast: Cast;
const focus = newLifeFocus();
const tick = (seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    each?.();
    cast.update(1 / 60, focus);
  }
};
const hire = (o: ActorOptions = {}): Actor => {
  const a = cast.create('moon', { scale: R, ...o });
  // The story's own way: first at a spot, with no word of what is up; then properly.
  a.place({ x: 0, y: 0, z: 0 }, f);
  a.place({ x: 0, y: 0, z: 0 }, f, u);
  return a;
};
const part = (a: Actor) => (a as Player).part as Moon;
const eyes = (a: Actor) => {
  const s = part(a)['skin'];
  return { left: s.uEyeL.value, right: s.uEyeR.value, mouth: s.uMouth.value };
};

beforeEach(() => {
  cast = createCast({} as never);
  Object.assign(focus.position, spot(4.2));
  Object.assign(focus.camera, sum([160, f]));
});

describe('the Moon', () => {
  it('is where its middle is put, the way round it was told', () => {
    const a = hire();
    tick(0.1);
    const m = part(a)['mesh'].matrix.elements;
    expect([...m].every(Number.isFinite)).toBe(true);
    // The mesh has the picture's frame: x to the right of whoever looks at the face, which is its left.
    for (const [i, v] of [[0, sum([-1, r])], [4, u], [8, f]] as const) {
      expect(m[i] / R).toBeCloseTo(v.x, 5);
      expect(m[i + 1] / R).toBeCloseTo(v.y, 5);
      expect(m[i + 2] / R).toBeCloseTo(v.z, 5);
    }
    expect(a.head({ x: 0, y: 0, z: 0 }).x).toBeCloseTo((u.x * 1.02 + f.x * 0.25) * R, 0);
  });

  it('takes both eyes to see a car on its nose, and looks straight ahead when there is none', () => {
    const a = hire();
    a.face(focus.position);
    tick(3);
    // Its left eye is on the right of the picture: inwards is to the left there, and the other way round.
    expect(eyes(a).left.y).toBeLessThan(-0.05);
    expect(eyes(a).right.y).toBeGreaterThan(0.05);
    a.face(null);
    Object.assign(focus.position, sum([900, f]));
    tick(3);
    expect(Math.abs(eyes(a).left.y)).toBeLessThan(0.02);
  });

  it('wakes in two and a half seconds: one lid, the other, a blink, and then it notices', () => {
    const a = hire();
    a.play('faint');
    tick(5);
    expect(eyes(a).left.x).toBe(0);
    a.play('idle');
    a.face(focus.position);
    const seen: [number, number, number][] = [];
    tick(3, () => seen.push([eyes(a).left.x, eyes(a).right.x, Math.abs(eyes(a).left.y)]));
    const at = (t: number) => seen[Math.round(t * 60)];
    expect(at(0.9)[0]).toBeGreaterThan(0.25);
    expect(at(0.9)[1]).toBeLessThan(0.05);
    expect(at(1.4)[1]).toBeGreaterThan(0.25);
    expect(at(1.72)[0]).toBeLessThan(0.1);
    expect(at(2)[2]).toBeLessThan(0.01);
    expect(at(2.6)[0]).toBeGreaterThan(0.9);
    expect(at(2.6)[1]).toBeGreaterThan(0.9);
    expect(at(2.6)[2]).toBeGreaterThan(0.045);
  });

  it('sleeps on when it is put there asleep, until somebody asks something of it', () => {
    const a = hire({ variant: 'asleep' });
    tick(1);
    expect(eyes(a).left.x).toBe(0);
    a.play('talk');
    tick(4);
    expect(eyes(a).left.x).toBeGreaterThan(0.5);
  });

  it('moves its mouth with a voice', () => {
    const a = hire();
    a.play('talk');
    tick(1, () => a.mouth(0));
    const shut = eyes(a).mouth.z;
    tick(0.5, () => a.mouth(1));
    expect(eyes(a).mouth.z).toBeGreaterThan(shut + 0.05);
  });

  it('is placed every frame without beginning anything again', () => {
    const a = hire();
    a.play('cheer');
    tick(1, () => a.place({ x: 0, y: 0, z: 0 }, f, u));
    expect((a as Player).cue.t).toBeGreaterThan(0.95);
  });
});

describe('its arms', () => {
  it('are not there until they are given back, one at a time', () => {
    const a = hire();
    tick(0.1);
    const calls = cast.troupe.calls;
    a.limb!('left', 0.55);
    tick(0.1);
    expect(cast.troupe.calls).toBe(calls + 1);
    expect(part(a).hands).toBe(false);
    a.limb!('left', 1);
    a.limb!('right', 1);
    tick(0.1);
    expect(part(a).hands).toBe(true);
  });

  it('hold a palm where a car that leaves its cheek arrives', () => {
    const a = hire({ variant: 'arms' });
    a.face(focus.position);
    a.play('highFive');
    tick(1.8);
    const palm = a.palm({ x: 0, y: 0, z: 0 });
    tick(2);
    const later = a.palm({ x: 0, y: 0, z: 0 });
    // The mission reads it once and sends the car there.
    expect(Math.hypot(later.x - palm.x, later.y - palm.y, later.z - palm.z)).toBeLessThan(1);
    const aside = dot(palm, r) >= 0 ? 90 : -90;
    const from = spot(34, aside);
    const way = unit(sum([1, palm], [-1, from]));
    const far = Math.hypot(palm.x - from.x, palm.y - from.y, palm.z - from.z);
    for (let s = 1; s < far; s += 0.5) {
      const p = sum([1, from], [s, way]);
      const n = unit(p);
      expect(Math.hypot(p.x, p.y, p.z)).toBeGreaterThan(R * moonHeight(dot(n, r), dot(n, u), dot(n, f)));
    }
    // And there the hand gives.
    Object.assign(focus.position, from);
    let moved = 0;
    tick(far / 30 + 0.4, () => {
      const p = a.palm({ x: 0, y: 0, z: 0 });
      moved = Math.max(moved, Math.hypot(p.x - palm.x, p.y - palm.y, p.z - palm.z));
      const to = sum([1, palm], [-1, focus.position]);
      if (Math.hypot(to.x, to.y, to.z) > 6) Object.assign(focus.position, sum([1, focus.position], [0.5, way]));
      else expect(far).toBeGreaterThan(20);
    });
    expect(moved).toBeGreaterThan(2);
  });
});
