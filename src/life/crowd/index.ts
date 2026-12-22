/** The people of Handover (contracts/life.ts, VISION §6). Placeholder: everybody is indoors. */
import { Group } from 'three';
import type { CrowdGroup, CrowdSystem, LifeContext } from '../../contracts/life';

export function createCrowd(_ctx: LifeContext): CrowdSystem {
  return {
    root: new Group(),
    update() {},
    onEvent() {},
    setQuality() {},
    dispose() {},
    setDensity() {},
    hands: () => 0,
    highFive() {},
    dodge: () => 0,
    react() {},
    gather: (o): CrowdGroup => ({ mood: o.mood, focus: { ...o.focus }, count: 0, disperse() {} }),
  };
}
