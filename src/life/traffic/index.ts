/** Traffic (contracts/life.ts, VISION §6). Placeholder: an empty city until the real one lands here. */
import { Group } from 'three';
import type { LifeContext, TrafficSystem } from '../../contracts/life';

export function createTraffic(_ctx: LifeContext): TrafficSystem {
  return {
    root: new Group(),
    update() {},
    onEvent() {},
    setQuality() {},
    dispose() {},
    setDensity() {},
    clear() {},
    push() {},
    honk() {},
    hire: () => null,
    release() {},
  };
}
