import * as THREE from 'three';
import { Rng, mixSeed } from '../core/rng';
import { buildBiomeLut, biomeLutKey, LUT_SIZE } from '../planet/biomes';
import type { MeshData, MoonResult, TerrainResult } from '../planet/generator';
import { buildIcosphere } from '../planet/icosphere';
import { propScale, type PlanetParams } from '../planet/params';
import { placePuffs, PROP_KINDS, PROP_VARIANTS, type PropPlacement, type PropSet } from '../planet/props';
import { buildRingProfile, RING_TEX_SIZE } from '../planet/rings';
import { createAuroraGeometry, createAuroraMaterial } from './materials/aurora';
import { createCloudMaterial } from './materials/clouds';
import { createOceanMaterial } from './materials/ocean';
import { createPropMaterial, createPropShadowMaterial } from './materials/props';
import { createRingGeometry, createRingMaterial } from './materials/rings';
import { createTerrainMaterial } from './materials/terrain';
import { cloudPuffGeometry, propGeometry, propMatrix, shadowGeometry } from './propGeometry';
import type { QualityDefines } from './quality';
import { CASCADE_LAYER, SHADOW_LAYER, SunShadow } from './SunShadow';

const DEG = Math.PI / 180;

export interface SharedUniforms {
  [name: string]: THREE.IUniform;
  uTime: THREE.IUniform<number>;
  uDetailBoost: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uAmbient: THREE.IUniform<THREE.Color>;
  uSkyLight: THREE.IUniform<THREE.Color>;
  uPlanetCenter: THREE.IUniform<THREE.Vector3>;
  uPlanetRadius: THREE.IUniform<number>;
  uAtmoOn: THREE.IUniform<number>;
  uAtmoInner: THREE.IUniform<number>;
  uAtmoOuter: THREE.IUniform<number>;
  uBetaR: THREE.IUniform<THREE.Vector3>;
  uBetaM: THREE.IUniform<THREE.Vector3>;
  uScaleR: THREE.IUniform<number>;
  uScaleM: THREE.IUniform<number>;
  uSeaLevel: THREE.IUniform<number>;
  uHasOcean: THREE.IUniform<number>;
  uTempOffset: THREE.IUniform<number>;
  uHumidOffset: THREE.IUniform<number>;
  uSnowLine: THREE.IUniform<number>;
  uCloudRadius: THREE.IUniform<number>;
  uCloudInvMatrix: THREE.IUniform<THREE.Matrix4>;
  uCloudCoverage: THREE.IUniform<number>;
  uCloudScale: THREE.IUniform<number>;
  uCloudTime: THREE.IUniform<number>;
  uCloudOpacity: THREE.IUniform<number>;
  uCloudShadow: THREE.IUniform<number>;
  uCloudOffset: THREE.IUniform<THREE.Vector3>;
  uStorms: THREE.IUniform<THREE.Vector4[]>;
  uRingOn: THREE.IUniform<number>;
  uRingNormal: THREE.IUniform<THREE.Vector3>;
  uRingInner: THREE.IUniform<number>;
  uRingOuter: THREE.IUniform<number>;
  uRingOpacity: THREE.IUniform<number>;
  uRingTex: THREE.IUniform<THREE.Texture | null>;
  uMoonCount: THREE.IUniform<number>;
  uMoons: THREE.IUniform<THREE.Vector4[]>;
  uShadowMap: THREE.IUniform<THREE.Texture | null>;
  uShadowMatrix: THREE.IUniform<THREE.Matrix4>;
  uShadowTexel: THREE.IUniform<THREE.Vector2>;
  // SWING: near shadow cascade, per-map depth biases and the night fill (see shaders/common.ts).
  uShadowMapNear: THREE.IUniform<THREE.Texture | null>;
  uShadowMatrixNear: THREE.IUniform<THREE.Matrix4>;
  uShadowTexelNear: THREE.IUniform<THREE.Vector2>;
  uShadowNearOn: THREE.IUniform<number>;
  uShadowBias: THREE.IUniform<THREE.Vector2>;
  uNightLight: THREE.IUniform<THREE.Color>;
  uSunsetTint: THREE.IUniform<THREE.Color>;
  // SWING: per-tier counts as uniforms (see shaders/common.ts): 0 means the defines' own.
  uSunSteps: THREE.IUniform<number>;
  uShadowTaps: THREE.IUniform<number>;
}

function createSharedUniforms(): SharedUniforms {
  return {
    uTime: { value: 0 },
    uDetailBoost: { value: 0 },
    uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.02, 0.03, 0.05) },
    uSkyLight: { value: new THREE.Color(0.1, 0.12, 0.16) },
    uPlanetCenter: { value: new THREE.Vector3() },
    uPlanetRadius: { value: 1 },
    uAtmoOn: { value: 1 },
    uAtmoInner: { value: 1 },
    uAtmoOuter: { value: 1.2 },
    uBetaR: { value: new THREE.Vector3() },
    uBetaM: { value: new THREE.Vector3() },
    uScaleR: { value: 0.05 },
    uScaleM: { value: 0.02 },
    uSeaLevel: { value: 0 },
    uHasOcean: { value: 1 },
    uTempOffset: { value: 0 },
    uHumidOffset: { value: 0 },
    uSnowLine: { value: 0.12 },
    uCloudRadius: { value: 1.07 },
    uCloudInvMatrix: { value: new THREE.Matrix4() },
    uCloudCoverage: { value: 0.5 },
    uCloudScale: { value: 1.6 },
    uCloudTime: { value: 0 },
    uCloudOpacity: { value: 1 },
    uCloudShadow: { value: 0.5 },
    uCloudOffset: { value: new THREE.Vector3() },
    uStorms: { value: [new THREE.Vector4(0, 1, 0, 0), new THREE.Vector4(0, 1, 0, 0), new THREE.Vector4(0, 1, 0, 0), new THREE.Vector4(0, 1, 0, 0)] },
    uRingOn: { value: 0 },
    uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
    uRingInner: { value: 1.5 },
    uRingOuter: { value: 2.4 },
    uRingOpacity: { value: 0 },
    uRingTex: { value: null },
    uMoonCount: { value: 0 },
    uMoons: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uShadowMap: { value: null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uShadowTexel: { value: new THREE.Vector2(1 / 1024, 0.002) },
    uShadowMapNear: { value: null },
    uShadowMatrixNear: { value: new THREE.Matrix4() },
    uShadowTexelNear: { value: new THREE.Vector2(1 / 1024, 0.002) },
    uShadowNearOn: { value: 0 },
    uShadowBias: { value: new THREE.Vector2(0.0004, 0.0004) },
    uNightLight: { value: new THREE.Color(0, 0, 0) },
    uSunsetTint: { value: new THREE.Color(1, 1, 1) },
    uSunSteps: { value: 0 },
    uShadowTaps: { value: 0 },
  };
}

