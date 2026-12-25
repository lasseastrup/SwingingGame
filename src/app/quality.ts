/**
 * The graphics-quality setting at run time (DESIGN §12.4, §15.7): a fixed tier, or Auto, which
 * starts on the device's tier and lets `DynamicResolution` move the pixel ratio with the frame
 * time, dropping a tier when even the lowest ratio is too slow. On a desktop that has had plenty to
 * spare for a while it climbs to Ultra (`Headroom`), and comes back down for good if that was too much.
 * A large screen is not drawn pixel for pixel (`fit`), and where the graphics card has let go of the picture
 * there is a tier that nothing goes above (`ease`).
 */
import type * as THREE from 'three';
import type { QualityLevel } from '../contracts/game';
import { GpuTimer } from '../render/gpuTimer';
import { DynamicResolution, Headroom, gameQuality, isMobileDevice, lowerTier, resolveQuality, stepTier, type GameQuality, type QualityTier } from '../render/quality';
import { pixelRatiosFor } from '../render/renderer';

/** What Auto has done since the setting was last chosen (for the ?stats=1 overlay). */
export interface AutoHistory {
  /** The tier Auto started on. */
  startTier: QualityTier;
  /** Pixel-ratio steps down and up, tiers dropped, and climbs to Ultra. */
  down: number;
  up: number;
  tierDrops: number;
  tierClimbs: number;
  /** The lowest pixel ratio it went to. */
  minPixelRatio: number;
}

export class QualityControl {
  quality: GameQuality;
  level: QualityLevel;
  /** As much as there may be, whatever the setting says; null: anything. */
  most: QualityTier | null = null;
  private dyn: DynamicResolution | null = null;
  /** What Auto knows of the time to spare; null: it does not climb (phones, a fixed tier, once bitten). */
  private headroom: Headroom | null = null;
  private gpu: Pick<GpuTimer, 'tick' | 'ms' | 'samples'> | null = null;
  /** The size of the picture on the screen (CSS pixels); a small one until somebody has said. */
  private readonly view = { width: 0, height: 0 };
  readonly auto: AutoHistory = { startTier: 'medium', down: 0, up: 0, tierDrops: 0, tierClimbs: 0, minPixelRatio: Infinity };

  constructor(level: QualityLevel) {
    this.level = level;
    this.quality = gameQuality(resolveQuality(level).tier);
    this.set(level);
  }

  get adaptive(): boolean {
    return this.dyn !== null;
  }

  /** Let the GPU's own clock have a say in how much there is to spare (or a stand-in's, in tests). */
  measure(by: THREE.WebGLRenderer | Pick<GpuTimer, 'tick' | 'ms' | 'samples'>): void {
    this.gpu = isMobileDevice() ? null : 'tick' in by ? by : GpuTimer.of(by);
  }

  /** The pixel-ratio range Auto moves in on this tier (equal ends when the setting is fixed). */
  get range(): { min: number; max: number } {
    const { min, max } = pixelRatiosFor(this.quality, this.view);
    return { min: this.dyn ? min : max, max };
  }

  /**
   * How large the picture is on the screen now (CSS pixels): the larger, the fewer pixels to each of them, from
   * some size on. Returns the ratio to draw it with. (A phone's is never that large: there it changes nothing.)
   */
  fit(width: number, height: number): number {
    const before = this.range;
    Object.assign(this.view, { width, height });
    const { min, max } = this.range;
    if (this.dyn && (min !== before.min || max !== before.max)) {
      // Whoever was as sharp as could be still is.
      if (this.dyn.pixelRatio > before.max - 1e-3) this.dyn.pixelRatio = max;
      this.dyn.setRange(min, max);
    }
    return this.pixelRatio;
  }

  /**
   * The graphics card has let go of the picture (DESIGN §15.8): a tier lower from here on, and no higher
   * again until somebody chooses otherwise. Returns true when the tier changed.
   */
  ease(): boolean {
    const { tier } = this.quality;
    this.most = stepTier(tier, -1) ?? tier;
    return this.set(this.level);
  }

  /** The player has made up their mind about the quality: nothing is held back any more. (`set` has to follow.) */
  free(): void {
    this.most = null;
  }

  /** Switch to a setting; returns true when the tier changed (the world must follow). */
  set(level: QualityLevel): boolean {
    const { tier: wanted, adaptive } = resolveQuality(level);
    const tier = this.most ? lowerTier(wanted, this.most) : wanted;
    const changed = tier !== this.quality.tier;
    this.level = level;
    if (changed) this.quality = gameQuality(tier);
    const { min, max } = pixelRatiosFor(this.quality, this.view);
    this.dyn = adaptive ? new DynamicResolution(min, max) : null;
    this.headroom = adaptive && !this.most && !isMobileDevice() ? new Headroom() : null;
    const a = this.auto;
    a.startTier = tier;
    a.down = a.up = a.tierDrops = a.tierClimbs = 0;
    a.minPixelRatio = max;
    return changed;
  }

  /** The pixel ratio to render at now. */
  get pixelRatio(): number {
    return this.dyn ? this.dyn.pixelRatio : this.range.max;
  }

  /**
   * Feed one frame's duration (s). 'resize': apply `pixelRatio`; 'tier': another tier is in
   * `quality` (and a new pixel ratio); null: nothing to do.
   */
  frame(dt: number): 'resize' | 'tier' | null {
    if (!this.dyn) return null;
    const before = this.dyn.pixelRatio;
    const r = this.dyn.update(dt);
    if (this.quality.tier === 'ultra' && (r === 'tierDown' || this.dyn.pixelRatio < before)) {
      // It was too much after all: back to High, as sharp as before, and no second try.
      this.headroom = null;
      return this.to('high', before, true);
    }
    if (r === 'resize') this.noteResize(before);
    if (r === 'tierDown') {
      const lower = stepTier(this.quality.tier, -1);
      return lower ? this.to(lower, before) : null;
    }
    if (this.quality.tier === 'high' && this.headroom) {
      this.gpu?.tick();
      if (this.headroom.update(dt, this.dyn.pixelRatio >= this.range.max - 1e-3, this.gpu)) {
        this.auto.tierClimbs++;
        return this.to('ultra', before, true);
      }
    }
    return r;
  }

  /** Go on with another tier; `sharp`: at its highest pixel ratio. */
  private to(tier: QualityTier, before: number, sharp = false): 'tier' {
    const down = tier !== 'ultra';
    this.quality = gameQuality(tier);
    const { min, max } = this.range;
    if (sharp) this.dyn = new DynamicResolution(min, max);
    else this.dyn!.setRange(min, max);
    if (down) this.auto.tierDrops++;
    this.noteResize(before);
    return 'tier';
  }

  private noteResize(before: number): void {
    const now = this.pixelRatio;
    const a = this.auto;
    if (now < before) a.down++;
    else if (now > before) a.up++;
    a.minPixelRatio = Math.min(a.minPixelRatio, now);
  }
}
