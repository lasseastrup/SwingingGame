/**
 * PlanetWorld: the game's planet, for the app shell (DESIGN §9.1, §9.7, §15.3, §15.7).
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
 *   await world.build(seed);                  // the worker makes terrain, moon and props
 *   world.gameGroup.add(city);
 *   world.invalidateShadows();                // after adding or changing static geometry
 *   world.setTimeOfDay('golden', startLongitude);
 *   // every frame:
 *   world.setShadowFocus(heroPosition);
 *   world.update(dt);
 *   world.placeCamera(camera, pose, 'street');
 *   world.render(renderer, camera, dt);       // shadows, then PostFX to the canvas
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
 * - `placeCamera(camera, pose, mode)` — pose in metres; near/far for 'street' or 'orbit'.
 * - `setTimeOfDay(tod, startLongitudeRad)`, `setSunDirection(dir)`, `sunDirection`,
 *   `daylightAt(p): number` (−1 night … 1 midday).
 * - `setShadowFocus(p | null)` — centre of the near shadow cascade (the hero), every frame.
 * - `invalidateShadows()` — redraw the planet-wide shadow map (drawn once per sun position).
 * - `update(dt)`, `render(renderer, camera, dt)`, `resize(cssW, cssH, pixelRatio)`,
 *   `setQuality(q)`, `onContextRestored()`, `dispose()`; `stats` and `gpuMemory()` for
 *   measurements.
 * - Quality: `gameQuality(tier)` (render/quality.ts). For Auto, feed frame times to a
 *   `DynamicResolution` and apply its pixel ratio with `renderer.setPixelRatio()`; render() follows
 *   the drawing buffer's size, and a 'tierDown' answer means `setQuality(gameQuality(lower))`.
 *
 * Meshes in `gameGroup` cast sun shadows (planet map and near cascade) unless they are transparent
 * or have `userData.castShadow === false` (`'map'` or `'cascade'`: into that one alone); they are
 * picked up when added directly to `gameGroup` and on `invalidateShadows()`. Lit materials
 * (render/litMaterial.ts) take the planet's lighting once `build()` has installed it.
 * `precompile()` compiles shader programs ahead of their first draw.
 */
import * as THREE from 'three';
import type { TimeOfDay } from '../../contracts/game';
import type { AnchorFeature, Vec3 } from '../../contracts/world';
import { GROUND_RADIUS } from '../chart';
import { sphereGround, type GroundFunction } from '../physics/staticWorld';
import { setPlanetLighting } from '../../render/litMaterial';
import { gameQuality, type GameQuality } from '../../render/quality';
import { effectiveHeightScale, type PlanetParams } from '../../vendor/tinyplanet/planet/params';
import { createHeightField, type HeightAt } from '../../vendor/tinyplanet/planet/heightField';
import type { MeshData } from '../../vendor/tinyplanet/planet/generator';
import { adoptLocator } from '../../vendor/tinyplanet/planet/props';
import { PlanetView } from '../../vendor/tinyplanet/render/PlanetView';
import { PostFX } from '../../vendor/tinyplanet/render/PostFX';
import { SpaceBackground } from '../../vendor/tinyplanet/render/SpaceBackground';
import { CASCADE_LAYER, SHADOW_LAYER } from '../../vendor/tinyplanet/render/SunShadow';
import { terrainCollider, treeAnchors } from './colliders';
import { DEFAULT_PLANET_SEED, gameCityOutline, gamePlanetParams, gameShapeParams, planetScale, type PlanetScale } from './config';
import { beyondOutlineAt } from '../site';
import { generatePlanet, planetRequest, type PlanetResponse } from './generate';
import { PatchedMesh } from './patchedMesh';
import { PropLod } from './propLod';
import { PlanetSurface } from './surface';

export { SHADOW_LAYER, CASCADE_LAYER };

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

/** Local solar time and the sun's declination for each time-of-day setting (DESIGN §9.7). */
const TIMES: Record<TimeOfDay, { hour: number; declination: number }> = {
  morning: { hour: 8.25, declination: 16 },
  day: { hour: 13.5, declination: 16 },
  golden: { hour: 17.35, declination: 16 },
  night: { hour: 23.5, declination: 16 },
  // Where the moving day starts; the clock then carries it on.
  cycle: { hour: 15.5, declination: 16 },
};

