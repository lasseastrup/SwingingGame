/**
 * What a mission has marked (DESIGN §3.12, §19.3): the arms know of it, and HAND takes the car there, up on to a roof
 * too, or to what hangs in the air. Not to what is only pointed at. In the free city a mark is an offer: HAND goes to
 * one that is up on something, and lets those down in the street be.
 */
import { describe, expect, it } from 'vitest';
import { OBJECT_IDS, newRayHit, type Vec3 } from '../../src/contracts/world';
import { HaulFinder, newHaul } from '../../src/sim/haul';
import { addScaled, dist, len, normalize, projectOnPlane, sub, v3 } from '../../src/sim/vec';
import type { Mission } from '../../src/story/mission';
import { MISSIONS } from '../../src/story/missions';
import { moon } from '../../src/story/missions/moon';
import { pizza } from '../../src/story/missions/pizza';
import { FRAME, only, theatre } from './theatre';

const unit = (v: Vec3): Vec3 => {
  const out = v3();
  normalize(out, v);
  return out;
};

/** A mission that marks the edge of a roof, points at something else, and has a third mark out of sight: the car stands in the street in front of that house. */
function marking() {
  const at = { roof: v3(), begun: false };
  const mission: Mission = {
    ...MISSIONS[1],
    id: 'marks',
    beats: ['up'],
    *play(k) {
      yield* k.beat('up', function* (k) {
        const [x, z] = k.places.chart(k.hero.at);
        const roof = k.places.roof([x, z], { min: 18, max: 30, within: 200 })!;
        const street = k.places.stretch([roof.x, roof.z], 20);
        const from = k.places.lane(street, 10);
        const edge = k.places.edge(roof, from.x, from.z, 2);
        addScaled(at.roof, edge.point, unit(edge.point), 1.5);
        const ahead = unit(projectOnPlane(v3(), sub(v3(), edge.point, from.point), unit(from.point)));
        k.marker(() => k.hero.at, { aside: true });
        k.marker(from.point, { hidden: () => true });
        k.marker(at.roof);
        k.hero.place({ ...from, ahead });
        at.begun = true;
        yield* k.until(() => k.hero.to(at.roof) < 6);
      });
    },
  };
  return { at, mission };
}

