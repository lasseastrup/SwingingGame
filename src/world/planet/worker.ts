/**
 * The planet worker (DESIGN §15.4 step 2.1): the game's planet request, generated off the main
 * thread exactly as `generatePlanetSync` does it inline (terrain, moon, props, the props' surface
 * lookup, the render patches), and handed back as transferables. Tiny Planet's own worker
 * (vendor/tinyplanet/planet/worker.ts) makes the same terrain but knows nothing of the patches.
 */
import { generatePlanetSync, planetTransfers, type PlanetRequest, type PlanetResponse } from './generate';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<PlanetRequest>) => void) | null;
  postMessage(message: PlanetResponse, transfer?: Transferable[]): void;
};

scope.onmessage = (e) => {
  const req = e.data;
  try {
    const res = generatePlanetSync(req);
    scope.postMessage(res, planetTransfers(res));
  } catch (err) {
    scope.postMessage({ id: req.id, ok: false, preview: req.preview, ms: 0, error: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err) });
  }
};