const DEG = Math.PI / 180;
/**
 * Where the moon sits relative to the point opposite the sun: this far north and west of it. Its
 * orbit is only about 2.2 planet radii out, where the planet's shadow is some 27° across, so a
 * moon straight overhead at midnight would be eclipsed; this one is clear of the shadow, mostly
 * lit, and high in the north-western sky over the night side.
 */
const MOON_NORTH = 36 * DEG;
const MOON_WEST = 10 * DEG;

/**
 * How the planet looks from the street (the parts Tiny Planet tunes for views from space).
 * The defaults are the game's; the sandbox can override them to tune.
 */
export interface PlanetLook {
  /** Rayleigh and Mie scale heights as fractions of the atmosphere's height (Tiny Planet: 0.26, 0.11). */
  rayleighScale: number;
  mieScale: number;
  /** Multiplier on the sky light (shade, and surfaces facing away from the sun). */
  skyLight: number;
  /** How far the sky light leans from white towards the sky's colour (Tiny Planet: 0.55). */
  skyTint: number;
  /** Atmosphere brightness seen from space (Tiny Planet's 3.4) and from the ground. */
  atmosphereSpace: number;
  atmosphereGround: number;
  /** The haze's glow round the sun from the ground, relative to its brightness from space. */
  mieGround: number;
  /** Light bounced off sunlit ground and walls into the city's shade (fraction of the sun). */
  bounce: number;
  /** The night side's cool fill (linear RGB), and the exposure boost at night on the ground. */
  nightLight: [number, number, number];
  nightExposure: number;
  /** Sunlight's colour filter with the sun on the horizon (fading out by 24° up): the golden hour. */
  sunsetTint: [number, number, number];
}

export const DEFAULT_LOOK: PlanetLook = {
  rayleighScale: 0.42,
  mieScale: 0.11,
  skyLight: 1.7,
  skyTint: 0.35,
  atmosphereSpace: 3.4,
  atmosphereGround: 14,
  mieGround: 0.5,
  bounce: 0.1,
  nightLight: [0.025, 0.04, 0.075],
  nightExposure: 2.2,
  sunsetTint: [1, 0.72, 0.42],
};

export interface PlanetStats {
  /** Worker: terrain generation (ms), prop placement (ms), the whole request round trip (ms). */
  terrainMs: number;
  propsMs: number;
  workerMs: number;
  /** Main thread after the worker: ground lookup, collider, anchors, view setup (ms). */
  setupMs: number;
  vertices: number;
  props: number;
  colliderTriangles: number;
  anchors: number;
  /** Main thread time of the last shadow pass (ms): planet map and/or cascade. */
  shadowMs: number;
  /** Planet-wide shadow map draws so far. */
  shadowMapDraws: number;
  /** Draw calls and triangles of the last main pass (the scene into PostFX's target: what is on screen). */
  mainCalls: number;
  mainTriangles: number;
  /** Worker time spent cutting the terrain and the sea into render patches (ms). */
  patchMs: number;
}

export class PlanetWorld {
  readonly scene = new THREE.Scene();
  readonly gameGroup = new THREE.Group();
  readonly view: PlanetView;
  readonly space: SpaceBackground;

  params: PlanetParams;
  scale: PlanetScale;
  metresPerUnit: number;
  ground: GroundFunction = sphereGround(GROUND_RADIUS);
  surface: PlanetSurface | null = null;
  colliders: THREE.BufferGeometry[] = [];
  anchors: AnchorFeature[] = [];
  readonly stats: PlanetStats = {
    terrainMs: 0,
    propsMs: 0,
    workerMs: 0,
    setupMs: 0,
    vertices: 0,
    props: 0,
    colliderTriangles: 0,
    anchors: 0,
    shadowMs: 0,
    shadowMapDraws: 0,
    mainCalls: 0,
    mainTriangles: 0,
    patchMs: 0,
  };
  /** The terrain and the sea drawn patch by patch (null until built, or without patches). */
  terrainPatches: PatchedMesh | null = null;
  oceanPatches: PatchedMesh | null = null;
  /** The countryside's props by distance (null until built). */
  propLod: PropLod | null = null;
  private readonly eye = new THREE.Vector3();

