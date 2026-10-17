/**
 * Planet generation off the main thread (DESIGN §15.4 step 2): one request to Tiny Planet's
 * generator worker makes the terrain (belt flattened), the moon and the countryside props. Where
 * workers are unavailable (Node tests, old browsers) the same code runs inline.
 */
import { generateMoons, generateTerrain } from '../../vendor/tinyplanet/planet/generator';
import type { PlanetParams } from '../../vendor/tinyplanet/planet/params';
import type { GenRequest, GenResponse } from '../../vendor/tinyplanet/planet/protocol';
import { locatorFor, placeProps } from '../../vendor/tinyplanet/planet/props';
import { gamePropOptions, gameShapeParams, planetScale, PROP_BUDGET } from './config';

let nextId = 1;

export function planetRequest(p: PlanetParams): GenRequest {
  return {
    id: nextId++,
    shape: gameShapeParams(p),
    terrain: true,
    moons: p.moons > 0,
    preview: false,
    props: { params: p, maxInstances: PROP_BUDGET, options: gamePropOptions(planetScale(p)) },
  };
}

/** Generate in the calling thread (tests, bots, and the fallback without workers). */
export function generatePlanetSync(req: GenRequest): GenResponse {
  const t0 = performance.now();
  const res: GenResponse = { id: req.id, ok: true, preview: req.preview, ms: 0 };
  if (req.terrain) {
    res.terrain = generateTerrain(req.shape, req.preview);
    if (req.props) {
      const t1 = performance.now();
      res.props = placeProps(res.terrain.mesh, req.props.params, req.props.maxInstances, req.props.options);
      res.propsMs = performance.now() - t1;
      res.locator = locatorFor(res.terrain.mesh).grid;
    }
  }
  if (req.moons) res.moons = generateMoons(req.shape.seed, req.shape.moons, req.shape.lowPoly);
  res.ms = performance.now() - t0;
  return res;
}

/** Generate in Tiny Planet's worker; resolves with its response (meshes arrive as transferables). */
export function generatePlanet(req: GenRequest): Promise<GenResponse> {
  if (typeof Worker === 'undefined') return Promise.resolve(generatePlanetSync(req));
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../../vendor/tinyplanet/planet/worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(generatePlanetSync(req));
      return;
    }
    worker.onmessage = (e: MessageEvent<GenResponse>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data);
      else reject(new Error(`planet generation failed: ${e.data.error}`));
    };
    worker.onerror = (e) => {
      worker.terminate();
      console.warn('Planet worker failed, generating on the main thread', e.message);
      resolve(generatePlanetSync(req));
    };
    worker.postMessage(req);
  });
}
