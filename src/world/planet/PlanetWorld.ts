/**
 * PlanetWorld: the game's planet and everything that lights it, for the app shell (DESIGN §9.1, §9.7,
 * §15.3, §15.7; VISION §7).
 *
 * **Frames and units.** The planet renders in planet radii (Tiny Planet's units), at radius 1,
 * centred on the origin, not spinning and not tilted, so world space is the planet-local frame
 * divided by `metresPerUnit` (M, about 689). Everything the game builds (city, hero, lines,
 * effects) goes into `gameGroup`, in planet-local metres: the group is scaled by 1/M under the
 * planet. The simulation works in planet-local metres; `ground`, `colliders` and `anchors` are in
 * metres too.
 *
 * **Lifecycle.**
 *   const world = new PlanetWorld(gameQuality('medium'));
 *   world.look = look;                        // a LookState (contracts/look.ts): read every frame
 *   await world.build(seed);                  // workers make terrain, props and the sky's tables
 *   world.gameGroup.add(city);
 *   world.invalidateShadows();                // after adding or changing static geometry
 *   world.setTimeOfDay('golden', cityLongitude);
 *   // every frame:
 *   world.setShadowFocus(heroPosition);
 *   world.update(dt);
 *   world.placeCamera(camera, pose, 'street');
 *   world.render(renderer, camera, dt);       // shadows, scene, post chain, to the canvas
 *   // and world.dispose() at the end.
 *
 * **API** (positions in planet-local metres unless noted):
 * - `build(seed): Promise<void>` — Pocket with this seed, flattened under the city's outline so the
 *   city ground is GROUND_RADIUS and the terrain mesh 5 cm under it; countryside props (none in the
 *   city).
 * - `gameGroup: THREE.Group`, `metresPerUnit: number`, `scale: PlanetScale` (sea radius etc.).
 * - `ground: GroundFunction` — city sphere inside the outline, the drawn terrain mesh outside, the sea
 *   where that is under water. `surface: PlanetSurface` answers per-direction terrain queries.
 * - `heightAt(dir): number` — the generator's terrain height (terrain units) at a direction.
 * - `colliders: BufferGeometry[]` — terrain outside the city, StaticWorldQuery format.
 * - `anchors: AnchorFeature[]` — kind 'tree', at the crowns of the countryside's trees.
 * - `crowns: CrownList` — the same crowns, and the bushes, as leaves to be driven through.
 * - `placeCamera(camera, pose, mode)` — pose in metres; near/far for 'street' or 'orbit'.
 * - `setTimeOfDay(tod, longitude, glide?)`: the time at a longitude, at once or gliding there;
 *   `hour` (the time now), `sunDirection`, `daylightAt(p): number` (−1 night … 1 midday).
 * - `setShadowFocus(p | null)` — centre of the shadow squares round the hero, every frame.
 * - `invalidateShadows()` — static geometry changed: the planet-wide shadow map follows over the next frames.
 * - `cityGlow` — lights over the streets and the roofs' heights (`render/cityGlow.ts`).
 * - `setWake(position, velocity)` — someone skims the water: a wake follows them.
 * - `visit(centre | null)` — the story goes to another small world (the Moon) or comes home: camera
 *   poses, the shadow focus and `daylightAt` are reckoned from its middle until then. Out there it is
 *   airless, the sun casts the shadows whatever the hour at home, and the planet hangs in the sky.
 * - `aurora` (0…1) — curtains of light by night; nothing in the look asks for them yet.
 * - `update(dt, camera?)`, `render(renderer, camera, dt)`, `resize(cssW, cssH, pixelRatio)`,
 *   `setQuality(q)`, `onContextRestored()`, `dispose()`; `stats` and `gpuMemory()` for
 *   measurements.
 * - Quality: `gameQuality(tier)` (render/quality.ts). For Auto, feed frame times to a
 *   `DynamicResolution` and tell the canvas of its pixel ratio (`ViewSize`, app/viewSize.ts: it takes it on
 *   right before a frame is drawn; `renderer.setPixelRatio()` at any other time is a black frame). render()
 *   follows the drawing buffer's size, and a 'tierDown' answer means `setQuality(gameQuality(lower))`.
 *
 * Meshes in `gameGroup` cast sun shadows (planet map and near squares) unless they are transparent
 * or have `userData.castShadow === false` (`'map'` or `'cascade'`: into that one alone); they are
 * picked up when added directly to `gameGroup` and on `invalidateShadows()`. Lit materials
 * (render/litMaterial.ts) take the planet's lighting once `build()` has installed it.
 * `precompile()` compiles shader programs ahead of their first draw.
 */
import * as THREE from 'three';
import type { TimeOfDay } from '../../contracts/game';
import { newLook, type LookState } from '../../contracts/look';
import type { AnchorFeature, Vec3 } from '../../contracts/world';
import { CITY_CENTRE, CITY_EAST, CITY_LONGITUDE, CITY_SOUTH, GROUND_RADIUS, localToChart } from '../chart';
import { sphereGround, type GroundFunction } from '../physics/staticWorld';
import { AIR_TOP, airHorizon, airSunSine } from '../../render/air';
import { CityGlow, GLOW_MOST } from '../../render/cityGlow';
import { gradeAt, gradeOut, newGrade } from '../../render/grade';
import { setPlanetLighting } from '../../render/litMaterial';
import { LookGlide, towards } from '../../render/look';
import { PostChain, type ChainFrame } from '../../render/post/PostChain';
import { Shutter } from '../../render/post/shutter';
import { Precipitation } from '../../render/precipitation';
import { gameQuality, type GameQuality } from '../../render/quality';
import { SunShadows, type ShadowFrame, type ShadowSettings } from '../../render/shadows';
import { bakeSky, type SkyTables } from '../../render/sky/bake';
import { CLOUD_BASE, CLOUD_BASE_FAR, CLOUD_DEPTH, CLOUD_DEPTH_FAR } from '../../render/sky/clouds';
import { MoonRig, wayForMoon } from '../../render/sky/moonRig';
import { skyTextures, type SkyTextures } from '../../render/sky/textures';
import { SunClock, moonDirection, sunDirection, sunTurn } from '../../render/sunClock';
import { effectiveHeightScale, type PlanetParams } from '../../vendor/tinyplanet/planet/params';
import { createHeightField, type HeightAt } from '../../vendor/tinyplanet/planet/heightField';
import type { MeshData } from '../../vendor/tinyplanet/planet/generator';
import { adoptLocator } from '../../vendor/tinyplanet/planet/props';
import { WAKE_POINTS } from '../../vendor/tinyplanet/render/materials/ocean';
import { PlanetView } from '../../vendor/tinyplanet/render/PlanetView';
import { CASCADE_LAYER, SHADOW_LAYER, SHARP_LAYER } from '../../vendor/tinyplanet/render/SunShadow';
import { countrysideCrowns, terrainCollider, treeAnchors } from './colliders';
import { DEFAULT_PLANET_SEED, gameCityOutline, gamePlanetParams, gameShapeParams, planetScale, type PlanetScale } from './config';
import { newCrownList, type CrownList } from '../crowns';
import { beyondOutlineAt } from '../site';
import { generatePlanet, planetRequest, type PlanetResponse } from './generate';
import { PatchedMesh } from './patchedMesh';
import { PropLod } from './propLod';
import { PlanetSurface } from './surface';