  private quality: GameQuality;
  /** The camera of the frame being rendered, and the renderer's counters when its main pass began. */
  private mainCamera: THREE.Camera | null = null;
  private mainStart = { calls: 0, triangles: 0 };
  private post: PostFX | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private heightField: HeightAt | null = null;
  private mesh: MeshData | null = null;
  private built = false;
  private time = 0;
  private bufferSize = new THREE.Vector2();
  private readonly sun = new THREE.Vector3(1, 0, 0);
  private readonly focus = new THREE.Vector3();
  private readonly drawSize = new THREE.Vector2();
  private propsInCascade = false;
  private terrainInCascade = true;
  private castersDirty = true;
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private exposure = 1;
  readonly look: PlanetLook;
  private readonly bounce = { value: 0 };
  /** The uniforms lit materials take (one object for the planet's life: their programs are cached by it). */
  private readonly lightingUniforms: Record<string, THREE.IUniform>;

  constructor(quality: GameQuality = gameQuality('medium'), look: Partial<PlanetLook> = {}) {
    this.quality = quality;
    this.look = { ...DEFAULT_LOOK, ...look };
    this.params = gamePlanetParams(DEFAULT_PLANET_SEED);
    this.scale = planetScale(this.params);
    this.metresPerUnit = this.scale.metresPerUnit;
    this.view = new PlanetView(quality.planet.defines);
    this.view.moonSpeed = 0;
    this.view.atmoScaleRayleigh = this.look.rayleighScale;
    this.view.atmoScaleMie = this.look.mieScale;
    this.view.skyLightScale = this.look.skyLight;
    this.view.skyLightTint = this.look.skyTint;
    this.view.uniforms.uNightLight.value.setRGB(...this.look.nightLight);
    this.view.uniforms.uSunsetTint.value.setRGB(...this.look.sunsetTint);
    this.bounce.value = this.look.bounce;
    this.lightingUniforms = { ...this.view.uniforms, uBounce: this.bounce };
    this.applyCounts();
    this.scene.add(this.view.root);
    this.space = new SpaceBackground(this.view.uniforms.uTime);
    this.scene.add(this.space.group);
    this.gameGroup.name = 'game';
    this.view.spin.add(this.gameGroup);
    this.gameGroup.addEventListener('childadded', () => void (this.castersDirty = true));
    this.applyShadowOptions();
    // The main pass's own draws and triangles (the shadow passes render this scene too, with their
    // own cameras): two counter reads a frame, for the harness and the ?stats=1 overlay.
    this.scene.onBeforeRender = (renderer, _scene, camera) => {
      if (camera !== this.mainCamera) {
        // A shadow pass: the near cascade draws the terrain patches in its own box, the
        // planet-wide map (drawn once per sun position) all of them.
        const cascade = camera.layers.isEnabled(CASCADE_LAYER) && !camera.layers.isEnabled(SHADOW_LAYER);
        if (cascade) this.terrainPatches?.cull(camera, null);
        else this.terrainPatches?.all();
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
    const res = await generatePlanet(planetRequest(p));
    this.stats.workerMs = performance.now() - t0;
    this.install(p, res);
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
    view.applyParams(p);
    view.setTerrain(res.terrain, effectiveHeightScale(gameShapeParams(p)), false);
    if (res.moons) view.setMoons(res.moons, false);
    if (res.props) view.setProps(res.props);
    view.setSunDirection(this.sun);
    // Draw the terrain and the sea patch by patch (the view has just made their geometries; the
    // sea's has its own index once the sea level is applied).
    this.terrainPatches = res.patches ? new PatchedMesh(view.terrain, res.patches.terrain) : null;
    this.oceanPatches = res.patches?.ocean && view.ocean.geometry !== view.terrain.geometry ? new PatchedMesh(view.ocean, res.patches.ocean, 3000, 6) : null;
    this.stats.patchMs = res.patches?.ms ?? 0;
    // Props near the camera in full, the rest as their far models or not at all (behind the
    // horizon); all of them in full for the planet-wide shadow map.
    this.propLod?.dispose();
    this.propLod = res.props ? new PropLod(view, this.quality.propNear / this.metresPerUnit) : null;
    view.beforeShadowMap = () => this.propLod?.showAll();
    this.space.setSun(this.sun, new THREE.Color(1, 0.95, 0.88), p.sunIntensity);

    // The worker built the surface lookup for the props already: adopt it rather than rebuild it.
    if (res.locator) adoptLocator(this.mesh, res.locator);
    this.surface = new PlanetSurface(this.mesh, this.scale, gameCityOutline(p));
    this.ground = this.surface.ground;
    this.heightField = createHeightField(gameShapeParams(p));
    for (const g of this.colliders) g.dispose();
    this.colliders = [terrainCollider(this.mesh, this.scale, gameCityOutline(p))];
    this.anchors = res.props ? treeAnchors(res.props.sets, this.scale) : [];
    this.stats.props = res.props ? res.props.sets.reduce((n, s) => n + s.count, 0) : 0;
    this.stats.colliderTriangles = this.colliders[0].index!.count / 3;
    this.stats.anchors = this.anchors.length;

    // The game group: planet-local metres, scaled into planet radii.
    this.gameGroup.scale.setScalar(1 / this.metresPerUnit);
    // The planet and the city hold still: compute their matrices once rather than every frame.
    for (const o of [view.root, view.tilt, view.spin, view.cloudPivot, this.gameGroup]) {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    }
    view.root.updateMatrixWorld(true);
    this.placeMoon();
    this.installLighting();
    view.casterRadius = (GROUND_RADIUS + 250) / this.metresPerUnit;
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

  /**
   * Place the sun so the city at longitude `startLongitudeRad` (planet-local, chart x / R) has this
   * time of day. The planet does not turn, so every other longitude has its own time: east of the
   * start is later, west is earlier (DESIGN §9.7).
   */
  setTimeOfDay(tod: TimeOfDay, startLongitudeRad: number): void {
    const t = TIMES[tod];
    const hourAngle = (t.hour - 12) * 15 * DEG;
    const lon = startLongitudeRad - hourAngle; // where the sun stands overhead
    const dec = t.declination * DEG;
    this.setSunDirection(this.tmp.set(Math.cos(dec) * Math.cos(lon), Math.sin(dec), -Math.cos(dec) * Math.sin(lon)));
  }

  setSunDirection(dir: THREE.Vector3): void {
    this.sun.copy(dir).normalize();
    this.view.setSunDirection(this.sun);
    this.space.setSun(this.sun, new THREE.Color(1, 0.95, 0.88), this.params.sunIntensity);
    this.placeMoon();
  }

  /** −1 (deep night) … 0 (sunrise, sunset) … 1 (the sun 30° or more up), at a point. */
  daylightAt(p: Vec3): number {
    const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) || 1;
    const s = (p.x * this.sun.x + p.y * this.sun.y + p.z * this.sun.z) / r;
    return Math.max(-1, Math.min(1, 2 * s));
  }

  private placeMoon(): void {
    const s = this.sun;
    const lat = Math.asin(-s.y) + MOON_NORTH;
    const lon = Math.atan2(s.z, -s.x) - MOON_WEST; // the anti-sun longitude, then west
    this.view.pointMoonAt(0, this.tmp2.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)));
  }