/** SWING: how the game draws sun shadows (see PlanetView.setShadowOptions). */
export interface ShadowOptions {
  /** Planet-wide map size in texels (0 = no sun shadows). */
  mapSize: number;
  /** Draw the planet-wide map only when something changed (the sun, terrain, props, invalidateShadows()). */
  staticMap: boolean;
  /** Near cascade size in texels (0 = none). */
  nearSize: number;
  /** Half the cascade's width across the sun, in world units. */
  nearHalfSize: number;
  /** How far towards the sun the cascade reaches for casters, in world units. */
  nearReach: number;
  /** Depth bias of the cascade, in world units. */
  nearBias: number;
}

interface MoonInstance {
  mesh: THREE.Mesh;
  info: MoonResult;
  angle: number;
}

export class PlanetView {
  /** Add this to your scene. */
  readonly root = new THREE.Group();
  /** Holds everything aligned with the planet's spin axis (rings, moons' orbital plane). */
  readonly tilt = new THREE.Group();
  /** Rotates with the planet surface. */
  readonly spin = new THREE.Group();
  readonly cloudPivot = new THREE.Group();

  readonly uniforms: SharedUniforms = createSharedUniforms();

  readonly terrain: THREE.Mesh;
  readonly ocean: THREE.Mesh;
  readonly clouds: THREE.Mesh;
  readonly cirrus: THREE.Mesh;
  readonly ringBack: THREE.Mesh;
  readonly ringFront: THREE.Mesh;
  readonly aurora: THREE.Mesh;

  private readonly terrainMat: THREE.ShaderMaterial;
  private readonly oceanMat: THREE.ShaderMaterial;
  private readonly moonMat: THREE.ShaderMaterial;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly cirrusMat: THREE.ShaderMaterial;
  private readonly ringBackMat: THREE.ShaderMaterial;
  private readonly ringFrontMat: THREE.ShaderMaterial;
  private readonly auroraMat: THREE.ShaderMaterial;
  private readonly propMat: THREE.ShaderMaterial;
  private readonly puffMat: THREE.ShaderMaterial;
  private readonly shadowMat: THREE.ShaderMaterial;
  private sunShadow: SunShadow | null = null;
  // SWING: static planet map, near cascade, sun override and frozen moons.
  private shadowOptions: ShadowOptions | null = null;
  private shadowsDirty = true;
  private nearShadow: SunShadow | null = null;
  private nearFocus: THREE.Vector3 | null = null;
  private sunOverride: THREE.Vector3 | null = null;
  /** Multiplies the moons' orbital speed; 0 holds them still. */
  moonSpeed = 1;
  /** SWING: metre-scale terrain detail for views from the ground (0 = off, as upstream). */
  set fineDetail(k: number) {
    this.terrainMat.uniforms.uFineDetail.value = k;
  }
  /**
   * SWING: atmosphere scale heights as fractions of atmoHeight (upstream 0.26 and 0.11), and a
   * multiplier on the sky light. A city's streets sit at the bottom of the air: the game wants a
   * sky that stays blue over the towers and shade that sky light keeps readable.
   */
  atmoScaleRayleigh = 0.26;
  atmoScaleMie = 0.11;
  skyLightScale = 1;
  /** SWING: how far the sky light leans from white towards the sky colour (upstream 0.55). */
  skyLightTint = 0.55;
  /** Frames since the shadow map was drawn, and the sun direction it was drawn for. */

  /** Prop models, meshes and contact shadows keyed by "kind:variant". */
  private readonly propGeos = new Map<string, THREE.BufferGeometry>();
  private readonly propMeshes = new Map<string, THREE.InstancedMesh>();
  private readonly shadowGeos = new Map<string, THREE.BufferGeometry>();
  private readonly shadowMeshes = new Map<string, THREE.InstancedMesh>();
  private readonly puffGeo: THREE.BufferGeometry;
  private puffs: THREE.InstancedMesh | null = null;
  private puffKey = '';
  /** Latest prop placement (kept for export). */
  propSets: PropSet[] = [];

  private readonly biomeTex: THREE.DataTexture;
  private readonly ringTex: THREE.DataTexture;
  private lutKey = '';
  private ringKey = '';
  private auroraSeed = -1;
  private stormSeed = -1;

  private readonly cloudGeo: THREE.BufferGeometry;
  private readonly cloudGeoLowPoly: THREE.BufferGeometry;
  private moons: MoonInstance[] = [];
  private params: PlanetParams | null = null;
  private meshHeightScale = 0.06;
  private flat = false;

  terrainInfo: TerrainResult | null = null;

