/**
 * A building's shell (LOD1: outer walls with real window openings, bands, plinth, canopies, details) or full
 * detail (LOD0: frames, sills and full details), in the building's own metres, packed compactly: Float32
 * positions, Int8 normals, Uint8 linear colours, 16-bit indices where they fit (DESIGN §15.7). Runs in the
 * buildings worker; the main thread only uploads.
 */
import { host, lod0Steps, lod1Steps, partyMemo, type GB } from '../../vendor/storey/storey.js';
import type { LotPlan } from './lot';
import { installWindowHooks } from './windows';

export interface ShellArrays {
  index: number;
  lod: 0 | 1;
  pos: Float32Array;
  nrm: Int8Array;
  col: Uint8Array;
  /** Per vertex: a window pane's light tag (windows.ts: 1 + the window's hash), 0 elsewhere. */
  win: Float32Array;
  idx: Uint16Array | Uint32Array;
  tris: number;
  /** Time spent generating and packing it (ms). */
  ms: number;
}

/**
 * Build a shell (lod 1) or full detail (lod 0). Null for a lot with no Storey building (a crane). A flat shell
 * (the default) draws plain windows as panes on a flat wall instead of cutting them out: a fifth of the
 * triangles, and since the massing's shader paints the same windows in the same places, the switch between the
 * two stays quiet.
 */
export function buildShell(plan: LotPlan, index: number, lod: 0 | 1, flat = true): ShellArrays | null {
  const it = shellJob(plan, index, lod, flat);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** The same, a storey at a time: each `next()` builds one storey, the last returns the arrays. */
export function* shellJob(plan: LotPlan, index: number, lod: 0 | 1, flat = true): Generator<void, ShellArrays | null> {
  const b = plan.building;
  if (!b) return null;
  let ms = 0;
  let t = performance.now();
  installWindowHooks();
  const it = lod === 0 ? lod0Steps(b, index) : lod1Steps(b, index);
  // The switch is module state: set it around every step, since another job may run between steps.
  const step = () => {
    const was = host.flatShell;
    host.flatShell = flat;
    try {
      return it.next();
    } finally {
      host.flatShell = was;
    }
  };
  let r = step();
  while (!r.done) {
    ms += performance.now() - t;
    yield;
    t = performance.now();
    r = step();
  }
  partyMemo.delete(b.id);
  const op: GB = r.value.op;
  const out = pack(op);
  ms += performance.now() - t;
  return { index, lod, ...out, ms };
}

function pack(op: GB): { pos: Float32Array; nrm: Int8Array; col: Uint8Array; win: Float32Array; idx: Uint16Array | Uint32Array; tris: number } {
  const nv = op.p.length / 3;
  const pos = new Float32Array(op.p);
  const nrm = new Int8Array(op.n.length);
  for (let i = 0; i < nrm.length; i++) nrm[i] = Math.round(op.n[i] * 127);
  const col = new Uint8Array(op.c.length);
  for (let i = 0; i < col.length; i++) col[i] = Math.round(Math.min(1, Math.max(0, op.c[i])) * 255);
  const win = Float32Array.from(op.wl);
  const idx = nv > 65535 ? new Uint32Array(op.i) : new Uint16Array(op.i);
  return { pos, nrm, col, win, idx, tris: op.i.length / 3 };
}
