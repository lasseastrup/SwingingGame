/**
 * Planet generation off the main thread (DESIGN §15.4 step 2): one request to the planet worker
 * (`worker.ts`) makes the terrain (flattened under the city), the moon, the countryside props and the render
 * patches of the terrain and the sea (`patches.ts`). Where workers are unavailable (Node tests, old
 * browsers) the same code runs inline.
 */
import { generateMoons, generateTerrain } from '../../vendor/tinyplanet/planet/generator';
import type { PlanetParams } from '../../vendor/tinyplanet/planet/params';
import type { GenRequest, GenResponse } from '../../vendor/tinyplanet/planet/protocol';
import { locatorFor, placeProps } from '../../vendor/tinyplanet/planet/props';
import { gamePropOptions, gameShapeParams, planetScale, PROP_BUDGET } from './config';
import { buildPatchIndex, type PatchIndex } from './patches';

let nextId = 1;

/** A generator request, plus what the render patches need to know about the sea. */
export interface PlanetRequest extends GenRequest {
  /** Patch the terrain and the sea for culling; the sea is what lies below `seaLevel` (terrain units) + 0.01. */
  patches?: { seaLevel: number; seaRadius: number };
}

/** The generator's response, plus the render patches. */
export interface PlanetResponse extends GenResponse {
  patches?: { terrain: PatchIndex; ocean: PatchIndex | null; ms: number };
}

export function planetRequest(p: PlanetParams, opts: { patches?: boolean } = {}): PlanetRequest {
  const scale = planetScale(p);
  return {
    id: nextId++,
    shape: gameShapeParams(p),
    terrain: true,
    moons: p.moons > 0,
    preview: false,
    props: { params: p, maxInstances: PROP_BUDGET, options: gamePropOptions(p, scale) },
    patches: opts.patches === false ? undefined : { seaLevel: p.seaLevel, seaRadius: scale.seaRadius },
  };
}

/** Generate in the calling thread (tests, bots, and the fallback without workers). */
export function generatePlanetSync(req: PlanetRequest): PlanetResponse {
  const t0 = performance.now();
  const res: PlanetResponse = { id: req.id, ok: true, preview: req.preview, ms: 0 };
  if (req.terrain) {
    res.terrain = generateTerrain(req.shape, req.preview);
    if (req.props) {
      const t1 = performance.now();
      res.props = placeProps(res.terrain.mesh, req.props.params, req.props.maxInstances, req.props.options);
      res.propsMs = performance.now() - t1;
      res.locator = locatorFor(res.terrain.mesh).grid;
    }
    const mesh = res.terrain.mesh;
    if (req.patches && mesh.indices) {
      const t2 = performance.now();
      const terrain = buildPatchIndex(mesh.positions, mesh.indices);
      // The sea: the triangles PlanetView's ocean draws (any corner within 0.01 of the sea level).
      const D = mesh.data;
      const limit = req.patches.seaLevel + 0.01;
      const ocean = buildPatchIndex(mesh.positions, mesh.indices, {
        keep: (a, b, c) => D[a * 4] < limit || D[b * 4] < limit || D[c * 4] < limit,
        radius: req.patches.seaRadius,
      });
      res.patches = { terrain, ocean: ocean.index.length ? ocean : null, ms: performance.now() - t2 };
    }
  }
  if (req.moons) res.moons = generateMoons(req.shape.seed, req.shape.moons, req.shape.lowPoly);
  res.ms = performance.now() - t0;
  return res;
}

/** Every buffer of a response, to hand over without copying. */
export function planetTransfers(res: PlanetResponse): Transferable[] {
  const out = new Set<ArrayBufferLike>();
  const mesh = res.terrain?.mesh;
  if (mesh) for (const a of [mesh.positions, mesh.normals, mesh.data, mesh.ao, mesh.indices]) if (a) out.add(a.buffer);
  for (const set of res.props?.sets ?? []) {
    for (const a of [set.positions, set.ups, set.forwards, set.scales, set.colors, set.colors2, set.variants]) out.add(a.buffer);
  }
  if (res.locator) out.add(res.locator.start.buffer).add(res.locator.items.buffer);
  for (const m of res.moons ?? []) for (const a of [m.mesh.positions, m.mesh.normals, m.mesh.data, m.mesh.ao, m.mesh.indices]) if (a) out.add(a.buffer);
  for (const p of [res.patches?.terrain, res.patches?.ocean]) if (p) for (const a of [p.index, p.start, p.count, p.spheres]) out.add(a.buffer);
  return [...out].filter((b): b is ArrayBuffer => b instanceof ArrayBuffer);
}

/** Generate in the planet worker; resolves with its response (arrays arrive as transferables). */
export function generatePlanet(req: PlanetRequest): Promise<PlanetResponse> {
  if (typeof Worker === 'undefined') return Promise.resolve(generatePlanetSync(req));
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'planet' });
    } catch {
      resolve(generatePlanetSync(req));
      return;
    }
    worker.onmessage = (e: MessageEvent<PlanetResponse>) => {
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
