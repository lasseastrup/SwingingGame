/**
 * The real world for the app shell (PLAN M3): the planet (workstream A), the city's roads and
 * furniture (B) and its buildings (C), built from one seed, and the world query the hero plays in.
 *
 * **Loading** (DESIGN §15.4). Three workers start at once: the planet's (terrain and props), the
 * city's (layout, then roads; `cityWorker.ts`) and, as soon as the layout arrives, the buildings'.
 * `loadGameWorld` resolves when the planet can be drawn, so the menu shows it from orbit while the
 * city fills in; `playable` resolves once the city is in place, the collision BVH is built and the
 * spawn is found. Stage times are in `timings`.
 *
 * **Per frame**: the planet's update (the sun, the weather and the look: `look` below) and the
 * shadow squares round the hero; the buildings' LOD with the camera in metres; road paint hidden
 * beyond 250 m; road and furniture chunks behind the horizon kept out of the main view (their
 * shadows stay); the lamps as the sun goes.
 *
 * **Shadows.** The planet-wide shadow map is drawn a slice of its casters a frame as the sun moves
 * (`render/shadows.ts`), and shows what the buildings' LOD has hidden while it draws it. Cells the LOD
 * culls by the camera's frustum may still shadow what the camera sees, so cells in the squares'
 * column toward the light are put back. Moving things live in `dynamicGroup`, out of the planet-wide
 * map; meshes that cast shadows there (the hero's suit) go into the squares round the hero only.
 *
 * **Light in the streets.** The lamps and the roofs' heights go into the city's light map
 * (`render/cityGlow.ts`) as they arrive.
 */
import * as THREE from 'three';
import type { CityLayout } from '../contracts/city';
import { newLook } from '../contracts/look';
import type { Settings, TimeOfDay } from '../contracts/game';
import type { AudioListenerState } from '../contracts/systems';
import type { Vec3, WorldQuery } from '../contracts/world';
import { newGroundSample, newRayHit } from '../contracts/world';
import { drawn } from '../render/canvases';
import type { RoofBox } from '../render/cityGlow';
import { mergeBySector } from '../render/farMerge';
import type { GameQuality } from '../render/quality';
import { Shade } from '../render/shade';
import { CITY_LONGITUDE, GROUND_RADIUS, localToChart } from '../world/chart';
import { beyondOutlineAt, type CityOutline } from '../world/site';
import { generateCityBuildings, type CityBuildings } from '../world/buildings/index';
import type { BuildingRecord } from '../world/buildings/massing';
import type { CitySigns } from '../world/signs/index';
import { CASCADE_LAYER, PlanetWorld, SHARP_LAYER } from '../world/planet/PlanetWorld';
import { cityOutlineFor } from '../world/planet/config';
import { behindHorizon } from '../world/planet/patches';
import { FurnitureView, RoadsView, chunkGeometry, cityCrowns, crownColliders, furnitureColliders, treeAnchors, type RoadChunkData } from '../world/roads/index';
import { LAMP_HEIGHT, LAMP_REACH } from '../world/roads/furniture';
import { generateContent } from '../world/content/index';
import { CloseTrees } from '../world/closeTrees';
import { Crowns } from '../world/crowns';
import { LeafyWorld } from '../world/physics/leafyWorld';
import { generateCity, type CityGeneration } from './city';
import type { CityRoadsData } from './cityData';
import type { CameraPose, OrbitFrame, PlayableWorld, ProgressFn, WorldRuntime } from './runtime';
import { findSpawn, type Spawn } from './spawn';
import { buildWorldQueryOffThread } from './worldQuery';

export interface GameWorldOptions {
  seed: number;
  quality: GameQuality;
  timeOfDay: TimeOfDay;
  /** For uploading building shells as they stream in. */
  renderer: THREE.WebGLRenderer;
  progress: ProgressFn;
  /** Build in workers (default: where Workers exist). */
  workers?: boolean;
}

/** Milliseconds: when each stage finished since the load began (`at`), and what it cost. */
export interface LoadTimings {
  planetAt: number;
  /** In the planet worker: the whole request, and its prop placement. */
  planetWorker: number;
  planetProps: number;
  /** Main thread: installing the planet (ground lookup, collider, view). */
  planetSetup: number;
  layoutAt: number;
  layout: number;
  roadsAt: number;
  roads: number;
  /** Main thread: road and furniture meshes. */
  roadViews: number;
  buildingsAt: number;
  /** The buildings worker's own time, and from the request to the result. */
  buildingsWorker: number;
  buildingsWall: number;
  /** Merging the colliders (main thread) and building their BVH (a worker): from start to end. */
  bvh: number;
  spawn: number;
  /** The game modes' sparks, courses and spots. */
  content: number;
  playableAt: number;
  cityInWorker: boolean;
  /** The roads' far build, in the city worker after everything else (ms). */
  farRoads: number;
  /** Main thread, after the city is playable: merging the buildings' massings by sector (ms). */
  farCells: number;
}

/** Build the world for a seed; resolves when the planet can be drawn (the city follows). */
export async function loadGameWorld(o: GameWorldOptions): Promise<GameWorld> {
  const world = new GameWorld(o);
  await world.planetReady;
  return world;
}

