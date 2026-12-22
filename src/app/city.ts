/**
 * The city's layout and roads for a seed (workstream B's generators), in the city worker when
 * there is one, otherwise on this thread a stage at a time. Two promises, because the buildings can
 * start as soon as the layout exists, long before the roads are bent.
 */
import type { CityLayout } from '../contracts/city';
import { generateCityPlan } from '../world/layout/index';
import { cityOutlineFor } from '../world/planet/config';
import { buildCityRoads, type RoadChunkData } from '../world/roads/index';
import { buildFarRoads } from '../world/roads/far';
import type { GroundLight } from '../world/roads/light';
import type { CityRoadsData, CityWorkerReply } from './cityData';

export interface CityGeneration {
  /** The layout, and how long it took to make (ms, in the worker or here). */
  layout: Promise<{ layout: CityLayout; ms: number }>;
  roads: Promise<{ roads: CityRoadsData; ms: number }>;
  /** The roads for views from altitude (world/roads/far.ts), after the city's own. */
  far: Promise<{ chunks: RoadChunkData[]; ms: number }>;
  inWorker: boolean;
  /** Stop the worker (both promises are settled by then, or never will be). */
  dispose(): void;
}

export function generateCity(seed: number, useWorker = typeof Worker !== 'undefined'): CityGeneration {
  if (useWorker) {
    try {
      return inWorker(seed);
    } catch (err) {
      console.warn('City worker unavailable, building the city on the main thread', err);
    }
  }
  return inline(seed);
}

function inWorker(seed: number): CityGeneration {
  const worker = new Worker(new URL('./cityWorker.ts', import.meta.url), { type: 'module', name: 'city' });
  let resolveLayout!: (v: { layout: CityLayout; ms: number }) => void;
  let resolveRoads!: (v: { roads: CityRoadsData; ms: number }) => void;
  let resolveFar!: (v: { chunks: RoadChunkData[]; ms: number }) => void;
  let reject!: (e: Error) => void;
  const failed = new Promise<never>((_, r) => (reject = r));
  const layout = Promise.race([new Promise<{ layout: CityLayout; ms: number }>((r) => (resolveLayout = r)), failed]);
  const roads = Promise.race([new Promise<{ roads: CityRoadsData; ms: number }>((r) => (resolveRoads = r)), failed]);
  const far = Promise.race([new Promise<{ chunks: RoadChunkData[]; ms: number }>((r) => (resolveFar = r)), failed]);
  far.catch(() => undefined);
  // Whoever awaits only one of the two must not leave the other's rejection unhandled.
  failed.catch(() => undefined);
  worker.onmessage = (e: MessageEvent<CityWorkerReply>) => {
    const m = e.data;
    if (m.type === 'layout') resolveLayout({ layout: m.layout, ms: m.ms });
    else if (m.type === 'roads') resolveRoads({ roads: m.roads, ms: m.ms });
    else if (m.type === 'far') {
      resolveFar({ chunks: m.chunks, ms: m.ms });
      worker.terminate();
    } else reject(new Error(`city worker: ${m.message}`));
  };
  worker.onerror = (e) => reject(new Error(`city worker: ${e.message}`));
  worker.postMessage({ seed });
  return { layout, roads, far, inWorker: true, dispose: () => worker.terminate() };
}

function inline(seed: number): CityGeneration {
  // Each stage in its own task, so the loader can paint between them.
  const later = () => new Promise<void>((r) => setTimeout(r, 0));
  const planned = later().then(() => {
    const t0 = performance.now();
    const plan = generateCityPlan(seed, cityOutlineFor(seed));
    return { plan, ms: performance.now() - t0 };
  });
  const layout = planned.then(({ plan, ms }) => ({ layout: plan.layout, ms }));
  let light: GroundLight | undefined;
  const roads = planned.then(async ({ plan }) => {
    await later();
    const t0 = performance.now();
    const r = buildCityRoads(plan);
    light = r.light;
    return { roads: { chunks: r.chunks, furniture: r.furniture, stats: r.stats }, ms: performance.now() - t0 };
  });
  const far = Promise.all([planned, roads]).then(async ([{ plan }]) => {
    await later();
    const f = buildFarRoads(plan, light);
    return { chunks: f.chunks, ms: f.stats.buildMs };
  });
  return { layout, roads, far, inWorker: false, dispose: () => undefined };
}
