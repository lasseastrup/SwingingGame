/** The people of Handover (contracts/life.ts, VISION §6). See Crowd.ts. */
import type { CrowdSystem, LifeContext } from '../../contracts/life';
import { Crowd } from './Crowd';

export function createCrowd(ctx: LifeContext): CrowdSystem {
  return new Crowd(ctx);
}