export { SHADOW_LAYER, CASCADE_LAYER, SHARP_LAYER };

/** A camera pose in planet-local metres; fov in degrees (vertical). */
export interface CameraPose {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  fov: number;
}

/**
 * 'street': anywhere a player can be (street level to the tops of towers); the near plane is
 * 10 cm at the ground and grows slowly with altitude. 'orbit': the menu and the dive from space.
 */
export type CameraMode = 'street' | 'orbit';

/** Triangles of the terrain that go into the planet-wide shadow map at a time. */
const TERRAIN_SHARE = 75_000;
/** Where the sun, as the air sees it, hands the shadows over to the Moon, and takes them back. */
const NIGHTFALL = -0.13;
const DAYBREAK = -0.1;
/** Moonlight on a white wall (linear): enough to swing by. */
const MOONLIGHT = [0.185, 0.24, 0.37] as const;
/** The light the hero has of its own by night (the pool under a street lamp has 0.4): dim orange would be brown. */
const HERO_LAMP = 0.3;
/** How much of the lamps' light lies on the streets. A night is dark, with pools of light in it: more, and they run together. */
const POOLS = 0.4;
/** The exposure for dust the sun stands over at this height (a sine): stops, not steps. */
function sunlit(height: number): number {
  return 2.3 * Math.pow(0.74 / 2.3, smooth(-0.12, 0.5, height));
}
/** The other world the story visits: its ground, more or less, and how far from its middle things are still on it (m). */
const AWAY_GROUND = 60;
const AWAY_REACH = 900;
/** The wind's way over the city: from the south-west, along the avenues' slant. */
const WIND_EAST = 0.86;
const WIND_SOUTH = -0.51;

export interface PlanetStats {
  /** Worker: terrain generation (ms), prop placement (ms), the whole request round trip (ms). */
  terrainMs: number;
  propsMs: number;
  workerMs: number;
  /** Main thread after the worker: ground lookup, collider, anchors, view setup (ms). */
  setupMs: number;
  /** The sky's tables, in their own worker (ms). */
  skyMs: number;
  vertices: number;
  props: number;
  colliderTriangles: number;
  anchors: number;
  /** Main thread time of the last shadow pass (ms): the planet's map (a slice of it) and the squares. */
  shadowMs: number;
  /** Planet-wide shadow maps finished so far, and the slices they were drawn in. */
  shadowMapDraws: number;
  shadowSlices: number;
  /** Draw calls and triangles of the last main pass (the scene: what is on screen). */
  mainCalls: number;
  mainTriangles: number;
  /** Worker time spent cutting the terrain and the sea into render patches (ms). */
  patchMs: number;
}

export class PlanetWorld {
  readonly scene = new THREE.Scene();
  readonly gameGroup = new THREE.Group();
  readonly view: PlanetView;

  params: PlanetParams;
  scale: PlanetScale;
  metresPerUnit: number;
  ground: GroundFunction = sphereGround(GROUND_RADIUS);
  surface: PlanetSurface | null = null;
  colliders: THREE.BufferGeometry[] = [];
  anchors: AnchorFeature[] = [];
  crowns: CrownList = newCrownList(0);
  readonly stats: PlanetStats = {
    terrainMs: 0,
    propsMs: 0,
    workerMs: 0,
    setupMs: 0,
    skyMs: 0,
    vertices: 0,
    props: 0,
    colliderTriangles: 0,
    anchors: 0,
    shadowMs: 0,
    shadowMapDraws: 0,
    shadowSlices: 0,
    mainCalls: 0,
    mainTriangles: 0,
    patchMs: 0,
  };
  /** The terrain and the sea drawn patch by patch (null until built, or without patches). */
  terrainPatches: PatchedMesh | null = null;
  oceanPatches: PatchedMesh | null = null;
  /** The countryside's props by distance (null until built). */
  propLod: PropLod | null = null;

  /** What the story, photo mode and the settings ask of the picture; followed smoothly (`glide`). */
  look: LookState = newLook();
  readonly glide = new LookGlide();
  readonly clock = new SunClock();
  readonly shadows: SunShadows;
  readonly cityGlow = new CityGlow();
  /** 0…1: curtains of light in the night sky (a hook: no `LookState` field drives it yet). */
  aurora = 0;
  /**
   * How large a ball the hero is to the light round it (metres): it stands in a soft shadow of its own,
   * wherever the camera looks from. 0 when what `update` is told to focus on is not the hero.
   */
  heroSize = 0.95;
  /** Whether what `update` is told to focus on stands in the shade: by day the eye opens for it. */
  shaded = false;
  /** The next picture is a photograph: sharp, whatever moves. */
  still = false;
  /** The sky dome and the passes after the scene (made with the first renderer it draws with). */
  chain: PostChain | null = null;

  private readonly precipitation: Precipitation;
  private readonly moonRig = new MoonRig();
  private readonly grade = newGrade();
  private sky: SkyTextures | null = null;
  private quality: GameQuality;
  private longitude = CITY_LONGITUDE;
  /** The camera of the frame being rendered, and the renderer's counters when its main pass began. */
  private mainCamera: THREE.Camera | null = null;
  private readonly mainStart = { calls: 0, triangles: 0 };
  private renderer: THREE.WebGLRenderer | null = null;
  private heightField: HeightAt | null = null;
  private mesh: MeshData | null = null;
  private built = false;
  private time = 0;
  private lastUpdate = 0;
  private real = 1 / 60;
  /** Since the last picture: the time that has passed (s), and whether the look has cut. */
  private passed = 1 / 60;
  private cut = true;
  private readonly shutter = new Shutter();
  /** The view has been told to the shutter in this frame. */
  private stepped = false;
  private readonly bufferSize = new THREE.Vector2();
  private readonly drawSize = new THREE.Vector2();
  /** Toward the sun: the shaders' own vector. */
  private readonly sun: THREE.Vector3;
  private readonly moon = new THREE.Vector3(0, 1, 0);
  private night = false;
  /** What the eye has got used to: 1 on the roofs, more down in the shade between them. */
  private eyeOpen = 1;
  private readonly chart = { x: 0, y: 0, z: 0 };
  /** Moonlight fades in once the Moon has the shadow maps, and out before the sun takes them back. */
  private moonFade = 0;
  private cityMapOn = 0;
  private readonly eye = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private hasFocus = false;
  /** The middle of the world the story is visiting (planet-local metres), and whether it is. */
  private readonly away = new THREE.Vector3();
  private isAway = false;
  private readonly cityUp = new THREE.Vector3(CITY_CENTRE.x, CITY_CENTRE.y, CITY_CENTRE.z);
  /** Over where the clouds part for the sun and the Moon: the city, or a place far from it that the story shows. */
  private readonly clearing = new THREE.Vector3(CITY_CENTRE.x, CITY_CENTRE.y, CITY_CENTRE.z);
  private readonly wind = new THREE.Vector3();
  private propsInCascade = false;
  private terrainInCascade = true;
  private castersDirty = true;
  private wakeOn = 0;
  private wakeStep = 0;
  private readonly wakeAt = new THREE.Vector3();
  private wakeStrength = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly shadowFrame: ShadowFrame;
  private readonly chainFrame: ChainFrame = { look: this.glide, grade: this.grade, time: 0, altitude: 0, space: 0, close: true, metre: 1 / 689, subject: 0, hero: this.focus, heroSize: 0, shutter: this.shutter, beams: true, still: false };
  /** The uniforms lit materials take (one object for the planet's life: their programs are cached by it). */
  private readonly lightingUniforms: Record<string, THREE.IUniform>;

