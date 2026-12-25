/**
 * The city's buildings, ready for the app shell (DESIGN §15.4 step 3, §15.7). See README.md for the API.
 */
import * as THREE from 'three';
import type { CityLayout, Lot } from '../../contracts/city';
import type { AnchorFeature } from '../../contracts/world';
import { easel, wipes } from '../../render/canvases';
import type { GlowLight } from '../../render/cityGlow';
import type { QualityTier } from '../../render/quality';
import { dressCity } from '../dressing/assemble';
import { CityDressing, type DressingData } from '../dressing/index';
import type { RoofPlan } from '../dressing/roofs';
import type { YardSpot } from '../dressing/yards';
import { ATLAS_SIZE, type CitySigns } from '../signs/index';
import { paintAtlas } from '../signs/paint';
import { BuildingLod, type BuildingLodOptions } from './lod';
import { BuildingTextures, createMassingMaterial, setFacadeQuality } from './material';
import { buildCityData, cellKeyOf, unpackAnchors, type BuildingRecord, type CityData } from './massing';
import { areaCentroid } from './polygon';
import type { LotPlan } from './lot';
import { paintRooms } from './rooms';
import type { FromWorker, ToWorker } from './worker';

export interface CityBuildingsOptions {
  /** Build in workers. Default: whenever Workers exist. */
  worker?: boolean;
  /**
   * How many workers share the city (each takes whole 128 m cells). Default 1: on the shared 4-core build machine a
   * second worker was slower (each pays its own JIT warm-up); worth measuring on a phone, where cores are idle while
   * the menu shows.
   */
  workers?: number;
  lod?: BuildingLodOptions;
  /** Default 'high'. */
  tier?: QualityTier;
  /** Dress the city: signs, awnings, balconies, rooftops (../dressing). Default true, except in the synchronous build. */
  dress?: boolean;
  /** What stands in the squares (../roads/index.ts `furniture.squares`), once it is known: the dressing waits for it. */
  squares?: Promise<readonly YardSpot[]>;
  /**
   * Puts the dressing into the scene (hidden until its program is compiled, say), and hangs its lights over the streets
   * (render/cityGlow.ts `addLights`). Default: into `group`, and no lights.
   */
  place?: (dressing: THREE.Object3D, lights: readonly GlowLight[]) => void;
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
  /** What stands on the buildings, and its signs (../signs/README.md): null until `dressed`. */
  dressing: CityDressing | null;
  signs: CitySigns | null;
  /** Resolves once the dressing, the pictures behind the windows and those on the signs are in place (after the city). */
  dressed: Promise<void>;
  /** Uniforms and counts only: nothing compiles, nothing is rebuilt. */
  setQuality(tier: QualityTier): void;
  dispose(): void;
}

/** How far off a cell's dressing is drawn, and the small things of it, m, unless `lod` says otherwise. */
const REACH: Record<QualityTier, { nearRange: number; smallRange: number }> = {
  low: { nearRange: 130, smallRange: 60 },
  medium: { nearRange: 180, smallRange: 90 },
  high: { nearRange: 220, smallRange: 110 },
  ultra: { nearRange: 300, smallRange: 150 },
};

/** What the buildings need of the city's layout. Without its streets nothing is laid out before the houses. */
export type BuiltLayout = Pick<CityLayout, 'lots'> & Partial<Pick<CityLayout, 'streets'>>;

/**
 * Generate every lot's building: massings merged per cell, colliders and anchors. Call `lod.update(camera, eye)`
 * every frame.
 */
export async function generateCityBuildings(layout: BuiltLayout, opts: CityBuildingsOptions = {}): Promise<CityBuildings> {
  const t0 = performance.now();
  const useWorker = opts.worker ?? typeof Worker !== 'undefined';
  if (!useWorker) {
    const r = buildCityData(layout);
    const city = assemble(r.data, opts, performance.now() - t0, false, [r.data.stats.ms]);
    city.dressed = (async () => {
      if (opts.dress !== false) {
        dressWith(city, await dressHere(r.plans, r.roofs, layout.streets, await opts.squares), opts);
        await signsHere(city.dressing!, opts.tier ?? 'high');
      }
      await roomsHere(city.textures);
    })();
    return city;
  }
  const n = Math.max(1, Math.min(opts.workers ?? 1, layout.lots.length || 1));
  const groups = shares(layout.lots, n);
  const slotLimit = Math.floor(16384 / groups.length);
  const workers = groups.map(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'buildings' }));
  let parts: CityData[];
  try {
    parts = await Promise.all(
      workers.map(async (worker, w) => {
        const indices = groups[w];
        const m = await ask(worker, { type: 'city', lots: layout.lots, indices, slotBase: w * slotLimit, slotLimit });
        if (m.type !== 'city') throw new Error('buildings worker: unexpected answer');
        return m.data;
      }),
    );
  } catch (err) {
    for (const w of workers) w.terminate();
    throw err;
  }
  const data = mergeCityData(parts, layout.lots.length);
  const city = assemble(data, opts, performance.now() - t0, true, parts.map((p) => p.stats.ms));
  city.dressed = (async () => {
    try {
      if (opts.dress !== false) {
        const dressing = await ask(workers[0], { type: 'dress', streets: layout.streets ?? [], squares: (await opts.squares) ?? [] });
        if (dressing.type === 'dress') dressWith(city, dressing.data, opts);
      }
      let since = wipes();
      const rooms = await ask(workers[0], { type: 'rooms' });
      if (rooms.type === 'rooms' && rooms.image && since === wipes()) city.textures.setRooms(rooms.image.data, rooms.image.width, rooms.image.height);
      else await roomsHere(city.textures);
      if (city.dressing) {
        since = wipes();
        const signs = await ask(workers[0], { type: 'signs', size: ATLAS_SIZE[opts.tier ?? 'high'] });
        if (signs.type === 'signs' && signs.image) city.dressing.setAtlas(signs.image, since);
        else await signsHere(city.dressing, opts.tier ?? 'high');
      }
    } finally {
      for (const w of workers) w.terminate();
    }
  })();
  return city;
}

