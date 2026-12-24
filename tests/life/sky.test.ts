/**
 * What flies over Handover: the blimp keeps clear of the roofs, carries whoever lands on it and says
 * things people can read; the balloons give and come back; pigeons mind their distance.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/contracts/game';
import type { DynamicBody, LifeFocus } from '../../src/contracts/life';
import type { AnchorFeature, RayHit, SphereContact, Vec3, WorldQuery } from '../../src/contracts/world';
import { buildWorldSync } from '../../src/app/worldSync';
import { mulberry32 } from '../../src/core/rng';
import { CitySky, createSkyLife } from '../../src/life/sky/index';
import { spelling, typeset } from '../../src/life/sky/font';
import { CRASHES, EARLY, FAME, HITS, IDLE, LATE, ON, RIDES } from '../../src/life/sky/lines';
import { BALLOON, BLIMP } from '../../src/life/sky/models';
import { Reporter } from '../../src/life/sky/reporter';
import { Speaker, Ticker } from '../../src/life/sky/ticker';
import { FAME_LEVELS } from '../../src/contracts/meta';
import { LivingWorld } from '../../src/world/bodies';
import { FRAME, SEED, activeNear, apart, bareGround, focusAt, height, lifeContext, stand } from './helpers';

const v = (): Vec3 => ({ x: 0, y: 0, z: 0 });
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const newHit = (): RayHit => ({ point: v(), normal: v(), distance: 0, surface: 'ground', objectId: -1 });

interface Stage {
  sky: CitySky;
  focus: LifeFocus;
  events: GameEvent[];
  bodies: ReturnType<typeof lifeContext>['bodies'];
  query: WorldQuery;
  pass: (seconds: number, each?: () => void) => void;
}

function stage(o: { tier?: 'low' | 'medium' | 'high' | 'ultra'; query?: WorldQuery; at?: [number, number, number?] } = {}): Stage {
  const { ctx, events, bodies } = lifeContext(o.tier ?? 'high', o.query);
  const sky = createSkyLife(ctx) as CitySky;
  sky.later.finish();
  const focus = focusAt(...(o.at ?? [205, -90]));
  const pass = (seconds: number, each?: () => void): void => {
    for (let t = 0; t < seconds; t += FRAME) {
      focus.time += FRAME;
      sky.update(FRAME, focus);
      each?.();
    }
  };
  pass(FRAME);
  return { sky, focus, events, bodies, query: ctx.query, pass };
}

/** The hero on top of something: standing on the face of `b` that looks up. */
function standOn(focus: LifeFocus, b: DynamicBody, left = 0, ahead = 0): void {
  const h = b.half.y + 1;
  for (const k of ['x', 'y', 'z'] as const) focus.position[k] = b.position[k] + b.up[k] * h - b.right[k] * left + b.forward[k] * ahead;
  focus.supported = true;
}

describe('what the blimp has to say', () => {
  const own = [...IDLE, ...LATE, ...EARLY].flat();
  const news = [...Object.values(ON).flat(), ...FAME.filter((t) => t), ...Object.values(HITS), ...Object.values(RIDES), ...Object.values(CRASHES)];

  it('has at least forty lines of its own, none of them twice', () => {
    expect(own.length).toBeGreaterThanOrEqual(40);
    expect(new Set([...own, ...news]).size).toBe(own.length + news.length);
  });

  it('keeps them to sixty characters, and to the letters it has', () => {
    for (const t of [...own, ...news]) {
      expect(t.length, t).toBeLessThanOrEqual(60);
      const said = t.replace(/\{\w+\}/g, '12');
      expect(spelling(said), t).toBe(said);
    }
    expect(FAME).toHaveLength(FAME_LEVELS.length);
  });

  it('spells what others want said: capitals, straight quotes, no accents', () => {
    expect(spelling('Hello, “Café” – it’s 5…')).toBe('HELLO, "CAFE" - IT\'S 5...');
    expect(spelling('\u{1F355} pizza')).toBe('PIZZA');
    const out = new Uint8Array(1024);
    expect(typeset('', out)).toBe(0);
    expect(typeset('I', out)).toBeGreaterThan(0);
    const one = typeset('HI', out);
    expect(typeset('HI HI', out)).toBe(one * 2 + 4);
    // More than fits is cut off, not wrapped round.
    expect(typeset('W'.repeat(400), out)).toBeLessThanOrEqual(1024);
  });
});

