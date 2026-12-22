import { describe, expect, it, vi } from 'vitest';
import { CHART_K, GROUND_RADIUS } from '../../src/world/chart';

/** The most the chart's map stretches a length (at the city's centre). */
const STRETCH = 1 / CHART_K;
import { generateCityPlan } from '../../src/world/layout/index';
import { buildCityRoads } from '../../src/world/roads/index';
import type { MeshArrays } from '../../src/world/roads/chunks';
import { refineMesh, edgeStats, type FlatMesh } from '../../src/world/roads/refine';
import { remeshFlat } from '../../src/world/roads/mesher';

// Building the city takes a second or two; under a loaded machine several times that.
vi.setConfig({ testTimeout: 180_000 });

/** Signed area in plan (x, z) and the outline: edges used by one triangle only, with lengths. */
function measure(mesh: FlatMesh) {
  const p = mesh.positions;
  const t = mesh.indices;
  let area = 0;
  const uses = new Map<string, number>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let k = 0; k < t.length; k += 3) {
    const a = t[k] * 3, b = t[k + 1] * 3, c = t[k + 2] * 3;
    area += ((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[b + 2] - p[a + 2]) * (p[c] - p[a])) / 2;
    for (let e = 0; e < 3; e++) {
      const kk = key(t[k + e], t[k + ((e + 1) % 3)]);
      uses.set(kk, (uses.get(kk) ?? 0) + 1);
    }
  }
  let perimeter = 0;
  let longestOutline = 0;
  let outlineEdges = 0;
  for (const [kk, n] of uses) {
    if (n !== 1) continue;
    const [a, b] = kk.split(',').map(Number);
    const l = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 2] - p[b * 3 + 2]);
    perimeter += l;
    longestOutline = Math.max(longestOutline, l);
    outlineEdges++;
  }
  let smallestAngle = 180;
  for (let k = 0; k < t.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const o = t[k + e] * 3, u = t[k + ((e + 1) % 3)] * 3, v = t[k + ((e + 2) % 3)] * 3;
      const ux = p[u] - p[o], uz = p[u + 2] - p[o + 2], vx = p[v] - p[o], vz = p[v + 2] - p[o + 2];
      const cos = (ux * vx + uz * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz));
      smallestAngle = Math.min(smallestAngle, (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
    }
  }
  return { area, perimeter, longestOutline, outlineEdges, smallestAngle, ...edgeStats(mesh) };
}

