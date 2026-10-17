/**
 * The city's buildings, ready for the app shell (DESIGN §15.4 step 3, §15.7). See README.md for the API.
 */
import * as THREE from 'three';
import type { CityLayout } from '../../contracts/city';
import type { AnchorFeature } from '../../contracts/world';
import { BuildingLod, type BuildingLodOptions, type ShellSource } from './lod';
import { BuildingTextures, createMassingMaterial } from './material';
import { buildCityData, unpackAnchors, type BuildingRecord, type CityData } from './massing';
import type { LotPlan } from './lot';
import { shellJob, type ShellArrays } from './shell';
import type { ToWorker } from './worker';

export interface CityBuildingsOptions {
  /** Build in the buildings worker. Default: whenever Workers exist. */
  worker?: boolean;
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
  stats: CityData['stats'] & { wallMs: number; inWorker: boolean };
  dispose(): void;
}

/**
 * Generate every lot's building: massings merged per cell, colliders and anchors, with a LOD manager that
 * streams shells in from the same worker. Call `lod.update(camera, drawingBufferHeight)` every frame.
 */
export async function generateCityBuildings(layout: Pick<CityLayout, 'lots'>, opts: CityBuildingsOptions = {}): Promise<CityBuildings> {
  const t0 = performance.now();
  const useWorker = opts.worker ?? typeof Worker !== 'undefined';
  let data: CityData;
  let source: ShellSource;
  if (useWorker) {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'buildings' });
    data = await new Promise<CityData>((resolve, reject) => {
      worker.onmessage = (e) => {
        if (e.data.type === 'city') resolve(e.data.data);
        else if (e.data.type === 'error') reject(new Error(e.data.message));
      };
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage({ type: 'city', lots: layout.lots } satisfies ToWorker);
    });
    source = new WorkerShellSource(worker);
  } else {
    const r = buildCityData(layout);
    data = r.data;
    source = new InlineShellSource(r.plans);
  }
  return assemble(data, source, opts, performance.now() - t0, useWorker);
}

/** The same, synchronously on this thread (tests, tools): shells are built here too, a storey at a time. */
export function generateCityBuildingsSync(layout: Pick<CityLayout, 'lots'>, opts: Omit<CityBuildingsOptions, 'worker'> = {}): CityBuildings {
  const t0 = performance.now();
  const r = buildCityData(layout);
  return assemble(r.data, new InlineShellSource(r.plans), opts, performance.now() - t0, false);
}

function assemble(data: CityData, source: ShellSource, opts: CityBuildingsOptions, wallMs: number, inWorker: boolean): CityBuildings {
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
    stats: { ...data.stats, wallMs, inWorker },
    dispose() {
      lod.dispose();
      for (const c of cells) c.geometry.dispose();
      material.dispose();
      textures.dispose();
      colliders.dispose();
    },
  };
}

/** Shells from the buildings worker. */
class WorkerShellSource implements ShellSource {
  onShell: ShellSource['onShell'] = null;
  constructor(private readonly worker: Worker) {
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'shell') this.onShell?.(m.shell as ShellArrays | null, m.index, m.lod);
      else if (m.type === 'error') {
        console.error(`buildings worker: ${m.message}`);
        if (m.request) this.onShell?.(null, m.request.index, m.request.lod);
      }
    };
  }
  request(index: number, lod: 0 | 1, flat: boolean): void {
    this.worker.postMessage({ type: 'shell', index, lod, flat } satisfies ToWorker);
  }
  dispose(): void {
    this.worker.terminate();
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
