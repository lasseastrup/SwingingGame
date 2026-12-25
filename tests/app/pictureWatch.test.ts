/**
 * What the game believes about its graphics card, against a browser that behaves the way Chrome was measured to
 * (docs/DESIGN.md §15.8): the first time it takes the card away it gives it back after a second, the second time
 * within two minutes it keeps it from the page for two minutes, and from this canvas for good.
 */
import { describe, expect, it } from 'vitest';
import { cardOf, PictureWatch, refusalOf } from '../../src/app/pictureWatch';

function browser() {
  const heard = new Map<string, ((e: { preventDefault(): void }) => void)[]>();
  const state = { now: 0, shown: 60_000, answer: null as string | null, asked: [] as number[], kept: 0 };
  let tick: (() => void) | null = null;
  const canvas = { addEventListener: (type: string, f: never) => void heard.set(type, [...(heard.get(type) ?? []), f]) };
  const news: string[] = [];
  const env = {
    now: () => state.now,
    shown: () => state.shown,
    everySecond: (f: () => void) => {
      tick = f;
      return () => void (tick = null);
    },
    ask: () => {
      state.asked.push(state.now / 1000);
      return state.answer;
    },
  };
  const watch = (on: typeof canvas | null = canvas) =>
    new PictureWatch(
      on as never,
      {
        lost: (seen) => news.push(seen ? 'lost' : 'lost, unseen'),
        back: () => news.push('back'),
        refused: (why, waited) => news.push(`${why} ${Math.round(waited)}`),
        offered: () => news.push('offered'),
      },
      env,
    );
  const say = (type: 'lost' | 'restored') => {
    for (const f of heard.get(`webglcontext${type}`) ?? []) f({ preventDefault: () => void state.kept++ });
  };
  const seconds = (n: number) => {
    for (let i = 0; i < n; i++) {
      state.now += 1000;
      if (state.shown > 0) state.shown += 1000;
      tick?.();
    }
  };
  return { state, news, watch, say, seconds, get ticking() { return tick !== null; } };
}

const BLOCKED = 'Web page caused context loss and was blocked';
const STARTING = 'Could not create a WebGL context, VENDOR = 0xffff, ErrorMessage = BindToCurrentSequence failed: .';

describe('the watch on the graphics card', () => {
  it('waits a second for the first loss to be made good, and leaves the browser alone meanwhile', () => {
    const b = browser();
    const w = b.watch();
    expect(w.state).toBe('there');
    b.say('lost');
    expect(b.state.kept).toBe(1);
    expect([w.state, w.losses]).toEqual(['away', 1]);
    b.seconds(1);
    b.say('restored');
    expect(w.state).toBe('there');
    b.seconds(20);
    expect(b.news).toEqual(['lost', 'back']);
    expect(b.state.asked).toEqual([]);
    expect(b.ticking).toBe(false);
  });

  it('knows a blocked page after two seconds, counts, and says when a page loaded now would have a picture', () => {
    const b = browser();
    const w = b.watch();
    b.say('lost');
    b.state.answer = BLOCKED;
    b.seconds(1);
    expect(w.state).toBe('away');
    b.seconds(1);
    expect(w.state).toBe('refused');
    expect(b.news).toEqual(['lost', 'blocked 2']);
    b.seconds(113);
    expect(b.news.at(-1)).toBe('blocked 115');
    b.state.answer = null;
    b.seconds(3);
    expect(w.state).toBe('offered');
    expect(b.news.at(-1)).toBe('offered');
    // Once is enough: what comes of it is somebody else's business.
    const told = b.news.length;
    b.seconds(30);
    expect(b.news.length).toBe(told);
    // Every canvas it asks with costs something: not one a second.
    expect(b.state.asked.length).toBeLessThan(45);
  });

  it('gives a browser that is only slow eight seconds before it says that there is none', () => {
    const b = browser();
    const w = b.watch();
    b.say('lost');
    b.state.answer = STARTING;
    b.seconds(7);
    expect(w.state).toBe('away');
    expect(b.news).toEqual(['lost']);
    b.seconds(1);
    expect(w.state).toBe('refused');
    expect(b.news.at(-1)).toBe('off 8');
    // And when it has one after all, it goes on from there.
    b.say('restored');
    expect(w.state).toBe('there');
    expect(b.news.at(-1)).toBe('back');
  });

  it('does not have the page loaded afresh for a canvas that is only a little late', () => {
    const b = browser();
    const w = b.watch();
    b.say('lost');
    b.seconds(5);
    expect(w.state).toBe('away');
    b.seconds(3);
    // Everybody else has one, and this canvas still does not.
    expect(w.state).toBe('offered');
  });

  it('holds nothing against anybody for what happens to a page in the background', () => {
    const b = browser();
    const w = b.watch();
    b.state.shown = 0;
    b.say('lost');
    b.state.answer = STARTING;
    b.seconds(600);
    expect(b.news).toEqual(['lost, unseen']);
    expect(b.state.asked).toEqual([]);
    // Back in front it has its eight seconds from there.
    b.state.shown = 1;
    b.seconds(4);
    expect(w.state).toBe('away');
    b.say('restored');
    expect(b.news).toEqual(['lost, unseen', 'back']);
    // Just come to the front, and gone again: still not its fault.
    b.state.shown = 900;
    b.say('lost');
    expect(b.news.at(-1)).toBe('lost, unseen');
  });

  it('can begin with nothing', () => {
    const b = browser();
    const w = b.watch(null);
    b.state.answer = BLOCKED;
    w.refuse(BLOCKED);
    expect(w.state).toBe('refused');
    b.seconds(60);
    expect(b.news.slice(0, 3)).toEqual(['blocked 0', 'blocked 1', 'blocked 2']);
    b.state.answer = null;
    b.seconds(3);
    expect(b.news.at(-1)).toBe('offered');
  });

  it('counts from when it went, if the page before this one knew', () => {
    const b = browser();
    b.state.now = 50_000;
    b.state.answer = BLOCKED;
    b.watch(null).refuse(BLOCKED, 20_000);
    b.seconds(1);
    expect(b.news).toEqual(['blocked 30', 'blocked 31']);
  });

  it('tells a page that is blocked from a browser that has none', () => {
    expect(refusalOf(BLOCKED)).toBe('blocked');
    expect(refusalOf(STARTING)).toBe('off');
    expect(refusalOf('')).toBe('off');
  });
});

describe('the name of the graphics card', () => {
  const gl = (plain: string | null, more: string | null) =>
    ({ RENDERER: 1, getParameter: (what: number) => (what === 1 ? plain : more), getExtension: () => (more === null ? null : { UNMASKED_RENDERER_WEBGL: 2 }) }) as never;
  it('is asked for where it is not told', () => {
    expect(cardOf(gl('WebKit WebGL', 'ANGLE (NVIDIA)'))).toBe('ANGLE (NVIDIA)');
    expect(cardOf(gl('Radeon R9 200 Series, or similar', 'never asked'))).toBe('Radeon R9 200 Series, or similar');
    expect(cardOf(gl('WebKit WebGL', null))).toBe('WebKit WebGL');
    expect(cardOf(gl(null, null))).toMatch(/without a name/);
  });
});
