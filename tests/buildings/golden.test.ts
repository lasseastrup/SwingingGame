/**
 * Golden tests for the lifted generator (DESIGN §17: lifting the building generator out of its page must not
 * change what it makes). The fixtures are BuildingInterior's own (unity/Fixtures @ b4210b9, written by the
 * prototype page in a browser): the demo street and the 78-building variant set, their derived values, a face
 * census of every LOD, and the 3,000-building stress-test city. Here the same buildings go through the lifted
 * modules in Node and must come out the same.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as S from '../../src/vendor/storey/storey.js';
import type { StoreyBuilding } from '../../src/vendor/storey/storey.js';
import { census, compareCensus, fixture, type Census, type CensusMesh } from './census';

interface Layout {
  seq: number;
  buildings: StoreyBuilding[];
}
interface CensusFile {
  tolerance: { area: number; areaRelative: number };
  demo: Census[];
  variants: Census[];
}
interface Derived {
  id: string;
  floorBases: number[];
  roofY: number;
  tierStarts: number[];
  outlines: number[][][];
  styleWall: string[];
  styleInterior: string[];
  shaftTops: number[];
  tris: number[];
}
interface DerivedFile {
  tolerance: { absolute: number };
  demo: Derived[];
  variants: Derived[];
}
interface CityEntry {
  name: string;
  pos: number[];
  fp: number[][];
  floors: number;
  gh: number;
  fh: number;
  style: string;
  roof: string;
  pitch: number | null;
  interior: boolean;
  shafts: number;
  door: number;
  blank: number[];
}

type CorpusName = 'demo' | 'variants';
const corpora: Record<CorpusName, Layout> = { demo: fixture<Layout>('demo'), variants: fixture<Layout>('variants') };
const censusFiles = [0, 1, 2].map((l) => fixture<CensusFile>(`census${l}`));
const derived = fixture<DerivedFile>('derived');

/** The page's globals for a corpus: every building is a neighbour candidate (party walls test the geometry). */
function useCorpus(list: StoreyBuilding[]): void {
  S.resetCaches();
  const byId = new Map(list.map((b) => [b.id, b]));
  const recs = list.map((b) => ({ id: b.id }));
  S.host.nearRecs = () => recs;
  S.host.bById = (id) => byId.get(id) ?? null;
  S.host.recOf = (b) => ({ idx: list.indexOf(b) });
  S.host.params = new S.ParamTable();
  S.host.palette = null;
}

/** A building's mesh at a LOD as the page's `__sb.geo(i, lod)` returned it. */
function meshOf(b: StoreyBuilding, i: number, lod: number): CensusMesh {
  if (lod < 2) {
    const { op } = lod === 0 ? S.buildLOD0(b, i) : S.buildLOD1(b, i);
    return { p: op.p, n: op.n, c: op.c, i: op.i };
  }
  const rec: { slots?: number[] } = {};
  const L = S.buildLOD2(b, i, rec);
  const params: Record<number, number[]> = {};
  for (const x of new Set(L.slot)) params[x] = [...S.host.params!.row(x)];
  S.freeSlots(rec);
  return { p: L.posD, n: [...L.nrm].map((v) => v / 127), i: [...L.idx], fac: [...L.fac], fac2: [...L.fac2], slot: [...L.slot], params };
}

const meshes: Record<CorpusName, CensusMesh[][]> = { demo: [], variants: [] };

beforeAll(() => {
  for (const name of ['demo', 'variants'] as const) {
    const list = corpora[name].buildings;
    useCorpus(list);
    meshes[name] = list.map((b, i) => [0, 1, 2].map((lod) => meshOf(b, i, lod)));
  }
}, 60_000);

describe('Storey golden: derived values', () => {
  for (const name of ['demo', 'variants'] as const) {
    it(`matches the prototype on the ${name} buildings`, () => {
      const list = corpora[name].buildings;
      useCorpus(list);
      const tol = derived.tolerance.absolute;
      const want = derived[name];
      expect(list.length).toBe(want.length);
      list.forEach((b, i) => {
        const w = want[i];
        const ks = b.floors.map((_, k) => k);
        expect(b.id).toBe(w.id);
        const close = (a: number[], e: number[]) => {
          expect(a.length).toBe(e.length);
          a.forEach((v, j) => expect(Math.abs(v - e[j]), `${b.name} ${j}`).toBeLessThanOrEqual(tol));
        };
        close(ks.map((k) => S.floorBase(b, k)), w.floorBases);
        close([S.roofY(b)], [w.roofY]);
        expect(ks.map((k) => S.tierStart(b, k))).toEqual(w.tierStarts);
        const outlines = ks.concat([b.floors.length]).map((k) => S.fpAt(b, k).map((p) => [p.x, p.z]));
        expect(outlines.length).toBe(w.outlines.length);
        outlines.forEach((o, k) => close(o.flat(), w.outlines[k].flat()));
        expect(ks.map((k) => S.styleAt(b, k).wall)).toEqual(w.styleWall);
        expect(ks.map((k) => S.styleAt(b, k).interior)).toEqual(w.styleInterior);
        expect(b.shafts.map((s) => S.shaftTop(b, s))).toEqual(w.shaftTops);
        expect(meshes[name][i].map((m) => m.i.length / 3), `${b.name} triangles per LOD`).toEqual(w.tris);
      });
    });
  }
});

describe('Storey golden: face census', () => {
  for (const lod of [0, 1, 2]) {
    for (const name of ['demo', 'variants'] as const) {
      it(`LOD${lod} puts every face where the prototype did (${name})`, () => {
        const list = corpora[name].buildings;
        const file = censusFiles[lod];
        const want = file[name];
        expect(list.length).toBe(want.length);
        const failures: string[] = [];
        list.forEach((b, i) => {
          const got = census(b.id, meshes[name][i][lod], lod);
          expect(got.id).toBe(want[i].id);
          const diffs = compareCensus(want[i], got, file.tolerance.area, file.tolerance.areaRelative);
          if (diffs.length) failures.push(`${b.name} (${b.id}): ${diffs.length} of ${want[i].buckets.length} buckets differ\n    ${diffs.slice(0, 5).join('\n    ')}`);
          if (got.tris !== want[i].tris || got.verts !== want[i].verts)
            failures.push(`${b.name} (${b.id}): ${got.tris} tris / ${got.verts} verts, prototype ${want[i].tris} / ${want[i].verts}`);
        });
        expect(failures, failures.slice(0, 8).join('\n')).toEqual([]);
      });
    }
  }
});

describe('Storey golden: the stress-test city', () => {
  it('generates the prototype’s 3,000-building city round the demo street', () => {
    const want = fixture<CityEntry[]>('city');
    const demo = corpora.demo;
    useCorpus(demo.buildings);
    S.host.buildings = demo.buildings;
    S.host.seq = demo.seq;
    const got = S.cityBuildings(3000);
    const r = (v: number) => Math.round(v * 1000) / 1000;
    expect(got.length).toBe(want.length);
    got.forEach((b, i) => {
      const w = want[i];
      expect({
        name: b.name,
        pos: [r(b.pos.x), r(b.pos.z)],
        fp: b.footprint.map((p) => [r(p.x), r(p.z)]),
        floors: b.floors.length,
        gh: r(b.groundHeight),
        fh: r(b.floorHeight),
        style: b.style.preset,
        roof: b.style.roofType || 'flat',
        pitch: b.style.pitch ?? null,
        interior: b.interior !== false,
        shafts: b.shafts.length,
        door: r(b.entrances[0].t),
        blank: b.blank,
      }).toEqual(w);
    });
    S.host.buildings = [];
  });
});
