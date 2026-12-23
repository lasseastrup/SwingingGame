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
    // 30 Hz whatever the resolution (iOS Low Power Mode): one step down, undone, then a long hold.
    const events = run(dr, 1 / 30, 15);
    expect(dr.pixelRatio).toBe(1.5);
    expect(events.length).toBeLessThanOrEqual(2);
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