/** Stage weights on the loader's bar, in the order the labels name them. */
const STAGES = [
  ['planet', 0.36, 'Shaping the planet'],
  ['layout', 0.12, 'Laying out the streets'],
  ['roads', 0.1, 'Paving the roads'],
  ['buildings', 0.26, 'Raising the city'],
  ['query', 0.12, 'Mapping the rooftops'],
  ['spawn', 0.02, 'Finding a rooftop'],
  ['content', 0.02, 'Scattering sparks'],
] as const;
type Stage = (typeof STAGES)[number][0];

/** Metres from the planet's centre that the menu fits beside its column: the ground and the towers. */
const ORBIT_FIT_RADIUS = 760;
/**
 * The menu's orbit: the camera's latitude (about the city's), how far west of the city it looks
 * from on average (toward the afternoon sun, so the city stands in daylight with the evening coming
 * in from the east), and how far and how fast it sways either way (rad, rad/s): slowly, so the
 * planet seems to turn, and never so far that the city leaves the view.
 */
const ORBIT_LATITUDE = (20 * Math.PI) / 180;
const ORBIT_LEAD = -0.4;
const ORBIT_SWING = 0.35;
const ORBIT_RATE = 0.05;
const ORBIT_FOV = 35;
/**
 * Views narrower than this (a tablet's 4:3, a window stood on end) keep the width of the scene a
 * 3:2 screen shows: the vertical field of view widens instead of the sides being cut, up to
 * FIT_FOV_MAX (deg). Wider views keep the rig's vertical field of view and see more at the sides.
 */
const FIT_ASPECT = 1.5;
const FIT_FOV_MAX = 100;

/** The vertical field of view (deg) that shows at least what `fov` shows at FIT_ASPECT across. */
export function fitFov(fov: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= FIT_ASPECT) return fov;
  const t = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (FIT_ASPECT / aspect);
  return Math.min(FIT_FOV_MAX, Math.max(fov, THREE.MathUtils.radToDeg(2 * Math.atan(t))));
}

/**
 * A view that points nowhere (a direction of no length, made a unit long) has no picture; worse, it
 * stays in what the renderer remembers from frame to frame, and every picture after it is white. So
 * nothing but numbers gets through: a pose with anything else in it becomes the last good one, a frame
 * that stands still where there would have been none. @returns whether it had to.
 */
export function mend(pose: CameraPose, last: CameraPose): boolean {
  const { position: p, target: t, up: u } = pose;
  const good = Number.isFinite(p.x + p.y + p.z + t.x + t.y + t.z + u.x + u.y + u.z + pose.fov + pose.shift) && p.distanceToSquared(t) > 1e-12 && u.lengthSq() > 1e-12;
  const [from, to] = good ? [pose, last] : [last, pose];
  to.position.copy(from.position);
  to.target.copy(from.target);
  to.up.copy(from.up);
  to.fov = from.fov;
  to.shift = from.shift;
  return !good;
}

/** The near cascade's reach toward the sun and half-width across it (PlanetWorld's), plus a margin (m). */
const CASCADE_REACH = 700;
const CASCADE_ACROSS = 128 * Math.SQRT2 + 20;
/** Parks are open ground for this far round them (m), for the ambience. */
const PARK_MARGIN = 25;

/** A street lamp's light on the ground under it, and its head's own (linear): sodium, gone a little to amber. */
const LAMP_GLOW = [0.72, 0.4, 0.17] as const;
const LAMP_HEAD = 5;

interface Cullable {
  object: THREE.Object3D;
  /** Bounding sphere in planet-local metres. */
  x: number;
  y: number;
  z: number;
  r: number;
  /** What it is: a road chunk, or street furniture left out of the main view beyond `FURNITURE_FAR`. */
  kind: 'road' | 'paint' | 'poles' | 'heads' | 'trees';
  /** A road chunk's index, for its far twin (world/roads/far.ts); −1 otherwise. */
  chunk: number;
  hidden: boolean;
}

/** Road chunks farther than this (m, to their sphere) are drawn as their far build. */
const ROAD_FAR = 300;
/** Whoever is no higher than this over the water (m, from the middle of the car) stirs it. */
const WAKE_BELOW = 2.4;

/**
 * How far (m) street furniture is drawn in the main view: lamp poles are hair-thin lines beyond a few
 * hundred metres; the heads glow at night and trees read from farther. Every chunk costs up to three
 * draws, so from high up (the menu, the dive) the furniture alone was nearly ninety.
 */
const FURNITURE_FAR = { poles: 320, heads: 650, trees: 700 } as const;
const FURNITURE_GRID = { size: 280 };
/**
 * The main view and the near cascade draw the buildings' massings merged into sectors
 * (`render/farMerge.ts`: 16 of longitude in two bands, north and south) rather than cell by cell:
 * a draw per sector in view where there was one per 128 m cell (about 20 at street level, 130 from
 * orbit). The massing shader hides a building that shows its shell per vertex, so the merged copies
 * do too; the cells stay for the planet-wide shadow map.
 */
