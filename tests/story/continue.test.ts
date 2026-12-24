/**
 * Coming back. Whoever presses Play or Continue finds the city as it was left: it is theirs, and nothing in it
 * takes them anywhere they have not asked to go. Whoever was in the middle of a mission is in the middle of it.
 *
 * On the planet everybody starts with. After a change to where a beat begins, try other cities too:
 *
 *   SEEDS=1,77,4242 npx vitest run tests/story/continue.test.ts -t "goes on at"
 */
import { describe, expect, it } from 'vitest';
import { newPose } from '../../src/app/sim';
import { newRayHit, type SphereContact } from '../../src/contracts/world';
import { dist, dot, len, normalize, scale, sub, v3 } from '../../src/sim/vec';
import { asks, upNext } from '../../src/story/mission';
import { MISSIONS } from '../../src/story/missions';
import type { StoryScript } from '../../src/story/story';
import { DEFAULT_PLANET_SEED } from '../../src/world/planet/config';
import { FRAME, theatre } from './theatre';

const SEEDS = process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : [DEFAULT_PLANET_SEED];
const whole: StoryScript = { missions: MISSIONS, *advert() {}, *credits() {} };
/** Everything before the mission `id`. */
const before = (id: string): string[] => MISSIONS.slice(0, MISSIONS.findIndex((m) => m.id === id)).map((m) => m.id);
type Theatre = ReturnType<typeof theatre>;
const asking = (t: Theatre) => [...t.story.s.markers].filter((m) => m.kind === 'mission');

describe('the free city', () => {
  for (const m of MISSIONS) {
    it(`leaves the car alone while ${m.title.lead} ${m.title.word} waits`, () => {
      const t = theatre({ script: whole, done: before(m.id) });
      expect(t.story.ready()).toBe(true);
      const { sim } = t;
      const was = { ...sim.current.position };
      for (let s = 0; s < 60; s += FRAME) {
        t.frame(FRAME, false);
        // Nobody touches anything: the car stays where it is.
        expect(dist(was, sim.current.position), `after ${s.toFixed(1)} s`).toBeLessThan(1);
        Object.assign(was, sim.current.position);
        expect(t.story.busy, `a mission has begun after ${s.toFixed(1)} s`).toBe(false);
      }
      expect(t.notes.titles).toHaveLength(0);
      // Somebody has a question, and stands where they can be found: on the ground, with a hand up.
      expect(asking(t)).toHaveLength(1);
      expect(t.play.hands.offers.size).toBe(1);
    });
  }

  it('has a first mission that is not begun from the top again', () => {
    const t = theatre({ script: whole });
    t.story.ready();
    expect(t.onward(() => t.story.busy)).toBe(true);
    // Whoever finds Pip in the street has come out of the sky before, and this was the first high five of all.
    expect(t.story.mission?.id).toBe('arms');
    expect(t.progress.story.bookmark).toEqual({ mission: 'arms', beat: 'firstFive' });
    let highest = 0;
    expect(t.untilBy(() => t.progress.story.bookmark?.beat === 'streetOfHands', 60, () => (highest = Math.max(highest, t.sim.current.altitude)))).toBe(true);
    expect(highest).toBeLessThan(60);
    expect(t.notes.objectives).not.toContain('High five Pip');
    expect(t.notes.titles).toHaveLength(0);
    expect(t.notes.said.join(' ')).toContain('EVERYBODY! IT DOES HIGH FIVES!');
  });

  it('has a last one that nobody is thrown into the sky by without a word', () => {
    const t = theatre({ script: whole, done: before('nana') });
    t.story.ready();
    expect(t.onward(() => t.story.busy)).toBe(true);
    expect(t.story.mission?.id).toBe('nana');
    // Everything goes white first.
    const n = t.notes.fades.indexOf('1 #ffffff');
    expect(n).toBeGreaterThanOrEqual(0);
    expect(t.sim.current.altitude).toBeLessThan(5);
    expect(t.until(() => t.sim.current.altitude > 500, 3)).toBe(true);
    expect(t.progress.story.bookmark).toEqual({ mission: 'nana', beat: 'fall' });
    expect(t.actors.size).toBe(2);
  });
});

