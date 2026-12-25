/**
 * The line shader programs stand in on their way through the graphics driver: a few at a time, asked only
 * whether they are finished, used the moment they are and never before; and nobody left standing when the
 * graphics card goes away in the middle of it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Breath, castersOnce, drawnOnce, ProgramLine, programsFor, type Program } from '../../src/render/programs';

/** A driver that takes its time over each program, and a clock that only moves when somebody waits. */
function driver({ parallel = true } = {}) {
  const state = { now: 0, lost: false, frames: 0, most: 0, early: 0 };
  const waiting: { at: number; go: () => void }[] = [];
  const all: Fake[] = [];
  class Fake implements Program {
    readonly made = state.now;
    used = 0;
    constructor(readonly name: string, readonly takes: number) {
      all.push(this);
      state.most = Math.max(state.most, all.filter((p) => !p.finished).length);
    }
    get finished(): boolean {
      return state.now >= this.made + this.takes;
    }
    isReady(): boolean {
      // (Without the extension three says yes at once, and the first use is the wait.)
      return !parallel || this.finished;
    }
    getUniforms(): void {
      if (!this.finished) {
        state.early++;
        state.now = this.made + this.takes;
      }
      this.used++;
    }
  }
  const later = (go: () => void, ms: number) => void waiting.push({ at: state.now + ms, go });
  const line = new ProgramLine(
    { getContext: () => ({ isContextLost: () => state.lost }), extensions: { has: () => parallel } } as never,
    { now: () => state.now, later, frame: () => new Promise((r) => later(() => (state.frames++, r()), 16)) },
  );
  /** Let time pass until everything that was asked for has happened. */
  const pass = async (until = Infinity) => {
    for (;;) {
      for (let i = 0; i < 20; i++) await Promise.resolve();
      if (waiting.length === 0) return;
      waiting.sort((a, b) => a.at - b.at);
      if (waiting[0].at > until) return;
      const next = waiting.shift()!;
      state.now = Math.max(state.now, next.at);
      next.go();
    }
  };
  return { state, line, all, pass, program: (name: string, takes: number) => new Fake(name, takes) };
}

describe('programs on their way', () => {
  it('are finished one by one, never used early, and never too many at a time', async () => {
    const d = driver();
    d.line.width = 3;
    const told: number[] = [];
    let over = false;
    void d.line.run(Array.from({ length: 12 }, (_, i) => () => [d.program(`p${i}`, 100 + 40 * (i % 4))]), { progress: (f) => told.push(f) }).then(() => (over = true));
    await d.pass();
    expect(over).toBe(true);
    expect(d.state.most).toBe(3);
    expect(d.state.early).toBe(0);
    expect(d.all.map((p) => p.used)).toEqual(Array(12).fill(1));
    // Side by side: not the sum of what each of them takes (1.9 s).
    expect(d.state.now).toBeLessThan(900);
    expect(told.at(-1)).toBe(1);
    for (let i = 1; i < told.length; i++) expect(told[i]).toBeGreaterThanOrEqual(told[i - 1]);
  });

  it('are waited for however long one of them takes', async () => {
    const d = driver();
    let over = 0;
    void d.line.run([() => [d.program('hero', 48_000)], () => [d.program('sky', 200)]]).then(() => (over = d.state.now));
    await d.pass(47_000);
    expect(over).toBe(0);
    expect(d.line.busy).toEqual(['hero']);
    expect(d.all[1].used).toBe(1);
    await d.pass();
    expect(over).toBeGreaterThanOrEqual(48_000);
    expect(over).toBeLessThan(48_100);
    expect(d.state.early).toBe(0);
  });

  it('share one line, whoever asks for them', async () => {
    const d = driver();
    d.line.width = 2;
    const shared = d.program('shared', 300);
    const ends: number[] = [];
    const jobs = (n: string) => [() => [shared], () => [d.program(`${n}1`, 200)], () => [d.program(`${n}2`, 200)]];
    for (const n of ['a', 'b', 'c']) void d.line.run(jobs(n)).then(() => ends.push(d.state.now));
    await d.pass();
    expect(ends.length).toBe(3);
    expect(shared.used).toBe(1);
    // (Three at once may each have looked before the others had put something in.)
    expect(d.state.most).toBeLessThanOrEqual(4);
    // One that is finished holds nobody up.
    let again = false;
    void d.line.run([() => [shared]]).then(() => (again = true));
    await d.pass(d.state.now);
    expect(again).toBe(true);
    expect(shared.used).toBe(1);
  });

  it('one at a time, with a frame in between, where the driver cannot make them in the background', async () => {
    const d = driver({ parallel: false });
    expect(d.line.width).toBe(1);
    await Promise.all([d.line.run([1, 2, 3, 4].map((i) => () => [d.program(`p${i}`, 30)])), d.pass()]);
    expect(d.state.most).toBe(1);
    expect(d.state.frames).toBeGreaterThanOrEqual(3);
  });

  it('nobody is left waiting when the graphics card goes away, and nothing more is asked of it', async () => {
    const d = driver();
    d.line.width = 2;
    let over = 0;
    void d.line.run([1, 2, 3, 4, 5].map((i) => () => [d.program(`p${i}`, 1000)])).then(() => over++);
    await d.pass(500);
    expect(over).toBe(0);
    d.state.lost = true;
    await d.pass();
    expect(over).toBe(1);
    expect(d.all.length).toBe(2);
    expect(d.all.map((p) => p.used)).toEqual([0, 0]);
    // On a new context everything is new, and goes through as if nothing had been.
    d.state.lost = false;
    d.line.forget();
    void d.line.run([1, 2, 3].map((i) => () => [d.program(`q${i}`, 100)])).then(() => over++);
    await d.pass();
    expect(over).toBe(2);
    expect(d.all.slice(2).map((p) => p.used)).toEqual([1, 1, 1]);
  });

  it('say whether they are finished, and can be waited for until there is a graphics card again', async () => {
    const d = driver();
    const done: boolean[] = [];
    void d.line.run([() => [d.program('a', 100)]]).then((ok) => done.push(ok));
    await d.pass();
    expect(done).toEqual([true]);
    /** What everybody does who wants something drawn. */
    let times = 0;
    const all = async () => {
      do {
        await d.line.there();
        times++;
      } while (!(await d.line.run([1, 2].map((i) => () => [d.program(`b${times}${i}`, 200)]))));
      done.push(true);
    };
    void all();
    await d.pass(d.state.now + 100);
    d.state.lost = true;
    await d.pass();
    expect([times, done.length]).toEqual([1, 1]);
    // It is there again, and nobody is told before the line has forgotten what it knew.
    d.state.lost = false;
    await d.pass();
    expect(times).toBe(1);
    d.line.forget();
    await d.pass();
    expect([times, done.length]).toEqual([2, 2]);
  });

  it('are not finished when the graphics card went and came back between two questions', async () => {
    const d = driver();
    let ok: boolean | null = null;
    void d.line.run([() => [d.program('a', 1000)]]).then((v) => (ok = v));
    await d.pass(300);
    d.line.forget();
    await d.pass();
    expect(ok).toBe(false);
  });

  it('are left where they are when what they were for is gone', async () => {
    const d = driver();
    d.line.width = 1;
    let alive = true;
    let over = false;
    void d.line.run([1, 2, 3].map((i) => () => [d.program(`p${i}`, 100)]), { alive: () => alive }).then(() => (over = true));
    await d.pass(50);
    alive = false;
    await d.pass();
    expect(over).toBe(true);
    expect(d.all.length).toBe(1);
  });
});