describe('what a mission has marked', () => {
  it('is what the arms know of, but for what is only pointed at or out of sight', () => {
    const { at, mission } = marking();
    const t = theatre({ script: only(mission) });
    t.story.begin();
    expect(t.onward(() => at.begun)).toBe(true);
    t.frame(FRAME, false);
    expect(t.story.s.markers.size).toBe(3);
    expect(t.story.goalCount).toBe(1);
    expect(dist(t.story.goals[0], at.roof)).toBeLessThan(0.01);
    // (What is only pointed at a thumb may be at all the same.)
    expect(t.story.markCount).toBe(2);
    // Once it is over there is nothing to go to any more.
    t.story.abort();
    t.frame(FRAME, false);
    expect(t.story.goalCount).toBe(0);
    expect(t.story.markCount).toBe(0);
  }, 60_000);

  it('is where HAND goes: a thumb straight up and one press, and the car is on that roof', () => {
    const { at, mission } = marking();
    const t = theatre({ script: only(mission) });
    t.story.begin();
    expect(t.onward(() => at.begun)).toBe(true);
    let time = 0;
    while (t.story.busy && time < 6) {
      t.frame(FRAME, { hand: time > 0.3 && time < 0.5, slap: false, stick: 1 });
      time += FRAME;
    }
    expect(t.notes.events.filter((e) => e.type === 'haul').length).toBeGreaterThan(0);
    expect(dist(t.sim.current.position, at.roof)).toBeLessThan(8);
    expect(t.sim.current.altitude).toBeGreaterThan(16);
  }, 60_000);

  it('is an offer in the free city: HAND goes to it where it is up on a roof, and lets it be in the street', () => {
    for (const [next, high] of [['hat', false], ['legs', true]] as const) {
      const done = MISSIONS.slice(0, MISSIONS.findIndex((m) => m.id === next)).map((m) => m.id);
      const t = theatre({ script: { missions: MISSIONS, *advert() {}, *credits() {} }, done });
      t.story.begin();
      expect(t.until(() => [...t.story.s.markers].some((m) => m.kind === 'mission'), 20)).toBe(true);
      expect(t.story.busy).toBe(false);
      t.frame(FRAME, false);
      expect(t.story.goalCount, next).toBe(high ? 1 : 0);
      if (high) continue;
      // Whoever stays with them wants something of them, though.
      const giver = [...t.story.s.markers].find((m) => m.kind === 'mission')!;
      const at = typeof giver.at === 'function' ? giver.at() : giver.at;
      const here = { ...t.sim.current.position };
      t.sim.teleport(addScaled(v3(), at, unit(at), 14), t.sim.current.heading);
      const meant = (seconds: number) => {
        for (let s = 0; s < seconds && t.story.goalCount === 0; s += FRAME) t.frame(FRAME, false);
        return t.story.goalCount > 0;
      };
      expect(meant(5)).toBe(false);
      // (Swung off for a moment and back is still about them.)
      const there = { ...t.sim.current.position };
      t.sim.teleport(here, t.sim.current.heading);
      expect(meant(2)).toBe(false);
      t.sim.teleport(there, t.sim.current.heading);
      expect(meant(1.5)).toBe(false);
      expect(meant(3)).toBe(true);
      expect(dist(t.story.goals[0], at)).toBeLessThan(0.5);
      t.sim.teleport(here, t.sim.current.heading);
      t.frame(FRAME, false);
      expect(t.story.goalCount).toBe(0);
    }
  }, 60_000);
});

describe('what hangs in the air for the car to get to', () => {
  const still = v3();

  it('the stair to the Moon has a clear way to each step, from the street to the first and on from every one of them', () => {
    for (const seed of [5150, 1, 7]) {
      const t = theatre({ seed, script: only(moon), opened: true, skip: true });
      t.story.begin();
      expect(t.until(() => !t.story.s.hero.held && [...t.story.s.markers].some((m) => m.label === 'Up'), 60), `planet ${seed}`).toBe(true);
      const { tuning } = t.sim.sim.player;
      const finder = new HaulFinder(t.host.query);
      const way = newHaul();
      const steps = t.bodies.slots
        .flatMap((b) => (b?.active && b.mass === Infinity && b.kind !== 'blimp' && len(b.position) > 705 ? [addScaled(v3(), b.position, b.up, b.half.y)] : []))
        .sort((a, b) => len(a) - len(b));
      expect(steps.length).toBeGreaterThan(15);
      let from: Vec3 = { ...t.sim.current.position };
      for (const [i, top] of steps.entries()) {
        const up = unit(top);
        const name = `planet ${seed}, step ${i + 1} of ${steps.length}`;
        expect(finder.findPlace(from, still, addScaled(v3(), top, up, 0.8), tuning.gravity * t.sim.current.gravityScale, tuning, way), name).toBe(true);
        // And that not at the very end of the arm.
        expect(dist(from, top), name).toBeLessThan(45);
        from = addScaled(v3(), top, up, tuning.standHeight);
      }
    }
  }, 120_000);

  it('table three hangs from the crane’s hook, with a way up to it from nearly anywhere in the streets round it', () => {
    for (const seed of [5150, 1, 3]) {
      const t = theatre({ seed, script: only(pizza), opened: true, skip: true });
      t.story.begin();
      const table = () => [...t.story.s.markers].find((m) => m.label === 'Table three' && !m.hidden?.());
      expect(t.until(() => !t.story.s.hero.held && table() !== undefined, 120), `planet ${seed}`).toBe(true);
      // (What moves is found where it was when the step began.)
      t.frame(FRAME, false);
      const mark = table()!;
      const goal = { ...(typeof mark.at === 'function' ? mark.at() : mark.at) };
      const { query } = t.host;
      const { tuning } = t.sim.sim.player;
      const finder = new HaulFinder(query);
      const way = newHaul();
      const hit = newRayHit();
      const up = unit(goal);
      expect(len(goal), `planet ${seed}`).toBeLessThan(700 + 34);
      // It is on something that moves (it swings a little), and that carries a car.
      expect(query.raycast(goal, { x: -up.x, y: -up.y, z: -up.z }, 4, hit)).toBe(true);
      expect(hit.objectId).toBeGreaterThanOrEqual(OBJECT_IDS.DYNAMIC);
      expect(query.carries?.(hit.objectId)).toBe(true);
      const e = unit(projectOnPlane(v3(), { x: 1, y: 0, z: 0 }, up));
      const f = { x: e.y * up.z - e.z * up.y, y: e.z * up.x - e.x * up.z, z: e.x * up.y - e.y * up.x };
      let all = 0;
      let ways = 0;
      for (const far of [5, 12, 20, 30, 42]) {
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * 2 * Math.PI;
          const p = addScaled(v3(), addScaled(v3(), goal, e, Math.cos(a) * far), f, Math.sin(a) * far);
          const out = unit(p);
          // Down in the street: where there is one, and no house over it.
          if (!query.raycast(addScaled(v3(), v3(), out, 900), { x: -out.x, y: -out.y, z: -out.z }, 260, hit) || (hit.objectId >= 0 && hit.objectId < OBJECT_IDS.TREES)) continue;
          all++;
          if (finder.findPlace(addScaled(v3(), v3(), out, 700 + tuning.standHeight + 0.3), still, goal, tuning.gravity, tuning, way)) ways++;
        }
      }
      expect(all, `planet ${seed}`).toBeGreaterThan(40);
      expect(ways / all, `planet ${seed}: ${ways} of ${all}`).toBeGreaterThan(0.85);
    }
  }, 120_000);
});

