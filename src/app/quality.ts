/**
 * The graphics-quality setting at run time (DESIGN §12.4, §15.7): a fixed tier, or Auto, which
 * starts on the device's tier and lets `DynamicResolution` move the pixel ratio with the frame
 * time, dropping a tier when even the lowest ratio is too slow.
 */
import type { QualityLevel } from '../contracts/game';
import { DynamicResolution, gameQuality, resolveQuality, stepTier, type GameQuality, type QualityTier } from '../render/quality';
import { pixelRatioFor } from '../render/renderer';

/** What Auto has done since the setting was last chosen (for the ?stats=1 overlay). */
export interface AutoHistory {
  /** The tier Auto started on. */
  startTier: QualityTier;
  /** Pixel-ratio steps down and up, and tiers dropped. */
  down: number;
  up: number;
  tierDrops: number;
  /** The lowest pixel ratio it went to. */
  minPixelRatio: number;
}

export class QualityControl {
  quality: GameQuality;
  level: QualityLevel;
  private dyn: DynamicResolution | null = null;
  readonly auto: AutoHistory = { startTier: 'medium', down: 0, up: 0, tierDrops: 0, minPixelRatio: Infinity };

  constructor(level: QualityLevel) {
    this.level = level;
    this.quality = gameQuality(resolveQuality(level).tier);
    this.set(level);
  }

  get adaptive(): boolean {
    return this.dyn !== null;
  }

  /** The pixel-ratio range Auto moves in on this tier (equal ends when the setting is fixed). */
  get range(): { min: number; max: number } {
    const max = pixelRatioFor(this.quality);
    return { min: this.dyn ? Math.min(this.quality.minPixelRatio, max) : max, max };
  }

  /** Switch to a setting; returns true when the tier changed (the world must follow). */
  set(level: QualityLevel): boolean {
    const { tier, adaptive } = resolveQuality(level);
    const changed = tier !== this.quality.tier;
    this.level = level;
    if (changed) this.quality = gameQuality(tier);
    const max = pixelRatioFor(this.quality);
    this.dyn = adaptive ? new DynamicResolution(Math.min(this.quality.minPixelRatio, max), max) : null;
    const a = this.auto;
    a.startTier = tier;
    a.down = a.up = a.tierDrops = 0;
    a.minPixelRatio = max;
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
    const before = this.dyn.pixelRatio;
    const r = this.dyn.update(dt);
    if (r === 'resize') this.noteResize(before);
    if (r !== 'tierDown') return r;
    const lower = stepTier(this.quality.tier, -1);
    if (!lower) return null;
    this.quality = gameQuality(lower);
    const { min, max } = this.range;
    this.dyn.setRange(min, max);
    this.auto.tierDrops++;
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
