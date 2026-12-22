/**
 * The city's layout and roads, made off the main thread (DESIGN §15.4 step 2.2, §15.7 "no mesh
 * building on the main thread"). The layout goes back first, so the buildings workers can start
 * on it while this one bends the roads; the road chunks' typed arrays are transferred, not copied.
 */
import { generateCityPlan } from '../world/layout/index';
import { cityOutlineFor } from '../world/planet/config';
import { buildCityRoads } from '../world/roads/index';
import { buildFarRoads } from '../world/roads/far';
import type { CityWorkerReply, CityWorkerRequest } from './cityData';
import { roadTransfers } from './cityData';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<CityWorkerRequest>) => void) | null;
  postMessage(message: CityWorkerReply, transfer?: Transferable[]): void;
};

scope.onmessage = (e) => {
  try {
    const t0 = performance.now();
    const plan = generateCityPlan(e.data.seed, cityOutlineFor(e.data.seed));
    const t1 = performance.now();
    scope.postMessage({ type: 'layout', layout: plan.layout, ms: t1 - t0 });
    const roads = buildCityRoads(plan);
    const data = { chunks: roads.chunks, furniture: roads.furniture, stats: roads.stats };
    scope.postMessage({ type: 'roads', roads: data, ms: performance.now() - t1 }, roadTransfers(data));
    // The roads for views from altitude: not needed to play, so after everything else.
    const far = buildFarRoads(plan, roads.light);
    scope.postMessage({ type: 'far', chunks: far.chunks, ms: far.stats.buildMs }, roadTransfers(far));
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err) });
  }
};