const FAR_SECTORS = 16;
const FAR_BANDS = 2;

export class GameWorld implements WorldRuntime {
  readonly seed: number;
  readonly planet: PlanetWorld;
  readonly dynamicGroup = new THREE.Group();
  readonly planetReady: Promise<void>;
  readonly playable: Promise<PlayableWorld>;
  readonly look = newLook();
  readonly timings: LoadTimings = {
    planetAt: 0,
    planetWorker: 0,
    planetProps: 0,
    planetSetup: 0,
    layoutAt: 0,
    layout: 0,
    roadsAt: 0,
    roads: 0,
    roadViews: 0,
    buildingsAt: 0,
    buildingsWorker: 0,
    buildingsWall: 0,
    bvh: 0,
    spawn: 0,
    content: 0,
    playableAt: 0,
    cityInWorker: false,
    farRoads: 0,
    farCells: 0,
  };
  layout: CityLayout | null = null;
  buildings: CityBuildings | null = null;
  roads: RoadsView | null = null;
  furniture: FurnitureView | null = null;
  spawn: Spawn | null = null;

  private readonly t0 = performance.now();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly progress: ProgressFn;
  private readonly done = new Set<Stage>();
  private readonly city: CityGeneration;
  private readonly cullables: Cullable[] = [];
  /** What of the city goes into the two squares of the shadow map round the hero. */
  private readonly shade: Shade;
  private parkBoxes: [number, number, number, number][] = [];
  /** Whether a unit direction is inside the city's outline (the analytic city ground). */
  private readonly inCity = (dx: number, dy: number, dz: number): boolean => beyondOutlineAt(this.outline, dx, dy, dz) <= 0;
  private readonly outline: CityOutline;
  private timeOfDay: TimeOfDay;
  private quality: GameQuality;
  /** The camera of the last frame (shaders are compiled ahead with it; a stand-in before the first). */
  private camera: THREE.PerspectiveCamera | null = null;
  private standInCamera: THREE.PerspectiveCamera | null = null;
  private disposed = false;
  /** Where the sun stood when the lamps last looked. */
  private readonly lampSun = new THREE.Vector3();
  /** The city centre's longitude: the time-of-day setting is about it (DESIGN §9.7), and the menu's orbit sways round it. */
  private readonly cityLongitude = CITY_LONGITUDE;
  private readonly ground = newGroundSample();
  private readonly chart = { x: 0, y: 0, z: 0 };
  private readonly focus = new THREE.Vector3();
  /** The last view there was a picture of. */
  private readonly lastPose: CameraPose = { position: new THREE.Vector3(0, 0, 4), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: ORBIT_FOV, shift: 0 };
  /** The middle of the world the story is visiting (planet-local metres): (0, 0, 0), and false, at home. */
  private readonly away = new THREE.Vector3();
  private isAway = false;
  private readonly eye = new THREE.Vector3();
  /** Where the hero was a frame ago, and how fast that makes them (m/s): for the wake they leave on water. */
  private readonly lastFocus = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  /** The city as a ray sees it, crowns of trees and all, once there is one; what the last look at the sun met, and when the next is due (frames). */
  private leafy: WorldQuery | null = null;
  /** Every tree's crown, and those of them the car is in or is seen past. */
  private crowns: Crowns | null = null;
  private closeTrees: CloseTrees | null = null;
  private readonly hit = newRayHit();
  private sunLook = 0;
  private readonly frameStats = { culledChunks: 0, cascadeCells: 0, farSectors: 0 };
  /** The buildings' massings merged by sector (made once the city is playable). */
  private farCells: { mesh: THREE.Mesh; x: number; y: number; z: number; r: number; hidden: boolean }[] | null = null;
  /** The roads' far build by chunk index, once the city worker has sent it. */
  private farRoads: Map<number, THREE.Mesh> | null = null;
  private readonly photos: { width: number; height: number; done: (c: HTMLCanvasElement) => void }[] = [];

  constructor(o: GameWorldOptions) {
    this.seed = o.seed;
    this.outline = cityOutlineFor(o.seed);
    this.quality = o.quality;
    this.timeOfDay = o.timeOfDay;
    this.renderer = o.renderer;
    this.progress = o.progress;
    this.planet = new PlanetWorld(o.quality);
    this.planet.look = this.look;
    this.shade = new Shade(this.planet.gameGroup);
    this.planet.shadows.choose = (square, camera, back) => this.shade.choose(square, camera, back);
    this.dynamicGroup.name = 'dynamic';
    // A sibling of the game group, so the planet's caster pass (which puts the game group's meshes
    // into the planet-wide shadow map) never sees it.
    this.planet.view.spin.add(this.dynamicGroup);
    this.dynamicGroup.addEventListener('childadded', (e) => castIntoCascade(e.child));
    this.report();
    this.city = generateCity(o.seed, o.workers);
    this.timings.cityInWorker = this.city.inWorker;
    this.planetReady = this.buildPlanet();
    this.playable = this.buildCity(o.workers);
    // A failure surfaces through whoever awaits `playable`; never as an unhandled rejection.
    this.playable.catch(() => undefined);
  }

