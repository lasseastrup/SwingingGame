/**
 * Looking at a sheet of paper that is bigger than the screen: how far one can lean in, where it stops,
 * what a pinch does, and how the eye travels from one place to another. Pure; `map.ts` moves the
 * picture accordingly.
 */
import { clamp01 } from '../motion';
import { SHEET_RECT as S } from './mapPlan';

/** The place on the sheet (m) in the middle of the screen, and CSS pixels to the metre. */
export interface Look {
  x: number;
  y: number;
  z: number;
}
export interface Size {
  w: number;
  h: number;
}
export interface Limits {
  /** The whole sheet, with some table round it. */
  least: number;
  /** The small print, in large print. */
  most: number;
}
/** What the buttons and the card leave free at each side (px). */
export interface Room {
  l: number;
  t: number;
  r: number;
  b: number;
}

export function limits(s: Size, rem: number): Limits {
  const least = Math.min((s.w * 0.86) / S.w, (s.h * 0.93) / S.h);
  return { least, most: Math.max(rem * 0.26, least * 2) };
}

const keep = (v: number, from: number, size: number, seen: number): number => (seen >= size ? from + size / 2 : Math.max(from + seen / 2, Math.min(from + size - seen / 2, v)));

/** The nearest look that keeps the paper on the screen; a little of the table may show at its edges. */
export function bounded(l: Look, s: Size, lim: Limits, out: Look): Look {
  const z = Math.max(lim.least, Math.min(lim.most, l.z));
  const table = Math.min(60, s.h * 0.12) / z;
  out.x = keep(l.x, S.x - table, S.w + 2 * table, s.w / z);
  out.y = keep(l.y, S.y - table, S.h + 2 * table, s.h / z);
  out.z = z;
  return out;
}

/** Lean in by `f` over a point of the screen: what is under it stays under it. */
export function leaned(l: Look, s: Size, lim: Limits, px: number, py: number, f: number, out: Look): Look {
  const z = Math.max(lim.least * 0.86, Math.min(lim.most * 1.12, l.z * f));
  const [dx, dy] = [px - s.w / 2, py - s.h / 2];
  out.x = l.x + dx / l.z - dx / z;
  out.y = l.y + dy / l.z - dy / z;
  out.z = z;
  return out;
}

/** On the way from one look to another, at `e` in 0 … 1: nearer evenly, and towards one point all the way, as a falling thing would. */
export function between(a: Look, b: Look, e: number, out: Look): Look {
  const k = clamp01(e);
  const z = a.z * (b.z / a.z) ** k;
  const far = 1 / a.z - 1 / b.z;
  const w = Math.abs(far) > 0.02 / b.z ? (1 / z - 1 / b.z) / far : 1 - k;
  out.x = b.x + (a.x - b.x) * w;
  out.y = b.y + (a.y - b.y) * w;
  out.z = z;
  return out;
}

/** From where some places can all be seen in what is free of the screen, no nearer than `z`. */
export function framing(places: readonly { x: number; z: number }[], s: Size, room: Room, lim: Limits, z: number, out: Look): Look {
  const xs = places.map((p) => p.x);
  const ys = places.map((p) => p.z);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Pins stand up from their places and want some paper round them.
  const near = Math.min(z, (s.w - room.l - room.r) / (x1 - x0 + 90), (s.h - room.t - room.b) / (y1 - y0 + 90));
  out.z = Math.max(lim.least, Math.min(lim.most, near));
  out.x = (x0 + x1) / 2 - (room.l - room.r) / 2 / out.z;
  out.y = (y0 + y1) / 2 - 12 - (room.t - room.b) / 2 / out.z;
  return bounded(out, s, lim, out);
}

/** Pins stood apart: none closer to another than `apart` metres, all as near to their places as that allows. */
export function spread(places: readonly { x: number; z: number }[], apart: number): { x: number; z: number }[] {
  const out = places.map((p) => ({ x: p.x, z: p.z }));
  for (let round = 0; round < 24; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const [a, b] = [out[i], out[j]];
        let [dx, dz] = [b.x - a.x, b.z - a.z];
        const d = Math.hypot(dx, dz);
        if (d >= apart - 0.01) continue;
        // In the very same place: side by side, each pair its own way.
        if (d < 0.01) [dx, dz] = [Math.cos(i * 2.4 + j), Math.sin(i * 2.4 + j)];
        const push = (apart - d) / 2 / (d < 0.01 ? 1 : d);
        a.x -= dx * push;
        a.z -= dz * push;
        b.x += dx * push;
        b.z += dz * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}

/** The route: a curve that leans to one side, in the pins' own pixels. */
export function route(ax: number, ay: number, bx: number, by: number): string {
  const [dx, dy] = [bx - ax, by - ay];
  const lean = Math.min(0.2, 40 / Math.max(1, Math.hypot(dx, dy)) + 0.08) * (dx < 0 ? 1 : -1);
  const [cx, cy] = [(ax + bx) / 2 - dy * lean, (ay + by) / 2 + dx * lean];
  return `M${ax.toFixed(1)} ${ay.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
}