/** Put a city's dressing in its place. */
function dressWith(city: CityBuildings, data: DressingData, opts: CityBuildingsOptions): void {
  const d = new CityDressing(data, opts.tier ?? 'high');
  d.setRange(city.lod.opts.nearRange, city.lod.opts.smallRange);
  for (const m of d.near) city.lod.addNear(m);
  for (const m of d.far) city.lod.addFar(m);
  if (d.beam) city.lod.addFar(d.beam);
  city.dressing = d;
  city.signs = d.signs;
  if (opts.place) opts.place(d.group, d.glows);
  else city.group.add(d.group);
}

/** Work a slice at a time: the thread has frames to draw. */
async function inSlices<T>(work: Generator<void, T>, ms = 5): Promise<T> {
  for (;;) {
    const until = performance.now() + ms;
    while (performance.now() < until) {
      const r = work.next();
      if (r.done) return r.value;
    }
    await new Promise((next) => setTimeout(next, 0));
  }
}

/** The same without a worker. */
const dressHere = (plans: readonly LotPlan[], roofs: readonly (RoofPlan | null)[], streets?: CityLayout['streets'], squares?: readonly YardSpot[]): Promise<DressingData> =>
  inSlices(dressCity({ plans, roofs, streets, squares }));

async function signsHere(dressing: CityDressing, tier: QualityTier): Promise<void> {
  if (typeof document === 'undefined') return;
  const since = wipes(), size = ATLAS_SIZE[tier];
  const c = easel(size, size, false);
  await inSlices(paintAtlas(c, size));
  dressing.setAtlas(c.canvas, since);
}

/** One question to a worker, and its answer. */
function ask(worker: Worker, question: ToWorker): Promise<FromWorker> {
  return new Promise((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<FromWorker>) => (e.data.type === 'error' ? reject(new Error(e.data.message)) : resolve(e.data));
    worker.onerror = (e) => reject(new Error(e.message));
    worker.postMessage(question);
  });
}

/**
 * The rooms atlas drawn on this thread, where a worker cannot (and not at all where there is no canvas: Node). Once
 * more if the graphics card went meanwhile, and what had been drawn with it.
 */
async function roomsHere(textures: BuildingTextures): Promise<void> {
  if (typeof document === 'undefined') return;
  for (;;) {
    const since = wipes();
    const image = await inSlices(paintRooms(easel));
    if (since !== wipes()) continue;
    textures.setRooms(image.data, image.width, image.height);
    return;
  }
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

/** The same, synchronously on this thread (tests, tools). */
export function generateCityBuildingsSync(layout: Pick<CityLayout, 'lots'>, opts: Omit<CityBuildingsOptions, 'worker'> = {}): CityBuildings {
  const t0 = performance.now();
  const r = buildCityData(layout);
  return assemble(r.data, opts, performance.now() - t0, false, [r.data.stats.ms]);
}

function assemble(data: CityData, opts: CityBuildingsOptions, wallMs: number, inWorker: boolean, workerMs: number[]): CityBuildings {
  const group = new THREE.Group();
  group.name = 'city-buildings';
  const textures = new BuildingTextures(data.params, data.paramWidth, data.paramRows, data.records);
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
    data.cells.map((c, i) => ({ mesh: cells[i], sphere: c.sphere, origin: c.origin })),
    { ...REACH[opts.tier ?? 'high'], ...opts.lod },
  );
  setFacadeQuality(opts.tier ?? 'high');
  return {
    group,
    cells,
    colliders,
    anchors,
    records: data.records,
    lod,
    textures,
    stats: { ...data.stats, wallMs, inWorker, workers: workerMs.length, workerMs },
    dressing: null,
    signs: null,
    dressed: Promise.resolve(),
    setQuality(tier) {
      setFacadeQuality(tier);
      Object.assign(lod.opts, REACH[tier], opts.lod);
      this.dressing?.setRange(lod.opts.nearRange, lod.opts.smallRange);
      this.signs?.setQuality(tier);
    },
    dispose() {
      for (const c of cells) c.geometry.dispose();
      material.dispose();
      textures.dispose();
      colliders.dispose();
      this.dressing?.dispose();
    },
  };
}
