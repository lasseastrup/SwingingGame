/**
 * Graphics quality for the game (DESIGN §12.4, §15.7, §16): four tiers, plus Auto, which picks a
 * tier for the device and then adapts the render resolution to the frame rate.
 *
 * A tier is what the scene is drawn with (MSAA, shader defines, the pixel-ratio range, the shadow
 * maps) and what the post chain does with it (`post/PostChain.ts`): contact shadows, the sun's beams,
 * clouds, reflections in the wet, motion blur, depth of field, bloom. What the simulation
 * sees never depends on the tier: the terrain mesh frequency and the prop budget are fixed in
 * world/planet/config.ts, so the ground, the colliders and the tree anchors are the same on every
 * device and a recorded run replays anywhere.
 *
 * Lessons measured on iPhones (BuildingInterior) that the tiers follow: no `discard` in opaque
 * shaders, closed meshes with back faces culled, diffuse-only lighting (the planet lighting has no
 * specular term at all), fewer shadow taps on Low, and a pixel-ratio cap well under the screen's.
 *
 * Every tier compiles the same shader programs: what differs per tier inside a shader (the shadow
 * filter's taps, the steps of every march) is a uniform, and the defines are the same everywhere.
 * Switching tiers (in Settings, or Auto dropping one) then
 * changes uniforms, render-target sizes and the shadow maps, and compiles nothing: a recompile of
 * every program of the city and the planet takes seconds in software and is a long hitch on a phone.
 */
import type { QualityLevel } from '../contracts/game';
import type { QualitySettings } from '../vendor/tinyplanet/render/quality';

export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';

export interface GameQuality {
  tier: QualityTier;
  /** Tiny Planet's settings: MSAA samples, atmosphere steps, shader defines. */
  planet: QualitySettings;
  /** Render pixel ratio range; Auto moves between them, a fixed tier stays at the maximum. */
  maxPixelRatio: number;
  minPixelRatio: number;
  bloom: boolean;
  /** Planet-wide sun shadow map, in texels; drawn once per sun position (0 = no sun shadows). */
  shadowMapSize: number;
  /** Near shadow cascade round the hero, in texels; drawn every frame (0 = none). */
  cascadeSize: number;
  /** Half the cascade's width across the sun, in metres. */
  cascadeHalfExtent: number;
  /** Shadow filter: a 3×3 tent (4 taps), a 5×5 (9), or that with softness by distance (16). */
  shadowTaps: 4 | 9 | 16;
  /** Contact shadows from depth, at half resolution: slices through a pixel (0 = none), steps a side. */
  contact: { slices: number; steps: number };
  /** Samples along the view for the sun's beams through the haze (0 = none). */
  beams: number;
  /** The clouds' picture: its size as a fraction of the screen's (twice as large from space), and the most steps a ray takes through the layer. */
  clouds: { scale: number; steps: number };
  /** Steps of the reflections in wet streets (0: they mirror the sky alone). */
  wetSteps: number;
  /** Motion blur's samples (0 = none; the longest streaks take so many), and depth of field's. */
  motionTaps: number;
  bokehTaps: number;
  /** Raindrops and flakes in the air round the camera. */
  drops: number;
  /**
   * Countryside props closer than this (m) are drawn in full, farther ones as their far model
   * (world/planet/propLod.ts): where a 10 m tree is about 26 pixels tall at the tier's pixel ratio.
   */
  propNear: number;
  /** How far off street furniture (lamp posts, trees) is still drawn, against the distances in app/world.ts. */
  reach: number;
}

/**
 * Defines the planet's shaders and the lit material read (render/shaders/light.ts reads SUN_SHADOWS
 * alone; the others are Tiny Planet's, whose type wants them): the same on every tier.
 */
function defines(): QualitySettings['defines'] {
  return { SUN_STEPS: 6, CLOUD_OCTAVES: 4, SHADOW_OCTAVES: 2, CLOUD_SHADOWS: 0, SUN_SHADOWS: 1, SHADOW_TAPS: 16 };
}