/** Nobody dives down to these: they begin in the sky, or on another world. */
const NO_LANDING = ['arms fall', 'nana fall', 'moon quiet', 'moon wake', 'moon itsYou', 'moon theyreYours', 'moon highBumper'];

describe('a mission somebody is in the middle of', () => {
  const contacts: SphereContact[] = Array.from({ length: 6 }, () => ({ ...newRayHit(), depth: 0 }));
  const hit = newRayHit();
  for (const seed of SEEDS) for (const m of MISSIONS) for (const [i, beat] of m.beats.entries()) {
    it(`${m.title.lead} ${m.title.word} goes on at ${beat}${process.env.SEEDS ? ` on planet ${seed}` : ''}`, () => {
      const t = theatre({ seed, script: whole, done: before(m.id), bookmark: { mission: m.id, beat } });
      const { story, sim, notes } = t;
      expect(story.left?.id).toBe(m.id);
      const dive = story.ready();
      expect(dive).toBe(!NO_LANDING.includes(`${m.id} ${beat}`));
      // The stage is set, and nothing has happened on it yet.
      expect(story.mission?.id).toBe(m.id);
      expect([notes.titles, notes.said, notes.prompts, notes.shouts, notes.beats]).toEqual([[], [], [], [], []]);
      expect(story.s.hero.held).toBe(false);
      if (dive) {
        // The car stands on something (its middle is a metre above it), and in nothing.
        const { query } = t.host;
        const { position: p, up } = sim.current;
        query.beginStep?.(p, 0);
        expect(query.raycast(p, scale(v3(), up, -1), 1.2, hit), 'in the air').toBe(true);
        const n = query.collideSphere(p, 0.9, contacts);
        for (let c = 0; c < n; c++) expect(dot(contacts[c].normal, up), `in the ${contacts[c].surface}`).toBeGreaterThan(0.5);
        expect(story.s.hero.to(p)).toBeLessThan(0.1);
        // And nothing stands between it and whoever comes down behind it.
        const way = sub(v3(), sim.cameraPose(newPose()).position, p);
        const far = normalize(way, way);
        expect(query.raycast(p, way, far, hit), `behind a ${hit.surface}`).toBe(false);
      } else {
        // In the dark or the white, until it begins.
        expect(notes.fades[0]).toMatch(/^1 #/);
        expect(notes.fades.at(-1)).toBe('0');
      }
      // And on from there, as if one had never been away.
      const next = m.beats[i + 1];
      const on = t.onward(() => (next ? t.progress.story.bookmark?.beat === next : story.isDone(m.id)));
      expect(on, `stuck after: ${t.robot.log.slice(-6).join(' | ')} — “${notes.objectives.at(-1)}”`).toBe(true);
      // (The last but one runs straight into the last mission.)
      expect(notes.beats.slice(0, 2)).toEqual(next ? [beat, next] : m.leadsOn ? [beat, 'fall'] : [beat]);
    }, 60_000);
  }

  it('is there again after the game has been closed', () => {
    const t = theatre({ script: whole });
    t.story.start('arms');
    expect(t.onward(() => t.progress.story.bookmark?.beat === 'streetOfHands')).toBe(true);
    t.until(() => false, 3);
    expect(t.notes.titles).toHaveLength(1);
    const saved = JSON.parse(JSON.stringify(t.progress.story)) as typeof t.progress.story;
    expect(saved).toEqual({ opened: true, done: [], flags: [], bookmark: { mission: 'arms', beat: 'streetOfHands' } });

    const later = theatre({ script: whole, done: saved.done, bookmark: saved.bookmark });
    expect(later.story.ready()).toBe(true);
    let highest = 0;
    later.untilBy(() => false, 20, () => (highest = Math.max(highest, later.sim.current.altitude)), false);
    expect(later.story.mission?.id).toBe('arms');
    expect(later.notes.objectives).toEqual(['Give the high street a high five']);
    expect(highest).toBeLessThan(5);
    expect(later.notes.titles).toHaveLength(0);
  }, 30_000);

  it('is picked up from a menu as from a closed game, and not twice', () => {
    const t = theatre({ script: whole, done: before('pizza') });
    t.story.start('pizza');
    expect(t.onward(() => t.progress.story.bookmark?.beat === 'crane')).toBe(true);
    t.until(() => false, 1);
    t.story.abort();
    expect(t.story.busy).toBe(false);
    expect(t.story.left?.id).toBe('pizza');
    t.story.ready();
    // Two tables have had theirs.
    expect(t.play.carry.count).toBe(3);
    t.story.begin();
    t.frame();
    expect(t.story.s.objective?.view.count).toEqual({ value: 2, total: 5 });
    expect(t.actors.size).toBe(2);
  }, 30_000);

  it('can be walked out of, and asks again', () => {
    const t = theatre({ script: whole, done: before('ticket') });
    t.story.start('ticket');
    expect(t.onward(() => t.progress.story.bookmark?.beat === 'returnToSender')).toBe(true);
    t.until(() => false, 2);
    t.story.leave();
    expect(t.progress.story.bookmark).toBeNull();
    expect(t.story.busy).toBe(false);
    expect(t.actors.size + t.groups.size + t.hired.size).toBe(0);
    t.story.begin();
    t.untilBy(() => false, 30, () => expect(t.story.busy).toBe(false), false);
    expect(asking(t).map((x) => x.label)).toEqual(['CAR WITH TICKET?']);
    const giver = asks(MISSIONS[4], t.places).point;
    const at = asking(t)[0].at;
    expect(dist(typeof at === 'function' ? at() : at, giver)).toBeLessThan(4);
  }, 30_000);

  it('gives way at once to one that is picked from the map', () => {
    const t = theatre({ script: whole, done: before('hat'), bookmark: { mission: 'hat', beat: 'chase' } });
    t.story.ready();
    t.until(() => false, 1);
    expect(t.story.mission?.id).toBe('hat');
    expect(t.story.start('pizza')).toBe(true);
    t.frame();
    expect(t.story.mission?.id).toBe('pizza');
    expect(t.progress.story.bookmark).toEqual({ mission: 'pizza', beat: 'theOrder' });
    expect(t.play.carry.item).toBeNull();
    // Nobody of the other one is left.
    expect([...t.story.s.markers].some((m) => m.label === 'Hat')).toBe(false);
  }, 30_000);

  it('is not taken up by a story that has never heard of it', () => {
    const t = theatre({ script: whole, done: ['arms'], bookmark: { mission: 'unicycle', beat: 'wobble' } });
    expect(t.story.left).toBeNull();
    expect(t.story.ready()).toBe(true);
    t.untilBy(() => false, 1, () => undefined, false);
    expect(asking(t)).toHaveLength(1);
    // A beat it does not know is the first.
    const u = theatre({ script: whole, done: ['arms'], bookmark: { mission: 'pizza', beat: 'dessert' } });
    u.story.ready();
    u.frame();
    expect(u.progress.story.bookmark).toEqual({ mission: 'pizza', beat: 'theOrder' });
  });

  it('is what the big button says', () => {
    const story = (done: string[], mission?: string) => ({ opened: true, done, flags: [], bookmark: mission ? { mission, beat: '' } : null });
    expect(upNext(MISSIONS, story([]))?.id).toBe('arms');
    expect(upNext(MISSIONS, story(['arms', 'pizza']))?.id).toBe('hat');
    expect(upNext(MISSIONS, story(['arms', 'pizza'], 'arms'))?.id).toBe('arms');
    expect(upNext(MISSIONS, story(MISSIONS.map((m) => m.id)))).toBeNull();
    expect(upNext(MISSIONS, story(MISSIONS.map((m) => m.id), 'cow'))?.id).toBe('cow');
    expect(upNext(MISSIONS, story([], 'unicycle'))?.id).toBe('arms');
  });
});

describe('the beats', () => {
  it('have names of their own, and nobody waits in the sky', () => {
    const t = theatre({ script: whole });
    for (const m of MISSIONS) {
      expect(m.beats.length, m.id).toBeGreaterThan(1);
      expect(new Set(m.beats).size, m.id).toBe(m.beats.length);
      if (m.giver.beat) expect(m.beats).toContain(m.giver.beat);
      expect(len(asks(m, t.places).point), m.id).toBeLessThan(800);
    }
  });
});
