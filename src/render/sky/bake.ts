/**
 * The sky's tables: the air (`../air.ts`) and the noise (`noise.ts`), worked out once, in a worker of
 * their own while the planet's and the city's are busy, so they cost the load nothing. Where there are
 * no workers (Node, old browsers) the same code runs inline.
 */
import { bakeAir, type AirTables } from '../air';
import { bakeFlow, bakeShapes } from './noise';

export interface SkyTables {
  air: AirTables;
  shapes: Uint8Array;
  flow: Uint8Array;
  /** Time in the worker (ms). */
  ms: number;
}

export function bakeSkySync(): SkyTables {
  const t0 = performance.now();
  const air = bakeAir();
  const shapes = bakeShapes();
  const flow = bakeFlow();
  return { air, shapes, flow, ms: performance.now() - t0 };
}

export function bakeSky(): Promise<SkyTables> {
  if (typeof Worker === 'undefined') return Promise.resolve(bakeSkySync());
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'sky' });
    } catch {
      resolve(bakeSkySync());
      return;
    }
    worker.onmessage = (e: MessageEvent<SkyTables>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = () => {
      worker.terminate();
      resolve(bakeSkySync());
    };
    worker.postMessage(0);
  });
}
