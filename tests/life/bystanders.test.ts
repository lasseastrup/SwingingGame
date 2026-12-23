/** Six people with a portrait each: the same every time, able to do whatever anybody can. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor, ActorGesture, ActorOptions, BystanderId } from '../../src/contracts/story';
import type { Vec3 } from '../../src/contracts/world';
import { createCast, type Cast } from '../../src/life/cast';
import type { Human } from '../../src/life/cast/human';
import type { Player } from '../../src/life/cast/player';
import { LOOK_TEXELS, POSE_TEXELS } from '../../src/life/cast/puppet/layout';
import { newLifeFocus } from '../../src/life/index';

const WHO: BystanderId[] = ['crowd1', 'crowd2', 'crowd3', 'crowd4', 'crowd5', 'crowd6'];
const DOES: ActorGesture[] = [
  'idle', 'talk', 'wave', 'highFive', 'cheer', 'clap', 'point', 'shrug', 'facepalm', 'panic', 'jump', 'think', 'bow', 'dance',
  'handsOnHips', 'write', 'phone', 'holdSign', 'sit', 'float', 'lookUp', 'faint', 'hug', 'knit', 'hang',
];

let cast: Cast;
const focus = newLifeFocus();
const at: Vec3 = { x: 0, y: 700, z: 0 };
const ahead: Vec3 = { x: 0, y: 0, z: 1 };
const hire = (o: ActorOptions): Actor => {
  const a = cast.create('person', o);
  a.place(at, ahead);
  return a;
};
const tick = (seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) cast.update(1 / 30, focus);
};
const human = (a: Actor) => (a as Player).part as Human;
const look = (a: Actor) => {
  const n = LOOK_TEXELS * 4, from = human(a).row * n;
  return [...cast.troupe.looks.slice(from, from + n)];
};
const pose = (a: Actor) => {
  const n = POSE_TEXELS * 4, from = human(a).row * n;
  return cast.troupe.poses.slice(from, from + n);
};

beforeEach(() => {
  cast = createCast({} as never);
  Object.assign(focus.position, { x: 0, y: 700, z: 9 });
  Object.assign(focus.camera, { x: 0, y: 701.5, z: 5 });
  Object.assign(focus.cameraForward, { x: 0, y: 0, z: -1 });
});

describe('The bystanders', () => {
  it('look the same every time, whatever the seed, and like nobody else', () => {
    const first = WHO.map((as) => look(hire({ as })));
    const again = WHO.map((as, i) => look(hire({ as, seed: 70 + i })));
    expect(again).toEqual(first);
    for (let i = 0; i < 6; i++) for (let j = 0; j < i; j++) expect(first[i]).not.toEqual(first[j]);
  });

  it('leave everybody else as they were', () => {
    expect(look(hire({ seed: 71 }))).toEqual(look(hire({ seed: 71 })));
    expect(human(hire({ seed: 71 })).style.model.key).toBe('person');
    for (const as of WHO) expect(human(hire({ as })).style.model.key).toBe(as);
  });

  it('have the largest man in the city among them', () => {
    const large = human(hire({ as: 'crowd6' }));
    const others = [...WHO.slice(0, 5).map((as) => hire({ as })), ...Array.from({ length: 60 }, (_, seed) => hire({ seed }))].map(human);
    expect(large.tall).toBeGreaterThan(2.1);
    for (const h of others) {
      expect(large.tall).toBeGreaterThan(h.tall * 1.08);
      expect(large.style.look.body[1] * large.size).toBeGreaterThan(h.style.look.body[1] * h.size * 1.4);
    }
  });

  it('can do whatever anybody can', () => {
    for (const as of WHO) {
      const a = hire({ as });
      for (const g of DOES) {
        a.play(g);
        a.mouth(g === 'talk' ? 0.8 : 0);
        tick(0.7);
        expect(pose(a).every(Number.isFinite), `${as} ${g}`).toBe(true);
        const p = a.palm({ x: 0, y: 0, z: 0 });
        expect(Math.hypot(p.x, p.y - 700, p.z), `${as} ${g}`).toBeLessThan(3.4);
      }
      cast.remove(a);
    }
  });

  it('hang from their hands, and hold one up at the height of a car', () => {
    for (const as of WHO) {
      const a = hire({ as });
      a.play('hang');
      tick(1.5);
      const k = human(a).size;
      expect(a.palm({ x: 0, y: 0, z: 0 }).y - 700, as).toBeGreaterThan(1.45 * k);
      a.play('highFive');
      a.face(focus.position);
      tick(1.5);
      const y = a.palm({ x: 0, y: 0, z: 0 }).y - 700;
      expect(y, as).toBeGreaterThan(1.2);
      expect(y, as).toBeLessThan(2.6);
      cast.remove(a);
    }
  });

  it('are cheap enough for all six to be there at once', () => {
    for (const as of WHO) hire({ as });
    for (let i = 0; i < 80; i++) tick(1 / 30);
    const sizes = cast.troupe.sizes();
    for (const as of WHO) {
      const [near, far] = sizes[as];
      process.stdout.write(`${as}: ${near} / ${far} triangles\n`);
      expect(near, as).toBeLessThan(10_000);
      expect(far, as).toBeLessThan(2_200);
    }
  });
});
