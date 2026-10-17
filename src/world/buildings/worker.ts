/**
 * The buildings worker (DESIGN §15.4): builds every lot's massing, colliders and anchors in one go, then keeps
 * the plans and builds shells and full detail on request, one at a time, in the order the main thread asks.
 */
import type { Lot } from '../../contracts/city';
import { buildCityData, transferables } from './massing';
import { buildShell } from './shell';
import type { LotPlan } from './lot';

export type ToWorker =
  | { type: 'city'; lots: Lot[]; indices?: number[]; slotBase?: number; slotLimit?: number }
  | { type: 'shell'; index: number; lod: 0 | 1; flat: boolean };

/** This worker's plans by their index in the whole city. */
const plans = new Map<number, LotPlan>();

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    if (m.type === 'city') {
      const r = buildCityData({ lots: m.lots }, { indices: m.indices, slotBase: m.slotBase, slotLimit: m.slotLimit });
      r.plans.forEach((p, i) => plans.set(m.indices ? m.indices[i] : i, p));
      post({ type: 'city', data: r.data }, transferables(r.data));
    } else if (m.type === 'shell') {
      const plan = plans.get(m.index);
      const s = plan ? buildShell(plan, m.index, m.lod, m.flat) : null;
      post({ type: 'shell', index: m.index, lod: m.lod, shell: s }, s ? [s.pos.buffer, s.nrm.buffer, s.col.buffer, s.win.buffer, s.idx.buffer] : []);
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? `${err.message}\n${err.stack}` : String(err), request: m.type === 'shell' ? { index: m.index, lod: m.lod } : null });
  }
};
