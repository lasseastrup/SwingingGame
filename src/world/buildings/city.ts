/**
 * The city's buildings, ready for the app shell (DESIGN §15.4 step 3, §15.7). See README.md for the API.
 */
import * as THREE from 'three';
import type { CityLayout, Lot } from '../../contracts/city';
import type { AnchorFeature } from '../../contracts/world';
import { BuildingLod, type BuildingLodOptions, type ShellSource } from './lod';
import { BuildingTextures, createMassingMaterial } from './material';
import { buildCityData, cellKeyOf, unpackAnchors, type BuildingRecord, type CityData } from './massing';
import { areaCentroid } from './polygon';
import type { LotPlan } from './lot';
import { shellJob, type ShellArrays } from './shell';
import type { ToWorker } from './worker';

export interface CityBuildingsOptions {
  /** Build in workers. Default: whenever Workers exist. */
  worker?: boolean;
  /**
   * How many workers share the city (each takes whole 128 m cells, and later builds its buildings' shells).
   * Default 1: on the shared 4-core build machine a second worker was slower (each pays its own JIT warm-up);
   * worth measuring on a phone, where cores are idle while the menu shows.
   */
  workers?: number;
  lod?: BuildingLodOptions;
}

export interface CityBuildings {
  /** Everything to draw, in planet-local metres: add it to the game group. */
  group: THREE.Group;
  /** One merged massing mesh per 128 m chart cell (positions relative to each mesh's position). */
  cells: THREE.Mesh[];
  /** Every building's closed massing envelope and skirt, and the landmarks: StaticWorldQuery's collider format. */
  colliders: THREE.BufferGeometry;
  anchors: AnchorFeature[];
  records: BuildingRecord[];
  lod: BuildingLod;
  textures: BuildingTextures;
  /** `ms`: the slowest worker's own time; `wallMs`: from the call to the result, workers' start-up included. */
  stats: CityData['stats'] & { wallMs: number; inWorker: boolean; workers: number; workerMs: number[] };
  dispose(): void;
}

/**
 * Generate every lot's building: massings merged per cell, colliders and anchors, with a LOD manager that
 * streams shells in from the same workers. Call `lod.update(camera, drawingBufferHeight)` every frame.
 */
export async function generateCityBuildings(layout: Pick<CityLayout, 'lots'>, opts: CityBuildingsOptions = {}): Promise<CityBuildings> {
  const t0 = performance.now();
  const useWorker = opts.worker ?? typeof Worker !== 'undefined';
  if (!useWorker) {
    const r = buildCityData(layout);
    return assemble(r.data, new InlineShellSource(r.plans), opts, performance.now() - t0, false, [r.data.stats.ms]);
  }
  const n = Math.max(1, Math.min(opts.workers ?? 1, layout.lots.length || 1));
  const groups = shares(layout.lots, n);
  const slotLimit = Math.floor(16384 / groups.length);
  const workers = groups.map(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'buildings' }));
  const owner = new Uint8Array(layout.lots.length);
  groups.forEach((g, w) => g.forEach((i) => (owner[i] = w)));
  let parts: CityData[];
  try {
    parts = await Promise.all(
      workers.map(
        (worker, w) =>
          new Promise<CityData>((resolve, reject) => {
            worker.onmessage = (e) => {
              if (e.data.type === 'city') resolve(e.data.data);
              else if (e.data.type === 'error') reject(new Error(e.data.message));
            };
            worker.onerror = (e) => reject(new Error(e.message));
            const indices = groups[w];
            worker.postMessage({
              type: 'city',
              lots: indices.map((i) => layout.lots[i]),
              indices,
              slotBase: w * slotLimit,
              slotLimit,
            } satisfies ToWorker);
          }),
      ),
    );
  } catch (err) {
    for (const w of workers) w.terminate();
    throw err;
  }
  const data = mergeCityData(parts, layout.lots.length);
  return assemble(data, new WorkerShellSource(workers, owner), opts, performance.now() - t0, true, parts.map((p) => p.stats.ms));
}

/**
 * The lots shared out among `n` workers: whole cells (so each worker's cells are complete), the costliest
 * first to whichever worker has least so far. A lot's cost is roughly its storeys and its landmark.
 */