describe('flat refinement', () => {
  it('lays a quad strip as a grid of cells no bigger than the limit', () => {
    // A 10 × 7 m strip as the road generator emits a quad: (a, b, d), (b, c, d).
    const quad: FlatMesh = { positions: [0, 0, 0, 10, 0, 0, 10, 0, 7, 0, 0, 7], indices: [0, 1, 3, 1, 2, 3] };
    const before = measure(quad);
    const after = measure(refineMesh(quad, 2.5));
    expect(after.count).toBe(2 * 4 * 3);
    expect(after.area).toBeCloseTo(before.area, 9);
    expect(after.perimeter).toBeCloseTo(34, 9);
    expect(after.longestOutline).toBeLessThanOrEqual(2.5 + 1e-9);
    expect(after.longest).toBeLessThanOrEqual(2.5 * Math.SQRT2 + 1e-9);
  });

  it('cuts every edge of a lone triangle, each into equal parts, without cracks', () => {
    const tri: FlatMesh = { positions: [0, 0, 0, 3, 0, 9, 12, 0, 0], indices: [0, 1, 2] };
    const before = measure(tri);
    const after = measure(refineMesh(tri, 2.5, { quads: false }));
    expect(after.longest).toBeLessThanOrEqual(2.5 + 1e-9);
    expect(after.area).toBeCloseTo(before.area, 9);
    // No inner cracks: the outline is still exactly the triangle's perimeter, cut ceil(l / 2.5) ways.
    expect(after.perimeter).toBeCloseTo(before.perimeter, 9);
    expect(after.outlineEdges).toBe(Math.ceil(12 / 2.5) + Math.ceil(Math.hypot(3, 9) / 2.5) + Math.ceil(Math.hypot(9, 9) / 2.5));
  });

  it('cuts a segment two pieces share at the same points on both sides', () => {
    // Two strips meeting along x = 10 with their own vertices (as neighbouring road strips do),
    // one a quad and one a lone triangle: the shared line must be cut identically.
    const left: FlatMesh = { positions: [0, 0, 0, 10, 0, 0, 10, 0, 7, 0, 0, 7], indices: [0, 1, 3, 1, 2, 3] };
    const right: FlatMesh = { positions: [10, 0, 0, 16, 0, 3, 10, 0, 7], indices: [0, 1, 2] };
    const onLine = (m: FlatMesh) => {
      const zs: number[] = [];
      for (let i = 0; i < m.positions.length; i += 3) if (Math.abs(m.positions[i] - 10) < 1e-12) zs.push(m.positions[i + 2]);
      return [...new Set(zs.map((z) => z.toFixed(9)))].sort();
    };
    expect(onLine(refineMesh(left, 2.5))).toEqual(onLine(refineMesh(right, 2.5)));
  });

  it('re-meshes a junction apron fan into fewer, well-shaped triangles with the same outline', () => {
    // An apron as the generator paves it: a fan of thin wedges from the node.
    const positions = [100, 0, 50];
    const indices: number[] = [];
    const sides = 24;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const r = i % 6 < 3 ? 14 : 9;
      positions.push(100 + r * Math.cos(a), 0, 50 - r * Math.sin(a));
      indices.push(0, 1 + i, 1 + ((i + 1) % sides));
    }
    const fan: FlatMesh = { positions, indices };
    const before = measure(fan);
    const remeshed = remeshFlat(fan, 2.5);
    expect(remeshed).not.toBeNull();
    const after = measure(remeshed!);
    const refined = measure(refineMesh({ positions: positions.slice(), indices: indices.slice() }, 2.5));
    expect(Math.sign(after.area)).toBe(Math.sign(before.area));
    expect(after.area).toBeCloseTo(before.area, 6);
    expect(after.perimeter).toBeCloseTo(before.perimeter, 6);
    expect(after.longestOutline).toBeLessThanOrEqual(2.5 + 1e-9);
    expect(after.longest).toBeLessThanOrEqual(2.5 * Math.SQRT2 + 1e-9);
    expect(after.count).toBeLessThan(refined.count);
    expect(after.smallestAngle).toBeGreaterThan(refined.smallestAngle);
  });
});

// The whole belt, timed. Single runs on a shared machine vary a lot; the report quotes a quiet run.
const t0 = performance.now();
const cpu0 = process.cpuUsage();
const city = generateCityPlan(1);
const t1 = performance.now();
const roads = buildCityRoads(city);
const t2 = performance.now();
const cpu = process.cpuUsage(cpu0);

