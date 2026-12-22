/** The sky's traffic (contracts/life.ts, VISION §6). Placeholder: an empty sky. */
import { Group } from 'three';
import type { LifeContext, SkyLifeSystem } from '../../contracts/life';

export function createSkyLife(ctx: LifeContext): SkyLifeSystem {
  const blimp = ctx.bodies.add('blimp');
  return {
    root: new Group(),
    blimp,
    update() {},
    onEvent() {},
    setQuality() {},
    dispose() {
      ctx.bodies.remove(blimp);
    },
    blimpText() {},
  };
}
