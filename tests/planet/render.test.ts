/**
 * The rendering side that runs without a GPU: quality tiers, dynamic resolution, and how the lit
 * material takes the planet's lighting (src/render).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createLitMaterial, PlanetLitMaterial, setPlanetLighting } from '../../src/render/litMaterial';
import { DynamicResolution, gameQuality, resolveQuality, stepTier } from '../../src/render/quality';

describe('quality tiers', () => {
  it('get dearer from Low to High, but never change what the simulation sees', () => {
    const [low, medium, high] = (['low', 'medium', 'high'] as const).map(gameQuality);
    expect(low.maxPixelRatio).toBeLessThan(medium.maxPixelRatio);
    expect(medium.maxPixelRatio).toBeLessThan(high.maxPixelRatio);
    expect(low.planet.atmoSteps).toBeLessThan(high.planet.atmoSteps);
    expect(low.cascadeSize).toBeLessThan(high.cascadeSize);
    expect(low.bloom).toBe(false);
    expect(low.shadowTaps).toBe(4);
    expect(low.clouds.steps).toBeLessThan(high.clouds.steps);
    // Phones go without contact shadows on Low, and Medium looks at fewer places than High.
    expect(low.contact.slices).toBe(0);
    expect(medium.contact.slices * medium.contact.steps).toBeLessThan(high.contact.slices * high.contact.steps);
    expect(low.propNear).toBeLessThan(high.propNear);
    // Every tier compiles the same programs (the counts are uniforms): switching tiers compiles nothing.
    expect(low.planet.defines).toEqual(high.planet.defines);
    expect(medium.planet.defines).toEqual(high.planet.defines);
    // The terrain mesh frequency is the same everywhere: the ground under the hero must not differ.
    for (const q of [low, medium, high]) expect(q.planet.maxFrequency).toBe(120);
  });

  it('resolves Auto to an adaptive tier and steps between tiers', () => {
    expect(resolveQuality('auto').adaptive).toBe(true);
    expect(resolveQuality('low')).toEqual({ tier: 'low', adaptive: false });
    expect(stepTier('medium', -1)).toBe('low');
    expect(stepTier('low', -1)).toBeNull();
    expect(stepTier('high', 1)).toBe('ultra');
    expect(stepTier('ultra', 1)).toBeNull();
  });
});

describe('dynamic resolution', () => {
  const run = (dr: DynamicResolution, dt: number, seconds: number) => {
    const out: string[] = [];
    for (let t = 0; t < seconds; t += dt) {
      const r = dr.update(dt);
      if (r) out.push(r);
    }
    return out;
  };

  it('holds still at 60 fps', () => {
    const dr = new DynamicResolution(0.75, 1.5);
    expect(run(dr, 1 / 60, 30)).toEqual([]);
    expect(dr.pixelRatio).toBe(1.5);
  });

  it('lowers the resolution when frames are slow, then asks for a lower tier', () => {
    const dr = new DynamicResolution(0.75, 1.5);
    // A GPU-bound frame: its time falls with the pixel count.
    let events: string[] = [];
    for (let i = 0; i < 4000 && !events.includes('tierDown'); i++) {
      const dt = 0.03 * (dr.pixelRatio / 1.5) ** 2 + 0.02;
      const e = dr.update(dt);
      if (e) events = [...events, e];
    }
    expect(dr.pixelRatio).toBeCloseTo(0.75, 5);
    expect(events).toContain('resize');
    expect(events[events.length - 1]).toBe('tierDown');
  });

  it('does not chase a refresh-rate cap', () => {
    const dr = new DynamicResolution(0.75, 1.5);
    // 30 Hz whatever the resolution (iOS Low Power Mode): a step down, the smallest, undone, then a long hold,
    // and a longer one after each further try.
    expect(run(dr, 1 / 30, 40).length).toBeLessThanOrEqual(3);
    expect(dr.pixelRatio).toBe(1.5);
    expect(run(dr, 1 / 30, 560).length).toBeLessThanOrEqual(12);
  });

  /**
   * Five minutes on a screen of 60 Hz where every frame waits for the next refresh: a GPU a little too slow for
   * it shows half as many. `cost`: a frame's milliseconds at a pixel ratio, give or take a few percent.
   */
  const waiting = (dr: DynamicResolution, cost: (ratio: number) => number) => {
    let changes = 0, late = 0, frames = 0, wobble = 0;
    for (let t = 0; t < 300; frames++) {
      wobble = (wobble + 0.618034) % 1;
      const refreshes = Math.ceil((cost(dr.pixelRatio) * (0.94 + 0.12 * wobble)) / (1000 / 60));
      if (refreshes > 1) late++;
      t += refreshes / 60;
      if (dr.update(refreshes / 60)) changes++;
    }
    return { changes, late: late / frames };
  };

  it('finds the size that fits, though a step toward it makes nothing faster yet', () => {
    const dr = new DynamicResolution(0.75, 1.5);
    // On time below a ratio of about 1.2; at 1.25, the first step down, still every other refresh.
    const seen = waiting(dr, (p) => 5 + 18 * (p / 1.5) ** 2);
    expect(seen.late).toBeLessThan(0.06);
    expect(dr.pixelRatio).toBeGreaterThan(1);
    expect(dr.pixelRatio).toBeLessThan(1.25);
  });

  it('leaves the size alone once it fits, instead of trying the next one up again and again', () => {
    // Just too slow at the top. (It used to go up and down every two or three seconds.)
    const seen = waiting(new DynamicResolution(0.75, 1.5), (p) => 5 + 13 * (p / 1.5) ** 2);
    expect(seen.late).toBeLessThan(0.06);
    expect(seen.changes).toBeLessThanOrEqual(16);
  });

  it('goes back up by itself after a slow stretch', () => {
    const dr = new DynamicResolution(0.75, 1.5);
    run(dr, 1 / 28, 6);
    const low = dr.pixelRatio;
    run(dr, 1 / 60, 90);
    expect(dr.pixelRatio).toBeGreaterThanOrEqual(low);
    expect(dr.pixelRatio).toBe(1.5);
  });
});