describe('five pizzas, one hand', () => {
  it('are taken round by a thumb that only points at what is marked, with HAND held: nothing is lost on the way', () => {
    const t = theatre({ script: only(pizza), skip: true });
    t.story.begin();
    const { sim, story, play, notes } = t;
    let time = 0;
    let given = 0;
    const slow: string[] = [];
    let table = '';
    let since = 0;
    let tapped = -1;
    while (!story.isDone('pizza') && time < 240) {
      const mark = story.s.hero.held ? undefined : [...story.s.markers].find((m) => m.label?.startsWith('Table'));
      if (!mark) {
        // A scene, a word with somebody, a page to turn.
        t.frame();
        time += FRAME;
        continue;
      }
      if (mark.label !== table) {
        table = mark.label!;
        since = time;
      }
      const at = typeof mark.at === 'function' ? mark.at() : mark.at;
      const near = [...play.throws.catchers].some((c) => dist(at, sim.current.position) < c.reach * 0.9);
      const before = play.carry.count;
      // SLAP is tapped as soon as they are near enough to throw to. (The table in the street is driven to.)
      const slap = near && Math.floor(time * 4) % 2 === 0;
      if (slap) tapped = time;
      t.frame(FRAME, { ...t.thumbAt(at), hand: true, slap });
      time += FRAME;
      // None goes but by a throw.
      const gone = before - play.carry.count;
      given += gone;
      if (gone > 0) expect(time - tapped).toBeLessThan(0.6);
      if (time - since < 40) continue;
      slow.push(table);
      break;
    }
    expect(slow).toEqual([]);
    expect(story.isDone('pizza')).toBe(true);
    // Four are thrown, and the last one is put down by hand.
    expect(given).toBe(4);
    expect(notes.events.filter((e) => e.type === 'throw')).toHaveLength(4);
  }, 120_000);
});