  constructor(quality: GameQuality = gameQuality('medium')) {
    this.quality = quality;
    this.params = gamePlanetParams(DEFAULT_PLANET_SEED);
    this.scale = planetScale(this.params);
    this.metresPerUnit = this.scale.metresPerUnit;
    this.view = new PlanetView(quality.planet.defines);
    this.sun = this.view.uniforms.uSunDir.value;
    this.shadowFrame = { sun: this.sun, moon: this.moon, night: false, rate: 0, focus: null, ahead: new THREE.Vector3(), snap: true };
    this.lightingUniforms = { ...(this.view.uniforms as unknown as Record<string, THREE.IUniform>) };
    this.shadows = new SunShadows(this.view.uniforms, shadowSettings(quality));
    this.view.uniforms.uCityMap.value = this.cityGlow.texture;
    this.view.uniforms.uRoofMap.value = this.cityGlow.roofTexture;
    this.precipitation = new Precipitation(this.view.uniforms);
    this.scene.add(this.view.root, this.precipitation.mesh);
    this.gameGroup.name = 'game';
    this.view.spin.add(this.gameGroup);
    this.gameGroup.addEventListener('childadded', () => void (this.castersDirty = true));
    // The main pass's own draws and triangles (the shadow passes render this scene too, with their
    // own cameras): two counter reads a frame, for the harness and the ?stats=1 overlay.
    this.scene.onBeforeRender = (renderer, _scene, camera) => {
      if (camera !== this.mainCamera) {
        // A shadow pass: the squares round the hero draw the terrain patches in their own box; a
        // slice of the planet-wide map has chosen its share of them itself (`install`).
        if (camera.layers.isEnabled(CASCADE_LAYER)) this.terrainPatches?.cull(camera, null);
        return;
      }
      // The main view: patches in the frustum and above the horizon of the sea's sphere (nothing
      // that can hide a patch lies below it but water, which is drawn and hides what is under it).
      const horizon = this.scale.seaRadius - 0.5 / this.metresPerUnit;
      this.terrainPatches?.cull(camera, horizon);
      this.oceanPatches?.cull(camera, horizon);
      this.propLod?.update(this.eye.setFromMatrixPosition(camera.matrixWorld), horizon);
      this.mainStart.calls = renderer.info.render.calls;
      this.mainStart.triangles = renderer.info.render.triangles;
    };
    this.scene.onAfterRender = (renderer, _scene, camera) => {
      if (camera !== this.mainCamera) return;
      const info = renderer.info;
      // With autoReset on, three zeroes the counters after onBeforeRender: they hold this pass alone.
      this.stats.mainCalls = info.render.calls - (info.autoReset ? 0 : this.mainStart.calls);
      this.stats.mainTriangles = info.render.triangles - (info.autoReset ? 0 : this.mainStart.triangles);
    };
  }

  /** Generate the planet for a seed; resolves when it can be drawn and queried. */
  async build(seed: number): Promise<void> {
    const p = gamePlanetParams(seed);
    const t0 = performance.now();
    const sky = bakeSky();
    const res = await generatePlanet(planetRequest(p));
    this.stats.workerMs = performance.now() - t0;
    this.install(p, res);
    this.installSky(await sky);
  }

  /** The sky's tables, which everything lit reads: nothing is drawn before they are there. */
  installSky(tables: SkyTables): void {
    const t = (this.sky = skyTextures(tables));
    this.stats.skyMs = tables.ms;
    const u = this.view.uniforms;
    u.uAirSky.value = t.sky;
    u.uAirShade.value = t.shade;
    u.uNoise.value = t.shapes;
    u.uHeaps.value = t.heaps;
    this.view.oceanUniforms.uFlow.value = t.flow;
  }

  /** Use a generated response (from build(), or generatePlanetSync() in tests and tools). */
  install(p: PlanetParams, res: PlanetResponse): void {
    if (!res.terrain) throw new Error('PlanetWorld: no terrain in the response');
    const t1 = performance.now();
    this.params = p;
    this.scale = planetScale(p);
    this.metresPerUnit = this.scale.metresPerUnit;
    this.mesh = res.terrain.mesh;
    this.stats.terrainMs = res.ms - (res.propsMs ?? 0);
    this.stats.propsMs = res.propsMs ?? 0;
    this.stats.vertices = res.terrain.vertexCount;

    const view = this.view;
    const heightScale = effectiveHeightScale(gameShapeParams(p));
    view.applyParams(p);
    view.setTerrain(res.terrain, heightScale, false);
    if (res.props) view.setProps(res.props);
    // Draw the terrain and the sea patch by patch (the view has just made their geometries; the
    // sea's has its own index once the sea level is applied).
    const terrain = (this.terrainPatches = res.patches ? new PatchedMesh(view.terrain, res.patches.terrain) : null);
    this.oceanPatches = res.patches?.ocean && view.ocean.geometry !== view.terrain.geometry ? new PatchedMesh(view.ocean, res.patches.ocean, 3000, 6) : null;
    this.stats.patchMs = res.patches?.ms ?? 0;
    const parts = terrain ? Math.max(1, Math.round(terrain.triangles / TERRAIN_SHARE)) : 1;
    this.shadows.parted = terrain ? { mesh: view.terrain, parts, show: (i) => terrain.part(i, parts) } : null;
    // Props near the camera in full, the rest as their far models or not at all (behind the
    // horizon); all of them cast into the planet-wide shadow map.
    this.propLod?.dispose();
    this.propLod = res.props ? new PropLod(view, this.quality.propNear / this.metresPerUnit) : null;

    // The worker built the surface lookup for the props already: adopt it rather than rebuild it.
    if (res.locator) adoptLocator(this.mesh, res.locator);
    this.surface = new PlanetSurface(this.mesh, this.scale, gameCityOutline(p));
    this.ground = this.surface.ground;
    this.heightField = createHeightField(gameShapeParams(p));
    for (const g of this.colliders) g.dispose();
    this.colliders = [terrainCollider(this.mesh, this.scale, gameCityOutline(p))];
    this.anchors = res.props ? treeAnchors(res.props.sets, this.scale) : [];
    this.crowns = res.props ? countrysideCrowns(res.props.sets, this.scale) : newCrownList(0);
    this.stats.props = res.props ? res.props.sets.reduce((n, s) => n + s.count, 0) : 0;
    this.stats.colliderTriangles = this.colliders[0].index!.count / 3;
    this.stats.anchors = this.anchors.length;

    // The game group: planet-local metres, scaled into planet radii.
    const k = 1 / this.metresPerUnit;
    this.gameGroup.scale.setScalar(k);
    // The planet and the city hold still: compute their matrices once rather than every frame.
    for (const o of [view.root, view.tilt, view.spin, this.gameGroup]) {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    }
    view.root.updateMatrixWorld(true);
    const u = view.uniforms;
    u.uMetre.value = k;
    u.uAirGround.value = GROUND_RADIUS * k;
    view.oceanUniforms.uDepthMetres.value = heightScale * this.metresPerUnit;
    this.shadows.metre = k;
    this.shadows.radius = (GROUND_RADIUS + 250) * k;
    this.chainFrame.metre = k;
    this.installLighting();
    this.built = true;
    this.castersDirty = true;
    this.stats.setupMs = performance.now() - t1;
  }

