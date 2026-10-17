import type { MoonResult, TerrainResult } from './generator';
import type { PlanetParams, ShapeParams } from './params';
import type { LocatorGrid, PropOptions, PropPlacement } from './props';

/** SWING: ask the worker to place props on the terrain it just generated. */
export interface PropRequest {
  params: PlanetParams;
  maxInstances: number;
  options?: PropOptions;
}

export interface GenRequest {
  id: number;
  shape: ShapeParams;
  terrain: boolean;
  moons: boolean;
  preview: boolean;
  /** SWING: optional prop placement (needs `terrain`). */
  props?: PropRequest;
}

export interface GenResponse {
  id: number;
  ok: boolean;
  preview: boolean;
  ms: number;
  error?: string;
  terrain?: TerrainResult;
  moons?: MoonResult[];
  /** SWING: prop placement and its share of `ms`. */
  props?: PropPlacement;
  propsMs?: number;
  /** SWING: the terrain's direction lookup grid (built for the props), so it is not built twice. */
  locator?: LocatorGrid;
}