  // -------------------------------------------------------------------------------------------
  // Camera

  /** Put a camera (world units) at a pose given in planet-local metres, with near/far for the mode. */
  placeCamera(camera: THREE.PerspectiveCamera, pose: CameraPose, mode: CameraMode = 'street'): void {
    const k = 1 / this.metresPerUnit;
    camera.position.set(pose.position.x * k, pose.position.y * k, pose.position.z * k);
    camera.up.set(pose.up.x, pose.up.y, pose.up.z).normalize();
    camera.lookAt(pose.target.x * k, pose.target.y * k, pose.target.z * k);
    camera.fov = pose.fov;
    const q = pose.position;
    const dist = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z);
    const altitude = Math.max(0, dist - GROUND_RADIUS);
    if (mode === 'street') {
      // 10 cm at the ground (the chase camera can pass close to walls); a little more higher up,
      // where nothing is near and distant ground needs the depth precision.
      camera.near = Math.min(2, Math.max(0.1, altitude * 0.002)) * k;
      // The far side of the clouds and the moon; the sky itself is drawn without depth.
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

  /** Centre the near shadow cascade here (the hero), or switch it off with null. */
  setShadowFocus(p: Vec3 | null): void {
    if (!p) {
      this.view.setShadowFocus(null);
      return;
    }
    const k = 1 / this.metresPerUnit;
    this.focus.set(p.x * k, p.y * k, p.z * k);
    this.view.setShadowFocus(this.focus);
    // The countryside casts into the cascade only when the cascade can reach it: hills from
    // within about 130 m of the city's edge, props (beyond the edge) from within about 75 m.
    const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) || 1;
    const beyond = beyondOutlineAt(gameCityOutline(this.params), p.x / r, p.y / r, p.z / r);
    const props = beyond > -75;
    const terrain = beyond > -130;
    if (props !== this.propsInCascade) {
      this.propsInCascade = props;
      this.view.setPropsInCascade(props);
    }
    if (terrain !== this.terrainInCascade) {
      this.terrainInCascade = terrain;
      this.view.setTerrainInCascade(terrain);
    }
  }