describe('the bent road chunks', () => {
  it('builds the whole city in a few seconds', () => {
    const s = roads.stats;
    console.log(
      `city: layout ${(t1 - t0).toFixed(0)} ms + roads ${(t2 - t1).toFixed(0)} ms = ${(t2 - t0).toFixed(0)} ms wall, ` +
        `${((cpu.user + cpu.system) / 1000).toFixed(0)} ms CPU; ${s.chunks} chunks, ` +
        `${s.surfaceTriangles} surface + ${s.paintTriangles} paint triangles (largest chunk ${s.maxChunkTriangles}), ` +
        `${s.lamps} lamps, ${s.trees} trees`,
    );
    // Generous: the target is under 2 s on a desktop core, and test machines are often busy.
    expect(t2 - t0).toBeLessThan(20_000);
  });

  it('covers the city in chunks with paving and paint', () => {
    expect(roads.chunks.length).toBeGreaterThan(40);
    for (const c of roads.chunks) expect(c.surface).not.toBeNull();
    // A regression guard on the triangle budget.
    console.log(`roads: ${roads.stats.surfaceTriangles + roads.stats.paintTriangles} triangles, largest chunk ${roads.stats.maxChunkTriangles}`);
    expect(roads.stats.surfaceTriangles + roads.stats.paintTriangles).toBeLessThan(400_000);
    expect(roads.stats.maxChunkTriangles).toBeLessThan(40_000);
  });

  it('keeps every bent mesh within its limits', () => {
    const check = (m: MeshArrays, maxEdge: number, minR: number, maxR: number) => {
      const p = m.positions;
      const n = m.normals;
      const t = m.index;
      const vertices = p.length / 3;
      // 16-bit indices whenever they fit.
      expect(t instanceof Uint16Array).toBe(vertices <= 65535);
      let longest = 0;
      for (let k = 0; k < t.length; k += 3) {
        for (let e = 0; e < 3; e++) {
          const a = t[k + e] * 3, b = t[k + ((e + 1) % 3)] * 3;
          longest = Math.max(longest, Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]));
        }
      }
      expect(longest).toBeLessThanOrEqual(maxEdge);
      const [cx, cy, cz, br] = m.bounds;
      const inward: [number, number, number][] = [];
      let lowest = Infinity, highest = -Infinity, farthest = 0, worstNormal = 0;
      for (let v = 0; v < vertices; v++) {
        const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
        const r = Math.hypot(x, y, z);
        lowest = Math.min(lowest, r);
        highest = Math.max(highest, r);
        farthest = Math.max(farthest, Math.hypot(x - cx, y - cy, z - cz));
        const nl = Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]) / 127;
        worstNormal = Math.max(worstNormal, Math.abs(nl - 1));
        if ((n[v * 3] * x + n[v * 3 + 1] * y + n[v * 3 + 2] * z) / (127 * nl * r) < -0.5) inward.push([x, y, z]);
      }
      expect(lowest).toBeGreaterThanOrEqual(minR);
      expect(highest).toBeLessThanOrEqual(maxR);
      expect(farthest).toBeLessThanOrEqual(br);
      expect(worstNormal).toBeLessThan(0.02);
      return inward;
    };
    const inward: [number, number, number][] = [];
    for (const c of roads.chunks) {
      // Paving: the grid's cell diagonals reach 2.5·√2 chart metres (4·√2 in the yards, whose sag of 6 mm
      // meets nothing), up to 3% longer on the ground near the centre (the chart's scale); kerbs stand
      // 15 cm proud of the road.
      inward.push(...check(c.surface!, 4 * Math.SQRT2 * STRETCH + 0.01, GROUND_RADIUS - 0.05, GROUND_RADIUS + 0.3));
      // Paint floats 12 mm proud and is cut at 5 m.
      if (c.paint) check(c.paint, 5 * STRETCH + 0.05, GROUND_RADIUS + 0.005, GROUND_RADIUS + 0.02);
    }
    // Normals face out of the planet, but at a kerb corner of a sharp tee the road generator can fold
    // over itself: slivers a few centimetres across (one spot, at an old-town tee, for seed 1).
    const spots: [number, number, number][] = [];
    for (const p of inward) {
      const spot = spots.find((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1);
      if (!spot) spots.push(p);
    }
    expect(spots.length).toBeLessThanOrEqual(2);
    for (const p of inward) expect(Math.min(...spots.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])))).toBeLessThan(0.3);
  });

  it('is the same every time for the same plan', () => {
    const again = buildCityRoads(city);
    expect(again.stats.surfaceTriangles).toBe(roads.stats.surfaceTriangles);
    expect(again.furniture).toEqual(roads.furniture);
    const sum = (r: typeof roads) => {
      let s = 0;
      for (const c of r.chunks) {
        for (const m of [c.surface, c.paint]) {
          if (!m) continue;
          for (let i = 0; i < m.positions.length; i += 7) s += m.positions[i] * ((i % 13) + 1);
          for (let i = 0; i < m.index.length; i += 5) s += m.index[i];
          for (let i = 0; i < m.colors.length; i += 3) s += m.colors[i];
          for (let i = 0; i < m.ground.length; i++) s += m.ground[i];
        }
      }
      return s;
    };
    expect(sum(again)).toBe(sum(roads));
  });
});
