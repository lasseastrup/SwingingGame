/** The post chain's targets (src/render/post/PostChain.ts), as far as they go without a GPU. */
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PostChain } from '../../src/render/post/PostChain';
import { gameQuality, type QualityTier } from '../../src/render/quality';
import { PlanetWorld } from '../../src/world/planet/PlanetWorld';

const renderer = { extensions: { has: () => true } } as unknown as THREE.WebGLRenderer;

describe("the post chain's targets", () => {
  const chain = new PostChain(renderer, new PlanetWorld().view.uniforms, gameQuality('high'));
  const depth = () => {
    const { width, height } = chain.scene.depthTexture!.image as { width: number; height: number };
    return [width, height];
  };

  it("keeps the scene's depth the scene's size, before anything can bind it at another", () => {
    // The clouds, drawn first, have it bound: allocated at its old size it blacks out the picture for good.
    for (const [w, h] of [[1688, 780], [844, 390], [390, 844], [1266, 585]]) {
      chain.setSize(w, h);
      expect([chain.scene.width, chain.scene.height]).toEqual([w, h]);
      expect(depth()).toEqual([w, h]);
    }
    for (const tier of ['low', 'medium', 'high', 'ultra'] as QualityTier[]) {
      chain.setQuality(gameQuality(tier));
      chain.setSize(1000 + tier.length, 500);
      expect(depth()).toEqual([1000 + tier.length, 500]);
      expect(chain.scene.samples).toBe(gameQuality(tier).planet.msaa);
    }
  });

  it('takes no memory for what a tier does not draw', () => {
    const bytes = (tier: QualityTier) => {
      chain.setQuality(gameQuality(tier));
      chain.setSize(1266, 585);
      return chain.bytes / 1266 / 585;
    };
    const [low, medium, high] = [bytes('low'), bytes('medium'), bytes('high')];
    // Bytes for every pixel of the screen: the scene with its depth, the picture, and little else on Low.
    expect(low).toBeLessThan(21);
    expect(medium).toBeLessThan(54);
    expect(high).toBeLessThan(80);
  });
});