  get ready(): boolean {
    return this.built;
  }

  /** Terrain height (terrain units, like the mesh's data.x) at a direction, from the generator. */
  heightAt(dir: Vec3): number {
    if (!this.heightField) return 0;
    const r = Math.hypot(dir.x, dir.y, dir.z) || 1;
    return this.heightField(dir.x / r, dir.y / r, dir.z / r);
  }

  // -------------------------------------------------------------------------------------------
  // Sun and time of day

  /** Unit vector towards the sun, planet-local (world) frame. */
  get sunDirection(): THREE.Vector3 {
    return this.sun;
  }

  /** Unit vector towards the light that casts the shadows: the sun, or the Moon by night. */
  get lightDirection(): THREE.Vector3 {
    return this.view.uniforms.uKeyDir.value;
  }

  /** Local solar time at the city, 0…24, as shown now. */
  get hour(): number {
    return this.clock.hour;
  }

  /**
   * Place the sun so the city at longitude `longitudeRad` (planet-local, chart x / R) has this
   * time of day: at once, or with `glide` over a few seconds as `update` is called. The planet does
   * not turn, so every other longitude has its own time: east of the start is later, west is earlier
   * (DESIGN §9.7).
   */
  setTimeOfDay(tod: TimeOfDay, longitudeRad: number, glide = false): void {
    this.longitude = longitudeRad;
    this.clock.set(tod);
    if (glide) return;
    this.clock.update(0, 0, this.look.hour, true);
    this.placeSun();
  }

  private placeSun(): void {
    sunDirection(this.clock.hour, this.longitude, this.sun);
    moonDirection(this.clock.hour, this.longitude, this.moon);
  }

  /** To another small world round `centre` (planet-local metres), or home again (null): a cut either way. */
  visit(centre: Vec3 | null): void {
    this.isAway = centre !== null;
    if (centre) this.away.set(centre.x, centre.y, centre.z);
    else this.away.set(0, 0, 0);
    const k = 1 / this.metresPerUnit;
    this.view.uniforms.uAway.value.set(this.away.x * k, this.away.y * k, this.away.z * k, centre ? (AWAY_REACH * k) ** 2 : 0);
    // Another sky and other shadows, and the eye used to them.
    this.look.snap = true;
  }

