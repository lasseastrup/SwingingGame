/**
 * The buildings worker (DESIGN §15.4): builds every lot's massing, colliders and anchors in one go; then, off the
 * critical path, everything that stands on them (../dressing), and the pictures behind the windows (rooms.ts) and on
 * the signs (../signs/paint.ts), where the browser can draw off the main thread. The main thread lets it go once it
 * has them all.
 */
import type { Lot, StreetLine } from '../../contracts/city';
import { dressCityNow, dressTransfers, type DressingData } from '../dressing/assemble';
import { paintAtlas } from '../signs/paint';
import { planRoofs, type RoofPlan } from '../dressing/roofs';
import type { YardSpot } from '../dressing/yards';
import { planLot, type LotPlan } from './lot';
import { buildCityData, transferables, type CityData } from './massing';
import { drawRooms } from './rooms';

export type ToWorker =
  /** Build the lots `indices` names. `lots` is the whole city's: what goes on whose roof is decided for all of it. */
  | { type: 'city'; lots: Lot[]; indices: number[]; slotBase?: number; slotLimit?: number }
  /** Dress the whole city (one worker does it all, whoever built what). */
  | { type: 'dress'; streets: readonly StreetLine[]; squares: readonly YardSpot[] }
  | { type: 'rooms' }
  | { type: 'signs'; size: number };

export type FromWorker =
  | { type: 'city'; data: CityData }
  /** Null where this browser has no canvas in a worker: the main thread draws it then. */
  | { type: 'rooms'; image: ReturnType<typeof drawRooms> | null }
  | { type: 'signs'; image: ImageBitmap | null }
  | { type: 'dress'; data: DressingData }
  | { type: 'error'; message: string };

const post = (msg: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

/** What the city is built from: its dressing is asked for later. */
let plans: LotPlan[] = [];
let roofs: (RoofPlan | null)[] = [];

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'signs') {
    let image: ImageBitmap | null = null;
    try {
      const c = offscreen(m.size, m.size, false);
      for (const _ of paintAtlas(c, m.size)) void _;
      image = c.canvas.transferToImageBitmap();
    } catch {
      // As below.
    }
    post({ type: 'signs', image }, image ? [image] : []);
    return;
  }
  if (m.type === 'rooms') {
    let image: ReturnType<typeof drawRooms> | null = null;
    try {
      image = drawRooms(offscreen);
    } catch {
      // No OffscreenCanvas, or none with a 2D context (Safari before 16.4).
    }
    post({ type: 'rooms', image }, image ? [image.data.buffer] : []);
    return;
  }
  try {
    if (m.type === 'dress') {
      const data = dressCityNow({ plans, roofs, streets: m.streets, squares: m.squares });
      post({ type: 'dress', data }, dressTransfers(data));
      return;
    }
    plans = m.lots.map((lot) => planLot(lot));
    roofs = planRoofs(plans);
    const share = <T>(all: readonly T[]) => m.indices.map((i) => all[i]);
    const { data } = buildCityData({ lots: share(m.lots) }, { plans: share(plans), roofs: share(roofs), indices: m.indices, slotBase: m.slotBase, slotLimit: m.slotLimit });
    post({ type: 'city', data }, transferables(data));
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? `${err.message}\n${err.stack}` : String(err) });
  }
};

/** In main memory: what is drawn here is read once, and the graphics card has other things to do meanwhile. */
function offscreen(w: number, h: number, alpha = true): OffscreenCanvasRenderingContext2D {
  const c = new OffscreenCanvas(w, h).getContext('2d', { alpha, willReadFrequently: true });
  if (!c) throw new Error('no 2D context');
  return c;
}