  get gameGroup(): THREE.Group {
    return this.planet.gameGroup;
  }

  // -------------------------------------------------------------------------------------------
  // Loading

  private since(): number {
    return performance.now() - this.t0;
  }

  private finish(stage: Stage): void {
    this.done.add(stage);
    this.report();
  }

  private report(): void {
    let fraction = 0;
    let label = 'Ready';
    for (const [stage, weight, text] of STAGES) {
      if (this.done.has(stage)) fraction += weight;
      else if (label === 'Ready') label = text;
    }
    this.progress(Math.min(1, fraction), label);
  }

  private async buildPlanet(): Promise<void> {
    const p = this.planet;
    await p.build(this.seed);
    if (this.disposed) return;
    const t = this.timings;
    t.planetAt = this.since();
    t.planetWorker = p.stats.workerMs;
    t.planetProps = p.stats.propsMs;
    t.planetSetup = p.stats.setupMs;
    const g = this.dynamicGroup;
    g.scale.setScalar(1 / p.metresPerUnit);
    g.updateMatrix();
    g.matrixAutoUpdate = false;
    p.setTimeOfDay(this.timeOfDay, this.cityLongitude);
    this.finish('planet');
  }

  private async buildCity(workers?: boolean): Promise<PlayableWorld> {
    const t = this.timings;
    const { layout, ms: layoutMs } = await this.city.layout;
    t.layoutAt = this.since();
    t.layout = layoutMs;
    this.layout = layout;
    this.parkBoxes = layout.parks.map(boxOf);
    this.finish('layout');
    const buildings = generateCityBuildings(layout, {
      worker: workers ?? typeof Worker !== 'undefined',
      tier: this.quality.tier,
      place: (dressing, lights) => {
        for (const o of [...dressing.children]) {
          const { blocks, big } = (o as THREE.Mesh).geometry.userData as { blocks?: Float32Array; big?: number };
          if (blocks) this.shade.take(o as THREE.Mesh, blocks, big ?? 0, dressing);
        }
        this.reveal(dressing);
        this.planet.cityGlow.addLights(lights);
      },
      squares: this.city.roads.then((r) => r.roads.furniture.squares),
    });
    // Whichever finishes first is put in place first.
    const roadsDone = this.city.roads.then((r) => this.placeRoads(r.roads, r.ms));
    const city = await buildings;
    if (this.disposed) {
      city.dispose();
      throw new Error('world disposed');
    }
    t.buildingsAt = this.since();
    t.buildingsWorker = city.stats.ms;
    t.buildingsWall = city.stats.wallMs;
    this.buildings = city;
    this.reveal(city.group);
    this.planet.cityGlow.setRoofs(city.records.map(roofOf));
    this.finish('buildings');
    const roads = await roadsDone;
    await this.planetReady;
    if (this.disposed) throw new Error('world disposed');

    const b0 = performance.now();
    const trees = roads.furniture.trees;
    // The BVH in a worker: on the main thread it was a few hundred milliseconds under the menu.
    const query = await buildWorldQueryOffThread({
      buildings: { colliders: city.colliders, anchors: city.anchors },
      cityTrees: { colliders: furnitureColliders(roads.furniture), anchors: treeAnchors(trees) },
      planet: {
        ground: this.planet.ground,
        colliders: this.planet.colliders,
        anchors: this.planet.anchors,
        seaRadiusMetres: this.planet.scale.seaRadiusMetres,
        inCity: this.inCity,
      },
      streets: layout.streets,
    });
    if (this.disposed) throw new Error('world disposed');
    t.bvh = performance.now() - b0;
    this.finish('query');
    // The spawn search and the content each in a task of their own, the menu drawing between.
    await nextTask();
    const s0 = performance.now();
    // The crowns are in nobody's way, but no ring is hung in them and nobody is filmed through them.
    const leafy = new LeafyWorld(query, crownColliders(trees));
    this.leafy = leafy;
    const spawn = findSpawn(leafy, layout);
    this.spawn = spawn;
    t.spawn = performance.now() - s0;
    this.finish('spawn');
    await nextTask();
    if (this.disposed) throw new Error('world disposed');
    const c0 = performance.now();
    const content = generateContent({ seed: this.seed, layout, query: leafy, countryside: this.planet.anchors });
    for (const w of content.warnings) console.warn(`content: ${w}`);
    t.content = performance.now() - c0;
    t.playableAt = this.since();
    this.finish('content');
    setTimeout(() => this.makeFarCells(), 0);
    const crowns = (this.crowns = new Crowns(cityCrowns(trees), this.planet.crowns));
    return {
      query,
      leafy,
      crowns,
      layout,
      spawn: { position: spawn.position, heading: spawn.heading },
      content,
      poles: roads.furniture.lamps,
      spawnNear: (x, z) => findSpawn(leafy, layout, [x, z], true),
    };
  }

