/** What the play layer is given: the city it reaches into, and the simulation it may push. */
import type { SimRuntime } from '../app/runtime';
import type { GameEvent } from '../contracts/game';
import type { BodyRegistry, CrowdSystem, PropSystem, TrafficSystem } from '../contracts/life';
import type { WorldQuery } from '../contracts/world';
import type { Crowns } from '../world/crowns';

export type PlaySim = Pick<
  SimRuntime,
  'current' | 'slapHeld' | 'slaps' | 'towed' | 'touches' | 'touchCount' | 'push' | 'setArms' | 'tow' | 'addFlow' | 'punch'
>;

export interface PlayWorld {
  query: WorldQuery;
  bodies: BodyRegistry;
  crowd: CrowdSystem;
  props: PropSystem;
  traffic: TrafficSystem;
  /** The crowns of the trees, where there are any. */
  crowns?: Crowns;
  emit(e: GameEvent): void;
}
