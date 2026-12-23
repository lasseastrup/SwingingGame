/** A camera that films is not looked at by bins. */
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/contracts/world';
import { KeptClear } from '../../src/life/kit/clear';
import { StageCamera, type Shot } from '../../src/story/camera';
import { Lens } from '../../src/story/lens';

const R = 700;
/** A shot from 8 m in front of a point on the pole, at eye height. */
const still: Shot = (_t, out) => {
  out.position = { x: 8, y: R + 1.5, z: 0 };
  out.target = { x: 0, y: R + 1, z: 0 };
  out.up = { x: 0, y: 1, z: 0 };
  out.fov = 40;
};

describe('the lens', () => {
  it('clears the line at a cut, holds it while the shot lasts, and lets go after the next one is clear', () => {
    const log: string[] = [];
    let n = 0;
    const system = (name: string) => ({
      vacate: (_a: Vec3, _b: Vec3, _r: number) => {
        const id = `${name}${++n}`;
        log.push(`+${id}`);
        return () => void log.push(`-${id}`);
      },
    });
    const lens = new Lens({ traffic: system('t'), props: system('p'), crowd: system('c') } as never);
    const camera = new StageCamera(null);
    camera.onCut = (s) => lens.clear(s);
    camera.cut(still);
    const first = log.splice(0);
    expect(first.length).toBeGreaterThan(5);
    expect(first.every((x) => x[0] === '+')).toBe(true);
    camera.cut(still);
    // What stands in both pictures does not flicker back in between.
    const signs = log.splice(0).map((x) => x[0]).join('');
    expect(signs).toMatch(/^\++-+$/);
    camera.release(0.5);
    expect(log.every((x) => x[0] === '-')).toBe(true);
    expect(log.length).toBe(first.length);
  });

  it('lets things back only once nobody is looking', () => {
    const kept = new KeptClear();
    const z = kept.add({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 2);
    const seen = { value: true };
    const holds = (p: Vec3) => kept.holds(p, () => seen.value);
    expect(holds({ x: 5, y: 1.9, z: 0 })).toBe(true);
    expect(holds({ x: 5, y: 2.1, z: 0 })).toBe(false);
    expect(holds({ x: 11.9, y: 0, z: 0 })).toBe(true);
    kept.open(z);
    expect(holds({ x: 5, y: 0, z: 0 })).toBe(true);
    seen.value = false;
    expect(holds({ x: 5, y: 0, z: 0 })).toBe(false);
    expect(kept.any).toBe(false);
  });
});
