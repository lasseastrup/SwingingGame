import { generateMoons, generateTerrain, type MeshData } from './generator';
import { locatorFor, placeProps, type PropPlacement } from './props'; // SWING: props in the worker
import type { GenRequest, GenResponse } from './protocol';

/** Minimal typing for the dedicated worker scope (avoids pulling in the WebWorker lib next to DOM). */
interface WorkerScope {
  onmessage: ((event: MessageEvent<GenRequest>) => void) | null;
  postMessage(message: GenResponse, transfer?: Transferable[]): void;
}

const ctx = self as unknown as WorkerScope;

function transferablesOf(mesh: MeshData, out: Transferable[]): void {
  out.push(mesh.positions.buffer, mesh.normals.buffer, mesh.data.buffer, mesh.ao.buffer);
  if (mesh.indices) out.push(mesh.indices.buffer);
}

// SWING: prop sets travel back as transferables too.
function propTransferables(placement: PropPlacement, out: Transferable[]): void {
  for (const set of placement.sets) {
    out.push(set.positions.buffer, set.ups.buffer, set.forwards.buffer, set.scales.buffer, set.colors.buffer, set.colors2.buffer, set.variants.buffer);
  }
}

ctx.onmessage = (event: MessageEvent<GenRequest>) => {
  const req = event.data;
  const t0 = performance.now();
  try {
    const response: GenResponse = { id: req.id, ok: true, preview: req.preview, ms: 0 };
    const transfer: Transferable[] = [];
    if (req.terrain) {
      response.terrain = generateTerrain(req.shape, req.preview);
      transferablesOf(response.terrain.mesh, transfer);
      // SWING: place props on the same mesh before it is handed back.
      if (req.props) {
        const t1 = performance.now();
        response.props = placeProps(response.terrain.mesh, req.props.params, req.props.maxInstances, req.props.options);
        response.propsMs = performance.now() - t1;
        propTransferables(response.props, transfer);
        response.locator = locatorFor(response.terrain.mesh).grid;
        transfer.push(response.locator.start.buffer, response.locator.items.buffer);
      }
    }
    if (req.moons) {
      response.moons = generateMoons(req.shape.seed, req.shape.moons, req.shape.lowPoly);
      for (const m of response.moons) transferablesOf(m.mesh, transfer);
    }
    response.ms = performance.now() - t0;
    ctx.postMessage(response, transfer);
  } catch (err) {
    const response: GenResponse = { id: req.id, ok: false, preview: req.preview, ms: 0, error: String(err) };
    ctx.postMessage(response);
  }
};
