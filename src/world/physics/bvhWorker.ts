/**
 * Builds the collision BVH off the main thread (staticWorld.ts, "Building the BVH elsewhere"): on
 * the main thread it took a few hundred milliseconds as the city arrived under the menu. The merged
 * colliders' positions and index come in, and go back with the BVH's node buffers, all transferred.
 */
import { buildColliderBVH } from './staticWorld';

export interface BVHRequest {
  position: Float32Array;
  index: Uint32Array | Uint16Array;
}

export type BVHResponse = ({ ok: true } & ReturnType<typeof buildColliderBVH>) | { ok: false; error: string };

self.onmessage = (e: MessageEvent<BVHRequest>) => {
  const post = (m: BVHResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
  try {
    const data = buildColliderBVH(e.data.position, e.data.index);
    post({ ok: true, ...data }, [data.position.buffer, data.index.buffer, ...data.roots]);
  } catch (err) {
    post({ ok: false, error: String(err) });
  }
};