  private placeRoads(data: CityRoadsData, ms: number): CityRoadsData {
    const t = this.timings;
    t.roadsAt = this.since();
    t.roads = ms;
    if (this.disposed) return data;
    const r0 = performance.now();
    const roads = new RoadsView(data.chunks);
    // Flat on the ground, roads shadow nothing: keep them out of both shadow passes.
    roads.group.traverse((o) => void (o.userData.castShadow = false));
    // Furniture in chunks twice the roads' side (280 m): three draws a chunk, so fewer draws at
    // street level; lamps light up per chunk.
    const furniture = new FurnitureView(data.furniture, FURNITURE_GRID);
    // Round the hero lamps and trees cast one by one (render/shade.ts, below). In the planet's map a
    // lamp post is a fraction of a texel, and the light under its hat casts nothing the hat does not.
    for (const o of furniture.group.children) o.userData.castShadow = o.name.startsWith('trees') ? 'map' : false;
    this.roads = roads;
    this.furniture = furniture;
    this.lampSun.set(0, 0, 0);
    this.planet.cityGlow.addLights(data.furniture.lamps.map((l) => ({ x: l.x + l.dx * LAMP_REACH, z: l.z + l.dz * LAMP_REACH, height: LAMP_HEIGHT, color: l.glow === undefined ? LAMP_GLOW : ([LAMP_GLOW[0] * l.glow, LAMP_GLOW[1] * l.glow, LAMP_GLOW[2] * l.glow] as const) })));
    for (const group of [roads.group, furniture.group]) {
      for (const child of group.children) {
        const mesh = child as THREE.Mesh;
        // (The trees beside the car are chosen one by one: ../world/closeTrees.ts.)
        if (!mesh.isMesh || mesh === furniture.close.mesh) continue;
        let s: THREE.Sphere | null;
        if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
          (mesh as THREE.InstancedMesh).computeBoundingSphere();
          s = (mesh as THREE.InstancedMesh).boundingSphere;
        } else {
          if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
          s = mesh.geometry.boundingSphere;
        }
        const n = mesh.name;
        const kind = n.startsWith('lamp-poles') ? 'poles' : n.startsWith('lamp-heads') ? 'heads' : n.startsWith('trees') ? 'trees' : n.startsWith('paint') ? 'paint' : 'road';
        const chunk = kind === 'road' ? Number(n.split(':')[1]) : -1;
        if (s) this.cullables.push({ object: mesh, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, kind, chunk, hidden: false });
      }
    }
    for (const s of furniture.standing) this.shade.stand(s, furniture.group);
    this.reveal(roads.group);
    this.reveal(furniture.group);
    t.roadViews = performance.now() - r0;
    this.finish('roads');
    this.city.far.then((f) => this.placeFarRoads(f.chunks, f.ms)).catch(() => undefined);
    return data;
  }

  /** The roads' far build (world/roads/far.ts), drawn instead of the chunks from altitude. */
  private placeFarRoads(chunks: RoadChunkData[], ms: number): void {
    if (this.disposed || !this.roads) return;
    this.timings.farRoads = ms;
    const material = this.roads.materials.surface;
    const far = new Map<number, THREE.Mesh>();
    for (const c of chunks) {
      if (!c.surface) continue;
      const mesh = new THREE.Mesh(chunkGeometry(c.surface), material);
      mesh.name = `far-roads:${c.index}`;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      // Flat on the ground, like the chunks: no shadows to cast.
      mesh.userData.castShadow = false;
      mesh.visible = false;
      this.gameGroup.add(mesh);
      far.set(c.index, mesh);
    }
    // In use once their program is compiled (they draw from altitude: the menu, the dive).
    const first = far.values().next().value;
    const use = () => {
      if (!this.disposed) this.farRoads = far;
    };
    if (!first || !this.planet.ready) use();
    else this.planet.precompile(this.renderer, this.compileCamera, first).then(use, use);
  }

  // -------------------------------------------------------------------------------------------
  // Camera

  applyCamera(camera: THREE.PerspectiveCamera, pose: CameraPose, mode: 'orbit' | 'street'): void {
    mend(pose, this.lastPose);
    this.planet.placeCamera(camera, pose, mode);
    const fov = fitFov(pose.fov, camera.aspect);
    if (fov !== camera.fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // The offset in units of the viewport's height: its full size must keep the camera's aspect
    // (setViewOffset sets the aspect from it), and then it needs no pixel sizes.
    const a = camera.aspect;
    if (pose.shift !== 0) camera.setViewOffset(a, 1, -pose.shift * a, 0, a, 1);
    else if (camera.view?.enabled) camera.clearViewOffset();
  }

  orbitPose(time: number, frame: OrbitFrame, out: CameraPose): CameraPose {
    // Fit the planet into the free part of the screen, then shift the image to centre it there.
    const free = Math.max(160, frame.width - frame.left);
    const radiusPx = Math.min(frame.height * 0.42, free * 0.44);
    const halfFov = THREE.MathUtils.degToRad(fitFov(ORBIT_FOV, frame.width / Math.max(1, frame.height)) / 2);
    const theta = Math.atan((radiusPx / (frame.height / 2)) * Math.tan(halfFov));
    const distance = ORBIT_FIT_RADIUS / Math.sin(theta);
    const lon = this.cityLongitude + ORBIT_LEAD + ORBIT_SWING * Math.sin(time * ORBIT_RATE);
    const c = Math.cos(ORBIT_LATITUDE);
    out.position.set(c * Math.cos(lon), Math.sin(ORBIT_LATITUDE), -c * Math.sin(lon)).multiplyScalar(distance);
    out.target.set(0, 0, 0);
    out.up.set(0, 1, 0);
    out.fov = ORBIT_FOV;
    out.shift = (frame.left + free / 2 - frame.width / 2) / Math.max(1, frame.width);
    return out;
  }

  // -------------------------------------------------------------------------------------------
  // Frame

  update(dt: number, camera: THREE.PerspectiveCamera, pose: CameraPose, focus: Vec3 | null): void {
    this.camera = camera;
    const p = this.planet;
    if (focus) {
      this.focus.set(focus.x, focus.y, focus.z).add(this.away);
      if (!this.isAway && dt > 0) this.skim(dt);
      if (this.look.snap || --this.sunLook <= 0) this.lookForSun();
    }
    p.setShadowFocus(focus);
    p.update(dt, camera);
    // The lamps come on chunk by chunk as the sun goes down: a look at them every quarter of a degree.
    if (this.furniture && this.lampSun.distanceToSquared(p.sunDirection) > 2e-5) {
      this.lampSun.copy(p.sunDirection);
      this.furniture.updateLighting(p.sunDirection, undefined, LAMP_HEAD);
    }
    const eye = this.eye.set(pose.position.x, pose.position.y, pose.position.z).add(this.away);
    if (!this.closeTrees && this.crowns && this.furniture && p.propLod) this.closeTrees = new CloseTrees(this.crowns, [this.furniture.close, p.propLod]);
    this.closeTrees?.update(dt, eye, focus ? this.focus : null);
    const city = this.buildings;
    const R = GROUND_RADIUS - 2;
    if (city) {
      city.lod.update(camera, eye);
      // Once the merged sectors draw the cascade, the cells are only in the planet-wide map.
      this.frameStats.cascadeCells = focus && !this.farCells ? this.restoreCascadeCasters(city) : 0;
      this.updateFarCity(eye, R);
    }
    this.roads?.update(eye);
    // Chunks behind the horizon, and furniture too far to see, stay out of the main view only
    // (layer 0); the shadow passes draw their own layers.
    let culled = 0;
    const farRoads = this.farRoads;
    for (const c of this.cullables) {
      let hidden = behindHorizon(eye.x, eye.y, eye.z, c.x, c.y, c.z, c.r, R);
      const dx = c.x - eye.x, dy = c.y - eye.y, dz = c.z - eye.z;
      const d = hidden ? 0 : Math.sqrt(dx * dx + dy * dy + dz * dz) - c.r;
      if (c.kind === 'road') {
        // A far road chunk is drawn as its far twin, where there is one.
        const twin = farRoads?.get(c.chunk);
        const useFar = !hidden && !!twin && d > ROAD_FAR;
        if (twin) twin.visible = useFar;
        if (useFar) hidden = true;
      } else if (!hidden && c.kind !== 'paint') hidden = d > FURNITURE_FAR[c.kind] * this.quality.reach;
      if (hidden !== c.hidden) {
        c.hidden = hidden;
        if (hidden) c.object.layers.disable(0);
        else c.object.layers.enable(0);
      }
      if (hidden) culled++;
    }
    this.frameStats.culledChunks = culled;
  }

  stir(tree: number, way: Vec3, strength: number): void {
    this.closeTrees?.stir(tree, way, strength);
  }

  /** Driving on the water, or just over it, leaves a wake. */
  private skim(dt: number): void {
    const at = this.focus;
    this.speed.subVectors(at, this.lastFocus).divideScalar(dt);
    this.lastFocus.copy(at);
    // Faster than anybody drives: they were put there.
    if (this.speed.lengthSq() > 120 * 120) return;
    const under = this.planet.ground(at, this.ground);
    if (under.water && at.length() - under.radius < WAKE_BELOW) this.planet.setWake(at, this.speed);
  }

  /** Whether the hero stands in the sun or in the shade, asked a few times a second: the eye opens for the shade. */
  private lookForSun(): void {
    this.sunLook = 8;
    const from = this.eye.copy(this.focus);
    // From over its roof: what it stands on, and what it holds, is no shade.
    from.addScaledVector(from, 2 / from.length());
    this.planet.shaded = !this.isAway && !!this.leafy?.raycast(from, this.planet.sunDirection, 300, this.hit);
  }

  /**
   * The buildings' massings merged by sector for the main view and the near cascade (made once,
   * after the city is playable: merging costs a few milliseconds). The cells then draw only into the
   * planet-wide shadow map (its frustum is the whole planet: a few big sectors would do as well, but
   * the cells are there already); in the cascade a sector is a draw where the cells in its column
   * were twenty-odd, and the massing is the buildings' shadow proxy either way.
   */
  private makeFarCells(): void {
    const city = this.buildings;
    if (this.disposed || !city || this.farCells) return;
    const t0 = performance.now();
    this.farCells = mergeBySector(city.cells, FAR_SECTORS, FAR_BANDS, 'far-cells').map((mesh) => {
      mesh.userData.castShadow = 'cascade';
      mesh.receiveShadow = true;
      mesh.updateMatrix();
      this.gameGroup.add(mesh);
      const s = mesh.geometry.boundingSphere!;
      return { mesh, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, hidden: false };
    });
    for (const m of city.cells) {
      m.layers.disable(0);
      m.userData.castShadow = 'map';
    }
    // The cells' layers change with the flag (PlanetWorld.updateCasters).
    this.planet.invalidateShadows();
    this.timings.farCells = performance.now() - t0;
  }

  /**
   * The merged sectors behind the horizon stay out of the main view (layer 0; three culls by the
   * frustum), not out of the cascade, whose own frustum culls them.
   */
  private updateFarCity(eye: THREE.Vector3, R: number): void {
    let shown = 0;
    for (const f of this.farCells ?? []) {
      const hidden = behindHorizon(eye.x, eye.y, eye.z, f.x, f.y, f.z, f.r, R);
      if (hidden !== f.hidden) {
        f.hidden = hidden;
        if (hidden) f.mesh.layers.disable(0);
        else f.mesh.layers.enable(0);
      }
      if (!hidden) shown++;
    }
    this.frameStats.farSectors = shown;
  }

  /**
   * Cells the LOD culled by the camera's frustum can still shadow what the camera sees: put back
   * those in the near cascade's column toward the sun (the shadow camera culls them itself).
   */
  private restoreCascadeCasters(city: CityBuildings): number {
    const s = this.planet.lightDirection;
    const f = this.focus;
    let n = 0;
    for (const mesh of city.cells) {
      if (mesh.visible) continue;
      const sp = mesh.geometry.boundingSphere;
      if (!sp) continue;
      const dx = sp.center.x + mesh.position.x - f.x;
      const dy = sp.center.y + mesh.position.y - f.y;
      const dz = sp.center.z + mesh.position.z - f.z;
      const along = dx * s.x + dy * s.y + dz * s.z;
      if (along < -CASCADE_ACROSS - sp.radius || along > CASCADE_REACH + sp.radius) continue;
      const ax = dx - s.x * along, ay = dy - s.y * along, az = dz - s.z * along;
      if (Math.sqrt(ax * ax + ay * ay + az * az) > CASCADE_ACROSS + sp.radius) continue;
      mesh.visible = true;
      n++;
    }
    return n;
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, dt: number): void {
    // Whoever takes a photograph holds still for it.
    this.planet.still = this.photos.length > 0;
    this.planet.render(renderer, camera, dt);
    // The drawing buffer is only there until the browser shows it: photographs are taken now.
    if (this.planet.still) {
      const picture = drawn(renderer);
      for (const p of this.photos.splice(0)) p.done(crop(picture, p.width, p.height));
    }
  }

  get signs(): CitySigns | null {
    return this.buildings?.signs ?? null;
  }

  photograph(width: number, height: number): Promise<HTMLCanvasElement> {
    return new Promise((done) => this.photos.push({ width, height, done }));
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.planet.resize(width, height, pixelRatio);
  }

  // -------------------------------------------------------------------------------------------
  // Queries for the shell

  daylightAt(p: Vec3): number {
    return this.planet.daylightAt(p);
  }

  sunward(out: Vec3): Vec3 {
    const s = this.planet.sunDirection;
    out.x = s.x;
    out.y = s.y;
    out.z = s.z;
    return out;
  }

  /**
   * The story takes the car to another small world round `centre`, or brings it home (null). What moves
   * is drawn round that centre from now on, and poses and positions given to this interface are
   * reckoned from it; the planet and its city stay where they are and hang in the sky there.
   */
  visit(centre: Vec3 | null): void {
    this.isAway = centre !== null;
    if (centre) this.away.set(centre.x, centre.y, centre.z);
    else this.away.set(0, 0, 0);
    this.planet.visit(centre);
    const g = this.dynamicGroup;
    g.position.copy(this.away).divideScalar(this.planet.metresPerUnit);
    g.updateMatrix();
    g.updateMatrixWorld(true);
  }

  surroundingsAt(p: Vec3): AudioListenerState['surroundings'] {
    if (this.isAway) return 'countryside';
    if (this.planet.ground(p, this.ground).water) return 'water';
    const r = Math.hypot(p.x, p.y, p.z) || 1;
    if (!this.inCity(p.x / r, p.y / r, p.z / r)) return 'countryside';
    const c = localToChart(p.x, p.y, p.z, this.chart);
    for (const [x0, x1, z0, z1] of this.parkBoxes) {
      if (c.x > x0 - PARK_MARGIN && c.x < x1 + PARK_MARGIN && c.z > z0 - PARK_MARGIN && c.z < z1 + PARK_MARGIN) return 'park';
    }
    return 'street';
  }

  // -------------------------------------------------------------------------------------------
  // Settings

  applySettings(s: Settings): void {
    if (s.timeOfDay === this.timeOfDay) return;
    this.timeOfDay = s.timeOfDay;
    // The sun swings there over a few seconds; lamps and shadows follow it (`update`).
    if (this.planet.ready) this.planet.setTimeOfDay(s.timeOfDay, this.cityLongitude, true);
  }

  /**
   * Switch to a quality tier: uniforms, render targets and the shadow maps (every tier draws with the
   * same shader programs, compiled at load: nothing compiles).
   */
  setQuality(q: GameQuality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.planet.setQuality(q);
    this.buildings?.setQuality(q.tier);
  }

  /** Compile every program the world draws with ahead of its first draw. */
  async precompile(camera: THREE.Camera, progress?: (done: number) => void, absent?: THREE.Object3D | null): Promise<void> {
    await Promise.all([this.planet.precompile(this.renderer, camera, undefined, progress), absent && this.planet.precompile(this.renderer, camera, absent)]);
  }

  /**
   * Put a part of the city in the scene once its materials' programs are compiled, so its first
   * frame does not compile them (the menu keeps turning while the city arrives).
   */
  private reveal(object: THREE.Object3D): void {
    object.visible = false;
    this.gameGroup.add(object);
    const show = () => {
      if (this.disposed) return;
      object.visible = true;
      // The planet-wide shadow map was drawn without it.
      this.planet.invalidateShadows();
    };
    if (!this.planet.ready) show();
    else this.planet.precompile(this.renderer, this.compileCamera, object).then(show, show);
  }

  /** The camera programs are compiled with: the last frame's, or before any frame a stand-in. */
  private get compileCamera(): THREE.Camera {
    return this.camera ?? (this.standInCamera ??= new THREE.PerspectiveCamera());
  }

  onContextLost(): void {
    this.planet.onContextLost();
  }

  get mainPass(): { readonly mainCalls: number; readonly mainTriangles: number } {
    return this.planet.stats;
  }

  stats(): Record<string, unknown> {
    const lod = this.buildings?.lod;
    return {
      seed: this.seed,
      load: roundAll(this.timings),
      tier: this.quality.tier,
      buildings: this.buildings ? { count: this.buildings.records.length, colliderTris: this.buildings.stats.colliderTris, anchors: this.buildings.anchors.length } : null,
      lod: lod ? { ...lod.stats } : null,
      roads: this.roads ? { chunks: this.cullables.length, culled: this.frameStats.culledChunks } : null,
      cascadeCells: this.frameStats.cascadeCells,
      farSectors: this.frameStats.farSectors,
      planet: { shadowMs: +this.planet.stats.shadowMs.toFixed(2), shadowMapDraws: this.planet.stats.shadowMapDraws, shadowSlices: this.planet.stats.shadowSlices, hour: +this.planet.hour.toFixed(2) },
      gpuMB: this.planet.ready ? +(this.planet.gpuMemory().total / 1048576).toFixed(1) : 0,
      spawn: this.spawn ? { x: this.spawn.x, z: this.spawn.z, district: this.spawn.district, roofHeight: +this.spawn.roofHeight.toFixed(1), anchored: this.spawn.anchored } : null,
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const f of this.farCells ?? []) f.mesh.geometry.dispose();
    for (const m of this.farRoads?.values() ?? []) m.geometry.dispose();
    this.city.dispose();
    this.buildings?.dispose();
    this.roads?.dispose();
    this.furniture?.dispose();
    this.dynamicGroup.removeFromParent();
    this.planet.dispose();
  }
}

