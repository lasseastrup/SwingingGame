/** When the planet's shadow map is drawn (src/render/shadows.ts): a piece a frame, and all at once only when it must be. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { SunShadows, shadowUniforms, type ShadowFrame } from '../../src/render/shadows';
import { SHADOW_LAYER } from '../../src/vendor/tinyplanet/render/SunShadow';

/** A renderer that draws nothing and counts what it was asked to. */
function counting(): { renderer: THREE.WebGLRenderer; draws: () => number } {
  let n = 0;
  let target: unknown = null;
  const renderer = {
    autoClear: true,
    capabilities: { maxTextureSize: 100 },
    getRenderTarget: () => target,
    setRenderTarget: (t: unknown) => void (target = t),
    clear() {},
    render: () => void n++,
  } as unknown as THREE.WebGLRenderer;
  return {
    renderer,
    draws: () => {
      const d = n;
      n = 0;
      return d;
    },
  };
}

const turned = (degrees: number) => new THREE.Vector3(1, 0.3, 0).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (degrees * Math.PI) / 180);

describe('the shadows of a moving sun', () => {
  const scene = new THREE.Scene();
  // Twelve casters, each a slice of its own.
  for (let i = 0; i < 12; i++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9 * 60_000), 3));
    const m = new THREE.Mesh(g);
    m.layers.enable(SHADOW_LAYER);
    scene.add(m);
  }
  let shadows: SunShadows;
  let gpu: ReturnType<typeof counting>;
  const frame: ShadowFrame = { sun: turned(0), moon: new THREE.Vector3(0, 1, 0), night: false, rate: 0, focus: null, ahead: new THREE.Vector3(0, 0, -1), snap: true };
  const draw = (dt = 1 / 60) => {
    shadows.render(gpu.renderer, scene, frame, dt);
    return gpu.draws();
  };
  beforeEach(() => {
    gpu = counting();
    shadows = new SunShadows(shadowUniforms(), { mapSize: 64, nearSize: 64, wide: 128, taps: 9 });
    Object.assign(frame, { sun: turned(0), night: false, rate: 0, snap: true });
    expect(draw()).toBe(12);
    frame.snap = false;
  });

  it('draws nothing while the sun stands still, cut or no cut', () => {
    for (let i = 0; i < 100; i++) {
      frame.snap = i % 10 === 0;
      expect(draw()).toBe(0);
    }
  });

  it('follows a day on cycle with a slice every other frame, and never falls a degree behind', () => {
    const rate = (2 * Math.PI) / 720;
    frame.rate = rate;
    let most = 0, sum = 0;
    for (let t = 0; t < 30; t += 1 / 60) {
      frame.sun = turned((-t * rate * 180) / Math.PI);
      const d = draw();
      most = Math.max(most, d);
      sum += d;
      expect((shadows.lag(frame.sun) * 180) / Math.PI).toBeLessThan(1);
    }
    expect(most).toBe(1);
    expect(sum).toBeGreaterThan(200);
  });

  it('keeps up with a story that winds the sun on, a cut every frame, without a frame that draws it all', () => {
    const rate = 0.039;
    frame.rate = rate;
    frame.snap = true;
    for (let t = 0; t < 9; t += 1 / 60) {
      frame.sun = turned((-t * rate * 180) / Math.PI);
      expect(draw()).toBeLessThanOrEqual(3);
      expect((shadows.lag(frame.sun) * 180) / Math.PI).toBeLessThan(1.5);
    }
  });

  it('draws all of it at a cut to another time, or to the Moon', () => {
    frame.sun = turned(40);
    frame.snap = true;
    expect(draw()).toBe(12);
    expect(shadows.lag(frame.sun)).toBeLessThan(1e-6);
    frame.night = true;
    expect(draw()).toBe(12);
    expect(shadows.byMoon).toBe(true);
  });

  it('asks for no picture wider than the device can hold', () => {
    const bytes = (map: number, near: number) => 6 * map * map + 6 * near * near;
    // A hundred texels, says `counting`: two squares side by side are fifty each.
    expect(shadows.bytes).toBe(bytes(64, 50));
    shadows.setSettings({ mapSize: 256, nearSize: 256, wide: 128, taps: 9 });
    expect(shadows.bytes).toBe(bytes(100, 50));
    // A map of another size is drawn afresh.
    expect(draw()).toBe(12);
    expect(draw()).toBe(0);
  });

  it('hands over to the Moon at nightfall a few slices at a time', () => {
    frame.night = true;
    let frames = 0;
    while (!shadows.byMoon && frames < 100) {
      expect(draw()).toBeLessThanOrEqual(3);
      frames++;
    }
    expect(frames).toBeLessThan(12);
  });
});
