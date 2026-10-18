/**
 * The terrain and the sea cut into render patches (src/world/planet/patches.ts): every triangle is
 * drawn exactly once whatever is culled, the patches' spheres hold their triangles, the horizon test
 * never hides what can be seen, and the runs cover exactly the visible patches.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { gamePlanetParams } from '../../src/world/planet/config';
import { generatePlanetSync, planetRequest, type PlanetResponse } from '../../src/world/planet/generate';
import { behindHorizon, buildPatchIndex, cubeCell, hilbertOrder, patchRuns, PATCH_GRID } from '../../src/world/planet/patches';

// Generating a planet takes seconds, more on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

let res: PlanetResponse;
beforeAll(() => {
  res = generatePlanetSync(planetRequest(gamePlanetParams(5150)));
}, 60_000);

/** Triangles as sorted keys, so two orders of the same set compare equal. */
function triangleKeys(index: Uint32Array): string[] {
  const out: string[] = [];
  for (let t = 0; t < index.length; t += 3) out.push(`${index[t]},${index[t + 1]},${index[t + 2]}`);
  return out.sort();
}

describe('render patches', () => {
  it('hold every terrain triangle once, with its winding, patch after patch', () => {
    const mesh = res.terrain!.mesh;
    const p = res.patches!.terrain;
    expect(p.index.length).toBe(mesh.indices!.length);
    expect(triangleKeys(p.index)).toEqual(triangleKeys(mesh.indices!));
    // Contiguous and in order, no empty patch.
    let next = 0;
    for (let i = 0; i < p.start.length; i++) {
      expect(p.start[i]).toBe(next);
      expect(p.count[i] % 3).toBe(0);
      expect(p.count[i]).toBeGreaterThan(0);
      next += p.count[i];
    }
    expect(next).toBe(p.index.length);
    expect(p.start.length).toBeLessThanOrEqual(6 * PATCH_GRID * PATCH_GRID);
    // Equal-angle cells: patches within a factor of about two of each other.
    const counts = [...p.count].sort((a, b) => a - b);
    expect(counts[counts.length - 1] / counts[0]).toBeLessThan(2.5);
  });

  it('leave the mesh’s own index (the colliders’ and the ground lookup’s) as it was', () => {
    const fresh = generatePlanetSync(planetRequest(gamePlanetParams(5150), { patches: false }));
    expect(fresh.patches).toBeUndefined();
    expect(Array.from(res.terrain!.mesh.indices!.subarray(0, 3000))).toEqual(Array.from(fresh.terrain!.mesh.indices!.subarray(0, 3000)));
  });

  it('bound each patch’s vertices with its sphere', () => {
    const P = res.terrain!.mesh.positions;
    const p = res.patches!.terrain;
    let outside = 0;
    for (let i = 0; i < p.start.length; i++) {
      const [cx, cy, cz, r] = p.spheres.subarray(i * 4, i * 4 + 4);
      for (let k = p.start[i]; k < p.start[i] + p.count[i]; k++) {
        const v = p.index[k];
        if (Math.hypot(P[v * 3] - cx, P[v * 3 + 1] - cy, P[v * 3 + 2] - cz) > r) outside++;
      }
    }
    expect(outside).toBe(0);
  });

  it('give the sea the triangles the ocean draws, on the sea’s sphere', () => {
    const mesh = res.terrain!.mesh;
    const sea = res.patches!.ocean!;
    const limit = gamePlanetParams(5150).seaLevel + 0.01;
    const D = mesh.data;
    const I = mesh.indices!;
    const want = new Uint32Array(I.length);
    let n = 0;
    for (let t = 0; t < I.length; t += 3) {
      if (D[I[t] * 4] < limit || D[I[t + 1] * 4] < limit || D[I[t + 2] * 4] < limit) {
        want[n++] = I[t];
        want[n++] = I[t + 1];
        want[n++] = I[t + 2];
      }
    }
    expect(triangleKeys(sea.index)).toEqual(triangleKeys(want.subarray(0, n)));
    // Bounded where the ocean's shader draws them: on the sea's sphere.
    const seaRadius = planetRequest(gamePlanetParams(5150)).patches!.seaRadius;
    const P = mesh.positions;
    let outside = 0;
    for (let i = 0; i < sea.start.length; i++) {
      const [cx, cy, cz, r] = sea.spheres.subarray(i * 4, i * 4 + 4);
      expect(r).toBeLessThan(0.4);
      for (let k = sea.start[i]; k < sea.start[i] + sea.count[i]; k++) {
        const v = sea.index[k];
        const l = Math.hypot(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) / seaRadius;
        if (Math.hypot(P[v * 3] / l - cx, P[v * 3 + 1] / l - cy, P[v * 3 + 2] / l - cz) > r) outside++;
      }
    }
    expect(outside).toBe(0);
  });

  it('number cells along a Hilbert curve, each face in one block', () => {
    const n = 8;
    const order = hilbertOrder(n);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: n * n }, (_, i) => i));
    // Consecutive positions on the curve are neighbouring cells.
    const at = new Map<number, [number, number]>();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) at.set(order[j * n + i], [i, j]);
    for (let d = 1; d < n * n; d++) {
      const [a, b] = [at.get(d - 1)!, at.get(d)!];
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBe(1);
    }
    expect(Math.floor(cubeCell(1, 0.1, -0.2, n) / (n * n))).toBe(0);
    expect(Math.floor(cubeCell(-0.2, -3, 0.5, n) / (n * n))).toBe(3);
  });

  it('hide only what lies wholly behind the horizon', () => {
    const R = 1;
    // An eye 1 % above the sphere at +x: its horizon is about 8° round the planet.
    const e = [1.01, 0, 0];
    const hidden = (lon: number, h: number, r: number) =>
      behindHorizon(e[0], e[1], e[2], Math.cos(lon) * (R + h), Math.sin(lon) * (R + h), 0, r, R);
    expect(hidden(0.05, 0.0, 0.01)).toBe(false); // in front of the horizon
    expect(hidden(0.5, 0.0, 0.01)).toBe(true); // far beyond it, on the ground
    expect(hidden(0.5, 0.2, 0.01)).toBe(false); // as far, but a mountain that rises over it
    expect(hidden(Math.PI, 0, 0.05)).toBe(true); // the far side
    expect(hidden(0.5, 0, 0.6)).toBe(false); // a sphere that reaches back into view
    // Brute force: a sphere called hidden has no point a straight line from the eye reaches past
    // the occluder.
    let seen = 0;
    for (let k = 0; k < 2000; k++) {
      const lon = Math.random() * Math.PI, lat = (Math.random() - 0.5) * 2;
      const h = Math.random() * 0.1, r = Math.random() * 0.1;
      const c = [Math.cos(lon) * Math.cos(lat) * (R + h), Math.sin(lon) * Math.cos(lat) * (R + h), Math.sin(lat) * (R + h)];
      if (!behindHorizon(e[0], e[1], e[2], c[0], c[1], c[2], r, R)) continue;
      for (let s = 0; s < 20; s++) {
        const u = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5];
        const ul = Math.hypot(u[0], u[1], u[2]);
        const q = c.map((x, i) => x + (u[i] / ul) * r * Math.random());
        if (segmentClearsSphere(e, q, R)) seen++;
      }
    }
    expect(seen).toBe(0);
  });

  it('draw the visible patches as few runs, never dropping one', () => {
    const start = Uint32Array.from([0, 30, 60, 90, 120, 150]);
    const count = Uint32Array.from([30, 30, 30, 30, 30, 30]);
    const out = new Uint32Array(12);
    const vis = Uint8Array.from([1, 1, 0, 1, 0, 0]);
    expect(patchRuns(vis, start, count, 0, 8, out)).toBe(2);
    expect([...out.subarray(0, 4)]).toEqual([0, 60, 90, 30]);
    // A gap of one patch is joined when allowed.
    expect(patchRuns(vis, start, count, 30, 8, out)).toBe(1);
    expect([...out.subarray(0, 2)]).toEqual([0, 120]);
    // And the closest runs are joined to stay within the most runs.
    const all = Uint8Array.from([1, 0, 1, 0, 0, 1]);
    expect(patchRuns(all, start, count, 0, 2, out)).toBe(2);
    expect([...out.subarray(0, 4)]).toEqual([0, 90, 150, 30]);
  });

  it('cut any mesh, with a selection', () => {
    const positions = Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, -1, 0, 0]);
    const indices = Uint32Array.from([0, 1, 2, 1, 3, 2]);
    const p = buildPatchIndex(positions, indices, { keep: (a) => a === 0 });
    expect([...p.index]).toEqual([0, 1, 2]);
  });
});

/** Whether the segment from e to q stays outside the sphere of radius R at the origin. */
function segmentClearsSphere(e: number[], q: number[], R: number): boolean {
  const d = q.map((x, i) => x - e[i]);
  const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = Math.max(0, Math.min(1, -(e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / dd));
  const p = e.map((x, i) => x + d[i] * t);
  return Math.hypot(p[0], p[1], p[2]) > R;
}
