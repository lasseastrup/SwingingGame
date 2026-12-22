/** Loose things (contracts/life.ts, VISION §6). Placeholder: nothing to knock over yet. */
import { Group } from 'three';
import type { LifeContext, PropSystem } from '../../contracts/life';

export function createProps(_ctx: LifeContext): PropSystem {
  return {
    root: new Group(),
    update() {},
    onEvent() {},
    setQuality() {},
    dispose() {},
    strike: () => 0,
    nearest: () => false,
    spawn: () => -1,
    where: () => false,
    remove() {},
  };
}
