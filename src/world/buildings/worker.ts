/**
 * The buildings worker (DESIGN §15.4): builds every lot's massing, colliders and anchors in one go, and then draws
 * the pictures behind the windows (rooms.ts), where the browser can draw off the main thread. The main thread lets
 * it go once it has both.
 */
import type { Lot } from '../../contracts/city';
import { buildCityData, transferables, type CityData } from './massing';
import { drawRooms } from './rooms';

export type ToWorker =
  | { type: 'city'; lots: Lot[]; indices?: number[]; slotBase?: number; slotLimit?: number }
  | { type: 'rooms' };

export type FromWorker =
  | { type: 'city'; data: CityData }
  /** Null where this browser has no canvas in a worker: the main thread draws it then. */
  | { type: 'rooms'; image: ReturnType<typeof drawRooms> | null }
  | { type: 'error'; message: string };

const post = (msg: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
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
    const { data } = buildCityData({ lots: m.lots }, { indices: m.indices, slotBase: m.slotBase, slotLimit: m.slotLimit });
    post({ type: 'city', data }, transferables(data));
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? `${err.message}\n${err.stack}` : String(err) });
  }
};

function offscreen(w: number, h: number): OffscreenCanvasRenderingContext2D {
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  if (!c) throw new Error('no 2D context');
  return c;
}
