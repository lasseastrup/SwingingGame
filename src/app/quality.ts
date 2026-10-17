/**
 * The graphics-quality setting at run time (DESIGN §12.4, §15.7): a fixed tier, or Auto, which
 * starts on the device's tier and lets `DynamicResolution` move the pixel ratio with the frame
 * time, dropping a tier when even the lowest ratio is too slow.
 */
import type { QualityLevel } from '../contracts/game';
import { DynamicResolution, gameQuality, resolveQuality, stepTier, type GameQuality } from '../render/quality';
import { pixelRatioFor } from '../render/renderer';

export class QualityControl {
  quality: GameQuality;
  level: QualityLevel;
  private dyn: DynamicResolution | null = null;

  constructor(level: QualityLevel) {
    this.level = level;
    this.quality = gameQuality(resolveQuality(level).tier);
    this.set(level);
  }

  get adaptive(): boolean {
    return this.dyn !== null;
  }

  /** Switch to a setting; returns true when the tier changed (the world must follow). */
  set(level: QualityLevel): boolean {
    const { tier, adaptive } = resolveQuality(level);
    const changed = tier !== this.quality.tier;
    this.level = level;
    if (changed) this.quality = gameQuality(tier);
    const max = pixelRatioFor(this.quality);
    this.dyn = adaptive ? new DynamicResolution(Math.min(this.quality.minPixelRatio, max), max) : null;
    return changed;
  }

  /** The pixel ratio to render at now. */
  get pixelRatio(): number {
    return this.dyn ? this.dyn.pixelRatio : pixelRatioFor(this.quality);
  }

  /**
   * Feed one frame's duration (s). 'resize': apply `pixelRatio`; 'tier': a lower tier is in
   * `quality` (and a new pixel ratio); null: nothing to do.
   */
  frame(dt: number): 'resize' | 'tier' | null {
    if (!this.dyn) return null;
    const r = this.dyn.update(dt);
    if (r !== 'tierDown') return r;
    const lower = stepTier(this.quality.tier, -1);
    if (!lower) return null;
    this.quality = gameQuality(lower);
    const max = pixelRatioFor(this.quality);
    this.dyn.setRange(Math.min(this.quality.minPixelRatio, max), max);
    return 'tier';
  }
}
