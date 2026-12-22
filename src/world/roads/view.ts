/**
 * Road chunks as Three.js meshes (DESIGN §15.7): one paving mesh and one paint mesh per chunk, both
 * coloured per vertex with materials from the lit material factory, and paint hidden beyond
 * `paintDistance` from the camera, chunk by chunk.
 *
 * Everything is in planet-local metres; add `group` to the game group.
 */
import * as THREE from 'three';
import { createLitMaterial, planetLighting } from '../../render/litMaterial';
import type { MeshArrays, RoadChunkData } from './chunks';
import { GROUND_FRAGMENT, GROUND_NOISE_SIZE, GROUND_VERTEX, groundNoise } from './ground';

export interface RoadMaterials {
  surface: THREE.Material;
  paint: THREE.Material;
}

/** The ground's noise tile, shared by every road material; plain grey until it is drawn. */
const noiseUniform: { value: THREE.DataTexture | null } = { value: null };

/**
 * The noise tile (ground.ts), a few rows at a time: about 25 ms of work on a phone, taken in bites that
 * leave the menu its frames.
 */
export function groundTexture(): { value: THREE.DataTexture | null } {
  if (noiseUniform.value) return noiseUniform;
  const plain = new Uint8Array(GROUND_NOISE_SIZE * GROUND_NOISE_SIZE * 4).fill(127);
  const t = new THREE.DataTexture(plain, GROUND_NOISE_SIZE, GROUND_NOISE_SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  noiseUniform.value = t;
  const data = new Uint8Array(plain.length);
  const work = groundNoise(data);
  const step = () => {
    const until = performance.now() + 4;
    while (performance.now() < until) {
      if (!work.next().done) continue;
      plain.set(data);
      t.needsUpdate = true;
      return;
    }
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
  return noiseUniform;
}

/** Splice the ground's patterns (ground.ts) into a lit material. One function: one program for all of them. */
function groundCompile(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uGround = noiseUniform;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${GROUND_VERTEX.declare}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${GROUND_VERTEX.main}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${planetLighting() ? '#define GROUND_NIGHT\n' : ''}${GROUND_FRAGMENT.declare}`)
    .replace('#include <emissivemap_fragment>', GROUND_FRAGMENT.main);
}

/**
 * Two materials for the whole road network: paving and paint, both lit by the factory, coloured by
 * their vertices and patterned by `ground.ts` (one program). Paint is pulled toward the camera in depth
 * so it never fights the road it lies 12 mm above, even at a grazing angle.
 */
export function createRoadMaterials(): RoadMaterials {
  groundTexture();
  const surface = createLitMaterial({ name: 'road-surface', vertexColors: true });
  const paint = createLitMaterial({ name: 'road-paint', vertexColors: true });
  surface.onBeforeCompile = groundCompile;
  paint.onBeforeCompile = groundCompile;
  paint.polygonOffset = true;
  paint.polygonOffsetFactor = -1;
  paint.polygonOffsetUnits = -4;
  return { surface, paint };
}

export function chunkGeometry(arrays: MeshArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arrays.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(arrays.normals, 3, true));
  g.setAttribute('color', new THREE.BufferAttribute(arrays.colors, 3, true));
  g.setAttribute('aAt', new THREE.BufferAttribute(arrays.at, 2));
  g.setAttribute('aGround', new THREE.BufferAttribute(arrays.ground, 4));
  g.setIndex(new THREE.BufferAttribute(arrays.index, 1));
  const [x, y, z, r] = arrays.bounds;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r);
  return g;
}

export class RoadsView {
  readonly group = new THREE.Group();
  /** Paint farther than this from the camera (to the nearest point of its chunk) is not drawn. */
  paintDistance = 250;
  private readonly paints: THREE.Mesh[] = [];
  private readonly tmp = new THREE.Vector3();

  constructor(
    chunks: readonly RoadChunkData[],
    readonly materials: RoadMaterials = createRoadMaterials(),
  ) {
    this.group.name = 'roads';
    for (const chunk of chunks) {
      if (chunk.surface) {
        const mesh = new THREE.Mesh(chunkGeometry(chunk.surface), materials.surface);
        mesh.name = `roads:${chunk.index}`;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
      if (chunk.paint) {
        const mesh = new THREE.Mesh(chunkGeometry(chunk.paint), materials.paint);
        mesh.name = `paint:${chunk.index}`;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        // Drawn after the paving it lies on.
        mesh.renderOrder = 1;
        this.paints.push(mesh);
        this.group.add(mesh);
      }
    }
  }

  /**
   * Hide paint chunks the camera is too far from. `cameraPosition` is in the group's frame
   * (planet-local metres).
   */
  update(cameraPosition: THREE.Vector3): void {
    for (const mesh of this.paints) {
      const s = mesh.geometry.boundingSphere!;
      mesh.visible = this.tmp.copy(s.center).distanceTo(cameraPosition) - s.radius < this.paintDistance;
    }
  }

  dispose(): void {
    for (const child of this.group.children) (child as THREE.Mesh).geometry.dispose();
    this.materials.surface.dispose();
    this.materials.paint.dispose();
  }
}