  constructor(quality: QualityDefines) {
    this.root.name = 'TinyPlanet';
    this.root.add(this.tilt);
    this.tilt.add(this.spin);
    this.tilt.add(this.cloudPivot);

    this.biomeTex = new THREE.DataTexture(new Uint8Array(LUT_SIZE * LUT_SIZE * 4), LUT_SIZE, LUT_SIZE);
    this.biomeTex.colorSpace = THREE.SRGBColorSpace;
    this.biomeTex.magFilter = THREE.LinearFilter;
    this.biomeTex.minFilter = THREE.LinearFilter;
    this.biomeTex.wrapS = this.biomeTex.wrapT = THREE.ClampToEdgeWrapping;

    this.ringTex = new THREE.DataTexture(new Uint8Array(RING_TEX_SIZE * 4), RING_TEX_SIZE, 1);
    this.ringTex.colorSpace = THREE.SRGBColorSpace;
    this.ringTex.magFilter = THREE.LinearFilter;
    this.ringTex.minFilter = THREE.LinearMipmapLinearFilter;
    this.ringTex.generateMipmaps = true;
    this.ringTex.wrapS = this.ringTex.wrapT = THREE.ClampToEdgeWrapping;
    this.uniforms.uRingTex.value = this.ringTex;

    const u = this.uniforms;
    this.terrainMat = createTerrainMaterial(u, quality, { flat: false, moon: false });
    this.terrainMat.uniforms.uBiomeLUT.value = this.biomeTex;
    this.oceanMat = createOceanMaterial(u, quality, { flat: false });
    this.moonMat = createTerrainMaterial(u, quality, { flat: false, moon: true });
    this.cloudMat = createCloudMaterial(u, quality, { cirrus: false });
    this.cirrusMat = createCloudMaterial(u, quality, { cirrus: true });
    this.ringBackMat = createRingMaterial(u, quality, false);
    this.ringFrontMat = createRingMaterial(u, quality, true);
    this.auroraMat = createAuroraMaterial(u);
    this.propMat = createPropMaterial(u, quality, { puff: false });
    this.puffMat = createPropMaterial(u, quality, { puff: true });
    this.shadowMat = createPropShadowMaterial(u);
    for (const kind of PROP_KINDS) {
      for (let v = 0; v < PROP_VARIANTS[kind]; v++) {
        this.propGeos.set(`${kind}:${v}`, propGeometry(kind, v));
        this.shadowGeos.set(`${kind}:${v}`, shadowGeometry(kind, v));
      }
    }
    this.puffGeo = cloudPuffGeometry();

    const placeholder = new THREE.BufferGeometry();
    this.terrain = new THREE.Mesh(placeholder, this.terrainMat);
    this.terrain.name = 'Terrain';
    this.ocean = new THREE.Mesh(placeholder, this.oceanMat);
    this.ocean.name = 'Ocean';
    this.ocean.renderOrder = 1;
    this.spin.add(this.terrain, this.ocean);
    this.terrain.layers.enable(SHADOW_LAYER);
    this.terrain.layers.enable(CASCADE_LAYER); // SWING: hills shadow the hero too
    // SWING: the game's city ground sits 5 cm above the flattened terrain; push the terrain back in
    // depth so ground-level geometry never z-fights with it, even far away.
    this.terrainMat.polygonOffset = true;
    this.terrainMat.polygonOffsetFactor = 1;
    this.terrainMat.polygonOffsetUnits = 2;
    this.configureShadows(quality);

    const sphere = sphereGeometry(40);
    this.cloudGeo = sphere;
    this.cloudGeoLowPoly = sphereGeometry(18);
    this.clouds = new THREE.Mesh(sphere, this.cloudMat);
    this.clouds.name = 'Clouds';
    this.clouds.renderOrder = 3;
    this.cirrus = new THREE.Mesh(sphere, this.cirrusMat);
    this.cirrus.name = 'Cirrus';
    this.cirrus.renderOrder = 4;
    this.cloudPivot.add(this.clouds, this.cirrus);

    const ringGeo = createRingGeometry(256);
    this.ringBack = new THREE.Mesh(ringGeo, this.ringBackMat);
    this.ringBack.renderOrder = 2;
    this.ringFront = new THREE.Mesh(ringGeo, this.ringFrontMat);
    this.ringFront.renderOrder = 5;
    this.ringBack.name = 'RingsBack';
    this.ringFront.name = 'Rings';
    this.tilt.add(this.ringBack, this.ringFront);

    this.aurora = new THREE.Mesh(new THREE.BufferGeometry(), this.auroraMat);
    this.aurora.name = 'Aurora';
    this.aurora.renderOrder = 6;
    this.spin.add(this.aurora);
  }

  get currentParams(): PlanetParams | null {
    return this.params;
  }

  /** Swap in a freshly generated terrain mesh. */
  setTerrain(result: TerrainResult, heightScale: number, lowPoly: boolean): void {
    const old = this.terrain.geometry;
    const oldOcean = this.ocean.geometry;
    const g = meshToGeometry(result.mesh);
    this.terrain.geometry = g;
    this.ocean.geometry = g;
    old.dispose();
    if (oldOcean !== old) oldOcean.dispose(); // SWING: the ocean may have had its own index
    this.oceanSeaLevel = NaN; // SWING: applyParams() rebuilds the ocean's index
    this.terrainInfo = result;
    this.meshHeightScale = heightScale;
    this.shadowsDirty = true; // SWING
    this.setFlat(lowPoly);
    if (this.params) this.applyParams(this.params);
  }

  setMoons(results: MoonResult[], lowPoly: boolean): void {
    for (const m of this.moons) {
      this.tilt.remove(m.mesh);
      m.mesh.geometry.dispose();
    }
    this.moons = results.map((info, i) => {
      const mesh = new THREE.Mesh(meshToGeometry(info.mesh), this.moonMat);
      mesh.name = `Moon${i + 1}`;
      this.tilt.add(mesh);
      // The first moon starts front-right of the planet (sunlit and in view); others are random.
      return { mesh, info, angle: i === 0 ? 1.25 : info.phase };
    });
    setDefine(this.moonMat, 'FLAT_SHADED', lowPoly);
    if (this.params) this.applyParams(this.params);
  }

  get moonMeshes(): THREE.Mesh[] {
    return this.moons.map((m) => m.mesh);
  }