export function shares(lots: readonly Lot[], n: number): number[][] {
  const byCell = new Map<string, number[]>();
  lots.forEach((lot, i) => {
    const [cx, cz] = areaCentroid(lot.outline);
    const k = cellKeyOf(cx, cz);
    let list = byCell.get(k);
    if (!list) byCell.set(k, (list = []));
    list.push(i);
  });
  const cost = (i: number) => 4 + (lots[i].storeys[0] + lots[i].storeys[1]) / 2 + (lots[i].landmark ? 20 : 0);
  const cells = [...byCell.values()].map((m) => ({ m, c: m.reduce((s, i) => s + cost(i), 0) })).sort((a, b) => b.c - a.c);
  const out: number[][] = Array.from({ length: n }, () => []);
  const load = new Array(n).fill(0);
  for (const { m, c } of cells) {
    let w = 0;
    for (let j = 1; j < n; j++) if (load[j] < load[w]) w = j;
    out[w].push(...m);
    load[w] += c;
  }
  for (const g of out) g.sort((a, b) => a - b);
  return out.filter((g) => g.length);
}

/** The shares' results as one city: records by index, cells and colliders end to end, one parameter table. */
export function mergeCityData(parts: CityData[], total: number): CityData {
  if (parts.length === 1) return parts[0];
  const records: BuildingRecord[] = new Array(total);
  const cells: CityData['cells'] = [];
  for (const p of parts) {
    for (const r of p.records) records[r.index] = { ...r, cell: r.cell + cells.length };
    cells.push(...p.cells);
  }
  const { paramWidth, paramRows } = parts[0];
  const params = new Float32Array(paramWidth * paramRows * 4);
  for (const p of parts) params.set(p.params.subarray(p.slotBase * 32, p.slotEnd * 32), p.slotBase * 32);
  let nv = 0, ni = 0, na = 0;
  for (const p of parts) {
    nv += p.colliders.objectId.length;
    ni += p.colliders.index.length;
    na += p.anchors.length;
  }
  const position = new Float32Array(nv * 3);
  const objectId = new Float32Array(nv);
  const surface = new Float32Array(nv);
  const index = new Uint32Array(ni);
  const anchors = new Float32Array(na);
  let v = 0, i = 0, a = 0;
  for (const p of parts) {
    const c = p.colliders;
    position.set(c.position, v * 3);
    objectId.set(c.objectId, v);
    surface.set(c.surface, v);
    for (let j = 0; j < c.index.length; j++) index[i + j] = c.index[j] + v;
    anchors.set(p.anchors, a);
    v += c.objectId.length;
    i += c.index.length;
    a += p.anchors.length;
  }
  const sum = (k: 'buildings' | 'massingTris' | 'colliderTris' | 'anchors' | 'cells') => parts.reduce((s, p) => s + p.stats[k], 0);
  return {
    records,
    cells,
    params,
    paramWidth,
    paramRows,
    slotBase: 0,
    slotEnd: Math.max(...parts.map((p) => p.slotEnd)),
    colliders: { position, index, objectId, surface },
    anchors,
    stats: {
      buildings: sum('buildings'),
      massingTris: sum('massingTris'),
      colliderTris: sum('colliderTris'),
      anchors: sum('anchors'),
      cells: sum('cells'),
      ms: Math.max(...parts.map((p) => p.stats.ms)),
    },
  };
}

/** The same, synchronously on this thread (tests, tools): shells are built here too, a storey at a time. */
export function generateCityBuildingsSync(layout: Pick<CityLayout, 'lots'>, opts: Omit<CityBuildingsOptions, 'worker'> = {}): CityBuildings {
  const t0 = performance.now();
  const r = buildCityData(layout);
  return assemble(r.data, new InlineShellSource(r.plans), opts, performance.now() - t0, false, [r.data.stats.ms]);
}

