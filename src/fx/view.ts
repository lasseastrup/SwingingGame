/**
 * `EffectsView` (contracts/systems.ts): speed lines, the flow trail, the release ring, dust, spray
 * and the anchor markers (DESIGN §14). See src/character/index.ts for how the app drives it.
 */
import * as THREE from 'three';
import type { EffectsView } from '../contracts/systems';
import type { GameEvent, PlayerSnapshot, Settings } from '../contracts/game';
import { DEFAULT_SETTINGS } from '../contracts/game';
import { FrameState } from '../character/frame';
import type { HeroView } from '../character/view';

export interface EffectsOptions {
  /** The hero, for effects at the hands and feet. Without it they come from the centre of mass. */
  hero?: HeroView;
}

export class FxView implements EffectsView {
  readonly root = new THREE.Group();
  readonly frame = new FrameState();
  settings: Settings = { ...DEFAULT_SETTINGS };

  constructor(readonly options: EffectsOptions = {}) {
    this.root.name = 'effects';
  }

  update(prev: PlayerSnapshot, next: PlayerSnapshot, alpha: number, dt: number, camera: THREE.PerspectiveCamera): void {
    this.frame.set(prev, next, alpha);
    void dt;
    void camera;
  }

  onEvent(e: GameEvent): void {
    void e;
  }

  applySettings(s: Settings): void {
    this.settings = { ...s };
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}

export function createEffectsView(options: EffectsOptions = {}): FxView {
  return new FxView(options);
}