  private setFlat(flat: boolean): void {
    if (flat === this.flat) return;
    this.flat = flat;
    setDefine(this.terrainMat, 'FLAT_SHADED', flat);
    setDefine(this.oceanMat, 'FLAT_SHADED', flat);
    setDefine(this.cloudMat, 'FLAT_SHADED', flat);
    this.clouds.geometry = flat ? this.cloudGeoLowPoly : this.cloudGeo;
  }

  /** Show trees, rocks and villages (positions in planet-local space). */
  setProps(placement: PropPlacement): void {
    const sets = placement.sets;
    this.propSets = sets;
    this.shadowsDirty = true; // SWING
    // Village squares and fields are painted by the terrain shader.
    const tu = this.terrainMat.uniforms;
    const sites = placement.villages.slice(0, MAX_VILLAGES);
    sites.forEach((v, i) => (tu.uVillages.value as THREE.Vector4[])[i].set(v.dir[0], v.dir[1], v.dir[2], v.radius));
    tu.uVillageCount.value = sites.length;
    for (const set of sets) {
      const byVariant: number[][] = Array.from({ length: PROP_VARIANTS[set.kind] }, () => []);
      for (let i = 0; i < set.count; i++) byVariant[Math.min(byVariant.length - 1, set.variants[i])].push(i);
      byVariant.forEach((indices, v) => this.updatePropMesh(set, v, indices));
    }
  }