  /** Redraw the planet-wide shadow map (call after adding or changing static geometry). */
  invalidateShadows(): void {
    this.castersDirty = true;
    this.view.invalidateShadows();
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
    this.view.invalidateShadows();
  }

  private applyShadowOptions(): void {
    const q = this.quality;
    this.view.setShadowOptions(
      {
        mapSize: q.shadowMapSize,
        staticMap: true,
        nearSize: q.cascadeSize,
        nearHalfSize: q.cascadeHalfExtent / this.metresPerUnit,
        // Far enough towards the sun to catch the Needle's shadow at sunset (the ground curves away).
        nearReach: 700 / this.metresPerUnit,
        nearBias: 0.04 / this.metresPerUnit,
      },
      q.planet.defines,
    );
  }

  // -------------------------------------------------------------------------------------------
  // Frame

  update(dt: number): void {
    this.time += dt;
    if (this.built) this.view.update(this.time, dt);
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, dt: number): void {
    if (!this.built) {
      renderer.setRenderTarget(null);
      renderer.clear();
      return;
    }
    const post = this.prepare(renderer);
    const cam = camera.position;
    const r = cam.length();
    const u = this.view.uniforms;
    // How much air is above the camera, relative to the ground (1 at the ground, ~0 in space).
    const air = Math.exp(-Math.max(0, r - u.uAtmoInner.value) / u.uScaleR.value);
    const sunAtCamera = r > 0 ? cam.dot(this.sun) / r : 1;
    // Twilight lights the sky well before sunrise: the stars go when the sun is about 15° down.
    const day = THREE.MathUtils.smoothstep(sunAtCamera, -0.3, -0.05);
    // Stars go out under a daylit sky; from space (or high up at night) they shine.
    this.space.follow(camera, 1 - day * Math.min(1, air * 6));
    // Single scattering leaves the sky over a street too dark next to sunlit walls (the light
    // scattered many times is missing): brighten the atmosphere as the camera goes down into it.
    const look = this.look;
    // The boost is for the blue sky: the haze's glow round the sun keeps its brightness from space.
    const intensity = THREE.MathUtils.lerp(look.atmosphereSpace, look.atmosphereGround, Math.min(1, air * 1.5));
    const mie = THREE.MathUtils.lerp(1, look.mieGround, Math.min(1, air * 1.5));
    post.setLook(this.quality.bloom ? this.params.bloom * 0.9 : 0, intensity, (mie * look.atmosphereSpace) / intensity);
    // A little eye adaptation at night, so the moonlit streets stay readable.
    const night = Math.min(1, air * 1.5) * (1 - THREE.MathUtils.smoothstep(sunAtCamera, -0.2, 0.05));
    renderer.toneMappingExposure = this.exposure * (1 + (look.nightExposure - 1) * night);
    u.uDetailBoost.value = this.quality.tier === 'low' ? 0 : THREE.MathUtils.clamp((3.9 - r) / 0.9, 0, 2);
    // Metre-scale ground detail below a few hundred metres (the shader fades it by pixel size too).
    this.view.fineDetail = this.quality.tier === 'low' ? 0 : 1 - THREE.MathUtils.smoothstep(r * this.metresPerUnit - GROUND_RADIUS, 150, 400);

    this.updateCasters();
    const t0 = performance.now();
    const draws = this.view.shadowRenders;
    this.view.renderShadows(renderer, this.scene);
    this.stats.shadowMs = performance.now() - t0;
    if (this.view.shadowRenders !== draws) this.stats.shadowMapDraws = this.view.shadowRenders;
    // The main pass: the scene's onBeforeRender culls the terrain, the sea and the props for it.
    this.mainCamera = camera;
    post.render(this.scene, camera, dt);
    this.mainCamera = null;
  }

