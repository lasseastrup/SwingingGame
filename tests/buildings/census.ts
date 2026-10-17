/**
 * The face census of BuildingInterior's fixture exporter (prototype/tools/export-fixtures.mjs), ported to run on
 * the lifted generator in Node: a building's mesh bucketed by plane (normal to 1e-3, offset to 1 mm) and colour
 * (LOD0/1) or by the massing's shader inputs (LOD2), with the area each bucket covers. Triangulation-independent:
 * it judges what surface the generator puts where, not how it splits it.
 */
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Bucket {
  n: number[];
  d: number;
  c?: number[];
  kind?: number;
  bay?: number;
  span?: number[];
  params?: number[];
  area: number;
  tris: number;
}

export interface Census {
  id: string;
  tris: number;
  verts: number;
  buckets: Bucket[];
}

/** A mesh as `__sb.geo(i, lod)` returned it: plain arrays, plus the massing's shader inputs at LOD2. */
export interface CensusMesh {
  p: ArrayLike<number>;
  n: ArrayLike<number>;
  c?: ArrayLike<number>;
  i: ArrayLike<number>;
  fac?: ArrayLike<number>;
  fac2?: ArrayLike<number>;
  slot?: ArrayLike<number>;
  params?: Record<number, number[]>;
}

export function census(id: string, g: CensusMesh, lod: number): Census {
  const B = new Map<string, Bucket>();
  let tris = 0;
  for (let t = 0; t < g.i.length; t += 3) {
    const ids = [g.i[t], g.i[t + 1], g.i[t + 2]];
    const P = ids.map((j) => [g.p[3 * j], g.p[3 * j + 1], g.p[3 * j + 2]]);
    const v0 = ids[0];
    const nn = [g.n[3 * v0], g.n[3 * v0 + 1], g.n[3 * v0 + 2]];
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2];
    const vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2];
    const cr = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const cl = Math.hypot(cr[0], cr[1], cr[2]) || 1;
    const area = cl / 2;
    // The plane offset from the triangle's own (exact) normal, as the exporter does: LOD2 stores Int8 normals.
    let gn = cr.map((v) => v / cl);
    if (gn[0] * nn[0] + gn[1] * nn[1] + gn[2] * nn[2] < 0) gn = gn.map((v) => -v);
    const d = gn[0] * P[0][0] + gn[1] * P[0][1] + gn[2] * P[0][2];
    let key: string;
    let extra: Partial<Bucket>;
    if (lod < 2) {
      const c = [g.c![3 * v0], g.c![3 * v0 + 1], g.c![3 * v0 + 2]];
      key = [nn.map((v) => v.toFixed(3)).join(','), d.toFixed(3), c.map((v) => v.toFixed(3)).join(',')].join('|');
      extra = { c: c.map((v) => +v.toFixed(3)) };
    } else {
      const f2 = [g.fac2![2 * v0], g.fac2![2 * v0 + 1]];
      const span = [g.fac![4 * v0 + 2], g.fac![4 * v0 + 3]];
      const pr = g.params![g.slot![v0]].map((v) => +v.toFixed(3));
      extra = { kind: f2[1], bay: +f2[0].toFixed(3), span: span.map((v) => +v.toFixed(3)), params: pr };
      key = [nn.map((v) => v.toFixed(3)).join(','), d.toFixed(3), JSON.stringify(extra)].join('|');
    }
    let e = B.get(key);
    if (!e) B.set(key, (e = { n: nn.map((v) => +v.toFixed(3)), d: +d.toFixed(3), ...extra, area: 0, tris: 0 }));
    e.area += area;
    e.tris++;
    tris++;
  }
  const buckets = [...B.values()].map((e) => ({ ...e, area: +e.area.toFixed(5) })).sort((p, q) => p.d - q.d || p.area - q.area);
  return { id, tris, verts: g.p.length / 3, buckets };
}

/** The bucket's identity (everything but its area and triangle count), as the C# port keys it. */
function keyOf(b: Bucket): string {
  const { area: _a, tris: _t, ...rest } = b;
  return JSON.stringify(rest);
}

/**
 * Buckets whose areas differ by more than `abs + rel · max(want, got)`, with a bucket missing on one side counting
 * as area 0 there (BuildingInterior's GeneratorTests rule). Returns a line per difference.
 */
export function compareCensus(want: Census, got: Census, abs: number, rel: number): string[] {
  const sum = (c: Census) => {
    const m = new Map<string, { area: number; tris: number }>();
    for (const b of c.buckets) {
      const k = keyOf(b);
      const e = m.get(k) ?? { area: 0, tris: 0 };
      e.area += b.area;
      e.tris += b.tris;
      m.set(k, e);
    }
    return m;
  };
  const W = sum(want);
  const G = sum(got);
  const out: string[] = [];
  for (const k of new Set([...W.keys(), ...G.keys()])) {
    const wa = W.get(k)?.area ?? 0;
    const ga = G.get(k)?.area ?? 0;
    if (Math.abs(wa - ga) > abs + rel * Math.max(wa, ga)) out.push(`${k}: prototype ${wa.toFixed(4)} m², port ${ga.toFixed(4)} m²`);
  }
  return out;
}

const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));

/** A fixture from BuildingInterior's unity/Fixtures (stored gzipped). */
export function fixture<T = unknown>(name: string): T {
  return JSON.parse(gunzipSync(readFileSync(join(FIXTURES, `${name}.json.gz`))).toString('utf8')) as T;
}