describe('lit material', () => {
  const lambert = THREE.ShaderLib.lambert;
  const compile = (m: THREE.Material) => {
    const shader = { vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader, uniforms: {}, defines: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader;
  };

  it('is the stand-in Lambert material without a planet', () => {
    setPlanetLighting(null);
    const m = createLitMaterial({ color: 0x336699, vertexColors: true });
    expect(m).toBeInstanceOf(THREE.MeshLambertMaterial);
    const s = compile(m);
    expect(s.fragmentShader).toBe(lambert.fragmentShader);
  });

  it('takes the planet lighting, after the caller own hook, and recompiles when it changes', () => {
    setPlanetLighting(null);
    const m = createLitMaterial({ name: 'test' }) as PlanetLitMaterial;
    const keyBefore = m.customProgramCacheKey();
    const versionBefore = m.version;
    const sunDir = { value: new THREE.Vector3(0, 1, 0) };
    const uniforms = { uSunDir: sunDir };
    setPlanetLighting({ uniforms, defines: { SUN_STEPS: 4, SUN_SHADOWS: 1 } });
    expect(m.version).toBeGreaterThan(versionBefore);
    expect(m.customProgramCacheKey()).not.toBe(keyBefore);
    // The same uniforms and defines again (a quality tier switched to): the program stays.
    const versionLit = m.version;
    setPlanetLighting({ uniforms, defines: { SUN_STEPS: 4, SUN_SHADOWS: 1 } });
    expect(m.version).toBe(versionLit);
    // A caller's hook, as the stand-in world's ground uses: it must still apply, and first.
    const seen: string[] = [];
    m.onBeforeCompile = (shader) => {
      seen.push(shader.fragmentShader.includes('sunShadowMap(') ? 'after' : 'before');
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n// caller');
    };
    const s = compile(m);
    expect(seen).toEqual(['before']);
    expect(s.fragmentShader).toContain('// caller');
    expect(s.fragmentShader).toContain('sunShadowMap(vLitWorldPos');
    expect(s.fragmentShader).not.toContain('#include <lights_fragment_begin>');
    expect(s.vertexShader).toContain('vLitWorldPos = (modelMatrix * litWorld).xyz');
    expect(s.uniforms.uSunDir).toBe(sunDir);
    expect((s.defines as Record<string, number>).SUN_STEPS).toBe(4);
    // Different callers' hooks must not share a program.
    const other = createLitMaterial({ name: 'other' });
    expect(other.customProgramCacheKey()).not.toBe(m.customProgramCacheKey());
    // Clones are lit materials too.
    expect(m.clone()).toBeInstanceOf(PlanetLitMaterial);
    setPlanetLighting(null);
  });

  it('keeps a hook chained the usual three.js way (the buildings massing) from recursing', () => {
    setPlanetLighting({ uniforms: {}, defines: { SUN_STEPS: 4, SUN_SHADOWS: 1 } });
    const m = createLitMaterial({ name: 'chained' });
    const prev = m.onBeforeCompile;
    let calls = 0;
    m.onBeforeCompile = (shader, renderer) => {
      calls++;
      prev.call(m, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n// chained');
    };
    const s = compile(m);
    expect(calls).toBe(1);
    expect(s.fragmentShader).toContain('// chained');
    expect(s.fragmentShader).toContain('sunShadowMap(vLitWorldPos');
    setPlanetLighting(null);
  });
});