  /** −1 (deep night) … 0 (sunrise, sunset) … 1 (the sun 30° or more up), at a point (away from home: of the world there). */
  daylightAt(p: Vec3): number {
    const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) || 1;
    const s = (p.x * this.sun.x + p.y * this.sun.y + p.z * this.sun.z) / r;
    return Math.max(-1, Math.min(1, 2 * s));
  }

  // -------------------------------------------------------------------------------------------
  // Camera

  /** Put a camera (world units) at a pose given in planet-local metres, with near/far for the mode. */
  placeCamera(camera: THREE.PerspectiveCamera, pose: CameraPose, mode: CameraMode = 'street'): void {
    const k = 1 / this.metresPerUnit;
    const o = this.away;
    camera.position.set((o.x + pose.position.x) * k, (o.y + pose.position.y) * k, (o.z + pose.position.z) * k);
    camera.up.set(pose.up.x, pose.up.y, pose.up.z).normalize();
    camera.lookAt((o.x + pose.target.x) * k, (o.y + pose.target.y) * k, (o.z + pose.target.z) * k);
    camera.fov = pose.fov;
    const q = pose.position;
    const dist = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z);
    const altitude = Math.max(0, dist - GROUND_RADIUS);
    if (this.isAway) {
      // Nothing out there comes as near as a wall does in the streets, and home is far: the depth
      // buffer needs all the near plane it can get.
      camera.near = Math.min(4, Math.max(0.3, (dist - AWAY_GROUND) * 0.04)) * k;
      camera.far = (o.length() + GROUND_RADIUS + 1500) * k;
    } else if (mode === 'street') {
      // 10 cm at the ground (the chase camera can pass close to walls); a little more higher up,
      // where nothing is near and distant ground needs the depth precision.
      camera.near = Math.min(2, Math.max(0.1, altitude * 0.002)) * k;
      // The far side of the planet from up high; the sky itself is drawn without depth.
      camera.far = 8;
    } else {
      camera.near = Math.max(0.5, altitude * 0.004) * k;
      camera.far = dist * k + 6;
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // -------------------------------------------------------------------------------------------
  // Shadows

  /** Centre the shadow squares round the hero here, or switch them off with null. */
  setShadowFocus(p: Vec3 | null): void {
    this.hasFocus = !!p;
    if (!p) return;
    const k = 1 / this.metresPerUnit;
    this.focus.set(p.x, p.y, p.z).add(this.away).multiplyScalar(k);
    // The countryside casts into the squares only when they can reach it: hills from
    // within about 130 m of the city's edge, props (beyond the edge) from within about 75 m.
    const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) || 1;
    const beyond = this.isAway ? -Infinity : beyondOutlineAt(gameCityOutlineOf(this.params), p.x / r, p.y / r, p.z / r);
    const props = beyond > -75;
    const terrain = beyond > -130;
    if (props !== this.propsInCascade) {
      this.propsInCascade = props;
      this.view.setPropsInCascade(props);
      this.propLod?.setInCascade(props);
    }
    if (terrain !== this.terrainInCascade) {
      this.terrainInCascade = terrain;
      this.view.setTerrainInCascade(terrain);
    }
  }

  /** Redraw the planet-wide shadow map (call after adding or changing static geometry). */
  invalidateShadows(): void {
    this.castersDirty = true;
  }

  private updateCasters(): void {
    if (!this.castersDirty) return;
    this.castersDirty = false;
    this.gameGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const flag = o.userData.castShadow as boolean | 'map' | 'cascade' | undefined;
      const casts = flag !== false && mats.every((m) => !m.transparent);
      if (casts && flag !== 'cascade') o.layers.enable(SHADOW_LAYER);
      else o.layers.disable(SHADOW_LAYER);
      if (casts && flag !== 'map') o.layers.enable(CASCADE_LAYER);
      else o.layers.disable(CASCADE_LAYER);
    });
    this.shadows.invalidate();
  }

  // -------------------------------------------------------------------------------------------
  // Hooks

  /**
   * Somebody skims the water at `position` (metres) with `velocity` (m/s): foam trails behind them.
   * Call it every frame they touch it; the wake spreads and fades by itself once they do not.
   */
  setWake(position: Vec3, velocity: Vec3): void {
    const k = 1 / this.metresPerUnit;
    this.wakeAt.set(position.x, position.y, position.z).normalize().multiplyScalar(this.scale.seaRadiusMetres * k);
    const speed = Math.sqrt(velocity.x * velocity.x + velocity.y * velocity.y + velocity.z * velocity.z);
    this.wakeStrength = Math.min(1, speed / 14);
  }

  private updateWake(dt: number): void {
    const on = this.wakeStrength > 0.05;
    if (!on && this.wakeOn <= 0) return;
    const points = this.view.oceanUniforms.uWake.value as THREE.Vector4[];
    this.wakeOn = on ? Math.min(1, this.wakeOn + dt * 4) : Math.max(0, this.wakeOn - dt * 0.7);
    this.wakeStep += dt;
    // A new point every 0.16 s: the ten of them are a second and a half of water.
    if (this.wakeStep > 0.16 || points[0].w === 0) {
      this.wakeStep = 0;
      for (let i = WAKE_POINTS - 1; i > 0; i--) points[i].copy(points[i - 1]);
    }
    if (on) points[0].set(this.wakeAt.x, this.wakeAt.y, this.wakeAt.z, this.wakeStrength);
    else points[0].w = Math.max(0.001, points[0].w * (1 - dt * 3));
    this.wakeStrength = 0;
    if (this.wakeOn <= 0) for (const q of points) q.w = 0;
    this.view.oceanUniforms.uWakeOn.value = this.wakeOn;
  }

  // -------------------------------------------------------------------------------------------
  // Frame

  /**
   * @param dt seconds of play (0 while paused): waves, clouds and the moving day go by it, the glides by the
   * clock on the wall (or by play, where that runs ahead of it: frames that are not drawn take no time).
   * @param camera where the frame is seen from, drawn or not: without it `render` has to find out by itself
   * how the view has moved, from picture to picture.
   */
  update(dt: number, camera?: THREE.PerspectiveCamera): void {
    const now = performance.now();
    const wall = this.lastUpdate === 0 ? 1 / 60 : Math.max(0, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    this.real = Math.min(0.1, Math.max(dt, wall));
    this.time += dt;
    this.stepped = !!camera;
    if (camera) this.follow(camera, dt > 0 ? dt : wall);
    this.glide.update(this.look, this.real, this.stepped && this.shutter.jumped);
    this.passed += this.real;
    this.cut ||= this.glide.cut;
    // An evening's play is long, and the shaders count the seconds in 32 bits: rain falling for hours would
    // begin to stutter. The clock starts over where the picture cuts anyway, or in the end just so.
    if (this.time > (this.glide.cut ? 1200 : 7200)) this.time = 0;
    this.clock.update(dt, this.real, this.look.hour, this.glide.cut);
    this.placeSun();
    if (!this.built) return;
    this.view.update(this.time, dt);
    this.updateWeather(dt);
    this.updateWake(dt);
    this.cityGlow.step();
  }

  private follow(camera: THREE.PerspectiveCamera, seconds: number): void {
    const M = this.metresPerUnit;
    this.shutter.step(camera, seconds, M, camera.position.length() * M - GROUND_RADIUS);
  }

  private updateWeather(dt: number): void {
    const u = this.view.uniforms;
    const g = this.glide;
    u.uWeather.value.set(g.rain, g.snow, g.wet, g.fog);
    // The sky closes as it comes down: a shower leaves gaps for the sun, a downpour none.
    const over = Math.max(smooth(0.12, 0.85, g.rain), smooth(0.08, 0.8, g.snow) * 0.92, smooth(0.15, 0.9, g.fog) * 0.6);
    u.uOvercast.value = over;
    const k = u.uMetre.value;
    const speed = 1 + 11 * g.wind;
    const w = this.wind;
    w.set(
      CITY_EAST.x * WIND_EAST + CITY_SOUTH.x * WIND_SOUTH,
      CITY_EAST.y * WIND_EAST + CITY_SOUTH.y * WIND_SOUTH,
      CITY_EAST.z * WIND_EAST + CITY_SOUTH.z * WIND_SOUTH,
    );
    u.uWindVel.value.copy(w).multiplyScalar(speed * k);
    // The clouds go round with it, slowly: the noise they are cut from is read 1.15 times round.
    u.uCloudDrift.value.addScaledVector(w, -dt * (1.6 + 5 * g.wind) * k * 1.5);
    const cover = u.uCloudShade.value;
    // The clouds part where the light comes to the city from: the sun (or the Moon) stands in clear sky
    // over the streets, whatever drifts by. Overcast, they do not.
    // By day they leave the Moon a window too: it is worth seeing, and the bigger the more so.
    const moonGap = Math.min(0.6, 0.1 + 0.75 * this.moonRig.radius) * (1 - over);
    this.gapToward(u.uKeyDir.value, this.night ? 0.1 + moonGap : 0.2 * (1 - over), u.uCloudGap.value);
    // And whoever looks home from the Moon finds the city's lights in a window of the clouds.
    this.gapToward(this.moon, this.isAway ? 0.42 * (1 - over) : moonGap, u.uMoonGap.value);
    cover.z = THREE.MathUtils.lerp(0.44, 1.2, Math.max(over, smooth(0, 0.2, g.rain) * 0.45));
    cover.y = 0.6 * (1 - over);
  }

  /** Where the way from the city toward `dir` goes through the clouds, and how wide a hole to leave there. */
  private gapToward(dir: THREE.Vector3, radius: number, out: THREE.Vector4): void {
    const u = this.view.uniforms;
    const ground = u.uAirGround.value, shell = u.uCloudShade.value.x;
    const b = this.clearing.dot(dir) * ground;
    const t = -b + Math.sqrt(Math.max(0, b * b - ground * ground + shell * shell));
    const at = this.tmp.copy(this.clearing).multiplyScalar(ground).addScaledVector(dir, t).normalize();
    out.set(at.x, at.y, at.z, radius);
  }

  /** The clearing stays over the city, wherever in it one is; far from there it follows, slowly, unless the picture cuts. */
  private updateClearing(camera: THREE.PerspectiveCamera, altitude: number): void {
    const here = this.tmp.copy(camera.position).normalize();
    const far = altitude < 700 && here.dot(this.cityUp) < 0.78;
    if (!far) here.copy(this.cityUp);
    if (this.clearing.distanceToSquared(here) < 1e-6) return;
    // (Copied on a cut, and not blended with a share of 1: that would keep what is not a number for good.)
    if (this.shutter.cut) this.clearing.copy(here);
    else this.clearing.lerp(here, 1 - Math.exp(-this.passed / 6)).normalize();
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, dt: number): void {
    if (!this.built || !this.sky) {
      renderer.setRenderTarget(null);
      renderer.clear();
      return;
    }
    const chain = this.prepare(renderer);
    if (!this.stepped) this.follow(camera, dt > 0 ? dt : this.passed);
    // Whoever cuts, cuts everything: the eye is used to the new light, and the rain falls straight.
    if (this.cut) this.shutter.cut = true;
    const passed = Math.max(0.001, this.passed);
    const g = this.glide;
    const u = this.view.uniforms;
    const M = this.metresPerUnit;
    const eye = camera.position;
    const r = eye.length();
    const altitude = r * M - GROUND_RADIUS;
    // Down in the air the sky is a dome; out of it the planet wears its air as a rim.
    const space = smooth(420, 1500, altitude);
    const air = 1 - smooth(AIR_TOP[0], AIR_TOP[1], altitude);
    const horizon = airHorizon(r, u.uAirGround.value);
    const sunHere = airSunSine(r > 0 ? eye.dot(this.sun) / r : 1, horizon);
    const isAway = this.isAway;

    this.updateClearing(camera, altitude);
    // The clouds' shadows start in the middle of them.
    u.uCloudShade.value.x = u.uAirGround.value + THREE.MathUtils.lerp(CLOUD_BASE + 0.35 * CLOUD_DEPTH, CLOUD_BASE_FAR + 0.35 * CLOUD_DEPTH_FAR, space) * u.uMetre.value;
    this.updateDome(chain, camera, space, air, sunHere);
    this.updateNight(camera);
    // From space the picture is the planet in the sun, whatever the time below; a night city still
    // wants the eye a little wider.
    if (isAway) gradeOut(this.adaptOut(camera), this.grade);
    else {
      gradeAt(THREE.MathUtils.lerp(sunHere, Math.min(0.62, Math.max(0.16, sunHere)), space), this.grade);
      this.adaptEye(camera, altitude, sunHere);
    }
    u.uDetailBoost.value = this.quality.tier === 'low' ? 0 : THREE.MathUtils.clamp((3.9 - r) / 0.9, 0, 2);
    // Metre-scale ground detail below a few hundred metres (the shader fades it by pixel size too).
    this.view.fineDetail = this.quality.tier === 'low' ? 0 : 1 - smooth(150, 400, altitude);
    this.precipitation.update(camera, this.bufferSize.y, this.quality.drops, altitude > CLOUD_BASE - 20, passed, this.shutter.cut);

    // --- Shadows
    this.updateCasters();
    const t0 = performance.now();
    const f = this.shadowFrame;
    f.night = this.night;
    f.rate = sunTurn(this.clock.rate);
    f.focus = this.hasFocus ? this.focus : null;
    const m = camera.matrixWorld.elements;
    f.ahead.set(-m[8], -m[9], -m[10]);
    f.snap = this.cut;
    this.shadows.render(renderer, this.scene, f, passed);
    this.stats.shadowMs = performance.now() - t0;
    this.stats.shadowMapDraws = this.shadows.stats.maps;
    this.stats.shadowSlices = this.shadows.stats.slices;

    // --- The picture
    const c = this.chainFrame;
    c.time = this.time;
    c.altitude = altitude;
    c.space = space;
    c.close = altitude < 900 || isAway;
    c.still = this.still;
    // How far into the view the hero is: what motion blur keeps still, over the air as well.
    c.heroSize = this.hasFocus ? this.heroSize * u.uMetre.value : 0;
    c.subject = this.hasFocus ? Math.max(0, this.tmp.copy(this.focus).sub(eye).dot(f.ahead)) : 0;
    c.beams = !isAway && u.uOvercast.value < 0.9 && (this.night ? this.moonFade > 0.05 : sunHere > -0.02);
    const haze = chain.haze;
    haze.set(0.00115 + 0.0014 * Math.max(g.rain, g.snow) + 0.0005 * smooth(0.3, 0.05, Math.abs(sunHere - 0.12)), 78, fogDensity(g.fog), 34 + 95 * g.fog * g.fog);
    // The main pass: the scene's onBeforeRender culls the terrain, the sea and the props for it.
    this.mainCamera = camera;
    chain.render(renderer, this.scene, camera, c);
    this.mainCamera = null;
    this.shutter.drawn();
    this.stepped = this.cut = false;
    this.passed = 0;
  }

  /** Down in a street, by day, the eye opens: up to half a stop at the foot of the towers. */
  private adaptEye(camera: THREE.PerspectiveCamera, altitude: number, sunHere: number): void {
    let want = 1;
    if (altitude < 200) {
      const p = this.tmp.copy(camera.position).multiplyScalar(this.metresPerUnit);
      localToChart(p.x, p.y, p.z, this.chart);
      const over = Math.max(0, this.cityGlow.heightAt(this.chart.x, this.chart.z) - altitude) * 0.042;
      // Less at midday, when the sun gets down there too.
      const most = 0.55 - 0.43 * smooth(0.25, 0.7, sunHere);
      const day = smooth(-0.08, 0.06, sunHere);
      want = 1 + most * (1 - 1 / Math.sqrt(1 + over * over)) * day;
      // Whoever the picture is about is what it is exposed for, though the street behind them lies in the sun.
      if (this.shaded && this.hasFocus) want *= 1 + 0.2 * smooth(0.2, 0.55, sunHere);
      // And under a closed sky, though a rainy day should still look like one.
      want *= 1 + 0.3 * this.view.uniforms.uOvercast.value * day;
    }
    // Through a long lens, straight at the sun, it closes: the sunrise is red and gold, and not white.
    const m = camera.matrixWorld.elements;
    const at = -(m[8] * this.sun.x + m[9] * this.sun.y + m[10] * this.sun.z);
    want *= 1 - 0.56 * smooth(44, 24, camera.fov) * smooth(0.95, 0.99, at) * smooth(-0.2, 0, sunHere) * (1 - this.view.uniforms.uOvercast.value);
    this.grade.exposure *= this.openTo(want, 0.9);
  }

  /** The eye takes a moment, unless the view was cut. What a view that points nowhere made of it does not stay. */
  private openTo(want: number, seconds: number): number {
    const next = this.eyeOpen + (want - this.eyeOpen) * (this.shutter.cut ? 1 : 1 - Math.exp(-this.passed / seconds));
    return (this.eyeOpen = Number.isFinite(next) ? next : 1);
  }

  /**
   * Out where there is no air: how far the eye opens for what is in the middle of the picture. Sunlit dust
   * is as bright as a street at noon, its dark side as dark as one at night, and home, at night in the
   * middle of the stars, is worth waiting for.
   */
  private adaptOut(camera: THREE.PerspectiveCamera): number {
    const k = this.view.uniforms.uMetre.value;
    const m = camera.matrixWorld.elements;
    const at = this.tmp.copy(this.away).multiplyScalar(-k).add(camera.position);
    const ground = AWAY_GROUND * k;
    // Where the middle of the picture meets the ground, if it does.
    const b = -(at.x * m[8] + at.y * m[9] + at.z * m[10]);
    const c = at.lengthSq() - ground * ground;
    const d = b * b - c;
    let want = 1.75;
    if (d > 0 && b < 0) {
      const far = -b - Math.sqrt(d);
      at.x -= m[8] * far;
      at.y -= m[9] * far;
      at.z -= m[10] * far;
      want = sunlit(at.dot(this.sun) / ground);
    }
    if (this.hasFocus) {
      // With the hero near by and in the picture, it is the hero one looks at: standing in the sun, or not.
      const to = at.copy(this.focus).sub(camera.position);
      const far = to.length();
      const share = (1 - smooth(14 * k, 40 * k, far)) * smooth(0.55, 0.85, -(to.x * m[8] + to.y * m[9] + to.z * m[10]) / Math.max(far, 1e-9));
      at.copy(this.away).multiplyScalar(-k).add(this.focus);
      want = THREE.MathUtils.lerp(want, sunlit(at.dot(this.sun) / Math.max(at.length(), 1e-9)), 0.92 * share);
    }
    return this.openTo(want, 0.8);
  }

  /** The sky's own uniforms: stars, Moon, cirrus, rainbow. */
  private updateDome(chain: PostChain, camera: THREE.PerspectiveCamera, space: number, air: number, sunHere: number): void {
    const d = chain.dome.uniforms;
    const g = this.glide;
    const u = this.view.uniforms;
    // The band along the horizon narrows to the planet's blue rim (post/composite.ts) on the way out.
    const altitude = camera.position.length() * this.metresPerUnit - GROUND_RADIUS;
    d.uAirOver.value.set(air, 1 - smooth(650, 1500, altitude));
    const over = u.uOvercast.value;
    // Out of the air the stars are always there, a little shy of a sunlit planet.
    d.uStars.value.set(this.isAway ? 1.15 : 1 - 0.45 * smooth(-0.13, 0.1, sunHere), 1 - smooth(-0.13, -0.015, sunHere));
    // (One climbs through the cirrus at 470 metres: it is gone by then.)
    d.uCirrus.value = 0.8 * (1 - over) * (1 - smooth(280, 440, altitude));
    d.uRainbow.value = smooth(0.03, 0.16, g.rain) * (1 - smooth(0.4, 0.75, g.rain)) * smooth(0.02, 0.08, sunHere) * (1 - smooth(0.42, 0.62, sunHere)) * air;
    d.uAurora.value = this.aurora;
    // The planet's angular radius from here, for the Moon to stand beside.
    const wide = Math.asin(Math.min(1, u.uAirGround.value / Math.max(camera.position.length(), u.uAirGround.value)));
    this.moonRig.update(this.moon, this.look.moonToward, g.moonLed, g.moonSize, camera, this.look.moonStays ? 0 : space, wide);
    d.uMoonDir.value.copy(this.moonRig.dir);
    d.uMoonRight.value.copy(this.moonRig.right);
    d.uMoonUp.value.copy(this.moonRig.up);
    d.uMoon.value.set(Math.sin(this.moonRig.radius), g.moonFace, g.moonEyes, g.moonArms);
    wayForMoon(this.moonRig.radius, g.moonFace, g.moonArms, air, d.uMoonWay.value);
  }

  /** Who casts the shadows, and how bright the Moon is. */
  private updateNight(camera: THREE.PerspectiveCamera): void {
    const u = this.view.uniforms;
    // Where it matters: about the hero; in the menu, about the city.
    const at = this.hasFocus ? this.tmp.copy(this.focus).normalize() : camera.position.length() < 1.6 ? this.tmp.copy(camera.position).normalize() : this.cityUp;
    const s = airSunSine(at.dot(this.sun), 0);
    const cut = this.cut;
    // Out there the sun casts the shadows; the night at home has the Moon all the same (the one we stand on).
    const isAway = this.isAway;
    const want = !isAway && s < (this.night ? DAYBREAK : NIGHTFALL);
    if (want) this.night = true;
    else if (this.moonFade <= 0 || cut || isAway) this.night = false;
    const lit = isAway || (want && (this.shadows.byMoon || cut)) ? 1 : 0;
    this.moonFade = cut ? lit : towards(this.moonFade, lit, this.passed / 1.4);
    // The light comes from where the Moon is seen to be, and grows a little with it.
    this.moon.copy(this.moonRig.dir);
    if (isAway) this.moon.copy(this.away).normalize();
    else if (camera.position.length() > 1.6) moonDirection(this.clock.hour, this.longitude, this.moon);
    const size = isAway ? 0.62 : 1 + 0.045 * (this.glide.moonSize - 1);
    const k = this.moonFade * size;
    u.uMoonlight.value.setRGB(MOONLIGHT[0] * k, MOONLIGHT[1] * k, MOONLIGHT[2] * k);
    // The lamps' map, faded in when it is ready.
    if (this.cityGlow.ready && this.cityMapOn < 1) this.cityMapOn = Math.min(1, this.cityMapOn + (cut ? 1 : this.passed / 1.2));
    // From far off a street of lamps has to stand for everything that is lit in it.
    const far = camera.position.length();
    u.uCityOn.value.set(this.cityMapOn * GLOW_MOST * (1 + 1.4 * smooth(1.6, 2.6, far)), this.cityMapOn, POOLS + (1 - POOLS) * smooth(1.3, 2.4, far));
    // The hero's own, once it is dark there. (`heroSize` 0: the picture is about something else.)
    u.uHeroLamp.value = this.hasFocus && this.heroSize > 0 && !isAway ? HERO_LAMP * smooth(0.03, -0.14, s) : 0;
  }

  /** Create the GPU-side pieces on first use, and follow the canvas's size. */
  private prepare(renderer: THREE.WebGLRenderer): PostChain {
    if (!this.chain || this.renderer !== renderer) {
      if (this.chain) this.scene.remove(this.chain.dome.mesh);
      this.chain?.dispose();
      this.renderer = renderer;
      this.chain = new PostChain(renderer, this.view.uniforms, this.quality);
      this.scene.add(this.chain.dome.mesh);
      this.bufferSize.set(0, 0);
    }
    const size = renderer.getDrawingBufferSize(this.drawSize);
    if (size.x !== this.bufferSize.x || size.y !== this.bufferSize.y) {
      this.bufferSize.copy(size);
      const screen = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
      this.chain.setSize(size.x, size.y, screen / renderer.getPixelRatio());
    }
    return this.chain;
  }

  /**
   * After a lost WebGL context comes back (iOS drops it under memory pressure, DESIGN §15.8): textures
   * and buffers are uploaded again by three from their data; what was drawn is gone, so the shadow maps
   * are drawn anew on the next frame.
   */
  onContextRestored(): void {
    this.shadows.forget();
    // three forgets which framebuffer is which: start the chain over.
    if (this.chain) {
      this.scene.remove(this.chain.dome.mesh);
      this.chain.dispose();
      this.chain = null;
    }
  }

  /** The canvas changed size (CSS pixels and pixel ratio); render() also follows it on its own. */
  resize(_cssWidth: number, _cssHeight: number, _pixelRatio: number): void {
    if (this.renderer) this.prepare(this.renderer);
  }

  setQuality(q: GameQuality): void {
    this.quality = q;
    if (this.propLod) this.propLod.nearDistance = q.propNear / this.metresPerUnit;
    this.view.setQuality(q.planet.defines);
    this.propLod?.setDefines(q.planet.defines);
    this.shadows.setSettings(shadowSettings(q));
    this.chain?.setQuality(q);
    if (this.built) this.installLighting();
  }

  private installLighting(): void {
    setPlanetLighting({ uniforms: this.lightingUniforms, defines: { ...this.quality.planet.defines } });
  }

  // -------------------------------------------------------------------------------------------
  // Compiling ahead

  /**
   * Compile the shader programs `root` (the whole scene by default, and then the post passes too)
   * draws with, ahead of its first draw: a program compiles at its first draw otherwise, a stall of
   * that frame. Each is used once as soon as the driver has it ready (`programsReady`), and a frame
   * is let through after every 10 ms or so of this work: one slow compile a frame at worst, many
   * quick ones in one. Every quality tier draws with the same programs (render/quality.ts): what the
   * load compiles serves them all.
   */
  async precompile(renderer: THREE.WebGLRenderer, camera: THREE.Camera, root: THREE.Object3D = this.scene): Promise<void> {
    if (!this.built) return;
    const chain = this.prepare(renderer);
    let slice = performance.now();
    const step = async (programs: unknown[]) => {
      const fresh = programs.filter((p) => !!p && !this.usedPrograms.has(p as object));
      if (fresh.length > 0) {
        await programsReady(renderer, fresh);
        for (const p of fresh) this.usedPrograms.add(p as object);
      }
      if (performance.now() - slice < 10) return;
      await nextFrame();
      slice = performance.now();
    };
    if (root === this.scene) await step(chain.precompile(renderer));
    for (const o of drawnOnce(root)) {
      if (!this.built) return;
      await step(this.compile(renderer, camera, o));
    }
    // The shadow maps draw every caster with one depth-only material: a program for each kind of
    // object (plain, instanced, skinned), compiled here too.
    const caster = this.shadows.casterMaterial;
    for (const o of castersOnce(root)) {
      if (!this.built) return;
      const mesh = o as THREE.Mesh;
      const own = mesh.material;
      mesh.material = caster;
      try {
        await step(this.compile(renderer, camera, o));
      } finally {
        mesh.material = own;
      }
    }
  }

  /** Programs `precompile` has used once: their first use, a wait on the driver, is behind them. */
  private readonly usedPrograms = new WeakSet<object>();

  private compile(renderer: THREE.WebGLRenderer, camera: THREE.Camera, object: THREE.Object3D): unknown[] {
    const target = renderer.getRenderTarget();
    try {
      // The scene is drawn into the chain's target: linear output (another variant than the canvas's).
      renderer.setRenderTarget(this.chain!.scene);
      const materials = renderer.compile(object, camera, this.scene);
      return [...materials].map((m) => (renderer.properties.get(m) as { currentProgram?: unknown }).currentProgram);
    } finally {
      renderer.setRenderTarget(target);
    }
  }

  /**
   * Approximate GPU memory (bytes): vertex and index buffers in the scene, render targets, shadow
   * maps and the sky's tables. Textures from the city are not counted.
   */
  gpuMemory(): { geometry: number; targets: number; total: number } {
    const seen = new Set<THREE.BufferAttribute | THREE.InterleavedBuffer>();
    let geometry = 0;
    const count = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null | undefined) => {
      if (!a) return;
      const buf = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : (a as THREE.BufferAttribute);
      if (seen.has(buf)) return;
      seen.add(buf);
      geometry += buf.array.byteLength;
    };
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry) return;
      for (const a of Object.values(m.geometry.attributes)) count(a as THREE.BufferAttribute);
      count(m.geometry.index);
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) {
        count(im.instanceMatrix);
        count(im.instanceColor);
      }
    });
    // The shadow maps, the chain's targets, and the sky's and the city's tables (half a megabyte of
    // air and a mebibyte or two of noise, mipmaps included).
    let targets = this.shadows.bytes + (this.chain?.bytes ?? 0);
    targets += 64 ** 3 * 4 * 1.15 + 32 ** 3 * 4 * 1.15 + 32 * 12 * 32 * 8 + 640 * 640 * 4;
    return { geometry, targets, total: geometry + targets };
  }

  dispose(): void {
    setPlanetLighting(null);
    this.propLod?.dispose();
    this.chain?.dispose();
    this.chain = null;
    this.precipitation.dispose();
    this.shadows.dispose();
    this.cityGlow.dispose();
    if (this.sky) for (const t of [this.sky.sky, this.sky.shade, this.sky.shapes, this.sky.heaps, this.sky.flow]) t.dispose();
    this.sky = null;
    this.view.dispose();
    for (const g of this.colliders) g.dispose();
    this.colliders = [];
    this.built = false;
  }
}