/** The settings of one tier. */
export function gameQuality(tier: QualityTier): GameQuality {
  switch (tier) {
    case 'low':
      return {
        tier,
        planet: { level: 'low', maxPixelRatio: 1, msaa: 0, atmoSteps: 6, atmoLightSteps: 2, maxFrequency: 120, maxProps: 0, defines: defines() },
        maxPixelRatio: 1,
        minPixelRatio: 0.6,
        bloom: false,
        shadowMapSize: 1024,
        cascadeSize: 512,
        cascadeHalfExtent: 96,
        shadowTaps: 4,
        contact: { slices: 0, steps: 0 },
        beams: 0,
        clouds: { scale: 0.25, steps: 20 },
        wetSteps: 0,
        motionTaps: 0,
        bokehTaps: 16,
        drops: 1000,
        propNear: 150,
        reach: 0.8,
      };
    case 'medium':
      return {
        tier,
        planet: { level: 'medium', maxPixelRatio: 1.5, msaa: 2, atmoSteps: 10, atmoLightSteps: 3, maxFrequency: 120, maxProps: 0, defines: defines() },
        maxPixelRatio: 1.5,
        minPixelRatio: 0.75,
        bloom: true,
        shadowMapSize: 2048,
        cascadeSize: 1024,
        cascadeHalfExtent: 128,
        shadowTaps: 9,
        contact: { slices: 2, steps: 2 },
        beams: 5,
        clouds: { scale: 0.3, steps: 28 },
        wetSteps: 11,
        motionTaps: 0,
        bokehTaps: 26,
        drops: 2200,
        propNear: 220,
        reach: 1,
      };
    case 'ultra':
      return {
        tier,
        planet: { level: 'high', maxPixelRatio: 2, msaa: 4, atmoSteps: 14, atmoLightSteps: 5, maxFrequency: 120, maxProps: 0, defines: defines() },
        maxPixelRatio: 2,
        minPixelRatio: 1,
        bloom: true,
        shadowMapSize: 4096,
        cascadeSize: 4096,
        cascadeHalfExtent: 160,
        shadowTaps: 16,
        contact: { slices: 3, steps: 5 },
        beams: 16,
        clouds: { scale: 0.5, steps: 56 },
        wetSteps: 20,
        motionTaps: 20,
        bokehTaps: 64,
        drops: 6400,
        propNear: 450,
        reach: 1.7,
      };
    default:
      return {
        tier: 'high',
        planet: { level: 'high', maxPixelRatio: 2, msaa: 4, atmoSteps: 14, atmoLightSteps: 5, maxFrequency: 120, maxProps: 0, defines: defines() },
        maxPixelRatio: 2,
        minPixelRatio: 1,
        bloom: true,
        shadowMapSize: 2048,
        cascadeSize: 2048,
        cascadeHalfExtent: 128,
        shadowTaps: 16,
        contact: { slices: 2, steps: 3 },
        beams: 9,
        clouds: { scale: 0.4, steps: 38 },
        wetSteps: 15,
        motionTaps: 8,
        bokehTaps: 40,
        drops: 3800,
        propNear: 300,
        reach: 1,
      };
  }
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const touch = navigator.maxTouchPoints > 1;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touch && /Macintosh/.test(ua));
}

/** The tier Auto starts on: Medium on phones and tablets, High elsewhere. */
export function detectTier(): QualityTier {
  return isMobileDevice() ? 'medium' : 'high';
}

/** The tier for a setting, and whether the resolution should adapt (Auto only). */
export function resolveQuality(level: QualityLevel): { tier: QualityTier; adaptive: boolean } {
  return level === 'auto' ? { tier: detectTier(), adaptive: true } : { tier: level, adaptive: false };
}

/** The tier below or above, or null at either end. */
export function stepTier(tier: QualityTier, dir: -1 | 1): QualityTier | null {
  const order: QualityTier[] = ['low', 'medium', 'high', 'ultra'];
  return order[order.indexOf(tier) + dir] ?? null;
}

/** What a frame may cost the GPU on High (ms) for Ultra, about two and a half times that, to be in reach. */
const EASY_MS = 5;
/** Or, where nobody tells: frames this short (s), on a screen that shows a hundred and more a second. */
const EASY_DT = 1 / 100;
/** How long it must have been so (s): through a few streets, and not just under the menu's stars. */
const EASY_FOR = 14;

