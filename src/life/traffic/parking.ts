/**
 * Where cars are parked: every place along the kerbs of the stretches that have parking, with the car
 * that has always stood there. The narrow streets take them half on the pavement; the avenues give
 * them their outer lane. Deterministic: it is the same green van outside the same door every time.
 */
import { mixSeed, mulberry32 } from '../../core/rng';
import { chartToLocal, frameAt, newFrame } from '../../world/chart';
import { ROAD_CLASSES, halfCarriageway } from '../../world/layout/params';
import { lineAt, type Roads } from './roads';
import { KIND, SPECS } from './specs';
import type { Works } from '../town';

export interface Slot {
  kind: number;
  /** 0…1, for whatever its owner likes to decide with it. */
  hash: number;
  /** The middle of the car on the ground, planet-local; unit forward and up (leaning, half on the kerb). */
  x: number;
  y: number;
  z: number;
  fx: number;
  fy: number;
  fz: number;
  ux: number;
  uy: number;
  uz: number;
}

/** Clear of the junctions, their crossings and whoever is turning (chart m). */
const CLEAR = 10.5;
const KERB = 0.15;

/** All of them, a stretch at a time. */
export function* layParking(roads: Roads, seed: number, out: Slot[], works: readonly Works[] = []): Generator<void> {
  const kinds = SPECS.flatMap((s, i) => (s.parked > 0 ? [i] : []));
  const total = kinds.reduce((a, k) => a + SPECS[k].parked, 0);
  const f = newFrame();
  const c = { x: 0, z: 0 };
  const d = { x: 0, z: 0 };
  let n = 0;
  for (const e of roads.edges) {
    const half = halfCarriageway(ROAD_CLASSES[e.cls]);
    for (const side of [1, -1]) {
      if (!(side > 0 ? e.parkRight : e.parkLeft)) continue;
      const r = mulberry32(mixSeed(seed, 0x51a7 + e.id * 2 + (side > 0 ? 1 : 0)));
      // On the kerb: half a car on the pavement, leaning. In the outer lane: a hand's width from it.
      const onKerb = e.cls === 'street';
      let s = e.from + CLEAR + r() * 3;
      while (s < e.to - CLEAR) {
        // Gaps: driveways, somebody who has just left, a place nobody dares to take.
        if (r() < 0.24) {
          s += 3 + r() * 5;
          continue;
        }
        let pick = r() * total;
        let kind = kinds[0];
        for (const k of kinds) {
          kind = k;
          pick -= SPECS[k].parked;
          if (pick <= 0) break;
        }
        // Scooters keep each other company.
        const many = kind === KIND.scooter ? 2 + Math.floor(r() * 3) : 1;
        const long = kind === KIND.scooter ? 0.95 : SPECS[kind].length;
        const stretch = (many * long + 0.4) / 0.98;
        if (s + stretch > e.to - CLEAR) break;
        // Not where the road is up.
        const hole = works.find((w) => w.edge === e.id && w.side === side && s < w.to + 1.2 && s + stretch > w.from - 1.2);
        if (hole) {
          s = hole.to + 1.2;
          continue;
        }
        for (let i = 0; i < many; i++) {
          const at = s + (long * (i + 0.5)) / 0.98;
          lineAt(e, at - 0.6, c);
          lineAt(e, at + 0.6, d);
          let dx = d.x - c.x, dz = d.z - c.z;
          const l = Math.hypot(dx, dz) || 1;
          dx /= l;
          dz /= l;
          lineAt(e, at, c);
          const w = SPECS[kind].width / 2;
          const scooter = kind === KIND.scooter;
          const off = scooter ? half - (onKerb ? 0.05 : 0.95) : onKerb ? half + 0.18 + (r() - 0.5) * 0.12 : half - w - 0.28 - r() * 0.1;
          // The right of the way along is (−dz, dx).
          const x = c.x - dz * off * side, z = c.z + dx * off * side;
          frameAt(x, z, f);
          const lift = onKerb && !scooter ? KERB / 2 : 0;
          const p = chartToLocal(x, lift, z, { x: 0, y: 0, z: 0 });
          // They face the way their side drives; scooters stand with their noses to the kerb.
          const turn = (r() - 0.5) * 0.07 + (scooter ? 1.02 + (r() - 0.5) * 0.16 : 0);
          const hx = dx * side, hz = dz * side;
          const cos = Math.cos(turn), sin = Math.sin(turn);
          // Turning right (towards the kerb) seen from above.
          const gx = hx * cos - hz * sin, gz = hz * cos + hx * sin;
          let fx = f.east.x * gx + f.south.x * gz, fy = f.east.y * gx + f.south.y * gz, fz = f.east.z * gx + f.south.z * gz;
          const fl = Math.hypot(fx, fy, fz);
          fx /= fl;
          fy /= fl;
          fz /= fl;
          // Right is forward × up; the kerb lifts the right side.
          const u = f.up;
          const rx = fy * u.z - fz * u.y, ry = fz * u.x - fx * u.z, rz = fx * u.y - fy * u.x;
          const lean = lift > 0 ? Math.atan(KERB / (2 * w)) : 0;
          const cl = Math.cos(lean), sl = Math.sin(lean);
          out.push({ kind, hash: r(), x: p.x, y: p.y, z: p.z, fx, fy, fz, ux: u.x * cl - rx * sl, uy: u.y * cl - ry * sl, uz: u.z * cl - rz * sl });
        }
        s += stretch + 0.55 + r() * r() * 2.4;
        if (++n % 24 === 0) yield;
      }
    }
  }
}
