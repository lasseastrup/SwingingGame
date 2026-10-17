import { describe, expect, it, vi } from 'vitest';
import { CIRCUMFERENCE, chartToLocal } from '../../src/world/chart';
import { generateCityPlan } from '../../src/world/layout/index';
import { buildFlatRoads, type FlatPiece } from '../../src/world/roads/flat';
import type { MaterialKey } from '../../src/vendor/roads/model/Profile';

vi.setConfig({ testTimeout: 180_000 });

/**
 * The seam audit (DESIGN §15.3, §17). The city's network is generated a few blocks past both ends
 * of [0, CIRCUMFERENCE) and every piece is kept once, by its centre. These check that this makes the
 * two sides of x = 0 meet exactly: each piece near the seam is identical to its copy a period away,
 * and the paving the kept pieces lay across the seam is exactly the paving the continuous network
 * lays across the same ground a period on, cell for cell: no gap, no double cover.
 */

const city = generateCityPlan(1);
// Every copy, each built on its own: nothing here may come from a moved template.
const all = buildFlatRoads(city.network.network, { everyCopy: true, noCache: true });
const PAVING: MaterialKey[] = ['asphalt', 'concrete', 'grass'];

describe('the seam', () => {
  it('builds every piece near the seam identically to its copy a period away', () => {
    // Identical means the same corners and the same outline, so the piece meets its neighbours
    // exactly where its twin does. The triangles inside are usually the same too, but a flat
    // junction may be tiled from a different first corner (a tee's arms sort by angle, and a
    // heading along -x is ±π by a rounding): the same flat ground, so that is allowed.
    let compared = 0;
    let identical = 0;
    let retiled = 0;
    for (const piece of all.pieces) {
      if (!piece.kept) continue;
      const near0 = piece.cx < 260;
      const nearC = piece.cx > CIRCUMFERENCE - 260;
      if (!near0 && !nearC) continue;
      const shift = near0 ? CIRCUMFERENCE : -CIRCUMFERENCE;
      const twin = all.pieces.find(
        (p) => !p.kept && p.kind === piece.kind && Math.abs(p.cx - (piece.cx + shift)) < 1e-3 && Math.abs(p.cz - piece.cz) < 1e-3,
      );
      expect(twin, `no copy of ${piece.kind} ${piece.id} at x ${piece.cx.toFixed(1)}`).toBeDefined();
      for (const m of PAVING) {
        const a = piece.buckets.get(m);
        const b = twin!.buckets.get(m);
        expect(a?.triangles.length ?? 0).toBe(b?.triangles.length ?? 0);
        if (!a || !b) continue;
        const d = compareMeshes(a.positions, a.triangles, shift, b.positions, b.triangles);
        const what = `${piece.kind} ${piece.id} ${m}`;
        expect(d.missingVertices, `${what}: corners with no twin`).toBe(0);
        expect(d.outline, `${what}: outline edges with no twin`).toBe(0);
        expect(Math.abs(d.areaA - d.areaB), `${what}: area`).toBeLessThan(1e-6 * Math.max(1, Math.abs(d.areaB)));
        if (d.sameTriangles) identical++;
        else retiled++;
      }
      compared++;
    }
    expect(compared).toBeGreaterThan(20);
    expect(identical).toBeGreaterThan(10 * retiled);
  });

  it('paves across x = 0 exactly as the continuous network paves across x = C', () => {
    // Coverage of a band either side of the seam, the whole belt deep, in 0.5 m cells: by the kept
    // pieces alone (shifted a period where they lie past the end), and by every piece round x = C.
    const half = 70;
    const kept = coverage(city.flat.pieces.filter((p) => p.kept), 0, half, true);
    const continuous = coverage(all.pieces, CIRCUMFERENCE, half, false);
    let paved = 0;
    let doubled = 0;
    let differ = 0;
    const where: string[] = [];
    for (let i = 0; i < kept.length; i++) {
      if (kept[i] > 0) paved++;
      if (kept[i] > 1) doubled++;
      if (kept[i] !== continuous[i]) {
        differ++;
        if (where.length < 12) where.push(`${(-half + (Math.floor(i / 1360) + 0.5) * 0.5).toFixed(2)},${(-340 + ((i % 1360) + 0.5) * 0.5).toFixed(2)}:${kept[i]}/${continuous[i]}`);
      }
    }
    if (differ) console.log('differ at', where.join(' '));
    expect(paved).toBeGreaterThan(20_000);
    expect(differ, 'cells paved differently at the seam').toBe(0);
    expect(doubled, 'cells paved twice').toBe(0);
  });

  it('maps a period on to the same place on the planet', () => {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 0, y: 0, z: 0 };
    for (const [x, y, z] of [
      [0, 0, 0],
      [-12.5, 0.15, 300],
      [33, 7, -150],
      [4398.2, 0.012, -329],
    ]) {
      chartToLocal(x, y, z, a);
      chartToLocal(x + CIRCUMFERENCE, y, z, b);
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(1e-6);
    }
  });
});

/**
 * How many paving triangles cover each 0.5 m cell of the band |x − centre| < half (all z of the
 * belt). `wrap`: pieces are moved by whole periods to the band, as the kept pieces must be;
 * otherwise taken where they are.
 */