/** The next task: the browser draws a frame between this one and the next if one is due. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Meshes that cast shadows (`castShadow`, e.g. the hero's suit) go into the squares round the hero only, or into the sharp one alone. */
function castIntoCascade(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.castShadow) o.layers.enable(o.userData.castShadow === 'sharp' ? SHARP_LAYER : CASCADE_LAYER);
  });
}

/** A building's footprint in the chart (its own axes are the chart's at its middle) and its roof. */
function roofOf(r: BuildingRecord): RoofBox {
  const b = r.bounds;
  return {
    corners: [
      [r.cx + b.x0, r.cz + b.z0],
      [r.cx + b.x1, r.cz + b.z0],
      [r.cx + b.x1, r.cz + b.z1],
      [r.cx + b.x0, r.cz + b.z1],
    ],
    height: Math.max(0, r.roof - r.sink),
  };
}

/** A park outline's chart bounding box: [x0, x1, z0, z1]. */
function boxOf(outline: readonly [number, number][]): [number, number, number, number] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of outline) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return [x0, x1, z0, z1];
}

function roundAll(o: object): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const [k, v] of Object.entries(o)) out[k] = typeof v === 'number' ? Math.round(v) : v;
  return out;
}

/** The middle of a picture, cut to `width` × `height`'s shape and scaled to it. */
function crop(from: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const scale = Math.max(width / from.width, height / from.height);
  const w = width / scale;
  const h = height / scale;
  const c = out.getContext('2d');
  if (c) {
    c.imageSmoothingQuality = 'high';
    c.drawImage(from, (from.width - w) / 2, (from.height - h) / 2, w, h, 0, 0, width, height);
  }
  return out;
}
