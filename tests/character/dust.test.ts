import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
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
        const n = fx.particles.count;
        most = Math.max(most, n);
        const size = fx.particles.mesh.geometry.getAttribute('iSize').array as Float32Array;
        for (let i = 0; i < n; i++) largest = Math.max(largest, size[i]);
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
    // Never more than 0.7 m across (iSize is a half-size, in metres).
    expect(largest).toBeLessThanOrEqual(0.35);
  });
});