  /** Create the GPU-side pieces on first use, and follow the canvas's size. */
  private prepare(renderer: THREE.WebGLRenderer): PostFX {
    if (!this.post || this.renderer !== renderer) {
      this.post?.dispose();
      this.renderer = renderer;
      this.post = new PostFX(renderer, this.view.uniforms, this.quality.planet);
      this.post.setLook(this.quality.bloom ? this.params.bloom * 0.9 : 0, 3.4);
      this.exposure = this.params.exposure;
      this.space.build(renderer, this.scene, this.params.seed, true);
      this.bufferSize.set(0, 0);
    }
    const size = renderer.getDrawingBufferSize(this.drawSize);
    if (size.x !== this.bufferSize.x || size.y !== this.bufferSize.y) {
      this.bufferSize.set(size.x, size.y);
      this.post.setSize(size.x, size.y);
      this.space.setPixelRatio(renderer.getPixelRatio());
    }
    return this.post;
  }

  /**
   * After a lost WebGL context comes back (iOS drops it under memory pressure, DESIGN §15.8):
   * render targets lost their contents, so the nebula is baked again and the static shadow map
   * redrawn on the next frame.
   */
  onContextRestored(): void {
    if (this.renderer) this.space.build(this.renderer, this.scene, this.params.seed, true);
    this.view.invalidateShadows();
  }

  /** The canvas changed size (CSS pixels and pixel ratio); render() also follows it on its own. */
  resize(cssWidth: number, cssHeight: number, pixelRatio: number): void {
    this.post?.setSize(Math.round(cssWidth * pixelRatio), Math.round(cssHeight * pixelRatio));
    this.bufferSize.set(Math.round(cssWidth * pixelRatio), Math.round(cssHeight * pixelRatio));
    this.space.setPixelRatio(pixelRatio);
  }

  setQuality(q: GameQuality): void {
    this.quality = q;
    this.applyCounts();
    if (this.propLod) this.propLod.nearDistance = q.propNear / this.metresPerUnit;
    this.view.setQuality(q.planet.defines);
    this.applyShadowOptions();
    this.post?.setQuality(q.planet);
    this.post?.setLook(q.bloom ? this.params.bloom * 0.9 : 0, 3.4);
    this.bufferSize.set(0, 0);
    if (this.built) this.installLighting();
  }

  private installLighting(): void {
    setPlanetLighting({ uniforms: this.lightingUniforms, defines: { ...this.quality.planet.defines } });
  }

  /** The tier's per-fragment counts, as the shared shaders read them (uniforms: no new programs). */
  private applyCounts(): void {
    this.view.uniforms.uSunSteps.value = this.quality.sunSteps;
    this.view.uniforms.uShadowTaps.value = this.quality.shadowTaps;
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
    const post = this.prepare(renderer);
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
    if (root === this.scene) await step(post.precompile(camera));
    for (const o of drawnOnce(root)) {
      if (!this.built) return;
      await step(this.compile(renderer, camera, o));
    }
    // The shadow maps draw every caster with one depth-only material: a program for each kind of
    // object (plain, instanced, skinned), compiled here too.
    const caster = this.view.shadowCasterMaterial;
    if (!caster) return;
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
      // The scene pass draws into PostFX's target: linear output, no tone mapping (another variant
      // than the canvas's).
      renderer.setRenderTarget(this.post!.sceneTarget);
      const materials = renderer.compile(object, camera, this.scene);
      return [...materials].map((m) => (renderer.properties.get(m) as { currentProgram?: unknown }).currentProgram);
    } finally {
      renderer.setRenderTarget(target);
    }
  }

  /**
   * Approximate GPU memory (bytes): vertex and index buffers in the scene, render targets and
   * shadow maps. Textures from the city are counted as their geometry only.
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
    const w = this.bufferSize.x;
    const h = this.bufferSize.y;
    const q = this.quality;
    const msaa = Math.max(1, q.planet.msaa);
    // Scene target: RGBA16F colour + 32-bit depth, multisampled renderbuffers plus resolved copies.
    let targets = w * h * (8 + 4) * (msaa > 1 ? msaa + 1 : 1);
    targets += w * h * 8; // atmosphere output (RGBA16F)
    if (q.bloom) targets += w * h * 8 * 0.5 * 1.4; // bloom mip chain at half resolution, roughly
    targets += q.shadowMapSize ** 2 * 5 + q.cascadeSize ** 2 * 5; // depth (4) + R8 colour (1)
    targets += 256 * 256 * 6 * 8; // nebula cube map
    return { geometry, targets, total: geometry + targets };
  }

  dispose(): void {
    setPlanetLighting(null);
    this.propLod?.dispose();
    this.view.beforeShadowMap = null;
    this.post?.dispose();
    this.view.dispose();
    this.space.dispose();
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