/**
 * Wait until the driver has compiled and linked these programs (three's `isReady`, which asks
 * KHR_parallel_shader_compile; without the extension it answers at once), or at most `timeoutMs`;
 * then use each once. On a program's first use three checks its link and reads its uniforms'
 * locations, calls that wait for the driver to finish the compile and everything queued before
 * them: made here, under the menu, rather than in the first frame of play that draws with it (the
 * aim markers, first drawn as the dive lands).
 */
function programsReady(renderer: THREE.WebGLRenderer, programs: unknown[], timeoutMs = 10000): Promise<void> {
  type Program = { isReady(): boolean; getUniforms(): unknown };
  const list = programs.filter((p): p is Program => !!p && typeof (p as Partial<Program>).isReady === 'function');
  const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
  const t0 = performance.now();
  return new Promise((resolve) => {
    const check = () => {
      if (!parallel || list.every((p) => p.isReady()) || performance.now() - t0 > timeoutMs) {
        for (const p of list) p.getUniforms();
        resolve();
      } else setTimeout(check, 16);
    };
    check();
  });
}

/**
 * One drawable object for each material and kind of object under `root` (a program depends on
 * both: an instanced mesh and a plain one with one material are two programs).
 */
function drawnOnce(root: THREE.Object3D): THREE.Object3D[] {
  const seen = new Set<string>();
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    const geometry = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!material || !geometry) return;
    const ids = Array.isArray(material) ? material.map((m) => m.uuid).join(',') : material.uuid;
    const colors = geometry.getAttribute('color')?.itemSize ?? 0;
    const key = `${ids}:${o.type}:${(o as THREE.InstancedMesh).instanceColor ? 1 : 0}:${colors}:${geometry.morphAttributes.position ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(o);
  });
  return out;
}

/**
 * One mesh for each kind of object under `root`, for the shadow maps' caster programs (a part of
 * the city just added is not on a shadow layer yet: every kind, whether it casts or not).
 */
function castersOnce(root: THREE.Object3D): THREE.Object3D[] {
  const seen = new Set<string>();
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    const geometry = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!(o as THREE.Mesh).isMesh || !geometry) return;
    const key = `${o.type}:${(o as THREE.InstancedMesh).instanceColor ? 1 : 0}:${geometry.morphAttributes.position ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(o);
  });
  return out;
}

/** The next animation frame (or 100 ms, in a tab that draws none). */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const id = setTimeout(resolve, 100);
    requestAnimationFrame(() => {
      clearTimeout(id);
      resolve();
    });
  });
}

function shadowSettings(q: GameQuality): ShadowSettings {
  return { mapSize: q.shadowMapSize, nearSize: q.cascadeSize, wide: q.cascadeHalfExtent, taps: q.shadowTaps };
}

/** Fog per metre at the ground: at 1 the far side of a street is a guess. */
function fogDensity(fog: number): number {
  return fog <= 0 ? 0 : 0.0025 * fog + 0.026 * fog * fog * fog;
}

/** 0 below `a`, 1 above `b`, smooth between; either way round. */
function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

let outlineFor: PlanetParams | null = null;
let outline: ReturnType<typeof gameCityOutline> | null = null;
/** The city's outline for a planet, made once (it is asked every frame). */
function gameCityOutlineOf(p: PlanetParams): ReturnType<typeof gameCityOutline> {
  if (outlineFor !== p || !outline) {
    outlineFor = p;
    outline = gameCityOutline(p);
  }
  return outline;
}
