import * as THREE from 'three';
import { lightUniforms, type LightUniforms } from '../../../render/shaders/light'; // SWING
import { buildBiomeLut, biomeLutKey, LUT_SIZE } from '../planet/biomes';
import type { MeshData, TerrainResult } from '../planet/generator';
import type { PlanetParams } from '../planet/params';
import { PROP_KINDS, PROP_VARIANTS, type PropPlacement, type PropSet } from '../planet/props';
import { createOceanMaterial } from './materials/ocean';
import { createPropMaterial, createPropShadowMaterial } from './materials/props';
import { createTerrainMaterial } from './materials/terrain';
import { propGeometry, propMatrix, shadowGeometry } from './propGeometry';
import type { QualityDefines } from './quality';
import { CASCADE_LAYER, SHADOW_LAYER } from './SunShadow';

const DEG = Math.PI / 180;

/**
 * SWING: the light's uniforms are the game's (src/render/shaders/light.ts); what is left here is the
 * planet's climate.
 */
export type SharedUniforms = LightUniforms & {
  uDetailBoost: THREE.IUniform<number>;
  uSeaLevel: THREE.IUniform<number>;
  uHasOcean: THREE.IUniform<number>;
  uTempOffset: THREE.IUniform<number>;
  uHumidOffset: THREE.IUniform<number>;
  uSnowLine: THREE.IUniform<number>;
};

function createSharedUniforms(): SharedUniforms {
  return {
    ...lightUniforms(),
    uDetailBoost: { value: 0 },
    uSeaLevel: { value: 0 },
    uHasOcean: { value: 1 },
    uTempOffset: { value: 0 },
    uHumidOffset: { value: 0 },
    uSnowLine: { value: 0.12 },
  };
}

/**
 * SWING: the planet's own meshes: terrain, sea, props. The game draws its light, sky, clouds, Moon
 * and shadows itself (src/render): the layer clouds, puffs, storms, rings, aurora, moon meshes and
 * the shadow maps that were here are gone.
 */
export class PlanetView {
  /** Add this to your scene. */
  readonly root = new THREE.Group();
  /** Holds everything aligned with the planet's spin axis (rings, moons' orbital plane). */
  readonly tilt = new THREE.Group();
  /** Rotates with the planet surface. */
  readonly spin = new THREE.Group();

  readonly uniforms: SharedUniforms = createSharedUniforms();

  readonly terrain: THREE.Mesh;
  readonly ocean: THREE.Mesh;

  private readonly terrainMat: THREE.ShaderMaterial;
  private readonly oceanMat: THREE.ShaderMaterial;
  private readonly propMat: THREE.ShaderMaterial;
  private readonly shadowMat: THREE.ShaderMaterial;
  /** SWING: metre-scale terrain detail for views from the ground (0 = off, as upstream). */
  set fineDetail(k: number) {
    this.terrainMat.uniforms.uFineDetail.value = k;
  }

  /** Prop models, meshes and contact shadows keyed by "kind:variant". */
  private readonly propGeos = new Map<string, THREE.BufferGeometry>();
  private readonly propMeshes = new Map<string, THREE.InstancedMesh>();
  private readonly shadowGeos = new Map<string, THREE.BufferGeometry>();
  private readonly shadowMeshes = new Map<string, THREE.InstancedMesh>();
  /** Latest prop placement (kept for export). */
  propSets: PropSet[] = [];

  private readonly biomeTex: THREE.DataTexture;
  private lutKey = '';
  private params: PlanetParams | null = null;
  private meshHeightScale = 0.06;
  private flat = false;

  terrainInfo: TerrainResult | null = null;

  constructor(quality: QualityDefines) {
    this.root.name = 'TinyPlanet';
    this.root.add(this.tilt);
    this.tilt.add(this.spin);

    this.biomeTex = new THREE.DataTexture(new Uint8Array(LUT_SIZE * LUT_SIZE * 4), LUT_SIZE, LUT_SIZE);
    this.biomeTex.colorSpace = THREE.SRGBColorSpace;
    this.biomeTex.magFilter = THREE.LinearFilter;
    this.biomeTex.minFilter = THREE.LinearFilter;
    this.biomeTex.wrapS = this.biomeTex.wrapT = THREE.ClampToEdgeWrapping;

    const u = this.uniforms;
    this.terrainMat = createTerrainMaterial(u, quality, { flat: false });
    this.terrainMat.uniforms.uBiomeLUT.value = this.biomeTex;
    this.oceanMat = createOceanMaterial(u, quality);
    this.propMat = createPropMaterial(u, quality);
    this.shadowMat = createPropShadowMaterial(u);
    // With real shadows the contact discs only darken where props meet the ground.
    this.shadowMat.uniforms.uOffset.value = 0;
    this.shadowMat.uniforms.uStrength.value = 0.4;
    for (const kind of PROP_KINDS) {
      for (let v = 0; v < PROP_VARIANTS[kind]; v++) {
        this.propGeos.set(`${kind}:${v}`, propGeometry(kind, v));
        this.shadowGeos.set(`${kind}:${v}`, shadowGeometry(kind, v));
      }
    }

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
    this.setFlat(lowPoly);
    if (this.params) this.applyParams(this.params);
  }