/**
 * Whether there is time to spare, and has been for a while: Auto's way up to Ultra. A frame that takes a
 * sixtieth of a second may have been done in a tenth of that, so it goes by the GPU's own clock
 * (`gpuTimer.ts`), or by a fast screen being kept up with.
 */
export class Headroom {
  private easy = 0;
  private seen = 0;
  private lately = true;

  /** Feed a frame's duration (s); `sharp`: drawn at the highest pixel ratio. True once it is time to climb. */
  update(dt: number, sharp: boolean, gpu: { ms: number; samples: number } | null): boolean {
    if (dt <= 0 || dt > 0.25) return false;
    if (gpu && gpu.samples > 0) {
      // An answer now and then: what the last one said holds until the next.
      if (gpu.samples !== this.seen) this.lately = gpu.ms < EASY_MS;
      this.seen = gpu.samples;
    } else this.lately = dt < EASY_DT;
    // A slow frame sets it back a little; slow ones in a row, to the start.
    if (sharp && this.lately && dt < 1 / 50) this.easy += dt;
    else this.easy = Math.max(0, this.easy - 6 * dt);
    return this.easy > EASY_FOR;
  }
}

/**
 * Dynamic resolution for Auto: lowers the pixel ratio when frames run long and raises it again
 * when there is headroom, and asks for a lower tier when even the lowest pixel ratio is too slow.
 *
 * A display capped at 30 Hz (iOS Low Power Mode) looks like a slow GPU from frame times alone. So
 * a step down that does not make frames any faster is undone, and the adapter holds still for a
 * while: lowering the resolution cannot beat a refresh-rate cap.
 */
export class DynamicResolution {
  pixelRatio: number;
  private readonly samples: number[] = [];
  private cooldown = 0;
  private hold = 0;
  private lastDown: { from: number; before: number } | null = null;
  private slowAtFloor = 0;

  constructor(
    private min: number,
    private max: number,
    private readonly window = 60,
  ) {
    this.pixelRatio = max;
  }

  setRange(min: number, max: number): void {
    this.min = min;
    this.max = max;
    this.pixelRatio = Math.min(max, Math.max(min, this.pixelRatio));
  }

  /**
   * Feed one frame's duration (s). Returns 'resize' when the pixel ratio changed, 'tierDown' when
   * even the lowest pixel ratio is too slow, otherwise null. (Frame intervals cannot show headroom
   * beyond the display's refresh rate, so it never asks for a higher one: see `Headroom`.)
   */
  update(dt: number): 'resize' | 'tierDown' | null {
    if (dt <= 0 || dt > 0.25) return null; // hitches (tab switches, loading) say nothing
    this.cooldown -= dt;
    this.hold -= dt;
    this.samples.push(dt);
    if (this.samples.length < this.window) return null;
    const sorted = this.samples.slice().sort((a, b) => a - b);
    this.samples.length = 0;
    // The median ignores the odd garbage-collection pause; the 80th percentile catches judder.
    const typical = 0.5 * sorted[Math.floor(sorted.length * 0.5)] + 0.5 * sorted[Math.floor(sorted.length * 0.8)];
    if (this.lastDown) {
      const { from, before } = this.lastDown;
      this.lastDown = null;
      if (typical > before * 0.95) {
        // No faster at a lower resolution: a refresh-rate cap, not the GPU. Undo and hold.
        this.pixelRatio = from;
        this.hold = 20;
        return 'resize';
      }
    }
    if (this.cooldown > 0 || this.hold > 0) return null;
    if (typical > 1 / 50) {
      if (this.pixelRatio > this.min + 1e-3) {
        this.lastDown = { from: this.pixelRatio, before: typical };
        this.pixelRatio = Math.max(this.min, this.pixelRatio - (typical > 1 / 35 ? 0.25 : 0.1));
        this.cooldown = 1.5;
        return 'resize';
      }
      if (++this.slowAtFloor >= 3) {
        this.slowAtFloor = 0;
        this.cooldown = 4;
        return 'tierDown';
      }
      return null;
    }
    this.slowAtFloor = 0;
    if (typical < 1 / 57 && this.pixelRatio < this.max - 1e-3) {
      this.pixelRatio = Math.min(this.max, this.pixelRatio + 0.1);
      this.cooldown = 2.5;
      return 'resize';
    }
    return null;
  }
}
