/** Auto's way up to Ultra and back (src/app/quality.ts, src/render/quality.ts). */
import { describe, expect, it } from 'vitest';
import { QualityControl } from '../../src/app/quality';
import { Headroom, gameQuality } from '../../src/render/quality';

/** Frames of `dt` for `seconds`, with a GPU that says each took `ms`; what came of them. */
function play(q: QualityControl, dt: number, seconds: number, gpu?: { ms: number; samples: number }): string[] {
  const out: string[] = [];
  for (let t = 0; t < seconds; t += dt) {
    const r = q.frame(dt);
    if (gpu) gpu.samples++;
    if (r) out.push(r);
  }
  return out;
}
const clock = (ms: number) => ({ ms, samples: 0, tick() {} });

describe('Auto and Ultra', () => {
  it('climbs on a desktop whose GPU has had time to spare for a while, and not before', () => {
    const q = new QualityControl('auto');
    const gpu = clock(3);
    q.measure(gpu);
    expect(q.quality.tier).toBe('high');
    expect(play(q, 1 / 60, 10, gpu)).toEqual([]);
    expect(play(q, 1 / 60, 10, gpu)).toEqual(['tier']);
    expect(q.quality.tier).toBe('ultra');
    expect(q.auto.tierClimbs).toBe(1);
  });

  it('stays on High at 60 frames a second when nobody can tell what they cost, or they cost enough', () => {
    const silent = new QualityControl('auto');
    expect(play(silent, 1 / 60, 60)).toEqual([]);
    const busy = new QualityControl('auto');
    const gpu = clock(9);
    busy.measure(gpu);
    expect(play(busy, 1 / 60, 60, gpu)).toEqual([]);
    expect(busy.quality.tier).toBe('high');
  });

  it('takes a fast screen kept up with for an answer', () => {
    const q = new QualityControl('auto');
    expect(play(q, 1 / 144, 20)).toEqual(['tier']);
    expect(q.quality.tier).toBe('ultra');
  });

  it('comes back to High, as sharp as before, when it was too much, and does not try again', () => {
    const q = new QualityControl('auto');
    const gpu = clock(3);
    q.measure(gpu);
    play(q, 1 / 60, 20, gpu);
    expect(q.quality.tier).toBe('ultra');
    let back: string | null = null;
    for (let i = 0; i < 600 && back !== 'tier'; i++) back = q.frame(1 / 30);
    expect(back).toBe('tier');
    expect(q.quality.tier).toBe('high');
    expect(q.pixelRatio).toBe(q.range.max);
    play(q, 1 / 60, 60, gpu);
    expect(q.quality.tier).toBe('high');
  });

  it('leaves a tier that was chosen alone', () => {
    const q = new QualityControl('high');
    const gpu = clock(1);
    q.measure(gpu);
    expect(play(q, 1 / 144, 60, gpu)).toEqual([]);
  });

  it('is not talked into it by one easy moment among hard ones', () => {
    const h = new Headroom();
    let up = false;
    for (let i = 0; i < 60 * 120; i++) up ||= h.update(1 / 60, true, { ms: i % 200 < 100 ? 2 : 9, samples: i + 1 });
    expect(up).toBe(false);
  });

  it('is dearer than High in everything, and compiles nothing new', () => {
    const high = gameQuality('high'), ultra = gameQuality('ultra');
    expect(ultra.shadowMapSize).toBeGreaterThan(high.shadowMapSize);
    expect(ultra.clouds.steps).toBeGreaterThan(high.clouds.steps);
    expect(ultra.beams).toBeGreaterThan(high.beams);
    expect(ultra.propNear).toBeGreaterThan(high.propNear);
    expect(ultra.reach).toBeGreaterThan(high.reach);
    expect(ultra.planet.defines).toEqual(high.planet.defines);
  });
});