  private setFlat(flat: boolean): void {
    if (flat === this.flat) return;
    this.flat = flat;
    setDefine(this.terrainMat, 'FLAT_SHADED', flat);
  }

  /** Show trees, rocks and villages (positions in planet-local space). */
  setProps(placement: PropPlacement): void {
    const sets = placement.sets;
    this.propSets = sets;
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

  setQuality(quality: QualityDefines): void {
    for (const m of [this.terrainMat, this.oceanMat, this.propMat]) {
      // SWING: defines that do not change keep the material's program as it is (no re-evaluation).
      if (Object.entries(quality).every(([k, v]) => m.defines[k] === v)) continue;
      Object.assign(m.defines, quality);
      m.needsUpdate = true;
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

  /** SWING: draw the terrain into the near cascade (its hills can only shadow the city's edges). */
  setTerrainInCascade(on: boolean): void {
    if (on) this.terrain.layers.enable(CASCADE_LAYER);
    else this.terrain.layers.disable(CASCADE_LAYER);
  }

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
  /** SWING: the sea's material, for its noise and its wake. */
  get oceanUniforms(): Record<string, THREE.IUniform> {
    return this.oceanMat.uniforms;
  }

  /** SWING: draw props into the near cascade too (only worth it near the countryside). */
  setPropsInCascade(on: boolean): void {
    for (const m of this.propMeshes.values()) {
      if (on) m.layers.enable(CASCADE_LAYER);
      else m.layers.disable(CASCADE_LAYER);
    }
  }

  /** Oceans sit at this radius (also the reference "ground" for the atmosphere). */
  get oceanRadius(): number {
    const p = this.params;
    return 1 + (p ? p.seaLevel : 0) * this.meshHeightScale;
  }

  applyParams(p: PlanetParams): void {
    this.params = p;
    const u = this.uniforms;
    const oceanR = 1 + p.seaLevel * this.meshHeightScale;
    u.uPlanetRadius.value = oceanR;
    this.propMat.uniforms.uWind.value = 0.008 + 0.022 * p.cloudSpeed;

    // Climate
    u.uSeaLevel.value = p.seaLevel;
    u.uHasOcean.value = 1;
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

    // Ocean
    if (p.seaLevel !== this.oceanSeaLevel) this.updateOceanGeometry(p.seaLevel); // SWING
    const ou = this.oceanMat.uniforms;
    ou.uOceanRadius.value = oceanR;
    ou.uShallow.value.set(p.cShallow);
    ou.uDeep.value.set(p.cDeep);
    ou.uClarity.value = p.oceanClarity;
    ou.uFoam.value = p.foam;
    ou.uWaves.value = p.waves;

    // Orientation
    this.tilt.rotation.set(0, 0, -p.axialTilt * DEG);
  }

  /** Advance animation. `time` in seconds. */
  update(time: number, dt: number): void {
    const p = this.params;
    if (!p) return;
    this.uniforms.uTime.value = time;
    this.spin.rotation.y += dt * p.spinSpeed * 0.35;
    // SWING: not forced, so a static scene graph under the planet (the game's city) is not recomputed.
    this.root.updateMatrixWorld();
    this.root.getWorldPosition(this.uniforms.uPlanetCenter.value);
  }

  dispose(): void {
    this.terrain.geometry.dispose();
    if (this.ocean.geometry !== this.terrain.geometry) this.ocean.geometry.dispose(); // SWING
    for (const mat of [this.terrainMat, this.oceanMat, this.propMat, this.shadowMat]) mat.dispose();
    for (const g of this.propGeos.values()) g.dispose();
    for (const g of this.shadowGeos.values()) g.dispose();
    for (const m of this.propMeshes.values()) m.dispose();
    for (const m of this.shadowMeshes.values()) m.dispose();
    this.biomeTex.dispose();
  }
}

const tmpM = new THREE.Matrix4();
const tmpC = new THREE.Color();
const MAX_VILLAGES = 16;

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