describe('who gets to speak', () => {
  const start = (): { say: Speaker; pass: (s: number, each?: () => void) => void } => {
    const ticker = new Ticker();
    const say = new Speaker(ticker, mulberry32(7));
    return {
      say,
      pass(s, each) {
        for (let t = 0; t < s; t += FRAME) {
          say.update(FRAME, 0);
          each?.();
        }
      },
    };
  };

  it('goes through all its own lines before it repeats one, and tells its stories in order', () => {
    const { say, pass } = start();
    const said: string[] = [];
    pass(60 * 30, () => {
      if (say.text !== said[said.length - 1]) said.push(say.text);
    });
    const all = [...IDLE, ...EARLY].flat();
    expect(said.length).toBeGreaterThan(all.length);
    expect(new Set(said.slice(0, all.length)).size).toBe(all.length);
    for (const set of IDLE) {
      if (typeof set === 'string') continue;
      const at = said.indexOf(set[0]);
      expect(said.slice(at, at + set.length)).toEqual(set);
    }
    // By day it does not tell anybody to go to sleep.
    for (const t of LATE.flat()) expect(said).not.toContain(t);
  });

  it('shows the story\'s words for as long as it was told, whatever happens, then goes back to its own', () => {
    const { say, pass } = start();
    pass(3);
    say.tell('Pizza for table two', 20);
    let least = Infinity;
    pass(15, () => {
      least = Math.min(least, say.text === 'Pizza for table two' ? 1 : 0);
      say.say('SOMETHING ELSE', 4);
    });
    expect(least).toBe(1);
    pass(13);
    expect([...IDLE, ...EARLY].flat()).toContain(say.text);
  });

  it('remarks on things at once, but lets one remark be read before the next', () => {
    const { say, pass } = start();
    pass(1);
    expect(say.say('ONE', 2)).toBe(true);
    expect(say.text).toBe('ONE');
    pass(1);
    expect(say.say('TWO', 2)).toBe(false);
    expect(say.say('NEWS', 3)).toBe(true);
    pass(8);
    expect(say.rank).toBe(0);
  });

  it('has something to say about chains, fame and flips that did not work out', () => {
    const said = (e: GameEvent): string => {
      const { say, pass } = start();
      pass(1);
      const r = new Reporter(say);
      const before = say.text;
      r.onEvent(e);
      return say.text === before ? '' : say.text;
    };
    expect(said({ type: 'chainBanked', fans: 12345, links: 14, multiplier: 8 })).toContain('12,345');
    expect(said({ type: 'chainBanked', fans: 20, links: 2, multiplier: 2 })).toBe('');
    for (let level = 1; level < FAME_LEVELS.length; level++) expect(said({ type: 'fame', level, previous: level - 1 })).toContain(FAME[level]);
    expect(ON.bail).toContain(said({ type: 'trickBail', trick: 'backflip' }));
    expect(said({ type: 'propHit', prop: 'duck', position: v(), speed: 9, slapped: false })).toBe('DUCK.');
    // Every one of them fits, filled in.
    for (const kind of Object.values(ON).flat()) expect(kind.replace(/\{\w+\}/g, '12,345').length).toBeLessThanOrEqual(64);
  });
});