  private updatePropMesh(set: PropSet, variant: number, indices: number[]): void {
    const key = `${set.kind}:${variant}`;
    const geo = this.propGeos.get(key)!;
    let mesh = this.propMeshes.get(key);
    if (!mesh || mesh.instanceMatrix.count < indices.length) {
      if (mesh) {
        this.spin.remove(mesh);
        mesh.dispose();
      }
      const capacity = Math.max(32, Math.ceil(indices.length * 1.25));
      // The per-instance secondary colour (trunks, walls) lives on the geometry; free the old
      // buffers before swapping in a bigger one (they are re-uploaded on the next draw).
      geo.dispose();
      geo.setAttribute('aTint2', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
      mesh = new THREE.InstancedMesh(geo, this.propMat, capacity);
      mesh.name = `Props_${set.kind}${variant}`;
      mesh.layers.enable(SHADOW_LAYER);
      this.propMeshes.set(key, mesh);
      this.spin.add(mesh);
    }
    const tint2 = geo.getAttribute('aTint2') as THREE.InstancedBufferAttribute;
    indices.forEach((i, k) => {
      mesh.setMatrixAt(k, propMatrix(set, i, tmpM));
      mesh.setColorAt(k, tmpC.setRGB(set.colors[i * 3], set.colors[i * 3 + 1], set.colors[i * 3 + 2]));
      tint2.setXYZ(k, set.colors2[i * 3], set.colors2[i * 3 + 1], set.colors2[i * 3 + 2]);
    });
    mesh.count = indices.length;
    mesh.visible = indices.length > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    tint2.needsUpdate = true;
    mesh.computeBoundingSphere();

    // Contact shadows share the props' instance matrices.
    let shadow = this.shadowMeshes.get(key);
    if (!shadow || shadow.instanceMatrix !== mesh.instanceMatrix) {
      if (shadow) {
        this.spin.remove(shadow);
        shadow.dispose();
      }
      shadow = new THREE.InstancedMesh(this.shadowGeos.get(key)!, this.shadowMat, 1);
      shadow.instanceMatrix = mesh.instanceMatrix;
      shadow.name = `PropShadows_${set.kind}${variant}`;
      shadow.frustumCulled = false;
      this.shadowMeshes.set(key, shadow);
      this.spin.add(shadow);
    }
    shadow.count = mesh.count;
    shadow.visible = mesh.visible;
  }

  get propMeshList(): THREE.InstancedMesh[] {
    return [...this.propMeshes.values()].filter((m) => m.count > 0 && m.visible);
  }

  get puffMesh(): THREE.InstancedMesh | null {
    return this.puffs && this.puffs.visible && this.puffs.count > 0 ? this.puffs : null;
  }

  private updatePuffs(p: PlanetParams, cloudRadius: number): void {
    const show = p.cloudStyle === 'puffs' && p.cloudCoverage > 0.001 && p.cloudOpacity > 0.001;
    if (!show) {
      if (this.puffs) this.puffs.visible = false;
      return;
    }
    const key = `${p.seed}|${p.size}|${p.cloudCoverage}|${p.cloudScale}|${cloudRadius.toFixed(4)}`;
    if (key !== this.puffKey || !this.puffs) {
      this.puffKey = key;
      const set = placePuffs(p, cloudRadius);
      if (!this.puffs || this.puffs.instanceMatrix.count < set.count) {
        if (this.puffs) {
          this.cloudPivot.remove(this.puffs);
          this.puffs.dispose();
        }
        this.puffs = new THREE.InstancedMesh(this.puffGeo, this.puffMat, Math.max(64, set.count));
        this.puffs.name = 'CloudPuffs';
        this.puffs.layers.enable(SHADOW_LAYER);
        this.puffs.layers.enable(CASCADE_LAYER); // SWING: cloud shadows don't stop at the cascade
        this.cloudPivot.add(this.puffs);
      }
      writeInstances(this.puffs, set);
      this.shadowsDirty = true; // SWING
    }
    this.puffs.visible = true;
    (this.puffMat.uniforms.uPuffColor.value as THREE.Color).set(p.cCloud);
  }

  setQuality(quality: QualityDefines): void {
    for (const m of [this.terrainMat, this.oceanMat, this.moonMat, this.cloudMat, this.cirrusMat, this.ringBackMat, this.ringFrontMat, this.propMat, this.puffMat]) {
      // SWING: defines that do not change keep the material's program as it is (no re-evaluation).
      if (Object.entries(quality).every(([k, v]) => m.defines[k] === v)) continue;
      Object.assign(m.defines, quality);
      m.needsUpdate = true;
    }
    this.configureShadows(quality);
  }

  private configureShadows(quality: QualityDefines): void {
    // A 1024 map is too coarse for tiny trees: their shadows crawl in texel steps as the planet turns.
    // SWING: the game picks the map size (and a near cascade) with setShadowOptions().
    const opts = this.shadowOptions;
    const size = quality.SUN_SHADOWS > 0 ? (opts ? opts.mapSize : 2048) : 0;
    const map = this.sunShadow?.texture; // SWING
    if (size === 0) {
      this.sunShadow?.dispose();
      this.sunShadow = null;
    } else if (this.sunShadow) {
      this.sunShadow.setSize(size);
    } else {
      this.sunShadow = new SunShadow(size);
    }
    this.uniforms.uShadowMap.value = this.sunShadow ? this.sunShadow.texture : null;
    const nearSize = size > 0 && opts ? opts.nearSize : 0;
    if (nearSize === 0) {
      this.nearShadow?.dispose();
      this.nearShadow = null;
    } else if (this.nearShadow) {
      this.nearShadow.setSize(nearSize);
    } else {
      this.nearShadow = new SunShadow(nearSize, CASCADE_LAYER);
    }
    // A shadow sampler must always see a depth texture (three's empty one is never uploaded, and
    // the draw fails); without a cascade, bind the planet map, which is then never sampled.
    this.uniforms.uShadowMapNear.value = this.nearShadow ? this.nearShadow.texture : this.uniforms.uShadowMap.value;
    this.uniforms.uShadowNearOn.value = 0;
    // SWING: a static map is redrawn only when it is new or a new size (a quality change keeps it).
    if (!this.shadowOptions?.staticMap || this.sunShadow?.texture !== map) this.shadowsDirty = true;
    // With real shadows the contact discs only darken where props meet the ground.
    this.shadowMat.uniforms.uOffset.value = size ? 0 : 0.35;
    this.shadowMat.uniforms.uStrength.value = size ? 0.4 : 0.75;
  }

  /**
   * Render the sun's shadow map; call once per frame after update() and before the main render.
   * It must be redrawn every frame: the planet turns under a fixed sun, so a stale map shows
   * shadows that lag behind their casters.
   * SWING: with a static map (setShadowOptions) it is drawn only when something changed, and the
   * near cascade, if any, is drawn every frame round the shadow focus.
   */
  renderShadows(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const sh = this.sunShadow;
    const p = this.params;
    if (!sh || !p) return;
    const u = this.uniforms;
    if (!this.shadowOptions?.staticMap || this.shadowsDirty) {
      // Tightest sphere around every caster: terrain peaks, the tallest props and the puffy clouds.
      const peak = 1 + Math.max(this.terrainInfo?.maxHeight ?? 1, p.seaLevel) * this.meshHeightScale;
      let radius = peak + (p.trees + p.rocks + p.houses > 0.001 ? propScale(p.size) * 1.9 : 0);
      if (this.puffs?.visible) radius = Math.max(radius, u.uCloudRadius.value + 0.05);
      radius = Math.max(radius, this.casterRadius); // SWING: the game's tallest buildings
      this.beforeShadowMap?.(); // SWING
      sh.render(renderer, scene, u.uPlanetCenter.value, u.uSunDir.value, radius + 0.02);
      u.uShadowMatrix.value.copy(sh.matrix);
      u.uShadowTexel.value.set(1 / sh.mapSize, sh.texelWorld);
      this.shadowsDirty = false;
      this.shadowRenders++;
    }
    const near = this.nearShadow;
    const o = this.shadowOptions;
    if (near && o && this.nearFocus) {
      near.renderFocused(renderer, scene, this.nearFocus, u.uSunDir.value, o.nearHalfSize, o.nearReach);
      u.uShadowMapNear.value = near.texture; // SWING
      u.uShadowMatrixNear.value.copy(near.matrix);
      u.uShadowTexelNear.value.set(1 / near.mapSize, near.texelWorld);
      u.uShadowBias.value.y = o.nearBias / near.depthRange;
      u.uShadowNearOn.value = 1;
    } else {
      // SWING: a cascade not drawn since it was made (a new size, from the menu) has no texture on
      // the GPU, and a shadow sampler bound to none fails every draw that declares it: bind the
      // planet map, drawn above, which is never sampled while the cascade is off.
      u.uShadowMapNear.value = u.uShadowMap.value;
      u.uShadowNearOn.value = 0;
    }
  }

  private oceanSeaLevel = NaN;

  /**
   * SWING: draw the ocean only over triangles that reach down to the sea (its shader discards
   * water more than 0.004 above sea level). It used to draw the whole terrain mesh again, which
   * on the game's planet is mostly land and city.
   */
  private updateOceanGeometry(seaLevel: number): void {
    const g = this.terrain.geometry;
    const index = g.getIndex();
    const data = g.getAttribute('aData') as THREE.BufferAttribute | undefined;
    this.oceanSeaLevel = seaLevel;
    if (this.ocean.geometry !== g) this.ocean.geometry.dispose();
    if (!index || !data) {
      this.ocean.geometry = g; // flat-shaded meshes are not indexed: keep the upstream way
      return;
    }
    const I = index.array;
    const D = data.array;
    const limit = seaLevel + 0.01;
    const keep = new Uint32Array(I.length);
    let n = 0;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      if (D[a * 4] < limit || D[b * 4] < limit || D[c * 4] < limit) {
        keep[n++] = a;
        keep[n++] = b;
        keep[n++] = c;
      }
    }
    const og = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) og.setAttribute(name, attr);
    og.setIndex(new THREE.BufferAttribute(keep.slice(0, n), 1));
    og.boundingSphere = g.boundingSphere ? g.boundingSphere.clone() : null;
    this.ocean.geometry = og;
  }

  /** SWING: show or hide every prop (and its contact shadow) for the next draws. */
  setPropsVisible(on: boolean): void {
    for (const [key, m] of this.propMeshes) {
      m.visible = on && m.count > 0;
      const disc = this.shadowMeshes.get(key);
      if (disc) disc.visible = m.visible;
    }
  }

  /** SWING: draw the terrain into the near cascade (its hills can only shadow the belt's edges). */
  setTerrainInCascade(on: boolean): void {
    if (on) this.terrain.layers.enable(CASCADE_LAYER);
    else this.terrain.layers.disable(CASCADE_LAYER);
  }

  /** SWING: planet-wide map draws so far (to check it is static). */
  shadowRenders = 0;
  /** SWING: runs right before the planet-wide shadow map is drawn (every prop must be in it). */
  beforeShadowMap: (() => void) | null = null;

  /** SWING: the prop meshes and their contact discs by "kind:variant", and the props' material, for the game's culling. */
  get propMeshByKey(): ReadonlyMap<string, THREE.InstancedMesh> {
    return this.propMeshes;
  }
  get propDiscByKey(): ReadonlyMap<string, THREE.InstancedMesh> {
    return this.shadowMeshes;
  }
  get propMaterial(): THREE.ShaderMaterial {
    return this.propMat;
  }
  /** SWING: the shadow maps' caster material (the same for both maps), or null without sun shadows. */
  get shadowCasterMaterial(): THREE.Material | null {
    return this.sunShadow?.casterMaterial ?? null;
  }

  /** SWING: radius (world units) that holds every caster besides the planet's own (the city). */
  casterRadius = 0;

  /** SWING: shadow settings for the game: a static planet map plus a near cascade. */
  setShadowOptions(o: ShadowOptions, quality: QualityDefines): void {
    this.shadowOptions = { ...o };
    this.configureShadows(quality);
  }

  /** SWING: centre the near cascade here (world units), or turn it off with null. */
  setShadowFocus(focus: THREE.Vector3 | null): void {
    if (!focus) this.nearFocus = null;
    else (this.nearFocus ??= new THREE.Vector3()).copy(focus);
  }

  /** SWING: redraw the planet-wide shadow map before the next frame (e.g. the city changed). */
  invalidateShadows(): void {
    this.shadowsDirty = true;
  }

  /** SWING: draw props into the near cascade too (only worth it near the countryside). */
  setPropsInCascade(on: boolean): void {
    for (const m of this.propMeshes.values()) {
      if (on) m.layers.enable(CASCADE_LAYER);
      else m.layers.disable(CASCADE_LAYER);
    }
  }

  /** SWING: hold the sun in this direction (world space) instead of sunAzimuth/sunElevation. */
  setSunDirection(dir: THREE.Vector3 | null): void {
    this.sunOverride = dir ? (this.sunOverride ?? new THREE.Vector3()).copy(dir).normalize() : null;
    if (this.params) this.applyParams(this.params);
  }

  /**
   * SWING: put moon `index` in direction `dir` (the tilt group's frame: world space without axial
   * tilt), tilting its orbit to pass through it. Orbit point = Q · (cos a, 0, sin a) · r, with Q the
   * inclination about the node axis: a node at right angles to dir's longitude and an inclination
   * equal to its latitude carry the point at a = that longitude onto dir.
   */
  pointMoonAt(index: number, dir: THREE.Vector3): void {
    const m = this.moons[index];
    if (!m) return;
    const len = dir.length() || 1;
    m.angle = Math.atan2(dir.z, dir.x);
    m.info.node = m.angle + Math.PI / 2;
    m.info.inclination = Math.asin(Math.max(-1, Math.min(1, dir.y / len)));
  }

  /** Oceans sit at this radius (also the reference "ground" for the atmosphere). */
  get oceanRadius(): number {
    const p = this.params;
    return 1 + (p ? p.seaLevel : 0) * this.meshHeightScale;
  }

  get atmosphereRadius(): number {
    return this.uniforms.uAtmoOuter.value;
  }

  applyParams(p: PlanetParams): void {
    this.params = p;
    const u = this.uniforms;
    const oceanR = 1 + p.seaLevel * this.meshHeightScale;
    const hasOcean = p.liquid !== 'none';
    const lava = p.liquid === 'lava';

    // Sun
    const az = p.sunAzimuth * DEG;
    const el = p.sunElevation * DEG;
    const prevSun = this.tmpSun.copy(u.uSunDir.value);
    u.uSunDir.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    if (this.sunOverride) u.uSunDir.value.copy(this.sunOverride); // SWING: the game places the sun
    if (!prevSun.equals(u.uSunDir.value)) this.shadowsDirty = true;
    u.uSunColor.value.setRGB(1.0, 0.96, 0.9).multiplyScalar(2.0 * p.sunIntensity);

    // Atmosphere: scattering coefficients derived from the chosen sky colour.
    const sky = new THREE.Color(p.cSky);
    const mx = Math.max(sky.r, sky.g, sky.b, 1e-4);
    const scaleR = p.atmoHeight * this.atmoScaleRayleigh; // SWING: was 0.26
    const scaleM = p.atmoHeight * this.atmoScaleMie; // SWING: was 0.11
    const kR = (0.2 * p.atmoDensity) / scaleR;
    u.uBetaR.value.set(Math.pow(sky.r / mx, 0.6) * kR, Math.pow(sky.g / mx, 0.6) * kR, Math.pow(sky.b / mx, 0.6) * kR);
    const haze = new THREE.Color(p.cHaze);
    const kM = (0.1 * p.haze * p.atmoDensity) / scaleM;
    u.uBetaM.value.set(haze.r * kM, haze.g * kM, haze.b * kM);
    u.uScaleR.value = scaleR;
    u.uScaleM.value = scaleM;
    u.uAtmoInner.value = oceanR;
    u.uAtmoOuter.value = oceanR + p.atmoHeight;
    u.uAtmoOn.value = p.atmoDensity > 0.001 ? 1 : 0;
    u.uPlanetRadius.value = oceanR;

    const atmoAmbient = Math.min(1, p.atmoDensity);
    u.uAmbient.value
      .setRGB(0.012, 0.014, 0.02)
      .add(new THREE.Color(p.cSky).multiplyScalar(0.05 * atmoAmbient));
    // Daylight from the sky dome (tinted by the scattering colour); airless worlds keep a little fill.
    u.uSkyLight.value
      .setRGB(1, 1, 1)
      .lerp(new THREE.Color(p.cSky), this.skyLightTint) // SWING: was 0.55
      .multiplyScalar((0.05 + 0.24 * atmoAmbient) * p.sunIntensity * this.skyLightScale); // SWING: skyLightScale
    this.propMat.uniforms.uWind.value = 0.008 + 0.022 * p.cloudSpeed;

    // Climate
    u.uSeaLevel.value = p.seaLevel;
    u.uHasOcean.value = hasOcean ? 1 : 0;
    u.uTempOffset.value = p.temperature;
    u.uHumidOffset.value = p.humidity;
    u.uSnowLine.value = p.snowLine;

    // Surface
    const lutKey = biomeLutKey(p);
    if (lutKey !== this.lutKey) {
      this.lutKey = lutKey;
      (this.biomeTex.image.data as Uint8Array).set(buildBiomeLut(p));
      this.biomeTex.needsUpdate = true;
    }
    const tu = this.terrainMat.uniforms;
    tu.uSnowColor.value.set(p.cSnow);
    tu.uRockColor.value.set(p.cRock);
    tu.uSandColor.value.set(p.cSand);
    (tu.uSeabedColor.value as THREE.Color).set(p.cSand).multiplyScalar(0.35).lerp(new THREE.Color(p.cDeep), 0.45);
    tu.uDetailBump.value = 0.0028 * Math.max(0.3, this.meshHeightScale / 0.06) * (0.3 + 0.7 * p.size);
    tu.uDetailFreq.value = 12 + 9 * p.size;
    tu.uCityLights.value = p.cityLights;
    tu.uCityColor.value.set(p.cCity);
    tu.uLava.value = lava ? 1 : 0;
    tu.uLavaColor.value.set(p.cShallow);

    this.moonMat.uniforms.uMoonColor.value.set(p.cMoon);
    // Moons are small on screen; derivative-based bump mapping only adds aliasing there.
    this.moonMat.uniforms.uDetailBump.value = 0;

    // Ocean
    this.ocean.visible = hasOcean;
    if (hasOcean && p.seaLevel !== this.oceanSeaLevel) this.updateOceanGeometry(p.seaLevel); // SWING
    const ou = this.oceanMat.uniforms;
    ou.uOceanRadius.value = oceanR;
    ou.uShallow.value.set(p.cShallow);
    ou.uDeep.value.set(p.cDeep);
    ou.uClarity.value = p.oceanClarity;
    ou.uFoam.value = lava ? 0 : p.foam;
    ou.uWaves.value = p.waves;
    ou.uGlow.value = p.oceanGlow;
    ou.uLava.value = lava ? 1 : 0;
    (ou.uIceColor.value as THREE.Color).set(p.cSnow).lerp(new THREE.Color('#bfe3ff'), 0.25);
    ou.uSkyTint.value.set(p.cSky).multiplyScalar(0.5 * atmoAmbient).add(new THREE.Color(0.01, 0.012, 0.02));

    // Clouds
    const cloudR = oceanR + p.cloudAltitude;
    u.uCloudRadius.value = cloudR;
    u.uCloudCoverage.value = p.cloudCoverage;
    u.uCloudScale.value = p.cloudScale;
    u.uCloudOpacity.value = p.cloudOpacity;
    u.uCloudShadow.value = p.cloudShadows;
    this.cloudMat.uniforms.uRadius.value = cloudR;
    this.cirrusMat.uniforms.uRadius.value = cloudR + 0.022;
    this.cloudMat.uniforms.uCloudColor.value.set(p.cCloud);
    this.cirrusMat.uniforms.uCloudColor.value.set(p.cCloud);
    this.cirrusMat.uniforms.uCirrus.value = p.cirrus;
    this.cirrusMat.uniforms.uLayerOpacity.value = 0.5;
    const layer = p.cloudStyle === 'layer';
    this.clouds.visible = layer && p.cloudCoverage > 0.001 && p.cloudOpacity > 0.001;
    this.cirrus.visible = layer && p.cirrus > 0.001 && p.cloudOpacity > 0.001 && !this.flat;
    if (!layer) u.uCloudShadow.value = 0;
    this.updatePuffs(p, cloudR);
    if (this.stormSeed !== p.seed) {
      this.stormSeed = p.seed;
      const rng = new Rng(mixSeed(p.seed, 0x5707));
      u.uCloudOffset.value.set(rng.range(-40, 40), rng.range(-40, 40), rng.range(-40, 40));
    }
    this.updateStorms(p);

    // Rings
    const ringsOn = p.rings > 0.001;
    u.uRingOn.value = ringsOn ? 1 : 0;
    u.uRingInner.value = p.ringInner;
    u.uRingOuter.value = Math.max(p.ringOuter, p.ringInner + 0.05);
    u.uRingOpacity.value = p.rings;
    this.ringBack.visible = this.ringFront.visible = ringsOn;
    const ringKey = `${p.seed}|${p.cRing1}|${p.cRing2}`;
    if (ringsOn && ringKey !== this.ringKey) {
      this.ringKey = ringKey;
      (this.ringTex.image.data as Uint8Array).set(buildRingProfile(p.seed, p.cRing1, p.cRing2));
      this.ringTex.needsUpdate = true;
    }

    // Aurora
    if (this.auroraSeed !== p.seed) {
      this.auroraSeed = p.seed;
      this.aurora.geometry.dispose();
      this.aurora.geometry = createAuroraGeometry(p.seed);
    }
    const au = this.auroraMat.uniforms;
    au.uAurora.value = p.aurora * (p.atmoDensity > 0.001 ? 1 : 0.35);
    au.uColorA.value.set(p.cAurora);
    const hsl = { h: 0, s: 0, l: 0 };
    new THREE.Color(p.cAurora).getHSL(hsl);
    au.uColorB.value.setHSL((hsl.h + 0.42) % 1, Math.min(1, hsl.s * 1.1), hsl.l * 0.8);
    this.aurora.visible = p.aurora > 0.001;
    this.aurora.scale.setScalar(oceanR);

    // Orientation
    this.tilt.rotation.set(0, 0, -p.axialTilt * DEG);
  }

  private updateStorms(p: PlanetParams): void {
    const rng = new Rng(mixSeed(p.seed, 0x5708));
    const storms = this.uniforms.uStorms.value;
    for (let i = 0; i < 4; i++) {
      const hemi = rng.chance(0.5) ? 1 : -1;
      const lat = rng.range(8, 42) * DEG * hemi;
      const lon = rng.range(0, Math.PI * 2);
      const strength = rng.range(0.55, 1.0) * p.cloudStorms * (i < 2 || rng.chance(0.5) ? 1 : 0);
      storms[i].set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon), strength * hemi);
    }
  }

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpSun = new THREE.Vector3();

  /** Advance animation. `time` in seconds. */
  update(time: number, dt: number): void {
    const p = this.params;
    if (!p) return;
    const u = this.uniforms;
    u.uTime.value = time;

    this.spin.rotation.y += dt * p.spinSpeed * 0.35;
    this.cloudPivot.rotation.y = this.spin.rotation.y + time * p.cloudSpeed * 0.012;
    u.uCloudTime.value = time * p.cloudSpeed * 0.006;

    // SWING: not forced, so a static scene graph under the planet (the game's city) is not recomputed.
    this.root.updateMatrixWorld();
    u.uCloudInvMatrix.value.copy(this.cloudPivot.matrixWorld).invert();
    u.uRingNormal.value.set(0, 1, 0).transformDirection(this.tilt.matrixWorld);
    this.root.getWorldPosition(u.uPlanetCenter.value);

    // Moons on inclined orbits, tidally locked.
    const atmoOuter = u.uAtmoOuter.value;
    const ringClear = p.rings > 0.001 ? p.ringOuter + 0.2 : 0;
    // Each orbit clears the previous moon by both radii plus a gap, so moons never collide.
    let inner = Math.max(1.62, atmoOuter + 0.35, ringClear);
    let count = 0;
    for (let i = 0; i < this.moons.length; i++) {
      const m = this.moons[i];
      const size = p.moonSize * m.info.sizeFactor;
      const radius = inner + size + (i > 0 ? 0.12 : 0) + m.info.orbitFactor * 0.3;
      inner = radius + size;
      m.angle += (this.moonSpeed * dt * 0.3 * m.info.speedFactor) / Math.pow(radius / 2.2, 1.5); // SWING: moonSpeed
      this.tmpVec.set(Math.cos(m.angle) * radius, 0, Math.sin(m.angle) * radius);
      this.tmpAxis.set(Math.cos(m.info.node), 0, Math.sin(m.info.node));
      this.tmpQuat.setFromAxisAngle(this.tmpAxis, m.info.inclination);
      this.tmpVec.applyQuaternion(this.tmpQuat);
      m.mesh.position.copy(this.tmpVec);
      m.mesh.rotation.set(0, -m.angle, 0);
      m.mesh.scale.setScalar(size);
      m.mesh.updateMatrixWorld(true);
      if (count < 4) {
        m.mesh.getWorldPosition(this.tmpVec);
        u.uMoons.value[count].set(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z, size);
        count++;
      }
    }
    u.uMoonCount.value = count;
  }

  dispose(): void {
    this.terrain.geometry.dispose();
    this.cloudGeo.dispose();
    this.cloudGeoLowPoly.dispose();
    this.ringBack.geometry.dispose();
    this.aurora.geometry.dispose();
    for (const m of this.moons) m.mesh.geometry.dispose();
    for (const mat of [this.terrainMat, this.oceanMat, this.moonMat, this.cloudMat, this.cirrusMat, this.ringBackMat, this.ringFrontMat, this.auroraMat, this.propMat, this.puffMat]) {
      mat.dispose();
    }
    for (const g of this.propGeos.values()) g.dispose();
    for (const g of this.shadowGeos.values()) g.dispose();
    for (const m of this.propMeshes.values()) m.dispose();
    for (const m of this.shadowMeshes.values()) m.dispose();
    this.shadowMat.dispose();
    this.sunShadow?.dispose();
    this.nearShadow?.dispose(); // SWING
    this.puffGeo.dispose();
    this.puffs?.dispose();
    this.biomeTex.dispose();
    this.ringTex.dispose();
  }
}

