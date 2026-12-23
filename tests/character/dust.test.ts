import { describe, expect, it } from 'vitest';
import { type InstancedBufferGeometry, Vector3 } from 'three';
import { LOOK } from '../../src/fx/looks';
import { play } from './helpers';

/**
 * Dust (DESIGN §14): small puffs at the feet that never hang in front of the hero. A landing in the street
 * with the chase camera behind, as in the game: the puffs stay few and small, and the particles' near-camera
 * fade follows the camera's distance to the hero, so whatever is left behind fades before it reaches the lens.
 */
describe('dust', () => {
  it('is a few small puffs, faded out between the camera and the hero', () => {
    let landed = false;
    let most = 0;
    let largest = 0;
    let checkedFade = 0;
    const cam = new Vector3();
    play(
      'landing',
      2.5,
      60,
      (f) => {
        if (f.events.some((e) => e.type === 'landed')) landed = true;
        const fx = f.fx!;
        const { numbers, stride, material, mesh } = fx.particles;
        const now = material.uniforms.uNow.value as number;
        let puffs = 0;
        for (let k = 0; k < (mesh.geometry as InstancedBufferGeometry).instanceCount * stride; k += stride) {
          // Alive (born at 3, for 7 seconds), and a puff (16: the look). Half-widths at 8 and 9.
          const age = now - numbers[k + 3];
          if (age < 0 || age >= numbers[k + 7] || numbers[k + 16] % 64 !== LOOK.puff) continue;
          puffs++;
          largest = Math.max(largest, numbers[k + 8], numbers[k + 9]);
        }
        most = Math.max(most, puffs);
        // The helper's chase camera: 6 m behind the hero, 2 m up.
        cam.copy(f.hero.frame.position).addScaledVector(f.hero.frame.forward, -6).addScaledVector(f.hero.frame.up, 2);
        const d = cam.distanceTo(f.hero.frame.position);
        expect(fx.particles.nearFade.x).toBeCloseTo(0.45 * d, 3);
        expect(fx.particles.nearFade.y).toBeCloseTo(0.75 * d, 3);
        checkedFade++;
      },
      true,
    );
    expect(landed).toBe(true);
    expect(checkedFade).toBeGreaterThan(100);
    // A landing at street level kicks up at most 16 puffs (plus the odd footstep's).
    expect(most).toBeLessThanOrEqual(20);
    expect(most).toBeGreaterThan(4);
    // Never more than 0.7 m across.
    expect(largest).toBeLessThanOrEqual(0.35);
  });
});