describe('the blimp', () => {
  it('has a body from the moment it exists, and a place in the sky from the first frame', () => {
    const { ctx } = lifeContext();
    const sky = createSkyLife(ctx);
    const body = sky.blimp;
    expect(body.kind).toBe('blimp');
    expect(body.active).toBe(false);
    sky.update(FRAME, focusAt(0, 0));
    expect(sky.blimp).toBe(body);
    expect(body.active).toBe(true);
    expect(height(body.position)).toBeGreaterThan(150);
    expect(dot(body.velocity, body.velocity)).toBe(0);
    sky.dispose();
  });

  it('moves exactly as it says it does, slowly, always to the left', () => {
    const { sky, pass } = stage({ at: [0, 0] });
    const parts = sky.ship.solid.bodies;
    const before = parts.map((b) => ({ ...b.position }));
    const way = { ...sky.blimp.forward };
    let off = 0, turned = 0;
    pass(20, () => {
      parts.forEach((b, i) => {
        off = Math.max(off, Math.hypot(b.position.x - before[i].x - b.velocity.x * FRAME, b.position.y - before[i].y - b.velocity.y * FRAME, b.position.z - before[i].z - b.velocity.z * FRAME));
        Object.assign(before[i], b.position);
        for (const [p, q] of [[b.right, b.up], [b.up, b.forward], [b.forward, b.right]] as const) expect(Math.abs(dot(p, q))).toBeLessThan(1e-9);
      });
      const f = sky.blimp.forward, u = sky.blimp.up;
      // Forward turns towards the left (−right) all the time, but for its wagging.
      turned += (way.y * f.z - way.z * f.y) * u.x + (way.z * f.x - way.x * f.z) * u.y + (way.x * f.y - way.y * f.x) * u.z;
      Object.assign(way, f);
    });
    expect(off).toBeLessThan(1e-9);
    expect(turned).toBeGreaterThan(0.3);
    const speed = Math.sqrt(dot(sky.blimp.velocity, sky.blimp.velocity));
    expect(speed).toBeGreaterThan(4);
    expect(speed).toBeLessThan(8);
    expect(Math.abs(dot(sky.blimp.velocity, sky.blimp.forward)) / speed).toBeGreaterThan(0.98);
  });

  it('has a lawn to land on, flat and as long as it looks, and a ring to hang from underneath', () => {
    const { sky, bodies, query } = stage({ at: [0, 0] });
    const world = new LivingWorld(query, bodies);
    const b = sky.blimp;
    world.beginStep(b.position, 0);
    const down = { x: -b.up.x, y: -b.up.y, z: -b.up.z };
    const hit = newHit();
    for (const [left, ahead] of [[0, 0], [BLIMP.deck.half - 0.3, BLIMP.deck.length - 0.3], [0.3 - BLIMP.deck.half, 0.3 - BLIMP.deck.length]]) {
      const from = v();
      for (const k of ['x', 'y', 'z'] as const) from[k] = sky.ship.pose.p[k] + sky.ship.pose.l[k] * left + sky.ship.pose.f[k] * ahead + b.up[k] * 20;
      expect(world.raycast(from, down, 40, hit)).toBe(true);
      expect(hit.objectId).toBe(b.id);
      expect(hit.distance).toBeCloseTo(20 - BLIMP.deck.top, 5);
      expect(dot(hit.normal, b.up)).toBeCloseTo(1, 6);
    }
    const found: AnchorFeature[] = Array.from({ length: 8 }, () => ({ position: v(), normal: v(), kind: 'other', objectId: -1 }));
    // Only the ring: nobody aims at a cheek.
    expect(world.anchorFeaturesNear(b.position, 60, found)).toBe(1);
    const p = found[0].position, c = sky.ship.pose;
    expect(dot({ x: p.x - c.p.x, y: p.y - c.p.y, z: p.z - c.p.z }, c.u)).toBeCloseTo(BLIMP.ring, 5);
  });

  it('gives under whoever lands on it, leans to their side, and comes back', () => {
    const { sky, focus, pass, events } = stage({ at: [0, 0] });
    const { roll } = lean(sky);
    standOn(focus, sky.blimp, 2.6, 8);
    pass(FRAME);
    const push = { x: -sky.blimp.up.x * 18, y: -sky.blimp.up.y * 18, z: -sky.blimp.up.z * 18 };
    sky.blimp.onTouch!('land', push);
    let low = Infinity, most = -Infinity;
    const at = height(sky.ship.pose.p);
    pass(6, () => {
      standOn(focus, sky.blimp, 2.6, 8);
      low = Math.min(low, height(sky.ship.pose.p) - at);
      most = Math.max(most, lean(sky).roll);
    });
    expect(low).toBeLessThan(-0.7);
    expect(low).toBeGreaterThan(-4);
    expect(most).toBeGreaterThan(roll + 0.02);
    expect(most).toBeLessThan(0.2);
    expect(sky.ship.ridden).toBe(true);
    const hits = events.filter((e) => e.type === 'vehicleHit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ vehicle: 'blimp', how: 'land' });
    expect(ON.land).toContain(sky.speaker.text);
    stand(focus, 200, 0);
    focus.supported = false;
    pass(30);
    expect(sky.ship.ridden).toBe(false);
    expect(Math.abs(height(sky.ship.pose.p) - sky.ship.course.y)).toBeLessThan(0.8);
  });

  it('knows when somebody hangs from it, and when they have let go', () => {
    const { sky, focus, pass } = stage({ at: [0, 0] });
    for (const k of ['x', 'y', 'z'] as const) focus.position[k] = sky.ship.pose.p[k] - sky.ship.pose.u[k] * 40;
    focus.swinging = true;
    sky.blimp.onTouch!('grab', v());
    pass(0.5);
    expect(sky.ship.held).toBe(true);
    focus.swinging = false;
    pass(FRAME);
    expect(sky.ship.held).toBe(false);
  });
});

/** How far the blimp leans to the left and rears up, against the way straight up from the planet (rad). */
function lean(sky: CitySky): { roll: number; pitch: number } {
  const { p, l, u, f } = sky.ship.pose;
  const h = Math.hypot(p.x, p.y, p.z);
  const up = { x: p.x / h, y: p.y / h, z: p.z / h };
  void u;
  return { roll: -Math.asin(dot(l, up)), pitch: Math.asin(dot(f, up)) };
}

describe('the balloons', () => {
  it('hang over four parts of town, apart from each other, within a line of the street', () => {
    const { sky } = stage();
    expect(sky.balloons).toHaveLength(BALLOON.kinds);
    for (const b of sky.balloons) {
      expect(height(b.pose.p)).toBeGreaterThan(28);
      expect(height(b.pose.p)).toBeLessThan(60);
      for (const o of sky.balloons) if (o !== b) expect(apart(o.pose.p, b.pose.p)).toBeGreaterThan(100);
      expect(b.solid.bodies.map((x) => x.kind)).toEqual(['balloon', 'balloon']);
      expect(b.solid.bodies.filter((x) => x.grab)).toHaveLength(1);
    }
  });

  it('sink and lean when somebody hangs from them, moving as they say, and rise again', () => {
    const { sky, focus, pass, events } = stage();
    const b = sky.balloons[0];
    const body = b.solid.bodies[0];
    const at = height(b.pose.p);
    const hang = (): void => {
      for (const k of ['x', 'y', 'z'] as const) focus.position[k] = b.pose.p[k] - b.pose.u[k] * 18 + b.pose.f[k] * 14;
    };
    hang();
    focus.swinging = true;
    pass(FRAME);
    body.onTouch!('grab', { x: -body.up.x * 5, y: -body.up.y * 5, z: -body.up.z * 5 });
    const before = { ...body.position };
    let low = Infinity, off = 0;
    pass(5, () => {
      hang();
      low = Math.min(low, height(b.pose.p) - at);
      off = Math.max(off, Math.hypot(body.position.x - before.x - body.velocity.x * FRAME, body.position.y - before.y - body.velocity.y * FRAME, body.position.z - before.z - body.velocity.z * FRAME));
      Object.assign(before, body.position);
    });
    expect(b.held).toBe(true);
    expect(low).toBeLessThan(-1);
    expect(low).toBeGreaterThan(-7);
    expect(off).toBeLessThan(1e-9);
    expect(events).toContainEqual(expect.objectContaining({ type: 'vehicleHit', vehicle: 'balloon', how: 'grab' }));
    focus.swinging = false;
    stand(focus, 0, 0);
    pass(25);
    expect(Math.abs(height(b.pose.p) - b.home.y)).toBeLessThan(1.6);
  });

  it('are higher up when the Moon is close', () => {
    const { sky, focus, pass } = stage();
    pass(2);
    const at = height(sky.balloons[1].pose.p);
    focus.lift = 1;
    pass(2);
    expect(height(sky.balloons[1].pose.p)).toBeGreaterThan(at + 10);
  });
});

describe('the pigeons', () => {
  /** A flock that sits, and the hero beside it. */
  const beside = (o: Stage, metres: number): CitySky['birds']['flocks'][number] => {
    const flock = o.sky.birds.flocks.find((k) => k.state === 'sits')!;
    const { p, along, up } = flock.at;
    const m = metres + flock.at.half;
    for (const k of ['x', 'y', 'z'] as const) {
      o.focus.position[k] = p[k] + along[k] * m + up[k];
      o.focus.camera[k] = o.focus.position[k] + along[k] * 6 + up[k] * 2;
      o.focus.cameraForward[k] = -along[k];
    }
    return flock;
  };

  it('stand on the ground, off the road, as many as the tier has', () => {
    for (const [tier, flocks, each, gulls] of [['low', 3, 8, 4], ['high', 7, 14, 10]] as const) {
      const { sky, pass } = stage({ tier, query: bareGround([], (p) => p.x < -100) });
      pass(3);
      const t = sky.birds.tally();
      expect(t.flocks).toBe(flocks);
      expect(t.sitting + t.flying).toBeLessThanOrEqual(flocks * each);
      expect(t.sitting).toBeGreaterThan(flocks * each * 0.8);
      expect(t.gulls).toBeLessThanOrEqual(gulls);
      for (const k of sky.birds.flocks) for (let i = 0; i < k.n; i++) expect(height(k.birds[i].p)).toBeGreaterThan(0.02);
      sky.dispose();
    }
  });

  it('stay and stare when it comes slowly, and are gone when it comes fast', () => {
    const o = stage();
    const flock = beside(o, 6);
    o.focus.speed = 1;
    o.pass(1);
    expect(flock.state).toBe('sits');
    // Everybody looks at the car.
    const q = flock.birds[0];
    const to = v();
    for (const k of ['x', 'y', 'z'] as const) to[k] = o.focus.position[k] - q.p[k];
    const face = Math.atan2(dot(to, flock.at.along), dot(to, flock.at.out));
    expect(Math.abs(Math.sin((q.yaw - face) / 2))).toBeLessThan(0.05);
    o.focus.speed = 18;
    o.pass(FRAME);
    expect(flock.state).toBe('flies');
    expect(o.events).toContainEqual(expect.objectContaining({ type: 'cue', cue: 'gust' }));
    o.pass(1.5);
    expect(o.sky.birds.tally().feathers).toBeGreaterThan(0);
    for (let i = 0; i < flock.n; i++) if (!flock.birds[i].calm) expect(height(flock.birds[i].p)).toBeGreaterThan(1.2);
  });

  it('come down again, somewhere else, all of them', () => {
    const o = stage();
    const flock = beside(o, 4);
    const from = { ...flock.at.p };
    o.focus.speed = 20;
    o.pass(FRAME);
    o.focus.speed = 0;
    expect(flock.state).toBe('flies');
    let quickest = 0, last = flock.birds.map((q) => ({ ...q.p })), t = 0;
    while (flock.state === 'flies' && t < 40) {
      o.pass(FRAME);
      t += FRAME;
      flock.birds.forEach((q, i) => {
        if (i < flock.n) quickest = Math.max(quickest, apart(q.p, last[i]) / FRAME);
        last[i] = { ...q.p };
      });
    }
    expect(flock.state).toBe('sits');
    expect(t).toBeGreaterThan(4);
    expect(apart(flock.at.p, from)).toBeGreaterThan(8);
    // Nobody was carried: they flew. (The last step on to its place is a small one.)
    expect(quickest).toBeLessThan(20);
    for (let i = 0; i < flock.n; i++) {
      expect(flock.birds[i].mode).toBe(1);
      expect(height(flock.birds[i].p)).toBeLessThan(0.3);
    }
  });

  it('float off without a word when the Moon is close', () => {
    const o = stage();
    o.focus.lift = 1;
    const flock = beside(o, 3);
    o.focus.speed = 25;
    o.pass(3);
    expect(flock.state).toBe('sits');
    const m = o.sky.batch.matrices;
    let up = 0;
    for (let i = 0; i < flock.n; i++) {
      const k = flock.birds[i].slot * 16;
      up += Math.hypot(m[k + 12], m[k + 13], m[k + 14]) - Math.hypot(flock.birds[i].p.x, flock.birds[i].p.y, flock.birds[i].p.z);
    }
    expect(up / flock.n).toBeGreaterThan(1);
  });

  it('take off when something is knocked over next to them', () => {
    const o = stage();
    const flock = o.sky.birds.flocks.find((k) => k.state === 'sits')!;
    o.sky.onEvent({ type: 'propHit', prop: 'bin', position: { ...flock.at.p }, speed: 8, slapped: false });
    expect(flock.state).toBe('flies');
  });
});

describe('the whole sky', () => {
  it('is the same for the same seed', () => {
    const state = (): number[] => {
      const { sky, pass } = stage({ at: [100, 200] });
      pass(12);
      const p = sky.ship.pose.p;
      return [p.x, p.y, p.z, ...sky.balloons.flatMap((b) => [b.pose.p.x, b.pose.p.y]), ...sky.birds.flocks.flatMap((k) => k.birds.slice(0, k.n).map((q) => q.p.x))];
    };
    expect(state()).toEqual(state());
  });

  it('follows the hero: birds left behind are birds ahead', () => {
    const { sky, focus, pass } = stage({ at: [-240, -15] });
    pass(1);
    stand(focus, 100, 200);
    pass(4);
    for (const k of sky.birds.flocks) if (k.state !== 'none') expect(apart(k.at.p, focus.position)).toBeLessThan(145);
    expect(sky.birds.tally().flocks).toBeGreaterThan(5);
  });

  it('gives back every body', () => {
    const { sky, bodies, focus } = stage();
    expect(activeNear(bodies, focus.position, 2000).length).toBe(sky.ship.solid.bodies.length + sky.balloons.length * 2);
    sky.dispose();
    expect(activeNear(bodies, focus.position, 2000)).toHaveLength(0);
    expect(bodies.slots.every((s) => s === null)).toBe(true);
  });
});

describe('in the real city', () => {
  let query: WorldQuery;
  beforeAll(() => {
    query = buildWorldSync(SEED).leafy;
  }, 60000);

  it('flies its whole round clear of every roof, tail, cabin and all', () => {
    const { sky, focus } = stage({ query, at: [0, 0] });
    const contacts: SphereContact[] = [{ point: v(), normal: v(), depth: 0, surface: 'wall', objectId: -1 }];
    const { pose, course } = sky.ship;
    const lap = (Math.PI * 2 * course.r * 1.24) / 5.4;
    const p = v();
    let touched = 0, high = 0;
    for (let t = 0; t < lap; t += 0.1) {
      sky.update(0.1, focus);
      for (const [y, z, r] of [[0, -27, 4], [0, -16, 8], [0, 0, 9], [0, 16, 8], [-9.5, 7.6, 3.5], [-9.5, 0, 0.8]]) {
        for (const k of ['x', 'y', 'z'] as const) p[k] = pose.p[k] + pose.u[k] * y + pose.f[k] * z;
        touched += query.collideSphere(p, r, contacts);
      }
      high = Math.max(high, height(pose.p));
    }
    expect(touched).toBe(0);
    expect(high).toBeGreaterThan(160);
    expect(high).toBeLessThan(185);
  });

  it('keeps the balloons out of the houses', () => {
    const { sky, focus } = stage({ query, at: [0, 0] });
    const contacts: SphereContact[] = [{ point: v(), normal: v(), depth: 0, surface: 'wall', objectId: -1 }];
    const p = v();
    let touched = 0;
    for (let t = 0; t < 150; t += 0.1) {
      sky.update(0.1, focus);
      for (const { pose } of sky.balloons) {
        for (const [y, r] of [[0.8, 1.6], [6, 4.5], [10, 4.7]]) {
          for (const k of ['x', 'y', 'z'] as const) p[k] = pose.p[k] + pose.u[k] * y;
          touched += query.collideSphere(p, r, contacts);
        }
      }
    }
    expect(touched).toBe(0);
  });
});
