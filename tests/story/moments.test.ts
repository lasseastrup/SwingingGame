/** What goes on in the streets: every scene can be stopped for, driven past and interrupted, anywhere. */
import { describe, expect, it } from 'vitest';
import type { Point2 } from '../../src/contracts/city';
import { STICKERS } from '../../src/meta/stickers';
import { MISSIONS } from '../../src/story/missions';
import { MOMENTS } from '../../src/story/moments';
import { Places } from '../../src/story/places';
import type { StoryScript } from '../../src/story/story';
import { cityOf, only, theatre } from './theatre';

const ALL = MISSIONS.map((m) => m.id);
const NOTHING: StoryScript = { missions: [], *advert() {}, *credits() {} };

function clean(t: ReturnType<typeof theatre>): void {
  expect(t.actors.size).toBe(0);
  expect(t.groups.size).toBe(0);
  expect(t.hired.size).toBe(0);
  expect(t.play.hands.offers.size + t.play.hands.things.size + t.play.throws.catchers.size + t.play.throws.loose.length).toBe(0);
  expect(t.play.carry.item).toBeNull();
  expect(t.story.s.hero.held).toBe(false);
}

/** Not every street has room for every scene: the cleaner wants a low roof, and downtown, where the robot begins, has none. */
function wherever(t: ReturnType<typeof theatre>, moment: string): void {
  if (moment !== 'cleaner') return;
  const roof = t.places.roof([0, 0], { min: 10, max: 26 })!;
  t.story.s.hero.place(t.places.lane(t.places.stretch([roof.x, roof.z], 60), 10));
}