describe('work for a page that goes on drawing', () => {
  it('lets a frame through now and then, and gets on with it where frames are slow', async () => {
    const run = async (frameTakes: number) => {
      let now = 0;
      let frames = 0;
      const breath = new Breath({ now: () => now, later: () => {}, frame: async () => void ((now += frameTakes), frames++) });
      // A second and a half of work, 2 ms at a time.
      for (let i = 0; i < 750; i++) {
        now += 2;
        await breath.take();
      }
      return { frames, seconds: now / 1000 };
    };
    const quick = await run(4);
    expect(quick.frames).toBeGreaterThan(130);
    expect(quick.seconds).toBeLessThan(2.3);
    expect((await run(33)).seconds).toBeLessThan(3.1);
    // (On the harness's software renderer.)
    expect((await run(900)).frames).toBeLessThan(18);
  });
});

describe('what to compile', () => {
  const geometry = new THREE.BufferGeometry();
  const [a, b] = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];

  it('is one thing of each kind for each material', () => {
    const root = new THREE.Group();
    const plain = new THREE.Mesh(geometry, a);
    const many = new THREE.InstancedMesh(geometry, a, 3);
    const parts = new THREE.Mesh(geometry, [a, b]);
    root.add(plain, new THREE.Mesh(geometry, a), many, new THREE.Group().add(parts, new THREE.Mesh(geometry, [a, b])), new THREE.Mesh(geometry, b));
    const found = drawnOnce(root);
    expect(found).toHaveLength(4);
    expect(found.slice(0, 3)).toEqual([plain, many, parts]);
    // Several roots count as one.
    expect(drawnOnce(root, root)).toHaveLength(4);
    // The shadow maps have one material for everything: only the kind of thing counts.
    expect(castersOnce(root)).toEqual([plain, many]);
  });

  it('and all the programs a material has, not only the one it was last drawn with', () => {
    const programs = new Map([['plain', { name: 'plain' }], ['instanced', { name: 'instanced' }]]);
    const renderer = { properties: { get: (m: THREE.Material) => (m === a ? { programs } : {}) } } as unknown as THREE.WebGLRenderer;
    expect(programsFor(renderer, [a, b]).map((p) => p.name)).toEqual(['plain', 'instanced']);
  });
});
