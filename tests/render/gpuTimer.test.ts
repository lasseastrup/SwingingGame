import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { GpuTimer } from '../../src/render/gpuTimer';

/** A graphics context that counts: a query's answer is there three frames after it was closed. */
function standIn(ns: number) {
  let generation = 0;
  let lost = false;
  let disjoint = false;
  let open: { of: number; closed: number } | null = null;
  let frame = 0;
  const errors: string[] = [];
  const canvas = new EventTarget();
  let enabled = -1;
  type Query = { of: number; closed: number };
  const gl = {
    canvas,
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    isContextLost: () => lost,
    getExtension: () => {
      if (lost) return null;
      enabled = generation;
      return { TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 };
    },
    createQuery: (): Query => ({ of: generation, closed: Infinity }),
    beginQuery: (_: number, q: Query) => {
      if (enabled !== generation) errors.push('the clock was not asked for');
      if (q.of !== generation) errors.push('a query from before');
      if (open) errors.push('two at once');
      open = q;
      q.closed = Infinity;
    },
    endQuery: () => {
      if (open) open.closed = frame;
      open = null;
    },
    getQueryParameter: (q: Query, what: number) => {
      if (q.of !== generation) errors.push('asked a query from before');
      return what === 1 ? frame - q.closed >= 3 : ns;
    },
    getParameter: () => disjoint,
  };
  return {
    renderer: { getContext: () => gl } as unknown as THREE.WebGLRenderer,
    errors,
    next: () => void frame++,
    set disjoint(v: boolean) {
      disjoint = v;
    },
    lose() {
      lost = true;
      open = null;
      canvas.dispatchEvent(new Event('webglcontextlost'));
    },
    restore() {
      lost = false;
      generation++;
    },
  };
}

describe('the GPU’s own clock', () => {
  it('answers now and then, and says nothing of frames whose clock was changed', () => {
    const s = standIn(4.2e6);
    const timer = GpuTimer.of(s.renderer)!;
    for (let i = 0; i < 60; i++, s.next()) timer.tick();
    expect(timer.ms).toBeCloseTo(4.2);
    expect(timer.samples).toBeGreaterThanOrEqual(3);
    const before = timer.samples;
    s.disjoint = true;
    for (let i = 0; i < 60; i++, s.next()) timer.tick();
    expect(timer.samples).toBe(before);
    expect(s.errors).toEqual([]);
  });

  it('starts over with a context that was lost and came back, whether or not anybody ticked meanwhile', () => {
    for (const ticks of [0, 5]) {
      const s = standIn(2e6);
      const timer = GpuTimer.of(s.renderer)!;
      for (let i = 0; i < 14; i++, s.next()) timer.tick(); // one is open or waiting
      s.lose();
      for (let i = 0; i < ticks; i++, s.next()) timer.tick();
      s.restore();
      const before = timer.samples;
      for (let i = 0; i < 40; i++, s.next()) timer.tick();
      expect(timer.samples).toBeGreaterThan(before);
      expect(s.errors).toEqual([]);
    }
  });

  it('is nobody’s where the browser does not tell', () => {
    const none = { getContext: () => ({ getExtension: () => null }) } as unknown as THREE.WebGLRenderer;
    expect(GpuTimer.of(none)).toBeNull();
  });
});