describe('What goes on in the streets', () => {
  for (const m of MOMENTS) {
    it(`${m.id}: goes well for whoever stops`, () => {
      const t = theatre({ script: NOTHING, done: ALL });
      t.story.arrange(m.id);
      t.story.begin();
      const won = t.until(() => t.notes.shouts.includes(m.won), 90);
      expect(won, `stuck after: ${t.robot.log.slice(-6).join(' | ')} — “${t.notes.said.at(-1)}”`).toBe(true);
      t.frame();
      clean(t);
      // Everybody in it has had a word.
      expect(t.notes.said.length).toBeGreaterThan(1);
    }, 60_000);

    it(`${m.id}: is packed up behind somebody who drives on`, () => {
      const t = theatre({ script: NOTHING, done: ALL });
      t.story.arrange(m.id);
      t.story.begin();
      wherever(t, m.id);
      t.until(() => t.story.s.markers.size > 0, 40);
      expect(t.story.s.markers.size).toBeGreaterThan(0);
      // Off to the other side of town, with nobody's hands on the buttons.
      const [x, z] = t.places.chart(t.sim.current.position);
      const out = Math.hypot(x, z) || 1;
      const far = t.places.stretch([x - (x / out) * 440 || 440, z - (z / out) * 440], 60);
      t.story.s.hero.place(t.places.lane(far, 10));
      t.untilBy(() => t.story.s.markers.size === 0, 10, () => undefined, false);
      expect(t.story.s.markers.size).toBe(0);
      clean(t);
    }, 60_000);
  }

  it('the cleaner stays on the roof of the car, however far it takes him to find some ground', () => {
    const t = theatre({ script: NOTHING, done: ALL });
    t.story.arrange('cleaner');
    t.story.begin();
    wherever(t, 'cleaner');
    const ground = 'Find him some ground';
    t.until(() => t.notes.objectives.at(-1) === ground, 60);
    expect(t.notes.objectives.at(-1)).toBe(ground);
    // Right across town, and up on a roof there: that is no ground.
    const [x, z] = t.places.chart(t.sim.current.position);
    const out = Math.hypot(x, z) || 1;
    const roof = t.places.roof([-(x / out) * 200, -(z / out) * 200], { min: 8, max: 60, within: 200 })!;
    const [rx, rz] = t.places.chart(t.places.edge(roof, 0, 0, 2).point);
    expect(Math.hypot(rx - x, rz - z)).toBeGreaterThan(250);
    t.story.s.hero.place(t.places.edge(roof, 0, 0, 2));
    t.untilBy(() => false, 6, () => undefined, false);
    expect(t.notes.shouts).not.toContain('BACK ON THE GROUND');
    expect(t.actors.size).toBeGreaterThan(0);
    // Down in the street he gets off.
    t.story.s.hero.place(t.places.lane(t.places.stretch([rx, rz], 30), 10));
    t.untilBy(() => t.notes.shouts.includes('BACK ON THE GROUND'), 12, () => undefined, false);
    expect(t.notes.shouts).toContain('BACK ON THE GROUND');
  }, 60_000);

  it('marks somebody who waits for the car to stop again, when it shoots past', () => {
    const t = theatre({ script: NOTHING, done: ALL });
    t.story.arrange('mayor');
    t.story.begin();
    t.until(() => t.story.s.markers.size > 0, 20);
    const [m] = t.story.s.markers;
    const at = typeof m.at === 'function' ? m.at() : m.at;
    // Right up to him, and he has his say …
    const { hero } = t.story.s;
    hero.place({ point: at, ahead: hero.ahead } as never);
    t.untilBy(() => m.hidden!(), 3, () => undefined, false);
    expect(m.hidden!()).toBe(true);
    // … to a car that is a street further on by then.
    const [x, z] = t.places.chart(at);
    hero.place(t.places.lane(t.places.stretch([x + 90, z], 40), 10));
    t.untilBy(() => !m.hidden!(), 6, () => undefined, false);
    expect(m.hidden!()).toBe(false);
    expect(t.notes.shouts).not.toContain('A STANDING OVATION');
  }, 60_000);

  it('makes way for a mission', () => {
    const t = theatre({ script: only(MISSIONS[1]), done: ['arms'] });
    t.story.arrange('queue');
    t.story.begin();
    t.untilBy(() => t.groups.size > 0, 20, () => undefined, false);
    expect(t.groups.size).toBe(1);
    t.story.start(MISSIONS[1].id);
    t.until(() => t.story.busy, 5);
    expect(t.story.mission?.id).toBe(MISSIONS[1].id);
    expect(t.play.hands.things.size).toBe(0);
  }, 60_000);

  it('waits until whoever is on the phone has hung up', () => {
    const t = theatre({ script: { ...NOTHING, missions: [MISSIONS[0]] }, done: ['arms'] });
    t.story.begin();
    let over = 0;
    t.untilBy(() => {
      if (t.notes.said.includes('I’ll take that as a yes.')) over ||= t.story.s.time;
      return t.story.s.markers.size > 0;
    }, 90, () => undefined, false);
    expect(over).toBeGreaterThan(15);
    expect(t.story.s.time).toBeGreaterThan(over);
    expect(t.story.s.time).toBeLessThan(over + 25);
  }, 60_000);

  it('keeps those one has not met for later', () => {
    const t = theatre({ script: only(MISSIONS[1]), done: ['arms'] });
    const early = MOMENTS.filter((m) => !m.after);
    expect(early.length).toBeGreaterThan(5);
    for (const m of MOMENTS) if (m.after) expect(ALL).toContain(m.after);
    expect(t.story.isDone('hat')).toBe(false);
  });

  it('has a sticker for having seen them all', () => {
    const s = STICKERS.find((x) => x.name === 'Good Neighbour')!;
    const facts = (n: number) => ({ stat: (w: string) => (w === 'momentKinds' ? n : 0) }) as never;
    expect(s.needs(facts(MOMENTS.length))).toBe(1);
    expect(s.needs(facts(MOMENTS.length - 1))).toBeLessThan(1);
  });

  it('finds a place near wherever one is, on any planet', () => {
    for (const seed of [undefined, 7, 99]) {
      const city = cityOf(seed);
      const p = new Places(city.layout, city.leafy);
      const spots: Point2[] = city.layout.streets.filter((_, i) => i % 9 === 0).map((s) => [...s.points[Math.floor(s.points.length / 2)]] as Point2);
      for (const m of MOMENTS) {
        let near = 0;
        for (const [i, from] of spots.entries()) {
          const at = m.where(p, from, i);
          if (at && Math.hypot(at.x - from[0], at.z - from[1]) < 130) near++;
        }
        expect(near / spots.length, `${m.id} on ${seed}`).toBeGreaterThan(0.45);
      }
    }
  }, 60_000);
});