function assemble(data: CityData, source: ShellSource, opts: CityBuildingsOptions, wallMs: number, inWorker: boolean, workerMs: number[]): CityBuildings {
  const group = new THREE.Group();
  group.name = 'city-buildings';
  const textures = new BuildingTextures(data.params, data.paramWidth, data.paramRows, data.records.length);
  const material = createMassingMaterial(textures);
  const cellGroup = new THREE.Group();
  cellGroup.name = 'building-cells';
  group.add(cellGroup);
  const cells = data.cells.map((c) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(c.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(c.nrm, 3, true));
    g.setAttribute('aFac', new THREE.BufferAttribute(c.fac, 4));
    g.setAttribute('aFac2', new THREE.BufferAttribute(c.fac2, 2));
    g.setAttribute('aSlot', new THREE.BufferAttribute(c.slot, 1));
    g.setAttribute('aTag', new THREE.BufferAttribute(c.tag, 1));
    g.setAttribute('aWin', new THREE.BufferAttribute(c.win, 1));
    g.setIndex(new THREE.BufferAttribute(c.idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.sphere[0], c.sphere[1], c.sphere[2]), c.sphere[3]);
    const m = new THREE.Mesh(g, material);
    m.name = `building-cell-${c.key}`;
    m.position.set(c.origin[0], c.origin[1], c.origin[2]);
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    m.castShadow = true;
    m.receiveShadow = true;
    cellGroup.add(m);
    return m;
  });
  const colliders = new THREE.BufferGeometry();
  colliders.setAttribute('position', new THREE.BufferAttribute(data.colliders.position, 3));
  colliders.setAttribute('objectId', new THREE.BufferAttribute(data.colliders.objectId, 1));
  colliders.setAttribute('surface', new THREE.BufferAttribute(data.colliders.surface, 1));
  colliders.setIndex(new THREE.BufferAttribute(data.colliders.index, 1));
  colliders.computeBoundingSphere();
  const anchors: AnchorFeature[] = unpackAnchors(data.anchors).map((a) => ({
    position: { x: a.position[0], y: a.position[1], z: a.position[2] },
    normal: { x: a.normal[0], y: a.normal[1], z: a.normal[2] },
    kind: a.kind,
    objectId: a.objectId,
  }));
  const lod = new BuildingLod(
    group,
    data.records,
    data.cells.map((c, i) => ({ mesh: cells[i], members: c.members, sphere: c.sphere, origin: c.origin })),
    textures,
    source,
    opts.lod,
  );
  return {
    group,
    cells,
    colliders,
    anchors,
    records: data.records,
    lod,
    textures,
    stats: { ...data.stats, wallMs, inWorker, workers: workerMs.length, workerMs },
    dispose() {
      lod.dispose();
      for (const c of cells) c.geometry.dispose();
      material.dispose();
      textures.dispose();
      colliders.dispose();
    },
  };
}

/** Shells from the buildings workers: each request goes to the worker that built (and keeps) that building. */
class WorkerShellSource implements ShellSource {
  onShell: ShellSource['onShell'] = null;
  constructor(
    private readonly workers: Worker[],
    private readonly owner: Uint8Array,
  ) {
    for (const worker of workers) {
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'shell') this.onShell?.(m.shell as ShellArrays | null, m.index, m.lod);
        else if (m.type === 'error') {
          console.error(`buildings worker: ${m.message}`);
          if (m.request) this.onShell?.(null, m.request.index, m.request.lod);
        }
      };
    }
  }
  request(index: number, lod: 0 | 1, flat: boolean): void {
    this.workers[this.owner[index]].postMessage({ type: 'shell', index, lod, flat } satisfies ToWorker);
  }
  dispose(): void {
    for (const w of this.workers) w.terminate();
  }
}

/** Shells built on this thread, a storey at a time within a per-frame budget (no worker: tests, tools). */
export class InlineShellSource implements ShellSource {
  onShell: ShellSource['onShell'] = null;
  private readonly queue: [number, 0 | 1, boolean][] = [];
  private job: { index: number; lod: 0 | 1; it: Generator<void, ShellArrays | null> } | null = null;
  constructor(private readonly plans: LotPlan[]) {}
  request(index: number, lod: 0 | 1, flat: boolean): void {
    this.queue.push([index, lod, flat]);
  }
  pump(budgetMs: number): void {
    const t0 = performance.now();
    while (performance.now() - t0 < budgetMs) {
      if (!this.job) {
        const next = this.queue.shift();
        if (!next) return;
        this.job = { index: next[0], lod: next[1], it: shellJob(this.plans[next[0]], next[0], next[1], next[2]) };
      }
      const r = this.job.it.next();
      if (r.done) {
        const { index, lod } = this.job;
        this.job = null;
        this.onShell?.(r.value, index, lod);
      }
    }
  }
  dispose(): void {
    this.queue.length = 0;
    this.job = null;
  }
}