const tmpM = new THREE.Matrix4();
const tmpC = new THREE.Color();
const MAX_VILLAGES = 16;

/** Fill an InstancedMesh from a prop set. */
function writeInstances(mesh: THREE.InstancedMesh, set: PropSet): void {
  for (let i = 0; i < set.count; i++) {
    mesh.setMatrixAt(i, propMatrix(set, i, tmpM));
    mesh.setColorAt(i, tmpC.setRGB(set.colors[i * 3], set.colors[i * 3 + 1], set.colors[i * 3 + 2]));
  }
  mesh.count = set.count;
  mesh.visible = set.count > 0;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function setDefine(mat: THREE.ShaderMaterial, name: string, on: boolean): void {
  const has = name in mat.defines;
  if (on === has) return;
  if (on) mat.defines[name] = '';
  else delete mat.defines[name];
  mat.needsUpdate = true;
}

export function meshToGeometry(mesh: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  g.setAttribute('aData', new THREE.BufferAttribute(mesh.data, 4));
  g.setAttribute('aAO', new THREE.BufferAttribute(mesh.ao, 1));
  if (mesh.indices) g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius *= 1.05;
  return g;
}

function sphereGeometry(freq: number): THREE.BufferGeometry {
  const topo = buildIcosphere(freq);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(topo.directions.slice(), 3));
  g.setIndex(new THREE.BufferAttribute(topo.indices.slice(), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  return g;
}