function coverage(pieces: readonly FlatPiece[], centre: number, half: number, wrap: boolean): Uint8Array {
  const cell = 0.5;
  const z0 = -340;
  const nx = Math.round((2 * half) / cell);
  const nz = Math.round(680 / cell);
  const grid = new Uint8Array(nx * nz);
  const x0 = centre - half;
  for (const piece of pieces) {
    const dx = piece.offset ? piece.offset[0] : 0;
    const dz = piece.offset ? piece.offset[1] : 0;
    for (const m of PAVING) {
      const gb = piece.buckets.get(m);
      if (!gb) continue;
      const p = gb.positions;
      const t = gb.triangles;
      for (let k = 0; k < t.length; k += 3) {
        const ax = p[t[k] * 3] + dx, az = p[t[k] * 3 + 2] + dz;
        const bx = p[t[k + 1] * 3] + dx, bz = p[t[k + 1] * 3 + 2] + dz;
        const cx = p[t[k + 2] * 3] + dx, cz = p[t[k + 2] * 3 + 2] + dz;
        // Vertical faces (kerbs) cover no ground.
        const twice = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
        if (Math.abs(twice) < 1e-6) continue;
        for (const shift of wrap ? [0, CIRCUMFERENCE, -CIRCUMFERENCE] : [0]) {
          const minX = Math.min(ax, bx, cx) + shift, maxX = Math.max(ax, bx, cx) + shift;
          if (maxX < x0 || minX > centre + half) continue;
          // A cell either side of the box: the point test decides, and a triangle edge lying on a
          // row of cell centres must not lose them to rounding.
          const i0 = Math.max(0, Math.floor((minX - x0) / cell - 0.5));
          const i1 = Math.min(nx - 1, Math.ceil((maxX - x0) / cell - 0.5));
          const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / cell - 0.5));
          const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz, cz) - z0) / cell - 0.5));
          for (let i = i0; i <= i1; i++) {
            // Cell centres, nudged off the exact grid so no centre lands on a shared edge.
            const x = x0 + (i + 0.5) * cell + 1.3e-4 - shift;
            for (let j = j0; j <= j1; j++) {
              const z = z0 + (j + 0.5) * cell + 0.7e-4;
              if (inside(x, z, ax, az, bx, bz, cx, cz)) grid[i * nz + j]++;
            }
          }
        }
      }
    }
  }
  return grid;
}

/**
 * Compares mesh A, moved by dx, with mesh B. Corners are matched within a tenth of a millimetre
 * (the twins are built from coordinates a period apart, so their last bits differ), then the
 * triangles and the outline (edges used once, with their direction) are compared by matched corner.
 */
function compareMeshes(pa: readonly number[], ta: readonly number[], dx: number, pb: readonly number[], tb: readonly number[]) {
  const tol = 1e-4;
  const cell = 0.01;
  const grid = new Map<string, number[]>();
  // Corner classes of B: every vertex of B at the same place gets the same class.
  const classB: number[] = [];
  const find = (x: number, y: number, z: number): number => {
    // The neighbours are found from whole cell numbers: x ± cell can round past one.
    const ci = Math.floor(x / cell), cj = Math.floor(y / cell), ck = Math.floor(z / cell);
    for (let i = ci - 1; i <= ci + 1; i++)
      for (let j = cj - 1; j <= cj + 1; j++)
        for (let k = ck - 1; k <= ck + 1; k++) {
          for (const v of grid.get(`${i},${j},${k}`) ?? []) {
            if (Math.abs(pb[v * 3] - x) < tol && Math.abs(pb[v * 3 + 1] - y) < tol && Math.abs(pb[v * 3 + 2] - z) < tol) return classB[v];
          }
        }
    return -1;
  };
  for (let v = 0; v < pb.length / 3; v++) {
    const x = pb[v * 3], y = pb[v * 3 + 1], z = pb[v * 3 + 2];
    const c = find(x, y, z);
    classB.push(c >= 0 ? c : v);
    const k = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    grid.set(k, [...(grid.get(k) ?? []), v]);
  }
  let missingVertices = 0;
  const classA: number[] = [];
  for (let v = 0; v < pa.length / 3; v++) {
    const c = find(pa[v * 3] + dx, pa[v * 3 + 1], pa[v * 3 + 2]);
    if (c < 0) missingVertices++;
    classA.push(c);
  }
  const triangles = (t: readonly number[], cls: readonly number[]) => {
    const out: string[] = [];
    for (let k = 0; k < t.length; k += 3) {
      const c = [cls[t[k]], cls[t[k + 1]], cls[t[k + 2]]];
      const r = c.indexOf(Math.min(...c));
      out.push(`${c[r]},${c[(r + 1) % 3]},${c[(r + 2) % 3]}`);
    }
    return out.sort().join(' ');
  };
  const outline = (t: readonly number[], cls: readonly number[]) => {
    const count = new Map<string, number>();
    for (let k = 0; k < t.length; k += 3) {
      for (let e = 0; e < 3; e++) {
        const u = cls[t[k + e]], v = cls[t[k + ((e + 1) % 3)]];
        count.set(`${u},${v}`, (count.get(`${u},${v}`) ?? 0) + 1);
      }
    }
    return new Set([...count.keys()].filter((e) => !count.has(e.split(',').reverse().join(','))));
  };
  const area = (p: readonly number[], t: readonly number[]) => {
    let s = 0;
    for (let k = 0; k < t.length; k += 3) {
      const ax = p[t[k] * 3], az = p[t[k] * 3 + 2];
      s += (p[t[k + 1] * 3] - ax) * (p[t[k + 2] * 3 + 2] - az) - (p[t[k + 1] * 3 + 2] - az) * (p[t[k + 2] * 3] - ax);
    }
    return s / 2;
  };
  const oa = outline(ta, classA);
  const ob = outline(tb, classB);
  let outlineDiff = 0;
  for (const e of oa) if (!ob.has(e)) outlineDiff++;
  for (const e of ob) if (!oa.has(e)) outlineDiff++;
  return {
    missingVertices,
    outline: outlineDiff,
    sameTriangles: triangles(ta, classA) === triangles(tb, classB),
    areaA: area(pa, ta),
    areaB: area(pb, tb),
  };
}

function inside(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
  const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
  const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}
