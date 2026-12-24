/**
 * Everything alive in the city (contracts/life.ts), made together and driven in one order: the
 * traffic first (the crowd steps out of its way), then the people, the loose things, the sky and the
 * cast. The app updates it before the simulation steps, so moving solids are where they will be drawn.
 */
import type { Object3D } from 'three';
import type { GameEvent } from '../contracts/game';
import type { CrowdSystem, LifeContext, LifeFocus, PropSystem, SkyLifeSystem, TrafficSystem } from '../contracts/life';
import type { CastSystem } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import type { GameQuality } from '../render/quality';
import { createCast } from './cast/index';
import { createCrowd } from './crowd/index';
import { createProps } from './props/index';
import { createSkyLife } from './sky/index';
import { createTraffic } from './traffic/index';

/** People look out for a flying car this far ahead of it (m), and further the faster it comes. */
const HEADS_UP = 3;

export class CityLife {
  readonly traffic: TrafficSystem;
  readonly crowd: CrowdSystem;
  readonly props: PropSystem;
  readonly sky: SkyLifeSystem;
  readonly cast: CastSystem;
  /** Nobody is ever run over in this town, by whatever comes flying. */
  private readonly heads = (at: Readonly<Vec3>, velocity: Readonly<Vec3>): void => void this.crowd.dodge(at, velocity, HEADS_UP);

  constructor(readonly ctx: LifeContext) {
    this.traffic = createTraffic(ctx);
    this.crowd = createCrowd(ctx);
    this.props = createProps(ctx);
    this.sky = createSkyLife(ctx);
    this.cast = createCast(ctx);
  }

  get roots(): Object3D[] {
    return [this.traffic.root, this.crowd.root, this.props.root, this.sky.root, this.cast.root];
  }

  update(dt: number, focus: LifeFocus): void {
    this.traffic.update(dt, focus);
    this.traffic.hurtling?.(this.heads);
    this.crowd.update(dt, focus);
    this.props.update(dt, focus);
    this.sky.update(dt, focus);
    this.cast.update(dt, focus);
  }

  onEvent(e: GameEvent): void {
    this.traffic.onEvent(e);
    this.crowd.onEvent(e);
    this.props.onEvent(e);
    this.sky.onEvent(e);
  }

  setQuality(q: GameQuality): void {
    this.traffic.setQuality(q);
    this.crowd.setQuality(q);
    this.props.setQuality(q);
    this.sky.setQuality(q);
  }

  dispose(): void {
    for (const r of this.roots) r.removeFromParent();
    this.traffic.dispose();
    this.crowd.dispose();
    this.props.dispose();
    this.sky.dispose();
    this.cast.dispose();
  }
}

export function newLifeFocus(): LifeFocus {
  const v = () => ({ x: 0, y: 0, z: 0 });
  return {
    position: v(),
    velocity: v(),
    up: { x: 0, y: 1, z: 0 },
    heading: { x: 1, y: 0, z: 0 },
    speed: 0,
    supported: false,
    swinging: false,
    altitude: 0,
    camera: v(),
    cameraForward: { x: 1, y: 0, z: 0 },
    fame: 0,
    night: 0,
    lift: 0,
    time: 0,
  };
}
